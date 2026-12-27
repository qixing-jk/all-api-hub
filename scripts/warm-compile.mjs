import { randomUUID } from "node:crypto"
import {
  linkSync,
  lstatSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs"
import path from "node:path"
import { version } from "@typescript/native"

import { findPrimaryWorktree } from "./utils/local-env.mjs"

const cache = "tsconfig.tsbuildinfo"

/** Seed only a linked checkout. The compiler still owns all incremental checks. */
function warmCompile() {
  if (process.env.CI || lstatSync(cache, { throwIfNoEntry: false })) return
  if (!lstatSync(".git").isFile()) return

  const cwd = process.cwd()
  const primary = findPrimaryWorktree(cwd)
  if (!primary || !path.relative(cwd, primary)) return

  const source = path.join(primary, cache)
  if (!lstatSync(source).isFile()) return
  const contents = readFileSync(source, "utf8")
  const info = JSON.parse(contents)
  if (
    info.version !== version ||
    !Array.isArray(info.fileNames) ||
    !Array.isArray(info.fileInfos) ||
    info.fileNames.length !== info.fileInfos.length
  )
    return

  // Publish the finished local copy without replacing a concurrent winner.
  // Only the temporary copy and its destination ever share an inode.
  const temporary = `${cache}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, contents, { flag: "wx" })
    linkSync(temporary, cache)
  } finally {
    unlinkSync(temporary)
  }
}

try {
  warmCompile()
} catch {
  // Git, cache and filesystem failures must never prevent the normal compile.
}
