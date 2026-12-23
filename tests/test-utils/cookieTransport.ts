import { vi } from "vitest"

import { isolateWebLocks } from "./webLocks"

/** Browser boundary fixture: apply active DNR rules and Firefox listeners before reaching MSW. */
export function installCookieTransport(
  cookieName = "token",
  cookieDomain = "cubence.com",
) {
  isolateWebLocks()
  let rules: browser.declarativeNetRequest.Rule[] = []
  const nativeFetch = globalThis.fetch
  vi.spyOn(browser.permissions, "contains").mockResolvedValue(true)
  const cookies = vi.spyOn(browser.cookies, "getAll").mockResolvedValue([
    {
      name: cookieName,
      value: "browser-account",
      domain: cookieDomain,
      path: "/",
      secure: true,
      httpOnly: true,
      hostOnly: true,
      session: true,
      sameSite: "lax",
      storeId: "0",
      firstPartyDomain: "",
    },
  ])
  vi.spyOn(browser.declarativeNetRequest, "getSessionRules").mockImplementation(
    async () => rules,
  )
  const updateRules = vi
    .spyOn(browser.declarativeNetRequest, "updateSessionRules")
    .mockImplementation(async (update) => {
      rules = rules.filter((rule) => !update.removeRuleIds?.includes(rule.id))
      rules.push(...(update.addRules ?? []))
    })
  const event = browser.webRequest.onBeforeSendHeaders
  const listeners = new Set<Parameters<typeof event.addListener>[0]>()
  vi.spyOn(event, "addListener").mockImplementation((listener) => {
    listeners.add(listener)
  })
  vi.spyOn(event, "removeListener").mockImplementation((listener) => {
    listeners.delete(listener)
  })
  vi.spyOn(event, "hasListener").mockImplementation((listener) =>
    listeners.has(listener),
  )
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      const headers = new Headers(init?.headers)
      for (const rule of rules) {
        if (!new RegExp(rule.condition.regexFilter!).test(url)) continue
        for (const header of rule.action.requestHeaders ?? []) {
          if (header.operation === "set")
            headers.set(header.header, header.value!)
          if (header.operation === "remove") headers.delete(header.header)
        }
      }
      for (const listener of listeners) {
        const result = await listener({
          url,
          originUrl: browser.runtime.getURL("options.html"),
          requestHeaders: [...headers].map(([name, value]) => ({
            name,
            value,
          })),
        } as browser.webRequest._OnBeforeSendHeadersDetails)
        if (result?.requestHeaders) {
          for (const name of [...headers.keys()]) headers.delete(name)
          for (const { name, value } of result.requestHeaders)
            headers.set(name, value ?? "")
        }
      }
      return nativeFetch(input, { ...init, headers })
    })
  return { cookies, fetch, updateRules }
}
