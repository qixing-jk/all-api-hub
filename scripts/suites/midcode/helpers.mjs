/* global chrome */
import path from "node:path"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import {
  MIDCODE_WEB_ORIGIN,
  SITE_TYPES,
} from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import { resolveMidcodeBearer } from "../../../src/services/apiService/midcode/constants.ts"
import { STORAGE_KEYS } from "../../../src/services/core/storageKeys.ts"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"

export const MIDCODE_SITE_ORIGIN = MIDCODE_WEB_ORIGIN

/** One saved MidCode account from the selected extension's storage. */
export async function readMidcodeAccounts(serviceWorker) {
  return serviceWorker.evaluate(
    async ({ storageKey, siteType }) => {
      const result = await chrome.storage.local.get(storageKey)
      const raw = result[storageKey]
      const envelope = typeof raw === "string" ? JSON.parse(raw) : raw
      if (envelope === undefined) return []
      if (!Array.isArray(envelope?.accounts))
        throw new Error("invalid_account_storage")
      return envelope.accounts
        .filter(
          (account) => account.site_type === siteType && !account.disabled,
        )
        .map((account) => ({
          id: account.id,
          siteName: account.site_name,
          userId: String(account.account_info?.id ?? ""),
          username: account.account_info?.username ?? "",
          accessToken: account.account_info?.access_token ?? "",
          quota: account.account_info?.quota ?? 0,
          exchangeRate: account.exchange_rate,
          updatedAt: account.updated_at,
        }))
    },
    { storageKey: STORAGE_KEYS.ACCOUNTS, siteType: SITE_TYPES.MIDCODE },
  )
}

/** Share worker transport and JSON decoding while preserving read/write headers. */
async function requestMidcodeRoute({
  serviceWorker,
  account,
  endpoint,
  mutation,
}) {
  return serviceWorker.evaluate(
    async ({ baseUrl, bearer, endpoint, mutation }) => {
      const response = await fetch(`${baseUrl}${endpoint}`, {
        headers: {
          Authorization: `Bearer ${bearer}`,
          ...(mutation ? { "Content-Type": "application/json" } : {}),
        },
        ...(mutation
          ? {
              method: mutation.method,
              body:
                mutation.body === undefined
                  ? undefined
                  : JSON.stringify(mutation.body),
            }
          : {}),
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      })
      const text = await response.text()
      let body
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = null
      }
      return { status: response.status, body, text }
    },
    {
      baseUrl: MIDCODE_SITE_ORIGIN,
      bearer: resolveMidcodeBearer(account.accessToken),
      endpoint,
      mutation,
    },
  )
}

/** Read one console route with the saved credential inside the service worker. */
export async function readMidcodeRoute(options) {
  return requestMidcodeRoute(options)
}

/** Write only when the UI cannot express a required acceptance or cleanup step. */
export async function writeMidcodeRoute({ method, body, ...options }) {
  return requestMidcodeRoute({ ...options, mutation: { method, body } })
}

/** Open the keys workspace for one saved account in the extension. */
export async function openMidcodeKeyPage({
  context,
  extensionId,
  accountId,
  viewport = { width: 1440, height: 1000 },
}) {
  const page = await openExtensionPage({
    context,
    extensionId,
    route: `options.html?accountId=${encodeURIComponent(accountId)}#keys`,
    language: "en",
    viewport,
    dismissUpdateLog: true,
  })
  let ready = false
  return runScenarioWithCleanup({
    run: async () => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.locator("main").waitFor({ state: "visible" })
      ready = true
      return page
    },
    finalizers: [
      async () => {
        if (!ready) await page.close()
      },
    ],
    cleanupMessage: "MidCode key page setup cleanup failed",
    failureMessage: "MidCode key page setup and cleanup failed",
  })
}

/** Row locator for one native key id. */
export function midcodeKeyRow(page, id) {
  return page
    .getByTestId(keys.nativeKeyRow)
    .and(page.locator(`[data-resource-id="${id}"]`))
}

/** Write a screenshot next to the run report. */
export async function captureStep(page, directory, name, target = page) {
  const filename = name.endsWith(".png") ? name : `${name}.png`
  await page.bringToFront()
  await target.screenshot({
    path: path.join(directory, filename),
    animations: "disabled",
  })
  return filename
}
