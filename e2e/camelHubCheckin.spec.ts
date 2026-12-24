import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { openAccountManagementPage } from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { withUiCreatedAccount } from "~~/scripts/cdp/sandbox.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
} from "~~/scripts/flows/auto-detect.mjs"

test("detects a branded New API account before selecting daily check-in", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const baseUrl = "https://camel.kr777.top"
  const headers = { "X-New-Api-Version": "v2.6.1208-u16375" }
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubNewApiSiteRoutes(context, {
    baseUrl,
    title: "CaMeL AI",
    systemName: "CaMeL AI",
  })
  await context.route(`${baseUrl}/api/status`, (route) =>
    route.fulfill({
      headers,
      json: {
        success: true,
        data: { system_name: "CaMeL AI", checkin_enabled: true, price: 7 },
      },
    }),
  )
  await context.route(`${baseUrl}/api/user/self`, (route) => {
    if (route.request().headers()["new-api-user"]) return route.fallback()
    return route.fulfill({
      status: 401,
      headers,
      json: { success: false, message: "auth.not_logged_in" },
    })
  })
  const calls: string[] = []
  await context.route(`${baseUrl}/api/user/checkin**`, (route) => {
    calls.push(route.request().method())
    return route.fulfill({
      json: {
        success: true,
        data: { enabled: true, stats: { checked_in_today: false } },
      },
    })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const site = await context.newPage()
  await site.goto(baseUrl)
  await site.evaluate(() =>
    localStorage.setItem(
      "user",
      JSON.stringify({ id: 1, username: "e2e-user" }),
    ),
  )
  await openAccountManagementPage({ page, extensionId })
  await page.bringToFront()
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
    .fill(baseUrl)
  await detectAccountSiteType({ page, expectedType: SITE_TYPES.NEW_API })
  await assertAccountDetectionOutcome({
    page,
    expectedType: SITE_TYPES.NEW_API,
    fields: {
      userIdInput: "1",
      usernameInput: "e2e-user",
      siteUrlInput: baseUrl,
      accessTokenInput: "e2e-token",
    },
    saveState: "enabled",
  })
  await captureVisualViews({
    page,
    ready: dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    captureTarget: dialog,
    extensionDir,
    id: "camel-type",
  })
  const section = dialog.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
  )
  const method = section.getByRole("combobox", { name: "Check-in method" })
  await section.getByRole("button", { name: "Detect method" }).click()
  await expect(method).toContainText("Daily check-in")
  await captureVisualViews({
    page,
    ready: method,
    captureTarget: section,
    extensionDir,
    id: "camel-detected",
  })
  await withUiCreatedAccount(
    worker,
    async (name) => {
      await dialog
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput)
        .fill(name)
      await dialog
        .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton)
        .click()
      await expect(dialog).toBeHidden()
    },
    async (saved) => {
      expect(saved).toMatchObject({
        site_url: baseUrl,
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn },
        },
      })
      const row = page.getByTestId(getAccountManagementListItemTestId(saved.id))
      await row.hover()
      await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
      await expect(
        dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
      ).toHaveAttribute("data-site-type", SITE_TYPES.NEW_API)
      await expect(method).toContainText("Daily check-in")
      expect(calls.length).toBeGreaterThan(0)
      expect(calls.every((call) => call === "GET")).toBe(true)
    },
  )
})
