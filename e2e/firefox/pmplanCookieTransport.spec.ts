import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  CONSOLE_COOKIE_CASES,
  startConsoleCookieServer,
} from "~~/e2e/fixtures/consoleCookieServer"

import { expect, test } from "./extensionTest"

test("Firefox isolates private Cookie requests and PM-Plan deployment sessions", async ({
  firefoxExtension,
}) => {
  let challengeNextIdentity = false
  const requests: {
    host: string
    cookie: string
    marker?: string
  }[] = []
  const { port, captures, writes, pageCookies, close } =
    await startConsoleCookieServer((request, response) => {
      if (request.url !== "/api/me") {
        response.writeHead(404).end()
        return
      }
      requests.push({
        host: request.headers.host ?? "",
        cookie: request.headers.cookie ?? "",
        marker: Object.keys(request.headers).find((name) =>
          name.startsWith("all-api-hub"),
        ),
      })
      if (challengeNextIdentity) {
        challengeNextIdentity = false
        response
          .writeHead(200, {
            "content-type": "text/html",
            "cf-mitigated": "challenge",
          })
          .end("<html>Challenge</html>")
        return
      }
      response.setHeader("content-type", "application/json")
      const header = request.headers.cookie ?? ""
      if (
        header.includes("session=aux") &&
        !header.includes("pmplan_session=")
      ) {
        response.writeHead(401).end("{}")
        return
      }
      const id = header.includes("pmplan_session=b") ? 43 : 42
      response.end(JSON.stringify({ user: { id, username: "fixture" } }))
    })
  const originA = `http://127.0.0.1:${port}`
  const originB = `http://localhost:${port}`
  try {
    await firefoxExtension.driver.executeScript("Services.io.offline = false")
    const options = firefoxExtension.page("options.html")
    await options.openInTab("?tab=permissions#basic")
    const grant = (permission: string) =>
      test.step(`Grant ${permission}`, async () => {
        const granted = () =>
          options.evaluateAsync<boolean>(
            `browser.permissions.contains({permissions: [${JSON.stringify(permission)}]})`,
          )
        expect(await granted()).toBe(false)
        await options.nativeClickSelector(
          `#${permission} button:not(:disabled)`,
        )
        // Permissions without a Firefox warning can be granted without a prompt.
        await expect
          .poll(async () => {
            if (await granted()) return true
            return firefoxExtension.driver.executeScript<boolean>(
              "return Boolean(document.getElementById('addon-webext-permissions-notification') && PopupNotifications.panel.state === 'open')",
            )
          })
          .toBe(true)
        if (!(await granted())) await options.respondToPermissionPrompt(true)
        await expect.poll(granted).toBe(true)
      })
    await grant("cookies")
    await options.evaluateAsync(`Promise.all([
      browser.cookies.set({url: ${JSON.stringify(originA)}, name: 'pmplan_session', value: 'deployment-a', path: '/'}),
      browser.cookies.set({url: ${JSON.stringify(originB)}, name: 'pmplan_session', value: 'deployment-b', path: '/'})
    ]).then(() => true)`)
    const probe = firefoxExtension.page("account-detection-test.html")
    await probe.openInTab()
    await expect
      .poll(() => probe.evaluate("typeof window.pmplanCookieTransportProbe"))
      .toBe("function")
    const readIdentity = (origin: string, cookie?: string) =>
      probe.evaluateAsync(
        `window.pmplanCookieTransportProbe(${JSON.stringify(origin)}, ${JSON.stringify(cookie)})`,
      )
    expect(await readIdentity(originA)).toEqual({
      success: false,
      errorCode: "COOKIE_PERMISSION_REQUIRED",
    })
    expect(requests).toEqual([])

    // Return to the native settings tab for gesture-bound Firefox grants.
    await options.evaluateAsync(
      "browser.tabs.getCurrent().then(tab => browser.tabs.update(tab.id, {active: true})).then(() => true)",
    )
    await grant("webRequest")
    await grant("webRequestBlocking")
    const readPrivate = () =>
      probe.evaluateAsync(
        `Promise.all(["a","b"].map(account => window.privateCookieTransportProbe(${port},account)))`,
      )
    const checkPrivateReads = async () => {
      const start = requests.length
      expect(await readPrivate()).toEqual([42, 42])
      expect(
        requests.splice(start).sort((a, b) => a.cookie.localeCompare(b.cookie)),
      ).toEqual([
        { host: `127.0.0.1:${port}`, cookie: "private_session=a" },
        { host: `127.0.0.1:${port}`, cookie: "private_session=b" },
      ])
    }
    await test.step(
      "Private sessions work before background tracking",
      checkPrivateReads,
    )
    for (const origin of [originA, originB]) {
      expect(
        await options.evaluateAsync(
          `browser.runtime.sendMessage({action: ${JSON.stringify(RuntimeActionIds.CookieInterceptorTrackUrl)}, url: ${JSON.stringify(origin)}})`,
        ),
      ).toEqual({ success: true })
      expect(await readIdentity(origin)).toEqual({
        success: true,
        userId: "42",
      })
    }
    await test.step(
      "Private sessions stay isolated alongside the ambient interceptor",
      checkPrivateReads,
    )
    // An explicitly saved session must replace the ambient login at that host.
    expect(await readIdentity(originA, "pmplan_session=saved-a")).toEqual({
      success: true,
      userId: "42",
    })
    expect(requests).toEqual([
      { host: `127.0.0.1:${port}`, cookie: "pmplan_session=deployment-a" },
      { host: `localhost:${port}`, cookie: "pmplan_session=deployment-b" },
      { host: `127.0.0.1:${port}`, cookie: "pmplan_session=saved-a" },
    ])

    // Ambiguous saved credentials must not fall back to either browser account.
    expect(
      await readIdentity(originA, "pmplan_session=one; pmplan_session=two"),
    ).toEqual({ success: false, errorCode: "COOKIE_REQUEST_UNAVAILABLE" })
    expect(requests).toHaveLength(3)

    for (const { site, login } of CONSOLE_COOKIE_CASES) {
      await test.step(`${site} never borrows the other login on write or readback`, async () => {
        const setJar = async (names: string[]) => {
          await options.evaluateAsync(
            `Promise.all(${JSON.stringify(names)}.map(name => browser.cookies.set({url:${JSON.stringify(originA)},name,value:'b',path:'/'}))).then(()=>true)`,
          )
        }
        const clearJar = async () => {
          await options.evaluateAsync(
            `browser.cookies.getAll({url:${JSON.stringify(originA)}}).then(cookies => Promise.all(cookies.map(({name})=>browser.cookies.remove({url:${JSON.stringify(originA)},name})))).then(()=>true)`,
          )
        }
        const check = async (
          saved: string | undefined,
          expected: string[],
          identity: string,
          page = false,
        ) => {
          writes.clear()
          const result = await probe.evaluateAsync(
            `window.consoleCookieProbe(${port},'${site}',${JSON.stringify(saved)},${page})`,
          )
          expect.soft({ result, requests: captures.splice(0) }).toEqual({
            result: [identity, identity],
            requests: ["POST", "GET"].map((method) => ({
              method,
              fields: expected.slice().sort(),
              identity,
              marker: false,
            })),
          })
        }
        await clearJar()
        await setJar([...login, "waf", "session"])
        const full = login.map((name) => name + "=a")
        await check("session=aux", ["session=aux", "waf=b"], "anonymous")
        if (site === "gptgod")
          await check("EGG_SESS=a", ["EGG_SESS=a", "waf=b"], "anonymous")
        await check(full.join("; "), [...full, "waf=b"], "a")
        if (site === "pmplan") {
          await test.step("Profile-isolated pages and challenged identity retries use the original store", async () => {
            await firefoxExtension.driver.executeScript(
              'Services.prefs.setBoolPref("privacy.userContext.enabled", true)',
            )
            const store = "firefox-container-1"
            pageCookies.length = 0
            await options.evaluateAsync(
              `Promise.all(["pmplan_session","waf"].map(name => browser.cookies.set({url:${JSON.stringify(originA)},storeId:"${store}",name,value:name==="waf"?"container":"b",path:"/"}))).then(()=>true)`,
            )
            const identity = await probe.evaluateAsync(
              `window.profileCookieProbe(${port}, "${store}")`,
            )
            expect(identity).toBe(42)
            expect(requests.at(-1)).toEqual({
              host: `127.0.0.1:${port}`,
              cookie: "waf=container; pmplan_session=a",
            })
            expect(pageCookies.length).toBeGreaterThan(0)
            const checkChallenge = async (
              saved: string,
              expected: string,
              cookieStoreId?: string,
            ) => {
              const start = requests.length
              challengeNextIdentity = true
              const result = await probe.evaluateAsync(
                `window.completePmplanProbe(${port}, ${JSON.stringify(saved)}, ${JSON.stringify(cookieStoreId)})`,
              )
              const waf = cookieStoreId ? "container" : "b"
              expect.soft({ result, requests: requests.slice(start) }).toEqual({
                result: expected,
                requests: ["direct", "retry"].map(() => ({
                  host: `127.0.0.1:${port}`,
                  cookie: `waf=${waf}; ${saved}`,
                })),
              })
            }
            await checkChallenge("session=aux", "HTTP_401", store)
            await checkChallenge("pmplan_session=a", "42", store)
            for (const header of pageCookies)
              expect(header.split("; ").sort()).toEqual([
                "pmplan_session=b",
                "waf=container",
              ])
            await checkChallenge("session=aux", "HTTP_401")
          })
          expect(await readIdentity(originA, "session=aux")).toEqual({
            success: false,
            errorCode: "HTTP_401",
          })
          expect(requests.at(-1)?.cookie).toBe("waf=b; session=aux")
          expect(await readIdentity(originA, "pmplan_session=a")).toEqual({
            success: true,
            userId: "42",
          })
          expect(await readIdentity(originA)).toEqual({
            success: false,
            errorCode: "ACCOUNT_IDENTITY_MISMATCH",
          })
          await check(
            "session=aux",
            ["session=aux", "waf=b"],
            "anonymous",
            true,
          )
          await check(full.join("; "), [...full, "waf=b"], "a", true)
        }
        await check(
          undefined,
          [...login.map((name) => name + "=b"), "waf=b", "session=b"],
          "b",
        )
        writes.clear()
        const parallel = await probe.evaluateAsync(
          `Promise.all([${JSON.stringify(full.join("; "))}, "session=aux"].map(cookie=>window.consoleCookieProbe(${port},'${site}',cookie)))`,
        )
        expect(parallel).toEqual([
          ["a", "a"],
          ["anonymous", "anonymous"],
        ])
        expect(
          captures
            .splice(0)
            .map((item) => item.identity)
            .sort(),
        ).toEqual(["a", "a", "anonymous", "anonymous"])
        await clearJar()
        await check(full.join("; "), full, "a")
        if (site === "pmplan") await check(full.join("; "), full, "a", true)
      })
    }
    expect(
      await options.evaluateAsync(
        'browser.permissions.remove({permissions:["webRequestBlocking"]})',
      ),
    ).toBe(true)
    const before = requests.length
    expect(await readIdentity(originA, "pmplan_session=a")).toEqual({
      success: false,
      errorCode: "COOKIE_PERMISSION_REQUIRED",
    })
    expect(requests).toHaveLength(before)
  } finally {
    await close()
  }
})
