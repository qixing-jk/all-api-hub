import { spawnSync } from "node:child_process"
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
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
function runWithEnv(env: NodeJS.ProcessEnv, args: string[]) {
  return spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env: { ...process.env, CI: "", ...env },
    encoding: "utf8",
  })
}

/** Default local invocation. */
function run(...args: string[]) {
  return runWithEnv({}, args)
}

/** Exercise JavaScript parsing while keeping the fixture's helper files out. */
function configureJavaScript(plugins: string[] = []) {
  write(".prettierignore", "*\n!*.js\n")
  write(
    ".prettierrc.mjs",
    `export default { plugins: ${JSON.stringify(plugins)}, tailwindStylesheet: "./main.css", semi: false }`,
  )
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
  configureJavaScript()
  write("example.js", "const valid = true\n")
  expect(run().status).toBe(0)
  write("example.js", "const valid =\n")
  for (let attempt = 0; attempt < 2; attempt++) {
    const result = run()
    expect(result.status).toBe(2)
    expect(result.stderr).toContain("SyntaxError")
  }
})

it.each([false, true])(
  "does not cache a file edited while parsing (other warnings: %s)",
  (withWarnings) => {
    configureJavaScript(["editing"])
    write("node_modules/editing/package.json", '{"main":"index.js"}')
    const babel = path.resolve("node_modules/prettier/plugins/babel.js")
    write(
      "node_modules/editing/index.js",
      `
      const fs = require("node:fs")
      const { babel } = require(${JSON.stringify(babel)}).parsers
      exports.parsers = { babel: {
        ...babel,
        preprocess(text, options) {
          if (text === "const aa = 1\\n") {
            const stat = fs.statSync(options.filepath)
            fs.writeFileSync(options.filepath, "const aa = ;\\n")
            fs.utimesSync(options.filepath, stat.atime, stat.mtime)
          }
          return text
        },
      } }
    `,
    )
    if (withWarnings) write("warning.js", "let x=42\n")
    write("example.js", "const aa = 0\n")
    const expected = withWarnings ? 1 : 0
    expect(run().status).toBe(expected)
    write("example.js", "const aa = 1\n")
    const edited = run()
    expect(edited.status, edited.stderr).toBe(expected)
    expect(readFileSync(path.join(root, "example.js"), "utf8")).toBe(
      "const aa = ;\n",
    )
    const retries = [run(), run(), run("--no-cache")]
    expect(retries.map((result) => result.status)).toEqual([2, 2, 2])
    for (const result of retries) {
      expect(result.stderr).toContain("SyntaxError")
    }
  },
)

it.each([
  { ci: "1", args: [] },
  { ci: "", args: ["--no-cache"] },
  { ci: "", args: [] },
])(
  "can still check files without the cache compiler (CI=$ci, args=$args)",
  ({ ci, args }) => {
    configureJavaScript()
    write("example.js", "let x=42\n")
    write(
      "missing.cjs",
      `
    require("node:module").registerHooks({
      resolve(id, context, next) {
        if (id.startsWith("lightningcss-") || id.startsWith("../lightningcss.")) {
          throw new Error("missing lightningcss binding")
        }
        return next(id, context)
      },
    })
  `,
    )
    const result = runWithEnv(
      { CI: ci, NODE_OPTIONS: "--require=./missing.cjs" },
      args,
    )
    expect(result.status).toBe(1)
    expect(result.stderr).toContain("example.js")
    expect(result.stderr).toContain("Code style issues found")
    expect(result.stderr.includes("missing lightningcss binding")).toBe(
      !ci && !args.length,
    )
  },
)

it.each(["nested/tokens.css", "node_modules/theme/tokens.css"])(
  "discards results when %s changes and is restored during formatting",
  (stylesheet) => {
    write(".prettierignore", "*\n!*.html\n")
    write(
      ".prettierrc.mjs",
      'export default { plugins: ["sorting"], tailwindStylesheet: "./main.css" }',
    )
    write("main.css", `@import "./${stylesheet}";`)
    write(stylesheet, "@utility later { color: blue; }")
    write("page.html", '<div class="later flex"></div>\n')
    // Temporarily remove a utility only while the real sorter is running.
    const sorter = import.meta.resolve("prettier-plugin-tailwindcss")
    write("node_modules/sorting/package.json", '{"main":"index.mjs"}')
    write(
      "node_modules/sorting/index.mjs",
      `
    export * from ${JSON.stringify(sorter)}
    import fs from "node:fs"
    if (process.env.FORMAT_TEST_EDIT_STYLES) {
      const file = ${JSON.stringify(stylesheet)}
      const original = fs.readFileSync(file)
      const stat = fs.statSync(file)
      fs.writeFileSync(file, "/* temporary */")
      process.once("exit", () => {
        fs.writeFileSync(file, original)
        fs.utimesSync(file, stat.atime, stat.mtime)
      })
    }
    `,
    )
    const edited = runWithEnv({ FORMAT_TEST_EDIT_STYLES: "1" }, [])
    expect(edited.status, edited.stderr).toBe(0)
    const retries = [run("--no-cache"), run()]
    expect(retries.map((result) => result.status)).toEqual([1, 1])
    for (const result of retries) {
      expect(result.stderr).toContain("page.html")
    }
  },
)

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
        const fs = require("node:fs")
        fs.writeFileSync("parsed.log", "")
        // Another pnpm install can touch metadata on a shared package.
        const manifest = "node_modules/recording/package.json"
        const stat = fs.statSync(manifest)
        fs.utimesSync(manifest, stat.atime, stat.mtime)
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
