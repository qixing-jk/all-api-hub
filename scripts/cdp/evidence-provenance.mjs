import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { promisify } from "node:util"

import { readE2eBuildInputPaths } from "../../e2e/utils/e2eBuildInputs.shared.js"

/** Stable states for source/build evidence availability and metadata admission. */
const EVIDENCE_PROVENANCE_STATUSES = {
  Present: "present",
  Missing: "missing",
  Invalid: "invalid",
}

const execFileAsync = promisify(execFile)
const privateInput = (filename) =>
  /^\.env(?:\.|$)/.test(path.basename(filename))

/** Hash allowlisted source inputs or built artifacts without loading environment files. */
async function hashFiles(root, inputs) {
  const files = []
  const collect = async (relative) => {
    if (privateInput(relative)) return
    const absolute = path.resolve(root, relative)
    const stat = await fs.lstat(absolute).catch((error) => {
      if (error.code === "ENOENT") return undefined
      throw error
    })
    if (!stat) return
    if (stat.isSymbolicLink())
      throw new Error("Evidence inputs must not contain symlinks")
    if (stat.isFile()) files.push(relative.replaceAll(path.sep, "/"))
    else if (stat.isDirectory()) {
      const entries = await fs.readdir(absolute)
      for (const name of entries) {
        if ([".git", "node_modules", ".output"].includes(name)) continue
        await collect(path.join(relative, name))
      }
    }
  }
  for (const input of inputs) await collect(input)
  const hash = createHash("sha256").update(JSON.stringify([...inputs].sort()))
  for (const relative of [...new Set(files)].sort()) {
    hash.update(relative).update("\0")
    hash.update(await fs.readFile(path.resolve(root, relative))).update("\0")
  }
  return hash.digest("hex")
}

async function readBuildProvenance(extensionPath) {
  const manifestPath = path.join(extensionPath, "manifest.json")
  try {
    await fs.access(manifestPath)
  } catch (error) {
    if (error.code === "ENOENT")
      return {
        status: EVIDENCE_PROVENANCE_STATUSES.Missing,
        artifactHash: null,
      }
    throw error
  }
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"))
  let metadata = { status: EVIDENCE_PROVENANCE_STATUSES.Missing }
  try {
    const stamp = JSON.parse(
      await fs.readFile(
        path.join(extensionPath, ".aah-e2e-build.json"),
        "utf8",
      ),
    )
    metadata =
      stamp.version === 1 &&
      /^[0-9a-f]{64}$/.test(stamp.inputHash) &&
      /^[0-9a-f]{40}$/.test(stamp.gitHead)
        ? {
            status: EVIDENCE_PROVENANCE_STATUSES.Present,
            inputHash: stamp.inputHash,
            gitHead: stamp.gitHead,
            ...(typeof stamp.builtAt === "string"
              ? { builtAt: stamp.builtAt }
              : {}),
          }
        : { status: EVIDENCE_PROVENANCE_STATUSES.Invalid }
  } catch (error) {
    if (error.code !== "ENOENT")
      metadata = { status: EVIDENCE_PROVENANCE_STATUSES.Invalid }
  }
  return {
    status: EVIDENCE_PROVENANCE_STATUSES.Present,
    artifactHash: await hashFiles(extensionPath, ["."]),
    manifestVersion:
      typeof manifest.version === "string" ? manifest.version : undefined,
    metadata,
  }
}

/** Capture revision, dirty paths and source/build fingerprints before browser setup. */
export async function captureEvidenceProvenance({
  cwd = process.cwd(),
  extensionPath,
}) {
  // The explicit checkout owns this read. Hook-exported repository/index
  // variables must not redirect it to a different repository or staged tree.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)),
  )
  const [head, status, policy, build] = await Promise.all([
    execFileAsync("git", ["rev-parse", "HEAD"], { cwd, env }),
    execFileAsync(
      "git",
      ["status", "--porcelain=v1", "-z", "--untracked-files=all"],
      { cwd, env },
    ),
    readE2eBuildInputPaths(cwd),
    readBuildProvenance(extensionPath),
  ])
  const records = status.stdout.split("\0").filter(Boolean)
  const dirtyPaths = []
  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    dirtyPaths.push(record.slice(3))
    if (/[RC]/.test(record.slice(0, 2))) dirtyPaths.push(records[++index])
  }
  const excludedInputPaths = policy.filter(privateInput)
  const inputs = policy.filter((entry) => !privateInput(entry))
  return {
    capturedAt: new Date().toISOString(),
    source: {
      gitHead: head.stdout.trim(),
      dirtyPaths: [...new Set(dirtyPaths)].sort(),
      inputHash: await hashFiles(cwd, inputs),
      excludedInputPaths,
    },
    build,
  }
}
