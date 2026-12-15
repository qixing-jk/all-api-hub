import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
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
  {
    id: 43,
    user_id: 17,
    key: "sk-sub2api-vip-key",
    status: 1,
    name: "VIP runtime key",
    group_id: 2,
    group: { name: "VIP" },
    created_time: 0,
    accessed_time: 0,
    expired_time: -1,
    remain_quota: 0,
    unlimited_quota: true,
    used_quota: 0,
  },
]

test("shows estimated Sub2API prices for resolved and unknown key groups", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "sub2api-model-pricing",
      site_name: "Sub2API Pricing Fixture",
      site_url: SUB2API_BASE_URL,
      site_type: SITE_TYPES.SUB2API,
      authType: AuthTypeEnum.AccessToken,
      account_info: {
        id: "17",
        username: "pricing-user",
        access_token: ACCOUNT_ACCESS_TOKEN,
      },
    }),
  ])

  await context.route(`${SUB2API_BASE_URL}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const authorization = request.headers().authorization
    if (url.pathname === "/v1/models") {
      if (authorization === `Bearer ${ACCOUNT_ACCESS_TOKEN}`) {
        await route.fulfill({ status: 401, json: { message: "invalid key" } })
      } else {
        const data = [{ id: MODEL_NAME }]
        if (authorization === `Bearer ${runtimeKeys[2]!.key}`)
          data.push({ id: "image-size" }, { id: "partial-image" })
        await route.fulfill({ json: { data } })
      }
      return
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

    if (url.pathname === "/api/v1/groups/available") {
      await route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: [
            { id: 1, name: "Standard", rate_multiplier: 1.5 },
            { id: 2, name: "VIP", rate_multiplier: 0.5 },
          ],
        },
      })
      return
    }

    if (url.pathname === "/api/v1/groups/rates") {
      await route.fulfill({
        json: { code: 0, message: "ok", data: { "1": 1.5, "2": 0.5 } },
      })
      return
    }

    if (url.pathname === "/api/v1/model-plaza") {
      await route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: {
            groups: [
              {
                id: 2,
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
      return
    }
    if (url.pathname === "/api/v1/channels/available") {
      await route.fulfill({ json: { code: 0, message: "ok", data: [] } })
      return
    }

    await route.fulfill({
      status: 404,
      json: { code: 404, message: "not found" },
    })
  })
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

  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=sub2api-model-pricing#models`,
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", { name: "Fetch models through a key" }),
  ).toBeVisible()
  const fallbackKeySelect = page.getByRole("combobox", {
    name: "Key for fallback loading",
  })
  const loadWithKey = page.getByRole("button", {
    name: "Load with selected key",
  })

  await fallbackKeySelect.click()
  await page.getByRole("option", { name: /Standard runtime key/u }).click()
  await loadWithKey.click()
  const modelCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: MODEL_NAME, exact: true }),
  })
  await expect(modelCard).toContainText("$1.50/M")
  await expect(modelCard).toContainText("$3.00/M")
  await expect(modelCard).toContainText("Estimated")
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await captureVisualViews({
    page,
    ready: modelCard,
    captureTarget: modelCard,
    id: "sub2api-standard-key-estimated-price",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })

  await page.reload()
  await expect(
    page.getByRole("heading", { name: "Fetch models through a key" }),
  ).toBeVisible()
  await fallbackKeySelect.click()
  await page.getByRole("option", { name: /Unmapped runtime key/u }).click()
  await loadWithKey.click()
  await expect(modelCard).toContainText("Unmapped runtime key")
  await expect(modelCard).not.toContainText("$1.50/M")
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await expect(
    modelCard.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await expect(
    modelCard.locator('[data-testid="model-list-model-details"]'),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: modelCard,
    captureTarget: modelCard,
    id: "sub2api-unknown-key-group-no-drawer",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })
  await captureVisualViews({
    page,
    ready: modelCard,
    captureTarget: modelCard,
    id: "sub2api-unknown-key-group",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })

  await page.reload()
  await expect(
    page.getByRole("heading", { name: "Fetch models through a key" }),
  ).toBeVisible()
  await fallbackKeySelect.click()
  await page.getByRole("option", { name: /VIP runtime key/u }).click()
  await loadWithKey.click()
  await expect(modelCard).toContainText("$0.5000/M")
  await expect(modelCard).toContainText("$1.00/M")
  await expect(modelCard).toContainText("VIP runtime key")
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await captureVisualViews({
    page,
    ready: modelCard,
    captureTarget: modelCard,
    id: "sub2api-vip-key-estimated-price",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })
  const image = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "image-size", exact: true }),
  })
  await image.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  await expect(image).toContainText("Key-bound group: VIP")
  await expect(image).toContainText("0.8×")
  await expect(image).not.toContainText(/0\.5[x×]|Base rates/)
  await expect(image.getByRole("combobox")).toHaveCount(0)
  await expect(
    image.getByRole("group", { name: "Image size: 1K", exact: true }),
  ).toContainText("$0.0800")
  await expect(
    image.getByRole("group", { name: "Image size: 2K", exact: true }),
  ).toContainText("$0.1600")
  await captureVisualViews({
    page,
    ready: image,
    captureTarget: image,
    id: "sub2api-vip-independent-image",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })
  // The expanded image rates and conversion references can push the final
  // model outside the virtual list's rendered range.
  await page
    .getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    .locator("[data-virtuoso-scroller]")
    .evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
  const partial = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "partial-image", exact: true }),
  })
  await partial.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  await captureVisualViews({
    page,
    ready: partial,
    captureTarget: partial,
    id: "sub2api-vip-partial-image",
    extensionDir,
    views: [{ id: "desktop", width: 1280, height: 900, theme: "light" }],
  })
  await expect(partial).toContainText("Image · Reference")
  await expect(partial).toContainText("Key-bound group: VIP")
  await expect(partial).toContainText("0.8×")
  await expect(partial).not.toContainText(/0\.5[x×]|Base rates|Image · From|8K/)
  await expect(partial.getByRole("combobox")).toHaveCount(0)
  for (const [tier, amount] of [
    ["1K", "$0.0800"],
    ["2K", "$0.1600"],
  ] as const) {
    await expect(
      partial.getByRole("group", { name: "Image size: " + tier, exact: true }),
    ).toContainText(amount)
  }
})
