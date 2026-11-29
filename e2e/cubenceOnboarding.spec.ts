import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "~/features/AccountManagement/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { runAccountAutoDetectScenario } from "~~/e2e/scenarios/accountAutoDetect"
import { refreshAccountRowsAndReadStorage } from "~~/e2e/scenarios/accountManualAdd"
import {
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { waitForSavedAccount } from "~~/e2e/utils/realSite/accountAdd"

test("Cubence defaults to Cookie, saves live identity and refreshes after the console tab closes", async ({
  context,
  page,
  extensionId,
}) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  const origin = "https://cubence.com"
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])
  let balance = 12_500_000
  const requests: string[] = []
  await context.addCookies([
    {
      name: "token",
      value: "fixture-only",
      url: origin,
      sameSite: "None",
      secure: true,
      httpOnly: true,
    },
  ])
  await context.route(`${origin}/**`, async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith("/api/")) {
      await route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Cubence</title><h1>Cubence dashboard</h1>",
      })
      return
    }
    requests.push(pathname)
    expect(route.request().headers().authorization).toBeUndefined()
    // Both save and the explicit row refresh start the history follow-up.
    if (pathname === "/api/log/self") {
      await route.fulfill({
        json: { success: true, data: { items: [], total: 0 } },
      })
      return
    }
    if (pathname === "/api/v1/auth/me") {
      await route.fulfill({
        json: {
          user: {
            id: 7,
            username: "cubence-example",
            active: true,
            normal_balance: balance,
            charity_balance: 9000000,
          },
        },
      })
      return
    }
    if (pathname === "/api/v1/analytics/apikeys/hourly-usage") {
      const day = new Date(Date.now() + 8 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10)
      await route.fulfill({
        json: {
          code: 200,
          range: "today",
          window_start: `${day}T00:00:00+08:00`,
          as_of: new Date().toISOString(),
          summary: { cost: 1000000, calls: 2, tokens: 100, output_tokens: 30 },
        },
      })
      return
    }
    if (pathname === "/api/v1/share-groups/available") {
      await route.fulfill({ json: { data: [] } })
      return
    }
    if (pathname === "/api/v1/user/apikeys") {
      await route.fulfill({ json: { success: true, data: [] } })
      return
    }
    await route.fulfill({
      status: 404,
      json: { error: "unhandled fixture endpoint" },
    })
  })
  const fixture = await runAccountAutoDetectScenario({
    extensionId,
    extensionPage: page,
    baseUrl: origin,
    siteType: "cubence",
    expectedDetectedSiteType: "cubence",
    getServiceWorker: async () => worker,
    openSitePage: async () => {
      const site = await context.newPage()
      await site.goto(`${origin}/dashboard`)
      return site
    },
    prepareDetectableSite: async () => undefined,
    prepareDetectedDialog: async () => {
      await expect(page.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
        "data-auth-type",
        "cookie",
      )
      await expect(page.getByTestId(accounts.userIdInput)).toHaveValue("7")
    },
  })
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    siteType: "cubence",
    baseUrl: origin,
    predicate: (account) =>
      account.account_info.balance?.positions.some(
        (position) => position.amount.status === "known",
      ) === true,
  })
  expect(saved.authType).toBe("cookie")
  expect(saved.account_info.access_token).toBe("")
  expect(saved.account_info.balance?.positions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({ status: "known", value: "12.5" }),
      }),
    ]),
  )
  expect(saved.account_info.settledConsumption).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({ status: "known", value: "1" }),
        window: expect.objectContaining({ timeZone: "Asia/Shanghai" }),
      }),
    ]),
  )
  expect(saved.account_info.today_prompt_tokens).toBe(70)
  expect(context.pages().some((tab) => tab.url().startsWith(origin))).toBe(
    false,
  )
  requests.length = 0
  balance = 15_000_000
  await refreshAccountRowsAndReadStorage({
    page,
    serviceWorker: worker,
    accountIds: [saved.id],
    expectedBalances: [
      { asset: { kind: "currency", code: "USD" }, value: "15" },
    ],
  })
  expect(requests).toContain("/api/v1/auth/me")
  await fixture.cleanup()
})
