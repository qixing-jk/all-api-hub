import type { Locator, Page, Route } from "@playwright/test"

import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "~/features/TokenProvisioning/testIds"
import {
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_REQUEST_OUTCOMES,
} from "~/services/apiService/refable/constants"
import { REQUEST_HISTORY_SAMPLE_LIMIT } from "~/types/requestHistory"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { runAccountAutoDetectScenario } from "~~/e2e/scenarios/accountAutoDetect"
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
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { waitForSavedAccount } from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { testModelCatalogFlow } from "~~/scripts/flows/model-catalog.mjs"
import {
  openNativeKeyEditor,
  submitNativeKeyEditor,
} from "~~/scripts/flows/native-key-editor.mjs"

type NativeKey = {
  id: number
  name: string
  key_prefix: string
  status: number
  group_id: number
  group_name: string
  group_multiplier: number
  group_billing_mode: string
  models: string[]
  quota_limit: number | null
  used_amount: string
  rpm_limit: number
  concurrency_limit: number
  ip_whitelist: string[]
  expires_at: string | null
  last_used_at: null
  created_at: string
}

/** Stateful native API fixture; all account/key setup still goes through the UI. */
function createConsoleFixture() {
  let key: NativeKey | undefined
  const writes: { method: string; body: Record<string, unknown> }[] = []
  const reads: Record<string, unknown> = {
    "/api/public/config": { currency: { cnyRate: 6.7 } },
    "/api/auth/refresh": { access_token: "review-access" },
    "/api/auth/me": {
      id: 424242,
      uuid: "fixture-review",
      email: "fixture@example.com",
      username: "review fixture",
      balance: "12.5",
      used_amount: "0",
      status: 1,
    },
    "/api/usage/logs": {
      list: [],
      total: 0,
      page: 1,
      size: 1,
      summary: { requests: 0, cost: 0 },
    },
    "/api/checkin/status": { enabled: false, checked_in_today: false },
    "/api/models/available": {
      list: [
        {
          name: "claude-opus-4.6",
          display_name: "Claude Opus 4.6",
          provider_type: "anthropic",
          input_price: 5,
          output_price: 25,
          cache_price: 0.5,
          cache_write_price: 6.25,
          per_request_price: 0.00746,
          context_length: 1000000,
          max_output: 128000,
        },
      ],
      count: 1,
    },
    "/api/keys/options": {
      models: [
        { name: "gpt-4o", display_name: "GPT-4o", provider_type: "openai" },
        {
          name: "claude-sonnet-4",
          display_name: "Claude Sonnet 4",
          provider_type: "anthropic",
        },
      ],
      groups: [
        {
          id: 43,
          name: "Standard token group",
          rate_multiplier: 1,
          billing_mode: REFABLE_GROUP_BILLING_MODES.Token,
          description: "High concurrency, all supported models",
          recent: Array.from(
            { length: REQUEST_HISTORY_SAMPLE_LIMIT },
            (_, index) => ({
              k:
                index === 10
                  ? REFABLE_REQUEST_OUTCOMES.CallerError
                  : index === 35
                    ? REFABLE_REQUEST_OUTCOMES.UpstreamError
                    : REFABLE_REQUEST_OUTCOMES.Success,
            }),
          ),
        },
        {
          id: 44,
          name: "Per request group",
          rate_multiplier: 1,
          billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
          description: "Stable per-request pricing for Claude models",
          per_call: { min: 0.00896, max: 0.01194, total: 2, unpriced: 0 },
          recent: [
            { k: REFABLE_REQUEST_OUTCOMES.Success },
            { k: REFABLE_REQUEST_OUTCOMES.UpstreamError },
            { k: REFABLE_REQUEST_OUTCOMES.Success },
            { k: REFABLE_REQUEST_OUTCOMES.CallerError },
            { k: REFABLE_REQUEST_OUTCOMES.Success },
          ],
        },
      ],
      models_by_group: {
        "43": ["gpt-4o", "claude-sonnet-4"],
        "44": ["claude-sonnet-4"],
      },
    },
  }
  const route = async (route: Route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    if (!pathname.startsWith("/api/"))
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Refable AI</title><h1>Refable</h1>",
      })
    const reply = (data: unknown) =>
      route.fulfill({ json: { code: 1, message: "ok", data } })
    if (pathname === "/api/keys" && request.method() === "GET")
      return reply({
        list: key ? [key] : [],
        total: key ? 1 : 0,
        page: 1,
        size: 50,
      })
    if (pathname === "/api/keys" && request.method() === "POST") {
      const body = request.postDataJSON()
      writes.push({ method: "POST", body })
      key = {
        ...body,
        id: 71,
        key_prefix: "sk-fixture…",
        status: 1,
        group_name: "Per request group",
        group_multiplier: 1,
        group_billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
        used_amount: "0",
        ip_whitelist: body.ip_whitelist.split(","),
        last_used_at: null,
        created_at: "2026-11-27T12:00:00Z",
      }
      return reply({ ...key, raw_key: "sk-refable-fixture-create-only" })
    }
    if (pathname === "/api/keys/71" && key) {
      const method = request.method()
      if (method === "PUT") {
        const body = request.postDataJSON()
        writes.push({ method, body })
        key = {
          ...key,
          ...body,
          ...(body.ip_whitelist !== undefined
            ? { ip_whitelist: body.ip_whitelist.split(",") }
            : {}),
        }
        return reply(key)
      }
      if (method === "DELETE") {
        writes.push({ method, body: {} })
        key = undefined
        return route.fulfill({
          json: { code: 1, message: "删除成功", result_key: "deleted" },
        })
      }
    }
    if (pathname in reads) return reply(reads[pathname])
    return route.fulfill({
      status: 404,
      json: { code: 0, message: "Unhandled fixture request", data: null },
    })
  }
  return { route, readKey: () => structuredClone(key), writes }
}

/** Choose an offered native single-select option through the real control. */
async function chooseOption(page: Page, control: Locator, name: string) {
  await control.click()
  await page
    .getByRole("option")
    .filter({ has: page.getByText(name, { exact: true }) })
    .click()
}

test("Refable native key lifecycle preserves nondefault fields and one-time secrets", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  test.setTimeout(180_000)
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
  await page.setViewportSize({ width: 1440, height: 1100 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])
  await context.addCookies([
    {
      name: "tg_refable_refresh",
      value: "review-fixture",
      url: origin,
      sameSite: "Lax",
      secure: true,
      httpOnly: true,
    },
  ])
  const api = createConsoleFixture()
  await context.route(`${origin}/**`, api.route)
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
    prepareDetectableSite: async () => {},
  })
  const capture = (id: string, target: Locator) =>
    captureVisualViews({
      page,
      ready: target,
      captureTarget: target,
      id,
      extensionDir,
    })
  try {
    const saved = await waitForSavedAccount({
      serviceWorker: worker,
      siteType: "refable",
      baseUrl: origin,
      predicate: () => true,
    })
    await page.goto(
      `chrome-extension://${extensionId}/options.html?accountId=${saved.id}#keys`,
    )
    const editor = await openNativeKeyEditor(page, {
      trigger: page.getByTestId(keys.addTokenButton),
      readyField: page.locator("#resource-editor-name"),
    })
    await editor
      .locator("#resource-editor-name")
      .fill("Refable lifecycle fixture")
    const group = editor.locator("#resource-editor-groupId")
    await expect(group).toBeEnabled()
    await group.click()
    await expect(page.getByRole("option")).toHaveCount(2)
    await expect(
      page.getByText("Standard token group", { exact: true }),
    ).toBeVisible()
    await capture("refable-key-groups-open", editor)
    const tokenOption = page
      .getByRole("option")
      .filter({ hasText: "Standard token group" })
    const callOption = page
      .getByRole("option")
      .filter({ hasText: "Per request group" })
    await expect(tokenOption).toContainText("High concurrency")
    await expect(tokenOption.getByRole("img")).toHaveAccessibleName(
      "Recent requests (oldest to newest). Total: 60. Success: 58. Caller error: 1. Upstream failure: 1. Unknown: 0.",
    )
    await expect(callOption).toContainText("$0.00896–$0.01194")
    await expect(callOption.getByRole("img")).toHaveAccessibleName(
      "Recent requests (oldest to newest). Total: 5. Success: 3. Caller error: 1. Upstream failure: 1. Unknown: 0.",
    )
    await capture("refable-group-choices", page.getByRole("listbox"))
    await page.keyboard.press("Escape")
    await page.evaluate(() => document.documentElement.classList.add("dark"))
    await group.click()
    await capture("refable-group-choices-dark", page.getByRole("listbox"))
    await page.keyboard.press("Escape")
    await page.evaluate(() => document.documentElement.classList.remove("dark"))
    await page.setViewportSize({ width: 390, height: 844 })
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    await group.click()
    await expect(callOption).toBeVisible()
    await expect
      .poll(async () => (await page.getByRole("listbox").boundingBox())?.width)
      .toBeLessThan(390)
    await capture("refable-group-choices-narrow", page.getByRole("listbox"))
    await page.keyboard.press("Escape")
    await page.setViewportSize({ width: 1440, height: 1100 })
    await page.evaluate(
      () =>
        new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
    await group.click()
    await page
      .getByRole("option")
      .filter({ has: page.getByText("Per request group", { exact: true }) })
      .click()
    await editor.locator("#resource-editor-unlimited").click()
    await editor.locator("#resource-editor-quotaLimitUsd").fill("12.34")
    await editor.locator("#resource-editor-rpmLimit").fill("37")
    await editor.locator("#resource-editor-concurrencyLimit").fill("3")
    const models = editor.getByRole("combobox", { name: "Allowed models" })
    await models.click()
    await expect(page.getByRole("option", { name: /GPT-4o/ })).toHaveCount(0)
    await page.getByRole("option", { name: /Claude Sonnet 4/ }).click()
    await page.keyboard.press("Escape")
    await editor
      .locator("#resource-editor-ipWhitelist")
      .fill("203.0.113.8\n198.51.100.0/24")
    await chooseOption(
      page,
      editor.locator("#resource-editor-expiresAt"),
      "In 7 days",
    )
    await capture("refable-key-create-filled", editor)
    const beforeCreate = Date.now()
    await submitNativeKeyEditor(page)
    const secret = page.getByTestId(provisioning.oneTimeKeyInput)
    await expect(secret).toHaveValue("sk-refable-fixture-create-only")
    await capture(
      "refable-key-one-time-secret",
      page.getByRole("dialog").filter({ has: secret }),
    )
    const created = api.readKey()!
    expect(created).toMatchObject({
      name: "Refable lifecycle fixture",
      group_id: 44,
      models: ["claude-sonnet-4"],
      quota_limit: 12.34,
      rpm_limit: 37,
      concurrency_limit: 3,
      ip_whitelist: ["203.0.113.8", "198.51.100.0/24"],
      status: 1,
    })
    const expiresAt = Date.parse(created.expires_at!)
    expect(expiresAt).toBeGreaterThanOrEqual(beforeCreate + 7 * 86400_000)
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + 7 * 86400_000)
    await page.getByTestId(provisioning.oneTimeKeyCloseButton).click()
    const discard = page.getByTestId(provisioning.oneTimeKeyConfirmCloseButton)
    if (await discard.isVisible()) await discard.click()
    await expect(secret).toBeHidden()

    const nativeRow = page.locator(
      `[data-testid="${keys.nativeKeyRow}"][data-resource-id="71"]`,
    )
    await expect(nativeRow).toBeVisible()
    await openNativeKeyEditor(page, {
      trigger: nativeRow.getByRole("button", { name: /edit/i }),
      readyField: page.locator("#resource-editor-name"),
    })
    await editor
      .locator("#resource-editor-name")
      .fill("Refable renamed fixture")
    await submitNativeKeyEditor(page)
    expect(api.writes.at(-1)).toEqual({
      method: "PUT",
      body: { name: "Refable renamed fixture" },
    })
    expect(api.readKey()).toEqual({
      ...created,
      name: "Refable renamed fixture",
    })
    await openNativeKeyEditor(page, {
      trigger: nativeRow.getByRole("button", { name: /edit/i }),
      readyField: page.locator("#resource-editor-name"),
    })
    await expect(editor.locator("#resource-editor-name")).toHaveValue(
      "Refable renamed fixture",
    )
    await expect(group).toContainText("Per request group")
    await expect(editor.locator("#resource-editor-quotaLimitUsd")).toHaveValue(
      "12.34",
    )
    const lifecycle = editor.getByRole("group", {
      name: "Lifecycle",
      exact: true,
    })
    await expect(
      lifecycle.getByRole("combobox", { name: "Expiration Time" }),
    ).toBeVisible()
    await expect(
      lifecycle.getByRole("switch", { name: "Enabled" }),
    ).toBeVisible()
    await expect(
      editor.getByText("Expiration Time", { exact: true }),
    ).toHaveCount(1)
    await capture("refable-key-lifecycle", lifecycle)
    await capture("refable-key-reopened", editor)
    await editor
      .locator("#resource-editor-ipWhitelist")
      .scrollIntoViewIfNeeded()
    await capture("refable-key-reopened-restrictions", editor)
    await page.keyboard.press("Escape")
    await expect(editor).toBeHidden()

    for (const status of [2, 1]) {
      await openNativeKeyEditor(page, {
        trigger: nativeRow.getByRole("button", { name: /edit/i }),
        readyField: page.locator("#resource-editor-name"),
      })
      const enabled = editor.locator("#resource-editor-enabled")
      await enabled.click()
      await expect(enabled).toHaveAttribute(
        "aria-checked",
        String(status === 1),
      )
      await submitNativeKeyEditor(page)
      expect(api.writes.at(-1)).toEqual({ method: "PUT", body: { status } })
      expect(api.readKey()).toEqual({
        ...created,
        name: "Refable renamed fixture",
        status,
      })
      await expect(nativeRow).toContainText(
        status === 2 ? "Disabled" : "Enabled",
      )
      if (status === 2) await capture("refable-key-disabled", nativeRow)
    }
    await openNativeKeyEditor(page, {
      trigger: nativeRow.getByRole("button", { name: /edit/i }),
      readyField: page.locator("#resource-editor-name"),
    })
    await chooseOption(page, group, "Standard token group")
    await expect(
      editor.getByText("Claude Sonnet 4", { exact: true }),
    ).toBeVisible()
    await capture("refable-key-group-change-preserves-model", editor)
    await submitNativeKeyEditor(page)
    expect(api.writes.at(-1)).toEqual({ method: "PUT", body: { group_id: 43 } })
    expect(api.readKey()?.models).toEqual(["claude-sonnet-4"])
    await nativeRow.getByRole("button", { name: /delete/i }).click()
    const acknowledge = page.getByTestId(keys.nativeDeleteCredentialAcknowledge)
    if (await acknowledge.isVisible()) await acknowledge.click()
    await page.getByTestId(keys.nativeDeleteConfirmButton).click()
    await expect(nativeRow).toHaveCount(0)
    expect(api.readKey()).toBeUndefined()
    expect(api.writes.map((write) => write.method)).toEqual([
      "POST",
      "PUT",
      "PUT",
      "PUT",
      "PUT",
      "DELETE",
    ])
    await testModelCatalogFlow({
      page,
      extensionId,
      accountId: saved.id,
      accountName: "Refable fixture",
    })
    const catalog = page.getByTestId("model-list-display")
    await expect(catalog).toContainText("claude-opus-4.6")
    await expect(catalog).toContainText("Request price")
    await expect(catalog).toContainText("0.00746")
    await capture("refable-model-token-and-request-prices", catalog)
    await openModelListEditor(page, "view")
    const currency = page.getByRole("combobox", { name: "Price currency" })
    await currency.click()
    await page.getByRole("option", { name: "CNY (¥)" }).click()
    await expect(currency).toHaveText("CNY (¥)")
    await closeModelListEditor(page)
    await expect(catalog).toContainText("33.5")
    await expect(catalog).toContainText("167.5")
    await capture("refable-model-cny-prices", catalog)
  } finally {
    await fixture.cleanup()
  }
})
