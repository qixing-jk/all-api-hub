import fs from "node:fs/promises"
import path from "node:path"
import type { Locator } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { THEME_MODE } from "~/constants/theme"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { LITELLM_MODEL_PRICE_TABLE_URL } from "~/services/modelPricing/modelPriceTable"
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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const artifactDirectory = path.resolve(
  process.env.AAH_LUNA_EVIDENCE_DIR ??
    ".scratch/issue-1818/artifacts/pricing-visual-review-current",
)
const pricingAccounts = [
  { id: "normal", model: "normal-model", groupId: 7, mode: "plaza" },
  { id: "unpriced", model: "unpriced-model", groupId: 7, mode: "empty" },
  {
    id: "channel",
    model: "channel-reference-model",
    groupId: 7,
    mode: "channel",
  },
  {
    id: "unknown-group",
    model: "unknown-group-model",
    groupId: 42,
    mode: "empty",
  },
  { id: "expired", model: "expired-model", groupId: 7, mode: "expired" },
  { id: "empty-list", model: "unused-model", groupId: 7, mode: "empty-list" },
] as const

test("captures Sub2API Model List pricing states in Chromium", async ({
  context,
  extensionId,
  extensionDir,
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url?.includes("expired-pricing.example.com") ===
        true && message.text().includes("401 (Unauthorized)"),
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await context.route(LITELLM_MODEL_PRICE_TABLE_URL, (route) =>
    route.fulfill({
      json: {
        "priced-companion": {
          input_cost_per_token: 0.000002,
          output_cost_per_token: 0.000006,
        },
      },
    }),
  )

  await Promise.all(
    pricingAccounts.map(async (fixture) => {
      const baseUrl = `https://${fixture.id}-pricing.example.com`
      await context.route(`${baseUrl}/**`, async (route) => {
        const url = new URL(route.request().url())
        const path = url.pathname
        if (fixture.mode === "expired") {
          await route.fulfill({
            status: 401,
            contentType: "application/json",
            json: { code: 401, message: "Session expired", data: null },
          })
          return
        }
        let data: unknown = []
        if (path === "/v1/models") {
          // Main hides pricing controls for an entirely unpriced key. Use
          // mixed catalogs to exercise the per-model pricing explanations.
          data = [{ id: fixture.model }]
          if (fixture.id === "unpriced" || fixture.id === "channel") {
            data = [{ id: fixture.model }, { id: "priced-companion" }]
          }
        } else if (path === "/api/v1/keys") {
          data = [
            {
              id: 1,
              user_id: 1,
              name: `${fixture.id} runtime key`,
              key: "fixture-runtime-key",
              status: "active",
              group_id: fixture.groupId,
              group_name: fixture.groupId === 7 ? "default" : "missing",
            },
          ]
        } else if (path === "/api/v1/keys/1") {
          data = {
            id: 1,
            user_id: 1,
            name: `${fixture.id} runtime key`,
            key: "fixture-runtime-key",
            status: "active",
            group_id: fixture.groupId,
            group_name: fixture.groupId === 7 ? "default" : "missing",
          }
        } else if (path === "/api/v1/groups/available") {
          data = [{ id: 7, name: "default", rate_multiplier: 1 }]
        } else if (path === "/api/v1/groups/rates") {
          data = { "7": 1 }
        } else if (path === "/api/v1/model-plaza") {
          if (fixture.mode !== "plaza" && fixture.mode !== "empty-list") {
            await route.fulfill({ json: { code: 503, message: "Unavailable" } })
            return
          }
          data =
            fixture.mode === "plaza"
              ? {
                  groups: [
                    {
                      id: 7,
                      name: "default",
                      rate_multiplier: 1,
                      models: [
                        {
                          name: fixture.model,
                          pricing: {
                            billing_mode: "token",
                            input_price: 0.000001,
                            output_price: 0.000002,
                          },
                        },
                      ],
                    },
                  ],
                }
              : { groups: [] }
        } else if (path === "/api/v1/channels/available") {
          data =
            fixture.mode === "channel"
              ? [
                  {
                    name: "Reference channel",
                    platforms: [
                      {
                        groups: [{ id: 7 }],
                        supported_models: [
                          {
                            name: fixture.model,
                            pricing: {
                              billing_mode: "token",
                              input_price: 0.000003,
                              output_price: 0.000009,
                            },
                          },
                        ],
                      },
                    ],
                  },
                ]
              : []
        }

        await route.fulfill({
          contentType: "application/json",
          json:
            path === "/v1/models" ? { data } : { code: 0, message: "ok", data },
        })
      })
    }),
  )

  await seedStoredAccounts(
    await getServiceWorker(context),
    pricingAccounts.map((fixture) =>
      createStoredAccount({
        id: `issue-1818-${fixture.id}`,
        site_name: `Issue 1818 ${fixture.id}`,
        site_url: `https://${fixture.id}-pricing.example.com`,
        site_type: SITE_TYPES.SUB2API,
        account_info: {
          id: "1",
          username: fixture.id,
          access_token: "fixture-dashboard-token",
        },
      }),
    ),
  )

  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const cases = [
    ["normal", "normal-model", "$1.00/M"],
    ["unpriced", "unpriced-model", "No price found for this model"],
    ["channel-reference", "channel-reference-model", "Reference price"],
    [
      "unknown-group",
      "unknown-group-model",
      "Switch to a key assigned to a group",
    ],
  ] as const
  const expectNoLoadToast = async (
    message = "Model data loaded successfully",
  ) => {
    await expect(
      page.getByRole("status").filter({ hasText: message }),
    ).toHaveCount(0)
  }
  const scrollToPageTop = async () => {
    await page.evaluate(() => window.scrollTo({ top: 0 }))
  }
  const accountUrl = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
  const worker = await getServiceWorker(context)
  await fs.mkdir(artifactDirectory, { recursive: true })
  const directory =
    process.env.AAH_VISUAL_CAPTURE_DIR ??
    testInfo.outputPath("pricing-checkpoints")
  const capture = async (id: string, target?: Locator) => {
    await captureVisualViews({
      page,
      extensionDir,
      id,
      directory,
      ready: target ?? page.locator("body"),
      captureTarget: target,
      useConfiguredViews: false,
    })
    // Keep the standalone Markdown report usable after Playwright cleans its output.
    if (path.resolve(directory) !== artifactDirectory)
      await fs.copyFile(
        path.join(directory, id + ".png"),
        path.join(artifactDirectory, id + ".png"),
      )
  }
  const report: string[] = [
    "# Issue 1818 pricing visual review",
    "",
    `- Build: ${extensionDir}`,
    "- Browser: Playwright Chromium with the built extension loaded",
    "- Viewports: 1280×900 desktop and 390×844 narrow viewport",
    "- Fixture: six isolated Sub2API-compatible mock accounts with runtime-key and dashboard responses; the channel row is returned only through the channel-pricing endpoint",
    "",
  ]

  const loadKey = async (name = "Load with selected key") => {
    await page.getByRole("button", { name, exact: true }).click()
  }
  for (const [state, modelName, expectedText] of cases) {
    const account = state === "channel-reference" ? "channel" : state
    await page.goto(`${accountUrl}?accountId=issue-1818-${account}#models`)
    await waitForExtensionRoot(page)
    if (state !== "normal") await loadKey()
    if (state === "unknown-group") {
      await expect(
        page.getByRole("alert").getByText(expectedText),
      ).toBeVisible()
      await expectNoLoadToast()
      await scrollToPageTop()
    }
    const row = display.locator('[data-slot="card"]').filter({
      has: page.getByRole("heading", { name: modelName, exact: true }),
    })
    await expect(row).toBeVisible()
    await row.scrollIntoViewIfNeeded()
    if (state !== "unknown-group") {
      await expect(row).toContainText(expectedText)
    }
    if (state === "channel-reference") {
      await expect(row).not.toContainText(/Request\s*\$0/)
      await expect(row).toContainText("Billing rules are incomplete")
    }
    const screenshot = `${state}.png`
    if (state === "unknown-group") {
      await scrollToPageTop()
      await capture(state)
    } else {
      await expect(
        page.getByText("Model data loaded successfully", { exact: true }),
      ).toBeHidden()
      await capture(state, row)
    }
    report.push(
      `## ${state}`,
      "",
      `![${state} pricing state](${screenshot})`,
      "",
    )
  }

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(
    page.getByRole("alert").getByText("Switch to a key assigned to a group"),
  ).toBeVisible()
  await expectNoLoadToast()
  await scrollToPageTop()
  await capture("unknown-group-narrow")

  await page.setViewportSize({ width: 1280, height: 900 })
  await seedUserPreferences(worker, { themeMode: THEME_MODE.DARK })
  await page.reload()
  await waitForExtensionRoot(page)
  await loadKey()
  await expect(page.locator("html")).toHaveClass(/dark/)
  await expect(
    page.getByRole("heading", { name: "unknown-group-model" }),
  ).toBeVisible()
  await expectNoLoadToast()
  await scrollToPageTop()
  await capture("unknown-group-dark")

  await forceExtensionLanguage(page, "zh-CN")
  await page.reload()
  await waitForExtensionRoot(page)
  await loadKey("使用所选密钥加载")
  await expect(
    page.getByRole("alert").getByText("无法识别密钥分组"),
  ).toBeVisible()
  const manageKeys = page.getByText("管理账号密钥", { exact: true })
  await expect(manageKeys).toBeVisible()
  await expectNoLoadToast("模型数据加载成功")
  await scrollToPageTop()
  await capture("unknown-group-zh-CN")

  await manageKeys.click()
  await expect(page).toHaveURL(/accountId=issue-1818-unknown-group#keys$/)

  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 1280, height: 900 })
  await seedUserPreferences(worker, { themeMode: THEME_MODE.LIGHT })

  await page.goto(`${accountUrl}?accountId=issue-1818-expired#models`)
  await waitForExtensionRoot(page)
  await expect(
    page.getByText("Sign in to the Sub2API website and try again", {
      exact: false,
    }),
  ).toBeVisible()
  await capture("expired-session")

  await page.goto(`${accountUrl}?accountId=issue-1818-empty-list#models`)
  await waitForExtensionRoot(page)
  await expect(page.getByText("No models in this source")).toBeVisible()
  await expect(
    page.getByText("The selected source did not return any models."),
  ).toBeVisible()
  await expectNoLoadToast()
  await scrollToPageTop()
  await capture("empty-list")

  report.push(
    "## Unknown key group variants",
    "",
    "Desktop light-mode, narrow-width, dark-theme and zh-CN screenshots all have no success toast. The zh-CN button navigates to Key Management scoped to the selected account.",
    "",
    "![Unknown group in dark mode](unknown-group-dark.png)",
    "![Unknown group at narrow width](unknown-group-narrow.png)",
    "![Unknown group in Chinese](unknown-group-zh-CN.png)",
    "",
    "## Recovery states",
    "",
    "The expired-session fixture returns HTTP 401 for account endpoints. The empty-list fixture returns a successful empty model plaza.",
    "",
    "![Expired account session](expired-session.png)",
    "![Empty model list](empty-list.png)",
    "",
  )

  await fs.writeFile(
    path.join(artifactDirectory, "VISUAL-REVIEW.md"),
    report.join("\n"),
  )
})
