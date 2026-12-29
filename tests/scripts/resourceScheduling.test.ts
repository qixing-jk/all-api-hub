import { execFile, spawn } from "node:child_process"
import { once } from "node:events"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { promisify } from "node:util"
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest"

import { createGitWorktrees } from "~~/tests/utils/gitWorktrees"

const run = promisify(execFile)
const preload = pathToFileURL(path.resolve("scripts/schedule-check.mjs")).href

// Give each real Node process deterministic RAM and CPU counters. Each value
// is the idle percentage over one interval, independent of system uptime.
function counters(gib: number, idle = [100]) {
  const sensors = `
    import os from "node:os"
    os.freemem = () => ${gib} * 2 ** 30
    os.availableParallelism = () => 24
    const samples = ${JSON.stringify(idle)}
    let total = 100000, rest = 50000
    os.cpus = () => {
      total += 100
      rest += samples.length > 1 ? samples.shift() : samples[0]
      return Array.from({ length: 24 }, () => ({
        times: { user: total - rest, idle: rest, sys: 0, nice: 0, irq: 0 }
      }))
    }
  `
  return ["--import", "data:text/javascript," + encodeURIComponent(sensors)]
}

function command(gib: number, program: string, idle = [100]) {
  return [...counters(gib, idle), "--import", preload, "--eval", program]
}

describe("local check scheduling across Git worktrees", () => {
  let root: string
  let primary: string
  let linked: string
  let gitEnv: NodeJS.ProcessEnv
  const vitestCli = path.resolve("node_modules/vitest/vitest.mjs")
  let reporter: string
  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "aah-schedule-"))
    ;({ primary, linked, gitEnv } = await createGitWorktrees(root))
    reporter = path.join(root, "pool.mjs")
    await fs.writeFile(
      reporter,
      `export default class Pool {
        onInit(ctx) { console.log("workers=" + ctx.config.maxWorkers + " watch=" + !!ctx.config.watch) }
        onTestRunEnd(modules, errors, reason) { console.log(reason, "files=" + modules.length) }
      }`,
    )
  })
  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  function options(cwd: string, mode?: string, ci = "") {
    return {
      cwd,
      windowsHide: true,
      timeout: 12_000,
      env: {
        ...gitEnv,
        CI: ci,
        AAH_RESOURCE_SCHEDULING: mode,
        AAH_LOCAL_CHECK_WORKERS: "",
        AAH_SHARED_ENV: "0",
        AAH_E2E_USER_DATA_DIR: "",
        AAH_E2E_WORKERS: "",
        VITEST_MAX_WORKERS: "",
        PWDEBUG: undefined,
        npm_config_pwdebug: undefined,
        npm_package_config_pwdebug: undefined,
        PWPAUSE: undefined,
        PWTEST_WATCH: undefined,
      },
    }
  }

  it("schedules local checks by default, retaining explicit opt-out, auto and CI", async () => {
    const workers = async (gib: number, mode?: string, ci = "") => {
      const { stdout } = await run(
        process.execPath,
        command(gib, "console.log(process.env.AAH_LOCAL_CHECK_WORKERS)"),
        options(linked, mode, ci),
      )
      return stdout.trim()
    }
    expect(await workers(3)).toBe("1")
    expect(await workers(7)).toBe("2")
    expect(await workers(15)).toBe("")
    expect(await workers(3, "auto")).toBe("1")
    expect(await workers(3, "off")).toBe("")
    expect(await workers(3, "0")).toBe("")
    expect(await workers(3, undefined, "true")).toBe("")
    expect(await workers(3, "auto", "true")).toBe("")
  })

  it("preserves an explicit local pool size even under pressure", async () => {
    const { stdout } = await run(
      process.execPath,
      command(3, "console.log(process.env.AAH_LOCAL_CHECK_WORKERS)"),
      {
        ...options(linked),
        env: { ...options(linked).env, AAH_LOCAL_CHECK_WORKERS: "5" },
      },
    )
    expect(stdout.trim()).toBe("5")
  })

  async function vitest(args: string[], workers = "") {
    const settings = options(process.cwd())
    const { stdout } = await run(
      process.execPath,
      [...counters(3), vitestCli, ...args, "--reporter", reporter],
      {
        ...settings,
        env: {
          ...settings.env,
          GIT_DIR: path.join(primary, ".git"),
          VITEST_MAX_WORKERS: workers,
        },
      },
    )
    expect(stdout).toContain("passed files=1")
    return stdout
  }

  it("schedules the direct Vitest CLI and lets Vitest resolve overrides", async () => {
    const test = "tests/utils/assert.test.ts"
    expect(await vitest(["run", test])).toContain("workers=1")
    expect(await vitest(["--run", test, "--maxWorkers=3"])).toContain(
      "workers=3",
    )
    expect(await vitest(["run", test], "2")).toContain("workers=2")
  })

  it.each([
    { flags: ["run", "--watch", "false"] },
    { flags: ["run", "-w", "false"] },
    { flags: ["run", "--watch=false"] },
    { flags: ["run", "-w=false"] },
    { flags: ["--run", "--watch"] },
    { flags: ["watch", "--run"] },
    { flags: ["run", "--watch", "--no-watch"] },
    { flags: ["run", "--inspect", "false"] },
    { flags: ["run", "--inspect=false"] },
    { flags: ["run", "--inspect-brk", "false"] },
    { flags: ["run", "--inspectBrk", "false"] },
    { flags: ["run", "--inspect", "--no-inspect"] },
    { flags: ["run", "--ui", "false"] },
    { flags: ["run", "--clearCache", "false"] },
  ])("schedules a single Vitest run for $flags", async ({ flags }) => {
    expect(await vitest([...flags, "tests/utils/assert.test.ts"])).toContain(
      "workers=1 watch=false",
    )
  })

  const poll = { timeout: 4000 }
  const running: {
    child: ReturnType<typeof spawn>
    exited: Promise<unknown>
  }[] = []
  afterEach(async () => {
    for (const { child } of running) child.kill()
    await Promise.all(running.map(({ exited }) => exited))
    running.length = 0
    // Playwright also discovers Vitest and Node test names in this checkout.
    await fs.rm(path.join(linked, "tests/watch.test.ts"), { force: true })
    await fs.rm(path.join(linked, "watch.test.mjs"), { force: true })
  })

  function launch(cwd: string, args: string[], env: NodeJS.ProcessEnv = {}) {
    const settings = options(cwd)
    const child = spawn(process.execPath, args, {
      ...settings,
      env: { ...settings.env, ...env },
    })
    const messages: string[] = []
    child.stdout.on("data", (b) => messages.push(String(b)))
    child.stderr.on("data", (b) => messages.push(String(b)))
    const exited = once(child, "close")
    const check = {
      child,
      exited,
      output: () => messages.join(""),
    }
    running.push(check)
    return check
  }

  function start(cwd: string, gib: number, idle = [100]) {
    return launch(
      cwd,
      command(gib, "console.log('running'); process.stdin.resume()", idle),
    )
  }

  it.each([
    { flags: ["--project", "node", "run"], workers: 1 },
    { flags: ["--maxWorkers=3", "run"], workers: 3 },
  ])(
    "queues Vitest $flags with interactive defaults",
    async ({ flags, workers }) => {
      // Reproduce Vitest's terminal default even on an agent or CI runner.
      const terminal = `
        Object.defineProperty(process.stdin, "isTTY", { value: true })
        for (const key of Object.keys(process.env))
          if (!/^(?:PATH|SYSTEMROOT|HOME|TEMP|TMP|USERPROFILE|GIT_DIR|AAH_.*)$/i.test(key))
            delete process.env[key]
      `
      const owner = start(primary, 3)
      await expect.poll(owner.output, poll).toContain("running")
      const runner = launch(
        process.cwd(),
        [
          ...counters(3),
          "--import",
          "data:text/javascript," + encodeURIComponent(terminal),
          vitestCli,
          ...flags,
          "tests/utils/assert.test.ts",
          "--reporter",
          reporter,
        ],
        { GIT_DIR: path.join(primary, ".git") },
      )
      await expect.poll(runner.output, poll).toMatch(/waiting|workers=/u)
      expect(runner.output()).toContain("[local checks] waiting")
      owner.child.stdin.end()
      await runner.exited
      expect(runner.child.exitCode).toBe(0)
      expect(runner.output()).toContain(`workers=${workers} watch=false`)
      expect(runner.output()).toContain("passed files=1")
    },
  )

  it.each([
    { flags: ["--inspect", "false", "watch"] },
    { flags: ["--ui", "false", "watch"] },
    { flags: ["--run", "list", "--filesOnly"] },
  ])("keeps Vitest $flags available with a full queue", async ({ flags }) => {
    const owner = start(primary, 3)
    await expect.poll(owner.output, poll).toContain("running")
    const list = flags.includes("list")
    // Watch only the linked fixture, using the real repository config.
    await fs.mkdir(path.join(linked, "tests"), { recursive: true })
    await fs.writeFile(
      path.join(linked, "tests/watch.test.ts"),
      'it("runs", () => console.log("watch body ran"))',
    )
    const runner = launch(linked, [
      ...counters(3),
      ...(list ? ["--import", preload] : []),
      vitestCli,
      ...flags,
      "tests/watch.test.ts",
      "--config",
      path.resolve("vitest.config.ts"),
      ...(list ? [] : ["--reporter=verbose"]),
    ])
    await expect
      .poll(runner.output, poll)
      .toMatch(/waiting|watch\.test\.ts|watch body ran/u)
    expect(runner.output()).not.toContain("[local checks] waiting")
    if (list) {
      await runner.exited
      expect(runner.child.exitCode).toBe(0)
    } else {
      await expect.poll(runner.output, poll).toContain("watch body ran")
    }
    expect(owner.child.exitCode).toBeNull()
  })

  it("leaves Vitest diagnostics to the CLI without waiting or printing twice", async () => {
    const owner = start(primary, 3)
    await expect.poll(owner.output, poll).toContain("running")
    for (const flag of ["--help", "--version", "--showConfig"]) {
      const runner = launch(linked, [
        ...counters(3),
        "--import",
        preload,
        vitestCli,
        "--run",
        flag,
      ])
      await expect
        .poll(runner.output, poll)
        .toMatch(/waiting|Usage:|vitest\/|Unknown option/u)
      expect(runner.output()).not.toContain("[local checks] waiting")
      await runner.exited
      expect(runner.child.exitCode).toBe(flag === "--showConfig" ? 1 : 0)
      if (flag === "--showConfig")
        expect(runner.output()).toContain("Unknown option")
      else expect(runner.output().match(/vitest\/\d/gu)).toHaveLength(1)
    }
  })

  it("runs a watched Node workflow test even when the only slot is taken", async () => {
    const owner = start(primary, 3)
    await expect.poll(owner.output, poll).toContain("running")
    const workflow = pathToFileURL(
      path.resolve("tests/scripts/workflowCommand.mjs"),
    )
    await fs.writeFile(
      path.join(linked, "watch.test.mjs"),
      `import "${workflow}"
       import { test } from "node:test"
       test("workflow", () => console.log("watch body ran"))`,
    )
    const watch = launch(linked, [
      ...counters(3),
      "--test",
      "--watch",
      "watch.test.mjs",
    ])
    await expect.poll(watch.output, poll).toContain("watch body ran")
    expect(owner.child.exitCode).toBeNull()
  })

  it("admits a nested check once for the whole command and returns its status", async () => {
    const owner = launch(primary, [
      ...counters(3),
      path.resolve("scripts/schedule-check.mjs"),
      ...command(
        3,
        "console.log('nested'); process.stdin.resume(); process.exitCode = 19",
      ),
    ])
    await expect.poll(owner.output, poll).toContain("nested")
    const next = start(linked, 3)
    await expect.poll(next.output, poll).toContain("waiting")
    owner.child.stdin.end()
    await owner.exited
    expect(owner.child.exitCode).toBe(19)
    await expect.poll(next.output, poll).toContain("running")
  })

  // Read the runner's resolved configuration without building or opening a
  // browser in the unit suite. Real extension scenarios run separately.
  function playwright(...args: string[]) {
    return [
      ...counters(3),
      path.resolve("node_modules/@playwright/test/cli.js"),
      "test",
      "nonexistent-scheduling-probe.spec.ts",
      "--no-deps",
      "--pass-with-no-tests",
      "--reporter=json",
      "--output",
      path.join(root, "output"),
      ...args,
    ]
  }

  it.each([
    { flags: ["--debug"], env: { PWDEBUG: "0" }, waits: false },
    { flags: ["--debug=cli"], env: {}, waits: false },
    { flags: [], env: { PWDEBUG: "console" }, waits: false },
    { flags: [], env: { npm_config_pwdebug: "1" }, waits: false },
    { flags: [], env: { npm_package_config_pwdebug: "1" }, waits: false },
    { flags: [], env: { PWDEBUG: "0", npm_config_pwdebug: "1" }, waits: true },
    { flags: [], env: { PWDEBUG: "false" }, waits: true },
    {
      flags: [],
      env: { npm_config_pwdebug: "false", npm_package_config_pwdebug: "1" },
      waits: true,
    },
  ])(
    "preloaded Playwright worker with $flags $env waits for capacity = $waits",
    async ({ flags, env, waits }) => {
      const owner = start(primary, 3)
      await expect.poll(owner.output, poll).toContain("running")
      const runner = path.resolve("node_modules/@playwright/test")
      await fs.writeFile(
        path.join(linked, "worker.spec.cjs"),
        `const { test } = require(${JSON.stringify(runner)})
         test("worker", () => console.log("worker body ran"))`,
      )
      const check = launch(
        linked,
        [
          ...counters(3),
          "--import",
          preload,
          path.join(runner, "cli.js"),
          "test",
          ...flags,
          "--reporter=list",
        ],
        env,
      )
      await expect.poll(check.output, poll).toMatch(/waiting|worker body ran/u)
      expect(check.output().includes("[local checks] waiting")).toBe(waits)
      if (waits) owner.child.stdin.end()
      await check.exited
      expect(check.output()).toContain("worker body ran")
      expect(check.child.exitCode).toBe(0)
      if (!waits) expect(owner.child.exitCode).toBeNull()
    },
  )

  it("queues a direct one-worker Playwright config behind a linked check", async () => {
    const owner = start(primary, 3)
    await expect.poll(owner.output, poll).toContain("running")
    const direct = launch(
      linked,
      playwright("-c", path.resolve(".scratch/account-refresh-cost/config.ts")),
    )
    await expect.poll(direct.output, poll).toMatch(/waiting|"workers"/u)
    expect(direct.output()).toContain("waiting")
    owner.child.stdin.end()
    await direct.exited
    expect(direct.child.exitCode).toBe(0)
    expect(direct.output()).toMatch(/"workers": 1/u)
  })

  it("limits the direct Chromium default and respects env and CLI overrides", async () => {
    const workers = async (count: string, ...args: string[]) => {
      const settings = options(linked)
      settings.env.AAH_E2E_WORKERS = count
      const { stdout } = await run(
        process.execPath,
        playwright("-c", path.resolve("playwright.config.ts"), ...args),
        settings,
      )
      return JSON.parse(stdout).config.workers
    }
    expect(await workers("")).toBe(1)
    expect(await workers("2")).toBe(2)
    expect(await workers("2", "--workers=3")).toBe(3)
  })

  it("counts owners above a vacant slot and recovers after cancellation and termination", async () => {
    const a = start(primary, 12)
    await expect.poll(a.output, poll).toContain("running")
    const b = start(linked, 12)
    await expect.poll(b.output, poll).toContain("running")
    const canceled = start(linked, 12)
    await expect.poll(canceled.output, poll).toContain("waiting")
    canceled.child.kill()
    await canceled.exited
    expect(canceled.output()).not.toContain("running")
    a.child.kill()
    await a.exited
    // Slot 1 is now free, but the owner of slot 2 still counts.
    const next = start(linked, 4)
    await expect.poll(next.output, poll).toMatch(/waiting|running/u)
    expect(next.output()).toContain("waiting")
    const check = await run(
      process.execPath,
      command(4, "console.log('CI')"),
      options(primary, "auto", "true"),
    )
    expect(check.stdout.trim()).toBe("CI")
    expect(next.output()).not.toContain("running")
    b.child.stdin.end()
    await expect.poll(next.output, poll).toContain("running")
  })

  it
    .skipIf(process.platform === "win32")
    .each(["queued before", "started after"] as const)(
    "forwards SIGTERM and keeps the reservation until the child exits when the waiter is %s the signal",
    async (order) => {
      const childProgram = `
        process.on("SIGTERM", () => {
          console.log("child received SIGTERM")
          setTimeout(() => process.exit(23), 1200)
        })
        console.log("running")
        process.stdin.resume()
      `
      const owner = launch(primary, [
        ...counters(3),
        path.resolve("scripts/schedule-check.mjs"),
        "--eval",
        childProgram,
      ])
      await expect.poll(owner.output, poll).toContain("running")
      let next: ReturnType<typeof launch> | undefined
      if (order === "queued before") {
        next = start(linked, 3)
        await expect.poll(next.output, poll).toContain("waiting")
      }

      owner.child.kill("SIGTERM")
      await expect.poll(owner.output, poll).toContain("child received SIGTERM")
      next ??= start(linked, 3)
      await expect.poll(next.output, poll).toContain("waiting")
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(next.output()).not.toContain("running")

      await owner.exited
      expect(owner.child.exitCode).toBe(23)
      await expect.poll(next.output, poll).toContain("running")
    },
  )

  it.skipIf(process.platform === "win32")(
    "retains the child's signal exit status after forwarding",
    async () => {
      const owner = launch(primary, [
        ...counters(3),
        path.resolve("scripts/schedule-check.mjs"),
        "--eval",
        "console.log('running'); process.stdin.resume()",
      ])
      await expect.poll(owner.output, poll).toContain("running")
      owner.child.kill("SIGTERM")
      await owner.exited
      expect(owner.child.signalCode).toBe("SIGTERM")
    },
  )

  it.runIf(process.platform === "win32").each(["SIGINT", "SIGBREAK"])(
    "lets the child finish cleanup after a shared Windows console %s",
    async (signal) => {
      // Deliver the wrapper's event once the child is already cleaning up.
      // process.kill on Windows would terminate the wrapper unconditionally.
      const interrupt = `
        process.stdin.once("data", () => {
          if (!process.emit("${signal}", "${signal}")) process.exit(1)
          console.log("handled")
        })
      `
      const owner = launch(primary, [
        ...counters(3),
        "--import",
        "data:text/javascript," + encodeURIComponent(interrupt),
        path.resolve("scripts/schedule-check.mjs"),
        "--eval",
        "console.log('cleaning'); setTimeout(() => process.exit(23), 1200)",
      ])
      await expect.poll(owner.output, poll).toContain("cleaning")
      owner.child.stdin.end("interrupt")
      await owner.exited
      expect(owner.output()).toContain("handled")
      expect(owner.child.exitCode).toBe(23)
    },
  )

  it.each([
    { idle: 100, limit: 4 },
    { idle: 50, limit: 3 },
  ])(
    "admits $limit checks with 20 GiB available and $idle% CPU idle",
    async ({ idle, limit }) => {
      const owners = Array.from({ length: limit }, (_, index) =>
        start(index % 2 ? linked : primary, 20, [idle]),
      )
      for (const owner of owners) {
        await expect.poll(owner.output, poll).toMatch(/running|waiting/u)
        expect(owner.output()).toContain("running")
      }
      const next = start(linked, 20, [idle])
      await expect.poll(next.output, poll).toContain("waiting")
      owners[0]!.child.stdin.end()
      await expect.poll(next.output, poll).toContain("running")
    },
  )

  it("reconsiders CPU pressure while queued, even if nobody exits", async () => {
    const owner = start(primary, 20)
    await expect.poll(owner.output, poll).toContain("running")
    const next = start(linked, 20, [5, 5, 100])
    await expect.poll(next.output, poll).toMatch(/waiting|running/u)
    expect(next.output()).toContain("waiting")
    await expect.poll(next.output, poll).toContain("running")
    expect(owner.child.exitCode).toBeNull()
  })

  it("still admits one check with few idle cores and reduces its default workers", async () => {
    const { stdout } = await run(
      process.execPath,
      command(20, "console.log(process.env.AAH_LOCAL_CHECK_WORKERS)", [5]),
      options(linked),
    )
    expect(stdout.trim()).toBe("1")
  })

  it("does not hold slots for interactive or informational commands", async () => {
    for (const flag of [
      "--watch",
      "-w",
      "--watch=true",
      "--ui",
      "--ui-port=9323",
      "--ui-host",
      "--debug=cli",
      "--inspect-brk",
      "--help",
      "--list",
      "--version",
      "--showConfig",
      "watch",
      "dev",
      "list",
    ]) {
      const args = command(
        3,
        "console.log(process.env.AAH_LOCAL_CHECK_WORKERS)",
      )
      const { stdout } = await run(
        process.execPath,
        [...args, "--", "runner", flag],
        options(linked),
      )
      expect(stdout.trim(), flag).toBe("")
    }
  })

  it("reports a scheduling failure and preserves the caller's exit code", async () => {
    await expect(
      run(process.execPath, command(3, "process.exitCode = 17"), {
        ...options(root),
        env: { ...options(root).env, GIT_DIR: path.join(root, "missing") },
      }),
    ).rejects.toMatchObject({
      code: 17,
      stderr: expect.stringContaining("scheduling unavailable"),
    })
  })

  it("falls back only once when a wrapped Vitest invocation loads the config", async () => {
    const settings = options(process.cwd())
    const { stderr } = await run(
      process.execPath,
      [
        ...counters(3),
        "--import",
        preload,
        vitestCli,
        "--run",
        "tests/utils/assert.test.ts",
      ],
      {
        ...settings,
        env: { ...settings.env, GIT_DIR: path.join(root, "missing") },
      },
    )
    expect(stderr.match(/scheduling unavailable/gu)).toHaveLength(1)
  })
})
