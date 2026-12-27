import { execFileSync, spawn, spawnSync } from "node:child_process"
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, describe, expect, it } from "vitest"

import {
  getPnpmInvocation,
  resolvePnpmInvocation,
} from "~~/scripts/utils/run-pnpm.mjs"

const temporaryRoots: string[] = []
const scriptsRoot = path.resolve("scripts")
const zeroSha = "0".repeat(40)
/** Stands for a process started outside a package manager, so `npm_execpath` is unset. */
const noExportedEntryPoint = ""

describe("pnpm invocation", () => {
  it("runs a native pnpm executable directly", () => {
    expect(getPnpmInvocation(["run", "lint"], "C:\\tools\\pnpm.exe")).toEqual({
      command: "C:\\tools\\pnpm.exe",
      args: ["run", "lint"],
    })
  })

  it("runs a JavaScript pnpm entry point through Node.js", () => {
    expect(getPnpmInvocation(["run", "lint"], "/tools/pnpm.cjs")).toEqual({
      command: process.execPath,
      args: ["/tools/pnpm.cjs", "run", "lint"],
    })
  })

  it("prefers an exported entry point over the platform fallback", () => {
    expect(
      resolvePnpmInvocation(["run", "lint"], "/tools/pnpm.cjs", "win32"),
    ).toEqual({
      command: process.execPath,
      args: ["/tools/pnpm.cjs", "run", "lint"],
    })
  })

  it("runs the Windows command shim through the command interpreter", () => {
    expect(
      resolvePnpmInvocation(["run", "lint"], noExportedEntryPoint, "win32"),
    ).toEqual({
      command: "cmd.exe",
      args: ["/d", "/s", "/c", "pnpm", "run", "lint"],
    })
  })

  it("finds pnpm on the PATH on other platforms", () => {
    expect(
      resolvePnpmInvocation(["run", "lint"], noExportedEntryPoint, "linux"),
    ).toEqual({
      command: "pnpm",
      args: ["run", "lint"],
    })
  })
})

/** Create a real isolated Git repository with a recording pnpm substitute. */
function createRepository(pnpmBehavior = "") {
  const root = mkdtempSync(path.join(tmpdir(), "all-api-hub-validation-"))
  temporaryRoots.push(root)
  const cwd = path.join(root, "repo")
  mkdirSync(cwd)
  const callsPath = path.join(root, "calls.jsonl")
  const pnpmPath = path.join(root, "pnpm.cjs")
  writeFileSync(
    pnpmPath,
    `require("node:fs").appendFileSync(process.env.VALIDATION_CALLS_PATH, JSON.stringify(process.argv.slice(2)) + "\\n");
     ${pnpmBehavior}
     process.exitCode = Number(process.env.VALIDATION_EXIT_CODE || 0);`,
  )
  const env = { ...process.env }
  // Hooks inherit Git state and may export uppercase NPM_EXECPATH on Windows.
  // Remove case variants before installing the isolated repository and pnpm stub.
  for (const key of Object.keys(env)) {
    if (
      key.toUpperCase().startsWith("GIT_") ||
      key.toLowerCase() === "npm_execpath"
    ) {
      delete env[key]
    }
  }
  env.npm_execpath = pnpmPath
  env.VALIDATION_CALLS_PATH = callsPath

  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, env, encoding: "utf8" }).trim()
  const write = (file: string, content = "fixture\n") => {
    const target = path.join(cwd, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
  const commit = () => {
    git("add", ".")
    git("commit", "-qm", "fixture")
    return git("rev-parse", "HEAD")
  }
  const run = (
    script: string,
    input = "",
    exitCode = 0,
    args: string[] = [],
  ) => {
    const result = spawnSync(
      process.execPath,
      [path.join(scriptsRoot, script), ...args],
      {
        cwd,
        env: { ...env, VALIDATION_EXIT_CODE: String(exitCode) },
        encoding: "utf8",
        input,
      },
    )
    const calls: string[][] = existsSync(callsPath)
      ? readFileSync(callsPath, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : []
    return { ...result, calls }
  }

  git("init", "-q")
  // Configure the fresh fixture in one write instead of spawning Git for each
  // setting. Keep init's platform-specific repository settings intact.
  appendFileSync(
    path.join(cwd, ".git", "config"),
    `\n[user]\n\tname = Validation Test\n\temail = validation@example.invalid\n[core]\n\tautocrlf = false\n\thooksPath = ${JSON.stringify(path.join(root, "disabled-hooks").replaceAll("\\", "/"))}\n`,
  )
  const runWithOpenPipe = (script: string, args: string[] = []) => {
    const result = spawnSync(
      process.execPath,
      [path.join(scriptsRoot, script), ...args],
      {
        cwd,
        env,
        encoding: "utf8",
        timeout: 2000,
        stdio: ["pipe", "pipe", "pipe"],
      },
    )
    const calls = existsSync(callsPath)
      ? readFileSync(callsPath, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : []
    return { ...result, calls }
  }

  write("README.md")
  const base = commit()
  const runWithPartialOpenPipe = async (
    script: string,
    partialInput = "",
    args: string[] = [],
  ) => {
    const child = spawn(
      process.execPath,
      [path.join(scriptsRoot, script), ...args],
      {
        cwd,
        env,
        stdio: ["pipe", "pipe", "pipe"],
      },
    )
    if (partialInput) {
      child.stdin.write(partialInput)
    }
    const status = await new Promise<number | null>((resolve) => {
      child.on("close", resolve)
    })
    const calls: string[][] = existsSync(callsPath)
      ? readFileSync(callsPath, "utf8")
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line))
      : []
    return { status, calls }
  }

  return {
    env,
    git,
    write,
    commit,
    run,
    runWithOpenPipe,
    runWithPartialOpenPipe,
    base,
  }
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe("staged i18n validation", () => {
  const EXTRACT_AND_STATUS = [
    ["run", "i18n:extract:ci"],
    ["run", "i18n:status"],
  ]
  // Locale inputs additionally run the static registry key integrity test.
  const EXTRACT_STATUS_AND_INTEGRITY = [
    ...EXTRACT_AND_STATUS,
    ["run", "i18n:integrity"],
  ]

  it.each([
    ["src/example.ts", EXTRACT_AND_STATUS],
    ["src/component.tsx", EXTRACT_AND_STATUS],
    ["src/locales/zh_CN/common.json", EXTRACT_STATUS_AND_INTEGRITY],
    ["src/public/_locales/en/messages.json", EXTRACT_AND_STATUS],
    ["src/assets/icon.svg", []],
    ["src/styles/example.css", []],
    ["docs/docs/guide.md", []],
    ["i18next.config.ts", EXTRACT_AND_STATUS],
    [
      "src/features/ImportExport/DataBackup.search.ts",
      EXTRACT_STATUS_AND_INTEGRITY,
    ],
    [
      "tests/features/OptionsSearch/searchRegistryKeys.test.ts",
      [["run", "i18n:integrity"]],
    ],
    ["scripts/run-i18n-check-if-staged.mjs", EXTRACT_STATUS_AND_INTEGRITY],
  ])("selects checks for %s", (file, expectedCalls) => {
    const repo = createRepository()
    repo.write(file)
    repo.git("add", ".")
    const result = repo.run("run-i18n-check-if-staged.mjs")
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls.slice(0, 2).sort()).toEqual(expectedCalls.slice(0, 2))
    expect(result.calls.slice(2)).toEqual(expectedCalls.slice(2))
  })

  it.each(["delete", "rename"])(
    "checks a %s of the last source input",
    (operation) => {
      const repo = createRepository()
      repo.write("src/示例 input.ts")
      repo.commit()
      if (operation === "delete") repo.git("rm", "src/示例 input.ts")
      else repo.git("mv", "src/示例 input.ts", "README.example.md")
      const result = repo.run("run-i18n-check-if-staged.mjs")
      expect(result.status).toBe(0)
      expect(result.calls.sort()).toEqual(EXTRACT_AND_STATUS)
    },
  )

  it("interrupts both pnpm subtrees without starting registry", () => {
    const repo = createRepository(`
      require("node:child_process").spawn(process.execPath, ["-e",
        'require("node:fs").writeFileSync(process.argv[1], ""); setTimeout(() => console.log("orphan"), 10000)',
        process.argv[3] === "i18n:status" ? "status" : "extract"
      ], {stdio: "inherit"})
    `)
    repo.write("src/locales/en/example.json")
    repo.write(
      "interrupt.cjs",
      `
      if (process.argv[1].endsWith("run-i18n-check-if-staged.mjs")) {
        const fs = require("node:fs")
        const timer = setInterval(() => {
          if (fs.existsSync("extract") && fs.existsSync("status")) {
            clearInterval(timer)
            // Windows process.kill would bypass Node's signal handlers.
            process.emit("SIGINT", "SIGINT")
          }
        }, 10)
        timer.unref()
      }
    `,
    )
    repo.git("add", ".")
    repo.env.NODE_OPTIONS = "--require=./interrupt.cjs"
    const result = repo.run("run-i18n-check-if-staged.mjs")
    expect(result.stdout).not.toContain("orphan")
    expect(result.status).toBe(130)
    expect(result.calls.sort()).toEqual(EXTRACT_AND_STATUS)
  })

  it.each([
    [7, 0, 7],
    [0, 9, 9],
    [7, 9, 7],
  ])(
    "drains both checks on failure (%i, %i) before blocking registry",
    (extract, status, code) => {
      const repo = createRepository(`
      const extraction = process.argv[3] === "i18n:extract:ci"
      if (extraction) {
        const fs = require("node:fs")
        const deadline = Date.now() + 3000
        while (!fs.existsSync("status-started")) {
          if (Date.now() > deadline) process.exit(99)
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10)
        }
        console.log("extraction output")
        process.exit(${extract})
      }
      require("node:fs").writeFileSync("status-started", "")
      console.error("status diagnostic")
      process.exit(${status})
    `)
      repo.write("src/locales/en/example.json")
      repo.git("add", ".")
      const result = repo.run("run-i18n-check-if-staged.mjs")
      expect(result.status).toBe(code)
      expect(result.stdout).toContain("extraction output")
      expect(result.stderr).toContain("status diagnostic")
      expect(result.calls.sort()).toEqual(EXTRACT_AND_STATUS)
    },
  )
})

describe("permission warning validation", () => {
  const GATE = [
    [
      "exec",
      "playwright",
      "test",
      "e2e/extensionPermissionWarnings.spec.ts",
      "--project=chromium",
      "--workers=1",
      "--output=test-results/permission-warning-check",
    ],
  ]
  it.each([
    "wxt.config.ts",
    "src/entrypoints/content/index.ts",
    "src/entrypoints/new.content.ts",
    "plugins/manifest.ts",
    "package.json",
    "e2e/fixtures/permission-warnings-baseline.json",
  ])("requires the real-browser warning gate for %s", (file) => {
    const repo = createRepository()
    repo.write(file)
    repo.git("add", ".")
    const result = repo.run("run-permission-warning-check.mjs", "", 0, [
      "--staged",
    ])
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual(GATE)
  })
  it("skips unrelated staged changes", () => {
    const repo = createRepository()
    repo.write("src/features/example.ts")
    repo.git("add", ".")
    const result = repo.run("run-permission-warning-check.mjs", "", 0, [
      "--staged",
    ])
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([])
  })
  it.each(["delete", "rename"])(
    "still checks when a manifest input is removed by %s",
    (operation) => {
      const repo = createRepository()
      repo.write("plugins/manifest input.ts")
      repo.commit()
      if (operation === "delete") repo.git("rm", "plugins/manifest input.ts")
      else repo.git("mv", "plugins/manifest input.ts", "notes.md")
      const result = repo.run("run-permission-warning-check.mjs", "", 0, [
        "--staged",
      ])
      expect(result.status).toBe(0)
      expect(result.calls).toEqual(GATE)
    },
  )
  it("does not validate unstaged permission inputs as if they were committed", () => {
    const repo = createRepository()
    repo.write("wxt.config.ts", "staged permissions")
    repo.git("add", ".")
    repo.write("wxt.config.ts", "different permissions")
    const result = repo.run("run-permission-warning-check.mjs", "", 0, [
      "--staged",
    ])
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain("unstaged")
    expect(result.calls).toEqual([])
  })
  it("propagates browser-check failure", () => {
    const repo = createRepository()
    const result = repo.run("run-permission-warning-check.mjs", "", 1)
    expect(result.status).not.toBe(0)
    expect(result.calls).toEqual(GATE)
  })
})

describe("push validation", () => {
  const update = (head: string, base: string, ref = "refs/heads/main") =>
    `${ref} ${head} ${ref} ${base}\n`

  it("skips a known documentation-only range despite unrelated local source edits", () => {
    const repo = createRepository()
    repo.write("docs/docs/guide.md")
    const head = repo.commit()
    repo.write("src/unrelated.ts")
    const result = repo.run(
      "run-push-check-if-needed.mjs",
      update(head, repo.base),
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([])
  })

  it("checks source changes before the final documentation commit", () => {
    const repo = createRepository()
    repo.write("src/example.ts")
    repo.commit()
    repo.write("README.md", "updated\n")
    const head = repo.commit()
    const result = repo.run(
      "run-push-check-if-needed.mjs",
      update(head, repo.base),
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })

  it("checks all pushed refs once, including a non-HEAD source branch", () => {
    const repo = createRepository()
    repo.write("src/example.ts")
    const sourceHead = repo.commit()
    repo.git("checkout", "--detach", repo.base)
    repo.write("README.md", "updated\n")
    const docsHead = repo.commit()
    const result = repo.run(
      "run-push-check-if-needed.mjs",
      update(docsHead, repo.base) +
        update(sourceHead, repo.base, "refs/heads/feature"),
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })

  it.each(["src/contract.md", "docs/scripts/check.mjs", "package.json"])(
    "checks non-prose inputs such as %s",
    (file) => {
      const repo = createRepository()
      repo.write(file)
      const head = repo.commit()
      const result = repo.run(
        "run-push-check-if-needed.mjs",
        update(head, repo.base),
      )
      expect(result.status).toBe(0)
      expect(result.calls).toEqual([["run", "validate:push"]])
    },
  )

  it("checks source renamed into documentation", () => {
    const repo = createRepository()
    repo.write("src/example.ts")
    const base = repo.commit()
    repo.git("mv", "src/example.ts", "README.example.md")
    const head = repo.commit()
    const result = repo.run("run-push-check-if-needed.mjs", update(head, base))
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })

  it.each(["new-ref", "missing-base", "missing-input", "malformed-input"])(
    "runs the full gate for %s",
    (scenario) => {
      const repo = createRepository()
      const input =
        scenario === "new-ref"
          ? update(repo.base, zeroSha)
          : scenario === "missing-base"
            ? update(repo.base, "1".repeat(40))
            : scenario === "malformed-input"
              ? "unexpected\n"
              : ""
      const result = repo.run("run-push-check-if-needed.mjs", input)
      expect(result.status).toBe(0)
      expect(result.calls).toEqual([["run", "validate:push"]])
    },
  )

  it("skips deletion-only pushes", () => {
    const repo = createRepository()
    const result = repo.run(
      "run-push-check-if-needed.mjs",
      update(zeroSha, repo.base),
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([])
  })

  it("propagates a failed full gate", () => {
    const repo = createRepository()
    const result = repo.run("run-push-check-if-needed.mjs", "", 1)
    expect(result.status).not.toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })

  it("runs the full gate without hanging when stdin is an open pipe with no input", () => {
    const repo = createRepository()
    const result = repo.runWithOpenPipe("run-push-check-if-needed.mjs")
    expect(result.error).toBeUndefined()
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })

  it("runs the full gate when stdin times out after partial documentation input", async () => {
    const repo = createRepository()
    repo.write("docs/docs/guide.md")
    const head = repo.commit()
    const docUpdate = update(head, repo.base)
    const result = await repo.runWithPartialOpenPipe(
      "run-push-check-if-needed.mjs",
      docUpdate,
    )
    expect(result.status).toBe(0)
    expect(result.calls).toEqual([["run", "validate:push"]])
  })
})
