import { QUOTA_PER_USD } from "~/constants/money"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "~/features/AccountManagement/testIds"
import { STORAGE_LOCKS } from "~/services/core/storageKeys"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/**
 * Refable keeps its single-use refresh token in the HttpOnly
 * `tg_refable_refresh` cookie, so onboarding must detect and save a Cookie
 * account without extracting any credential. The extension then mints its own
 * short-lived access token from that cookie for every read.
 */
test("Refable defaults to Cookie, mints access tokens per operation and refreshes after the console tab closes", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  const origin = "https://refable.ai"
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])

  let balance = "12.500000"
  let todayCost = "1.250000"
  const issuedBearers: string[] = []
  const bearerTokens: string[] = []
  const balanceReads: { balance: string; authorization: string }[] = []
  await context.addCookies([
    {
      name: "tg_refable_refresh",
      value: "fixture-refresh-token",
      url: origin,
      sameSite: "Lax",
      secure: true,
      httpOnly: true,
    },
  ])
  await context.route(`${origin}/**`, async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith("/api/")) {
      await route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Refable AI</title><h1>Refable</h1>",
      })
      return
    }
    if (pathname === "/api/public/config") {
      await route.fulfill({
        json: { code: 1, data: { currency: { cnyRate: 6.7 } } },
      })
      return
    }
    if (pathname === "/api/auth/refresh") {
      const issuance = issuedBearers.length + 1
      const accessToken = `fixture-access-${issuance}`
      issuedBearers.push(`Bearer ${accessToken}`)
      // Observe the extension-origin lease from its worker while the UI's
      // detection or saved-account request is in flight.
      const heldLocks = await worker.evaluate(async () =>
        (await navigator.locks.query()).held?.map((lock) => lock.name),
      )
      expect(heldLocks).toContain(
        `${STORAGE_LOCKS.REFABLE_SESSION_REFRESH}:${origin}`,
      )
      // The console rotates the cookie itself; the extension must post an
      // empty body and never carry a bearer of its own.
      expect(route.request().postData()).toBe("{}")
      expect(route.request().headers().authorization).toBeUndefined()
      await route.fulfill({
        json: {
          code: 1,
          message: "ok",
          data: {
            access_token: accessToken,
            refresh_token: `fixture-rotated-${issuance}`,
          },
        },
      })
      return
    }
    const authorization = route.request().headers().authorization ?? ""
    bearerTokens.push(authorization)
    expect(authorization).toMatch(/^Bearer fixture-access-\d+$/)
    if (pathname === "/api/auth/me") {
      balanceReads.push({ balance, authorization })
      await route.fulfill({
        json: {
          code: 1,
          message: "ok",
          data: {
            id: 424242,
            uuid: "00000000-0000-4000-8000-000000424242",
            email: "refable-fixture@example.com",
            username: "refable fixture",
            balance,
            used_amount: "0.000000",
            status: 1,
          },
        },
      })
      return
    }
    if (pathname === "/api/usage/logs") {
      await route.fulfill({
        json: {
          code: 1,
          message: "ok",
          data: {
            list: [],
            total: 0,
            page: 1,
            size: 1,
            summary: {
              requests: 7,
              success: 7,
              failed: 0,
              input_tokens: 700,
              output_tokens: 534,
              cache_read_tokens: 100,
              cache_write_tokens: 10,
              cache_tokens: 110,
              total_tokens: 1234,
              cost: Number(todayCost),
              avg_ms: 820,
            },
          },
        },
      })
      return
    }
    if (pathname === "/api/keys") {
      await route.fulfill({
        json: {
          code: 1,
          message: "ok",
          data: { list: [], total: 0, page: 1, size: 50 },
        },
      })
      return
    }
    if (pathname === "/api/checkin/status") {
      await route.fulfill({
        json: {
          code: 1,
          message: "ok",
          data: {
            enabled: false,
            checked_in_today: false,
            streak: 0,
            today_reward: null,
          },
        },
      })
      return
    }
    await route.fulfill({
      status: 404,
      json: { code: 0, message: "unhandled fixture endpoint", data: null },
    })
  })

  const fixture = await runAccountAutoDetectScenario({
    extensionId,
    extensionPage: page,
    baseUrl: origin,
    siteType: "refable",
    expectedDetectedSiteType: "refable",
    getServiceWorker: async () => worker,
    openSitePage: async () => {
      const site = await context.newPage()
      await site.goto(`${origin}/user`)
      return site
    },
    prepareDetectableSite: async () => undefined,
    prepareDetectedDialog: async () => {
      await expect(page.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
        "data-auth-type",
        "cookie",
      )
      await expect(page.getByTestId(accounts.userIdInput)).toHaveValue("424242")
      // No credential field is offered: the session lives in the browser jar.
      await expect(page.getByTestId(accounts.accessTokenInput)).toHaveCount(0)
      await expect(
        page.getByRole("button", { name: "Import from current login" }),
      ).toHaveCount(0)
      await expect(
        page.getByPlaceholder("Paste Cookie header value"),
      ).toHaveCount(0)
      await expect(
        page.getByText(
          "Uses this browser’s current site login. Sign into the saved account on the site, then retry. Imported Cookies are not supported.",
        ),
      ).toBeVisible()
      await captureVisualViews({
        page,
        ready: page.getByTestId(accounts.authTypeTrigger),
        captureTarget: page.getByRole("dialog"),
        id: "refable-browser-cookie-guidance",
        extensionDir,
      })
    },
  })

  try {
    const saved = await waitForSavedAccount({
      serviceWorker: worker,
      siteType: "refable",
      baseUrl: origin,
      // Creation is persisted before the first background refresh completes.
      predicate: ({ account_info }) => {
        const positions = account_info.balance?.positions
        const position = positions?.[0]
        return (
          positions?.length === 1 &&
          position?.asset.kind === "currency" &&
          position.asset.code === "USD" &&
          position.amount.status === "known" &&
          position.amount.value === "12.5" &&
          account_info.today_quota_consumption === 1.25 * QUOTA_PER_USD &&
          account_info.today_prompt_tokens === 700 &&
          account_info.today_completion_tokens === 534
        )
      },
    })
    expect(saved.authType).toBe("cookie")
    expect(saved.account_info.access_token).toBe("")
    expect(saved.account_info.balance?.positions).toEqual([
      expect.objectContaining({
        asset: { kind: "currency", code: "USD" },
        amount: expect.objectContaining({ status: "known", value: "12.5" }),
      }),
    ])
    expect(saved.account_info.today_quota_consumption).toBe(
      1.25 * QUOTA_PER_USD,
    )
    expect(saved.account_info.today_prompt_tokens).toBe(700)
    expect(saved.account_info.today_completion_tokens).toBe(534)
    expect(issuedBearers.length).toBeGreaterThan(0)
    expect(bearerTokens.length).toBeGreaterThan(0)
    expect(context.pages().some((tab) => tab.url().startsWith(origin))).toBe(
      false,
    )

    const issuedBeforeRefresh = issuedBearers.length
    const updatedBalance = "15.000000"
    await refreshAccountRowsAndReadStorage({
      page,
      serviceWorker: worker,
      accountIds: [saved.id],
      beforeRefresh: () => {
        balance = updatedBalance
        todayCost = "2.000000"
      },
      expectedBalances: [
        { value: "15", asset: { kind: "currency", code: "USD" } },
      ],
    })
    // Onboarding and account refresh can overlap. Match the updated balance
    // read to a bearer minted after the refresh boundary.
    expect(issuedBearers.length).toBeGreaterThan(issuedBeforeRefresh)
    const latestBearer = issuedBearers.at(-1)
    expect(latestBearer).toBeDefined()
    expect(balanceReads).toContainEqual({
      balance: updatedBalance,
      authorization: latestBearer,
    })
  } finally {
    await fixture.cleanup()
  }
})
