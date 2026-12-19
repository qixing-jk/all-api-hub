import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { loadModelCardSample } from "~/features/DevPanel/modelCardLoaders"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import { createPriceComparisonDisplayGroups } from "~/features/ModelList/presentation/priceComparisonDisplayGroups"
import { MODEL_PRICE_COMPARISON_PRESETS } from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { normalizeQulinkModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/qulinkModelPricing"
import { render, screen, within } from "~~/tests/test-utils/render"

function renderCodingAgentRoutes(missingCacheRead = false) {
  const sample = loadModelCardSample("qulink").items[0]!
  const quotes = [
    {
      route: "P65416",
      input: 23.04,
      output: 92.16,
      ...(missingCacheRead ? {} : { cache_read: 4.608 }),
    },
    { route: "P98421", input: 23.904, output: 95.04, cache_read: 2.304 },
    { route: "P62018", input: 78.336, output: 313.344, cache_read: 7.8336 },
  ].map(({ route, ...prices }) => ({
    model_name: "minimax-m3.1-flash",
    points_enabled: true,
    route_choice: route,
    provider_name: route,
    public_pricing: {
      version: 1,
      status: "complete",
      currency: "POINTS",
      kind: "tokens",
      groups: [
        {
          items: Object.entries(prices).map(([key, amount]) => ({
            key,
            amount,
            unit: "million_tokens",
          })),
        },
      ],
    },
  }))
  const model = normalizeQulinkModelPricingResponse({ mode: "points", quotes })
    .data[0]!
  const groups = model.enable_groups
  const [item] = calculateModelListPrices({
    rawItems: [
      {
        ...sample,
        model,
        groupContext: {
          ...sample.groupContext,
          usableGroups: groups,
          priceableGroups: groups,
          supportedGroups: groups,
        },
      },
    ],
    getGroupCandidates: () => undefined,
    comparisonCurrency: CURRENCIES.USD,
    isPriceComparisonActive: true,
    priceComparisonWeights:
      MODEL_PRICE_COMPARISON_PRESETS["tracelab-coding-agent"].weights,
  })
  render(
    <ModelItem {...item!} showEndpointTypes onModelGroupChange={vi.fn()} />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
}

it("keeps weighted amounts in the summary and preview while marking the lowest route", async () => {
  const user = userEvent.setup()
  renderCodingAgentRoutes()
  const selected = screen.getByRole("group", { name: /P98421/ })
  expect(within(selected).getByRole("button")).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  expect(selected).toHaveTextContent("groupQuotes.lowest")
  expect(selected).not.toHaveTextContent("points")
  const other = screen.getByRole("group", { name: /P65416/ })
  expect(other).not.toHaveTextContent("groupQuotes.lowest")
  expect(other).not.toHaveTextContent("points")
  expect(other).toHaveTextContent("+61%")
  expect(
    screen.getByRole("link", { name: /quotaBilling.source/ }),
  ).toBeVisible()
  expect(screen.getByText("2.304 points")).toBeVisible()
  expect(screen.getByText(/quotaBilling.comparison/)).toBeVisible()
  await user.click(within(other).getByText("+61%"))
  expect(await screen.findByRole("dialog")).toHaveTextContent(
    /5\.6890368 points\/M.*\+61%/,
  )
  await user.keyboard("{Escape}")
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  const quote = screen.getByText("5.6890368 points/M")
  expect(quote.closest("dd")).toHaveTextContent("+61%")
  expect(
    screen.getByText("3.5373024 points/M").closest("dd"),
  ).not.toHaveTextContent("%")
})

it("keeps the input rate in the preview without ranking an incomplete quote", async () => {
  const user = userEvent.setup()
  renderCodingAgentRoutes(true)
  const missing = screen.getByRole("group", { name: /P65416/ })
  expect(missing).not.toHaveTextContent("points")
  expect(missing).toHaveTextContent("groupQuotes.noQuote")
  expect(missing).not.toHaveTextContent(/%|groupQuotes.lowest/)
  expect(screen.getByRole("group", { name: /P98421/ })).toHaveTextContent(
    "groupQuotes.lowest",
  )
  await user.click(within(missing).getByText(/groupQuotes.noQuote/))
  expect(await screen.findByRole("dialog")).toHaveTextContent("23.04 points/M")
  await user.keyboard("{Escape}")
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  const row = screen
    .getAllByRole("listitem")
    .find((el) => el.textContent?.includes("P65416"))
  expect(row).toHaveTextContent("groupQuotes.noQuote")
  expect(row).not.toHaveTextContent(/%|5\.689/)
})

it("uses the same published route meters for the preview, deltas and details", async () => {
  const [item] = calculateModelListPrices({
    rawItems: loadModelCardSample("qulink").items,
    getGroupCandidates: () => undefined,
    comparisonCurrency: CURRENCIES.USD,
    priceComparisonWeights: {
      input: 80,
      output: 20,
      cacheRead: 0,
      cacheWrite: 0,
    },
  })
  const user = userEvent.setup()
  const { container } = render(
    <ModelItem {...item!} showEndpointTypes onModelGroupChange={vi.fn()} />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const values = (root: Element) =>
    Array.from(
      root.querySelectorAll('[data-slot="model-rate-value"]'),
      (el) => el.textContent,
    )
  const expected = ["50.292", "251.46", "5.0292", "62.865", "100.584"]
  expect(values(container)).toEqual(
    expected.map((amount) => amount + " points"),
  )
  expect(
    screen.getByRole("link", { name: /quotaBilling.source/ }),
  ).toBeVisible()
  const alternate = screen.getByRole("group", { name: /Alternate/ })
  const current = screen.getByRole("group", { name: "P46512" })
  expect(current).toHaveTextContent(
    /medianTtft 3\.21 sec.*cacheHitRate 26\.66%/,
  )
  expect(alternate).toHaveTextContent(/medianTtft 85 ms.*cacheHitRate 0%/)
  expect(screen.getAllByText(/26\.66%/)).toHaveLength(1)
  expect(within(current).getByRole("button")).toHaveAccessibleDescription(
    /3\.21 sec.*26\.66%/,
  )
  expect(alternate).not.toHaveTextContent("points")
  expect(alternate).toHaveTextContent("-100%~+100%")
  await user.click(within(alternate).getByText("-100%~+100%"))
  const preview = await screen.findByRole("dialog")
  expect(preview).toHaveTextContent(/cacheWrite1h.*201.168 points\/M.*\+100%/)
  await user.keyboard("{Escape}")
  await user.click(screen.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton))
  const rows = screen.getAllByRole("listitem")
  expect(rows[0]).toHaveTextContent(/3\.21 sec.*26\.66%/)
  expect(rows[1]).toHaveTextContent(/85 ms.*0%/)
  expect(values(rows[0]!)).toEqual(
    expected.map((amount) => amount + " points/M"),
  )
  expect(values(rows[1]!)).toContain("0 points/M")
  expect(values(rows[1]!)).toContain("201.168 points/M")
  expect(within(rows[1]!).getByText("-100%").closest("dd")).toHaveTextContent(
    "0 points/M",
  )
  expect(within(rows[1]!).getByText("+100%").closest("dd")).toHaveTextContent(
    "201.168 points/M",
  )
  expect(rows[1]).not.toHaveTextContent("-100%~+100%")
})

it("uses the selected quota asset and comparison scope with cache weights even for older route plans", () => {
  const raw = loadModelCardSample("qulink").items[0]!
  for (const offer of raw.model.publishedOffers!) {
    const rates = offer.quotaPricing!.rates
    offer.quotaPricing!.rates = { input: rates.input, output: rates.output }
  }
  const [item] = calculateModelListPrices({
    rawItems: [raw],
    getGroupCandidates: () => ["P46512"],
    comparisonCurrency: CURRENCIES.USD,
    isPriceComparisonActive: true,
    priceComparisonWeights: {
      input: 0,
      output: 0,
      cacheRead: 1,
      cacheWrite: 1,
    },
  })
  expect(item!.calculatedPrice.quotaQuote?.amount).toBeCloseTo(33.9471)
  expect(
    createPriceComparisonDisplayGroups([
      { ...item!, comparisonPriceDomain: "source-a" },
      { ...item!, comparisonPriceDomain: "source-b" },
    ]),
  ).toHaveLength(2)
})
