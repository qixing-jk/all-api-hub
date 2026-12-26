import { exec } from "node:child_process"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { promisify } from "node:util"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { scripts } from "~~/package.json"
import { createGitWorktrees } from "~~/tests/utils/gitWorktrees"

const run = promisify(exec)
const cache = "tsconfig.tsbuildinfo"
const validDependency = "export const value = 1"

/** Exercise the package command with its original quoting and extra arguments. */
function compile(cwd: string, args = "--pretty false", ci = "") {
  return run(`${scripts.compile} ${args}`, {
    cwd,
    env: { ...process.env, CI: ci },
    windowsHide: true,
  })
}

describe("pnpm compile in a linked worktree", () => {
  let root: string
  let primary: string
  let linked: string
  let source: string
  let target: string

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "aah-compile-"))
    const worktrees = await createGitWorktrees(root)
    primary = worktrees.primary
    linked = worktrees.linked
    for (const cwd of [primary, linked]) {
      await fs.symlink(
        path.resolve("scripts"),
        path.join(cwd, "scripts"),
        "junction",
      )
      await fs.mkdir(path.join(cwd, "node_modules"))
      await fs.symlink(
        path.resolve("node_modules/@typescript"),
        path.join(cwd, "node_modules/@typescript"),
        "junction",
      )
      await fs.writeFile(
        path.join(cwd, "tsconfig.json"),
        '{"files":["index.ts"],"compilerOptions":{"skipLibCheck":true}}',
      )
      await fs.writeFile(path.join(cwd, "dep.ts"), validDependency)
      await fs.writeFile(
        path.join(cwd, "index.ts"),
        'import { value } from "./dep"; export const result: number = value',
      )
    }
    await compile(primary)
    source = await fs.readFile(path.join(primary, cache), "utf8")
    target = path.join(linked, cache)
  })

  beforeEach(async () => {
    await fs.writeFile(path.join(primary, cache), source)
    await fs.rm(target, { force: true })
    await fs.writeFile(path.join(linked, "dep.ts"), validDependency)
  })

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true })
  })

  it("seeds a complete private copy and checks changed dependencies on the branch", async () => {
    // --version exits without writing build info, exposing exactly what was seeded.
    await Promise.all([
      compile(linked, "--version"),
      compile(linked, "--version"),
    ])
    expect(await fs.readFile(target, "utf8")).toBe(source)
    expect((await fs.lstat(target)).nlink).toBe(1)
    await fs.writeFile(
      path.join(linked, "dep.ts"),
      'export const value = "wrong"',
    )
    await expect(compile(linked)).rejects.toMatchObject({
      code: 1,
      stdout: expect.stringMatching(/index\.ts\(1,\d+\): error TS2322/u),
    })
    expect(await fs.readFile(path.join(primary, cache), "utf8")).toBe(source)
    await fs.writeFile(path.join(linked, "dep.ts"), validDependency)
    await expect(compile(linked)).resolves.toMatchObject({ stdout: "" })
  })

  it("preserves a local cache and leaves CI cache restoration to the workflow", async () => {
    await compile(linked, "--version", "true")
    await expect(fs.stat(target)).rejects.toMatchObject({ code: "ENOENT" })
    await fs.writeFile(target, "local")
    await compile(linked, "--version")
    expect(await fs.readFile(target, "utf8")).toBe("local")
  })

  it("skips absent, truncated and incompatible caches without blocking a cold compile", async () => {
    const primaryCache = path.join(primary, cache)
    await fs.unlink(primaryCache)
    await compile(linked, "--version")
    await expect(fs.stat(target)).rejects.toMatchObject({ code: "ENOENT" })
    const info = JSON.parse(source)
    for (const invalid of [
      source.slice(0, -10),
      JSON.stringify({ ...info, version: "0.0.0" }),
      JSON.stringify({ version: info.version }),
    ]) {
      await fs.writeFile(primaryCache, invalid)
      await compile(linked, "--version")
      await expect(fs.stat(target)).rejects.toMatchObject({ code: "ENOENT" })
    }
    await expect(compile(linked)).resolves.toMatchObject({ stdout: "" })
  })
})
