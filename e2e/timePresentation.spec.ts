import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  createProfileVerificationHistoryTarget,
  createVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"
import { API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION } from "~/services/verification/verificationResultHistory/types"
import { SiteHealthStatus } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ timezoneId: "Asia/Singapore" })
const now = Date.parse("2026-11-28T06:30:00Z")

test.beforeEach(async ({ page, context }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.clock.setFixedTime(now)
  await page.emulateMedia({ reducedMotion: "reduce" })
})

test("shows readable check-in status and result times", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { autoCheckin: { globalEnabled: false } })
  await seedStoredAccounts(worker, [
    createStoredAccount({ id: "time-demo", site_name: "Time display demo" }),
  ])
  await seedAutoCheckinStatus(worker, {
    lastRunAt: new Date(now - 300_000).toISOString(),
    lastRunResult: "success",
    perAccount: {
      "time-demo": {
        accountId: "time-demo",
        accountName: "Time display demo",
        status: "success",
        timestamp: now - 300_000,
      },
    },
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  await waitForExtensionRoot(page)
  const ready = page.getByRole("cell", { name: /Time display demo/ }).first()
  await expect(ready).toBeVisible()
  await expect(
    page.getByRole("time").filter({ hasText: "5 minutes ago" }).first(),
  ).toBeVisible()
  await expect(ready.locator("..").getByRole("time")).toHaveText(
    "5 minutes ago",
  )
  await captureVisualViews({
    page,
    ready: page.getByRole("heading", { name: "Batch Check-in" }),
    captureTarget: page.locator("[data-options-page-content]"),
    id: "checkin-times",
    extensionDir,
  })
})

test("shows readable credential creation and update times", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      name: "Time display demo",
      createdAt: now - 14 * 86_400_000,
      updatedAt: now - 300_000,
      expiresAt: now + 86_400_000,
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  const ready = page.getByText("Time display demo", { exact: true })
  await expect(ready).toBeVisible()
  await expect(
    page.getByRole("time").filter({ hasText: "5 minutes ago" }),
  ).toBeVisible()
  await expect(
    page.getByRole("time").filter({ hasText: "11/14 14:30" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready,
    captureTarget: page.locator("[data-options-page-content]"),
    id: "credential-times",
    extensionDir,
  })
  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("time").filter({ hasText: "5 分钟前" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready,
    captureTarget: page.locator("[data-options-page-content]"),
    id: "credential-times-zh",
    extensionDir,
  })
})

test("discloses upcoming and elapsed quota reset boundaries", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    createStoredApiCredentialProfile({
      name: "Quota reset demo",
      telemetryConfig: { mode: "disabled" },
      createdAt: now - 86_400_000,
      updatedAt: now - 300_000,
      telemetrySnapshot: {
        schemaVersion: 2,
        lastSyncTime: now - 300_000,
        health: { status: SiteHealthStatus.Healthy },
        attempts: [],
        facts: {
          quota: {
            windows: [
              {
                type: "weekly",
                unit: { kind: "percent" },
                remainingPercent: 50,
                resetTime: now + 9_000_000,
              },
              {
                type: "fiveHour",
                unit: { kind: "percent" },
                remainingPercent: 0,
                resetTime: now - 1_800_000,
              },
            ],
          },
        },
      },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  const toggle = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.telemetryToggle,
  )
  if ((await toggle.getAttribute("aria-expanded")) === "false")
    await toggle.click()
  const panel = page.getByTestId(
    API_CREDENTIAL_PROFILES_TEST_IDS.telemetryPanel,
  )
  for (const boundary of [
    {
      id: "upcoming",
      text: "Resets in 2h 30m",
      exact: "11/28/2026, 5:00:00 PM",
    },
    {
      id: "elapsed",
      text: "Waiting for reset",
      exact: "11/28/2026, 2:00:00 PM",
    },
  ]) {
    const countdown = panel.getByRole("time").filter({ hasText: boundary.text })
    await expect(countdown).toBeVisible()
    await countdown.focus()
    await expect(page.getByRole("tooltip")).toHaveText(boundary.exact)
    await page.keyboard.press("Escape")
    await captureVisualViews({
      page,
      ready: panel,
      id: `quota-reset-${boundary.id}`,
      extensionDir,
      beforeCapture: async () => {
        await page.keyboard.press("Escape")
        await countdown.click()
        await expect(page.getByRole("tooltip")).toHaveText(boundary.exact)
      },
    })
    await page.keyboard.press("Escape")
  }
})

test("discloses exact verification time in the list and verification dialog", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  const profile = createStoredApiCredentialProfile({
    id: "verified-profile",
    name: "Verified connection",
    telemetryConfig: { mode: "disabled" },
  })
  await context.route(`${profile.baseUrl}/v1/models`, (route) =>
    route.fulfill({ json: { data: [{ id: "gpt-4o-mini" }] } }),
  )
  await seedApiCredentialProfiles(worker, [profile])
  const summary = createVerificationHistorySummary({
    target: createProfileVerificationHistoryTarget(profile.id)!,
    apiType: "openai-compatible",
    verifiedAt: now - 300_000,
    results: [
      { id: "models", status: "pass", latencyMs: 100, summary: "Saved models" },
    ],
  })
  await setPlasmoStorageValue(
    worker,
    STORAGE_KEYS.VERIFICATION_RESULT_HISTORY,
    {
      version: API_VERIFICATION_RESULT_HISTORY_CONFIG_VERSION,
      lastUpdated: now,
      summaries: [summary],
    },
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.API_CREDENTIAL_PROFILES}`,
  )
  await waitForExtensionRoot(page)
  const time = page
    .getByRole("time")
    .filter({ hasText: "5 minutes ago" })
    .first()
  await expect(time).toBeVisible()
  await time.click()
  await expect(page.getByRole("tooltip")).toContainText("2026")
  await page.keyboard.press("Escape")
  await page
    .getByTestId(API_CREDENTIAL_PROFILES_TEST_IDS.verifyButton)
    .first()
    .click()
  const dialog = page.getByRole("dialog", { name: "API Testing", exact: true })
  const verifiedTime = dialog
    .getByRole("time")
    .filter({ hasText: "5 minutes ago" })
    .first()
  await expect(verifiedTime).toBeVisible()
  await captureVisualViews({
    page,
    ready: dialog,
    captureTarget: dialog,
    id: "verification-time",
    extensionDir,
    beforeCapture: async () => {
      const tests = page.getByRole("dialog", { name: "Tests", exact: true })
      if (await tests.isVisible())
        await tests
          .getByRole("button", { name: "Model list", exact: true })
          .click()
    },
  })
  await verifiedTime.focus()
  await expect(page.getByRole("tooltip")).toContainText("2026")
})

test("distinguishes key creation, last use and the precise expiration", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await stubNewApiSiteRoutes(context, {
    initialTokens: [
      {
        id: 1,
        user_id: 1,
        key: "sk-time-fixture",
        status: 1,
        name: "Timestamp key",
        created_time: (now - 14 * 86_400_000) / 1000,
        accessed_time: (now - 300_000) / 1000,
        expired_time: (now + 86_400_000 + 30_000) / 1000,
        remain_quota: 0,
        unlimited_quota: true,
        model_limits_enabled: false,
        model_limits: "",
        allow_ips: "",
        used_quota: 0,
        group: "default",
      },
    ],
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({ id: "time-key", site_name: "Timestamp account" }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=time-key`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow).first()
  await expect(row).toBeVisible()
  const details = row.getByRole("button", { name: /Details.*Timestamp key/i })
  if (await details.count()) await details.click()
  await expect(
    row.getByRole("time").filter({ hasText: "11/14 14:30" }),
  ).toBeVisible()
  await expect(
    row.getByRole("time").filter({ hasText: "5 minutes ago" }),
  ).toBeVisible()
  await expect(
    row.getByRole("time").filter({ hasText: "2026/11/29 14:30:30" }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: row,
    captureTarget: row,
    id: "key-times",
    extensionDir,
  })
})
