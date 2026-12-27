import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import {
  APIONE_BILLING_PATH,
  APIONE_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { parseDecimal } from "~/services/amounts/decimal"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { executeIsolatedFunction } from "~/utils/browser/scripting"
import { createTab, getTab, removeTab } from "~/utils/browser/tabs"

export const APIONE_WALLET_PATH = APIONE_BILLING_PATH + "?tab=topup"

const consoleRead = {
  origin: APIONE_ORIGIN,
  pathname: APIONE_BILLING_PATH,
  timeoutMs: 10_000,
  login: "login",
  team: "team",
} as const

/** browser.scripting serializes this function, so pass every dependency as data. */
async function readConsole(config: typeof consoleRead) {
  if (
    location.origin !== config.origin ||
    location.pathname !== config.pathname
  )
    return null
  const until = Date.now() + config.timeoutMs
  let openedMenu = false
  let openedSettings = false
  let openedAccount = false
  while (Date.now() < until) {
    if (/登录 APIONE|Sign in to APIONE/i.test(document.body.innerText))
      return config.login
    const rows = Array.from(
      document.querySelectorAll('[class*="BillingPage_targetRow__"]'),
    )
    const personal = rows.find((row) =>
      /^(个人余额|Personal balance)$/i.test(
        row.querySelector("span")?.textContent?.trim() ?? "",
      ),
    )
    if (
      rows.some((row) =>
        /^(团队余额|Team balance)$/i.test(
          row.querySelector("span")?.textContent?.trim() ?? "",
        ),
      )
    )
      return config.team
    const amount = personal?.querySelector("b")?.textContent?.trim()
    if (amount && amount !== "—") {
      const mail = document.querySelector(
        '[class*="ConsoleSettingsModal_identityMail__"]',
      )
      const id = mail?.textContent?.trim()
      const username = document
        .querySelector('[class*="ConsoleSettingsModal_identityName__"]')
        ?.textContent?.trim()
      if (id && id !== "—" && !mail?.closest("[hidden]"))
        return { id, username: username || id, amount }
      const menu = document.querySelector<HTMLButtonElement>(
        'button[class*="AppSidebar_accountButton__"]',
      )
      if (menu && !openedMenu) {
        menu.click()
        openedMenu = true
      }
      const settings = Array.from(document.querySelectorAll("button")).find(
        (b) =>
          /^(?:账号设置|账户设置|设置|Account settings|Settings)$/i.test(
            b.innerText.trim(),
          ),
      )
      if (openedMenu && settings && !settings.hidden && !openedSettings) {
        settings.click()
        openedSettings = true
      } else if (openedSettings && !openedAccount) {
        // Settings opens on General. Only Account mounts the identity fields.
        const account = Array.from(
          document.querySelectorAll<HTMLButtonElement>(
            '[class*="ConsoleSettingsModal_nav__"] button',
          ),
        ).find((button) =>
          /^(?:账号|账户|Account)$/i.test(button.textContent?.trim() ?? ""),
        )
        if (account) {
          account.click()
          openedAccount = true
        }
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 150))
  }
  return null
}

/** Open a fresh inactive tab so the user’s existing workspace stays untouched. */
export async function withApioneConsole<T>(
  read: (tabId: number) => Promise<T>,
) {
  const tab = await createTab(APIONE_ORIGIN + APIONE_WALLET_PATH, false)
  if (tab?.id === undefined) throw new ApiError("APIONE console unavailable")
  try {
    // tabs.create may initially expose about:blank. Wait for the committed
    // document before injecting the isolated reader into our own tab.
    const until = Date.now() + consoleRead.timeoutMs
    while (true) {
      const current = await getTab(tab.id)
      if (
        current.status === "complete" &&
        current.url?.startsWith(APIONE_ORIGIN + "/")
      )
        break
      if (Date.now() >= until) throw new ApiError("APIONE console unavailable")
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    return await read(tab.id)
  } finally {
    await removeTab(tab.id).catch(() => undefined)
  }
}

/** Reject stale sessions, identity changes and unreported balances. */
export async function fetchApioneWallet(
  request: Pick<ApiServiceAccountRequest, "auth" | "baseUrl">,
) {
  if (new URL(request.baseUrl).origin !== APIONE_ORIGIN)
    throw new ApiError("Invalid APIONE console origin")
  const view = await withApioneConsole((id) =>
    executeIsolatedFunction(id, readConsole, [consoleRead]),
  )
  if (
    view === consoleRead.login ||
    (view &&
      view !== consoleRead.team &&
      request.auth.userId &&
      String(request.auth.userId) !== view.id)
  ) {
    throw new ApiError(
      "Sign in to the saved APIONE account",
      401,
      APIONE_WALLET_PATH,
      API_ERROR_CODES.HTTP_401,
    )
  }
  if (!view || view === consoleRead.team)
    throw new ApiError("Open the APIONE personal workspace and retry")
  const match =
    /^\$?\s*((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*(?:USD)?$/.exec(
      view.amount,
    )
  const balanceUsd = match && parseDecimal(match[1]!.replaceAll(",", ""))
  if (!balanceUsd) throw new ApiError("APIONE personal balance unavailable")
  return { id: view.id, username: view.username, balanceUsd }
}

/** Use the identity shown by personal settings for account detection. */
export async function fetchApioneUserInfo(
  request: Pick<ApiServiceAccountRequest, "auth" | "baseUrl">,
) {
  const { id, username } = await fetchApioneWallet(request)
  return { id, username, access_token: null }
}
