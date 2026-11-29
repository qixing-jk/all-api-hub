import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { RuntimeActionIds } from "~/constants/runtimeActions"

import { expect, test } from "./extensionTest"

test("Firefox prepares New API OAuth against the login page's origin", async ({
  firefoxExtension,
}) => {
  const requests: { method: string; path: string; cookie?: string }[] = []
  const server = createServer((request, response) => {
    if (request.url === "/login") {
      response
        .writeHead(200, {
          "Content-Type": "text/html",
          "Set-Cookie": "session=before-logout; HttpOnly; Path=/; SameSite=Lax",
        })
        .end("<!doctype html><title>New API login</title>")
      return
    }
    if (!request.url?.startsWith("/api/")) {
      response.writeHead(404).end()
      return
    }
    requests.push({
      method: request.method ?? "",
      path: request.url,
      cookie: request.headers.cookie,
    })
    response.setHeader("Content-Type", "application/json")
    switch (request.url) {
      case "/api/status":
        response.end(
          JSON.stringify({
            success: true,
            data: { github_oauth: true, github_client_id: "fixture-client" },
          }),
        )
        break
      case "/api/user/auth/logout":
        response.setHeader(
          "Set-Cookie",
          "session=after-logout; HttpOnly; Path=/; SameSite=Lax",
        )
        response.end(JSON.stringify({ success: true }))
        break
      case "/api/oauth/state":
        response.end(
          JSON.stringify({
            success: true,
            data: { flow_token: "fixture-state" },
          }),
        )
        break
      default:
        response.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  const origin = `http://127.0.0.1:${port}`
  const loginUrl = `${origin}/login`

  try {
    await firefoxExtension.driver.executeScript("Services.io.offline = false")
    const options = firefoxExtension.page("options.html")
    await options.openInTab()
    const tabId = await options.evaluateAsync<number>(
      `browser.tabs.create({ url: ${JSON.stringify(loginUrl)}, active: false }).then(tab => tab.id)`,
    )
    const send = <T>(message: object) =>
      options.evaluateAsync<T>(
        `browser.tabs.sendMessage(${tabId}, ${JSON.stringify(message)}, { frameId: 0 })`,
      )
    await expect
      .poll(() =>
        send({ action: RuntimeActionIds.ContentGetDocumentState }).catch(
          () => null,
        ),
      )
      .toMatchObject({ url: loginUrl, readyState: "complete" })

    const result = await send<{ success: boolean; authorizationUrl?: string }>({
      action: RuntimeActionIds.ContentPrepareNewApiOAuth,
      origin,
      requestId: "firefox-new-api-oauth",
      loginProvider: "github",
      userIdHeader: "New-Api-User",
      completionPaths: ["/console"],
    })
    expect(result).toMatchObject({ success: true })
    const authorization = new URL(result.authorizationUrl ?? "")
    expect(authorization.origin + authorization.pathname).toBe(
      "https://github.com/login/oauth/authorize",
    )
    expect(authorization.searchParams.get("state")).toBe("fixture-state")
    expect(requests).toEqual([
      { method: "GET", path: "/api/status", cookie: "session=before-logout" },
      {
        method: "POST",
        path: "/api/user/auth/logout",
        cookie: "session=before-logout",
      },
      {
        method: "POST",
        path: "/api/oauth/state",
        cookie: "session=after-logout",
      },
    ])
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
