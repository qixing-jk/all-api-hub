import { execFileSync } from "node:child_process"
import { createServer, type RequestListener } from "node:http"
import { createServer as createHttpsServer } from "node:https"
import type { AddressInfo } from "node:net"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { TEMP_CONTEXT_MODES } from "~/constants/tempContextMode"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import {
  AUTO_CHECKIN_STORAGE_KEYS,
  STORAGE_KEYS,
} from "~/services/core/storageKeys"
import {
  PROTECTION_BYPASS_EXECUTION_KINDS,
  PROTECTION_BYPASS_EXECUTION_VERSION,
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { AutoCheckinMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { AuthTypeEnum } from "~/types"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { createStoredAccount } from "~~/e2e/utils/commonUserFlows"

import { expect, test, type FirefoxExtension } from "./extensionTest"

const cookieInterceptorPermissions = [
  "cookies",
  "webRequest",
  "webRequestBlocking",
]

test.use({ acceptInsecureLocalTls: true })

/** Use a fresh loopback certificate in the isolated Firefox profile. */
function createLoopbackHttpsServer(handler: RequestListener) {
  const pem = execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "ec",
      "-pkeyopt",
      "ec_paramgen_curve:prime256v1",
      "-nodes",
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1",
      "-keyout",
      "-",
      "-out",
      "-",
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  )
  return createHttpsServer({ key: pem, cert: pem }, handler)
}

async function enableCookieInterception(options: FirefoxExtension) {
  // Grant the declared optional permissions in this disposable test profile.
  // Permission prompts themselves are covered by the Firefox transport specs.
  const granted = await options.driver.executeAsyncScript(
    `
      const done = arguments[arguments.length - 1]
      const { ExtensionPermissions } = ChromeUtils.importESModule(
        'resource://gre/modules/ExtensionPermissions.sys.mjs',
      )
      const { ExtensionParent } = ChromeUtils.importESModule(
        'resource://gre/modules/ExtensionParent.sys.mjs',
      )
      const [id, permissions] = arguments
      ExtensionPermissions.add(id, { permissions, origins: [] },
        ExtensionParent.GlobalManager.extensionMap.get(id))
        .then(() => done(true), error => done(String(error)))
    `,
    options.extensionId,
    cookieInterceptorPermissions,
  )
  expect(granted).toBe(true)
  expect(
    await options.evaluateAsync(
      `browser.permissions.contains({ permissions: ${JSON.stringify(cookieInterceptorPermissions)} })`,
    ),
  ).toBe(true)
  await options.driver.executeScript("Services.io.offline = false")
}

for (const protectedMethod of [undefined, "GET", "POST"] as const) {
  test(
    protectedMethod
      ? `Firefox preserves native session cookies during a protected New API ${protectedMethod}`
      : "Firefox runs a New API native check-in fallback after the direct API refuses",
    async ({ firefoxExtension }) => {
      let directPosts = 0
      let nativePosts = 0
      let browserClaimed = false
      const checkInRequests: {
        method: string
        cookies: string[]
        authorization: string | undefined
        user: string | string[] | undefined
        cookieMode: string | string[] | undefined
      }[] = []
      const startServer = protectedMethod
        ? createLoopbackHttpsServer
        : createServer
      const server = startServer((request, response) => {
        const path = request.url?.split("?")[0]
        const json = (data: object) =>
          response
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(data))

        if (protectedMethod && path === "/api/user/checkin" && request.method) {
          const cookies = request.headers.cookie?.split(/;\s*/).sort() ?? []
          if (!browserClaimed) {
            checkInRequests.push({
              method: request.method,
              cookies,
              authorization: request.headers.authorization,
              user: request.headers["new-api-user"],
              cookieMode: request.headers["all-api-hub-cookie-auth"],
            })
          }
          if (
            request.method === protectedMethod &&
            !cookies.includes("session=browser-session")
          )
            return response
              .writeHead(200, { "content-type": "text/html" })
              .end('<html><script>const marker = "acw_sc__v2";</script></html>')
          if (request.method === "POST") {
            browserClaimed = true
            return json({ success: true, message: "Check-in successful" })
          }
          return json({
            success: true,
            data: {
              enabled: true,
              stats: { checked_in_today: browserClaimed },
            },
          })
        }
        if (path === "/")
          return response
            .writeHead(200, { "content-type": "text/html" })
            .end("<html>Local check-in fixture</html>")
        if (path === "/api/user/checkin" && request.method === "POST") {
          directPosts++
          return json({
            success: false,
            message: "dynamic check-in requires page action",
          })
        }
        if (path === "/api/user/checkin") {
          return json({
            success: true,
            data: {
              enabled: true,
              stats: { checked_in_today: nativePosts > 0 },
            },
          })
        }
        if (path === "/api/user/self") {
          return json({ success: true, data: { id: 1, username: "fixture" } })
        }
        if (path === "/api/status") return json({ success: true, data: {} })
        if (path === "/native-checkin" && request.method === "POST") {
          nativePosts++
          return json({ success: true })
        }
        if (path === "/console/personal" || path === "/profile") {
          return response.writeHead(200, { "content-type": "text/html" }).end(`
        <button onclick="fetch('/native-checkin', { method: 'POST' })">Check in</button>
        <script>localStorage.setItem("user", '{"id":1,"username":"fixture"}')</script>
      `)
        }
        response.writeHead(404).end()
      })
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(0, "127.0.0.1", resolve)
      })

      try {
        const siteUrl = `${protectedMethod ? "https" : "http"}://127.0.0.1:${(server.address() as AddressInfo).port}`
        const account = createStoredAccount({
          site_url: siteUrl,
          checkIn: createCompatibilityCheckInConfig({
            siteType: "new-api",
            supported: true,
            automaticExecutionEnabled: true,
          }),
        })
        const options = firefoxExtension.page("options.html")
        await options.openInTab()
        const values = {
          [STORAGE_KEYS.ACCOUNTS]: JSON.stringify({
            ...createDefaultAccountStorageConfig(),
            accounts: [account],
          }),
          [STORAGE_KEYS.USER_PREFERENCES]: JSON.stringify({
            autoCheckin: { globalEnabled: false },
            autoRefresh: { enabled: false },
            tempWindowFallback: { tempContextMode: TEMP_CONTEXT_MODES.Tab },
          }),
        }
        await options.evaluateAsync(
          `browser.storage.local.set(${JSON.stringify(values)}).then(() => true)`,
        )
        await enableCookieInterception(options)
        if (protectedMethod) {
          for (const [name, value] of [
            ["session", "browser-session"],
            ["waf", "browser-waf"],
          ]) {
            await options.evaluateAsync(
              `browser.cookies.set(${JSON.stringify({ url: siteUrl, name, value, secure: true, httpOnly: true })})`,
            )
          }
        }

        const command = {
          id: 1986,
          type: AutoCheckinMessageTypes.RunNow,
          timestamp: Date.now(),
          data: {
            accountIds: [account.id],
            protectionBypassExecution: {
              version: PROTECTION_BYPASS_EXECUTION_VERSION,
              kind: PROTECTION_BYPASS_EXECUTION_KINDS.UserCommand,
              command: PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
              surface: TEMP_WINDOW_REQUEST_SOURCES.Options,
            },
          },
        }
        const reply = await options.evaluateAsync(
          `browser.runtime.sendMessage(${JSON.stringify(command)}).then(response => response?.res ?? response)`,
        )
        expect(reply).toMatchObject({ success: true })
        const result = await options.evaluateAsync<
          AutoCheckinStatus["perAccount"]
        >(
          `browser.storage.local.get(${JSON.stringify(AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS)})
        .then(values => JSON.parse(Object.values(values)[0]).perAccount)`,
        )
        const outcome = result?.[account.id]
        expect(
          outcome?.status,
          JSON.stringify({ outcome, checkInRequests }),
        ).toBe("success")
        if (protectedMethod) {
          const methods =
            protectedMethod === "GET"
              ? ["GET", "GET", "POST"]
              : ["GET", "POST", "POST"]
          const recoveryIndex = protectedMethod === "GET" ? 1 : 2
          expect(checkInRequests).toEqual(
            methods.map((method, index) => ({
              method,
              cookies:
                index === recoveryIndex
                  ? ["session=browser-session", "waf=browser-waf"]
                  : ["waf=browser-waf"],
              authorization: "Bearer e2e-token",
              user: "1",
              cookieMode: undefined,
            })),
          )
        } else {
          expect({ directPosts, nativePosts }).toEqual({
            directPosts: 1,
            nativePosts: 1,
          })
        }
      } finally {
        server.closeAllConnections()
        await new Promise<void>((resolve) => server.close(() => resolve()))
      }
    },
  )
}

test("Firefox retries a challenged New API draft with only the entered Bearer and script clearance", async ({
  firefoxExtension,
}) => {
  const clearance = "acw_sc__v2=" + "a".repeat(40)
  const reads: unknown[] = []
  const server = createLoopbackHttpsServer((request, response) => {
    if (request.url === "/api/user/self") {
      reads.push({
        cookie: request.headers.cookie,
        authorization: request.headers.authorization,
        privateHeaders: Object.keys(request.headers).filter((name) =>
          name.startsWith("all-api-hub"),
        ),
      })
      if (request.headers.cookie !== clearance)
        return response
          .writeHead(200, { "content-type": "text/html" })
          .end('<html><script>const marker = "acw_sc__v2"</script></html>')
      return response
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ success: true, data: { id: 1 } }))
    }
    response
      .writeHead(200, {
        "content-type": "text/html",
        "set-cookie": [
          clearance + "; Secure",
          "session=other; Secure; HttpOnly",
          "other_login=another; Secure",
        ],
      })
      .end("<html>Local token fixture</html>")
  })
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(0, "127.0.0.1", resolve)
  })
  try {
    const originUrl = `https://127.0.0.1:${(server.address() as AddressInfo).port}`
    const options = firefoxExtension.page("options.html")
    await options.openInTab()
    await enableCookieInterception(options)
    const command = {
      action: RuntimeActionIds.ProtectionBypassExecuteTask,
      execution: {
        version: PROTECTION_BYPASS_EXECUTION_VERSION,
        kind: PROTECTION_BYPASS_EXECUTION_KINDS.UserCommand,
        command: PROTECTION_BYPASS_USER_COMMANDS.AddAccount,
        surface: TEMP_WINDOW_REQUEST_SOURCES.Options,
      },
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl,
          fetchUrl: originUrl + "/api/user/self",
          authType: AuthTypeEnum.AccessToken,
          scriptChallengeRead: true,
          fetchOptions: {
            method: "GET",
            credentials: "omit",
            headers: { Authorization: "Bearer draft" },
          },
        },
      },
    }
    const result = await options.evaluateAsync(
      `browser.runtime.sendMessage(${JSON.stringify(command)})`,
    )
    expect(reads, JSON.stringify(result)).toEqual([
      { cookie: clearance, authorization: "Bearer draft", privateHeaders: [] },
    ])
    expect(result).toMatchObject({
      success: true,
      data: { success: true, data: { id: 1 } },
    })
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
