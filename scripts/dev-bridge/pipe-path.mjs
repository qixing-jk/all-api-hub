import { createHash } from "node:crypto"
import { chmod, lstat, mkdir } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import process from "node:process"

const rootDirectory = path.join(
  process.env.LOCALAPPDATA ?? path.join(os.homedir(), ".local", "share"),
  "all-api-hub",
  "dev-bridge",
)

export function getPipePath(
  installationId,
  {
    platform = process.platform,
    root = rootDirectory,
    tempDirectory = os.tmpdir(),
    userId = process.getuid?.(),
  } = {},
) {
  const hash = createHash("sha256").update(installationId).digest("hex")
  if (platform === "win32")
    return `\\\\.\\pipe\\aah-dev-bridge-${hash.slice(0, 12)}`

  const pathLimit = platform === "linux" ? 107 : 103
  const fullPath = path.join(root, installationId, "bridge.sock")
  if (Buffer.byteLength(fullPath) < pathLimit) return fullPath

  const shortenedPath = path.join(root, "s", `${hash.slice(0, 16)}.sock`)
  if (Buffer.byteLength(shortenedPath) < pathLimit) return shortenedPath

  if (userId === undefined)
    throw new Error("Cannot create a private Unix domain socket directory")
  const temporaryPath = path.join(
    tempDirectory,
    `aah-${userId}`,
    `${hash.slice(0, 16)}.sock`,
  )
  if (Buffer.byteLength(temporaryPath) < pathLimit) return temporaryPath

  throw new Error("Cannot create a short enough Unix domain socket path")
}

export async function ensurePrivatePipeDirectory(pipePath) {
  if (process.platform === "win32") return
  const directory = path.dirname(pipePath)
  const userId = process.getuid?.()
  if (userId === undefined)
    throw new Error("Cannot verify Unix domain socket ownership")

  try {
    await mkdir(directory, { recursive: true, mode: 0o700 })
  } catch (error) {
    if (error?.code !== "EEXIST") throw error
  }
  const info = await lstat(directory)
  if (!info.isDirectory() || info.uid !== userId)
    throw new Error("Unix domain socket directory is not owned by this user")
  await chmod(directory, 0o700)
  const privateInfo = await lstat(directory)
  if (privateInfo.uid !== userId || (privateInfo.mode & 0o077) !== 0)
    throw new Error("Unix domain socket directory is not private")
}

export async function verifyPrivatePipePath(pipePath) {
  if (process.platform === "win32") return
  const userId = process.getuid?.()
  if (userId === undefined)
    throw new Error("Cannot verify Unix domain socket ownership")

  const directory = await lstat(path.dirname(pipePath))
  if (
    !directory.isDirectory() ||
    directory.uid !== userId ||
    (directory.mode & 0o077) !== 0
  )
    throw new Error("Unix domain socket directory is not private")

  const socket = await lstat(pipePath)
  if (
    !socket.isSocket() ||
    socket.uid !== userId ||
    (socket.mode & 0o077) !== 0
  )
    throw new Error("Unix domain socket is not owned by this user")
}
