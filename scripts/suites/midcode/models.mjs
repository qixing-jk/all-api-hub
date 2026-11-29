import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { MODEL_LIST_TEST_IDS as models } from "../../../src/features/ModelList/testIds.ts"
import enModelList from "../../../src/locales/en/modelList.json" with { type: "json" }
import { parseMidcodePrice } from "../../../src/services/apiAdapters/midcode/modelPricing.ts"
import {
  MIDCODE_BILLING_TYPES,
  MIDCODE_ENDPOINTS,
} from "../../../src/services/apiService/midcode/constants.ts"
import { formatPriceCompact } from "../../../src/services/models/utils/modelPricing.ts"
import { UI_SCENARIO_STATUSES } from "../../cdp/ui-scenarios.mjs"
import { testModelCatalogFlow } from "../../flows/model-catalog.mjs"
import { MIDCODE_MODEL_CASES as cases } from "./coverage.mjs"
import {
  captureStep,
  openMidcodeKeyPage,
  readMidcodeAccounts,
  readMidcodeRoute,
} from "./helpers.mjs"

const { scenario } = enModelList
const meterLabels = {
  ...scenario.meters,
  audio: scenario.audio,
  videoSeconds: scenario.videoOutput,
}
const amountPattern = String.raw`[¥￥]\s*(\d+(?:\.\d+)?(?:e[+-]?\d+)?)`
const meterPattern = new RegExp(
  String.raw`(?:^|\s)(${Object.values(meterLabels).map(RegExp.escape).join("|")})\s*${amountPattern}`,
  "gi",
)
const imagePattern = new RegExp(
  String.raw`${RegExp.escape(scenario.imageSize)}:\s*([1-4]k)\s+${RegExp.escape(scenario.image)}[^\r\n]*\s+CNY:\s*${amountPattern}`,
  "gi",
)
const cnyAmount = (amount) => formatPriceCompact(Number(amount), "CNY")
const publishedPlan = (text, billingType) =>
  typeof text === "string"
    ? parseMidcodePrice(text.trim(), billingType, false)
    : undefined

/** Match each published meter or image-size tier at the UI's display precision. */
export function matchesMidcodePublishedAmounts(
  rendered,
  published,
  billingType = MIDCODE_BILLING_TYPES.Token,
) {
  const isImage = billingType === MIDCODE_BILLING_TYPES.Image
  const actual = [...rendered.matchAll(isImage ? imagePattern : meterPattern)]
  const amountCount = [...rendered.matchAll(new RegExp(amountPattern, "gi"))]
    .length
  if (actual.length === 0 || actual.length !== amountCount) return false
  const amountsByRole = new Map(
    actual.map(([, role, amount]) => [role.toLowerCase(), cnyAmount(amount)]),
  )
  return published.some((text) => {
    const plan = publishedPlan(text, billingType)
    if (!plan) return false
    const expected = isImage
      ? plan.rules.map(({ id, rates }) => [id, rates.image.amount])
      : Object.entries(plan.rates).map(([meter, rate]) => [
          meterLabels[meter],
          rate.amount,
        ])
    return (
      expected.length === actual.length &&
      expected.every(
        ([role, amount]) =>
          amountsByRole.get(role.toLowerCase()) === cnyAmount(amount),
      )
    )
  })
}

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
        requirePrices: false,
        timeoutMs: 90_000,
      })
      await expect(page.getByTestId(models.sourceSelector)).toContainText(
        account.siteName,
      )
      const controls = page.getByTestId(models.controlPanel)
      await expect(
        controls.getByText(
          `Total ${channels.length} ${channels.length === 1 ? "model" : "models"}`,
          { exact: true },
        ),
      ).toBeVisible()
      await page.getByRole("switch", { name: "CNY prices" }).check()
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
        await expect(
          controls.getByText(
            `Showing ${matching.length} ${matching.length === 1 ? "model" : "models"}`,
            { exact: true },
          ),
        ).toBeVisible()
        const row = await findMidcodeModelRow(page, channel)
        const groupPrices = (channel.group_prices ?? [])
          .map((group) => group.price_display)
          .filter((price) => publishedPlan(price, channel.billing_type))
        const published = groupPrices.length
          ? groupPrices
          : [channel.price_display]
        if (
          published.some((text) => publishedPlan(text, channel.billing_type))
        ) {
          await expect
            .poll(
              async () =>
                matchesMidcodePublishedAmounts(
                  await row.innerText(),
                  published,
                  channel.billing_type,
                ),
              {
                message: `Rendered CNY prices for ${query} must match a published variant`,
              },
            )
            .toBe(true)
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
          const headers = (
            await table.getByRole("columnheader").allInnerTexts()
          )
            .slice(1)
            .map((header) => header.split("\n")[0].trim())
          for (const group of channel.group_prices) {
            const groupName = group.group_name || group.group_code
            const entries = [
              [groupName, group.price_display],
              ...(group.vip_prices ?? []).map((vip) => [
                `${groupName} · ${vip.name || vip.code}`,
                vip.price_display,
              ]),
            ]
            for (const [name, price] of entries) {
              if (!publishedPlan(price, channel.billing_type)) continue
              const entry = table.getByRole("row").filter({
                has: page.getByRole("rowheader", { name, exact: true }),
              })
              await expect
                .poll(
                  async () => {
                    const cells = await entry.getByRole("cell").allInnerTexts()
                    const renderedRates = cells
                      .map((cell, index) => `${headers[index]} ${cell}`)
                      .join("\n")
                    return matchesMidcodePublishedAmounts(
                      renderedRates,
                      [price],
                      channel.billing_type,
                    )
                  },
                  {
                    message: `Rendered CNY prices for ${query} / ${name} must match the published row`,
                  },
                )
                .toBe(true)
            }
          }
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
                  reason: "No channel publishes comparable CNY amounts",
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
