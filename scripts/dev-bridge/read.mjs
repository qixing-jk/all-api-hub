import process from "node:process"

import { readOption } from "./arguments.mjs"
import {
  ACCOUNT_SCOPE,
  INSTALLATION_ID_PATTERN,
  requestBridge,
  SCOPE_NOT_AUTHORIZED,
} from "./request.mjs"

// Keep the standalone reader usable without Node's TypeScript loader.
const supportedScopes = new Set([
  ACCOUNT_SCOPE,
  "configs",
  "diagnostics",
  "preferences",
  "runtime",
])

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
  !INSTALLATION_ID_PATTERN.test(installationId) ||
  scopes.length === 0
)
  throw new Error(
    "Usage: pnpm dev:bridge:read -- --installation-id <id> --scope accounts [--scope configs]",
  )
if (scopes.some((scope) => !supportedScopes.has(scope)))
  throw new Error("Unsupported bridge scope")
if (
  raw &&
  (scopes.length !== 1 ||
    scopes[0] !== ACCOUNT_SCOPE ||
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
let response
try {
  response = await requestBridge(installationId, {
    scopes,
    client: process.env.AAH_DEV_BRIDGE_CLIENT ?? "cli",
    token: process.env.AAH_DEV_BRIDGE_TOKEN,
    ...(raw ? { raw: true, accountRef } : {}),
  })
} catch (error) {
  process.exitCode = 2
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`BRIDGE_UNAVAILABLE: ${message}\n`)
}
if (!response) process.exit(process.exitCode)
if (response.status !== 200) {
  process.exitCode = 2
  process.stderr.write(`${response.error ?? SCOPE_NOT_AUTHORIZED}\n`)
} else {
  process.stdout.write(`${JSON.stringify(response.snapshots, null, 2)}\n`)
}
