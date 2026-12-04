import type { BrowserContext, Page } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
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

/**
 * Deterministic GPT-GOD extension E2E.
 *
 * The live suite (scripts/suites/gptgod) proves the real console contract. This
 * spec covers the branches the live account cannot reach deterministically:
 * an unauthenticated console must fail detection with actionable recovery and
 * save nothing, while the authenticated console must carry detection through
 * save, balance projection and a tab-free refresh.
 *
 * The routes mirror the captures in `.scratch/gptgod-adaptation/evidence/`:
 * `{code,msg,trace_id,data}` envelopes, an unauthenticated `?lite=1` answer that
 * still returns HTTP 200 with only the public subset, and the key list route.
 */

const origin = "https://gptgod.online"
const USER = {
  uid: 66348,
  email: "gptgod-e2e@example.invalid",
  tokens: 10_000,
  checkin: false,
  checkin_credits: { web: 2000, god_agent: 5000 },
  invite_code: "e2e-invite-code",
}

const envelope = (data: unknown) => ({
  code: 0,
  msg: "ok",
  trace_id: "e2e-trace",
  data,
})

/** The public subset the deployment serves for an unauthenticated read. */
const PUBLIC_SUBSET = {
  activity_config: {},
  feature: {},
  models: [],
  settings: {},
  suggest_models: [],
}

async function installGptGodRoutes(
  context: BrowserContext,
  { authenticated }: { authenticated: boolean },
) {
  let balance = USER.tokens
  const requests: string[] = []
  await context.route(`${origin}/**`, async (route) => {
    const pathname = new URL(route.request().url()).pathname
    if (!pathname.startsWith("/api/")) {
      await route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>GPT-GOD</title><h1>GPT-GOD console</h1>",
      })
      return
    }
    requests.push(pathname)
    if (pathname === "/api/user/info") {
      await route.fulfill({
        json: authenticated
          ? envelope({ ...USER, tokens: balance })
          : envelope(PUBLIC_SUBSET),
      })
      return
    }
    if (!authenticated) {
      await route.fulfill({
        status: 401,
        json: { code: -4, msg: "尚未登陆", trace_id: "e2e-trace" },
      })
      return
    }
    if (pathname === "/api/user/api/list") {
      await route.fulfill({
        json: envelope({
          rows: [
            {
              id: 29735,
              uid: USER.uid,
              title: "e2e",
              secret_hint: "sk-e2e...value",
              state: "active",
              tokens: null,
              models: "",
              is_admin: 0,
              group_code: "default",
              create_time: "2026-10-28 20:25:29",
              ip_whitelist: "",
            },
          ],
          total: 1,
        }),
      })
      return
    }
    if (pathname === "/api/user/groups") {
      await route.fulfill({
        json: envelope([
          {
            code: "default",
            name: "默认分组",
            is_default: 1,
            multiplier: 1,
            model_count: 235,
            models: ["*"],
          },
        ]),
      })
      return
    }
    await route.fulfill({
      status: 404,
      json: { code: -2, msg: "unhandled fixture endpoint" },
    })
  })
  return {
    requests,
    setBalance: (next: number) => {
      balance = next
    },
  }
}

async function openAccountForm(
  context: BrowserContext,
  page: Page,
  extensionId: string,
) {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])
  await context.addCookies([
    {
      name: "EGG_SESS",
      value: "fixture-only",
      url: origin,
      sameSite: "None",
      secure: true,
      httpOnly: true,
    },
  ])
  return worker
}

test("an unauthenticated GPT-GOD console fails detection with recovery and saves nothing", async ({
  context,
  page,
  extensionId,
}) => {
  const worker = await openAccountForm(context, page, extensionId)
  await installGptGodRoutes(context, { authenticated: false })

  await page.getByTestId(accounts.addAccountButton).click()
  const dialog = page.getByTestId(accounts.accountDialog)
  await dialog.getByTestId(accounts.siteUrlInput).fill(origin)
  await dialog.getByTestId(accounts.autoDetectButton).click()
  const error = dialog.getByTestId(accounts.autoDetectErrorMessage)
  await expect(error).toBeVisible({ timeout: 30_000 })
  await expect(error).toContainText(/signed[ -]in|sign in|登录|登入/i)
  await dialog.getByTestId(accounts.confirmAddButton).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue("")
  await expect(dialog.getByTestId(accounts.siteUrlInput)).toHaveValue(origin)

  const stored = await worker.evaluate(async () => {
    const raw = (await chrome.storage.local.get("site_accounts")).site_accounts
    const data = typeof raw === "string" ? JSON.parse(raw) : raw
    return (data?.accounts ?? []).filter(
      (account: { site_type: string }) => account.site_type === "gptgod",
    )
  })
  expect(stored).toEqual([])
})

test("the authenticated session detects, saves the live identity and refreshes without a console tab", async ({
  context,
  page,
  extensionId,
}) => {
  const worker = await openAccountForm(context, page, extensionId)
  const site = await installGptGodRoutes(context, { authenticated: true })

  const fixture = await runAccountAutoDetectScenario({
    extensionId,
    extensionPage: page,
    baseUrl: origin,
    siteType: "gptgod",
    expectedDetectedSiteType: "gptgod",
    getServiceWorker: async () => worker,
    openSitePage: async () => {
      const tab = await context.newPage()
      await tab.goto(`${origin}/keys`)
      return tab
    },
    prepareDetectableSite: async () => undefined,
    prepareDetectedDialog: async () => {
      await expect(page.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
        "data-auth-type",
        "cookie",
      )
      await expect(page.getByTestId(accounts.userIdInput)).toHaveValue(
        String(USER.uid),
      )
      await expect(page.getByTestId(accounts.usernameInput)).toHaveValue(
        USER.email,
      )
      await expect(page.getByTestId(accounts.accessTokenInput)).toHaveCount(0)
      await expect(page.getByTestId(accounts.confirmAddButton)).toBeEnabled()
    },
  })
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    siteType: "gptgod",
    baseUrl: origin,
    predicate: (account) =>
      account.account_info.balance?.positions.some(
        (position) =>
          position.asset.kind === "quota" &&
          position.asset.id === "https://gptgod.online/credits" &&
          position.amount.status === "known" &&
          position.amount.value === String(USER.tokens),
      ) ?? false,
  })
  expect(saved.authType).toBe("cookie")
  expect(saved.account_info.access_token).toBe("")
  expect(saved.account_info.id).toBe(String(USER.uid))
  expect(saved.account_info.balance?.positions).toMatchObject([
    {
      asset: { kind: "quota", id: "https://gptgod.online/credits" },
      amount: { status: "known", value: String(USER.tokens) },
    },
  ])
  // Credits must never be claimed as a monetary balance.
  expect(
    saved.account_info.balance?.positions.some(
      (position) => position.asset.kind === "currency",
    ),
  ).toBe(false)
  expect(context.pages().some((tab) => tab.url().startsWith(origin))).toBe(
    false,
  )

  site.setBalance(25_000)
  const [refreshed] = await refreshAccountRowsAndReadStorage({
    page,
    serviceWorker: worker,
    accountIds: [saved.id],
    expectedBalances: [
      {
        value: "25000",
        asset: { kind: "quota", id: "https://gptgod.online/credits" },
      },
    ],
  })
  expect(refreshed?.account_info.balance?.positions).toMatchObject([
    {
      asset: { kind: "quota", id: "https://gptgod.online/credits" },
      amount: { status: "known", value: "25000" },
    },
  ])
  const row = page.getByTestId(getAccountManagementListItemTestId(saved.id))
  await expect(row).toContainText("25K Credit")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await row.screenshot({
    path: test.info().outputPath("gptgod-refreshed-account.png"),
    animations: "disabled",
  })
  expect(site.requests).toContain("/api/user/info")
  await fixture.cleanup()
})
