import net from "node:net"

/**
 * Check whether a local TCP port accepts a connection.
 */
export function isTcpPortOpen(port) {
  return new Promise((resolve) => {
    const socket = new net.Socket()
    socket.setTimeout(400)
    socket.on("connect", () => {
      socket.destroy()
      resolve(true)
    })
    socket.on("timeout", () => {
      socket.destroy()
      resolve(false)
    })
    socket.on("error", () => {
      socket.destroy()
      resolve(false)
    })
    socket.connect(port, "127.0.0.1")
  })
}

/** A custom port is available for restart only after its listener exits. */
export async function canStartDevServerAfterCandidate(customPort, port) {
  return !customPort || !(await isTcpPortOpen(port))
}

/** Find a fallback WXT server whose emitted extension output targets it. */
export async function findReadyFallbackDevServer({
  ports,
  isAlive,
  isOutputReady,
}) {
  for (const port of ports) {
    const url = `http://127.0.0.1:${port}`
    if (!(await isAlive(url)) || !(await isOutputReady(url))) continue
    return { url, port, origin: url }
  }
  return null
}
