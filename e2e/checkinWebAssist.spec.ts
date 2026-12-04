import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test("web-assist capability, preference, and verification recovery in Chromium", async ({
  page,
  context,
  extensionId,
  extensionDir,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1360, height: 1000 })

  const worker = await getServiceWorker(context)
  await context.route("https://pmapi.example.invalid/**", async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Manual check-in fixture</title><main>Complete verification here</main>",
    })
  })
  const supportedId = "web-assist-pmapi"
  const newApiId = "web-assist-new-api"
  const unsupportedId = "web-assist-anyrouter"
  const checkIn = (siteType: string, methodId: string) => {
    const config = createCompatibilityCheckInConfig({
      siteType: siteType as never,
      supported: true,
      automaticExecutionEnabled: true,
    })
    config.selection = { mode: "manual", methodId: methodId as never }
    return config
  }
  const supportedAccount = createStoredAccount({
    id: supportedId,
    site_name: "Web assist supported fixture",
    site_type: SITE_TYPES.PMAPI,
    site_url: "https://pmapi.example.invalid",
    account_info: { id: "fixture-user", access_token: "fixture-token" },
    checkIn: checkIn(
      SITE_TYPES.PMAPI,
      AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
    ),
  })
  const unsupportedAccount = createStoredAccount({
    id: unsupportedId,
    site_name: "API-only fixture",
    site_type: SITE_TYPES.ANYROUTER,
    site_url: "https://anyrouter.example.invalid",
    account_info: { id: "fixture-user", access_token: "fixture-token" },
    checkIn: checkIn(
      SITE_TYPES.ANYROUTER,
      AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
    ),
  })
  const newApiAccount = createStoredAccount({
    id: newApiId,
    site_name: "New API fixture",
    site_type: SITE_TYPES.NEW_API,
    site_url: "https://new-api.example.invalid",
    account_info: { id: "fixture-user", access_token: "fixture-token" },
    checkIn: checkIn(
      SITE_TYPES.NEW_API,
      AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    ),
  })
  await seedStoredAccounts(worker, [
    supportedAccount,
    newApiAccount,
    unsupportedAccount,
  ])
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
      continueWhenVerificationRequired: false,
    },
  })

  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const supportedRow = page.getByTestId(
    getAccountManagementListItemTestId(supportedId),
  )
  await supportedRow.hover()
  await supportedRow
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton)
    .click()
  const supportedDialog = page.getByRole("dialog")
  await expect(
    supportedDialog.getByRole("combobox", {
      name: "After verification blocks check-in",
    }),
  ).toBeVisible()
  await expect(
    supportedDialog.getByRole("combobox", {
      name: "After verification blocks check-in",
    }),
  ).toContainText("Use global (end attempt)")
  await supportedDialog.screenshot({
    path: testInfo.outputPath("01-supported-method-preference-off.png"),
    animations: "disabled",
  })
  await page.keyboard.press("Escape")

  const unsupportedRow = page.getByTestId(
    getAccountManagementListItemTestId(unsupportedId),
  )
  await unsupportedRow.hover()
  await unsupportedRow
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton)
    .click()
  const unsupportedDialog = page.getByRole("dialog")
  await expect(
    unsupportedDialog.getByRole("combobox", {
      name: "Check-in method",
    }),
  ).toBeVisible()
  await expect(
    unsupportedDialog.getByRole("combobox", {
      name: "After verification blocks check-in",
    }),
  ).toHaveCount(0)
  await unsupportedDialog.screenshot({
    path: testInfo.outputPath("02-api-only-method-no-preference.png"),
    animations: "disabled",
  })
  await page.keyboard.press("Escape")

  const timestamp = Date.now() - 60_000
  await seedAutoCheckinStatus(worker, {
    perAccount: {
      [supportedId]: {
        accountId: supportedId,
        accountName: "Web assist supported fixture",
        timestamp,
        status: CHECKIN_RESULT_STATUS.FAILED,
        methodId: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        messageKey:
          "autoCheckin:providerFallback.verificationAssistanceDisabled",
        messageParams: {
          checkInUrl: "https://pmapi.example.invalid/check-in",
        },
        retryable: false,
      },
      [unsupportedId]: {
        accountId: unsupportedId,
        accountName: "API-only fixture",
        timestamp,
        status: CHECKIN_RESULT_STATUS.FAILED,
        methodId: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        retryable: false,
      },
      [newApiId]: {
        accountId: newApiId,
        accountName: "New API fixture",
        timestamp,
        status: CHECKIN_RESULT_STATUS.FAILED,
        methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        messageKey:
          "autoCheckin:providerFallback.verificationAssistanceDisabled",
        messageParams: {
          checkInUrl: "https://new-api.example.invalid/#/checkin",
        },
        retryable: false,
      },
    },
    accountsSnapshot: [],
  } as never)
  await page.evaluate((hash) => {
    window.location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  await expect(
    page.getByRole("button", { name: "Continue on check-in page" }),
  ).toHaveCount(2)
  const resultsRow = page
    .getByRole("row")
    .filter({ hasText: "Web assist supported fixture" })
  await expect(
    resultsRow.getByRole("button", { name: "Continue on check-in page" }),
  ).toBeVisible()
  await expect(
    resultsRow.getByRole("button", { name: "Change global default" }),
  ).toBeVisible()
  await expect(resultsRow).toContainText(
    "Human verification is required. Open the check-in page to complete it: https://pmapi.example.invalid/check-in",
  )
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "API-only fixture" })
      .getByRole("button", { name: "Continue on check-in page" }),
  ).toHaveCount(0)
  await resultsRow.screenshot({
    path: testInfo.outputPath("03-verification-failure-recovery-off.png"),
    animations: "disabled",
  })
  const newApiRow = page.getByRole("row").filter({ hasText: "New API fixture" })
  await expect(newApiRow).toContainText(
    "Human verification is required. Open the check-in page to complete it: https://new-api.example.invalid/#/checkin",
  )
  await newApiRow.screenshot({
    path: testInfo.outputPath("05-new-api-verification-recovery-off.png"),
    animations: "disabled",
  })

  await page.setViewportSize({ width: 760, height: 1000 })
  await resultsRow.getByRole("button", { name: "More" }).click()
  await expect(
    page.getByRole("menuitem", { name: "Manual sign-in" }),
  ).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("06-verification-recovery-narrow.png"),
    animations: "disabled",
  })
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 1360, height: 1000 })

  const continueButton = resultsRow.getByRole("button", {
    name: "Continue on check-in page",
  })
  const openedPagePromise = context.waitForEvent("page")
  await continueButton.click()
  const openedPage = await openedPagePromise
  await expect(openedPage).toHaveURL(/pmapi\.example\.invalid/)
  await openedPage.close()

  const settingsPagePromise = context.waitForEvent("page")
  await resultsRow
    .getByRole("button", { name: "Change global default" })
    .click()
  const settingsPage = await settingsPagePromise
  await expect(settingsPage).toHaveURL(/options\.html\?.*checkinRedeem.*#basic/)
  await settingsPage.close()

  await seedUserPreferences(worker, {
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
      continueWhenVerificationRequired: true,
    },
  })
  await page.reload()
  await waitForExtensionRoot(page)
  const enabledRow = page
    .getByRole("row")
    .filter({ hasText: "Web assist supported fixture" })
  await expect(
    enabledRow.getByRole("button", { name: "Continue on check-in page" }),
  ).toBeVisible()
  await expect(
    enabledRow.getByRole("button", { name: "Change global default" }),
  ).toHaveCount(0)
  await page.screenshot({
    path: testInfo.outputPath("04-verification-failure-recovery-on.png"),
    animations: "disabled",
  })

  expect(extensionDir).toContain("chrome-mv3")
})
