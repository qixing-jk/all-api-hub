import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))
const scripts = path.join(root, "scripts")
let directory: string

function git(args: string[], input?: string) {
  // Commit hooks may export repository-local Git variables.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  )
  return execFileSync(
    "git",
    [
      "-c",
      `core.excludesFile=${path.join(directory, "empty-excludes")}`,
      ...args,
    ],
    { cwd: directory, env, input, encoding: "utf8" },
  )
}

function ignoredPaths(paths: string[]) {
  return git(
    [
      "check-ignore",
      "--no-index",
      "--non-matching",
      "--verbose",
      "-z",
      "--stdin",
    ],
    `${paths.join("\0")}\0`,
  )
    .split("\0")
    .flatMap((value, index, fields) =>
      index % 4 === 3 &&
      fields[index - 1] &&
      !fields[index - 1]?.startsWith("!")
        ? [value]
        : [],
    )
}

beforeAll(() => {
  directory = mkdtempSync(path.join(os.tmpdir(), "aah-artifact-ignore-"))
  git(["init", "--quiet", "--template="])
  mkdirSync(path.join(directory, ".scratch"))
  for (const file of [".gitignore", ".scratch/.gitignore"]) {
    copyFileSync(path.join(root, file), path.join(directory, file))
  }
})

afterAll(() => {
  if (directory) rmSync(directory, { recursive: true, force: true })
})

describe("scratch output in a fresh clone", () => {
  it("ignores the scratch paths documented or used by live runners", () => {
    const paths = new Set<string>()
    for (const filename of readdirSync(scripts)) {
      if (!/^test-.*(?:-e2e-live|-cdp)\.mjs$/.test(filename)) continue
      const source = readFileSync(path.join(scripts, filename), "utf8")
        .replace(/"\.scratch",\s*"([\w-]+)",\s*"([\w-]+)"/g, ".scratch/$1/$2")
        .replace(/\$\{[^}]+\}|<[^>\r\n]+>/g, "run")
      for (const [candidate] of source.matchAll(
        /\.scratch\/[\w-]+\/[\w./-]+/g,
      )) {
        paths.add(
          path.posix.extname(candidate)
            ? candidate
            : `${candidate}/sample.json`,
        )
      }
    }
    expect(paths.size).toBeGreaterThan(0)
    const legacyInput = ".scratch/vercel-ai-gateway/evidence/pat.txt"
    expect(
      [...paths].filter(
        (file) => file !== legacyInput && !file.includes("/artifacts/"),
      ),
    ).toEqual([])
    expect(new Set(ignoredPaths([...paths]))).toEqual(paths)
  })

  it("protects legacy private files while exposing reusable task documents", () => {
    const privatePaths = [
      ".scratch/nanogpt-adaptation/scripts/local-probe.mjs",
      ".scratch/relayfor-parity-audit/local-probe.mjs",
      ".scratch/vercel-ai-gateway/evidence/pat.txt",
      ".scratch/mobile-dev/edge/local-key.pem",
      ".scratch/issue-1670/screenshots/account.png",
      ".scratch/cubence-adaptation/evidence/ui-123/account.png",
      ".scratch/aimlapi-integration/evidence/account.png",
      ".scratch/aimlapi-integration/debug-local.mjs",
      ".scratch/flowbee-altcha/evidence/response.json",
      ".scratch/flowbee-altcha/live-session.mjs",
      ".scratch/flowbee-altcha/report.md",
      ".scratch/flowbee-altcha/prior/evidence/response.json",
      ".scratch/xingya-checkin/prior/evidence/response.json",
      ".scratch/new-task/scout-audit-20261130.md",
      ".envrc.local",
      ".scratch/pmplan/evidence/session.json",
      ".scratch/pmapi-integration/cdp-local.mjs",
      ".scratch/permission-upgrade/crx-chromium/active-profile.json",
      ".scratch/midcode-adaptation/accounts.json",
      ".scratch/new-task/artifacts/run/report.json",
    ]
    const visiblePaths = [
      ".scratch/new-task/spec.md",
      ".scratch/new-task/issues/01-followup.md",
      ".scratch/new-task/evidence/contract.md",
      ".scratch/aimlapi-integration/evidence/contract-probes.md",
      ".scratch/relayfor-parity-audit/spec.md",
      ".scratch/relayfor-parity-audit/issues/01-followup.md",
      ".scratch/midcode-adaptation/spec.md",
      ".scratch/midcode-adaptation/issues/01-followup.md",
    ]
    expect(ignoredPaths([...privatePaths, ...visiblePaths])).toEqual(
      privatePaths,
    )
  })
})
