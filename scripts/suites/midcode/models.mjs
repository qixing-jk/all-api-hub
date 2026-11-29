import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { MODEL_LIST_TEST_IDS as models } from "../../../src/features/ModelList/testIds.ts"
import {
  MIDCODE_BILLING_TYPES,
  MIDCODE_ENDPOINTS,
} from "../../../src/services/apiService/midcode/constants.ts"
import { UI_SCENARIO_STATUSES } from "../../cdp/ui-scenarios.mjs"
import { testModelCatalogFlow } from "../../flows/model-catalog.mjs"
import { MIDCODE_MODEL_CASES as cases } from "./coverage.mjs"
import {
  captureStep,
  openMidcodeKeyPage,
  readMidcodeAccounts,
  readMidcodeRoute,
} from "./helpers.mjs"

/** Validate the full catalog count and search each channel through the virtual list. */
export async function runMidcodeModelsSuite({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
  accountId,
}) {
  const account = (await readMidcodeAccounts(serviceWorker)).find(
    (entry) => entry.id === accountId,
  )
  if (!account)
    return {
      skipped: true,
      reason: "The UI-created MidCode account is unavailable",
    }
  const catalog = await readMidcodeRoute({
    serviceWorker,
    account,
    endpoint: MIDCODE_ENDPOINTS.Channels,
  })
  if (catalog.status === 401)
    return { skipped: true, reason: "MidCode session expired" }
  expect(catalog.status).toBe(200)
  const channels = catalog.body.channels
  expect(Array.isArray(channels)).toBe(true)
  if (!channels.length)
    return { skipped: true, reason: "Deployment publishes no channels" }
  const page = await openMidcodeKeyPage({
    context,
    extensionId,
    accountId: account.id,
  })
  return runScenarioWithCleanup({
    run: async () => {
      await testModelCatalogFlow({
        page,
        extensionId,
        accountId: account.id,
        accountName: account.siteName,
        requirePrices: true,
        timeoutMs: 90_000,
      })
      await expect(page.getByTestId(models.sourceSelector)).toContainText(
        account.siteName,
      )
      await expect(page.getByTestId(models.controlPanel)).toContainText(
        `Total ${channels.length} model`,
      )
      await page
        .getByText("Real Recharge Amount", { exact: true })
        .locator("..")
        .getByRole("switch")
        .check()
      await captureStep(page, evidenceDir, "models-catalog")
      const search = page.getByRole("textbox", {
        name: /Search Models|搜索模型/i,
      })
      let pricedCount = 0
      let capturedGroupPrices = false
      let capturedImagePrices = false
      for (const channel of channels) {
        const query = channel.routing_model.trim()
        await search.fill(query)
        const matching = channels.filter((entry) =>
          [entry.routing_model, entry.name, entry.description].some((value) =>
            value?.toLowerCase().includes(query.toLowerCase()),
          ),
        )
        await expect(page.getByTestId(models.controlPanel)).toContainText(
          `Showing ${matching.length}`,
        )
        const row = await findMidcodeModelRow(page, channel)
        if (channel.price_display?.trim()) {
          await expect(row).toContainText(/[¥￥]\s*\d/)
          await expect(row).not.toContainText("Pricing source unavailable")
          pricedCount += 1
        }
        expect(await row.innerText()).not.toMatch(/\$\s*\d/)
        if (
          !capturedGroupPrices &&
          channel.billing_type === MIDCODE_BILLING_TYPES.Token &&
          channel.group_prices?.length > 1 &&
          channel.group_prices.some((group) => group.vip_prices?.length) &&
          channel.price_display?.includes("缓存")
        ) {
          await row.getByTestId(models.modelExpandButton).click()
          const table = row.getByRole("table", { name: "Group price" })
          await expect(table).toBeVisible()
          await table.scrollIntoViewIfNeeded()
          await captureStep(page, evidenceDir, "models-group-prices")
          await captureStep(
            page,
            evidenceDir,
            "models-group-prices-table",
            table,
          )
          capturedGroupPrices = true
        }
        if (
          !capturedImagePrices &&
          channel.billing_type === MIDCODE_BILLING_TYPES.Image
        ) {
          await row.getByTestId(models.modelExpandButton).click()
          await expect(row).toContainText(/1k|2k|4k/i)
          await row.scrollIntoViewIfNeeded()
          await captureStep(page, evidenceDir, "models-image-prices")
          await captureStep(page, evidenceDir, "models-image-prices-row", row)
          capturedImagePrices = true
        }
      }
      await captureStep(page, evidenceDir, "models-search")
      return {
        coverage: [
          { id: cases.Catalog, status: UI_SCENARIO_STATUSES.Passed },
          { id: cases.Search, status: UI_SCENARIO_STATUSES.Passed },
          {
            id: cases.PublishedPricing,
            status: pricedCount
              ? UI_SCENARIO_STATUSES.Passed
              : UI_SCENARIO_STATUSES.Blocked,
            ...(pricedCount
              ? {}
              : {
                  reason:
                    "No channel publishes price text; priced rendering was not exercised",
                }),
          },
        ],
        detail: {
          channels: channels.length,
          pricedChannels: pricedCount,
          capturedGroupPrices,
          capturedImagePrices,
        },
      }
    },
    finalizers: [() => page.close()],
    cleanupMessage: "MidCode model page cleanup failed",
    failureMessage: "MidCode models scenario and cleanup failed",
  })
}

/** Find the exact native model row within the filtered, virtualized list. */
export async function findMidcodeModelRow(
  page,
  channel,
  { timeoutMs = 15_000 } = {},
) {
  const display = page.getByTestId(models.modelDisplay)
  const query = channel.routing_model.trim()
  const displayName = channel.name?.trim() || query
  let row = display.locator("[data-model-row-key]").filter({
    has: page.getByRole("heading", {
      level: 3,
      name: displayName,
      exact: true,
    }),
  })
  if (displayName !== query)
    row = row.filter({ has: page.getByText(query, { exact: true }) })
  const scroller = display.locator('[data-virtuoso-scroller="true"]')
  await scroller.evaluate(async (element) => {
    element.scrollTop = 0
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
  })
  await expect
    .poll(
      async () => {
        if (await row.count()) return true
        await scroller.evaluate(async (element) => {
          const next = Math.min(
            element.scrollTop + Math.max(1, element.clientHeight * 0.75),
            element.scrollHeight - element.clientHeight,
          )
          // Filters retain their scroll offset, and deferred rendering may settle
          // after the first pass. Revisit the top until the bounded wait expires.
          element.scrollTop = next > element.scrollTop ? next : 0
          await new Promise((resolve) =>
            requestAnimationFrame(() => requestAnimationFrame(resolve)),
          )
        })
        return (await row.count()) > 0
      },
      { timeout: timeoutMs, intervals: [100] },
    )
    .toBe(true)
  await expect(row).toHaveCount(1)
  await row.scrollIntoViewIfNeeded({ timeout: timeoutMs })
  await expect(row).toBeVisible({ timeout: timeoutMs })
  return row
}
