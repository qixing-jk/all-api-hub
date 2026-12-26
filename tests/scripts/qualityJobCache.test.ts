import { execFileSync } from "node:child_process"
import { mkdtempDisposableSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, matchesGlob, resolve } from "node:path"
import { describe, expect, it } from "vitest"

import packageJson from "~~/package.json"

const workflow = readFileSync(".github/workflows/quality.yml", "utf8")
const eslintCli = resolve("node_modules/eslint/bin/eslint.js")

function stagedEslint(file: string) {
  const command = Object.entries(packageJson["lint-staged"])
    .filter(([glob]) => matchesGlob(file, glob))
    .flatMap(([, tasks]) => tasks)
    .find((task) => task.startsWith("eslint "))
  if (!command) throw new Error(`Missing staged ESLint task for ${file}`)
  return `${command} ${file}`
}

/**
 * The quality job spends most of its time re-linting and re-checking files that did not
 * change. Both tools can skip that work, but only when the command enables it and CI
 * restores the files it writes — a mismatch silently costs the whole saving.
 */
describe("quality job caching", () => {
  it("restores the caches before the commands that write them", () => {
    const restore = workflow.indexOf("- name: Restore incremental type-check")
    expect(restore).toBeGreaterThan(-1)
    expect(restore).toBeLessThan(workflow.indexOf("run: pnpm compile"))
    expect(restore).toBeLessThan(workflow.indexOf("run: pnpm lint"))

    const step = workflow.slice(
      restore,
      workflow.indexOf("- name:", restore + 10),
    )
    expect(step).toContain("tsconfig.tsbuildinfo")
    expect(step).toContain(".eslintcache")
    // A key that only varies by commit would never hit, so reuse across commits and
    // bound the reuse to the tool configuration and dependency versions.
    expect(step).not.toContain("github.sha")
    expect(step).toContain("hashFiles('eslint.config.js'")
    expect(step).toContain("'pnpm-lock.yaml'")
    expect(step).toContain("restore-keys:")
    const key = step.match(/^ {10}key: (.+)$/m)?.[1]
    expect(key).toContain("github.run_id")
    expect(key).toContain("github.run_attempt")
    expect(step).toMatch(/restore-keys: \|\r?\n {12}quality-cache-.*hashFiles/u)
  })

  it("enables the caches in the scripts the job runs", () => {
    expect(packageJson.scripts.compile).toContain("--incremental")
    expect(packageJson.scripts.lint).toMatch(/(?:^|\s)--cache(?:\s|$)/u)
    expect(packageJson.scripts.lint).toContain("--cache-strategy content")
  })

  it.each([
    ["example.js", stagedEslint("example.js")],
    ["example.mjs", stagedEslint("example.mjs")],
    ["manual.js", packageJson.scripts["lint:fix"]],
  ])("fixes %s without deleting the full lint cache", (file, command) => {
    using fixture = mkdtempDisposableSync(join(tmpdir(), "eslint fixes "))
    const cwd = fixture.path
    const cache = join(cwd, ".eslintcache")
    const source = join(cwd, file)
    writeFileSync(cache, "full lint results")
    writeFileSync(source, "if (!!value) consume(value)")
    writeFileSync(
      join(cwd, "eslint.config.cjs"),
      'module.exports = [{ rules: { "no-extra-boolean-cast": "error" } }]',
    )

    // Uncached ESLint deletes its selected cache even when fixing one file.
    const [tool, ...args] = command.split(" ")
    expect(tool).toBe("eslint")
    expect(args).not.toContain("--cache")
    execFileSync(process.execPath, [eslintCli, ...args], { cwd })

    expect(readFileSync(source, "utf8")).toBe("if (value) consume(value)")
    expect(readFileSync(cache, "utf8")).toBe("full lint results")
  })

  it("keeps the cache files out of the repository", () => {
    const ignore = readFileSync(".gitignore", "utf8")
    expect(ignore).toMatch(/^\/tsconfig\.tsbuildinfo\r?$/m)
    expect(ignore).toMatch(/^\/\.eslintcache\r?$/m)
  })
})
