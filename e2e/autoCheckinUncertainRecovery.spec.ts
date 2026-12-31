import type { Page, Worker } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  AUTO_CHECKIN_SCHEDULE_MODE,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedTodayDailyRunTarget,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const AUTO_CHECKIN_STATUS_STORAGE_KEY = "autoCheckin_status"
const AUTO_CHECKIN_RETRY_ALARM_NAME = "autoCheckinRetry"
const ACCOUNT_ID = "uncertain-reentry-account"
const ACCOUNT_NAME = "Uncertain Re-entry Account"
const SITE_URL = "https://auto-checkin-uncertain.example.invalid"
const RATE_LIMIT_ACCOUNT_ID = "rate-limit-retry-account"
const RATE_LIMIT_ACCOUNT_NAME = "Rate-Limited Retry Account"
const RATE_LIMIT_SITE_URL = "https://auto-checkin-rate-limit.example.invalid"

function getLocalDay(date = new Date()) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function autoCheckinOptionsUrl(extensionId: string) {
  return `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`
}

async function installServiceWorkerClock(worker: Worker, date: Date) {
  await worker.evaluate((timestamp) => {
    const NativeDate = Date
    const FixedDate = function (...args: unknown[]) {
      return args.length === 0
        ? new NativeDate(timestamp)
        : new NativeDate(...(args as [string | number | Date]))
    }
    Object.setPrototypeOf(FixedDate, NativeDate)
    FixedDate.prototype = NativeDate.prototype
    Object.defineProperties(FixedDate, {
      now: { value: () => timestamp },
      parse: { value: NativeDate.parse },
      UTC: { value: NativeDate.UTC },
    })
    globalThis.Date = FixedDate as unknown as DateConstructor
  }, date.getTime())
}

async function readAutoCheckinStatus(
  serviceWorker: Worker,
): Promise<AutoCheckinStatus | null> {
  const raw = await getPlasmoStorageRawValue<unknown>(
    serviceWorker,
    AUTO_CHECKIN_STATUS_STORAGE_KEY,
  )
  return typeof raw === "string" ? (JSON.parse(raw) as AutoCheckinStatus) : null
}

async function openAutoCheckinOptionsPage(page: Page, extensionId: string) {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.goto(autoCheckinOptionsUrl(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  await expect(page.getByRole("button", { name: "Run now" })).toBeVisible()
}

test("reconciles a persisted uncertain check-in on retry re-entry without a duplicate mutation", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const today = getLocalDay()
  let statusReadCount = 0
  let mutationPostCount = 0
  const protocolRequestMethods: string[] = []

  await stubLlmMetadataIndex(context)
  await context.route(`${SITE_URL}/api/user/checkin**`, async (route) => {
    const request = route.request()
    protocolRequestMethods.push(request.method())
    if (request.method() === "GET") {
      statusReadCount += 1
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: {
            enabled: true,
            stats: { checked_in_today: true },
          },
        }),
      })
      return
    }

    if (request.method() === "POST") {
      mutationPostCount += 1
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ success: false, message: "unexpected retry" }),
      })
      return
    }

    await route.fallback()
  })

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: ACCOUNT_ID,
      site_name: ACCOUNT_NAME,
      site_url: SITE_URL,
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        id: "uncertain-user",
        username: "uncertain-user",
        access_token: "uncertain-token",
      },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }),
  ])
  await seedUserPreferences(serviceWorker, {
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: true,
      pretriggerDailyOnUiOpen: false,
      windowStart: "00:00",
      windowEnd: "23:59",
      scheduleMode: AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC,
      deterministicTime: "23:58",
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 2,
      },
    },
  })

  // A fresh worker schedules the daily alarm, then clears an empty retry
  // queue. Wait for that final startup write before installing a persisted
  // retry: the storage lock cannot prevent a later scheduling decision made
  // from the pre-seed empty queue from clearing our new retry state.
  await expect
    .poll(
      async () => (await readAutoCheckinStatus(serviceWorker))?.pendingRetry,
    )
    .toBe(false)

  await seedAutoCheckinStatus(serviceWorker, {
    lastDailyRunDay: today,
    lastRunAt: new Date(Date.now() - 60_000).toISOString(),
    lastRunResult: "failed",
    perAccount: {
      [ACCOUNT_ID]: {
        accountId: ACCOUNT_ID,
        accountName: ACCOUNT_NAME,
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        messageKey: "autoCheckin:providerFallback.unknownError",
        reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
        timestamp: Date.now() - 60_000,
      },
    },
    summary: {
      totalEligible: 1,
      executed: 1,
      successCount: 0,
      failedCount: 0,
      uncertainCount: 1,
      skippedCount: 0,
      needsRetry: true,
    },
    accountsSnapshot: [
      {
        accountId: ACCOUNT_ID,
        accountName: ACCOUNT_NAME,
        siteType: SITE_TYPES.NEW_API,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        isCheckedInToday: false,
        lastResult: {
          accountId: ACCOUNT_ID,
          accountName: ACCOUNT_NAME,
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
          timestamp: Date.now() - 60_000,
        },
      },
    ],
    retryState: {
      day: today,
      pendingAccountIds: [ACCOUNT_ID],
      attemptsByAccount: { [ACCOUNT_ID]: 1 },
    },
    pendingRetry: true,
    retryAlarmTargetDay: today,
  } satisfies AutoCheckinStatus)

  // The options page is the persisted-state re-entry point: it must render the
  // uncertain result before the background retry alarm is allowed to reconcile.
  await openAutoCheckinOptionsPage(page, extensionId)
  // Wait for the initial status load to paint the results table before arming
  // the retry alarm. Otherwise the alarm can fire, rewrite perAccount to
  // "skipped", and its RunCompleted refresh can beat the first GetStatus
  // response under CI worker contention, so the uncertain badge never paints.
  const accountRow = page.getByRole("row").filter({ hasText: ACCOUNT_NAME })
  await expect(accountRow).toBeVisible()
  await expect(
    accountRow.getByText("Pending confirmation", { exact: true }),
  ).toBeVisible()

  // Scheduling the real MV3 alarm exercises a fresh scheduler boundary. The
  // retry path must read authoritative status first and therefore discover that
  // the check-in already happened without issuing a second POST.
  await serviceWorker.evaluate(async (alarmName) => {
    const chromeApi = (globalThis as any).chrome
    await chromeApi.alarms.create(alarmName, { when: Date.now() + 1_000 })
  }, AUTO_CHECKIN_RETRY_ALARM_NAME)

  await expect
    .poll(async () => await readAutoCheckinStatus(serviceWorker), {
      message: "retry re-entry should reconcile the uncertain account",
      timeout: 15_000,
    })
    .toEqual(
      expect.objectContaining({
        pendingRetry: false,
        perAccount: expect.objectContaining({
          [ACCOUNT_ID]: expect.objectContaining({
            accountId: ACCOUNT_ID,
            status: "skipped",
          }),
        }),
      }),
    )

  const finalStatus = await readAutoCheckinStatus(serviceWorker)
  expect(finalStatus?.pendingRetry).toBe(false)
  expect(finalStatus?.retryState?.pendingAccountIds).toEqual([])
  expect(statusReadCount).toBeGreaterThan(0)
  expect(mutationPostCount).toBe(0)
  expect(protocolRequestMethods[0]).toBe("GET")

  // Re-entry must render the persisted reconciliation rather than the stale
  // uncertain row that was visible before the background alarm completed.
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(
    accountRow.getByText("Already checked in", { exact: true }),
  ).toBeVisible()
})

test("shows a 429 result promptly and status-checks before the background retry", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  // The test extension intentionally disables production token-bucket delays;
  // Retry-After admission timing is covered by siteRequestLimiter unit tests.
  const serviceWorker = await getServiceWorker(context)
  // Native alarms still use the real clock. Keep both scheduled alarms in the
  // future until the test triggers each one, even across local midnight.
  const fixedNow = new Date()
  fixedNow.setDate(fixedNow.getDate() + 1)
  fixedNow.setHours(12, 0, 0, 0)
  const today = getLocalDay(fixedNow)
  await installServiceWorkerClock(serviceWorker, fixedNow)
  let statusReadCount = 0
  let mutationPostCount = 0
  let rateLimitAt = 0
  const protocolMethods: string[] = []

  await stubLlmMetadataIndex(context)
  await context.route(
    `${RATE_LIMIT_SITE_URL}/api/user/checkin**`,
    async (route) => {
      protocolMethods.push(route.request().method())
      if (route.request().method() === "GET") {
        statusReadCount += 1
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              enabled: true,
              stats: { checked_in_today: mutationPostCount > 1 },
            },
          }),
        })
        return
      }
      if (route.request().method() === "POST") {
        mutationPostCount += 1
        if (mutationPostCount === 1) {
          rateLimitAt = Date.now()
          await route.fulfill({
            status: 429,
            headers: { "Retry-After": "3" },
            contentType: "application/json",
            body: JSON.stringify({
              success: false,
              message: "Too many requests",
            }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            message: "Checked in",
            data: { checkin_date: today, quota_awarded: 0 },
          }),
        })
        return
      }
      await route.fallback()
    },
  )

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: RATE_LIMIT_ACCOUNT_ID,
      site_name: RATE_LIMIT_ACCOUNT_NAME,
      site_url: RATE_LIMIT_SITE_URL,
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        id: "rate-limit-user",
        username: "rate-limit-user",
        access_token: "rate-limit-token",
      },
      checkIn: createCompatibilityCheckInConfig({
        siteType: SITE_TYPES.NEW_API,
        supported: true,
        automaticExecutionEnabled: true,
      }),
    }),
  ])
  await seedUserPreferences(serviceWorker, {
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: true,
      pretriggerDailyOnUiOpen: false,
      windowStart: "00:00",
      windowEnd: "23:59",
      scheduleMode: AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC,
      deterministicTime: "23:58",
      retryStrategy: {
        enabled: true,
        intervalMinutes: 30,
        maxAttemptsPerDay: 2,
      },
    },
  })

  await openAutoCheckinOptionsPage(page, extensionId)
  // Startup may have restored the real day's target before we installed the worker clock.
  await seedTodayDailyRunTarget(page)
  await expect
    .poll(() => readAutoCheckinStatus(serviceWorker))
    .toMatchObject({
      dailyAlarmTargetDay: today,
      pendingRetry: false,
    })
  const dailyAlarmAt = Date.now() + 500
  await serviceWorker.evaluate(
    async ({ alarmName, when }) => {
      const chromeApi = (globalThis as any).chrome
      await chromeApi.alarms.create(alarmName, { when })
    },
    { alarmName: "autoCheckinDaily", when: dailyAlarmAt },
  )

  await expect
    .poll(async () => await readAutoCheckinStatus(serviceWorker), {
      message:
        "the initial rate-limited attempt should finish without an inline replay",
      timeout: 15_000,
    })
    .toEqual(
      expect.objectContaining({
        lastDailyRunDay: today,
        pendingRetry: true,
        perAccount: expect.objectContaining({
          [RATE_LIMIT_ACCOUNT_ID]: expect.objectContaining({
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: "upstream_rejected",
            retryable: true,
          }),
        }),
      }),
    )
  expect(mutationPostCount).toBe(1)
  const accountRow = page
    .getByRole("row")
    .filter({ hasText: RATE_LIMIT_ACCOUNT_NAME })
  await expect(accountRow).toBeVisible()
  await expect(page.getByText("Retry pending", { exact: true })).toBeVisible()
  await captureVisualViews({
    page,
    ready: accountRow,
    captureTarget: accountRow,
    id: "checkin-rate-limited-pending-retry",
    extensionDir,
  })

  await expect
    .poll(() => readAutoCheckinStatus(serviceWorker))
    .toMatchObject({
      retryAlarmTargetDay: today,
    })
  const retryAlarmAt = Date.now() + 500
  await serviceWorker.evaluate(
    async ({ alarmName, when }) => {
      const chromeApi = (globalThis as any).chrome
      await chromeApi.alarms.create(alarmName, { when })
    },
    { alarmName: AUTO_CHECKIN_RETRY_ALARM_NAME, when: retryAlarmAt },
  )

  await expect
    .poll(async () => await readAutoCheckinStatus(serviceWorker), {
      message:
        "the background retry should wait, read status, then execute once",
      timeout: 15_000,
    })
    .toEqual(
      expect.objectContaining({
        pendingRetry: false,
        perAccount: expect.objectContaining({
          [RATE_LIMIT_ACCOUNT_ID]: expect.objectContaining({
            status: CHECKIN_RESULT_STATUS.SUCCESS,
          }),
        }),
      }),
    )
  expect(mutationPostCount).toBe(2)
  expect(statusReadCount).toBeGreaterThan(1)
  expect(protocolMethods.slice(-2)).toEqual(["GET", "POST"])
  expect(rateLimitAt).toBeGreaterThan(0)
})
