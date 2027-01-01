import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as ids } from "~/features/KeyManagement/testIds"
import {
  APIONE_BILLING_PATH,
  APIONE_ORIGIN,
  NOFXONE_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  NOFXONE_ENDPOINTS,
  NOFXONE_SESSION_COOKIE_NAME,
} from "~/services/apiService/nofxone/constants"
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
  getManifestRequiredPermissions,
  getServiceWorker,
  holdExtensionTabNavigation,
  requestAndExpectOptionalPermissions,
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
    site_type: AccountSiteType,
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
      summary: [/每日.*2\.50/, /每周.*10\.00/, /每月.*25\.00/],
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
    const assertSummaryView = async () => {
      for (const value of sample.summary)
        await expect(summary).toContainText(value)
      if (sample.id === "nano") {
        await expect(summary).not.toContainText("剩余")
        await expect(summary).not.toContainText("消费上限（USD）")
        await expect(summary.getByRole("group")).toHaveCount(3)
      }
      if (sample.id === "kling")
        await expect(
          summary.getByText("无限额度", { exact: true }),
        ).toHaveCount(1)
      if (sample.id === "relay") {
        await expect(summary.getByRole("progressbar")).toHaveCount(1)
        await expect(summary.getByText("40%", { exact: true })).toHaveCount(1)
      } else {
        await expect(summary.getByRole("progressbar")).toHaveCount(0)
      }
      if (sample.id !== "apione") {
        const budget = summary.getByRole("group").first()
        const [summaryBounds, budgetBounds] = await Promise.all([
          summary.boundingBox(),
          budget.boundingBox(),
        ])
        expect(summaryBounds).not.toBeNull()
        expect(budgetBounds).not.toBeNull()
        expect(budgetBounds!.height).toBeLessThan(36)
      } else {
        await expect(summary).not.toContainText("消费预算")
      }
      await expect(
        summary.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      ).resolves.toBe(true)
      await expect(
        row.evaluate(
          (element) => element.scrollWidth <= element.clientWidth + 1,
        ),
      ).resolves.toBe(true)
    }
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: row,
      id: `${sample.id}-summary`,
      extensionDir,
      views: [...views],
      assertView: assertSummaryView,
    })
    if (sample.detail) {
      await row
        .getByRole("button", {
          name: `查看 ${sample.title} 的详情`,
          exact: true,
        })
        .click()
      const details = row.getByRole("region")
      const assertDetailsView = async () => {
        await expect(details).toContainText(sample.detail!)
        const detailsBounds = await details.boundingBox()
        expect(detailsBounds).not.toBeNull()
        await expect(
          details.evaluate(
            (element) => element.scrollWidth <= element.clientWidth + 1,
          ),
        ).resolves.toBe(true)
        await expect(
          row.evaluate(
            (element) => element.scrollWidth <= element.clientWidth + 1,
          ),
        ).resolves.toBe(true)
        if (sample.id === "nano") await expect(details).toContainText("N/A")
        if (sample.id === "openrouter") {
          await expect(details.getByText("剩余", { exact: true })).toHaveCount(
            1,
          )
          await expect(details.getByRole("progressbar")).toHaveCount(0)
        }
      }
      await captureVisualViews({
        page,
        ready: details,
        captureTarget: row,
        id: `${sample.id}-details`,
        extensionDir,
        views: [...views],
        assertView: assertDetailsView,
      })
    }
  }
})

test("Nofxone consumption on a saved account", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.clock.setFixedTime(now)
  const account = createStoredAccount({
    id: "key-budget-nofxone",
    site_type: SITE_TYPES.NOFXONE,
    site_url: NOFXONE_WEB_ORIGIN,
    site_name: "NofxOne",
    authType: AuthTypeEnum.Cookie,
    cookieAuth: { sessionCookie: `${NOFXONE_SESSION_COOKIE_NAME}=fixture` },
    account_info: { id: "fixture-user", access_token: "" },
  })
  await context.route(NOFXONE_WEB_ORIGIN + "/**", (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === NOFXONE_ENDPOINTS.Identity)
      return route.fulfill({
        json: {
          user: { id: "fixture-user", name: "Fixture user" },
          session: { userId: "fixture-user" },
        },
      })
    if (pathname === NOFXONE_ENDPOINTS.ApiKeys)
      return route.fulfill({
        json: {
          items: [
            {
              id: 1,
              key: "sk-nf••••••abcd",
              name: "Points budget key",
              status: "active",
              quota: 7.1537,
              quota_used: 0.0033,
              expires_at: null,
              current_concurrency: 0,
              rate_limit_5h: 25,
              rate_limit_1d: 50,
              rate_limit_7d: 100,
              usage_5h: 10,
              usage_1d: 15,
              usage_7d: 20,
              created_at: "2026-12-21T00:00:00Z",
              group_id: 1,
              group: {
                id: 1,
                name: "Fixture group",
                platform: "openai",
                rate_multiplier: 1,
                status: "active",
              },
            },
          ],
          total: 1,
          page: 1,
          pages: 1,
        },
      })
    return route.fulfill({ status: 404 })
  })
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [account])
  await seedUserPreferences(worker, { autoRefresh: false })
  await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
  const required = await getManifestRequiredPermissions(page)
  await requestAndExpectOptionalPermissions(
    page,
    ["declarativeNetRequestWithHostAccess"].filter(
      (permission) => !required.includes(permission),
    ),
  )
  await openKeyManagementForAccount({
    page,
    extensionId,
    accountId: account.id,
  })
  const title = "Points budget key"
  const row = getAccountKeyResourceRow(page, title)
  const summary = row.getByTestId(ids.keyResourceSummaryFacts)
  for (const value of [
    "Fixture group",
    "永不过期",
    "7.1537 points",
    "0.0033 points",
    "<0.1%",
  ])
    await expect(summary).toContainText(value)
  const toggle = row.getByRole("button", {
    name: `查看 ${title} 的详情`,
    exact: true,
  })
  const nofxoneViews = [
    { id: "desktop-light", width: 1280, height: 900, theme: "light" },
    { id: "narrow-dark-tall", width: 400, height: 1200, theme: "dark" },
  ] as const
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  const assertNofxoneSummaryView = async () => {
    for (const value of [
      "Fixture group",
      "永不过期",
      "7.1537 points",
      "0.0033 points",
      "<0.1%",
    ])
      await expect(summary).toContainText(value)
    const bounds = await summary.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    )
    await expect(
      summary.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).resolves.toBe(true)
    await expect(
      row.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).resolves.toBe(true)
    await expect(
      page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).resolves.toBe(true)
  }
  await captureVisualViews({
    page,
    ready: row,
    captureTarget: row,
    id: "nofxone-summary",
    extensionDir,
    views: [...nofxoneViews],
    assertView: assertNofxoneSummaryView,
  })
  await toggle.click()
  const details = row.getByRole("region")
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  for (const value of ["7.1537 points", "0.0033 points"])
    await expect(row).toContainText(value)
  for (const value of ["25 points", "50 points", "100 points"])
    await expect(details).toContainText(value)
  await expect(details.getByText(/周期未知/)).toHaveCount(3)
  const assertNofxoneDetailsView = async () => {
    for (const value of ["7.1537 points", "0.0033 points"])
      await expect(row).toContainText(value)
    for (const value of ["25 points", "50 points", "100 points"])
      await expect(details).toContainText(value)
    await expect(details.getByText(/周期未知/)).toHaveCount(3)
    const bounds = await details.boundingBox()
    expect(bounds).not.toBeNull()
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      page.viewportSize()!.width,
    )
    await expect(
      details.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).resolves.toBe(true)
    await expect(
      row.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
    ).resolves.toBe(true)
    await expect(
      page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).resolves.toBe(true)
  }
  await captureVisualViews({
    page,
    ready: details,
    captureTarget: row,
    id: "nofxone-details",
    extensionDir,
    views: [...nofxoneViews],
    assertView: assertNofxoneDetailsView,
  })
})
