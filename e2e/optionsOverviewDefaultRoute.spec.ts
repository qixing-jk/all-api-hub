import { OPTIONS_PAGE_PATH, POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_ROUTE_ACTIONS,
  ACCOUNT_MANAGEMENT_ROUTE_PARAMS,
} from "~/features/AccountManagement/routeParams"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { BASIC_SETTINGS_TEST_IDS } from "~/features/BasicSettings/testIds"
import {
  KEY_MANAGEMENT_GUIDED_IMPORT_TARGETS,
  KEY_MANAGEMENT_ROUTE_PARAMS,
} from "~/features/KeyManagement/constants"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { OPTIONS_OVERVIEW_TEST_IDS } from "~/features/OptionsOverview/testIds"
import { UNIFIED_API_GUIDANCE_TEST_IDS } from "~/features/UnifiedApiGuidance/testIds"
import { accountBalanceScope } from "~/services/accounts/balanceSnapshot"
import { observeAmount } from "~/services/amounts/balance"
import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  AUTO_CHECKIN_RUN_RESULT,
  AUTO_CHECKIN_SCHEDULE_MODE,
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { getAccountKeyResourceRow } from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedAutoCheckinStatus,
  seedSiteAnnouncementsStore,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const MANAGED_SITE_BASE_URL = "https://managed-gateway.example.invalid"

const testInUtc = test.extend({ timezoneId: "UTC" })

testInUtc(
  "overview visibly marks partial native costs and opens coverage on focus",
  async ({ context, page, extensionId, extensionDir }) => {
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    const worker = await getServiceWorker(context)
    const date = new Date()
    const dayStart = date.setUTCHours(0, 0, 0, 0)
    const now = date.setUTCHours(12, 0, 0, 0)
    await page.clock.setFixedTime(now)
    const scope = accountBalanceScope({
      baseUrl: "https://partial-usage.invalid",
      accountId: "partial-usage",
    })
    scope.keys = scope.models = scope.projects = scope.groups = { kind: "all" }
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "partial-usage",
        site_name: "Partial usage",
        site_url: scope.authority,
        last_sync_time: now,
        account_info: {
          quota: undefined,
          settledConsumption: [
            {
              scope,
              asset: { kind: "currency", code: "USD" },
              amount: observeAmount(
                "2.5",
                {
                  adapter: "fixture",
                  operation: "usage",
                  contractVersion: "1",
                  kind: "reported",
                },
                now,
              ),
              window: { start: dayStart, end: now, timeZone: "UTC" },
              settlement: "settled",
              coverage: "partial",
            },
          ],
        },
      }),
    ])
    await seedUserPreferences(worker, { autoRefresh: false })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
    )
    await waitForExtensionRoot(page)
    const value = page.getByLabel(/USD\s*2.5.*Partial daily statistic/)
    await expect(
      value.getByText("Partial daily statistic", { exact: true }),
    ).toBeVisible()
    const card = page.locator('[data-slot="card"]').filter({ has: value })
    await captureVisualViews({
      page,
      extensionDir,
      ready: value,
      captureTarget: card,
      id: "overview-native-partial",
      views: [
        { id: "light", width: 1440, height: 900, theme: "light" },
        { id: "dark", width: 390, height: 900, theme: "dark" },
      ],
    })
    await value.focus()
    await expect(page.getByRole("tooltip")).toContainText("Eligible 1")
    const restrictedScope = { ...scope, models: { kind: "unknown" as const } }
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "partial-usage",
        site_name: "Partial usage",
        site_url: scope.authority,
        last_sync_time: now,
        account_info: {
          quota: undefined,
          settledConsumption: [
            {
              scope: restrictedScope,
              asset: { kind: "currency", code: "USD" },
              amount: observeAmount(
                "3.5",
                {
                  adapter: "fixture",
                  operation: "usage",
                  contractVersion: "1",
                  kind: "reported",
                },
                now,
              ),
              window: { start: dayStart, end: now, timeZone: "UTC" },
              settlement: "settled",
              coverage: "partial",
            },
          ],
        },
      }),
    ])
    await page.reload()
    await waitForExtensionRoot(page)
    const providerDay = page.getByRole("region", {
      name: "Usage by site day",
      exact: true,
    })
    await expect(providerDay).toContainText("$3.50")
    await expect(
      providerDay.getByText("Partial daily statistic", { exact: true }),
    ).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: providerDay,
      captureTarget: providerDay,
      id: "overview-provider-day-partial",
    })
    await seedUserPreferences(worker, {
      autoRefresh: false,
      showTodayCashflow: true,
    })
    await page.setViewportSize({ width: 320, height: 900 })
    await page.goto(`chrome-extension://${extensionId}/${POPUP_PAGE_PATH}`)
    await waitForExtensionRoot(page)
    const providerSummary = page
      .getByRole("region", { name: "Financial totals", exact: true })
      .getByRole("group", {
        name: "Usage by site day",
        exact: true,
      })
    await expect(providerSummary).toContainText("$3.50")
    await expect(
      providerSummary.getByText("Partial daily statistic", { exact: true }),
    ).toBeVisible()
    const account = page.getByTestId(
      getAccountManagementListItemTestId("partial-usage"),
    )
    await account
      .getByRole("button", { name: "Balance details", exact: true })
      .click()
    const partialRow = account.getByRole("group", {
      name: "Usage by site day",
      exact: true,
    })
    await expect(partialRow).toContainText(/USD\s+3\.50/)
    await expect(partialRow.getByText("Partial", { exact: true })).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: providerSummary,
      captureTarget: page.locator("body"),
      id: "popup-provider-day-partial",
    })
  },
)

test("overview shows site-day usage with no usage history", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  const now = Date.now()
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "overview-site-day",
      site_name: "Example API",
      site_type: SITE_TYPES.SUB2API,
      site_url: "https://overview-site-day.invalid",
      last_sync_time: now,
      account_info: {
        usage: {
          scope: "site_today",
          totalRequests: 15,
          totalTokens: 230,
          cost: {
            asset: { kind: "currency", code: "USD" },
            amount: observeAmount(
              "1.25",
              {
                kind: "reported",
                adapter: SITE_TYPES.SUB2API,
                operation: "usage",
                contractVersion: "usd/v1",
              },
              now,
            ),
          },
        },
      },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)
  const usage = page.getByRole("region", { name: "Usage by site day" })
  await expect(usage.getByText("Example API", { exact: true })).toBeVisible()
  await expect(usage.getByText(/\$1\.25/)).toBeVisible()
  const site = usage.getByRole("listitem").filter({ hasText: "Example API" })
  await expect(site).toContainText("15")
  await expect(site).toContainText("230")
  await captureVisualViews({
    page,
    extensionDir,
    captureTarget: usage,
    ready: usage,
    id: "overview-site-day",
    views: [
      { id: "desktop", width: 1440, height: 900, theme: "light" },
      { id: "mobile", width: 390, height: 900, theme: "light" },
    ],
  })
})

test("overview discloses the coverage of saved reference costs", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "overview-reference",
      site_name: "Reference spending",
      site_url: "https://overview-reference.invalid",
      last_sync_time: Date.now(),
      account_info: {
        today_quota_consumption: 1_250_000,
        todayStatsAvailability: {
          consumption: { status: "complete" },
          requests: { status: "unavailable", reason: "not_collected" },
          tokens: { status: "unavailable", reason: "not_collected" },
          income: { status: "unavailable", reason: "not_collected" },
        },
      },
    }),
    createStoredAccount({
      id: "overview-no-reference",
      site_name: "Unobserved spending",
      site_url: "https://overview-no-reference.invalid",
      account_info: {
        todayStatsAvailability: {
          consumption: { status: "unavailable", reason: "not_collected" },
          income: { status: "unavailable", reason: "not_collected" },
          requests: { status: "unavailable", reason: "not_collected" },
          tokens: { status: "unavailable", reason: "not_collected" },
        },
      },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)
  const value = page.getByLabel(
    /USD\s*2.5.*Partial daily statistic.*Eligible 2/,
  )
  await expect(value).toBeVisible()
  const reference = page.getByText(
    "Reference costs · Partial daily statistic",
    {
      exact: true,
    },
  )
  await expect(reference).toBeVisible()
  const usageCard = page
    .locator('[data-slot="card"]')
    .filter({ has: reference })
  await usageCard.scrollIntoViewIfNeeded()
  await captureVisualViews({
    page,
    extensionDir,
    id: "overview-reference-coverage",
    ready: value,
    captureTarget: usageCard,
  })
})

test("overview automation explains mixed announcement and sync results", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const serviceWorker = await getServiceWorker(context)
  // This is a never-run overview fixture, so keep the real scheduler beyond
  // the test even near midnight, using the worker's local timezone.
  const schedule = await serviceWorker.evaluate(() => {
    const formatTime = (offsetHours: number) => {
      const time = new Date(Date.now() + offsetHours * 60 * 60 * 1000)
      return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`
    }
    return { windowStart: formatTime(1), windowEnd: formatTime(2) }
  })
  await seedUserPreferences(serviceWorker, {
    preferencesVersion: DEFAULT_PREFERENCES.preferencesVersion,
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: true,
      pretriggerDailyOnUiOpen: false,
      ...schedule,
      scheduleMode: AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC,
      deterministicTime: schedule.windowStart,
    },
    managedSiteType: SITE_TYPES.NEW_API,
    managedSiteModelSync: { enabled: true },
    siteAnnouncementNotifications: { enabled: true },
    webdav: { autoSync: true },
  })
  await seedAutoCheckinStatus(serviceWorker, {})
  const time = Date.parse("2026-10-20T01:00:00Z")
  await seedSiteAnnouncementsStore(
    serviceWorker,
    Object.fromEntries(
      (["success", "error", "unsupported"] as const).map((status) => [
        status,
        {
          siteKey: status,
          siteName: status,
          siteType: SITE_TYPES.NEW_API,
          baseUrl: `https://${status}.example.invalid`,
          accountId: status,
          sourceScope: "site" as const,
          status,
          lastCheckedAt: time,
          records: [],
        },
      ]),
    ),
  )
  await setPlasmoStorageValue(
    serviceWorker,
    "managedSiteModelSync_lastExecution",
    {
      items: [],
      statistics: {
        total: 2,
        successCount: 0,
        failureCount: 2,
        durationMs: 1000,
        startedAt: time - 1000,
        endedAt: time,
      },
    },
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)
  const automation = page.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.automationOverview,
  )
  const announcements = automation.getByRole("button", {
    name: /^Site announcement polling/,
  })
  await expect(
    announcements.getByText("Partially failed", { exact: true }),
  ).toHaveClass(/bg-warning-soft/)
  await expect(
    automation
      .getByRole("button", { name: /^Auto check-in/ })
      .getByText("Awaiting first run"),
  ).toHaveClass(/bg-secondary/)
  await expect(
    automation
      .getByRole("button", { name: /^Self-hosted AI gateway model sync/ })
      .getByText("Run failed"),
  ).toHaveClass(/bg-destructive-soft/)
  await expect(
    automation
      .getByRole("button", { name: /^WebDAV/ })
      .getByText("Awaiting first run"),
  ).toHaveClass(/bg-secondary/)
  await announcements.click()
  await expect(
    automation.getByText("Automatic execution is on", { exact: true }),
  ).toBeVisible()
  for (const label of ["Succeeded", "Failed", "Unsupported"]) {
    await expect(
      automation.getByText(label, { exact: true }).locator(".."),
    ).toHaveText(`${label}1`)
  }
  await captureVisualViews({
    page,
    ready: automation,
    id: "automation",
    extensionDir,
    views: [
      { id: "light", width: 1280, height: 960, theme: "light" },
      { id: "dark", width: 900, height: 900, theme: "dark" },
    ],
  })
  const usage = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.recentUsage)
  await captureVisualViews({
    page,
    ready: usage,
    captureTarget: usage,
    id: "options-overview-usage",
    extensionDir,
    views: [
      { id: "light", width: 1280, height: 960, theme: "light" },
      { id: "dark", width: 390, height: 960, theme: "dark" },
    ],
  })
  await automation
    .getByRole("button", { name: "View announcements", exact: true })
    .click()
  await expect(page).toHaveURL(
    new RegExp(`#${MENU_ITEM_IDS.SITE_ANNOUNCEMENTS}$`),
  )
})

function createStubApiToken(overrides: Partial<NewApiToken> = {}): NewApiToken {
  const nowSeconds = Math.floor(Date.now() / 1000)

  return {
    id: 1,
    user_id: 1,
    key: "sk-existing-token",
    status: 1,
    name: "Existing Key",
    created_time: nowSeconds,
    accessed_time: nowSeconds,
    expired_time: -1,
    remain_quota: -1,
    unlimited_quota: true,
    model_limits_enabled: false,
    model_limits: "",
    allow_ips: "",
    used_quota: 0,
    group: "default",
    ...overrides,
  }
}

async function stubManagedSiteAdminRoutes(
  context: Parameters<typeof stubNewApiSiteRoutes>[0],
) {
  const origin = new URL(MANAGED_SITE_BASE_URL).origin

  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())

    if (
      request.method() === "GET" &&
      (url.pathname === "/api/channel/" ||
        url.pathname === "/api/channel/search")
    ) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            items: [],
            total: 0,
            type_counts: {},
          },
        }),
      })
      return
    }

    if (request.method() === "GET" && url.pathname === "/api/group") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: ["default"],
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        message: `Unhandled managed-site E2E route: ${url.pathname}`,
      }),
    })
  })
}

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
})

test("options default route opens overview and preserves explicit basic links", async ({
  extensionId,
  page,
}) => {
  await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
  await expect(page).toHaveURL(new RegExp(`#${MENU_ITEM_IDS.OVERVIEW}$`))
  await expect(page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.page)).toBeVisible()

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.BASIC}`,
  )
  await expect(page).toHaveURL(new RegExp(`#${MENU_ITEM_IDS.BASIC}$`))
})

test("automation row shortcut hides again after mouse interaction", async ({
  extensionId,
  page,
}) => {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const automation = page.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.automationOverview,
  )
  await expect(automation).toBeVisible()

  const row = automation.getByRole("button", {
    name: /^Auto check-in/,
  })
  const shortcut = automation.getByRole("button", {
    name: "Open Auto check-in",
  })

  await expect(shortcut).toHaveCSS("opacity", "0")

  await row.hover()
  await expect(shortcut).toHaveCSS("opacity", "1")

  await row.click()
  await page.mouse.move(0, 0)
  await expect(shortcut).toHaveCSS("opacity", "0")

  // Keyboard focus still reveals the shortcut for keyboard users.
  await page.keyboard.press("Tab")
  await expect(shortcut).toBeFocused()
  await expect(shortcut).toHaveCSS("opacity", "1")
})

test("overview attention list surfaces unknown site type check-in setup", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const account = createStoredAccount({
    id: "unknown-site-account",
    site_name: "Unknown Site",
    site_url: "https://unknown.example.com",
    site_type: SITE_TYPES.UNKNOWN,
    checkIn: {
      automaticExecutionEnabled: true,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    },
  })
  await seedStoredAccounts(serviceWorker, [account])

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const attention = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.needsAttention)
  const itemTitle = "Unrecognized site type for Unknown Site"
  await expect(attention).toBeVisible()
  await expect(attention.getByText(itemTitle)).toBeVisible()

  await attention
    .getByRole("button", { name: `Edit account: ${itemTitle}` })
    .click()

  await expect(page).toHaveURL(new RegExp(`#${MENU_ITEM_IDS.ACCOUNT}$`))
  await expect(
    page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput),
  ).toHaveValue(account.site_url)
  const trigger = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger)
  await expect(trigger).toHaveAttribute("data-site-type", SITE_TYPES.UNKNOWN)
  await expect(trigger).toBeFocused()
})

test("overview attention list flags disabled-only accounts", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "disabled-account",
      site_name: "Disabled Relay",
      site_url: "https://disabled.example.com",
      site_type: SITE_TYPES.NEW_API,
      disabled: true,
    }),
  ])

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const attention = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.needsAttention)
  const itemTitle = "The only account is disabled"
  await expect(attention).toBeVisible()
  await expect(attention.getByText(itemTitle)).toBeVisible()
  await expect(attention.getByText("No accounts yet")).toHaveCount(0)

  await attention
    .getByRole("button", { name: `Manage accounts: ${itemTitle}` })
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return url.hash
    })
    .toBe(`#${MENU_ITEM_IDS.ACCOUNT}`)
})

test("overview attention list surfaces accounts paused by the global check-in switch", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const account = createStoredAccount({
    id: "paused-checkin-account",
    site_name: "Paused Relay",
    site_url: "https://paused.example.com",
    site_type: SITE_TYPES.NEW_API,
    checkIn: {
      automaticExecutionEnabled: true,
      methodKnowledge: { methods: {} },
      selection: { mode: "automatic" },
    },
  })
  await seedStoredAccounts(serviceWorker, [account])
  await seedUserPreferences(serviceWorker, {
    autoCheckin: {
      globalEnabled: false,
    },
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const attention = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.needsAttention)
  const itemTitle = "Automatic check-in is off globally"
  await expect(attention).toBeVisible()
  await expect(attention.getByText(itemTitle)).toBeVisible()
  await expect(
    attention.getByText(
      /1 account has automatic check-in enabled, but nothing runs/u,
    ),
  ).toBeVisible()

  await attention
    .getByRole("button", { name: `Handle check-in: ${itemTitle}` })
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return {
        hash: url.hash,
        tab: url.searchParams.get("tab"),
        anchor: url.searchParams.get("anchor"),
      }
    })
    .toEqual({
      hash: `#${MENU_ITEM_IDS.BASIC}`,
      tab: "checkinRedeem",
      anchor: SETTINGS_ANCHORS.AUTO_CHECKIN,
    })

  await expect(
    page.locator(`#${SETTINGS_ANCHORS.AUTO_CHECKIN}`),
  ).toBeInViewport()
})
test("overview attention list surfaces missing sign-in data as a todo", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    autoCheckin: {
      globalEnabled: true,
      pretriggerDailyOnUiOpen: false,
    },
  })
  await seedAutoCheckinStatus(serviceWorker, {
    lastRunAt: new Date().toISOString(),
    lastRunResult: AUTO_CHECKIN_RUN_RESULT.PARTIAL,
    perAccount: {
      "skipped-account": {
        accountId: "skipped-account",
        accountName: "Skipped Relay",
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
        timestamp: 1,
      },
      "routine-account": {
        accountId: "routine-account",
        accountName: "Routine Relay",
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
        timestamp: 1,
      },
    },
    summary: {
      totalEligible: 2,
      executed: 2,
      successCount: 1,
      failedCount: 0,
      skippedCount: 1,
      needsRetry: false,
    },
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const attention = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.needsAttention)
  const itemTitle = "1 account is missing saved sign-in data"
  await expect(attention).toBeVisible()
  await expect(attention.getByText(itemTitle)).toBeVisible()
  await expect(attention.getByText("Routine Relay")).toHaveCount(0)

  const severityFilters = attention.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.attentionSeverityFilters,
  )
  await expect(
    severityFilters.getByRole("button", { name: "Warning 1" }),
  ).toBeVisible()

  const categoryFilters = attention.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.attentionCategoryFilters,
  )
  const automationFilter = categoryFilters.getByRole("button", {
    name: "Automation 1",
  })
  await expect(automationFilter).toBeVisible()
  await automationFilter.click()
  await expect(attention.getByText("No API credentials yet")).toHaveCount(0)
  await expect(attention.getByText(itemTitle)).toBeVisible()

  await attention
    .getByRole("button", { name: `Fix account: ${itemTitle}` })
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return { hash: url.hash }
    })
    .toEqual({ hash: `#${MENU_ITEM_IDS.AUTO_CHECKIN}` })

  await expect(
    page.getByRole("button", { name: "Run now", exact: true }),
  ).toBeVisible()
})

test("overview action center opens disabled auto check-in settings", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedUserPreferences(serviceWorker, {
    autoCheckin: {
      globalEnabled: false,
    },
  })

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  await expect(page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.page)).toBeVisible()
  const actionCenter = page.getByTestId(OPTIONS_OVERVIEW_TEST_IDS.actionCenter)
  await expect(actionCenter).toBeVisible()

  await actionCenter
    .getByRole("button", { name: "Auto check-in", exact: true })
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return {
        hash: url.hash,
        tab: url.searchParams.get("tab"),
        anchor: url.searchParams.get("anchor"),
      }
    })
    .toEqual({
      hash: `#${MENU_ITEM_IDS.BASIC}`,
      tab: "checkinRedeem",
      anchor: SETTINGS_ANCHORS.AUTO_CHECKIN,
    })

  await expect(page.getByTestId(BASIC_SETTINGS_TEST_IDS.page)).toBeVisible()
  await expect(
    page.locator(`#${SETTINGS_ANCHORS.AUTO_CHECKIN}`),
  ).toBeInViewport()
  await expect(
    page
      .locator(`#${SETTINGS_ANCHORS.AUTO_CHECKIN}`)
      .getByRole("heading", { name: "Auto Check-in", exact: true }),
  ).toBeVisible()
})

test("overview add-account guidance opens the account dialog", async ({
  extensionId,
  page,
}) => {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)

  const guidance = page.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.unifiedApiGuidance,
  )
  await expect(guidance).toBeVisible()
  await guidance
    .getByRole("button", { name: "View steps", exact: true })
    .click()
  await guidance
    .getByTestId(UNIFIED_API_GUIDANCE_TEST_IDS.primaryAction)
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return {
        hash: url.hash,
        action: url.searchParams.get(ACCOUNT_MANAGEMENT_ROUTE_PARAMS.Action),
      }
    })
    .toEqual({
      hash: `#${MENU_ITEM_IDS.ACCOUNT}`,
      action: ACCOUNT_MANAGEMENT_ROUTE_ACTIONS.Add,
    })

  const accountDialog = page.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog,
  )
  await expect(accountDialog).toBeVisible()
  await expect(
    accountDialog.getByRole("heading", { name: "Add Account" }),
  ).toBeVisible()
})

test("overview gateway CTA opens key management with guided account import highlighted", async ({
  context,
  extensionId,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  const account = createStoredAccount()
  await seedStoredAccounts(serviceWorker, [account])
  await seedUserPreferences(serviceWorker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: {
      baseUrl: MANAGED_SITE_BASE_URL,
      adminToken: "managed-site-admin-token",
      userId: "1",
      username: "",
      password: "",
      totpSecret: "",
    },
  })
  await stubNewApiSiteRoutes(context, {
    initialTokens: [createStubApiToken()],
  })
  await stubManagedSiteAdminRoutes(context)

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.OVERVIEW}`,
  )
  await waitForExtensionRoot(page)

  const guidance = page.getByTestId(
    OPTIONS_OVERVIEW_TEST_IDS.unifiedApiGuidance,
  )
  await expect(guidance).toBeVisible()
  await guidance
    .getByRole("button", { name: "View steps", exact: true })
    .click()
  await guidance
    .getByTestId(UNIFIED_API_GUIDANCE_TEST_IDS.primaryAction)
    .click()

  await expect
    .poll(() => {
      const url = new URL(page.url())
      return {
        hash: url.hash,
        accountId: url.searchParams.get("accountId"),
        guidedImport: url.searchParams.get(
          KEY_MANAGEMENT_ROUTE_PARAMS.GuidedImport,
        ),
        tokenId: url.searchParams.get(KEY_MANAGEMENT_ROUTE_PARAMS.TokenId),
      }
    })
    .toEqual({
      hash: `#${MENU_ITEM_IDS.KEYS}`,
      accountId: account.id,
      guidedImport: KEY_MANAGEMENT_GUIDED_IMPORT_TARGETS.ManagedSite,
      tokenId: null,
    })

  await expectPermissionOnboardingHidden(page)
  const tokenRow = getAccountKeyResourceRow(page, "Existing Key")
  await expect(tokenRow).toBeVisible()

  const importButton = tokenRow.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.importToManagedSiteButton,
  )
  await expect(importButton).toHaveAttribute("data-guidance-highlight", "true")
  await expect(importButton).toBeFocused()
})
