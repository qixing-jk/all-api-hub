import { createHash } from "node:crypto"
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

  const temporaryPath = path.join(
    tempDirectory,
    "aah",
    `${hash.slice(0, 16)}.sock`,
  )
  if (Buffer.byteLength(temporaryPath) < pathLimit) return temporaryPath

  throw new Error("Cannot create a short enough Unix domain socket path")
}
