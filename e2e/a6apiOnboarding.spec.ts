import type { BrowserContext } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_MANAGEMENT_TEST_IDS as ids } from "~/features/AccountManagement/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  readStoredAccounts,
  refreshAccountRowsAndReadStorage,
} from "~~/e2e/scenarios/accountManualAdd"
import {
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import {
  autoDetectAccountFromAddDialog,
  expectAccountListItemVisible,
  openAccountManagementPage,
  waitForSavedAccount,
} from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true, viewport: { width: 1440, height: 1200 } })

const origin = "https://a6api.cc"
const token = "synthetic-management-token"
const userId = 17
const detectionTimeout = { timeout: 30_000 }
const requestSteps = {
  cookieSelf: "cookie self",
  issue: "issue",
  tokenSelf: "token self",
} as const
type RequestStep = (typeof requestSteps)[keyof typeof requestSteps]

/** Simulate the console's ID header requirement and the legacy New API token flow. */
async function stubA6ApiConsole(context: BrowserContext) {
  await context.route(/^https?:/, (route) => route.abort())
  await stubLlmMetadataIndex(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl: origin,
    title: "A6API",
    systemName: "A6API",
  })
  await context.route(origin + "/api/status", (route) =>
    route.fulfill({
      headers: { "X-New-Api-Version": "1.0" },
      json: {
        success: true,
        data: {
          system_name: "A6API",
          quota_per_unit: 500000,
          checkin_enabled: false,
        },
      },
    }),
  )
  const user = { id: userId, username: "demo", quota: 500_000 }
  const events: RequestStep[] = []
  await context.route(origin + "/api/user/self", async (route) => {
    const headers = await route.request().allHeaders()
    const bearer = headers.authorization === "Bearer " + token
    const cookie = headers.cookie?.includes("example=synthetic")
    if (headers["new-api-user"] !== String(userId) || (!cookie && !bearer)) {
      return route.fulfill({
        status: 401,
        json: { success: false, message: "New-Api-User header required" },
      })
    }
    events.push(bearer ? requestSteps.tokenSelf : requestSteps.cookieSelf)
    return route.fulfill({
      json: { success: true, data: user },
    })
  })
  await context.route(origin + "/api/user/token", (route) => {
    events.push(requestSteps.issue)
    return route.fulfill({ json: { success: true, data: token } })
  })
  return { user, events }
}

for (const { storage, mismatch } of [
  { storage: "localStorage", mismatch: false },
  { storage: "sessionStorage", mismatch: false },
  { storage: "sessionStorage", mismatch: true },
] as const) {
  const scenario = mismatch ? "mismatch" : storage
  test(`A6API New API account detection with ${scenario}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const { user, events } = await stubA6ApiConsole(context)
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      autoProvisionKeyOnAccountAdd: false,
      autoFillCurrentSiteUrlOnAccountAdd: false,
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    const site = await context.newPage()
    await site.goto(origin + "/#/user/settings")
    // Only the original signed-in tab has the sessionStorage hint.
    const signedIn = await site.evaluate(
      async ({ store, id }) => {
        document.cookie = "example=synthetic; Secure; SameSite=None; Path=/"
        window[store].setItem("a6api_session_user_id", id)
        const response = await fetch("/api/user/self", {
          headers: { "New-Api-User": id },
        })
        return (await response.json()).data.id
      },
      { store: storage, id: String(userId) },
    )
    expect(signedIn).toBe(userId)
    events.length = 0
    if (mismatch) user.id = 23
    await openAccountManagementPage({ page, extensionId })
    await page.bringToFront()
    const dialog = await autoDetectAccountFromAddDialog(page, origin)
    await expect(dialog.siteTypeTrigger).toHaveAttribute(
      "data-site-type",
      SITE_TYPES.NEW_API,
      detectionTimeout,
    )
    const error = dialog.dialog.getByTestId(ids.autoDetectErrorMessage)
    await expect
      .poll(
        async () =>
          (await error.isVisible()) ||
          (await dialog.accessTokenInput.inputValue()) === token,
        detectionTimeout,
      )
      .toBe(true)
    await captureVisualViews({
      page,
      extensionDir,
      ready: dialog.siteTypeTrigger,
      captureTarget: dialog.dialog,
      id: "a6api-" + scenario,
    })
    if (mismatch) {
      await expect(error).toContainText(/does not match/)
      await expect(dialog.userIdInput).toHaveValue("17")
      await expect(dialog.usernameInput).toHaveValue("")
      await expect(dialog.accessTokenInput).toHaveValue("")
      expect(await readStoredAccounts(worker)).toEqual([])
      expect(events).toEqual([requestSteps.cookieSelf])
      events.length = 0
      user.id = userId
      await dialog.dialog.getByRole("button", { name: "Re-detect" }).click()
    }
    await expect(dialog.userIdInput).toHaveValue("17")
    await expect(dialog.usernameInput).toHaveValue("demo")
    await expect(dialog.accessTokenInput).toHaveValue(token)
    await expect(error).toBeHidden()
    expect(events).toEqual([
      requestSteps.cookieSelf,
      requestSteps.issue,
      requestSteps.tokenSelf,
    ])
    await expect(dialog.confirmAddButton).toBeEnabled()
    await dialog.confirmAddButton.click()
    await expect(dialog.dialog).toBeHidden()
    const saved = await waitForSavedAccount({
      serviceWorker: worker,
      siteType: SITE_TYPES.NEW_API,
      baseUrl: origin,
    })
    expect(saved.authType).toBe(AuthTypeEnum.AccessToken)
    expect(saved.account_info).toMatchObject({
      id: "17",
      username: "demo",
      access_token: token,
    })
    await site.close()
    await context.clearCookies()
    user.quota = 1_500_000
    events.length = 0
    await refreshAccountRowsAndReadStorage({
      page,
      serviceWorker: worker,
      accountIds: [saved.id],
      expectedBalances: [
        { asset: { kind: "currency", code: "USD" }, value: "3" },
      ],
    })
    expect(events).toContain(requestSteps.tokenSelf)
    const row = await expectAccountListItemVisible(page, saved.id)
    await captureVisualViews({
      page,
      extensionDir,
      ready: row,
      captureTarget: row,
      id: "a6api-saved-" + scenario,
    })
    await row.getByTestId(ids.rowEditButton).click()
    await expect(dialog.userIdInput).toHaveValue("17")
    await expect(dialog.accessTokenInput).toHaveValue(token)
  })
}
