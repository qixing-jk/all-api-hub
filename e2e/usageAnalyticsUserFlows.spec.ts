import fs from "node:fs/promises"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { CURRENCIES } from "~/constants/money"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { USAGE_ANALYTICS_TEST_IDS } from "~/features/UsageAnalytics/testIds"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import {
  ASSET_KINDS,
  EVIDENCE_KINDS,
} from "~/services/amounts/financialConstants"
import { recordedLogCharge } from "~/services/amounts/usage"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
import { USAGE_HISTORY_STORAGE_KEYS } from "~/services/history/usageHistory/constants"
import { ingestConsumeLogItems } from "~/services/history/usageHistory/core"
import {
  LogType,
  type LogItem,
} from "~/services/history/usageHistory/usageLogModel"
import { AuthTypeEnum } from "~/types"
import type {
  UsageHistoryAggregate,
  UsageHistoryExport,
  UsageHistoryLatencyAggregate,
  UsageHistoryStore,
} from "~/types/usageHistory"
import {
  getDayKeyFromUnixSeconds,
  subtractDaysFromDayKey,
} from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createUsageHistoryAccountStore,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUsageHistoryStore,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getPlasmoStorageJsonValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const usageMetricViews: NonNullable<
  Parameters<typeof captureVisualViews>[0]["views"]
> = [
  { id: "wide", theme: "light", width: 1440, height: 960 },
  { id: "compact", theme: "dark", width: 390, height: 844 },
]

const USAGE_ANALYTICS_URL = (extensionId: string) =>
  `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.USAGE_ANALYTICS}`

const aggregate = (
  requests: number,
  promptTokens: number,
  completionTokens: number,
  quotaConsumed: number,
): UsageHistoryAggregate => ({
  requests,
  promptTokens,
  completionTokens,
  totalTokens: promptTokens + completionTokens,
  ...(quotaConsumed > 0 ? { referenceCostUsd: quotaConsumed / 500_000 } : {}),
})

const latency = (
  count: number,
  slowCount = 0,
): UsageHistoryLatencyAggregate => ({
  count,
  sum: count * 1.2,
  max: slowCount > 0 ? 6 : 2,
  slowCount,
  unknownCount: 0,
  buckets: [0, count, 0, 0, 0, slowCount, 0, 0, 0, 0, 0],
})

async function seedUsageAnalyticsJourneyData(
  serviceWorker: Awaited<ReturnType<typeof getServiceWorker>>,
) {
  const todayKey = getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000))
  const yesterdayKey = subtractDaysFromDayKey(todayKey, 1)

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "usage-account-a",
      site_name: "Usage Hub A",
      site_url: "https://usage-a.example.com",
      account_info: {
        id: "21",
        username: "usage-user-a",
        access_token: "usage-token-a",
      },
    }),
    createStoredAccount({
      id: "usage-account-b",
      site_name: "Usage Hub B",
      site_url: "https://usage-b.example.com",
      account_info: {
        id: "22",
        username: "usage-user-b",
        access_token: "usage-token-b",
      },
    }),
  ])
  await seedUsageHistoryStore(serviceWorker, {
    "usage-account-a": createUsageHistoryAccountStore({
      daily: {
        [yesterdayKey]: aggregate(3, 1_000, 2_000, 300_000),
        [todayKey]: aggregate(5, 2_000, 4_000, 600_000),
      },
      hourly: {
        [todayKey]: {
          "09": aggregate(2, 500, 900, 100_000),
          "10": aggregate(3, 1_500, 3_100, 500_000),
        },
      },
      dailyByModel: {
        "gpt-4o-mini": {
          [todayKey]: aggregate(4, 1_700, 3_200, 450_000),
        },
        "claude-sonnet-4.5": {
          [todayKey]: aggregate(1, 300, 800, 150_000),
        },
      },
      tokenNamesById: {
        "101": "Production key",
        "102": "Batch key",
      },
      dailyByToken: {
        "101": {
          [todayKey]: aggregate(4, 1_700, 3_200, 450_000),
        },
        "102": {
          [todayKey]: aggregate(1, 300, 800, 150_000),
        },
      },
      hourlyByToken: {
        "101": {
          [todayKey]: {
            "09": aggregate(2, 500, 900, 100_000),
            "10": aggregate(2, 1_200, 2_300, 350_000),
          },
        },
      },
      dailyByTokenByModel: {
        "101": {
          "gpt-4o-mini": {
            [todayKey]: aggregate(4, 1_700, 3_200, 450_000),
          },
        },
        "102": {
          "claude-sonnet-4.5": {
            [todayKey]: aggregate(1, 300, 800, 150_000),
          },
        },
      },
      latencyDaily: {
        [todayKey]: latency(5, 1),
      },
      latencyDailyByModel: {
        "gpt-4o-mini": {
          [todayKey]: latency(4, 0),
        },
        "claude-sonnet-4.5": {
          [todayKey]: latency(1, 1),
        },
      },
      latencyDailyByToken: {
        "101": {
          [todayKey]: latency(4, 0),
        },
        "102": {
          [todayKey]: latency(1, 1),
        },
      },
      latencyDailyByTokenByModel: {
        "101": {
          "gpt-4o-mini": {
            [todayKey]: latency(4, 0),
          },
        },
        "102": {
          "claude-sonnet-4.5": {
            [todayKey]: latency(1, 1),
          },
        },
      },
    }),
    "usage-account-b": createUsageHistoryAccountStore({
      daily: {
        [todayKey]: aggregate(2, 400, 700, 120_000),
      },
      dailyByModel: {
        "gpt-3.5-turbo": {
          [todayKey]: aggregate(2, 400, 700, 120_000),
        },
      },
      tokenNamesById: {
        "201": "Sandbox key",
      },
      dailyByToken: {
        "201": {
          [todayKey]: aggregate(2, 400, 700, 120_000),
        },
      },
      latencyDaily: {
        [todayKey]: latency(2, 0),
      },
    }),
  })

  return { todayKey, yesterdayKey }
}

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await context.route("**/api/log/self**", (route) =>
    route.fulfill({ json: { success: true, data: { items: [], total: 0 } } }),
  )
})

test("shows native settled charges and migrated reference costs", async ({
  context,
  extensionId,
  extensionDir,
  page,
}, testInfo) => {
  const worker = await getServiceWorker(context)
  const now = Date.now()
  const dayKey = getDayKeyFromUnixSeconds(now / 1000)
  const scope = accountBalanceScope({
    baseUrl: "https://native-usage.example",
    accountId: "native",
    auth: { authType: AuthTypeEnum.AccessToken },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "native",
      site_name: "Native usage",
      site_url: scope.authority,
    }),
  ])
  await seedUserPreferences(worker, { currencyType: "USD" })
  const account = createUsageHistoryAccountStore()
  const day = {
    ...aggregate(2, 100, 200, 0),
    quotaConsumed: 500_000,
    consumption: [
      {
        asset: { kind: "currency", code: "CNY" },
        amount: {
          status: "known",
          value: "3.25",
          observedAt: now,
          source: {
            adapter: "fixture",
            operation: "settled-log",
            contractVersion: "2",
            kind: "reported",
          },
        },
        scope,
        window: { start: now - 3600000, end: now, timeZone: "UTC" },
        settlement: "settled",
        coverage: "partial",
      },
    ],
  }
  await setPlasmoStorageValue(
    worker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
    {
      schemaVersion: 2,
      accounts: {
        native: {
          ...account,
          daily: { [dayKey]: day },
          dailyByModel: { "example-model": { [dayKey]: day } },
        },
      },
    },
    { lock: STORAGE_LOCKS.USAGE_HISTORY },
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(USAGE_ANALYTICS_URL(extensionId))
  await waitForExtensionRoot(page)
  const trend = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
  await expect(trend.getByText("CNY 3.25", { exact: true })).toBeVisible()
  await expect(page.getByText("Reference costs", { exact: true })).toBeVisible()
  await expect(page.getByText("$1.00", { exact: true })).toBeVisible()
  const migrated = await getPlasmoStorageJsonValue<UsageHistoryStore>(
    worker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
  )
  expect(migrated?.schemaVersion).toBe(4)
  expect(migrated?.accounts.native?.daily[dayKey]).toMatchObject({
    referenceCostUsd: 1,
  })
  expect(migrated?.accounts.native?.daily[dayKey]).not.toHaveProperty(
    "quotaConsumed",
  )
  await expect(
    page.getByText("Some charges may be missing.", { exact: true }),
  ).toBeVisible()
  await trend.screenshot({
    path: testInfo.outputPath("native-usage-summary.png"),
    animations: "disabled",
  })
  await captureVisualViews({
    page,
    extensionDir,
    id: "native-usage-summary",
    ready: trend,
    captureTarget: trend,
  })
  await trend.getByRole("button", { name: "Recorded costs" }).click()
  await expect(trend.locator("canvas")).toBeVisible()
  await page.getByRole("button", { name: "Cost", exact: true }).click()
  await expect(
    page.getByRole("button", { name: /example-model/ }),
  ).toContainText("3.25")
  await seedUsageHistoryStore(worker, {
    native: createUsageHistoryAccountStore({
      daily: { [dayKey]: aggregate(2, 100, 200, 500000) },
    }),
  })
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(
    page.getByText("Reference costs", {
      exact: true,
    }),
  ).toBeVisible()
  await expect(page.getByText("$1.00", { exact: true })).toBeVisible()
  await expect(page.getByText("CNY 3.25", { exact: true })).toHaveCount(0)
  const referenceSummary = page.locator('[data-slot="card"]').filter({
    has: page.getByText("Reference costs", { exact: true }),
  })
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-reference-only",
    ready: referenceSummary,
    captureTarget: referenceSummary,
    views: [{ id: "mobile", theme: "light", width: 390, height: 900 }],
  })

  const zeroDay = { ...aggregate(1, 20, 30, 0), quotaConsumed: 0 }
  await setPlasmoStorageValue(
    worker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
    {
      schemaVersion: 1,
      accounts: {
        native: {
          ...account,
          daily: { [dayKey]: zeroDay },
          dailyByModel: { "free-model": { [dayKey]: zeroDay } },
        },
      },
    },
    { lock: STORAGE_LOCKS.USAGE_HISTORY },
  )
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(referenceSummary.getByText("$0", { exact: true })).toBeVisible()
  const zeroCostModelChart = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByText("Model distribution", { exact: true }) })
  const rankCosts = zeroCostModelChart.getByRole("button", {
    name: "Cost",
    exact: true,
  })
  await rankCosts.click()
  await expect(
    zeroCostModelChart.getByRole("button", { name: /free-model/ }),
  ).toContainText("0")
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-zero-reference",
    ready: zeroCostModelChart,
    captureTarget: zeroCostModelChart,
  })
  const recordedDay = (value: string, requests = 1): UsageHistoryAggregate => ({
    requests,
    promptTokens: 20,
    completionTokens: 30,
    totalTokens: 50,
    consumption: [
      {
        asset: { kind: "currency", code: "USD" },
        scope,
        amount: {
          status: "known",
          value,
          observedAt: now,
          source: {
            adapter: "fixture",
            operation: "settled-log",
            contractVersion: "2",
            kind: "reported",
          },
        },
        window: { start: now - 3600000, end: now, timeZone: "UTC" },
        settlement: "settled",
        coverage: "partial",
      },
    ],
  })
  const partial = {
    ...recordedDay("0.25"),
    completionTokens: 0,
    totalTokens: 20,
  }
  await setPlasmoStorageValue(
    worker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
    {
      schemaVersion: 3,
      accounts: { native: { ...account, daily: { [dayKey]: partial } } },
    },
    { lock: STORAGE_LOCKS.USAGE_HISTORY },
  )
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(trend.getByText("Paid / request")).toBeVisible()
  await expect(trend.getByText("Paid / 1M tokens")).toHaveCount(0)
  await expect(trend.getByText("Input tokens / request")).toHaveCount(0)
  await expect(trend.getByText("Output tokens / request")).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    id: "legacy-partial-tokens",
    ready: trend,
    captureTarget: trend,
  })
  const nativeZero = recordedDay("0")
  await seedUsageHistoryStore(worker, {
    native: createUsageHistoryAccountStore({
      daily: { [dayKey]: nativeZero },
      dailyByModel: { "free-native-model": { [dayKey]: nativeZero } },
    }),
  })
  await page.reload()
  await waitForExtensionRoot(page)
  await rankCosts.click()
  await expect(
    page
      .getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
      .getByText(/^USD\s+0$/u),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-zero-native",
    ready: zeroCostModelChart,
    captureTarget: zeroCostModelChart,
  })
  const signedModels = Object.fromEntries([
    ...Array.from({ length: 12 }, (_, index) => [
      `paid-${index}`,
      { [dayKey]: recordedDay("1") },
    ]),
    ["refund-model", { [dayKey]: recordedDay("-1") }],
  ])
  await seedUsageHistoryStore(worker, {
    native: createUsageHistoryAccountStore({
      daily: { [dayKey]: recordedDay("11", 13) },
      dailyByModel: signedModels,
    }),
  })
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(
    page
      .getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
      .getByText(/^USD\s+11$/u),
  ).toBeVisible()
  await rankCosts.click()
  await expect(
    zeroCostModelChart.getByRole("button", { name: /refund-model/ }),
  ).toContainText("-1")
  await expect(zeroCostModelChart).not.toContainText("%")
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-signed-model-tail",
    ready: zeroCostModelChart,
    captureTarget: zeroCostModelChart,
  })

  const freshAccount = createUsageHistoryAccountStore()
  ingestConsumeLogItems({
    accountStore: freshAccount,
    items: [
      {
        id: 1,
        type: LogType.Consume,
        model_name: "fresh-free-model",
        created_at: Date.parse(`${dayKey}T12:00:00Z`) / 1000,
        prompt_tokens: 20,
        completion_tokens: 30,
        quota: 0,
      } as LogItem,
    ],
    startCursor: freshAccount.cursor,
    cursorCandidate: freshAccount.cursor,
    timeZone: "UTC",
  })
  await seedUsageHistoryStore(worker, { native: freshAccount })
  await page.reload()
  await waitForExtensionRoot(page)
  await expect(referenceSummary.getByText("$0", { exact: true })).toBeVisible()
  await rankCosts.click()
  await expect(
    zeroCostModelChart.getByRole("button", { name: /fresh-free-model/ }),
  ).toContainText("0")
})

test("filters usage analytics by range, account, token, and opens usage settings", async ({
  extensionDir,
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const { yesterdayKey, todayKey } =
    await seedUsageAnalyticsJourneyData(serviceWorker)

  await page.goto(USAGE_ANALYTICS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(
    page.getByRole("heading", { name: "Usage Analytics" }),
  ).toBeVisible()
  await expect(page.getByText("Usage trend")).toBeVisible()
  await expect(page.getByText("Model distribution")).toBeVisible()
  await expect(page.getByText("Latency distribution")).toBeVisible()
  await page.emulateMedia({ reducedMotion: "reduce" })
  for (const [id, testId] of [
    ["usage-overview", USAGE_ANALYTICS_TEST_IDS.chartsSection],
    ["usage-duration", USAGE_ANALYTICS_TEST_IDS.latencySection],
  ] as const) {
    const panel = page.getByTestId(testId)
    await captureVisualViews({
      page,
      extensionDir,
      id,
      ready: panel,
      captureTarget: panel,
      views: usageMetricViews,
    })
  }
  await page.getByRole("button", { name: "Date range" }).click()
  const endDate = page.getByRole("textbox", { name: "End date", exact: true })
  await expect(endDate).toHaveValue(todayKey)
  await page
    .getByRole("button", { name: "End date: Open calendar", exact: true })
    .click()
  const calendar = page.getByRole("dialog", { name: "End date", exact: true })
  const yesterday = await page.evaluate(
    (day) => new Date(`${day}T12:00`).toLocaleDateString(),
    yesterdayKey,
  )
  const yesterdayButton = calendar.locator(`button[data-day="${yesterday}"]`)
  if (!(await yesterdayButton.isVisible()))
    await calendar.getByRole("button", { name: /previous month/i }).click()
  await yesterdayButton.click()
  await expect(endDate).toHaveValue(yesterdayKey)
  await endDate.fill(todayKey)
  await endDate.press("Enter")
  await expect(endDate).toHaveValue(todayKey)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Accounts", exact: true }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Usage Hub A/ })
    .click()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "API tokens" }).click()

  await expect(
    page.getByRole("button", { name: "Production key (#101)" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Batch key (#102)" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Sandbox key (#201)" }),
  ).toHaveCount(0)

  await page.getByRole("button", { name: "Production key (#101)" }).click()
  await page.keyboard.press("Escape")
  await expect(page.getByText("Output tokens", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Usage settings" }).click()

  await waitForExtensionRoot(page)
  const url = new URL(page.url())
  expect(url.hash).toBe("#basic")
  expect(url.searchParams.get("tab")).toBe("accountUsage")
  expect(url.searchParams.get("anchor")).toBe("usage-history-sync")
})

test("exports the selected usage analytics account range as JSON", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const { todayKey, yesterdayKey } =
    await seedUsageAnalyticsJourneyData(serviceWorker)

  await page.goto(USAGE_ANALYTICS_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  await expect(
    page.getByRole("heading", { name: "Usage Analytics" }),
  ).toBeVisible()
  await page.getByRole("button", { name: "Accounts", exact: true }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Usage Hub A/ })
    .click()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "API tokens" }).click()
  await expect(
    page.getByRole("button", { name: "Production key (#101)" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Sandbox key (#201)" }),
  ).toHaveCount(0)

  await page.keyboard.press("Escape")
  const downloadPromise = page.waitForEvent("download")
  await page
    .getByTestId(USAGE_ANALYTICS_TEST_IDS.page)
    .getByRole("button", { name: "Export" })
    .click()

  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(
    /^all-api-hub-usage-history-\d{4}-\d{2}-\d{2}\.json$/,
  )

  const downloadPath = await download.path()
  if (!downloadPath) {
    throw new Error("Usage analytics export did not produce a readable file")
  }

  const exported = JSON.parse(
    await fs.readFile(downloadPath, "utf8"),
  ) as UsageHistoryExport

  expect(exported.schemaVersion).toBe(4)
  expect(exported.selection).toEqual({
    accountIds: ["usage-account-a"],
    startDay: yesterdayKey,
    endDay: todayKey,
  })
  expect(Object.keys(exported.accounts)).toEqual(["usage-account-a"])
  expect(atIndex(exported.accounts, "usage-account-a").daily).toMatchObject({
    [yesterdayKey]: {
      requests: 3,
      promptTokens: 1_000,
      completionTokens: 2_000,
      totalTokens: 3_000,
      referenceCostUsd: 0.6,
    },
    [todayKey]: {
      requests: 5,
      promptTokens: 2_000,
      completionTokens: 4_000,
      totalTokens: 6_000,
      referenceCostUsd: 1.2,
    },
  })
  expect(atIndex(exported.accounts, "usage-account-a").tokenNamesById).toEqual({
    "101": "Production key",
    "102": "Batch key",
  })
  expect(exported.fused.daily[todayKey]).toMatchObject({
    requests: 5,
    totalTokens: 6_000,
  })
  expect(exported.fused.byModel).toMatchObject({
    "gpt-4o-mini": expect.objectContaining({
      requests: 4,
      totalTokens: 4_900,
    }),
    "claude-sonnet-4.5": expect.objectContaining({
      requests: 1,
      totalTokens: 1_100,
    }),
  })
  expect(exported.fused.tokenNamesById).toEqual({
    "101": "Production key",
    "102": "Batch key",
  })
  expect(exported.fused.byModel).not.toHaveProperty("gpt-3.5-turbo")
})

test("omits token averages for partially measured requests", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const worker = await getServiceWorker(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "partial",
      site_name: "Partial usage",
      site_url: "https://partial.example",
    }),
  ])
  const day = getDayKeyFromUnixSeconds(Math.floor(Date.now() / 1000))
  await seedUsageHistoryStore(worker, {
    partial: createUsageHistoryAccountStore({
      daily: { [day]: { ...aggregate(2, 100, 20, 0), tokensIncomplete: true } },
    }),
  })
  await page.goto(USAGE_ANALYTICS_URL(extensionId))
  await waitForExtensionRoot(page)
  const overview = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
  await expect(overview.getByText("Active days")).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    id: "partial",
    ready: overview,
    captureTarget: overview,
    views: usageMetricViews,
  })
  await expect(overview.getByText("Input tokens / request")).toHaveCount(0)
  await expect(overview.getByText("Output tokens / request")).toHaveCount(0)
})

test("compares reported timings, rates and missing samples", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const worker = await getServiceWorker(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const now = Math.floor(Date.now() / 1000)
  await seedStoredAccounts(
    worker,
    ["Refable", "New API"].map((site_name, i) =>
      createStoredAccount({
        id: String(i + 1),
        site_name,
        site_url: "https://usage-" + (i + 1) + ".example",
      }),
    ),
  )
  const accounts: UsageHistoryStore["accounts"] = {}
  for (const id of ["1", "2"]) {
    const refable = id === "1"
    const account = createUsageHistoryAccountStore()
    const samples = refable
      ? [140, 120, 290, 200, 160, 320, 240]
      : [60, null, 300, 400, 800, 600, 80]
    const items = samples.map((ms, i) => {
      const created_at = now - i * 86_400
      return {
        type: LogType.Consume,
        created_at,
        model_name: "sample",
        token_id: refable ? 0 : 1,
        prompt_tokens: 800,
        completion_tokens: 200,
        use_time: refable ? -1 : 6,
        firstTokenMs: refable ? (ms ?? undefined) : undefined,
        firstResponseMs: refable ? undefined : ms,
        consumption: recordedLogCharge(
          { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
          "0.01",
          accountBalanceScope({
            baseUrl: "https://usage-" + id + ".example",
            accountId: id,
          }),
          {
            adapter: refable ? SITE_TYPES.REFABLE : SITE_TYPES.NEW_API,
            operation: "usage",
            contractVersion: "1",
            kind: EVIDENCE_KINDS.Reported,
          },
          created_at * 1000,
        ),
      } as LogItem
    })
    ingestConsumeLogItems({
      accountStore: account,
      items,
      startCursor: account.cursor,
      cursorCandidate: account.cursor,
    })
    accounts[id] = account
  }
  const day = getDayKeyFromUnixSeconds(now)
  accounts["1"]!.latencyDaily[day]!.legacyRefableCount = 1
  accounts["2"]!.latencyDaily[day]!.legacyUnverifiedCount = 1
  await seedUsageHistoryStore(worker, accounts)
  await page.goto(USAGE_ANALYTICS_URL(extensionId))
  await waitForExtensionRoot(page)
  const panel = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.latencySection)
  const overview = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
  const capture = async (id: string, target = panel) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: target,
      captureTarget: target,
      views: usageMetricViews,
      assertView: async () => {
        await expect
          .poll(() => target.evaluate((el) => el.scrollWidth - el.clientWidth))
          .toBeLessThanOrEqual(1)
      },
    })
  await expect(overview.getByText("0.01 USD")).toBeVisible()
  await expect(overview.getByText("10 USD")).toBeVisible()
  await capture("rates", overview)
  await expect(panel.getByText(/Older Refable/)).toBeVisible()
  await expect(panel.getByText(/unknown source/)).toBeVisible()
  await capture("legacy")
  await panel.getByRole("button", { name: "First token" }).click()
  await expect(panel.getByText("320 ms")).toBeVisible()
  await expect(panel.getByText("7", { exact: true })).toBeVisible()
  await expect(panel.locator("canvas")).toBeVisible()
  await capture("token")
  await panel.getByRole("button", { name: "First response" }).click()
  await expect(panel.getByText("6 / 7")).toBeVisible()
  await expect(panel.getByText("800 ms")).toBeVisible()
  await capture("response")
  const downloading = page.waitForEvent("download")
  await page
    .getByTestId(USAGE_ANALYTICS_TEST_IDS.page)
    .getByRole("button", { name: "Export" })
    .click()
  const data = JSON.parse(
    await fs.readFile(await (await downloading).path(), "utf8"),
  ) as UsageHistoryExport
  expect(data.schemaVersion).toBe(4)
  expect(data.fused.latencyByModel.sample).toMatchObject({
    count: 7,
    firstTokenMs: { count: 7 },
    firstResponseMs: { eligible: 7, count: 6 },
  })
  await page.getByRole("button", { name: "Accounts", exact: true }).click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /Refable/ })
    .click()
  await page.keyboard.press("Escape")
  await panel.getByRole("button", { name: "First response" }).click()
  await expect(panel.getByText(/No measurements/)).toBeVisible()
  await expect(panel.locator("canvas")).toHaveCount(0)
  await expect(page.getByText("Exported", { exact: true })).toBeHidden()
  await capture("empty")
})
