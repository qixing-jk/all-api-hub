import { execFileSync, spawn, spawnSync } from "node:child_process"
import { constants } from "node:os"

import { resolvePnpmInvocation, runPnpm } from "./utils/run-pnpm.mjs"

const gitCommand = process.platform === "win32" ? "git.exe" : "git"

const I18N_RELEVANT_PATH_PREFIXES = ["src/locales/", "src/public/_locales/"]
const I18N_RELEVANT_PATHS = new Set([
  "i18next.config.ts",
  "package.json",
  "pnpm-lock.yaml",
  "scripts/run-i18n-check-if-staged.mjs",
  "scripts/utils/run-pnpm.mjs",
])

/**
 * Read the currently staged file paths for the pending commit.
 * @returns Normalized staged file paths using forward slashes.
 */
function getStagedFiles() {
  const output = execFileSync(
    gitCommand,
    ["diff", "--cached", "--name-only", "-z", "--no-renames"],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    },
  )

  // No rename detection: both the removed input and its destination must count.
  return output.split("\0").filter(Boolean)
}

/**
 * Determine whether any staged file should trigger the i18n extract guard.
 * @param stagedFiles Normalized staged file paths.
 * @returns True when the staged set touches i18n-relevant inputs.
 */
function shouldRunI18nCheck(stagedFiles) {
  return stagedFiles.some((file) => {
    if (I18N_RELEVANT_PATHS.has(file) || /^src\/.*\.tsx?$/.test(file)) {
      return true
    }

    return I18N_RELEVANT_PATH_PREFIXES.some((prefix) => file.startsWith(prefix))
  })
}

/**
 * Determine whether any staged file should trigger the search registry integrity test.
 * @param stagedFiles Normalized staged file paths.
 * @returns True when staged files affect locales, search definitions, or options search.
 */
function shouldRunRegistryCheck(stagedFiles) {
  return stagedFiles.some(
    (file) =>
      file.startsWith("src/locales/") ||
      file.endsWith(".search.ts") ||
      file.startsWith("src/features/OptionsSearch/") ||
      file === "tests/features/OptionsSearch/searchRegistryKeys.test.ts" ||
      file === "scripts/run-i18n-check-if-staged.mjs",
  )
}

/** Interrupt pnpm, its script shell and the CLI together. */
function stopCheck(child, signal) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null) return
  if (process.platform === "win32") {
    const result = spawnSync(
      "taskkill.exe",
      ["/T", "/F", "/PID", String(child.pid)],
      { stdio: "ignore" },
    )
    if (result.status !== 0) child.kill()
    return
  }
  try {
    process.kill(-child.pid, signal)
  } catch (error) {
    if (error.code !== "ESRCH") console.error(error)
  }
}

/** Stream both diagnostics to their original channels and wait for both exits. */
async function runReadOnlyChecks() {
  const children = []
  const checks = ["i18n:extract:ci", "i18n:status"].map((name) => {
    const { command, args } = resolvePnpmInvocation(["run", name])
    return new Promise((resolve) => {
      const child = spawn(command, args, {
        stdio: "inherit",
        // Each POSIX child leads its own process group for signal forwarding.
        detached: process.platform !== "win32",
      })
      children.push(child)
      child.on("error", (error) => console.error(name, error))
      child.once("close", (code, signal) => {
        if (signal) console.error(name, "terminated by", signal)
        resolve(code === null || code < 0 ? 1 : code)
      })
    })
  })
  let interrupted
  const stop = (signal) => {
    interrupted = 128 + constants.signals[signal]
    for (const child of children) stopCheck(child, signal)
  }
  const signals = ["SIGINT", "SIGTERM", "SIGHUP"]
  for (const signal of signals) process.on(signal, stop)
  try {
    const [extract, status] = await Promise.all(checks)
    // Extraction still takes precedence when both fail.
    return interrupted || extract || status
  } finally {
    for (const signal of signals) process.off(signal, stop)
  }
}

const stagedFiles = getStagedFiles()

if (stagedFiles.length === 0) {
  console.log("⏭️  No staged files detected, skipping i18n check.")
  process.exit(0)
}

const runExtraction = shouldRunI18nCheck(stagedFiles)
const runRegistry = shouldRunRegistryCheck(stagedFiles)

if (!runExtraction && !runRegistry) {
  console.log(
    "⏭️  No i18n-relevant staged files detected, skipping i18n check.",
  )
  process.exit(0)
}

if (runExtraction) {
  console.log("🌐 Running staged i18n extract and status checks...")
  const code = await runReadOnlyChecks()
  if (code) process.exit(code)
}

if (runRegistry) {
  console.log("🌐 Running static registry i18n key integrity check...")
  runPnpm(["run", "i18n:integrity"])
}
