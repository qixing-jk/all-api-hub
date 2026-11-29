import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

const repoRoot = fileURLToPath(new URL("../../", import.meta.url))

function git(...args: string[]) {
  return execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" })
}

describe("JetBrains worktree metadata", () => {
  it("keeps IDE-generated configuration out of the Git index", () => {
    expect(git("ls-files", "--", ".idea")).toBe("")
  })

  it("ignores generated project files, modules and personal state", () => {
    const files = [
      ".idea/all-api-hub.iml",
      ".idea/modules.xml",
      ".idea/workspace.xml",
    ]
    const ignored = git("check-ignore", "--no-index", "--", ...files)

    expect(ignored.trim().split(/\r?\n/)).toEqual(files)
  })
})
