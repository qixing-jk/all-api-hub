import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(__dirname, "..", "..")

/** Name of the current worktree (the last path segment of the checkout). */
export const WORKTREE_NAME = path.basename(repoRoot)

const SHARED_PROFILE_NAME = "dev-browser"
const DEFAULT_CDP_PORT = 9222

/**
 * Worktree isolation is the default. An explicit false value selects the
 * global shared profile for callers that need cross-worktree state.
 *
 * `AAH_DEV_PROFILE_PER_WORKTREE=0` selects the global profile. The legacy
 * `AAH_ISOLATE_PROFILE` and `--isolate` flag can explicitly select worktree mode.
 */
export function isIsolatedDevProfile() {
  const flag = process.env.AAH_DEV_PROFILE_PER_WORKTREE
  if (flag !== undefined && flag !== "") {
    return flag !== "0" && flag.toLowerCase() !== "false"
  }
  const legacy = process.env.AAH_ISOLATE_PROFILE
  return (
    legacy === undefined || legacy === "" || legacy === "1" || legacy === "true"
  )
}

/**
 * Cross-platform base directory that holds all All API Hub dev profiles.
 * `${base}/dev-browser` is the optional shared profile.
 */
function devProfilesBaseDir() {
  const home = os.homedir()
  const platform = os.platform()
  if (platform === "win32") {
    const localAppData =
      process.env.LOCALAPPDATA || path.join(home, "AppData", "Local")
    return path.join(localAppData, "AllApiHub")
  } else if (platform === "darwin") {
    return path.join(home, "Library", "Application Support", "AllApiHub")
  }
  return path.join(home, ".config", "all-api-hub")
}

/**
 * Resolve the dev browser user-data directory.
 *
 * `AAH_DEV_PROFILE_DIR` always wins (explicit override). Otherwise the return
 * is local to the worktree by default, or global when isolation is disabled.
 * This is the canonical resolver:
 * launcher and sync both read the same directory so a synced profile is the
 * one the isolated browser actually uses.
 */
export function resolveDevProfileDir(checkoutRoot = repoRoot) {
  if (process.env.AAH_DEV_PROFILE_DIR) {
    return path.resolve(process.env.AAH_DEV_PROFILE_DIR)
  }
  if (!isIsolatedDevProfile()) {
    return path.join(devProfilesBaseDir(), SHARED_PROFILE_NAME)
  }
  const absoluteRoot = path.resolve(checkoutRoot)
  const canonicalRoot = fs.existsSync(absoluteRoot)
    ? fs.realpathSync.native(absoluteRoot)
    : absoluteRoot
  return path.join(canonicalRoot, ".browser-data", SHARED_PROFILE_NAME)
}

/**
 * Seed isolation from a CLI flag list so every later resolution in this process
 * (profile dir and CDP port) agrees. Call this before reading either value.
 * Returns whether the flag was present.
 */
export function applyIsolateFlag(args) {
  if (!Array.isArray(args)) return false
  if (args.includes("--shared")) {
    if (args.includes("--isolate")) {
      throw new Error("Choose either --shared or --isolate")
    }
    process.env.AAH_DEV_PROFILE_PER_WORKTREE = "0"
    return false
  }
  if (args.includes("--isolate")) {
    process.env.AAH_DEV_PROFILE_PER_WORKTREE = "1"
    return true
  }
  return false
}

/** Stable small hash (xorshift-ish) for deriving a per-worktree CDP port. */
function worktreeHash() {
  let h = 0
  const profile = resolveDevProfileDir()
  for (let i = 0; i < profile.length; i++) {
    h = (h * 31 + profile.charCodeAt(i)) >>> 0
  }
  return h
}

/**
 * Resolve the CDP port for the debug browser.
 *
 * `CDP_PORT` always wins. In an isolated profile the default is offset by the
 * profile path; collisions require an explicit free port. Isolated callers
 * verify profile ownership before using an existing listener.
 */
export function resolveCdpPort() {
  if (process.env.CDP_PORT) {
    const port = Number(process.env.CDP_PORT)
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("CDP_PORT must be an integer between 1 and 65535")
    }
    return port
  }
  if (!isIsolatedDevProfile()) {
    return DEFAULT_CDP_PORT
  }
  // Keep the shared port untouched. Explicit CDP_PORT resolves hash collisions.
  return DEFAULT_CDP_PORT + 1 + (worktreeHash() % 200)
}
