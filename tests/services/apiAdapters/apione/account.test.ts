// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { parseDecimal } from "~/services/amounts/decimal"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { fetchApioneWallet } from "~/services/apiService/apione/console"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import * as scripting from "~/utils/browser/scripting"
import { createAccountCompletionHelpersMock } from "~~/tests/services/apiAdapters/checkInFixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

const request = {
  checkIn: buildCheckInConfig(),
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://apione.ai",
  auth: { authType: AuthTypeEnum.Cookie, userId: "alice@example.org" },
}
const account = getSiteTypeCapabilities(SITE_TYPES.APIONE).account!

describe("APIONE browser account", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.useRealTimers()
    document.body.innerText = ""
    document.body.replaceChildren()
  })
  function show(view: typeof alice | "login" | "team" | null) {
    vi.spyOn(browser.tabs, "create").mockResolvedValue({
      id: 44,
    } as browser.tabs.Tab)
    vi.spyOn(browser.tabs, "remove").mockResolvedValue(undefined)
    vi.spyOn(browser.tabs, "get").mockResolvedValue({
      url: request.baseUrl + "/zh/app/billing",
      status: "complete",
    } as browser.tabs.Tab)
    vi.spyOn(scripting, "executeIsolatedFunction").mockResolvedValue(view)
  }
  const alice = {
    id: "alice@example.org",
    username: "Alice",
    amount: "$1,234.56",
  }
  it("identifies the console account without an API key and disposes the billing tab", async () => {
    show(alice)
    expect(await account.bootstrap!.fetchUserInfo(request)).toEqual({
      id: alice.id,
      username: "Alice",
      access_token: null,
    })
    expect(browser.tabs.create).toHaveBeenCalledWith({
      url: "https://apione.ai/zh/app/billing?tab=topup",
      active: false,
    })
    expect(browser.tabs.remove).toHaveBeenCalledWith(44)
    expect((await fetchApioneWallet(request)).balanceUsd).toEqual(
      parseDecimal("1234.56"),
    )
  })
  it("opens Account from General to bind the personal wallet to its owner", async () => {
    show(null)
    vi.useFakeTimers()
    const selectAccount = vi.fn()
    vi.stubGlobal("location", new URL("/zh/app/billing", request.baseUrl))
    document.body.innerHTML = `
      <div class="BillingPage_targetRow__1"><span>套餐额度</span><b>$68.21</b></div>
      <div class="BillingPage_targetRow__2"><span>个人余额</span><b>$12.34</b></div>
      <button class="AppSidebar_accountButton__1">Alice</button>
    `
    document.querySelector("button")!.innerText = "Alice"
    document.querySelector("button")!.onclick = () => {
      const settings = document.createElement("button")
      settings.innerText = "设置"
      document.body.append(settings)
      settings.onclick = () => {
        const nav = document.createElement("aside")
        nav.className = "ConsoleSettingsModal_nav__1"
        nav.innerHTML = "<button>常规</button>"
        document.body.append(nav)
        setTimeout(() => {
          const accountTab = document.createElement("button")
          accountTab.innerHTML = "<span>账号</span>"
          accountTab.onclick = () => {
            selectAccount()
            // The identity can mount after another poll of the selected tab.
            setTimeout(() => {
              nav.insertAdjacentHTML(
                "afterend",
                '<span class="ConsoleSettingsModal_identityMail__1">alice@example.org</span>',
              )
            }, 300)
          }
          nav.append(accountTab)
        }, 200)
      }
    }

    vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
      async (_tab, reader, args) => reader(...args),
    )
    const wallet = fetchApioneWallet(request)
    const result = wallet.catch((error) => error)
    await vi.advanceTimersByTimeAsync(1)
    document.querySelector<HTMLButtonElement>("aside button")!.click()
    expect(
      document.querySelector('[class*="ConsoleSettingsModal_identityMail__"]'),
    ).toBeNull()
    await vi.advanceTimersByTimeAsync(11000)
    expect(selectAccount).toHaveBeenCalledOnce()
    expect(await result).toMatchObject({
      id: alice.id,
      balanceUsd: parseDecimal("12.34"),
    })
  })

  it.each([
    "login",
    "team",
    null,
    { ...alice, id: "bob@example.org" },
    { ...alice, amount: "—" },
  ] as const)("refuses to replace a wallet on %j", async (view) => {
    show(view)
    expect(await account.refresh!.refreshAccount(request)).toMatchObject({
      success: false,
    })
    expect(browser.tabs.remove).toHaveBeenCalledWith(44)
  })
  it("completes the detected identity with browser login and no credential or check-in", async () => {
    const siteType = SITE_TYPES.APIONE
    const { helpers } = createAccountCompletionHelpersMock(siteType, {
      automaticExecutionEnabled: false,
    })
    const bootstrap = account.bootstrap!
    const facts = await bootstrap.loadBootstrapFacts(request)
    expect(await bootstrap.fetchCheckInSupport(request, facts)).toBe(false)
    expect(
      await bootstrap.resolveRoutePath(
        { baseUrl: request.baseUrl, siteType },
        "usage",
      ),
    ).toBe("/zh/app/usage")
    await expect(bootstrap.getOrCreateAccessToken(request)).rejects.toThrow(
      "browser sign-in",
    )
    for (const username of ["Alice", ""]) {
      const result = await account.completion!.complete(
        {
          url: request.baseUrl,
          requestedAuthType: AuthTypeEnum.Cookie,
          detected: { userId: alice.id, user: { username }, siteType },
          context: {},
        },
        helpers,
      )
      expect(result).toMatchObject({
        userId: alice.id,
        username: username || alice.id,
        accessToken: "",
        siteName: "APIONE",
        authType: AuthTypeEnum.Cookie,
      })
    }
  })

  it("does not inject a wallet reader without a tab id", async () => {
    show(alice)
    vi.mocked(browser.tabs.create).mockResolvedValue({} as browser.tabs.Tab)
    await expect(fetchApioneWallet(request)).rejects.toThrow("unavailable")
    expect(scripting.executeIsolatedFunction).not.toHaveBeenCalled()
  })

  it("rejects foreign wallet origins before opening a console", async () => {
    show(alice)
    await expect(
      fetchApioneWallet({ ...request, baseUrl: "https://example.org" }),
    ).rejects.toThrow("origin")
    expect(browser.tabs.create).not.toHaveBeenCalled()
  })

  it.each(["login", "team", "redirect", "unavailable", "loading"] as const)(
    "closes the temporary tab when the console shows %s",
    async (state) => {
      show(null)
      vi.useFakeTimers()
      vi.stubGlobal(
        "location",
        new URL(
          state === "redirect" ? "/other" : "/zh/app/billing",
          request.baseUrl,
        ),
      )
      document.body.innerText = state === "login" ? "Sign in to APIONE" : ""
      document.body.innerHTML =
        '<div class="BillingPage_targetRow__1"></div><div class="BillingPage_targetRow__2"><span>Personal balance</span><b>—</b></div>'
      if (state === "team")
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div class="BillingPage_targetRow__3"><span>Team balance</span></div>',
        )
      if (state === "loading")
        vi.mocked(browser.tabs.get).mockResolvedValue({
          status: "loading",
        } as browser.tabs.Tab)
      vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
        async (_tab, reader, args) => reader(...args),
      )
      const failure = expect(fetchApioneWallet(request)).rejects.toThrow(
        state === "login"
          ? "Sign in"
          : state === "loading"
            ? "unavailable"
            : "personal workspace",
      )
      await vi.advanceTimersByTimeAsync(11000)
      await failure
      expect(browser.tabs.remove).toHaveBeenCalledWith(44)
    },
  )

  it("retains a successful wallet result if the temporary tab already closed", async () => {
    show(alice)
    vi.mocked(browser.tabs.remove).mockRejectedValueOnce(
      new Error("already closed"),
    )
    const result = await account.refresh!.refreshAccount(request)
    expect(result).toMatchObject({
      success: true,
      data: {
        balance: {
          positions: [{ id: "balance", amount: { value: "1234.56" } }],
        },
      },
    })
  })
  it("keeps a genuine zero", async () => {
    show({ ...alice, amount: "$0.00" })
    expect((await fetchApioneWallet(request)).balanceUsd).toEqual(
      parseDecimal("0"),
    )
  })
})
