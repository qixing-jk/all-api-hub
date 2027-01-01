import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { SUB2API_PANEL_PROOF_REASONS } from "~/constants/sub2api"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { LITELLM_MODEL_PRICE_TABLE_URL } from "~/services/modelPricing/modelPriceTable"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const SUB2API_BASE_URL = "https://sub2api-model-pricing.example.invalid"
const ACCOUNT_ACCESS_TOKEN = "sub2api-account-management-token"
const MODEL_NAME = "gpt-4o-mini"

const runtimeKeys = [
  {
    id: 41,
    user_id: 17,
    key: "sk-sub2api-standard-key",
    status: 1,
    name: "Standard runtime key",
    group_id: 1,
    group: { name: "Standard" },
    created_time: 0,
    accessed_time: 0,
    expired_time: -1,
    remain_quota: 0,
    unlimited_quota: true,
    used_quota: 0,
  },
  {
    id: 42,
    user_id: 17,
    key: "sk-sub2api-unknown-key",
    status: 1,
    name: "Unmapped runtime key",
    group_id: 99,
    group: { name: "Legacy group" },
    created_time: 0,
    accessed_time: 0,
    expired_time: -1,
    remain_quota: 0,
    unlimited_quota: true,
    used_quota: 0,
  },
]

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page, {
    // Chromium reports the intentional proof rejection as a resource error.
    ignoreConsoleError: (message) =>
      message.location().url === `${SUB2API_BASE_URL}/api/v1/model-plaza` &&
      message.text().includes("status of 401 (Unauthorized)"),
  })
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, "en")
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "sub2api-model-pricing",
      site_name: "Sub2API Pricing Fixture",
      site_url: SUB2API_BASE_URL,
      site_type: SITE_TYPES.SUB2API,
      exchange_rate: 7,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "17",
        username: "pricing-user",
        access_token: ACCOUNT_ACCESS_TOKEN,
      },
    }),
  ])
})

async function openModels(page: Page, extensionId: string) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=sub2api-model-pricing#models`,
  )
  await waitForExtensionRoot(page)
}

function cardFor(page: Page, name: string) {
  return page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name, exact: true }),
  })
}

async function captureCard(
  page: Page,
  extensionDir: string,
  card: Locator,
  id: string,
) {
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await captureVisualViews({
    page,
    ready: card,
    captureTarget: card,
    id,
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })
}

async function expectGroupPrices(
  group: Locator,
  input: string,
  output: string,
  cacheWrite12h: string,
) {
  for (const [label, price] of [
    [/^Input$/, input],
    [/^Output$/, output],
    [/^12-hour cache write$/, cacheWrite12h],
  ] as const) {
    const meter = group.getByRole("term").filter({ hasText: label })
    await expect(
      meter.locator("+ dd").getByText(price, { exact: true }),
    ).toBeVisible()
  }
}

test("shows published Sub2API group quotes and converts their currency without a runtime key", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const tokenModel = {
    name: MODEL_NAME,
    pricing: {
      billing_mode: "token",
      input_price: 0.000001,
      output_price: 0.000002,
      cache_write_12h_price: 0.000004,
    },
  }
  const keyRequests: string[] = []
  await context.route(`${SUB2API_BASE_URL}/**`, async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname !== "/api/v1/model-plaza") {
      if (pathname.startsWith("/api/v1/keys") || pathname === "/v1/models")
        keyRequests.push(pathname)
      return route.fulfill({ status: 404 })
    }
    await route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          groups: [
            {
              id: 1,
              name: "Standard",
              rate_multiplier: 1.5,
              models: [tokenModel],
            },
            {
              id: 2,
              name: "VIP",
              rate_multiplier: 1,
              user_rate_multiplier: 0.5,
              models: [tokenModel],
            },
          ],
        },
      },
    })
  })
  await openModels(page, extensionId)
  const modelCard = cardFor(page, MODEL_NAME)
  await modelCard.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const quotes = modelCard.getByRole("listitem")
  const standard = quotes.filter({ hasText: "Standard" })
  const vip = quotes.filter({ hasText: "VIP" })
  await expectGroupPrices(standard, "$1.50/M", "$3.00/M", "$6.00/M")
  await expectGroupPrices(vip, "$0.5000/M", "$1.00/M", "$2.00/M")
  await expect(modelCard).not.toContainText("Estimated")
  await captureCard(page, extensionDir, modelCard, "sub2api-plaza-group-prices")

  await openModelListEditor(page, "view")
  const currency = page.getByRole("combobox", { name: "Price currency" })
  await expect(currency).toHaveText("Original")
  await page.getByRole("switch", { name: "Conversion reference" }).uncheck()
  await expect(modelCard).not.toContainText("¥")
  await currency.click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await expect(currency).toHaveText("CNY (¥)")
  await closeModelListEditor(page)
  await expectGroupPrices(standard, "¥10.50/M", "¥21.00/M", "¥42.00/M")
  await expectGroupPrices(vip, "¥3.50/M", "¥7.00/M", "¥14.00/M")
  await captureCard(
    page,
    extensionDir,
    modelCard,
    "sub2api-plaza-group-prices-cny",
  )
  expect(keyRequests).toEqual([])
})

test("applies independent image rates to Sub2API plaza quotes and avoids complete prices for unsupported tiers", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  await context.route(
    `${SUB2API_BASE_URL}/api/v1/model-plaza`,
    async (route) => {
      await route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: {
            groups: [
              {
                id: 2,
                name: "VIP",
                rate_multiplier: 0.5,
                image_rate_independent: true,
                image_rate_multiplier: 0.8,
                models: ["image-size", "partial-image"].map((name) => ({
                  name,
                  pricing: {
                    billing_mode: "image",
                    intervals: [
                      {
                        tier_label: "1K",
                        min_tokens: 0,
                        per_request_price: 0.1,
                      },
                      {
                        tier_label: "2K",
                        min_tokens: 0,
                        per_request_price: 0.2,
                      },
                      ...(name === "partial-image"
                        ? [
                            {
                              tier_label: "8K",
                              min_tokens: 0,
                              per_request_price: 0.3,
                            },
                          ]
                        : []),
                    ],
                  },
                })),
              },
            ],
          },
        },
      })
    },
  )
  await openModels(page, extensionId)
  const image = cardFor(page, "image-size")
  await image.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  // The plaza labels the candidate group. The actual tier amounts must
  // use the independent 0.8 image rate, not the group's 0.5 token rate.
  await expect(image).toContainText("VIP")
  await expect(image).toContainText("Image · From")
  await expect(image).not.toContainText("Base rates")
  await expect(image.getByRole("combobox")).toHaveCount(0)
  await expect(
    image.getByRole("group", { name: "Image size: 1K", exact: true }),
  ).toContainText("$0.0800")
  await expect(
    image.getByRole("group", { name: "Image size: 2K", exact: true }),
  ).toContainText("$0.1600")
  await captureCard(page, extensionDir, image, "sub2api-vip-independent-image")
  // The expanded image rates and conversion references can push the final
  // model outside the virtual list's rendered range.
  await page.locator("html").evaluate((element) => {
    element.scrollTop = element.scrollHeight
  })
  const partial = cardFor(page, "partial-image")
  // A plaza offer needs a complete plan. The unsupported 8K tier makes
  // this model discoverable without publishing a misleading starting price.
  await expect(partial).toContainText("VIP")
  await expect(partial).toContainText(
    "Pricing data has not been retrieved yet.",
  )
  await expect(partial).not.toContainText(/Image · From|8K|\$|¥/)
  await expect(
    partial.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await captureCard(page, extensionDir, partial, "sub2api-vip-partial-image")
})

for (const selected of runtimeKeys) {
  test(`shows key-scoped pricing availability for ${selected.name} after plaza failure`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    let plazaReads = 0
    let plazaState: "unavailable" | "invalid-proof" | "recovered" =
      "unavailable"
    const authorizations: string[] = []
    await context.route(LITELLM_MODEL_PRICE_TABLE_URL, (route) =>
      route.fulfill({
        json: {
          [MODEL_NAME]: {
            input_cost_per_token: 0.000001,
            output_cost_per_token: 0.000002,
          },
        },
      }),
    )
    await context.route(`${SUB2API_BASE_URL}/**`, async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.pathname === "/api/v1/model-plaza") {
        plazaReads++
        if (plazaState === "recovered")
          return route.fulfill({
            json: {
              code: 0,
              message: "ok",
              data: {
                groups: [
                  {
                    id: 1,
                    name: "Standard",
                    models: [{ name: "recovered-model" }],
                  },
                ],
              },
            },
          })
        if (plazaState === "invalid-proof")
          return route.fulfill({
            status: 401,
            json: {
              code: 401,
              message: "Invalid browser request proof",
              reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
            },
          })
        return route.fulfill({ json: { code: 503, message: "Unavailable" } })
      }
      if (url.pathname === "/v1/models") {
        authorizations.push(request.headers().authorization ?? "")
        return route.fulfill({ json: { data: [{ id: MODEL_NAME }] } })
      }
      if (url.pathname === "/api/v1/channels/available") {
        return route.fulfill({ json: { code: 0, message: "ok", data: [] } })
      }
      if (url.pathname === "/api/v1/groups/available") {
        return route.fulfill({
          json: {
            code: 0,
            message: "ok",
            data: [
              { id: 1, name: "Standard", rate_multiplier: 2 },
              { id: 2, name: "VIP", rate_multiplier: 0.5 },
            ],
          },
        })
      }
      if (url.pathname === "/api/v1/groups/rates") {
        return route.fulfill({
          json: { code: 0, message: "ok", data: { "1": 1.5 } },
        })
      }
      if (url.pathname === "/api/v1/keys") {
        await route.fulfill({
          json: {
            code: 0,
            message: "ok",
            data: {
              items: runtimeKeys,
              page: 1,
              pages: 1,
              total: runtimeKeys.length,
            },
          },
        })
        return
      }

      const keyDetail = url.pathname.match(/^\/api\/v1\/keys\/(\d+)$/u)
      if (keyDetail) {
        const key = runtimeKeys.find((item) => item.id === Number(keyDetail[1]))
        await route.fulfill({
          json: { code: 0, message: "ok", data: key ?? null },
        })
        return
      }

      await route.fulfill({ status: 404 })
    })
    await openModels(page, extensionId)
    const loadWithKey = page.getByRole("button", {
      name: "Load with selected key",
    })

    await expect(loadWithKey).toBeDisabled()
    const keyCard = page.getByRole("button", {
      name: new RegExp(selected.name),
    })
    await expect(keyCard).toContainText("Group " + selected.group_id)
    await expect(keyCard).not.toContainText(selected.key)
    await captureVisualViews({
      page,
      extensionDir,
      ready: keyCard,
      id: `sub2api-key-choice-${selected.id}`,
    })
    await expect(
      page.getByText(/without pricing|No pricing|Key group pricing included/i),
    ).toHaveCount(0)
    await keyCard.click()
    await expect(keyCard).toHaveAttribute("aria-pressed", "true")
    const toggle = page.getByRole("button", { name: /Key fallback/ })
    await toggle.click()
    await expect(loadWithKey).toHaveCount(0)
    await toggle.click()
    await expect(keyCard).toHaveAttribute("aria-pressed", "true")
    const beforeRecovery = plazaReads
    expect(beforeRecovery).toBeGreaterThan(0)
    expect(authorizations).toEqual([])
    await loadWithKey.click()
    const modelCard = cardFor(page, MODEL_NAME)
    const checkPricing = async (key: typeof selected) => {
      await expect(modelCard).toContainText(key.name)
      await expect(
        modelCard.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
      ).toBeEnabled()
      expect(plazaReads).toBe(beforeRecovery)
      await openModelListEditor(page, "view")
      const currency = page.getByRole("combobox", { name: "Price currency" })
      if (key.group_id === 1) {
        await expect(
          page.getByText("Key group pricing included", { exact: true }),
        ).toBeVisible()
        await expect(modelCard).toContainText("$1.50/M")
        await expect(modelCard).toContainText("$3.00/M")
        await expect(modelCard).toContainText("Estimated")
        await expect(modelCard).not.toContainText("VIP")
        await expect(currency).toBeVisible()
      } else {
        await expect(
          page.getByText("Discovery and verification only · No pricing", {
            exact: true,
          }),
        ).toBeVisible()
        await expect(modelCard).not.toContainText(/Estimated|\$|¥/)
        await expect(currency).toHaveCount(0)
        await expect(
          modelCard.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
        ).toHaveCount(0)
        await expect(
          modelCard.getByTestId("model-list-model-details"),
        ).toHaveCount(0)
      }
      await closeModelListEditor(page)
    }
    await expect(modelCard).toContainText(selected.name)
    await captureVisualViews({
      page,
      extensionDir,
      ready: modelCard,
      id: `sub2api-key-catalog-${selected.id}`,
    })
    await checkPricing(selected)
    if (selected.group_id === 1) {
      // Key-rate rows identify the group by ID even when the editor displays a name.
      await modelCard
        .getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialogButton)
        .click()
      const dialog = page.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog)
      await expect(
        dialog.getByRole("combobox", { name: "Compatible key" }),
      ).toContainText(selected.name)
      await dialog
        .getByTestId(MODEL_LIST_TEST_IDS.createCustomKeyButton)
        .click()
      const editor = page.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditor)
      await expect(
        editor.getByRole("combobox", { name: /Group/ }),
      ).toContainText("Standard")
      await expect(
        editor.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
      ).toBeEnabled()
      await editor.getByRole("button", { name: "Cancel" }).click()
      await expect(editor).toHaveCount(0)
      await page.keyboard.press("Escape")
      await expect(dialog).toHaveCount(0)
    }
    expect(authorizations).toEqual([`Bearer ${selected.key}`])
    await captureCard(
      page,
      extensionDir,
      modelCard,
      `sub2api-fallback-key-${selected.id}`,
    )
    const other = runtimeKeys.find((key) => key.id !== selected.id)!
    await page.getByRole("combobox", { name: "Switch key" }).click()
    await page.getByRole("option", { name: new RegExp(other.name) }).click()
    await checkPricing(other)
    expect(authorizations).toEqual([
      `Bearer ${selected.key}`,
      `Bearer ${other.key}`,
    ])
    expect(plazaReads).toBe(beforeRecovery)
    if (selected.group_id === 1) plazaState = "invalid-proof"
    await page.getByRole("button", { name: /Model plaza.*Retry/ }).click()
    await expect.poll(() => plazaReads).toBeGreaterThan(beforeRecovery)
    await expect(
      page.getByRole("button", { name: /Model plaza.*Retry/ }),
    ).toBeEnabled()
    await expect(modelCard).toContainText(other.name)
    if (plazaState === "invalid-proof") {
      const configure = page.getByRole("button", {
        name: "Configure account login",
      })
      await expect(configure).toBeVisible()
      const picker = page.getByRole("combobox", { name: "Switch key" })
      await expect(picker).toBeEnabled()
      await expect(picker).toContainText(other.name)
      await captureVisualViews({
        page,
        extensionDir,
        ready: configure,
        id: "sub2api-key-after-proof-rejection",
      })
      await picker.click()
      await page
        .getByRole("option", { name: new RegExp(selected.name) })
        .click()
      await expect(modelCard).toContainText(selected.name)
      expect(authorizations.at(-1)).toBe(`Bearer ${selected.key}`)
      await expect(configure).toBeVisible()
      const feedback = page.getByRole("button", {
        name: "Report site compatibility issue",
      })
      await expect(feedback).toBeVisible()

      plazaState = "recovered"
      await page.getByRole("button", { name: /Model plaza.*Retry/ }).click()
      await expect(cardFor(page, "recovered-model")).toBeVisible()
      await expect(configure).toHaveCount(0)
      await expect(feedback).toHaveCount(0)
      await expect(picker).toHaveCount(0)
    }
  })
}
