import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { openNativeKeyEditor } from "~~/scripts/flows/native-key-editor.mjs"

// Captured protocol shapes; all requests stay inside this controlled fixture.
test("Router Park preserves native balances, site-day reports and finite key budgets", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubLlmMetadataIndex(context)
  const origin = "https://routerpark.com"
  const userId = "0f9f4d1e-6a3b-4c58-9d27-2b8e5a7c1f30"
  const accountId = "routerpark-refresh-fixture"
  const methods: string[] = []
  await context.route(`${origin}/**`, async (route) => {
    const request = route.request()
    methods.push(request.method())
    expect(request.method()).toBe("GET")
    const path = new URL(request.url()).pathname
    if (path === "/api/auth/session")
      return route.fulfill({
        json: {
          user: {
            id: userId,
            name: "Fixture",
            email: "fixture@example.invalid",
          },
          expires: "2099-01-01T00:00:00Z",
        },
      })
    if (path === "/api/user/stats")
      return route.fulfill({
        json: {
          success: true,
          data: {
            balance: { amount: 3000, amount_usd: "30.00" },
            usage: {
              total_spend: 1250,
              total_requests: 12,
              total_tokens: 4096,
              daily_spend: 125,
              daily_spend_usd: "1.25",
              daily_requests: 3,
              daily_tokens: 1024,
            },
          },
        },
      })
    if (path === "/api/user/api-keys")
      return route.fulfill({
        json: [false, true].map((unlimitedQuota, index) => ({
          id: `routerpark-key-${index}`,
          key: `sk-controlled-routerpark-fixture-${index}`,
          name: unlimitedQuota ? "Unlimited fixture" : "Finite fixture",
          status: "active",
          quota: unlimitedQuota ? 0 : 2500,
          usedQuota: 300,
          unlimitedQuota,
          requestCount: 7,
          createdAt: "2026-10-28T12:39:09.112Z",
        })),
      })
    if (path === "/api/user/check-in")
      return route.fulfill({
        json: {
          success: true,
          data: { totalCheckIns: 2, hasCheckedInToday: true },
        },
      })
    await route.abort("blockedbyclient")
    throw new Error(`Unexpected Router Park request: ${path}`)
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    usageHistory: { enabled: false },
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    siteAnnouncementNotifications: {
      enabled: false,
      notificationEnabled: false,
    },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: accountId,
      site_name: "Router Park fixture",
      site_url: origin,
      site_type: SITE_TYPES.ROUTERPARK,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: {
        sessionCookie: "__Secure-authjs.session-token=controlled-fixture",
      },
      account_info: { id: userId, username: "Fixture", access_token: "" },
    }),
  ])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
  await row.hover({ position: { x: 8, y: 8 } })
  await row.getByTestId(accounts.rowMoreActionsButton).click()
  await page.getByTestId(accounts.rowRefreshMenuItem).click()
  await expect(row).toContainText("$30.00")
  const stored = (await readStoredAccounts(worker)).find(
    (account) => account.id === accountId,
  )!
  expect(stored.account_info.balance?.positions).toEqual([
    expect.objectContaining({
      asset: { kind: "currency", code: "USD" },
      amount: expect.objectContaining({ status: "known", value: "30" }),
    }),
  ])
  expect(stored.account_info.usageObservations).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        scope: "site_today",
        cost: expect.objectContaining({
          amount: expect.objectContaining({ value: "1.25" }),
        }),
      }),
    ]),
  )
  expect(stored.account_info.todayStatsAvailability?.consumption).toMatchObject(
    { status: "unavailable", reason: "wrong_period" },
  )
  await row.screenshot({
    path: testInfo.outputPath("routerpark-balance.png"),
    animations: "disabled",
  })

  await page.goto(
    `chrome-extension://${extensionId}/options.html#keys?accountId=${accountId}`,
  )
  await waitForExtensionRoot(page)
  const keyRows = page.getByTestId(keys.nativeKeyRow)
  await expect(keyRows).toHaveCount(2)
  const finite = keyRows.filter({ hasText: "Finite fixture" })
  await expect(finite).toContainText(/Limit\s*USD\s*25(?![\d.])/)
  await expect(finite).toContainText(/Used\s*USD\s*3(?![\d.])/)
  await expect(finite).toContainText(/Remaining\s*N\/A/)
  await expect(keyRows.filter({ hasText: "Unlimited fixture" })).toContainText(
    "Unlimited",
  )
  await finite.screenshot({
    path: testInfo.outputPath("routerpark-key-budget.png"),
    animations: "disabled",
  })
  await keyRows.filter({ hasText: "Unlimited fixture" }).screenshot({
    path: testInfo.outputPath("routerpark-key-unlimited.png"),
    animations: "disabled",
  })
  const editor = await openNativeKeyEditor(page, {
    trigger: page.getByTestId(keys.addTokenButton),
    readyField: "Quota (USD)",
  })
  await expect(editor.getByLabel("Quota (USD)")).toHaveValue("100")
  await expect(
    editor.getByRole("switch", { name: "Enabled", exact: true }),
  ).toHaveCount(0)
  await editor.screenshot({
    path: testInfo.outputPath("routerpark-key-create.png"),
    animations: "disabled",
  })
  await page.keyboard.press("Escape")
  expect(methods.every((method) => method === "GET")).toBe(true)
})
