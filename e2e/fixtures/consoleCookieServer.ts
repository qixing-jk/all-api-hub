import { createServer, type RequestListener } from "node:http"
import type { AddressInfo } from "node:net"

/** Wire names independent of the extension registry for both browser suites. */
export const CONSOLE_COOKIE_CASES = [
  { site: "pmplan", login: ["pmplan_session"] },
  { site: "gptgod", login: ["EGG_SESS", "EGG_SESS.sig"] },
] as const

/** Distinguish a bound login, the ambient account, and incomplete credentials on both requests. */
export async function startConsoleCookieServer(extra?: RequestListener) {
  const captures: {
    method?: string
    fields: string[]
    identity: string
    marker: boolean
  }[] = []
  const writes = new Set<string>()
  const pageCookies: string[] = []
  const server = createServer((request, response) => {
    if (request.url === "/") {
      pageCookies.push(request.headers.cookie ?? "")
      response.setHeader("content-type", "text/html")
      response.end("<!doctype html><title>Console</title><body>Console</body>")
      return
    }
    if (request.url?.startsWith("/fixture/")) {
      const fields = (request.headers.cookie ?? "").split("; ").sort()
      const pmplan = request.url === "/fixture/pmplan"
      const identity =
        ["a", "b"].find((id) =>
          pmplan
            ? fields.includes(`pmplan_session=${id}`)
            : fields.includes(`EGG_SESS=${id}`) &&
              fields.includes(`EGG_SESS.sig=${id}`),
        ) ?? "anonymous"
      captures.push({
        method: request.method,
        fields,
        identity,
        marker: Object.keys(request.headers).some((name) =>
          name.startsWith("all-api-hub"),
        ),
      })
      if (request.method === "POST") writes.add(identity)
      response.setHeader("content-type", "application/json")
      response.end(
        JSON.stringify({
          identity: writes.has(identity) ? identity : "missing",
        }),
      )
      return
    }
    if (extra) extra(request, response)
    else response.writeHead(404).end()
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const port = (server.address() as AddressInfo).port
  return {
    port,
    captures,
    writes,
    pageCookies,
    async close() {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
  }
}
