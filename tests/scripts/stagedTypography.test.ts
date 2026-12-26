import { execFileSync, spawnSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { expect, it, onTestFinished } from "vitest"

const guard = resolve("scripts/check-typography.mjs")

function createRepository() {
  const cwd = mkdtempSync(join(tmpdir(), "staged-typography-"))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  // Ignore the parent commit hook's repository and index.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  )
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd, env, stdio: "pipe" })
  git("init", "--quiet")
  mkdirSync(join(cwd, "src"))
  const write = (file: string, text: string) =>
    writeFileSync(join(cwd, file), text)
  const check = () => {
    const trace = join(cwd, "trace.log")
    writeFileSync(trace, "")
    const result = spawnSync(process.execPath, [guard, "--staged"], {
      cwd,
      env: { ...env, GIT_TRACE: trace },
      encoding: "utf8",
    })
    return { ...result, commands: readFileSync(trace, "utf8") }
  }
  return { git, write, check }
}

it("reads multiple staged sources in one Git batch and reports violations in index order", () => {
  const { git, write, check } = createRepository()
  const special = "src/a 中文 [1].html"
  write(special, "你好\ntext-[12px]")
  write("src/b.ts", "")
  write("src/c.css", ".c { font-size: 14px }")
  git("add", "src")
  write(special, "fixed")
  write("src/b.ts", 'const css = "text-[20px]"')

  const result = check()
  expect(result.status).toBe(1)
  expect(result.stderr.trim().split("\n")).toEqual([
    "src/a 中文 [1].html:2: Use shared text utilities for text-[12px]",
    "src/c.css:1: CSS typography must use shared tokens",
  ])
  expect(result.commands.match(/git cat-file --batch/g)).toHaveLength(1)
  expect(result.commands).not.toContain("git show")
})

it("keeps git show for a single eligible file", () => {
  const { git, write, check } = createRepository()
  write("src/a.html", "ok")
  write("src/b.md", "text-[12px]")
  git("add", "src")
  write("src/a.html", "text-[12px]")

  const result = check()
  expect(result.status).toBe(0)
  expect(result.stdout.trim()).toBe("Typography checked in 1 source files.")
  expect(result.commands).toContain("git show")
  expect(result.commands).not.toContain("cat-file")
})

it("fails on missing staged content and recovers after restaging", () => {
  const { git, write, check } = createRepository()
  write("src/a.html", "ok")
  write("src/b.html", "unwritten object")
  git("add", "src/a.html")
  const missing = git("hash-object", "src/b.html").toString().trim()
  git("update-index", "--add", "--cacheinfo", "100644", missing, "src/b.html")

  const result = check()
  expect(result.status).toBe(1)
  expect(result.stderr).toContain("git show :src/b.html")
  git("add", "src/b.html")
  expect(check().status).toBe(0)
})
