import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"

const script = path.resolve("scripts/run-format-check.mjs")
let root: string

/** Write a fixture relative to the isolated project. */
function write(file: string, contents: string) {
  const target = path.join(root, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, contents)
}

/** Run the real CLI and return its diagnostics. */
function run(...args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env: { ...process.env, CI: "" },
    encoding: "utf8",
  })
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), "format-check-"))
  write("node_modules/@tailwindcss/typography/package.json", "{}")
  write("node_modules/tailwindcss/package.json", "{}")
  write("pnpm-lock.yaml", "lockfileVersion: '9.0'\n")
  write("main.css", '@import "./nested/tokens.css";')
  write("nested/tokens.css", "@theme { --color-primary: red; }")
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it("keeps reporting syntax errors after a previously clean file changes", () => {
  write(".prettierignore", "*\n!*.js\n")
  write(
    ".prettierrc.mjs",
    'export default { plugins: [], tailwindStylesheet: "./main.css", semi: false }',
  )
  write("example.js", "const valid = true\n")
  expect(run().status).toBe(0)
  write("example.js", "const valid =\n")
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = run()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("SyntaxError")
  }
})

it("reuses clean results only while formatter inputs match", () => {
  const check = (...args: string[]) => {
    const marker = path.join(root, "parsed.log")
    rmSync(marker, { force: true })
    const result = run(...args)
    expect(result.status, result.stderr).toBe(0)
    return existsSync(marker)
  }
  write(".prettierignore", "*\n!*.sample\n")
  write(
    "node_modules/recording/package.json",
    '{"main":"index.js","version":"1"}',
  )
  write(
    "node_modules/recording/index.js",
    `
    exports.languages = [{ name: "Sample", parsers: ["sample"], extensions: [".sample"] }]
    exports.parsers = { sample: {
      astFormat: "sample", locStart: () => 0, locEnd: () => 1,
      parse(text) {
        require("node:fs").writeFileSync("parsed.log", "")
        return { text }
      },
    } }
    exports.printers = { sample: { print: path => path.node.text } }
  `,
  )
  write(
    ".prettierrc.mjs",
    'export default { plugins: ["recording"], tailwindStylesheet: "./main.css" }',
  )
  write("valid.sample", "one\n")
  expect(check()).toBe(true)
  expect(check()).toBe(false)
  const cache = "node_modules/.cache/format-check"
  const [file] = readdirSync(path.join(root, cache))
  if (!file) throw new Error("Expected a populated format cache")
  write(path.join(cache, file), "truncated[")
  expect(check()).toBe(true)
  expect(check()).toBe(false)
  write("valid.sample", "two\n")
  expect(check()).toBe(true)
  expect(check("--no-cache")).toBe(true)
  expect(check()).toBe(false)
  for (const [file, value] of [
    ["pnpm-lock.yaml", "lockfileVersion: '9.1'"],
    [
      "node_modules/recording/package.json",
      '{"main":"index.js","version":"2"}',
    ],
    [
      ".prettierrc.mjs",
      'export default { plugins: ["recording"], tailwindStylesheet: "./main.css" } // updated',
    ],
    ["main.css", '@import "./nested/tokens.css"; @theme { --spacing: 1rem; }'],
    ["nested/tokens.css", "@theme { --color-primary: blue; }"],
  ] as const) {
    write(file, value)
    expect(check(), file).toBe(true)
  }
})
