import net from "node:net"

import { getPipePath, verifyPrivatePipePath } from "./pipe-path.mjs"

export const INSTALLATION_ID_PATTERN = /^[0-9a-f-]{36}$/i
export const ACCOUNT_SCOPE = "accounts"
export const SCOPE_NOT_AUTHORIZED = "SCOPE_NOT_AUTHORIZED"

// Keep both the host and the standalone reader usable without a TypeScript loader.
export const supportedScopes = new Set([
  ACCOUNT_SCOPE,
  "configs",
  "diagnostics",
  "preferences",
  "runtime",
])

// Leave time for the host to return its own 10-second READ_TIMEOUT.
const PIPE_IDLE_TIMEOUT_MS = 15_000

/** One newline-delimited request, without serializing the result to stdout. */
export async function requestBridge(installationId, request) {
  const pipePath = getPipePath(installationId)
  await verifyPrivatePipePath(pipePath)
  const socket = net.createConnection(pipePath)
  try {
    socket.setTimeout(PIPE_IDLE_TIMEOUT_MS, () =>
      socket.destroy(new Error("Bridge timeout")),
    )
    socket.setEncoding("utf8")
    socket.write(`${JSON.stringify(request)}\n`)
    let output = ""
    for await (const chunk of socket) {
      output += chunk
      const newline = output.indexOf("\n")
      if (newline >= 0) return JSON.parse(output.slice(0, newline))
    }
    throw new Error("Incomplete bridge response")
  } finally {
    socket.destroy()
  }
}
