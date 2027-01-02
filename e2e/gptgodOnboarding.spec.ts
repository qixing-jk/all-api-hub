import type { BrowserContext, Page } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { MODEL_LIST_TEST_IDS as models } from "~/features/ModelList/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { runAccountAutoDetectScenario } from "~~/e2e/scenarios/accountAutoDetect"
import { refreshAccountRowsAndReadStorage } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { waitForSavedAccount } from "~~/e2e/utils/realSite/accountAdd"
import { sendRedemptionContextMenuTrigger } from "~~/e2e/utils/redemptionAssist"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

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
  origin = "https://gptgod.online",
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
  origin = "https://gptgod.online",
) {
  await stubLlmMetadataIndex(context)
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

for (const origin of ["https://gptgod.online", "https://gptgod.chat"]) {
  test.describe(origin, () => {
    test("an unauthenticated GPT-GOD console fails detection with recovery and saves nothing", async ({
      context,
      page,
      extensionId,
    }) => {
      const worker = await openAccountForm(context, page, extensionId, origin)
      await installGptGodRoutes(context, { authenticated: false }, origin)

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
      await expect(dialog.getByTestId(accounts.siteUrlInput)).toHaveValue(
        origin,
      )

      const stored = await worker.evaluate(async () => {
        const raw = (await chrome.storage.local.get("site_accounts"))
          .site_accounts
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
      extensionDir,
    }) => {
      const worker = await openAccountForm(context, page, extensionId, origin)
      const site = await installGptGodRoutes(
        context,
        { authenticated: true },
        origin,
      )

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
          await expect(
            page.getByTestId(accounts.authTypeTrigger),
          ).toHaveAttribute("data-auth-type", "cookie")
          await expect(page.getByTestId(accounts.userIdInput)).toHaveValue(
            String(USER.uid),
          )
          await expect(page.getByTestId(accounts.usernameInput)).toHaveValue(
            USER.email,
          )
          await expect(page.getByTestId(accounts.accessTokenInput)).toHaveCount(
            0,
          )
          await expect(
            page.getByTestId(accounts.confirmAddButton),
          ).toBeEnabled()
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
      expect(saved.site_url).toBe(origin)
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
      await captureVisualViews({
        page,
        extensionDir,
        ready: row,
        captureTarget: row,
        id: `gptgod-refreshed-account-${new URL(origin).hostname.replaceAll(".", "-")}`,
      })
      expect(site.requests).toContain("/api/user/info")
      await fixture.cleanup()
    })
  })
}

async function openSavedGptGod(
  context: BrowserContext,
  page: Page,
  extensionId: string,
) {
  const worker = await openAccountForm(context, page, extensionId)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await installGptGodRoutes(context, { authenticated: true })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "gptgod-demo",
      site_name: "GPT-GOD",
      site_type: "gptgod",
      site_url: origin,
      authType: AuthTypeEnum.Cookie,
      account_info: {
        id: String(USER.uid),
        username: USER.email,
        access_token: "",
      },
    }),
  ])
  return worker
}

test("GPT-GOD keeps native price filters and selected-account actions separate from the public catalog", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await openSavedGptGod(context, page, extensionId)
  const model = "demo/credits"
  await context.route(origin + "/api/user/models", (route) =>
    route.fulfill({
      json: envelope([{ model, desc: "Public group pricing" }]),
    }),
  )
  await context.route(origin + "/api/user/groups**", async (route) => {
    const path = new URL(route.request().url()).pathname
    const groups = [
      { code: "default", name: "Standard", is_default: 1, models: [model] },
      { code: "plus", name: "Plus", models: [model] },
    ]
    const group = groups.find((g) => path.endsWith("/" + g.code))
    await route.fulfill({
      json: envelope(
        group
          ? {
              ...group,
              multiplier: 1.5,
              pricing: [
                {
                  model,
                  billing_type: group.is_default ? "times" : "official",
                  input_price: 4000,
                  multiplier: 1,
                  input_credits: 500,
                  output_credits: 3000,
                  cached_credits: 50,
                },
              ],
            }
          : groups,
      ),
    })
  })
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: model, exact: true }) })
  const capture = async (name: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: card.first(),
      id: "gptgod-" + name,
      useConfiguredViews: false,
    })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await page.goto(
    `chrome-extension://${extensionId}/options.html#models?accountId=gptgod-demo`,
  )
  await expect(card).toContainText("6,000 credits")
  await expect(card).toContainText("Standard")
  await expect(card.getByTestId(models.modelKeyDialogButton)).toBeVisible()
  await expect(card.getByTestId(models.verifyApiButton)).toBeVisible()
  await expect(card.getByTestId(models.verifyCliSupportButton)).toBeVisible()
  await openModelListEditor(page, "view")
  await expect(page.getByTestId(models.batchVerifyButton)).toBeVisible()
  await closeModelListEditor(page)
  const standard = card.getByRole("button", { name: "Standard", exact: true })
  const plus = card.getByRole("button", { name: "Plus", exact: true })
  await expect(standard).toHaveAttribute("aria-pressed", "true")
  await expect(
    card.getByRole("group", { name: "Plus", exact: true }),
  ).toContainText("Different unit")
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await capture("catalog-selected")
  await plus.click()
  await expect(plus).toHaveAttribute("aria-pressed", "true")
  await expect(
    card.locator('[data-slot="model-rate-value"]:visible'),
  ).toHaveText(["750 credits", "4,500 credits", "75 credits"])
  await expect(
    card.getByRole("group", { name: "Standard", exact: true }),
  ).toContainText("Different unit")
  await card.getByTestId(models.modelExpandButton).click()
  await expect(card.getByRole("table")).toHaveCount(0)
  await expect(card).not.toContainText("No published price")
  await capture("catalog-switched")
  await page.setViewportSize({ width: 390, height: 844 })
  await standard.scrollIntoViewIfNeeded()
  await standard.click()
  await expect(standard).toHaveAttribute("aria-pressed", "true")
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await capture("catalog-narrow")
  await page.setViewportSize({ width: 1440, height: 1000 })
  await card.getByTestId(models.modelExpandButton).click()
  await openModelListEditor(page, "view")
  await page.getByRole("switch", { name: "Expand published groups" }).click()
  await closeModelListEditor(page)
  await expect(page.getByTestId(models.controlPanel)).toContainText("2 offers")
  await expect(card).toHaveCount(2)
  await expect(card.filter({ hasText: "Plus" })).toContainText("750 credits")
  await capture("catalog-expanded")
  await openModelListEditor(page, "view")
  await page.getByRole("switch", { name: "Expand published groups" }).click()
  await closeModelListEditor(page)
  await page.getByTestId(models.sourceSelector).click()
  await page.getByRole("option", { name: "All accounts", exact: true }).click()
  await expect(page.getByTestId(models.page)).toHaveAttribute(
    "data-model-source",
    "all",
  )
  await expect(card).toContainText("6,000 credits")
  await expect(
    card.getByRole("link", { name: /Public model catalog/ }),
  ).toHaveAttribute("href", origin + "/token/price")
  await expect(card.getByTestId(models.modelKeyDialogButton)).toHaveCount(0)
  await expect(card.getByTestId(models.verifyApiButton)).toHaveCount(0)
  await expect(card.getByTestId(models.verifyCliSupportButton)).toHaveCount(0)
  await capture("catalog-aggregate")
})

test("GPT-GOD reports a lost CDKey response as unconfirmed without a second submission", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const worker = await openSavedGptGod(context, page, extensionId)
  const code = "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"
  const writes: unknown[] = []
  await context.route(origin + "/api/user/cdkey/use", async (route) => {
    writes.push(route.request().postDataJSON())
    await route.abort("connectionreset")
  })
  await page.goto(origin + "/welfare")
  await sendRedemptionContextMenuTrigger(worker, {
    pageUrl: page.url(),
    selectionText: code,
  })
  const host = page.locator("all-api-hub-redemption-toast")
  await expect(host.getByRole("radio")).toHaveCount(1)
  expect(writes).toEqual([])
  await host
    .getByRole("button", { name: "Confirm redemption", exact: true })
    .click()
  await expect(
    host.getByText(/The redemption result is uncertain/),
  ).toBeVisible()
  await expect(host.getByText("Unconfirmed", { exact: true })).toBeVisible()
  await expect(
    host.getByRole("button", { name: "Retry", exact: true }),
  ).toHaveCount(0)
  expect(writes).toEqual([{ cdkey: code }])
  const captureTarget = host.locator("section").last()
  await captureVisualViews({
    page,
    extensionDir,
    ready: captureTarget,
    captureTarget: captureTarget,
    id: "cdkey-lost-response",
  })
})
