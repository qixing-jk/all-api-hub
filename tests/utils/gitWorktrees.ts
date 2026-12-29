import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"

/** Set up a real non-main checkout and linked branch inside a temporary root. */
export async function createGitWorktrees(root: string) {
  const primary = path.join(root, "主 checkout")
  const linked = path.join(root, "分支 checkout")
  await fs.mkdir(primary)
  const gitEnv = { ...process.env }
  for (const key of execFileSync("git", ["rev-parse", "--local-env-vars"], {
    encoding: "utf8",
  })
    .trim()
    .split(/\r?\n/u)) {
    delete gitEnv[key]
  }
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", primary, ...args], {
      stdio: "pipe",
      env: gitEnv,
    })
  git("init", "-b", "trunk")
  git(
    "-c",
    "user.name=Worktree Test",
    "-c",
    "user.email=env@example.com",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "--allow-empty",
    "-m",
    "fixture",
  )
  git("worktree", "add", "-b", "feature", linked)
  // Subprocesses running in either checkout need the same Git isolation.
  return { primary, linked, gitEnv }
}
