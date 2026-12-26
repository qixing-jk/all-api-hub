import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"

import { findTypographyViolations } from "./utils/typography.mjs"

const staged = process.argv.includes("--staged")
const maxBuffer = 32 * 1024 * 1024
const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer })

/** Fall back to git show for ambiguous input, oversized batches or unreadable blobs. */
function readStagedBatch(paths) {
  if (paths.length < 2 || paths.some((path) => path.includes("\n"))) return
  const { status, stdout, error } = spawnSync("git", ["cat-file", "--batch"], {
    input: paths.map((path) => `:${path}\n`).join(""),
    maxBuffer,
  })
  if (error || status !== 0) return

  // Git reports byte lengths. Decode each source only after locating its end.
  const lineFeed = 0x0a
  const sources = new Map()
  let offset = 0
  for (const path of paths) {
    const headerEnd = stdout.indexOf(lineFeed, offset)
    if (headerEnd === -1) return
    const header = stdout.toString("ascii", offset, headerEnd)
    const match = /^[\da-f]+ blob (\d+)$/.exec(header)
    if (!match) return
    const start = headerEnd + 1
    const end = start + Number(match[1])
    if (stdout[end] !== lineFeed) return
    sources.set(path, stdout.toString("utf8", start, end))
    offset = end + 1
  }
  if (offset === stdout.length) return sources
}

const files = [
  ...new Set(
    git(
      ...(staged
        ? [
            "diff",
            "--cached",
            "--name-only",
            "--diff-filter=ACMR",
            "-z",
            "--",
            "src",
          ]
        : [
            "ls-files",
            "--cached",
            "--others",
            "--exclude-standard",
            "-z",
            "--",
            "src",
          ]),
    )
      .split("\0")
      .filter(
        (file) =>
          /\.(?:ts|tsx|css|html)$/u.test(file) && (staged || existsSync(file)),
      ),
  ),
]
const batch = staged ? readStagedBatch(files) : undefined
const errors = files.flatMap((file) => {
  const source = staged
    ? (batch?.get(file) ?? git("show", `:${file}`))
    : readFileSync(file, "utf8")
  return findTypographyViolations(file, source).map(
    ({ line, message }) => `${file}:${line}: ${message}`,
  )
})
if (errors.length) {
  console.error(errors.join("\n"))
  process.exitCode = 1
} else console.log(`Typography checked in ${files.length} source files.`)
