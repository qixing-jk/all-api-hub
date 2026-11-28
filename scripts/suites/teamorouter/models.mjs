/**
 * TeamoRouter model catalog and structured pricing in the real extension UI.
 *
 * The provider publishes a public price table (charged `cost`, official
 * `list_cost`, whole-request context tiers and per-image tiers). This suite
 * asserts what the account's Model List renders for that table rather than
 * repeating the adapter's own assertions.
 */
import { expect } from "@playwright/test"

import { TEAMO_ROUTER_BILLING_MODES } from "../../../src/services/apiService/teamorouter/constants.ts"
import {
  dismissModals,
  navigateExtensionPage,
  openExtensionPage,
} from "../../cdp/ui-driver.mjs"
import { readModelCatalog } from "../../flows/model-catalog.mjs"
import { withDetectedTeamorouterAccount } from "./account-fixture.mjs"
import { openConsole } from "./console.mjs"

export async function runTeamorouterModels({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
}) {
  const console_ = await openConsole({ context, evidenceDir })
  let pricing
  let identity
  try {
    identity = await console_.identity()
    pricing = await console_.read("/v1/models/pricing")
  } finally {
    await console_.close()
  }
  const models = Array.isArray(pricing.models) ? pricing.models : []
  if (!models.length) throw new Error("The provider price table is empty")
  const tiered = models.filter((model) => model.context_tier_pricing)
  const perImage = models.filter(
    (model) => model.billing_mode === TEAMO_ROUTER_BILLING_MODES.PerImage,
  )

  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    dismissUpdateLog: true,
  })
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await dismissModals(page)
    await withDetectedTeamorouterAccount({
      page,
      serviceWorker,
      identity,
      work: async (account) => {
        // The account scope lives in the URL query/hash, so this must be a
        // fresh document rather than a hash-only change.
        await navigateExtensionPage(
          page,
          `chrome-extension://${extensionId}/options.html#models?accountId=${encodeURIComponent(account.id)}`,
        )
        await page.locator("main").waitFor({
          state: "visible",
          timeout: 90_000,
        })
        const { names, modelDisplay } = await readModelCatalog({
          page,
          accountId: account.id,
          timeoutMs: 120_000,
          requirePrices: true,
        })
        expect(names.length).toBeGreaterThan(0)
        // Priced rows render; the catalog must not silently drop the provider's
        // whole table. Rows are titled by display name, so both identities count.
        const pricedLabels = new Set(
          models.flatMap((model) => [
            model.id,
            typeof model.display_name === "string" ? model.display_name : "",
          ]),
        )
        const renderedPriced = names.filter((name) =>
          pricedLabels.has(name.trim()),
        )
        expect(renderedPriced.length).toBeGreaterThan(0)
        await page.screenshot({
          path: `${evidenceDir}/09-model-list.png`,
          animations: "disabled",
          timeout: 120_000,
        })

        const search = page.getByRole("textbox").first()
        const tieredModel = tiered.find(
          (model) => typeof model.cost?.input === "number",
        )
        const perImageModel = perImage.find(
          (model) => model.per_call_tiers?.length,
        )
        if (!tieredModel || !perImageModel)
          throw new Error(
            "Required context and image pricing variants are missing",
          )
        for (const [model, checkpoint] of [
          [tieredModel, "context"],
          [perImageModel, "image"],
        ]) {
          await search.fill(model.id)
          const displayName = model.display_name?.trim() || model.id
          const identity =
            displayName === model.id
              ? page.getByRole("heading", { name: model.id, exact: true })
              : page.getByTitle(model.id, { exact: true })
          const row = modelDisplay
            .locator('[data-slot="card"]')
            .filter({ has: identity })
          await expect(row).toBeVisible({
            timeout: 30_000,
          })
          await row.getByTestId("model-list-model-expand-button").click()
          await expect(
            row.getByText("Official input price", { exact: true }).first(),
          ).toBeVisible()
          if (checkpoint === "image") {
            await expect(
              row.getByText("Official image price", { exact: true }),
            ).toHaveCount(model.per_call_tiers.length)
            for (const tier of model.per_call_tiers) {
              const section = row.getByRole("region", {
                name: tier.id,
                exact: true,
              })
              const expected = new Intl.NumberFormat("en", {
                style: "currency",
                currency: "USD",
                minimumFractionDigits:
                  tier.list_cost === 0 || tier.list_cost >= 0.01 ? 2 : 0,
                maximumFractionDigits: 8,
              }).format(tier.list_cost)
              await expect(section.locator("dd")).toContainText(`${expected} /`)
            }
          }
          await row.screenshot({
            path: `${evidenceDir}/model-${checkpoint}-prices.png`,
            animations: "disabled",
          })
        }

        await search.fill("")
        await page
          .getByRole("button", {
            name: "[DEV] Pricing diagnostics",
            exact: true,
          })
          .click()
        const filter = page.getByRole("combobox", {
          name: "Filter diagnostic issues",
        })
        await expect(filter).toHaveText("All offers")
        const diagnosticSearch = page.getByRole("textbox", {
          name: "Search model, source or group",
        })
        for (const [model, checkpoint] of [
          [tieredModel, "context"],
          [perImageModel, "image"],
        ]) {
          await diagnosticSearch.fill(model.id)
          await page
            .getByRole("button", {
              name: `Inspect diagnostics: ${model.id}`,
              exact: true,
            })
            .first()
            .click()
          const detail = page.getByRole("dialog")
          await detail
            .locator("summary")
            .filter({ hasText: "Inspect diagnostics" })
            .click()
          const record = JSON.parse(await detail.locator("pre").innerText())
          const schedule = record.publishedPricing?.schedule
          expect(Array.isArray(schedule)).toBe(true)
          const base = schedule.find((rule) => rule.id === "base")
          expect(base.rates.input.amount).toBeCloseTo(model.cost.input)
          if (checkpoint === "image") {
            expect(base.rates.image.amount).toBeCloseTo(
              Math.min(...model.per_call_tiers.map((tier) => tier.cost)),
            )
            for (const tier of model.per_call_tiers) {
              const rule = schedule.find((rule) => rule.id === tier.id)
              expect(rule.rates.image.amount).toBeCloseTo(tier.cost)
              expect(rule.conditions).toContainEqual({
                kind: "selection",
                axis: "imageSize",
                value: tier.id,
              })
            }
          } else {
            const rule = schedule.find((rule) => rule.id === "context-tier")
            expect(rule.rates.input.amount).toBeCloseTo(
              model.cost.input * model.context_tier_pricing.input_multiplier,
            )
            expect(rule.conditions).toContainEqual({
              kind: "range",
              axis: "inputTokens",
              min: model.context_tier_pricing.threshold_tokens + 1,
            })
          }
          await detail.screenshot({
            path: `${evidenceDir}/diagnostics-${checkpoint}.png`,
            animations: "disabled",
          })
          await page.keyboard.press("Escape")
        }
      },
    })
  } finally {
    await page.close().catch(() => {})
  }
  return { ok: true }
}
