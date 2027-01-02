import type { BrowserContext, Route } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { TOKEN_PROVISIONING_TEST_IDS } from "~/features/TokenProvisioning/testIds"
import {
  encodeMidcodeCredentials,
  MIDCODE_BILLING_TYPES,
  MIDCODE_ENDPOINTS,
  MIDCODE_OFFICIAL_PRICE_STATUSES,
} from "~/services/apiService/midcode/constants"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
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
import { closeModelListEditor } from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/**
 * MidCode (FanAPI) contract fixture.
 *
 * MidCode is not a New API deployment: the console answers bare JSON objects on
 * `/api/user/*`, authenticates the whole account surface with either a console
 * JWT or an inference API key, and publishes prices only as rendered text.
 * These routes reproduce that wire contract so the extension's own onboarding,
 * catalog and key surfaces can be exercised without the live deployment.
 */
const SITE_ORIGIN = "https://midcode.cc"
const USER_ID = 404
const USERNAME = "limb"
const API_KEY = "a".repeat(64)
const OTHER_API_KEY = "b".repeat(64)
const CONSOLE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNH0.c2lnbmF0dXJl"

const channelRow = {
  id: 94,
  name: "gpt-5.6-sol",
  routing_model: "gpt-5.6-sol",
  model_provider: "OpenAI",
  type: "llm",
  protocol: "responses",
  billing_type: MIDCODE_BILLING_TYPES.Token,
  price_display: "¥4.2500 / 1M 输入 + ¥19.1250 / 1M 输出",
  gpt_context_pricing: true,
  group_prices: [
    {
      group_id: 2,
      group_code: "gpt-pro",
      group_name: "gpt-pro",
      price_display: "¥4.2500 / 1M 输入 + ¥19.1250 / 1M 输出",
      vip_prices: [],
      gpt_context_pricing: true,
    },
  ],
  icon_url: "",
  description: "GPT 5.6 Sol",
}

const groups = [
  {
    id: 2,
    code: "gpt-pro",
    name: "gpt-pro",
    model_provider: "OpenAI",
    model_provider_id: 1,
    official_discount_status: MIDCODE_OFFICIAL_PRICE_STATUSES.Available,
    official_discount_bps: 2500,
    description: "稳定线路，适合日常编码",
    model_count: 12,
    is_active: true,
  },
  {
    id: 6,
    code: "claude",
    name: "claude",
    model_provider: "Anthropic",
    model_provider_id: 2,
    official_discount_status: MIDCODE_OFFICIAL_PRICE_STATUSES.Inconsistent,
    model_count: 9,
    is_active: true,
  },
  {
    id: 8,
    code: "gpt-standard",
    name: "GPT 标准组",
    model_provider: "OpenAI",
    model_provider_id: 1,
    model_count: 18,
    is_active: true,
    official_discount_status: MIDCODE_OFFICIAL_PRICE_STATUSES.Available,
    official_discount_bps: 4000,
    description: "更多模型可用，可用作备用线路",
  },
  {
    id: 9,
    code: "gpt-legacy",
    name: "GPT 旧线路",
    model_provider: "OpenAI",
    model_provider_id: 1,
    model_count: 3,
    is_active: false,
    official_discount_status: "unavailable",
  },
]

type StubState = {
  /** Which API key authenticates the account surface. */
  apiKeys: Set<string>
  /** Whether the console JWT in `localStorage["token"]` is still accepted. */
  consoleSession: boolean
  channels: object[]
}

test.use({ isolatedProfile: true })

async function stubMidcodeRoutes(
  context: BrowserContext,
  state: StubState,
  seen: string[] = [],
) {
  const json = (route: Route, body: unknown, status = 200) =>
    route.fulfill({
      status,
      contentType: "application/json",
      body: JSON.stringify(body),
    })

  // Route order matters: Playwright checks the most recently added route
  // first, so the document routes must be registered before `/api/**` or they
  // would swallow the API calls they are meant to fall through to.
  //
  // The console page itself is the session origin for the extracted JWT.
  await context.route(`${SITE_ORIGIN}/**`, async (route) => {
    const url = new URL(route.request().url())
    if (url.pathname === "/favicon.ico")
      return route.fulfill({ status: 204, body: "" })
    return route.fulfill({
      status: 200,
      contentType: "text/html",
      body: `<!doctype html><html><head><title>MID CODE</title></head>
        <body><script>
          window.localStorage.setItem("token", ${JSON.stringify(CONSOLE_JWT)})
        </script>MidCode</body></html>`,
    })
  })

  await context.route(`${SITE_ORIGIN}/api/**`, async (route) => {
    const request = route.request()
    const endpoint = new URL(request.url()).pathname
    seen.push(`${request.method()} ${endpoint}`)
    if (endpoint === MIDCODE_ENDPOINTS.PublicSettings)
      return json(route, {
        settings: { site_name: "MID CODE", notice_content: "维护通知" },
      })
    if (endpoint === MIDCODE_ENDPOINTS.PublicChannels)
      return json(route, { channels: state.channels })
    const bearer = (request.headers().authorization || "").replace(
      "Bearer ",
      "",
    )
    const authorized =
      state.apiKeys.has(bearer) ||
      (state.consoleSession && bearer === CONSOLE_JWT)
    if (!authorized) return json(route, { error: "请先登录" }, 401)

    if (endpoint === MIDCODE_ENDPOINTS.Profile)
      return json(route, {
        id: USER_ID,
        username: USERNAME,
        email: "limb@example.invalid",
        role: "user",
        group: "",
      })
    if (endpoint === MIDCODE_ENDPOINTS.Channels)
      return json(route, { channels: state.channels })
    if (endpoint === MIDCODE_ENDPOINTS.Keys)
      return json(route, { api_keys: [] })
    if (endpoint === MIDCODE_ENDPOINTS.ModelGroups)
      return json(route, { groups })
    if (endpoint === MIDCODE_ENDPOINTS.Balance)
      return json(route, { balance_credits: 0, balance_cny: 0 })
    if (endpoint === MIDCODE_ENDPOINTS.Stats)
      return json(route, {
        today_consumed: 0,
        total_consumed: 0,
        daily_credits: [],
        daily_requests: [],
      })
    if (endpoint === MIDCODE_ENDPOINTS.TokenStats)
      return json(route, { items: [], total: 0, page: 1, page_size: 100 })
    if (endpoint === MIDCODE_ENDPOINTS.Invite)
      return json(route, { invite_code: "fixture-invite-code" })
    return json(route, { error: `unhandled ${endpoint}` }, 404)
  })
}

async function openAddAccountDialog(
  page: Parameters<typeof forceExtensionLanguage>[0],
) {
  await page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton).click()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  await expect(dialog).toBeVisible({ timeout: 30_000 })
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput)
    .fill(SITE_ORIGIN)
  return dialog
}

test("detects MidCode from a logged-in console session and persists the verified identity", async ({
  context,
  extensionId,
  page,
}) => {
  // Detection probes the console session and verifies identity, which needs
  // longer than the default per-test budget.
  test.setTimeout(180_000)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    warnOnDuplicateAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  await seedStoredAccounts(worker, [])
  const state: StubState = {
    apiKeys: new Set(),
    consoleSession: true,
    channels: [channelRow],
  }
  const seen: string[] = []
  await stubMidcodeRoutes(context, state, seen)

  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const dialog = await openAddAccountDialog(page)
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click()

  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
  ).toHaveAttribute("data-site-type", SITE_TYPES.MIDCODE, { timeout: 60_000 })
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.usernameInput),
  ).toHaveValue(USERNAME)
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveValue(String(USER_ID))
  // The console session half is shown and saved as a console-only bundle, so
  // the durable API key can be added later without losing the session.
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
  ).toHaveValue(`midcode-console:${CONSOLE_JWT}`)
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton),
  ).toBeEnabled()

  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput)
    .fill("MidCode fixture")
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton).click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  const accounts = await worker.evaluate(async () => {
    const raw = (await chrome.storage.local.get("site_accounts")).site_accounts
    const envelope = typeof raw === "string" ? JSON.parse(raw) : raw
    return envelope.accounts.filter(
      (account: { site_type: string }) => account.site_type === "midcode",
    )
  })
  expect(accounts).toHaveLength(1)
  expect(String(accounts[0].account_info.id)).toBe(String(USER_ID))
  expect(accounts[0].account_info.username).toBe(USERNAME)
  // The console JWT is stored as a console-only bundle, never as an API key.
  expect(accounts[0].account_info.access_token).toBe(
    `midcode-console:${CONSOLE_JWT}`,
  )
  await expect(
    page.getByTestId(getAccountManagementListItemTestId(accounts[0].id)),
  ).toBeVisible({ timeout: 30_000 })
  // Detection verified the identity against the console, not the page HTML.
  expect(seen).toContain(`GET ${MIDCODE_ENDPOINTS.Profile}`)
})

test("re-detects an expired console account and saves the new session", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  test.setTimeout(120_000)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  const expiredToken =
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNCwiZXhwIjoxfQ.ZXhwaXJlZA"
  const accountId = "midcode-session-recovery"
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: accountId,
      site_name: "MidCode expired session",
      site_url: SITE_ORIGIN,
      site_type: SITE_TYPES.MIDCODE,
      account_info: {
        id: String(USER_ID),
        username: USERNAME,
        access_token: `midcode-console:${expiredToken}`,
      },
    }),
  ])
  await stubMidcodeRoutes(context, {
    apiKeys: new Set(),
    consoleSession: true,
    channels: [channelRow],
  })
  const nativePage = await context.newPage()
  await nativePage.goto(`${SITE_ORIGIN}/dashboard`)
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
  const openEditor = async () => {
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  }
  await openEditor()
  const dialog = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
  const credential = dialog.getByTestId(
    ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput,
  )
  await expect(credential).toHaveValue(`midcode-console:${expiredToken}`)

  await dialog.getByRole("button", { name: "Re-detect", exact: true }).click()
  await expect(credential).toHaveValue(`midcode-console:${CONSOLE_JWT}`, {
    timeout: 60_000,
  })
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage),
  ).toBeHidden()
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveValue(String(USER_ID))
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden({ timeout: 60_000 })

  await openEditor()
  await expect(credential).toHaveValue(`midcode-console:${CONSOLE_JWT}`)
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await page.screenshot({
      path: testInfo.outputPath("recovered-console-session.png"),
      animations: "disabled",
    })
  await nativePage.close()
})

test("keeps the form and shows the MidCode credential guide when no session exists", async ({
  context,
  extensionId,
  page,
}) => {
  test.setTimeout(180_000)
  // The stubbed console rejects the stale session; that 401 is the input to
  // this branch, not an unexpected extension error.
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url === `${SITE_ORIGIN}/api/user/profile` &&
      /401/.test(message.text()),
  })
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  await seedStoredAccounts(worker, [])
  await stubMidcodeRoutes(context, {
    apiKeys: new Set(),
    consoleSession: false,
    channels: [channelRow],
  })

  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const dialog = await openAddAccountDialog(page)
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click()

  // Without a usable console session the completion step cannot verify the
  // identity, so the designed outcome is: site type recognized, a specific
  // failure message, and the MidCode credential guidance with identity validation.
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
  ).toHaveAttribute("data-site-type", SITE_TYPES.MIDCODE, { timeout: 90_000 })
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage),
  ).toBeVisible({ timeout: 90_000 })
  const guidance = dialog
    .getByRole("alert")
    .filter({ hasText: /Credential method/i })
  await expect(guidance.first()).toBeVisible()
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput),
  ).toHaveValue(SITE_ORIGIN)
  // The shared footer permits submission to reveal incomplete identity fields.
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton).click()
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput),
  ).toHaveAttribute("aria-invalid", "true")
  await expect(dialog).toBeVisible()
  // No account may be created by a failed detection.
  expect(
    await worker.evaluate(async () => {
      const raw = (await chrome.storage.local.get("site_accounts"))
        .site_accounts
      const envelope = typeof raw === "string" ? JSON.parse(raw) : raw
      return (envelope?.accounts ?? []).length
    }),
  ).toBe(0)
})

test("rejects a pasted credential the console does not accept", async ({
  context,
  extensionId,
  page,
}) => {
  test.setTimeout(180_000)
  // The stubbed console rejects every credential in this scenario; those 401
  // responses are the expected input, not unexpected extension errors.
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url === `${SITE_ORIGIN}/api/user/profile` &&
      /401/.test(message.text()),
  })
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    warnOnDuplicateAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  await seedStoredAccounts(worker, [])
  const state = {
    apiKeys: new Set([API_KEY]),
    consoleSession: false,
    channels: [channelRow],
  }
  await stubMidcodeRoutes(context, state)

  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const dialog = await openAddAccountDialog(page)
  // First detection has no console session, so the credential guidance opens;
  // pasting a key here is the documented recovery continuation.
  await dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click()
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage),
  ).toBeVisible({ timeout: 90_000 })
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput)
    .fill(OTHER_API_KEY)
  await dialog
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.userIdInput)
    .fill(String(USER_ID))
  // The signed-in console supplies live identity for completion. The pasted
  // API key still has to be verified against that account.
  state.consoleSession = true
  const nativePage = await context.newPage()
  await nativePage.goto(`${SITE_ORIGIN}/dashboard`)
  const [profileResponse] = await Promise.all([
    context.waitForEvent("response", {
      timeout: 30_000,
      predicate: async (response) =>
        response.url() === `${SITE_ORIGIN}${MIDCODE_ENDPOINTS.Profile}` &&
        (await response.request().headerValue("authorization")) ===
          `Bearer ${OTHER_API_KEY}`,
    }),
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton).click(),
  ])
  expect(profileResponse.status()).toBe(401)

  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectErrorMessage),
  ).toBeVisible({ timeout: 90_000 })
  await expect(
    dialog.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accessTokenInput),
  ).toHaveValue(OTHER_API_KEY)
  await expect(dialog).toBeVisible()
  expect(
    await worker.evaluate(async () => {
      const raw = (await chrome.storage.local.get("site_accounts"))
        .site_accounts
      const envelope = typeof raw === "string" ? JSON.parse(raw) : raw
      return (envelope?.accounts ?? []).length
    }),
  ).toBe(0)
})

test("renders native CNY prices and creates a recoverable key with ordered groups", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1100 })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "midcode-catalog",
      site_name: "MidCode catalog fixture",
      site_url: SITE_ORIGIN,
      site_type: SITE_TYPES.MIDCODE,
      account_info: {
        id: String(USER_ID),
        username: USERNAME,
        access_token: API_KEY,
      },
    }),
  ])
  await stubMidcodeRoutes(context, {
    apiKeys: new Set([API_KEY]),
    consoleSession: false,
    channels: [
      {
        ...channelRow,
        group_prices: [
          ...channelRow.group_prices.map((group) => ({
            ...group,
            price_display: `${group.price_display}\n缓存写入 ¥5.3125 + 缓存读取 ¥0.4250 / 1M`,
            vip_prices: [
              {
                name: "VIP 1",
                price_display:
                  "¥3.4000 / 1M 输入 + ¥15.3000 / 1M 输出\n缓存写入 ¥4.2500 + 缓存读取 ¥0.3400 / 1M",
              },
            ],
          })),
          {
            group_name: "gpt-standard",
            price_display:
              "¥5.1000 / 1M 输入 + ¥25.5000 / 1M 输出\n缓存写入 ¥6.3750 + 缓存读取 ¥0.5100 / 1M",
            vip_prices: [
              {
                name: "VIP 1",
                price_display:
                  "¥4.0800 / 1M 输入 + ¥20.4000 / 1M 输出\n缓存写入 ¥5.1000 + 缓存读取 ¥0.4080 / 1M",
              },
            ],
          },
          { group_name: "OpenCode 免费试用", price_display: "" },
        ],
      },
      {
        ...channelRow,
        name: "image-model",
        routing_model: "image-model",
        billing_type: MIDCODE_BILLING_TYPES.Image,
        gpt_context_pricing: false,
        price_display: "1k ¥0.1000 / 2k ¥0.2000 / 4k ¥0.4000 / 张",
        group_prices: [
          {
            group_name: "image-pro",
            price_display: "1k ¥0.1000 / 2k ¥0.2000 / 4k ¥0.4000 / 张",
          },
        ],
      },
    ],
  })

  await page.goto(
    `chrome-extension://${extensionId}/options.html#models?accountId=midcode-catalog`,
  )
  await waitForExtensionRoot(page)
  const root = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(root).toBeVisible({ timeout: 90_000 })
  await expect(root).toHaveAttribute(
    "data-model-source",
    "account:midcode-catalog",
    { timeout: 90_000 },
  )
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const search = page.getByRole("textbox", { name: "搜索模型" })
  await search.fill(channelRow.routing_model)
  await expect(display.locator("h3").first()).toBeVisible({ timeout: 90_000 })
  await expect(display).toContainText(channelRow.routing_model)
  await page.getByRole("button", { name: "视图", exact: true }).click()
  await page.getByRole("combobox", { name: "价格币种" }).click()
  await page.getByRole("option", { name: "人民币 (¥)" }).click()
  await closeModelListEditor(page)
  await expect(display).toContainText("¥4.25")
  await expect(display).not.toContainText("$4.25")
  await expect(display).toContainText("该渠道未公布价格")
  await expect(display).not.toContainText("This channel publishes no price")
  const referenceOffers = display.getByRole("button", { name: "查看 5 项报价" })
  await referenceOffers.click()
  const vipOffer = display
    .getByRole("listitem")
    .filter({ hasText: "gpt-pro · VIP 1" })
  await expect(vipOffer).toContainText("¥3.4")
  await expect(vipOffer).toContainText("计费条件不完整")
  const vipOfferDisclosureId =
    await referenceOffers.getAttribute("aria-controls")
  const referenceSource = page
    .locator(`[id="${vipOfferDisclosureId}"]`)
    .getByRole("link", { name: "查看定价来源" })
  await expect(referenceSource).toHaveAttribute(
    "href",
    "https://midcode.cc/models",
  )
  const details = display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await details.click()
  await expect(details).toHaveAttribute("aria-expanded", "true")
  await expect(vipOffer).toBeVisible()
  const sharedSource = display.getByRole("link", { name: "查看定价来源" })
  await expect(sharedSource).toHaveCount(1)
  await expect(sharedSource).toBeVisible()
  await expect(sharedSource).toHaveAttribute(
    "href",
    "https://midcode.cc/models",
  )
  await captureVisualViews({
    page,
    ready: vipOffer,
    captureTarget: display,
    id: "midcode-reference-token-offers",
    extensionDir,
  })
  await details.click()
  await expect(referenceSource).toBeVisible()
  await referenceOffers.click()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await page.screenshot({
      path: testInfo.outputPath("midcode-pricing-zh.png"),
      animations: "disabled",
    })
  await display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const priceTable = display.getByRole("table", { name: "分组价格" })
  await expect(priceTable).toContainText("gpt-pro")
  await expect(priceTable).toContainText("¥4.25")
  await expect(
    priceTable
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", {
          name: "gpt-pro · VIP 1",
          exact: true,
        }),
      })
      .getByRole("cell", { name: "¥0.3400", exact: true }),
  ).toBeVisible()
  await expect(
    priceTable
      .getByRole("row")
      .filter({
        has: page.getByRole("rowheader", {
          name: "gpt-standard · VIP 1",
          exact: true,
        }),
      })
      .getByRole("cell", { name: "¥0.4080", exact: true }),
  ).toBeVisible()
  await priceTable.scrollIntoViewIfNeeded()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await page.screenshot({
      path: testInfo.outputPath("midcode-pricing-details-zh.png"),
      animations: "disabled",
    })
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await priceTable.screenshot({
      path: testInfo.outputPath("midcode-group-prices-zh.png"),
      animations: "disabled",
    })

  await search.fill("image-model")
  await expect(
    display.getByRole("heading", { name: "image-model", exact: true }),
  ).toBeVisible()
  const imageOffers = display.getByRole("button", { name: "查看 1 项报价" })
  await imageOffers.click()
  const imageOffer = display
    .getByRole("listitem")
    .filter({ hasText: "image-pro" })
  await expect(imageOffer).toContainText("¥0.4")
  await expect(imageOffer).toContainText("4K")
  const imageOfferDisclosureId = await imageOffers.getAttribute("aria-controls")
  await expect(
    page
      .locator(`[id="${imageOfferDisclosureId}"]`)
      .getByRole("link", { name: "查看定价来源" }),
  ).toHaveAttribute("href", "https://midcode.cc/models")
  await captureVisualViews({
    page,
    ready: imageOffer,
    captureTarget: display,
    id: "midcode-reference-image-offer",
    extensionDir,
  })
  await imageOffers.click()
  await display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const imageTable = display.getByRole("table", { name: "分组价格" })
  await expect(imageTable).toContainText("image-pro · 4k")
  await expect(imageTable).toContainText("¥0.4000")
  await imageTable.scrollIntoViewIfNeeded()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await page.screenshot({
      path: testInfo.outputPath("midcode-image-prices-zh.png"),
      animations: "disabled",
    })
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await imageTable.screenshot({
      path: testInfo.outputPath("midcode-image-price-table-zh.png"),
      animations: "disabled",
    })

  // Key inventory stays reachable for the same account (empty state).
  await page.goto(
    `chrome-extension://${extensionId}/options.html#keys?accountId=midcode-catalog`,
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow),
  ).toHaveCount(0, { timeout: 60_000 })
  await expect(
    page
      .getByTestId(KEY_MANAGEMENT_TEST_IDS.emptyStateAddTokenButton)
      .or(page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
      .first(),
  ).toBeVisible({ timeout: 60_000 })
  await page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.emptyStateAddTokenButton)
    .or(page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
    .first()
    .click()
  const editor = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor)
  await editor.getByRole("tab", { name: /OpenAI/ }).click()
  await expect(editor).toContainText("12 个模型")
  await expect(editor).toContainText("官方价的 25%")
  await expect(
    editor.getByRole("checkbox", { name: "GPT 旧线路", exact: true }),
  ).toBeDisabled()
  const proChoice = editor.getByRole("checkbox", {
    name: "gpt-pro",
    exact: true,
  })
  await proChoice.focus()
  await page.keyboard.press("Space")
  await expect(proChoice).toBeChecked()
  await expect(proChoice).toBeFocused()
  await page.keyboard.press("Space")
  await expect(proChoice).not.toBeChecked()
  await expect(proChoice).toBeFocused()
  await proChoice.check()
  await editor.getByRole("tab", { name: /Anthropic/ }).click()
  await expect(editor).toContainText("折扣不一致")
  await editor.getByRole("checkbox", { name: "claude", exact: true }).check()
  await editor.getByRole("tab", { name: /OpenAI/ }).click()
  await expect(editor.getByRole("textbox", { name: "搜索分组" })).toHaveCount(0)
  await editor
    .getByRole("checkbox", { name: "GPT 标准组", exact: true })
    .check()
  const checkedGroups = editor.getByRole("checkbox", { checked: true })
  await expect(checkedGroups.first()).toHaveAttribute("aria-label", "gpt-pro")
  const moveStandardUp = editor.getByRole("button", {
    name: /GPT 标准组.*上移|上移.*GPT 标准组/,
  })
  await moveStandardUp.focus()
  await page.keyboard.press("Enter")
  await expect(checkedGroups.first()).toHaveAttribute(
    "aria-label",
    "GPT 标准组",
  )
  await editor
    .getByRole("button", {
      name: /GPT 标准组.*下移|下移.*GPT 标准组/,
    })
    .click()
  await expect(checkedGroups.first()).toHaveAttribute("aria-label", "gpt-pro")
  const handles = editor.getByRole("button", { name: "拖动排序", exact: true })
  const from = (await handles.first().boundingBox())!
  const to = (await handles.nth(1).boundingBox())!
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, {
    steps: 12,
  })
  await page.mouse.up()
  await expect(checkedGroups.first()).toHaveAttribute(
    "aria-label",
    "GPT 标准组",
  )
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-key-groups.png"),
      animations: "disabled",
    })
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    editor.getByRole("button", { name: "取消", exact: true }),
  ).toBeHidden()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-key-groups-narrow.png"),
      animations: "disabled",
    })
  await page.setViewportSize({ width: 1440, height: 1100 })
  let created: { name: string; group_ids: number[] } | undefined
  let disabledBinding = false
  await context.route(
    `${SITE_ORIGIN}${MIDCODE_ENDPOINTS.Keys}`,
    async (route) => {
      if (route.request().method() === "POST") {
        created = route.request().postDataJSON()
        return route.fulfill({
          status: 201,
          contentType: "application/json",
          body: JSON.stringify({ key: OTHER_API_KEY }),
        })
      }
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          api_keys: created
            ? [
                {
                  id: 512,
                  name: created.name,
                  raw_key: OTHER_API_KEY,
                  viewable: true,
                  is_active: true,
                  model_groups: created.group_ids.map((id, index) => ({
                    group_id: id,
                    priority: index + 1,
                    group: {
                      ...groups.find((group) => group.id === id),
                      ...(disabledBinding && id === 6
                        ? { model_provider_active: false }
                        : {}),
                    },
                  })),
                },
              ]
            : [],
        }),
      })
    },
  )
  await page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton)
    .click()
  const keyRow = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
  await expect(keyRow).toHaveCount(1)
  expect(created?.group_ids).toEqual([8, 6, 2])
  await expect(
    page.getByTestId(TOKEN_PROVISIONING_TEST_IDS.oneTimeKeyInput),
  ).toHaveCount(0)
  await keyRow.getByRole("button", { name: "显示密钥", exact: true }).click()
  await expect(keyRow).toContainText(OTHER_API_KEY)
  await context.route(
    `${SITE_ORIGIN}${MIDCODE_ENDPOINTS.Keys}/512/model-groups`,
    async (route) => {
      expect(route.request().method()).toBe("PUT")
      created!.group_ids = route.request().postDataJSON().group_ids
      return route.fulfill({ json: {} })
    },
  )
  await keyRow.getByRole("button", { name: "编辑密钥", exact: true }).click()
  await editor.getByRole("tab", { name: /OpenAI/ }).click()
  await expect(checkedGroups.first()).toHaveAttribute(
    "aria-label",
    "GPT 标准组",
  )
  await expect(editor).toContainText("官方价的 40%")
  await proChoice.focus()
  await page.keyboard.press("Space")
  await expect(proChoice).toBeFocused()
  await expect(proChoice).not.toBeChecked()
  await page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton)
    .click()
  await expect(editor).toBeHidden()
  expect(created?.group_ids).toEqual([8, 6])

  // Native edit constraints differ: disabled providers must be retained, but an
  // inactive group under an active provider must remain removable.
  disabledBinding = true
  created!.group_ids.push(9)
  await context.route(
    `${SITE_ORIGIN}${MIDCODE_ENDPOINTS.ModelGroups}`,
    (route) =>
      route.fulfill({
        json: { groups: groups.filter((group) => group.id !== 6) },
      }),
  )
  await page.reload()
  await keyRow.getByRole("button", { name: "编辑密钥", exact: true }).click()
  await editor.getByRole("tab", { name: /Anthropic/ }).click()
  const retained = editor.getByRole("checkbox", { name: "claude", exact: true })
  await expect(retained).toBeChecked()
  await expect(retained).toBeDisabled()
  await expect(editor).toContainText("已有绑定将保留")
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-key-groups-retained.png"),
      animations: "disabled",
    })
  await editor.getByRole("tab", { name: /OpenAI/ }).click()
  const retired = editor.getByRole("checkbox", {
    name: "GPT 旧线路",
    exact: true,
  })
  await expect(retired).toBeChecked()
  await retired.uncheck()
  await expect(retired).toBeDisabled()
  await expect(
    editor.getByRole("checkbox", { name: "GPT 标准组", exact: true }),
  ).toBeFocused()
  await page
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton)
    .click()
  await expect(editor).toBeHidden()
  expect(created?.group_ids).toEqual([8, 6])
  await keyRow.getByRole("button", { name: "编辑密钥", exact: true }).click()
  await editor.getByRole("tab", { name: /OpenAI/ }).click()
  await expect(
    editor.getByRole("checkbox", { name: "GPT 标准组", exact: true }),
  ).toBeChecked()
  await expect(
    editor.getByRole("checkbox", { name: "gpt-pro", exact: true }),
  ).not.toBeChecked()
  await expect(retired).not.toBeChecked()
  await page.reload()
  await keyRow.getByRole("button", { name: "显示密钥", exact: true }).click()
  await expect(keyRow).toContainText(OTHER_API_KEY)
})

test("adapts routing controls to single-provider catalog size", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1100 })
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "midcode-adaptive",
      site_name: "MidCode",
      site_url: SITE_ORIGIN,
      site_type: SITE_TYPES.MIDCODE,
      account_info: {
        id: String(USER_ID),
        username: USERNAME,
        access_token: API_KEY,
      },
    }),
  ])
  await stubMidcodeRoutes(context, {
    apiKeys: new Set([API_KEY]),
    consoleSession: false,
    channels: [],
  })
  const longDescription =
    "该分组提供适合日常编码的稳定线路。\n模型范围、上下文限制和可用功能会根据实际模型有所不同，请在模型价格页查看具体计费信息。选择多个同厂商分组后，可以调整调用顺序；优先线路不可用时会尝试后续分组。不同线路的模型覆盖和价格并不完全相同。"
  const smallCatalog = [
    groups[0]!,
    { ...groups[2]!, description: longDescription },
  ]
  let catalog = smallCatalog
  await context.route(
    `${SITE_ORIGIN}${MIDCODE_ENDPOINTS.ModelGroups}`,
    (route) => route.fulfill({ json: { groups: catalog } }),
  )
  const editor = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor)
  const openEditor = async () => {
    await page.goto(
      `chrome-extension://${extensionId}/options.html#keys?accountId=midcode-adaptive`,
    )
    await waitForExtensionRoot(page)
    await page
      .getByTestId(KEY_MANAGEMENT_TEST_IDS.emptyStateAddTokenButton)
      .or(page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton))
      .first()
      .click()
    await expect(
      editor.getByRole("checkbox", { name: "gpt-pro", exact: true }),
    ).toBeVisible()
  }
  await openEditor()
  await expect(editor.getByRole("tablist")).toHaveCount(0)
  await expect(editor.getByRole("textbox", { name: "搜索分组" })).toHaveCount(0)
  await expect(editor).toContainText("12 个模型")
  await expect(editor).toContainText("官方价的 40%")
  const standard = editor.getByRole("checkbox", {
    name: "GPT 标准组",
    exact: true,
  })
  await expect(editor.getByText(longDescription)).toHaveCount(0)
  const reveal = editor.getByRole("button", { name: "查看说明", exact: true })
  await reveal.focus()
  await page.keyboard.press("Enter")
  await expect(editor.getByText(longDescription)).toBeVisible()
  await expect(standard).not.toBeChecked()
  await editor.getByRole("button", { name: "收起说明", exact: true }).click()
  await standard.check()
  await expect(
    editor.getByRole("button", { name: "拖动排序", exact: true }),
  ).toHaveCount(0)
  await expect(editor.getByRole("button", { name: /上移|下移/ })).toHaveCount(0)
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-simple-groups.png"),
      animations: "disabled",
    })
  await page.setViewportSize({ width: 390, height: 844 })
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-simple-groups-narrow.png"),
      animations: "disabled",
    })
  await page.setViewportSize({ width: 1440, height: 1100 })
  await editor.getByRole("checkbox", { name: "gpt-pro", exact: true }).check()
  await expect(
    editor.getByRole("button", { name: "拖动排序", exact: true }),
  ).toHaveCount(2)
  await standard.uncheck()
  await expect(
    editor.getByRole("button", { name: "拖动排序", exact: true }),
  ).toHaveCount(0)

  catalog = [
    ...smallCatalog,
    ...Array.from({ length: 4 }, (_, index) => ({
      ...groups[0]!,
      id: 30 + index,
      code: `extra-${index}`,
      name: `额外线路 ${index + 1}`,
    })),
  ]
  await page.reload()
  await openEditor()
  const search = editor.getByRole("textbox", { name: "搜索分组" })
  await expect(search).toBeVisible()
  await expect(editor.getByRole("tablist")).toHaveCount(0)
  const pro = editor.getByRole("checkbox", { name: "gpt-pro", exact: true })
  await pro.check()
  await search.fill("标准")
  await expect(editor.getByRole("checkbox")).toHaveCount(2)
  await pro.focus()
  await page.keyboard.press("Space")
  await expect(search).toBeFocused()
  await search.clear()
  await expect(search).toBeFocused()
  await expect(editor.getByRole("checkbox")).toHaveCount(6)
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await editor.screenshot({
      path: testInfo.outputPath("midcode-searchable-groups.png"),
      animations: "disabled",
    })
})

test("renders native CNY usage and guards deletion of the MidCode account access key", async ({
  context,
  extensionId,
  page,
}, testInfo) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1440, height: 1000 })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "midcode-financial",
      site_name: "MidCode",
      site_url: SITE_ORIGIN,
      site_type: SITE_TYPES.MIDCODE,
      account_info: {
        id: String(USER_ID),
        username: USERNAME,
        access_token: encodeMidcodeCredentials({
          apiKey: API_KEY,
          consoleToken: CONSOLE_JWT,
        }),
      },
    }),
  ])
  const seen: string[] = []
  await stubMidcodeRoutes(
    context,
    {
      apiKeys: new Set([API_KEY]),
      consoleSession: false,
      channels: [],
    },
    seen,
  )
  await context.route(`${SITE_ORIGIN}${MIDCODE_ENDPOINTS.Keys}`, (route) =>
    route.fulfill({
      json: {
        api_keys: [
          {
            id: 511,
            name: "MidCode financial fixture",
            key_type: "low_price",
            key_prefix: "aaaaaaaaaaaa",
            raw_key: API_KEY,
            viewable: true,
            is_active: true,
            today_consumed: 1_000_001,
            total_consumed: 2_000_001,
            model_groups: [{ group_id: 6, priority: 1, group: groups[1] }],
            needs_group_binding: false,
          },
        ],
      },
    }),
  )
  await page.goto(
    `chrome-extension://${extensionId}/options.html#keys?accountId=midcode-financial`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
  await expect(row).toContainText("MidCode financial fixture")
  await expect(row).toContainText(/CNY\s*1\.000001/)
  await expect(row).toContainText(/CNY\s*2\.000001/)
  await expect(row).not.toContainText("usage (credits)")
  await page.evaluate(() => document.fonts.ready)
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await row.screenshot({
      path: testInfo.outputPath("midcode-native-key-cny.png"),
      animations: "disabled",
    })
  await row.getByRole("button", { name: /^Delete key$/i }).click()
  const dialog = page.getByRole("dialog")
  const confirm = dialog.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton,
  )
  await expect(
    dialog.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteCredentialWarning),
  ).toBeVisible()
  await expect(confirm).toBeDisabled()
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    await dialog.screenshot({
      path: testInfo.outputPath("midcode-access-key-delete-warning.png"),
      animations: "disabled",
    })
  await dialog
    .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteCredentialAcknowledge)
    .click()
  await expect(confirm).toBeEnabled()
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(seen.filter((request) => request.startsWith("DELETE "))).toEqual([])
})
