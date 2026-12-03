import { createHash } from "node:crypto"
import { mkdir } from "node:fs/promises"
import net from "node:net"
import os from "node:os"
import path from "node:path"
import process from "node:process"

import { readOption } from "./arguments.mjs"

const args = process.argv.slice(2)
const installationId = readOption(args, "--installation-id")
const raw = args.includes("--raw")
const accountRefValue = readOption(args, "--account-ref")
const accountRef = accountRefValue ? Number(accountRefValue) : undefined
const scopes = []
for (let index = 0; index < args.length; index++) {
  if (args[index] === "--scope" && args[index + 1]) scopes.push(args[index + 1])
}
if (
  !installationId ||
  !/^[0-9a-f-]{36}$/i.test(installationId) ||
  scopes.length === 0
)
  throw new Error(
    "Usage: pnpm dev:bridge:read -- --installation-id <id> --scope accounts [--scope configs]",
  )
const root =
  process.env.LOCALAPPDATA ?? path.join(os.homedir(), ".local", "share")
if (
  scopes.some(
    (scope) =>
      ![
        "accounts",
        "configs",
        "diagnostics",
        "preferences",
        "runtime",
      ].includes(scope),
  )
)
  throw new Error("Unsupported bridge scope")
if (
  raw &&
  (scopes.length !== 1 ||
    scopes[0] !== "accounts" ||
    !Number.isSafeInteger(accountRef) ||
    accountRef < 1)
)
  throw new Error(
    "Raw reads require --scope accounts and one positive --account-ref value",
  )
if (!process.env.AAH_DEV_BRIDGE_TOKEN)
  throw new Error(
    "Set AAH_DEV_BRIDGE_TOKEN in this agent or MCP server environment before reading bridge data",
  )
const pipePath =
  process.platform === "win32"
    ? `\\\\.\\pipe\\aah-dev-bridge-${createHash("sha256").update(installationId).digest("hex").slice(0, 12)}`
    : path.join(
        root,
        "all-api-hub",
        "dev-bridge",
        installationId,
        "bridge.sock",
      )
if (process.platform !== "win32")
  await mkdir(path.dirname(pipePath), { recursive: true, mode: 0o700 })
let response
try {
  response = await new Promise((resolve, reject) => {
    const socket = net.createConnection(pipePath)
    let output = ""
    socket.setEncoding("utf8")
    socket.on("connect", () =>
      socket.write(
        `${JSON.stringify({
          scopes,
          client: process.env.AAH_DEV_BRIDGE_CLIENT ?? "cli",
          token: process.env.AAH_DEV_BRIDGE_TOKEN,
          ...(raw ? { raw: true, accountRef } : {}),
        })}\n`,
      ),
    )
    socket.on("data", (chunk) => {
      output += chunk
      const newline = output.indexOf("\n")
      if (newline >= 0) {
        socket.end()
        try {
          resolve(JSON.parse(output.slice(0, newline)))
        } catch (error) {
          reject(error)
        }
      }
    })
    socket.on("error", reject)
  })
} catch (error) {
  process.exitCode = 2
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`BRIDGE_UNAVAILABLE: ${message}\n`)
}
if (!response) process.exit(process.exitCode)
if (response.status !== 200) {
  process.exitCode = 2
  process.stderr.write(`${response.error ?? "SCOPE_NOT_AUTHORIZED"}\n`)
} else {
  process.stdout.write(`${JSON.stringify(response.snapshots, null, 2)}\n`)
}
