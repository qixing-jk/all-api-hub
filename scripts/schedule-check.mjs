import { execFileSync, spawn } from "node:child_process"
import { existsSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { setTimeout as delay } from "node:timers/promises"

// Claim the first free slot, but also count live owners above it. When a
// low-numbered owner exits, higher slots can still be above the new budget.
function tryReserve(common, DatabaseSync, limit) {
  // Two simultaneous scans can each count another scan's temporary probes
  // as live owners. Serialize only this short scan, never the checks.
  const scan = new DatabaseSync(path.join(common, "aah-check-scan.sqlite"), {
    timeout: 1000,
  })
  let active = 0
  let claim
  try {
    scan.exec("BEGIN EXCLUSIVE")
    for (let id = 1; ; id++) {
      const file = path.join(common, `aah-check-${id}.sqlite`)
      if (claim && !existsSync(file)) return claim
      const db = new DatabaseSync(file)
      try {
        db.exec("BEGIN EXCLUSIVE")
        claim ??= db
      } catch (error) {
        if (error.errcode !== 5) throw error // SQLITE_BUSY
        if (++active >= limit) break
      } finally {
        if (db !== claim) db.close()
      }
    }
  } catch (error) {
    claim?.close()
    throw error
  } finally {
    scan.close()
  }
  claim?.close()
  return null
}

// os.cpus() reports cumulative time since boot. Compare two snapshots so
// recent demand, rather than the machine's uptime, drives admission.
function cpuSnapshot() {
  let total = 0
  let idle = 0
  for (const { times } of os.cpus()) {
    total += times.idle + times.user + times.sys + times.nice + times.irq
    idle += times.idle
  }
  return { total, idle }
}

function budget(previous, current) {
  const elapsed = current.total - previous.total
  const parallelism = os.availableParallelism()
  // With no usable delta, retain the original two-check ceiling.
  const idle =
    elapsed > 0
      ? (parallelism * (current.idle - previous.idle)) / elapsed
      : Math.min(8, parallelism)
  const free = os.freemem() / 2 ** 30
  // The cold native compiler peaked near 5 GiB. Reserve roughly four
  // idle logical CPUs per check, while allowing one to make progress.
  const capacity = Math.min(free / 5, idle / 4)
  return {
    limit: Math.max(1, Math.floor(capacity)),
    workers: capacity < 1 ? "1" : capacity < 2 ? "2" : undefined,
  }
}

// Empty SQLite files supply cross-platform OS locks. There are no records,
// timestamps or stale owners to clean up if the command is killed.
async function reserve() {
  // Overlap the first CPU sample with the existing Git lookup.
  let previous = cpuSnapshot()
  const start = performance.now()
  const { DatabaseSync } = await import("node:sqlite")
  const common = execFileSync(
    "git",
    ["rev-parse", "--path-format=absolute", "--git-common-dir"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
      timeout: 5000,
    },
  ).trim()
  // Allow several Windows CPU accounting ticks on fast Git lookups.
  const remaining = 64 - (performance.now() - start)
  if (remaining > 0) await delay(remaining)
  let waiting = false
  for (;;) {
    const current = cpuSnapshot()
    const { limit, workers } = budget(previous, current)
    previous = current
    const slot = tryReserve(common, DatabaseSync, limit)
    if (slot) {
      process.once("exit", () => slot.close())
      if (workers) process.env.AAH_LOCAL_CHECK_WORKERS ||= workers
      return
    }
    if (!waiting)
      console.error(
        "[local checks] waiting for CPU or memory capacity across worktrees (Ctrl+C to cancel)",
      )
    waiting = true
    await delay(500)
  }
}

const bypass = new Set([
  "--help",
  "-h",
  "--version",
  "-v",
  "--showConfig",
  "--list",
  "--listTags",
  "--list-tags",
  "--clearCache",
  "--clear-cache",
  "--mergeReports",
  "--merge-reports",
  "--watch",
  "-w",
  "--ui",
  "--ui-host",
  "--ui-port",
  "--debug",
  "--inspect",
  "--inspect-brk",
  "--inspectBrk",
])

function playwrightDebug() {
  // Match Playwright's getFromENV precedence, including explicit opt-outs.
  const debug =
    process.env.PWDEBUG ??
    process.env.npm_config_pwdebug ??
    process.env.npm_package_config_pwdebug
  return debug && debug !== "0" && debug !== "false"
}

async function vitestBypass() {
  const { createCLI } = await import("vitest/node")
  const { configDefaults } = await import("vitest/config")
  // parseCLI infers the command from argv[2], missing options before it.
  // Parse without running actions or printing help/version a second time.
  const cli = createCLI()
  cli.showHelpOnExit = false
  cli.showVersionOnExit = false
  try {
    cli.parse(process.argv, { run: false })
    cli.matchedCommand?.checkUnknownOptions()
    cli.matchedCommand?.checkOptionValue()
  } catch {
    // Leave CLI errors to Vitest without queuing the diagnostic.
    return true
  }
  const { matchedCommandName: command, options } = cli
  if (
    ["list", "doctor", "init", "complete"].includes(command) ||
    options.help ||
    (options.version && !command) ||
    options.clearCache ||
    options.listTags ||
    options.mergeReports ||
    options.inspect ||
    options.inspectBrk ||
    options.ui
  )
    return true

  // Vitest's run action sets run = !watch. Other actions honor --run
  // even when watch/dev sets watch or the terminal defaults to it.
  if (command === "run") return Boolean(options.watch)
  if (options.run) return false
  if (command === "watch" || command === "dev") return true
  return options.watch ?? configDefaults.watch
}

async function interactiveOrInformational() {
  // Node strips --watch from test children but asks them to report imports.
  if (
    process.env.NODE_TEST_CONTEXT &&
    process.env.WATCH_REPORT_DEPENDENCIES === "1"
  )
    return true
  const skipFlag = (arg) => {
    const [flag, value] = arg.split("=", 2)
    return bypass.has(flag) && value !== "false"
  }
  if (process.execArgv.some(skipFlag)) return true

  if (["vitest", "vitest.mjs"].includes(path.basename(process.argv[1] ?? "")))
    return vitestBypass()

  const args = process.argv.slice(2)
  const command = args[0]
  if (
    command === "test" &&
    (playwrightDebug() || process.env.PWTEST_WATCH || process.env.PWPAUSE)
  )
    return true
  return (
    ["watch", "dev", "list", "doctor"].includes(command) || args.some(skipFlag)
  )
}

if (
  !process.env.CI &&
  (process.env.AAH_RESOURCE_SCHEDULING || "auto") === "auto"
) {
  const skip = await interactiveOrInformational()
  if (!skip) {
    try {
      await reserve()
    } catch (error) {
      console.warn(
        "[local checks] scheduling unavailable, proceeding normally:",
        error.message,
      )
    }
  }
  // Config reloads and nested checks inherit this command's admission or
  // fallback. Playwright test workers also inherit the preload without the
  // parent's debug/UI flags, so pass the parent's bypass decision along.
  if (!skip || process.argv[2] === "test")
    process.env.AAH_RESOURCE_SCHEDULING = "off"
}

// Native TypeScript replaces its Node launcher with execve on Unix, closing
// its SQLite handles. Node's test runner preloads per file. Give both a
// single owner that survives until the entire command finishes.
if (import.meta.main) {
  const child = spawn(process.execPath, process.argv.slice(2), {
    stdio: "inherit",
  })
  const windows = process.platform === "win32"
  const signals = windows
    ? ["SIGINT", "SIGBREAK"]
    : ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"]
  const onSignal = (signal) => {
    // Windows sends console events to both processes. Stay alive until
    // the child finishes cleanup. Calling child.kill would interrupt it.
    if (!windows) child.kill(signal)
  }
  for (const signal of signals) process.on(signal, onSignal)
  try {
    const result = await new Promise((resolve, reject) => {
      child.once("error", reject)
      child.once("close", (code, signal) => resolve({ code, signal }))
    })
    if (result.signal) {
      for (const signal of signals) process.removeListener(signal, onSignal)
      process.kill(process.pid, result.signal)
    }
    process.exitCode = result.code ?? 1
  } finally {
    for (const signal of signals) process.removeListener(signal, onSignal)
  }
}
