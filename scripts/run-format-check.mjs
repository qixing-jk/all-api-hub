import { spawnSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

/**
 * Prettier fingerprints each file and its options, but not installed plugins
 * or the design system used by the Tailwind class sorter.
 */
async function prepareCache() {
  const startedAt = Date.now()
  const { compile } = await import("@tailwindcss/node")
  const config = ".prettierrc.mjs"
  const { default: options } = await import(pathToFileURL(config).href)
  const from = path.resolve(options.tailwindStylesheet)
  const inputs = new Set([config, ".prettierignore", "pnpm-lock.yaml", from])
  for (const name of [
    ...options.plugins,
    "tailwindcss",
    "@tailwindcss/typography",
  ]) {
    inputs.add(path.join("node_modules", name, "package.json"))
  }

  // Let Tailwind resolve nested imports and package exports exactly as for CSS.
  await compile(readFileSync(from, "utf8"), {
    from,
    base: path.dirname(from),
    onDependency: (file) => inputs.add(file),
  })
  // Never reuse entries published before the concurrent-edit guard.
  const hash = createHash("sha256").update("v2\0").update(process.version)
  for (const file of [...inputs].sort()) {
    hash.update(file).update("\0").update(readFileSync(file)).update("\0")
  }

  const directory = "node_modules/.cache/format-check"
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, hash.digest("hex"))
  const temporary = path.join(directory, randomUUID())
  if (existsSync(file)) {
    const contents = readFileSync(file, "utf8")
    try {
      JSON.parse(contents)
      writeFileSync(temporary, contents)
    } catch (error) {
      // Prettier rejects truncated JSON before it even checks the first file.
      if (!(error instanceof SyntaxError)) throw error
    }
  }
  return { file, temporary, inputs, startedAt }
}

/**
 * Prettier 3.9 reads the file again when saving its checksum. An editor can
 * change a file after it was parsed, associating clean results with new text.
 * Check only entries carrying format results (the CLI also records ignored
 * paths), plus the external inputs used to build this cache namespace.
 */
async function inputsUnchanged({ temporary, inputs, startedAt }) {
  const { parse } = await import("flatted")
  const entries = parse(readFileSync(temporary, "utf8"))
  for (const { key, value } of entries) {
    if (value.data) inputs.add(key)
  }
  for (const file of inputs) {
    const stat = statSync(file, { throwIfNoEntry: false })
    // ctime also covers same-size rewrites that restore the original mtime.
    if (!stat || stat.mtimeMs >= startedAt || stat.ctimeMs >= startedAt)
      return false
  }
  return true
}

// Leave CI and explicit CLI options (including --no-cache) to Prettier.
const args = process.argv.slice(2)
let cache
if (!process.env.CI && !args.length) {
  try {
    cache = await prepareCache()
    args.push(
      "--cache",
      "--cache-strategy",
      "content",
      "--cache-location",
      cache.temporary,
    )
  } catch (error) {
    console.warn("Checking without the Prettier cache:", error.message)
  }
}

const cli = fileURLToPath(import.meta.resolve("prettier/bin/prettier.cjs"))
const result = spawnSync(process.execPath, [cli, "--check", ".", ...args], {
  stdio: "inherit",
})
// Prettier can save the new checksum with the old clean flag on a parse error.
// Publish only complete checks, including ordinary formatting warnings (1).
if (cache) {
  try {
    if (
      (result.status === 0 || result.status === 1) &&
      (await inputsUnchanged(cache))
    ) {
      renameSync(cache.temporary, cache.file)
    } else {
      rmSync(cache.temporary, { force: true })
    }
  } catch (error) {
    console.warn("Could not update the Prettier cache:", error.message)
  }
}
if (result.error) throw result.error
process.exitCode = result.status ?? 1
