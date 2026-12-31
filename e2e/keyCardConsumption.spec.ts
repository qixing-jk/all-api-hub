import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as ids } from "~/features/KeyManagement/testIds"
import {
  APIONE_BILLING_PATH,
  APIONE_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  getAccountKeyResourceRow,
  openKeyManagementForAccount,
} from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  holdExtensionTabNavigation,
} from "~~/e2e/utils/extensionState"
import {
  installOpenRouterKeyManagementRoutes,
  OPENROUTER_KEY_MANAGEMENT_E2E,
} from "~~/e2e/utils/mockedSite/openRouterKeyManagementRoutes"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { nativeKey } from "~~/tests/test-utils/nanogpt"

const now = Date.parse("2026-12-30T12:00:00Z")
const views = [
  { id: "desktop-light", width: 1280, height: 900, theme: "light" },
  { id: "narrow-dark", width: 400, height: 900, theme: "dark" },
] as const

test.use({ isolatedProfile: true, timezoneId: "Asia/Shanghai" })

test("key consumption on saved accounts", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  test.setTimeout(180_000)
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.setFixedTime(now)
  const account = (
    id: string,
    site_type: Parameters<typeof createStoredAccount>[0]["site_type"],
    site_url: string,
    site_name: string,
  ) => createStoredAccount({ id, site_type, site_url, site_name })
  const newApi = account(
    "key-budget-new-api",
    SITE_TYPES.NEW_API,
    "https://key-budget.example.invalid",
    "New API",
  )
  const nano = account(
    "key-budget-nano",
    SITE_TYPES.NANOGPT,
    "https://nano-gpt.com",
    "NanoGPT",
  )
  nano.account_info.access_token = "sk-nano-mgmt-consumption-fixture"
  const openRouter = account(
    OPENROUTER_KEY_MANAGEMENT_E2E.accountId,
    SITE_TYPES.OPENROUTER,
    "https://openrouter.ai",
    "OpenRouter",
  )
  openRouter.authType = AuthTypeEnum.AccessToken
  openRouter.account_info.access_token =
    OPENROUTER_KEY_MANAGEMENT_E2E.managementKey
  const relay = account(
    "key-budget-relay",
    SITE_TYPES.RELAYFOR,
    "https://relayfor.xyz",
    "RelayFor",
  )
  const apione = account(
    "key-budget-apione",
    SITE_TYPES.APIONE,
    APIONE_ORIGIN,
    "APIONE",
  )
  apione.authType = AuthTypeEnum.Cookie
  apione.account_info.id = "fixture@example.invalid"
  apione.account_info.access_token = ""
  await holdExtensionTabNavigation(
    context,
    APIONE_ORIGIN + APIONE_BILLING_PATH + "?tab=topup",
  )
  await context.route(APIONE_ORIGIN + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === APIONE_BILLING_PATH)
      return route.fulfill({
        contentType: "text/html",
        body: '<script>localStorage.setItem("apione.memberAccessToken","fixture")</script>',
      })
    if (path === "/maxx-api/auth/session")
      return route.fulfill({
        json: { data: { user: { id: 9, email: apione.account_info.id } } },
      })
    if (path === "/maxx-api/api-keys")
      return route.fulfill({
        json: {
          data: {
            items: [
              {
                id: 17,
                name: "Metadata only",
                prefix: "test_•••",
                last4: "abcd",
                enabled: true,
                pricingGroupId: 4,
                modelAccessMode: "all",
                allowedModels: [],
                inactiveExpirySeconds: 864000,
                createdAt: "2026-12-21T00:00:00Z",
              },
            ],
          },
        },
      })
    return route.fulfill({ status: 404 })
  })
  await stubNewApiSiteRoutes(context, {
    baseUrl: newApi.site_url,
    initialTokens: [
      createStubApiToken({
        key: "e••••••b4c2",
        name: "Kling Key",
        group: "Kling-官转",
        created_time: now / 1000 - 180,
        accessed_time: 0,
      }),
    ],
  })
  await context.route("https://nano-gpt.com/api/management/v1/**", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            ...nativeKey,
            name: "Window caps",
            monthly_usd_limit: 25,
            weekly_usd_limit: 10,
          },
        ],
      },
    }),
  )
  await context.route("https://relayfor.xyz/api/**", (route) =>
    route.fulfill({
      json: [
        {
          id: 1,
          name: "Recurring spend",
          key: "sk-••••…abcd",
          status: 1,
          remain_quota: 180000,
          used_quota: 120000,
          unlimited_quota: false,
          expired_at: null,
          budget_usage: [
            {
              window: "day",
              limit: 250000,
              used: 100000,
              remaining: 125000,
              reserved: 25000,
              next_reset_at: "2026-12-31T00:00:00+08:00",
            },
            {
              window: "week",
              limit: 1500000,
              used: 400000,
              remaining: 1100000,
            },
          ],
        },
      ],
    }),
  )
  await installOpenRouterKeyManagementRoutes(context)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [newApi, nano, relay, apione, openRouter])
  await seedUserPreferences(worker, { autoRefresh: false })

  for (const sample of [
    {
      id: "kling",
      account: newApi,
      title: "Kling Key",
      summary: ["Kling-官转", "永不过期", "3 分钟前", "无限额度", "USD 0.00"],
      detail: "累计",
    },
    {
      id: "nano",
      account: nano,
      title: "Window caps",
      summary: ["USD 2.50", "USD 10.00", "USD 25.00"],
      detail: "每日消费上限",
    },
    {
      id: "relay",
      account: relay,
      title: "Recurring spend",
      summary: ["USD 0.36"],
      detail: "预留",
    },
    {
      id: "apione",
      account: apione,
      title: "Metadata only",
      summary: ["过期时间"],
      detail: null,
    },
    {
      id: "openrouter",
      account: openRouter,
      title: "Paged active key 1",
      summary: ["Team workspace", "USD"],
      detail: "BYOK",
    },
  ]) {
    await openKeyManagementForAccount({
      page,
      extensionId,
      accountId: sample.account.id,
    })
    if (sample.id === "openrouter") {
      await page.getByRole("combobox", { name: "工作区" }).click()
      await page.getByRole("option", { name: /Team workspace/ }).click()
    }
    const row = getAccountKeyResourceRow(page, sample.title)
    const summary = row.getByTestId(ids.keyResourceSummaryFacts)
    for (const value of sample.summary)
      await expect(summary).toContainText(value)
    if (sample.id !== "apione") {
      const budget = summary.getByRole("group").first()
      const [summaryBounds, budgetBounds] = await Promise.all([
        summary.boundingBox(),
        budget.boundingBox(),
      ])
      expect(summaryBounds).not.toBeNull()
      expect(budgetBounds).not.toBeNull()
      expect(budgetBounds!.height).toBeLessThan(36)
    }
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: row,
      id: `${sample.id}-summary`,
      extensionDir,
      views: [...views],
    })
    if (sample.detail) {
      await row
        .getByRole("button", {
          name: `查看 ${sample.title} 的详情`,
          exact: true,
        })
        .click()
      const details = row.getByRole("region")
      await expect(details).toContainText(sample.detail)
      await captureVisualViews({
        page,
        ready: details,
        captureTarget: row,
        id: `${sample.id}-details`,
        extensionDir,
        views: [...views],
      })
    } else {
      await expect(summary).not.toContainText("消费预算")
    }
  }
})
