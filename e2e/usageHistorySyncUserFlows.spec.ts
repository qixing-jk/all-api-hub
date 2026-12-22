import type { BrowserContext } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import { USAGE_ANALYTICS_TEST_IDS } from "~/features/UsageAnalytics/testIds"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { USAGE_HISTORY_STORAGE_KEYS } from "~/services/history/usageHistory/constants"
import { LogType } from "~/services/history/usageHistory/usageLogModel"
import {
  USAGE_HISTORY_SCHEDULE_MODE,
  type UsageHistoryStore,
} from "~/types/usageHistory"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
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
import { checkSelectionDock } from "~~/e2e/utils/selectionDock"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const analytics = (id: string) =>
  `chrome-extension://${id}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.USAGE_ANALYTICS}`
const USAGE_HISTORY_SYNC_URL = (extensionId: string) =>
  `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?tab=accountUsage&anchor=usage-history-sync#${MENU_ITEM_IDS.BASIC}`

async function stubUsageHistoryLogRoute(
  context: BrowserContext,
  params: {
    baseUrl: string
    userId: number
    username: string
    tokenName: string
    modelName: string
    tokenId: number
    createdAt: number
    quota: number
    promptTokens: number
    completionTokens: number
    onLogRequest?: (type: string | null) => void
  },
) {
  const origin = new URL(params.baseUrl).origin

  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())

    if (request.method() === "GET" && url.pathname === "/api/log/self") {
      params.onLogRequest?.(url.searchParams.get("type"))
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          message: "ok",
          data: {
            total: 1,
            items: [
              {
                id: 101,
                user_id: params.userId,
                created_at: params.createdAt,
                type: LogType.Consume,
                content: "completion",
                username: params.username,
                token_name: params.tokenName,
                model_name: params.modelName,
                quota: params.quota,
                prompt_tokens: params.promptTokens,
                completion_tokens: params.completionTokens,
                use_time: 1.25,
                is_stream: false,
                channel_id: 7,
                channel_name: "OpenAI",
                token_id: params.tokenId,
                group: "default",
                ip: "127.0.0.1",
                other: "{}",
              },
            ],
          },
        }),
      })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: "application/json",
      body: JSON.stringify({
        success: false,
        message: `Unhandled usage-history E2E route: ${request.method()} ${url.pathname}`,
      }),
    })
  })
}

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await stubLlmMetadataIndex(context)
})

test("reloads accounts locally and spans the compact search result", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 390, height: 850 })
  await seedUserPreferences(worker, {
    autoRefresh: false,
    usageHistory: {
      enabled: true,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      retentionDays: 7,
      syncIntervalMinutes: 360,
    },
  })
  await seedStoredAccounts(worker, [])
  await page.goto(analytics(extensionId))
  await waitForExtensionRoot(page)
  const addAccount = page.getByRole("button", {
    name: "Add account",
    exact: true,
  })
  await expect(addAccount).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-sync-no-targets",
    ready: addAccount,
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "local",
      site_name: "Local account",
      site_url: "https://local.example.com",
    }),
  ])
  await page.getByRole("button", { name: "Refresh", exact: true }).click()
  await page.getByRole("button", { name: "Sync health" }).click()
  const panel = page.getByRole("dialog")
  await panel.getByRole("textbox").fill("missing")
  const message = panel.getByText("No accounts match the current search.")
  await expect(message).toBeVisible()
  expect(
    await message.evaluate(
      (el) => el.clientWidth / el.closest("tr")!.clientWidth,
    ),
  ).toBeGreaterThan(0.9)
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-sync-compact-search",
    ready: message,
    captureTarget: panel,
  })
})

test("keeps account controls available when history cannot be read and recovers on retry", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "usage-sync-recovery",
      site_name: "Usage Sync Recovery",
      site_url: "https://usage-sync-recovery.example.com",
    }),
  ])
  await setPlasmoStorageValue(
    worker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
    { schemaVersion: 999 },
    { lock: STORAGE_LOCKS.USAGE_HISTORY },
  )
  await page.goto(analytics(extensionId))
  await waitForExtensionRoot(page)
  const historyError = page
    .getByRole("alert")
    .filter({ hasText: "History could not be loaded" })
  await expect(historyError).toBeVisible()
  await page.getByRole("button", { name: "Sync health" }).click()
  const account = page.getByRole("row", { name: /Usage Sync Recovery/ })
  await expect(account.getByRole("button")).toBeEnabled()
  const status = account.getByText("Unknown", { exact: true })
  await expect(status).toBeVisible()
  const viewport = page.viewportSize()!
  await page.setViewportSize({ width: 390, height: 900 })
  const statusFit = await status.evaluate((badge) => {
    const label = document.createRange()
    label.selectNodeContents(badge)
    return {
      lines: label.getClientRects().length,
      clearOfActions:
        label.getBoundingClientRect().right <=
        badge.closest("tr")!.lastElementChild!.getBoundingClientRect().left,
    }
  })
  expect(statusFit).toEqual({ lines: 1, clearOfActions: true })
  await page.setViewportSize(viewport)
  await captureVisualViews({
    page,
    extensionDir,
    id: "usage-sync-history-recovery",
    ready: account,
  })
  await seedUsageHistoryStore(worker, {
    "usage-sync-recovery": createUsageHistoryAccountStore({
      status: {
        state: "success",
        lastSyncAt: Date.now(),
        lastSuccessAt: Date.now(),
      },
    }),
  })
  await page.getByRole("dialog").getByRole("button", { name: "Retry" }).click()
  await expect(historyError).toBeHidden()
  await expect(account.getByText("Success", { exact: true })).toBeVisible()
})

test("updates usage-history sync settings and syncs only the selected account", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  const serviceWorker = await getServiceWorker(context)
  const selectedAccountId = "usage-sync-account-a"
  const unselectedAccountId = "usage-sync-account-b"
  const selectedBaseUrl = "https://usage-sync-a.example.com"
  const unselectedBaseUrl = "https://usage-sync-b.example.com"
  const logCreatedAt = Math.floor(Date.now() / 1000) - 60
  const usageDayKey = getDayKeyFromUnixSeconds(logCreatedAt)
  const selectedLogRequestTypes: Array<string | null> = []
  const unselectedLogRequestTypes: Array<string | null> = []

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: selectedAccountId,
      site_name: "Usage Sync Hub A",
      site_url: selectedBaseUrl,
      account_info: {
        id: "51",
        username: "usage-sync-user-a",
        access_token: "usage-sync-token-a",
      },
    }),
    createStoredAccount({
      id: unselectedAccountId,
      site_name: "Usage Sync Hub B",
      site_url: unselectedBaseUrl,
      account_info: {
        id: "52",
        username: "usage-sync-user-b",
        access_token: "usage-sync-token-b",
      },
    }),
  ])
  await seedUsageHistoryStore(serviceWorker, {
    [selectedAccountId]: createUsageHistoryAccountStore({
      status: { state: "never" },
    }),
    [unselectedAccountId]: createUsageHistoryAccountStore({
      status: { state: "never" },
    }),
  })
  await seedUserPreferences(serviceWorker, {
    usageHistory: {
      enabled: false,
      retentionDays: 7,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      syncIntervalMinutes: 6 * 60,
    },
  })
  await stubUsageHistoryLogRoute(context, {
    baseUrl: selectedBaseUrl,
    userId: 51,
    username: "usage-sync-user-a",
    tokenName: "Selected key",
    modelName: "gpt-4o-mini",
    tokenId: 501,
    createdAt: logCreatedAt,
    quota: 654,
    promptTokens: 123,
    completionTokens: 456,
    onLogRequest: (type) => {
      selectedLogRequestTypes.push(type)
    },
  })
  await stubUsageHistoryLogRoute(context, {
    baseUrl: unselectedBaseUrl,
    userId: 52,
    username: "usage-sync-user-b",
    tokenName: "Unselected key",
    modelName: "gpt-4o-mini",
    tokenId: 502,
    createdAt: logCreatedAt,
    quota: 999,
    promptTokens: 900,
    completionTokens: 90,
    onLogRequest: (type) => {
      unselectedLogRequestTypes.push(type)
    },
  })

  await page.goto(USAGE_HISTORY_SYNC_URL(extensionId))
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  await expect(
    page.locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_SYNC}`),
  ).toBeVisible()

  await expect(page.getByRole("table")).toHaveCount(0)
  await page.getByRole("switch", { name: "Usage history sync" }).click()
  await page
    .locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_RETENTION_DAYS} input`)
    .fill("14")
  await page.locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL}`).click()
  await page
    .locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_INTERVAL_HOURS} input`)
    .fill("2")
  await expect(
    page.locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_RETENTION_DAYS} input`),
  ).toHaveValue("14")
  await page
    .locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_APPLY_SETTINGS}`)
    .click()

  await expect
    .poll(async () => {
      const preferences = await getPlasmoStorageJsonValue<
        Record<string, unknown>
      >(serviceWorker, STORAGE_KEYS.USER_PREFERENCES)
      return preferences?.usageHistory
    })
    .toMatchObject({
      enabled: true,
      retentionDays: 14,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.AFTER_REFRESH,
      syncIntervalMinutes: 120,
    })

  await page.locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL}`).click()
  await expect(
    page.locator(`#${SETTINGS_ANCHORS.USAGE_HISTORY_MANUAL}`),
  ).toBeChecked()
  await page.goto(analytics(extensionId))
  await page.getByRole("button", { name: "Sync health" }).click()
  const sourceRow = page.locator("tr").filter({ hasText: "Usage Sync Hub A" })
  const actionCell = sourceRow.locator("td").last()
  const idleRow = await sourceRow.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  )
  const idleCell = await actionCell.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  )
  await sourceRow.locator('button[aria-haspopup="menu"]').click()
  await page.getByRole("menuitem").hover()
  await expect(sourceRow).not.toHaveCSS("background-color", idleRow)
  await expect(actionCell).not.toHaveCSS("background-color", idleCell)
  await page.screenshot({
    path: testInfo.outputPath("expanded-sync-row.png"),
    animations: "disabled",
  })
  await page.keyboard.press("Escape")
  await page.mouse.move(0, 0)
  await expect(sourceRow).toHaveCSS("background-color", idleRow)

  await page
    .getByTestId(
      `${USAGE_ANALYTICS_TEST_IDS.usageHistorySyncAccountCheckboxPrefix}-${selectedAccountId}`,
    )
    .click()
  await checkSelectionDock(
    page.getByTestId(USAGE_ANALYTICS_TEST_IDS.usageHistorySyncSelectedButton),
    extensionDir,
    "usage",
  )
  await page
    .getByTestId(USAGE_ANALYTICS_TEST_IDS.usageHistorySyncSelectedButton)
    .click()

  const nativeCharge = expect.objectContaining({
    asset: { kind: "currency", code: "USD" },
    amount: expect.objectContaining({ value: "0.001308" }),
  })
  await expect
    .poll(async () => {
      const store = await getPlasmoStorageJsonValue<UsageHistoryStore>(
        serviceWorker,
        USAGE_HISTORY_STORAGE_KEYS.STORE,
      )
      return store?.accounts[selectedAccountId]
    })
    .toEqual(
      expect.objectContaining({
        status: expect.objectContaining({
          state: "success",
          lastSuccessAt: expect.any(Number),
        }),
        daily: expect.objectContaining({
          [usageDayKey]: expect.objectContaining({
            requests: 1,
            promptTokens: 123,
            completionTokens: 456,
            totalTokens: 579,
            consumption: [nativeCharge],
          }),
        }),
        dailyByToken: expect.objectContaining({
          "501": expect.objectContaining({
            [usageDayKey]: expect.objectContaining({
              requests: 1,
              consumption: [nativeCharge],
            }),
          }),
        }),
      }),
    )

  const store = await getPlasmoStorageJsonValue<UsageHistoryStore>(
    serviceWorker,
    USAGE_HISTORY_STORAGE_KEYS.STORE,
  )
  expect(store?.accounts[unselectedAccountId]).toEqual(
    expect.objectContaining({
      status: { state: "never" },
      daily: {},
    }),
  )
  expect(selectedLogRequestTypes).toContain(String(LogType.Consume))
  expect(unselectedLogRequestTypes).toHaveLength(0)

  await expect(sourceRow.getByText("Success")).toBeVisible()
  await page.keyboard.press("Escape")
  const summary = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
  await expect(summary.getByText(/^USD\s+0\.001308$/u)).toBeVisible()
  await expect(
    summary.getByText("Reference costs", { exact: true }),
  ).toHaveCount(0)
  await page.getByRole("button", { name: "Cost", exact: true }).click()
  await expect(
    page.getByRole("button", { name: /gpt-4o-mini/ }).first(),
  ).toContainText("0.001308")
  await summary.screenshot({
    path: testInfo.outputPath("synced-model-cost.png"),
    animations: "disabled",
  })
})

test("opens with cached data, cancels a stale import, resumes only that account and leaves fresh accounts alone", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  const now = Date.now()
  const day = getDayKeyFromUnixSeconds(now / 1000)
  const calls: string[] = []
  const old = createUsageHistoryAccountStore({
    status: {
      state: "success",
      lastSuccessAt: now - 7200000,
      lastWarning: "2000 items",
    },
    daily: {
      [day]: {
        totalTokens: 20,
        requests: 3,
        promptTokens: 15,
        completionTokens: 5,
      },
    },
  })
  await seedStoredAccounts(
    worker,
    ["old", "recent"].map((id) =>
      createStoredAccount({
        id,
        site_name: id,
        site_url: `https://${id}.example.com`,
      }),
    ),
  )
  await seedUserPreferences(worker, {
    autoRefresh: false,
    usageHistory: {
      enabled: true,
      retentionDays: 7,
      scheduleMode: "afterRefresh",
      syncIntervalMinutes: 360,
    },
  })
  await seedUsageHistoryStore(worker, {
    old,
    recent: createUsageHistoryAccountStore({
      status: { state: "success", lastSuccessAt: now },
    }),
  })
  let release!: () => void
  const hold = new Promise<void>((resolve) => {
    release = resolve
  })
  await context.route("**/api/log/self**", async (route) => {
    calls.push(new URL(route.request().url()).hostname)
    await hold
    await route.fulfill({
      json: { success: true, data: { total: 0, items: [] } },
    })
  })
  await page.goto(analytics(extensionId))
  const trend = page.getByTestId(USAGE_ANALYTICS_TEST_IDS.chartsSection)
  try {
    await expect(
      trend.getByRole("button", { name: "Requests", exact: true }),
    ).toContainText("3")
    await expect.poll(() => calls).toEqual(["old.example.com"])
    const syncHealth = page.getByRole("button", { name: "Sync health" })
    await expect(syncHealth).toContainText("0/1")
    await captureVisualViews({
      page,
      extensionDir,
      id: "usage-sync-queued",
      ready: syncHealth,
    })
    await page.getByRole("button", { name: "Cancel", exact: true }).click()
    await expect(
      page.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeDisabled()
  } finally {
    release()
  }
  await expect(
    page.getByRole("button", { name: "Sync now", exact: true }),
  ).toBeEnabled()
  await page.getByRole("button", { name: "Sync health" }).click()
  const panel = page.getByRole("dialog")
  const row = panel.getByRole("row", { name: /old/ })
  await expect(row).toContainText("2000 items")
  await row.getByRole("button", { name: "Continue import" }).click()
  await expect(row).not.toContainText("2000 items")
  await expect.poll(() => calls).toEqual(["old.example.com", "old.example.com"])
  await page.keyboard.press("Escape")
  await page.reload()
  await expect(
    trend.getByRole("button", { name: "Requests", exact: true }),
  ).toContainText("3")
  await expect(page.getByRole("button", { name: "Sync health" })).toContainText(
    "2/2",
  )
  expect(calls).toHaveLength(2)
})

test("keeps the Spanish sync selection count visible at 320px", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  await forceExtensionLanguage(page, "es-419")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 320, height: 740 })
  await seedStoredAccounts(worker, [
    createStoredAccount({ id: "local", site_name: "Cuenta local" }),
  ])
  await seedUserPreferences(worker, {
    usageHistory: {
      enabled: true,
      scheduleMode: USAGE_HISTORY_SCHEDULE_MODE.MANUAL,
      retentionDays: 7,
      syncIntervalMinutes: 360,
    },
  })
  await page.goto(analytics(extensionId))
  await page.getByRole("button", { name: "Estado de sincronización" }).click()
  await page
    .getByRole("checkbox", { name: "Seleccionar todas las cuentas" })
    .click()
  const dock = page.getByRole("group", { name: "Cuentas seleccionadas: 1" })
  const summary = dock.getByRole("status")
  await expect(summary).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: dock,
    id: "usage-es-320",
  })
  expect(
    await summary.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true)
  await expect(dock).toBeInViewport({ ratio: 1 })
  await dock.getByRole("button", { name: "Limpiar selección" }).click()
  await expect(dock).toBeHidden()
})
