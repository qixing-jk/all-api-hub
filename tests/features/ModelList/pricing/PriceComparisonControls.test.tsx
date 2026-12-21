import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { expect, it } from "vitest"

import {
  DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID,
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
} from "~/features/ModelList/pricing/priceComparison"
import {
  PriceComparisonControls,
  WeightSummary,
} from "~/features/ModelList/pricing/PriceComparisonControls"
import { createDefaultPricingScenario } from "~/features/ModelList/pricing/pricingScenario"
import { PricingScenarioControls } from "~/features/ModelList/pricing/PricingScenarioControls"
import {
  PRICING_PURPOSES,
  PRICING_RESPONSE_FORMATS,
} from "~/services/modelPricing/pricingConstants"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

function Comparison() {
  const [weights, setWeights] = useState(DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS)
  return (
    <PriceComparisonControls
      weights={weights}
      onWeightsChange={setWeights}
      presetId={DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID}
      onPresetIdChange={() => {}}
    />
  )
}
it("omits an empty compact summary and distinguishes very small shares from zero", async () => {
  const weights = { input: 0, output: 0, cacheRead: null, cacheWrite: null }
  const { container, rerender } = render(
    <WeightSummary compact weights={{ ...weights, input: 1, output: 3 }} />,
  )
  expect(await screen.findByText("· 25/75")).toBeVisible()
  rerender(<WeightSummary compact weights={weights} />)
  expect(container).toBeEmptyDOMElement()
  rerender(
    <WeightSummary weights={{ ...weights, input: 100, output: 0.001 }} />,
  )
  expect(await screen.findByText("<0.01%")).toBeVisible()
})
it("keeps small positive output shares distinct from zero", async () => {
  render(
    <PriceComparisonControls
      weights={{
        input: 4.25,
        output: 0.34,
        cacheRead: 95.41,
        cacheWrite: null,
      }}
      onWeightsChange={() => {}}
      presetId={DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID}
      onPresetIdChange={() => {}}
    />,
  )
  expect(await screen.findByText("0.34%")).toBeVisible()
})

it("shows the actual comparison mix before optional numeric editing", async () => {
  const user = userEvent.setup()
  render(<Comparison />)
  expect(await screen.findByText("84.54%")).toBeVisible()
  expect(
    screen.getByRole("region", {
      name: "modelList:priceComparison.sectionTitle",
    }),
  ).toHaveAccessibleDescription("modelList:priceComparison.sectionDescription")
  expect(screen.getByText("15.46%")).toBeVisible()
  expect(
    screen.getByLabelText("modelList:priceComparison.weights.input"),
  ).not.toBeVisible()
  await user.click(screen.getByText("modelList:priceComparison.customize"))
  expect(
    screen.getByLabelText("modelList:priceComparison.weights.input"),
  ).toBeVisible()
  expect(
    screen.getByText("modelList:priceComparison.weightEffect"),
  ).toBeVisible()
  fireEvent.change(
    screen.getByLabelText("modelList:priceComparison.weights.input"),
    { target: { value: "15.46" } },
  )
  expect(screen.getAllByText("50%")).toHaveLength(2)
})

it("keeps the active summary visible while condition groups open independently", async () => {
  const user = userEvent.setup()
  render(
    <PricingScenarioControls
      settings={{
        ...createDefaultPricingScenario(),
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        responseFormat: PRICING_RESPONSE_FORMATS.OPENAI,
      }}
      onChange={() => {}}
    >
      {(conditions, summary) => (
        <PriceComparisonControls
          embedded
          weights={DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS}
          onWeightsChange={() => {}}
          presetId={DEFAULT_MODEL_PRICE_COMPARISON_PRESET_ID}
          onPresetIdChange={() => {}}
          conditionFields={conditions}
          conditionSummary={summary}
        />
      )}
    </PricingScenarioControls>,
  )
  expect(
    await screen.findByText("modelList:scenario.contextSummary"),
  ).toBeVisible()
  expect(
    screen.getByText("modelList:scenario.responseFormat: OpenAI"),
  ).toBeVisible()
  expect(screen.getByLabelText("modelList:scenario.input")).not.toBeVisible()
  await user.click(screen.getByText("modelList:priceComparison.customize"))
  expect(screen.getByLabelText("modelList:scenario.input")).not.toBeVisible()
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  expect(screen.getByLabelText("modelList:scenario.input")).toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.responseFormat"),
  ).not.toBeVisible()
  expect(
    screen.getByLabelText("modelList:priceComparison.weights.input"),
  ).toBeVisible()
  await user.click(screen.getByText("modelList:priceComparison.customize"))
  expect(screen.getByText("modelList:scenario.contextSummary")).toBeVisible()
})
