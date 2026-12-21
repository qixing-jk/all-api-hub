import { once } from "node:events"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_TARGET_IDS } from "~/features/BasicSettings/components/tabs/CheckinRedeem/searchTargets"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AuthTypeEnum } from "~/types"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("web-assist capability, preference, and verification recovery in Chromium", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const capture = (
    id: string,
    ready: import("@playwright/test").Locator,
    viewport = false,
  ) =>
    captureVisualViews({
      id,
      extensionDir,
      ready,
      page: ready.page(),
      captureTarget: viewport ? undefined : ready,
      useConfiguredViews: false,
    })

  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1360, height: 1000 })

  const worker = await getServiceWorker(context)
  await context.route("https://pmapi.example.invalid/**", async (route) => {
    await route.fulfill({
      contentType: "text/html",
      body: "<!doctype html><title>Manual check-in fixture</title><main>Complete verification here</main>",
    })
  })
  const nativeId = "native-pmplan"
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
  const nativeAccount = createStoredAccount({
    id: nativeId,
    site_name: "Native PM-Plan fixture",
    site_type: SITE_TYPES.PMPLAN,
    site_url: "https://plan.example.invalid",
    account_info: { id: "661", access_token: "" },
    authType: AuthTypeEnum.Cookie,
    cookieAuth: { sessionCookie: "pmplan_session=fixture" },
    checkIn: {
      ...checkIn(SITE_TYPES.PMPLAN, AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn),
      methodKnowledge: {
        methods: {
          [AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
            },
            status: {
              outcome: "known",
              availability: "enabled",
              today: "not_checked",
              requiresManualVerification: true,
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    },
  })
  await seedStoredAccounts(worker, [
    nativeAccount,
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
      name: "When manual verification is needed",
    }),
  ).toBeVisible()
  await expect(
    supportedDialog.getByRole("combobox", {
      name: "When manual verification is needed",
    }),
  ).toContainText("Use global (end attempt)")
  await capture("01-supported-method-preference-off", supportedDialog)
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
      name: "When manual verification is needed",
    }),
  ).toHaveCount(0)
  await capture("02-api-only-method-no-preference", unsupportedDialog)
  await page.keyboard.press("Escape")

  const nativeRow = page.getByTestId(
    getAccountManagementListItemTestId(nativeId),
  )
  await nativeRow.hover()
  await nativeRow.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  const nativeDialog = page.getByRole("dialog")
  await expect(
    nativeDialog.getByRole("combobox", { name: "Check-in method" }),
  ).toBeVisible()
  await expect(
    nativeDialog.getByText("Check-in needs your verification"),
  ).toBeVisible()
  const assistance = nativeDialog.getByRole("combobox", {
    name: "When manual verification is needed",
  })
  await expect(assistance).toContainText("Use global (end attempt)")
  const automatic = nativeDialog.getByRole("switch", {
    name: "Enable daily automatic check-in",
  })
  await expect(automatic).toBeChecked()
  const nativeSection = nativeDialog.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
  )
  await nativeSection.scrollIntoViewIfNeeded()
  await capture("11-native-section", nativeSection)
  await expect(automatic).toBeInViewport()
  await capture("07-native-page", nativeDialog)
  await assistance.click()
  await page.getByRole("option", { name: "Wait for me to verify" }).click()
  await expect(assistance).toContainText("Wait for me to verify")
  await expect(nativeSection.getByText("In-page reminders")).toBeVisible()
  await expect(
    nativeSection.getByRole("button", {
      name: "Manage verification reminders",
    }),
  ).toBeVisible()
  await capture("after-account", nativeSection)
  await automatic.click()
  await expect(automatic).not.toBeChecked()
  await expect(assistance).toHaveCount(0)
  await expect(
    nativeSection.getByText(/Automatic check-in is off for this account/),
  ).toBeVisible()
  await capture("10-native-off", nativeDialog)
  await automatic.click()
  await expect(assistance).toContainText("Wait for me to verify")
  await assistance.click()
  await page.getByRole("option", { name: "Use global (end attempt)" }).click()
  await expect(assistance).toContainText("Use global (end attempt)")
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
          checkInUrl: "https://pmapi.example.invalid/#/console/wallet",
        },
        retryable: false,
      },
      [nativeId]: {
        accountId: nativeId,
        accountName: "Native PM-Plan fixture",
        timestamp,
        status: CHECKIN_RESULT_STATUS.FAILED,
        methodId: AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        messageKey:
          "autoCheckin:providerFallback.verificationAssistanceDisabled",
        messageParams: { checkInUrl: "https://plan.example.invalid/#/" },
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
  const nativeResult = page
    .getByRole("row")
    .filter({ hasText: "Native PM-Plan fixture" })
  await expect(
    nativeResult.getByRole("button", { name: "Continue on check-in page" }),
  ).toBeVisible()
  await expect(
    nativeResult.getByRole("button", { name: "Change global default" }),
  ).toBeVisible()
  await capture("08-native-result", nativeResult)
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
    "Human verification is required. Open the check-in page to complete it: https://pmapi.example.invalid/#/console/wallet",
  )
  await expect(
    page
      .getByRole("row")
      .filter({ hasText: "API-only fixture" })
      .getByRole("button", { name: "Continue on check-in page" }),
  ).toHaveCount(0)
  await capture("03-verification-failure-recovery-off", resultsRow)
  const newApiRow = page.getByRole("row").filter({ hasText: "New API fixture" })
  await expect(
    newApiRow.getByRole("button", { name: "Open account check-in page" }),
  ).toBeVisible()
  await expect(newApiRow).toContainText(
    "Human verification is required. Open the check-in page to complete it: https://new-api.example.invalid/#/checkin",
  )
  await capture("05-new-api-verification-recovery-off", newApiRow)

  await page.setViewportSize({ width: 760, height: 1000 })
  await resultsRow.getByRole("button", { name: "More" }).click()
  await expect(
    page.getByRole("menuitem", { name: "Manual sign-in" }),
  ).toBeVisible()
  await capture(
    "06-verification-recovery-narrow",
    page.getByRole("menuitem", { name: "Manual sign-in" }),
    true,
  )
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 1360, height: 1000 })

  const continueButton = resultsRow.getByRole("button", {
    name: "Continue on check-in page",
  })
  const openedPagePromise = context.waitForEvent("page")
  await continueButton.click()
  const openedPage = await openedPagePromise
  await expect(openedPage).toHaveURL(
    "https://pmapi.example.invalid/#/console/wallet",
  )
  await openedPage.close()

  const settingsPagePromise = context.waitForEvent("page")
  await resultsRow
    .getByRole("button", { name: "Change global default" })
    .click()
  const settingsPage = await settingsPagePromise
  await expect(settingsPage).toHaveURL(/options\.html\?.*checkinRedeem.*#basic/)
  await settingsPage.setViewportSize({ width: 1360, height: 1000 })
  await settingsPage.emulateMedia({ reducedMotion: "reduce" })
  const assistSetting = settingsPage.locator(
    "#" + AUTO_CHECKIN_TARGET_IDS.continueWhenVerificationRequired,
  )
  await expect(assistSetting).toBeVisible()
  await expect(assistSetting).toContainText(
    "Automatic verification is still attempted when off",
  )
  await expect(assistSetting.getByRole("switch")).not.toBeChecked()
  await capture("09-global-setting", assistSetting)
  const pageReminder = settingsPage.getByRole("switch", {
    name: "In-page reminders",
    exact: true,
  })
  await expect(pageReminder).toHaveCount(0)
  await assistSetting.getByRole("switch").click()
  await expect(pageReminder).toBeChecked()
  await capture("after-checkin", pageReminder, true)
  const browserReminder = settingsPage.getByRole("switch", {
    name: "Browser notifications",
    exact: true,
  })
  await expect(browserReminder).not.toBeChecked()
  await browserReminder.click()
  const permission = settingsPage.getByRole("dialog", {
    name: "Allow browser notifications from All API Hub",
  })
  await expect(permission).toBeVisible()
  await permission.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(browserReminder).not.toBeChecked()
  await expect(pageReminder).toBeChecked()
  await pageReminder.click()
  await expect(
    settingsPage.getByText(/All verification reminders are off/),
  ).toBeVisible()
  await settingsPage
    .getByRole("button", { name: "Manage verification reminders" })
    .click()
  await expect(settingsPage).toHaveURL(/tab=notifications/)
  const panel = settingsPage.locator(
    "#" + SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST,
  )
  await expect(panel).toBeInViewport()
  const notificationReminder = panel.getByRole("switch", {
    name: "In-page reminders",
  })
  await expect(notificationReminder).not.toBeChecked()
  await settingsPage.setViewportSize({ width: 390, height: 844 })
  await panel.scrollIntoViewIfNeeded()
  await capture("after-quiet-narrow", panel)
  await panel.getByRole("button", { name: "Reset", exact: true }).click()
  await expect(notificationReminder).toBeChecked()
  await settingsPage.setViewportSize({ width: 1360, height: 1000 })
  await settingsPage.goBack()
  await expect(assistSetting).toBeVisible()
  await expect(pageReminder).toBeChecked()
  // Bookmarks created before the move include the old tab.
  await settingsPage.goto(
    `chrome-extension://${extensionId}/options.html?tab=refresh&anchor=${SETTINGS_ANCHORS.SHIELD_TURNSTILE_ASSIST}#basic`,
  )
  await expect(panel).toBeInViewport()
  await expect(notificationReminder).toBeChecked()
  await capture("after-reminders", panel, true)
  await expect(
    settingsPage.getByText("Task notifications", { exact: true }).first(),
  ).toBeVisible()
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
  await capture("04-verification-failure-recovery-on", enabledRow, true)

  expect(extensionDir).toContain("chrome-mv3")
})

test("pending verification keeps status checks and account navigation separate", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
  await context.route("https://new-api.example.invalid/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<main>Account page</main>",
    }),
  )
  const account = createStoredAccount({
    id: "pending-verification",
    site_name: "Pending New API",
    site_type: SITE_TYPES.NEW_API,
    site_url: "https://new-api.example.invalid",
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: "manual", methodId },
    },
  })
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
    },
  })
  await seedStoredAccounts(worker, [account])
  await seedAutoCheckinStatus(worker, {
    perAccount: {
      [account.id]: {
        accountId: account.id,
        accountName: account.site_name,
        methodId,
        timestamp: Date.now(),
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reconciliation: "unknown",
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
        retryable: false,
      },
    },
    accountsSnapshot: [],
  } as never)
  await page.goto(
    `chrome-extension://${extensionId}/options.html#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByRole("row").filter({ hasText: account.site_name })
  for (const width of [1360, 760]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect(row).toContainText("Pending confirmation")
    if (width === 1360)
      await expect(
        row.getByRole("button", { name: "Verify status" }),
      ).toBeVisible()
    await row.getByRole("button", { name: "More" }).click()
    const verify = page.getByRole("menuitem", { name: "Verify status" })
    await expect(verify).toBeVisible()
    await expect(page.getByRole("menuitem", { name: "Retry" })).toHaveCount(0)
    const open = page.getByRole("menuitem", {
      name: "Open account check-in page",
    })
    await expect(open).toBeVisible()
    await captureVisualViews({
      page,
      ready: verify,
      extensionDir,
      id: `pending-verification-${width}`,
      useConfiguredViews: false,
    })
    const [opened] = await Promise.all([
      context.waitForEvent("page"),
      open.click(),
    ])
    await expect(opened).toHaveURL(
      "https://new-api.example.invalid/console/personal",
    )
    await opened.close()
    await expect(row).toContainText("Pending confirmation")
  }
})

const recoveryMethods = [
  [AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn, "/check-in"],
  [AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn, "/checkin"],
  [AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn, "/points"],
] as const

for (const [methodId, defaultPath] of recoveryMethods) {
  test(`manual recovery opens the matched ${methodId} page`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "en")
    const worker = await getServiceWorker(context)
    const override = "/rewards?tab=daily"
    // Extension-created tabs can navigate before Playwright attaches.
    const server = createServer((request, response) => {
      if (request.url !== defaultPath && request.url !== override) {
        response.writeHead(404).end()
        return
      }
      response
        .writeHead(200, { "Content-Type": "text/html" })
        .end("<main>Check-in fixture</main>")
    })
    server.listen(0, "127.0.0.1")
    await once(server, "listening")
    try {
      const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      const paths = [defaultPath, override]
      const accounts = paths.map((path) =>
        createStoredAccount({
          id: path === defaultPath ? "default" : "custom",
          site_name: `${methodId} ${path === defaultPath ? "default" : "custom"}`,
          site_url: baseUrl,
          site_type: SITE_TYPES.SUB2API,
          checkIn: {
            ...(path === override ? { nativePagePath: override } : {}),
            automaticExecutionEnabled: true,
            continueWhenVerificationRequired: false,
            selection: { mode: "automatic", methodId },
            methodKnowledge: {
              methods: {
                [methodId]: {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt: Date.now() },
                  },
                },
              },
            },
          },
        }),
      )
      await seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          globalEnabled: false,
          pretriggerDailyOnUiOpen: false,
        },
      })
      await seedStoredAccounts(worker, accounts)
      await seedAutoCheckinStatus(worker, {
        perAccount: Object.fromEntries(
          accounts.map((account) => [
            account.id,
            {
              accountId: account.id,
              accountName: account.site_name,
              methodId,
              timestamp: Date.now(),
              status: CHECKIN_RESULT_STATUS.FAILED,
              reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
              retryable: false,
            },
          ]),
        ),
        accountsSnapshot: [],
      } as never)
      await page.goto(
        `chrome-extension://${extensionId}/options.html#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
      )
      await waitForExtensionRoot(page)
      for (const width of [1360, 760]) {
        await page.setViewportSize({ width, height: 1000 })
        for (const [index, account] of accounts.entries()) {
          const row = page
            .getByRole("row")
            .filter({ hasText: account.site_name })
          await expect(row).toBeVisible()
          await expect(
            row.getByRole("button", { name: "Change global default" }),
          ).toHaveCount(0)
          if (width === 760)
            await row.getByRole("button", { name: "More" }).click()
          const action =
            width === 760
              ? page.getByRole("menuitem", { name: "Manual sign-in" })
              : row.getByRole("button", { name: "Continue on check-in page" })
          await expect(action).toBeVisible()
          if (index === 0)
            await captureVisualViews({
              page,
              ready: action,
              extensionDir,
              id: `recovery-${methodId.split(":")[0]}-${width}`,
              useConfiguredViews: false,
            })
          const [opened] = await Promise.all([
            context.waitForEvent("page", { timeout: 10000 }),
            action.click(),
          ])
          await expect(opened).toHaveURL(baseUrl + paths[index])
          await expect(opened.getByText("Check-in fixture")).toBeVisible()
          console.log(methodId, width, account.id, opened.url())
          await opened.close()
        }
      }
    } finally {
      server.closeAllConnections()
      server.close()
    }
  })
}
