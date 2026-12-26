// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { parseDecimal } from "~/services/amounts/decimal"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { fetchApioneWallet } from "~/services/apiService/apione/console"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import * as scripting from "~/utils/browser/scripting"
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
        nav.innerHTML =
          "<button>常规</button><button><span>账号</span></button>"
        document.body.append(nav)
        nav.querySelectorAll("button")[1]!.onclick = () => {
          nav.insertAdjacentHTML(
            "afterend",
            '<span class="ConsoleSettingsModal_identityMail__1">alice@example.org</span>',
          )
        }
      }
    }

    vi.mocked(scripting.executeIsolatedFunction).mockImplementation(
      async (_tab, reader, args) => reader(...args),
    )
    const wallet = fetchApioneWallet(request)
    const result = wallet.catch((error) => error)
    await vi.advanceTimersByTimeAsync(11000)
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
  it("keeps a genuine zero", async () => {
    show({ ...alice, amount: "$0.00" })
    expect((await fetchApioneWallet(request)).balanceUsd).toEqual(
      parseDecimal("0"),
    )
  })
})
