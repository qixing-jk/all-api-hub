import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { expect, it, vi } from "vitest"

import { ModelPriceQuote } from "~/features/ModelList/presentation/ModelItem/ModelPriceQuote"
import type { ModelPriceComparisonWeights } from "~/features/ModelList/pricing/priceComparison"
import { PriceComparisonControls } from "~/features/ModelList/pricing/PriceComparisonControls"
import {
  createDefaultPricingScenario,
  resolvePricingScenario,
  type ModelPricingScenarioSettings,
} from "~/features/ModelList/pricing/pricingScenario"
import { PricingScenarioControls } from "~/features/ModelList/pricing/PricingScenarioControls"
import { PricingScenarioNavigation } from "~/features/ModelList/pricing/pricingScenarioNavigation"
import {
  pricingQuoteUnitLabel,
  pricingRangeLabel,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_DOCUMENT_ANNOTATIONS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_IMAGE_SIZES,
  PRICING_MEASUREMENT_AXES,
  PRICING_METERS,
  PRICING_PURPOSES,
  PRICING_RANGE_AXES,
  PRICING_SEARCH_CONTEXTS,
  PRICING_SELECTION_AXES,
  PRICING_SERVICE_TIERS,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
  PRICING_VIDEO_INPUTS,
  QUOTE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

it("labels every supported quote unit and token range basis", () => {
  const t = ((key: string) => key) as Parameters<
    typeof pricingQuoteUnitLabel
  >[0]
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.REQUEST)).toBe(
    "scenario.requestUnit",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.PAGE)).toBe("scenario.page")
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.MEGAPIXEL)).toBe(
    "scenario.megapixel",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.VIDEO_SECOND)).toBe(
    "scenario.second",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.AUDIO_SECOND)).toBe(
    "scenario.second",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.THOUSAND_CHARACTERS)).toBe(
    "scenario.thousandCharacters",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.SEARCH_UNIT)).toBe(
    "scenario.searchUnit",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.IMAGE)).toBe("scenario.imageUnit")
  expect(
    pricingQuoteUnitLabel(t, QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS),
  ).toBe("scenario.perMillionVideoTokens")
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.MILLION_SELECTED_TOKENS)).toBe(
    "scenario.perMillionTokens",
  )
  expect(pricingQuoteUnitLabel(t, QUOTE_UNITS.UNRESOLVED)).toBe("")
  expect(
    pricingRangeLabel(t, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      min: 1,
      inputTokenDeductions: { openai: [], anthropic: [] },
    }),
  ).toBe("scenario.netInput")
  expect(
    pricingRangeLabel(t, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.OUTPUT_TOKENS,
      min: 1,
      outputTokenDeductions: { openai: [], anthropic: [] },
    }),
  ).toBe("scenario.netOutput")
  expect(
    pricingRangeLabel(t, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.OUTPUT_TOKENS,
      min: 1,
    }),
  ).toBe("scenario.output")
  expect(
    pricingRangeLabel(t, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.TOTAL_TOKENS,
      min: 1,
    }),
  ).toBe("scenario.totalTokens")
  expect(
    pricingRangeLabel(t, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      min: 1,
    }),
  ).toBe("scenario.input")
})

const plan: PricingPlan = {
  rates: {
    input: {
      amount: 1,
      currency: "USD",
      unit: PRICE_RATE_UNITS.TOKEN,
      per: TOKENS_PER_MILLION,
    },
    output: {
      amount: 2,
      currency: "USD",
      unit: PRICE_RATE_UNITS.TOKEN,
      per: TOKENS_PER_MILLION,
    },
  },
  rules: [
    {
      id: "long",
      conditions: [
        {
          kind: PRICING_CONDITION_KINDS.RANGE,
          axis: PRICING_RANGE_AXES.INPUT_TOKENS,
          min: 100001,
        },
      ],
      rates: {
        input: {
          amount: 3,
          currency: "USD",
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        },
      },
    },
  ],
  groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
  source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
  issues: [],
  serviceTiers: [PRICING_SERVICE_TIERS.STANDARD, PRICING_SERVICE_TIERS.BATCH],
}

it("edits separately generated image count when comparing video charges", async () => {
  const user = userEvent.setup()
  const video: PricingPlan = {
    rates: {
      videoSeconds: { amount: 0.13, per: 1, unit: "second", currency: "USD" },
      outputImage: { amount: 0.04, per: 1, unit: "image", currency: "USD" },
    },
    rules: [],
    usageMode: "metered",
    comparison: { meter: "videoSeconds" },
    source: { kind: "catalog" },
    groupMultiplier: "included",
    issues: [],
  }
  function VideoImages() {
    const [settings, onChange] = useState<ModelPricingScenarioSettings>(
      createDefaultPricingScenario(),
    )
    const quote = quoteModelPrice(
      video,
      {
        purpose: "request",
        usage: {
          videoSeconds: 5,
          outputImage: settings.taskUsage?.outputImage ?? 0,
        },
      },
      { currency: "USD" },
    )
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[video]}
        />
        <output data-testid="video-image-quote">
          {quote.amount?.toFixed(2)}
        </output>
      </>
    )
  }
  render(<VideoImages />)
  expect(await screen.findByTestId("video-image-quote")).toHaveTextContent(
    "0.65",
  )
  await user.click(screen.getByText("modelList:scenario.groups.image"))
  const count = screen.getByRole("spinbutton", {
    name: "modelList:scenario.outputImage",
  })
  await user.clear(count)
  await user.type(count, "2")
  await user.tab()
  expect(screen.getByTestId("video-image-quote")).toHaveTextContent("0.73")
})

it("selects a declared search context without changing token prices or charging every search tier", async () => {
  const user = userEvent.setup()
  const search: PricingPlan = {
    rates: {
      input: { amount: 1, per: 1000000, unit: "token", currency: "USD" },
    },
    rules: [PRICING_SEARCH_CONTEXTS.LOW, PRICING_SEARCH_CONTEXTS.HIGH].map(
      (value, index) => ({
        id: value,
        conditions: [{ kind: "selection", axis: "searchContext", value }],
        rates: {
          search: {
            amount: index ? 0.012 : 0.005,
            per: 1,
            unit: "search",
            currency: "USD",
          },
        },
      }),
    ),
    requiredUsage: ["search"],
    source: { kind: "catalog" },
    groupMultiplier: "included",
    issues: [],
  }
  function SearchComparison() {
    const [settings, onChange] = useState<ModelPricingScenarioSettings>(
      createDefaultPricingScenario(),
    )
    const quote = quoteModelPrice(
      search,
      { ...settings, purpose: "request", usage: { input: 1000, search: 1 } },
      { currency: "USD" },
    )
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[search]}
        />
        <output data-testid="context-quote">
          {quote.status}:{quote.amount}
        </output>
      </>
    )
  }
  render(<SearchComparison />)
  expect(await screen.findByTestId("context-quote")).not.toHaveTextContent(
    "complete",
  )
  await user.click(screen.getByText("modelList:scenario.groups.other"))
  await user.click(
    screen.getByRole("combobox", { name: "modelList:scenario.searchContext" }),
  )
  await user.click(
    screen.getByRole("option", {
      name: "modelList:scenario.searchContextHigh",
    }),
  )
  expect(screen.getByTestId("context-quote")).toHaveTextContent(
    "complete:0.013",
  )
})

it("offers declared generation operations so an image-edit quotation can recover", async () => {
  const user = userEvent.setup()
  const image: PricingPlan = {
    rates: {},
    rules: [
      {
        id: "edit",
        conditions: [
          { kind: "selection", axis: "generationMode", value: "image_edit" },
        ],
        rates: {
          image: { amount: 0.0434, unit: "image", per: 1, currency: "USD" },
        },
      },
    ],
    requiresRuleMatch: true,
    usageMode: "metered",
    comparison: { meter: "image" },
    groupMultiplier: "included",
    source: { kind: "catalog" },
    issues: [],
  }
  function ImageComparison() {
    const [settings, onChange] = useState<ModelPricingScenarioSettings>(
      createDefaultPricingScenario(),
    )
    const quote = quoteModelPrice(
      image,
      resolvePricingScenario(settings, {
        input: 1,
        output: null,
        cacheRead: null,
        cacheWrite: null,
      }),
      { currency: "USD" },
    )
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[image]}
        />
        <output data-testid="operation-quote">
          {quote.amount ?? "unknown"}
        </output>
      </>
    )
  }
  render(<ImageComparison />)
  expect(await screen.findByTestId("operation-quote")).toHaveTextContent(
    "unknown",
  )
  await user.click(screen.getByText("modelList:scenario.groups.other"))
  await user.click(
    screen.getByRole("combobox", { name: "modelList:scenario.generationMode" }),
  )
  await user.click(screen.getByRole("option", { name: "image_edit" }))
  expect(screen.getByTestId("operation-quote")).toHaveTextContent("0.0434")
})

it("lets document annotation selection recover a declared OCR page quotation", async () => {
  const user = userEvent.setup()
  const ocr: PricingPlan = {
    rates: {},
    rules: [
      {
        id: "plain",
        conditions: [
          {
            kind: "selection",
            axis: "documentAnnotation",
            value: PRICING_DOCUMENT_ANNOTATIONS.PLAIN,
          },
        ],
        rates: {
          pages: { amount: 0.004, unit: "page", per: 1, currency: "USD" },
        },
      },
      {
        id: "annotated",
        conditions: [
          {
            kind: "selection",
            axis: "documentAnnotation",
            value: PRICING_DOCUMENT_ANNOTATIONS.ANNOTATED,
          },
        ],
        rates: {
          pages: { amount: 0.005, unit: "page", per: 1, currency: "USD" },
        },
      },
    ],
    requiresRuleMatch: true,
    usageMode: "metered",
    comparison: { meter: "pages" },
    groupMultiplier: "included",
    source: { kind: "catalog" },
    issues: [],
  }
  function OcrComparison() {
    const [settings, onChange] = useState<ModelPricingScenarioSettings>({
      ...createDefaultPricingScenario(),
      taskUsage: { pages: 10 },
    })
    const quote = quoteModelPrice(
      ocr,
      resolvePricingScenario(settings, {
        input: 1,
        output: null,
        cacheRead: null,
        cacheWrite: null,
      }),
      { currency: "USD" },
    )
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[ocr]}
        />
        <output data-testid="ocr-quote">{quote.amount ?? "unknown"}</output>
      </>
    )
  }
  render(<OcrComparison />)
  expect(await screen.findByTestId("ocr-quote")).toHaveTextContent("unknown")
  await user.click(screen.getByText("modelList:scenario.groups.other"))
  await user.click(
    screen.getByRole("combobox", {
      name: "modelList:scenario.documentAnnotation",
    }),
  )
  await user.click(
    screen.getByRole("option", {
      name: "modelList:scenario.annotatedDocument",
    }),
  )
  expect(screen.getByTestId("ocr-quote")).toHaveTextContent("0.005")
})

it("lets video mode and audio selection recover a duration-bound quote without image area controls", async () => {
  const user = userEvent.setup()
  const video: PricingPlan = {
    rates: {},
    rules: ["without-audio", "with-audio"].map((value, index) => ({
      id: value,
      conditions: [
        { kind: "selection", axis: "videoAudio", value },
        { kind: "selection", axis: "videoMode", value: "pro" },
        { kind: "measurement", axis: "videoSeconds", eq: 5 },
      ],
      rates: {
        videoSeconds: {
          amount: index === 0 ? 0.091 : 0.182,
          currency: "USD",
          unit: "second",
          per: 1,
        },
      },
    })),
    usageMode: "metered",
    comparison: { meter: "videoSeconds" },
    requiresRuleMatch: true,
    source: { kind: "catalog" },
    groupMultiplier: "included",
    issues: [],
  }
  function VideoComparison() {
    const [settings, onChange] = useState<ModelPricingScenarioSettings>({
      ...createDefaultPricingScenario(),
      taskUsage: { videoSeconds: 5 },
    })
    const quote = quoteModelPrice(
      video,
      resolvePricingScenario(settings, {
        input: 1,
        output: null,
        cacheRead: null,
        cacheWrite: null,
      }),
    )
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[video]}
        />
        <output data-testid="audio-quote">{quote.amount ?? "unknown"}</output>
      </>
    )
  }
  render(<VideoComparison />)
  expect(await screen.findByTestId("audio-quote")).toHaveTextContent("unknown")
  expect(
    screen.queryByText("modelList:scenario.groups.image"),
  ).not.toBeInTheDocument()
  await user.click(screen.getByText("modelList:scenario.groups.video"))
  await user.click(
    screen.getByRole("combobox", { name: "modelList:scenario.videoMode" }),
  )
  await user.click(screen.getByRole("option", { name: "pro" }))
  await user.click(
    screen.getByRole("combobox", { name: "modelList:scenario.videoAudio" }),
  )
  await user.click(
    screen.getByRole("option", { name: "modelList:scenario.withAudio" }),
  )
  expect(screen.getByTestId("audio-quote")).toHaveTextContent("0.182")
})
it("clears a rejected quantity draft even when the committed value is already empty", async () => {
  const user = userEvent.setup()
  function EmptyQuantity() {
    const [settings, onChange] = useState({
      ...createDefaultPricingScenario(),
      inputTokens: undefined as number | undefined,
    })
    return (
      <PricingScenarioControls
        settings={settings}
        onChange={onChange}
        plans={[plan]}
      />
    )
  }
  render(<EmptyQuantity />)
  await user.click(
    await screen.findByText("modelList:priceComparison.customize"),
  )
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  const input = screen.getByRole("spinbutton", {
    name: "modelList:scenario.input",
  })
  await user.type(input, "-10")
  await user.tab()
  expect(input).toHaveValue(null)
  await user.type(input, "12")
  await user.tab()
  expect(input).toHaveValue(12)
})
it("recovers a protocol-dependent cache quote by focusing and selecting its response format", async () => {
  const user = userEvent.setup()
  const protocolPlan: PricingPlan = {
    ...plan,
    serviceTiers: undefined,
    requiresRuleMatch: true,
    rates: {},
    rules: [
      {
        id: "protocol",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            min: 0,
            inputTokenDeductions: {
              openai: [],
              anthropic: [PRICING_METERS.CACHE_READ],
            },
          },
        ],
        rates: { input: plan.rates.input!, cacheRead: plan.rates.input! },
      },
    ],
  }
  function ProtocolComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    return (
      <PricingScenarioNavigation onConfigure={() => {}}>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[protocolPlan]}
        />
        <ModelPriceQuote
          quote={quoteModelPrice(
            protocolPlan,
            resolvePricingScenario(settings, {
              input: 1,
              output: null,
              cacheRead: 1,
              cacheWrite: null,
            }),
          )}
        />
      </PricingScenarioNavigation>
    )
  }
  render(<ProtocolComparison />)
  await user.click(
    await screen.findByRole("button", { name: /modelList:scenario.configure/ }),
  )
  const format = screen.getByRole("combobox", {
    name: "modelList:scenario.responseFormat",
  })
  expect(format).toHaveFocus()
  await user.click(format)
  await user.click(await screen.findByRole("option", { name: "OpenAI" }))
  expect(screen.getByText("$1.000000")).toBeVisible()
  expect(
    screen.queryByRole("button", { name: /modelList:scenario.configure/ }),
  ).not.toBeInTheDocument()
})
it("can refill image quantity after filtering from metered images to a fixed image plan", async () => {
  const user = userEvent.setup()
  const imagePlan: PricingPlan = {
    ...plan,
    serviceTiers: undefined,
    usageMode: PRICING_USAGE_MODES.IMAGE,
    rules: [],
    rates: {
      image: {
        amount: 0.2,
        currency: "USD",
        unit: PRICE_RATE_UNITS.IMAGE,
        per: 1,
      },
    },
  }
  function ImageComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    const [fixed, setFixed] = useState(false)
    const current = fixed
      ? imagePlan
      : { ...imagePlan, comparison: { meter: PRICING_METERS.IMAGE } }
    return (
      <PricingScenarioNavigation onConfigure={() => {}}>
        <button onClick={() => setFixed(true)}>Only fixed images</button>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[current]}
        />
        <ModelPriceQuote
          quote={quoteModelPrice(
            current,
            resolvePricingScenario(settings, {
              input: 1,
              output: null,
              cacheRead: null,
              cacheWrite: null,
            }),
          )}
        />
      </PricingScenarioNavigation>
    )
  }
  render(<ImageComparison />)
  await user.click(await screen.findByText("modelList:scenario.groups.image"))
  await user.clear(
    screen.getByRole("spinbutton", { name: "modelList:scenario.outputImages" }),
  )
  await user.tab()
  await user.click(screen.getByRole("button", { name: "Only fixed images" }))
  await user.click(
    screen.getByRole("button", { name: /modelList:scenario.configure/ }),
  )
  const quantity = screen.getByRole("spinbutton", {
    name: "modelList:scenario.outputImages",
  })
  expect(quantity).toHaveFocus()
  await user.type(quantity, "2")
  await user.tab()
  expect(screen.getByText("$0.200000")).toBeVisible()
})
it("keeps effective task quantities and pricing time visible when conditions are folded", async () => {
  render(
    <PricingScenarioControls
      settings={{
        ...createDefaultPricingScenario(),
        taskUsage: { videoSeconds: 12 },
        at: "2026-09-09T04:00:00Z",
      }}
      onChange={() => {}}
      plans={[
        {
          ...plan,
          usageMode: PRICING_USAGE_MODES.METERED,
          comparison: { meter: PRICING_METERS.VIDEO_SECONDS },
          rates: {
            videoSeconds: {
              amount: 0.1,
              currency: "USD",
              unit: PRICE_RATE_UNITS.SECOND,
              per: 1,
            },
          },
          rules: [
            {
              id: "time",
              rates: {},
              conditions: [
                {
                  kind: PRICING_CONDITION_KINDS.UTC_WINDOW,
                  startMinute: 0,
                  endMinute: 1440,
                },
              ],
            },
          ],
        },
      ]}
    />,
  )
  expect(
    await screen.findByText("modelList:scenario.videoSeconds: 12"),
  ).toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.videoSeconds"),
  ).not.toBeVisible()
  expect(screen.getByText(/modelList:scenario.pricingTime:/)).toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.pricingTime"),
  ).not.toBeVisible()
})
it("focuses cache weights without changing the workload when the tier cache basis is unknown", async () => {
  const user = userEvent.setup()
  const cachePlan: PricingPlan = {
    ...plan,
    rules: [
      {
        ...atIndex(plan.rules, 0),
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS_CACHE_BASIS_UNKNOWN,
            min: 0,
          },
        ],
      },
    ],
  }
  function CacheComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    const [weights, setWeights] = useState<ModelPriceComparisonWeights>({
      input: 1,
      output: 1,
      cacheRead: 2,
      cacheWrite: 3,
    })
    return (
      <PricingScenarioNavigation onConfigure={() => {}}>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[cachePlan]}
        >
          {(conditions, summary) => (
            <PriceComparisonControls
              embedded
              conditionFields={conditions}
              conditionSummary={summary}
              presetId="custom"
              onPresetIdChange={() => {}}
              weights={weights}
              onWeightsChange={setWeights}
            />
          )}
        </PricingScenarioControls>
        <ModelPriceQuote
          quote={quoteModelPrice(
            cachePlan,
            resolvePricingScenario(settings, weights),
          )}
        />
      </PricingScenarioNavigation>
    )
  }
  render(<CacheComparison />)
  await user.click(
    await screen.findByRole("button", { name: /modelList:scenario.configure/ }),
  )
  const cacheRead = screen.getByRole("spinbutton", {
    name: "modelList:priceComparison.weights.cacheRead",
  })
  expect(cacheRead).toHaveFocus()
  expect(cacheRead).toHaveValue(2)
  expect(
    screen.getByRole("spinbutton", {
      name: "modelList:priceComparison.weights.cacheWrite",
    }),
  ).toHaveValue(3)
})
it("hides reference lengths for flat pricing even when a model has capacity limits", async () => {
  render(
    <PricingScenarioControls
      settings={createDefaultPricingScenario()}
      onChange={vi.fn()}
      plans={[
        {
          ...plan,
          rules: [],
          limits: { totalTokens: 8192, outputTokens: 4096 },
          serviceTiers: undefined,
        },
      ]}
    />,
  )
  await screen.findByText("modelList:scenario.tokenIndex")
  expect(
    screen.queryByLabelText("modelList:scenario.input"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByLabelText("modelList:scenario.output"),
  ).not.toBeInTheDocument()
})

it("shows only the length axis used by a pricing tier", async () => {
  render(
    <PricingScenarioControls
      settings={createDefaultPricingScenario()}
      onChange={vi.fn()}
      plans={[plan]}
    />,
  )
  await screen.findByLabelText("modelList:scenario.input")
  expect(
    screen.queryByLabelText("modelList:scenario.output"),
  ).not.toBeInTheDocument()
})
it("shares one resolution option and quote across provider notation variants", async () => {
  const user = userEvent.setup()
  const plans: PricingPlan[] = ["720P", "720p"].map((value) => ({
    rates: {},
    rules: [
      {
        id: "video",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.VIDEO_QUALITY,
            value,
          },
        ],
        rates: {
          videoSeconds: {
            amount: 0.1,
            currency: "USD",
            unit: PRICE_RATE_UNITS.SECOND,
            per: 1,
          },
        },
      },
    ],
    comparison: { meter: PRICING_METERS.VIDEO_SECONDS },
    usageMode: PRICING_USAGE_MODES.METERED,
    requiresRuleMatch: true,
    source: { kind: "account" },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    issues: [],
  }))
  function Comparison() {
    const [settings, onChange] = useState({
      ...createDefaultPricingScenario(),
      videoQuality: "720P",
    })
    return (
      <>
        <PricingScenarioControls
          plans={plans}
          settings={settings}
          onChange={(next) =>
            onChange({ ...next, videoQuality: next.videoQuality ?? "" })
          }
        />
        {plans.map((plan, index) => (
          <output key={index}>
            {
              quoteModelPrice(plan, {
                ...settings,
                usage: { input: 80, output: 20 },
              }).status
            }
          </output>
        ))}
      </>
    )
  }
  render(<Comparison />)
  expect(await screen.findAllByText("complete")).toHaveLength(2)
  await user.click(screen.getByText("modelList:scenario.groups.video"))
  const selector = screen.getByRole("combobox", {
    name: "modelList:scenario.videoQuality",
  })
  expect(selector).toHaveTextContent("720p")
  await user.click(selector)
  expect(screen.getAllByRole("option", { name: /^720p$/i })).toHaveLength(1)
  await user.click(
    screen.getByRole("option", { name: "modelList:scenario.unspecified" }),
  )
  expect(screen.getAllByText("unavailable")).toHaveLength(2)
  await user.click(selector)
  await user.click(screen.getByRole("option", { name: "720p" }))
  expect(screen.getAllByText("complete")).toHaveLength(2)
})
it("recovers missing image area with a dimension preset and recalculates task allowances", async () => {
  const imagePlan: PricingPlan = {
    usageMode: PRICING_USAGE_MODES.IMAGE,
    comparison: { meter: PRICING_METERS.IMAGE },
    rates: {
      referenceImage: {
        amount: 0.01,
        currency: "USD",
        unit: PRICE_RATE_UNITS.IMAGE,
        per: 1,
        freeQuantity: 3,
      },
    },
    rules: [
      {
        id: "small",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.MEASUREMENT,
            axis: PRICING_MEASUREMENT_AXES.IMAGE_MEGAPIXELS,
            lte: 2.36,
          },
        ],
        rates: {
          image: {
            amount: 0.05,
            currency: "USD",
            unit: PRICE_RATE_UNITS.IMAGE,
            per: 1,
          },
        },
      },
    ],
    source: { kind: PRICING_SOURCE_KINDS.CATALOG },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    issues: [],
    requiresRuleMatch: true,
  }
  function TaskComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    const [visible, setVisible] = useState(false)
    return (
      <PricingScenarioNavigation onConfigure={() => setVisible(true)}>
        {visible && (
          <PricingScenarioControls
            settings={settings}
            onChange={onChange}
            plans={[imagePlan]}
          />
        )}
        <ModelPriceQuote
          quote={quoteModelPrice(
            imagePlan,
            resolvePricingScenario(settings, {
              input: 1,
              output: 1,
              cacheRead: 0,
              cacheWrite: 0,
            }),
          )}
        />
      </PricingScenarioNavigation>
    )
  }
  const user = userEvent.setup()
  render(<TaskComparison />)
  await user.click(
    await screen.findByRole("button", {
      name: "modelList:scenario.configure · modelList:scenario.imageMegapixels",
    }),
  )
  expect(
    await screen.findByRole("spinbutton", {
      name: "modelList:scenario.imageMegapixels",
    }),
  ).toHaveFocus()
  await user.click(screen.getByRole("button", { name: "1536 × 1536" }))
  expect(await screen.findByText("$0.050000")).toBeVisible()
  const references = screen.getByRole("spinbutton", {
    name: "modelList:scenario.referenceImages",
  })
  await user.clear(references)
  await user.type(references, "5")
  await user.tab()
  expect(await screen.findByText("$0.070000")).toBeVisible()
  const outputs = screen.getByRole("spinbutton", {
    name: "modelList:scenario.outputImages",
  })
  await user.clear(outputs)
  await user.type(outputs, "2")
  await user.tab()
  expect(await screen.findByText("$0.060000")).toBeVisible()
  expect(
    screen.queryByRole("spinbutton", { name: "modelList:scenario.input" }),
  ).not.toBeInTheDocument()
})
it("derives video reference controls from the pricing rules and shows video output prices", async () => {
  const videoPlan: PricingPlan = {
    rates: {},
    usageMode: PRICING_USAGE_MODES.VIDEO,
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
    issues: [],
    requiresRuleMatch: true,
    rules: [
      {
        id: "reference",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.VIDEO_INPUT,
            value: PRICING_VIDEO_INPUTS.WITH_VIDEO,
          },
        ],
        rates: {
          videoOutput: {
            amount: 6,
            currency: "USD",
            unit: PRICE_RATE_UNITS.TOKEN,
            per: TOKENS_PER_MILLION,
          },
        },
      },
    ],
  }
  function VideoComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[videoPlan]}
        />
        <ModelPriceQuote
          quote={quoteModelPrice(
            videoPlan,
            resolvePricingScenario(settings, {
              input: 80,
              output: 20,
              cacheRead: 0,
              cacheWrite: 0,
            }),
          )}
        />
      </>
    )
  }
  render(<VideoComparison />)
  const user = userEvent.setup()
  await user.click(await screen.findByText("modelList:scenario.groups.video"))
  await user.click(
    await screen.findByRole("combobox", {
      name: "modelList:scenario.videoInput",
    }),
  )
  await user.click(
    await screen.findByRole("option", { name: "modelList:scenario.withVideo" }),
  )
  expect(await screen.findByText("$6.000000")).toBeVisible()
  expect(
    screen.queryByText("modelList:scenario.calculationHint"),
  ).not.toBeInTheDocument()
  expect(
    screen.getByText(/modelList:scenario.perMillionVideoTokens/),
  ).toBeVisible()
})
it("selects image size and displays a per-image quote without token weights", async () => {
  const imagePlan: PricingPlan = {
    usageMode: PRICING_USAGE_MODES.IMAGE,
    rates: {},
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
    issues: [],
    requiresRuleMatch: true,
    rules: [
      {
        id: PRICING_IMAGE_SIZES.K2,
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
            value: PRICING_IMAGE_SIZES.K2,
          },
        ],
        rates: {
          image: {
            amount: 0.2,
            currency: "USD",
            unit: PRICE_RATE_UNITS.IMAGE,
            per: 1,
          },
        },
      },
    ],
  }
  function ImageComparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    return (
      <>
        <PricingScenarioControls
          settings={settings}
          onChange={onChange}
          plans={[imagePlan]}
        />
        <ModelPriceQuote
          quote={quoteModelPrice(
            imagePlan,
            resolvePricingScenario(settings, {
              input: 80,
              output: 20,
              cacheRead: 0,
              cacheWrite: 0,
            }),
          )}
        />
      </>
    )
  }
  render(<ImageComparison />)
  const user = userEvent.setup()
  await user.click(await screen.findByText("modelList:scenario.groups.image"))
  await user.click(
    await screen.findByRole("combobox", {
      name: "modelList:scenario.imageSize",
    }),
  )
  await user.click(await screen.findByRole("option", { name: "2K" }))
  expect(await screen.findByText("$0.200000")).toBeVisible()
  expect(
    screen.getByText("/ modelList:scenario.compactRateUnits.image"),
  ).toBeVisible()
  expect(
    screen.queryByText("modelList:scenario.calculationHint"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByLabelText("modelList:scenario.input"),
  ).not.toBeInTheDocument()
})

it("opens hidden comparison controls and focuses the missing image size from its quote", async () => {
  const imagePlan: PricingPlan = {
    usageMode: PRICING_USAGE_MODES.IMAGE,
    rates: {},
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.ACCOUNT },
    issues: [],
    requiresRuleMatch: true,
    rules: [
      {
        id: PRICING_IMAGE_SIZES.K2,
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
            value: PRICING_IMAGE_SIZES.K2,
          },
        ],
        rates: {
          image: {
            amount: 0.2,
            currency: "USD",
            unit: PRICE_RATE_UNITS.IMAGE,
            per: 1,
          },
        },
      },
    ],
  }
  function Recovery() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    const [visible, setVisible] = useState(false)
    return (
      <PricingScenarioNavigation onConfigure={() => setVisible(true)}>
        {visible && (
          <PricingScenarioControls
            settings={settings}
            onChange={onChange}
            plans={[plan, imagePlan]}
          />
        )}
        <ModelPriceQuote
          quote={quoteModelPrice(
            imagePlan,
            resolvePricingScenario(settings, {
              input: 1,
              output: 1,
              cacheRead: 0,
              cacheWrite: 0,
            }),
          )}
        />
      </PricingScenarioNavigation>
    )
  }
  render(<Recovery />)
  const user = userEvent.setup()
  const initialUrl = window.location.href
  await user.click(
    await screen.findByRole("button", {
      name: "modelList:scenario.configure · modelList:scenario.imageSize",
    }),
  )
  const size = await screen.findByRole("combobox", {
    name: "modelList:scenario.imageSize",
  })
  expect(size).toBeVisible()
  expect(size).toHaveFocus()
  expect(window.location.href).toBe(initialUrl)
  await user.click(size)
  await user.click(await screen.findByRole("option", { name: "2K" }))
  expect(await screen.findByText("$0.200000")).toBeVisible()
  expect(
    screen.queryByRole("button", { name: /modelList:scenario.configure/ }),
  ).not.toBeInTheDocument()
})

const timePlan: PricingPlan = {
  ...plan,
  rules: [
    {
      id: "off-peak",
      conditions: [
        {
          kind: PRICING_CONDITION_KINDS.UTC_WINDOW,
          startMinute: 0,
          endMinute: 360,
        },
      ],
      rates: {
        input: {
          amount: 0.5,
          currency: "USD",
          unit: PRICE_RATE_UNITS.TOKEN,
          per: TOKENS_PER_MILLION,
        },
      },
    },
  ],
}
function Comparison() {
  const [settings, setSettings] = useState(createDefaultPricingScenario)
  const [weights, setWeights] = useState<ModelPriceComparisonWeights>({
    input: 1,
    output: 1,
    cacheRead: null,
    cacheWrite: null,
  })
  return (
    <PricingScenarioNavigation onConfigure={() => {}}>
      <PricingScenarioControls
        settings={settings}
        onChange={setSettings}
        plans={[plan]}
      >
        {(conditions, summary) => (
          <PriceComparisonControls
            embedded
            presetId="custom"
            onPresetIdChange={() => {}}
            weights={weights}
            onWeightsChange={setWeights}
            conditionFields={conditions}
            conditionSummary={summary}
          />
        )}
      </PricingScenarioControls>
      <ModelPriceQuote
        quote={quoteModelPrice(plan, resolvePricingScenario(settings, weights))}
      />
    </PricingScenarioNavigation>
  )
}
it("starts with a usable comparison and reveals only the selected condition group", async () => {
  const user = userEvent.setup()
  render(<Comparison />)
  expect(await screen.findByText("$1.500000")).toBeVisible()
  expect(
    screen.getByRole("heading", { name: "modelList:scenario.tokenIndex" }),
  ).toBeVisible()
  expect(
    screen.queryByText("modelList:scenario.request"),
  ).not.toBeInTheDocument()
  expect(screen.getByLabelText("modelList:scenario.input")).not.toBeVisible()
  await user.click(screen.getByText("modelList:priceComparison.customize"))
  expect(screen.getByLabelText("modelList:scenario.input")).not.toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.serviceTier"),
  ).not.toBeVisible()
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  expect(screen.getByLabelText("modelList:scenario.input")).toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.serviceTier"),
  ).not.toBeVisible()
  await user.click(screen.getByText("modelList:scenario.groups.other"))
  expect(screen.getByLabelText("modelList:scenario.serviceTier")).toBeVisible()
})
it("updates the same comparison and active tier when the representative length changes", async () => {
  const user = userEvent.setup()
  render(<Comparison />)
  await user.click(
    await screen.findByText("modelList:priceComparison.customize"),
  )
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  const input = screen.getByLabelText("modelList:scenario.input")
  await user.clear(input)
  await user.type(input, "100001")
  await user.tab()
  expect(screen.getByText("$2.500000")).toBeVisible()
  expect(screen.getByText(/modelList:scenario.currentTier/)).toBeVisible()
  expect(screen.getAllByText("50%")).toHaveLength(2)
})
it("keeps available output costs and source prices when a tier length is missing", async () => {
  const user = userEvent.setup()
  render(<Comparison />)
  await user.click(
    await screen.findByText("modelList:priceComparison.customize"),
  )
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  await user.clear(screen.getByLabelText("modelList:scenario.input"))
  await user.tab()
  expect(screen.getByText("$1.000000")).toBeVisible()
  expect(screen.getByText("modelList:scenario.knownPrice")).toBeVisible()
  expect(screen.getByText("modelList:scenario.publishedPrices")).toBeVisible()
})
it("reopens the missing tier condition locally without exposing unrelated settings", async () => {
  const user = userEvent.setup()
  render(<Comparison />)
  await user.click(
    await screen.findByText("modelList:priceComparison.customize"),
  )
  await user.click(screen.getByText("modelList:scenario.groups.tiers"))
  await user.clear(screen.getByLabelText("modelList:scenario.input"))
  await user.tab()
  await user.click(screen.getByText("modelList:priceComparison.customize"))
  const controls = screen.getByRole("region", {
    name: "modelList:scenario.configure",
  })
  controls.scrollIntoView = vi.fn()
  const oldUrl = window.location.href
  await user.click(
    screen.getByRole("button", {
      name: "modelList:scenario.configure · modelList:scenario.input",
    }),
  )
  expect(window.location.href).toBe(oldUrl)
  expect(screen.getByLabelText("modelList:scenario.input")).toHaveFocus()
  expect(screen.getByLabelText("modelList:scenario.input")).toBeVisible()
  expect(
    screen.getByLabelText("modelList:scenario.serviceTier"),
  ).not.toBeVisible()
})
it("omits conditions that no listed model uses", async () => {
  render(
    <PricingScenarioControls
      settings={createDefaultPricingScenario()}
      onChange={() => {}}
      plans={[]}
    >
      {() => <p>Preset comparison</p>}
    </PricingScenarioControls>,
  )
  expect(await screen.findByText("Preset comparison")).toBeVisible()
  expect(
    screen.queryByLabelText("modelList:scenario.input"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByLabelText("modelList:scenario.serviceTier"),
  ).not.toBeInTheDocument()
})

it("lets people choose the time used by time-based price rules", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <PricingScenarioControls
      settings={{
        ...createDefaultPricingScenario(),
        at: new Date("2026-09-09T08:00").toISOString(),
      }}
      onChange={onChange}
      plans={[timePlan]}
    >
      {(conditions) => conditions}
    </PricingScenarioControls>,
  )

  await user.click(await screen.findByText("modelList:scenario.groups.other"))
  const trigger = screen.getByRole("button", {
    name: "modelList:scenario.pricingTime",
  })
  expect(trigger).toHaveAccessibleDescription(
    /modelList:scenario.pricingTimeEffect/,
  )
  await user.click(trigger)
  await user.click(screen.getByRole("button", { name: /September 10th, 2026/ }))
  fireEvent.change(screen.getByLabelText("common:datePicker.time"), {
    target: { value: "08:30" },
  })
  expect(onChange).not.toHaveBeenCalled()
  await user.click(screen.getByText("modelList:scenario.pricingTimeEffect"))

  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({
      at: new Date("2026-09-10T08:30").toISOString(),
    }),
  )
  expect(
    screen.queryByText("modelList:scenario.updateTime"),
  ).not.toBeInTheDocument()
})

it("does not reprice when the time picker closes without a change", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <PricingScenarioControls
      settings={{
        ...createDefaultPricingScenario(),
        at: "2026-09-09T04:00:00.000Z",
      }}
      onChange={onChange}
      plans={[timePlan]}
    >
      {(conditions) => conditions}
    </PricingScenarioControls>,
  )
  await user.click(await screen.findByText("modelList:scenario.groups.other"))
  const trigger = screen.getByRole("button", {
    name: "modelList:scenario.pricingTime",
  })
  await user.click(trigger)
  await user.keyboard("{Escape}")
  expect(trigger).toHaveFocus()
  expect(onChange).not.toHaveBeenCalled()
})

it("shows an empty time-picker value when saved pricing time is invalid", async () => {
  const user = userEvent.setup()
  render(
    <PricingScenarioControls
      settings={{ ...createDefaultPricingScenario(), at: "invalid-date" }}
      onChange={vi.fn()}
      plans={[timePlan]}
    >
      {(conditions) => conditions}
    </PricingScenarioControls>,
  )

  await user.click(await screen.findByText("modelList:scenario.groups.other"))
  const trigger = screen.getByRole("button", {
    name: "modelList:scenario.pricingTime",
  })
  expect(trigger).toHaveTextContent("common:datePicker.placeholder")
})

it("navigates to missing image quality, highlights it and quotes the selected tier", async () => {
  const qualityPlan: PricingPlan = {
    rates: {},
    usageMode: PRICING_USAGE_MODES.IMAGE,
    requiresRuleMatch: true,
    rules: [
      {
        id: "quality",
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.IMAGE_QUALITY,
            value: "Quality",
          },
        ],
        rates: {
          image: {
            amount: 0.09,
            currency: "USD",
            unit: PRICE_RATE_UNITS.IMAGE,
            per: 1,
          },
        },
      },
    ],
    source: { kind: PRICING_SOURCE_KINDS.CATALOG },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    issues: [],
  }
  function Comparison() {
    const [settings, onChange] = useState(createDefaultPricingScenario)
    const [visible, setVisible] = useState(false)
    return (
      <PricingScenarioNavigation onConfigure={() => setVisible(true)}>
        {visible && (
          <PricingScenarioControls
            settings={settings}
            onChange={onChange}
            plans={[qualityPlan]}
          />
        )}
        <ModelPriceQuote
          quote={quoteModelPrice(qualityPlan, {
            ...settings,
            purpose: PRICING_PURPOSES.TOKEN_INDEX,
            usage: {},
          })}
        />
      </PricingScenarioNavigation>
    )
  }
  const user = userEvent.setup()
  render(<Comparison />)
  await user.click(
    await screen.findByRole("button", {
      name: "modelList:scenario.configure · modelList:scenario.imageQuality",
    }),
  )
  const selector = await screen.findByRole("combobox", {
    name: "modelList:scenario.imageQuality",
  })
  expect(selector).toHaveFocus()
  expect(selector).toHaveAttribute("data-pricing-highlight", "true")
  await user.click(selector)
  await user.click(await screen.findByRole("option", { name: "Quality" }))
  expect(await screen.findByText("$0.090000")).toBeVisible()
})

it.each(["pages", PRICING_METERS.OUTPUT_MEGAPIXELS] as const)(
  "recovers a cleared %s quantity through diagnostics",
  async (meter) => {
    const measuredPlan: PricingPlan = {
      rates: {
        [meter]: {
          amount: 0.025,
          currency: "USD",
          unit:
            meter === PRICING_METERS.PAGES
              ? PRICE_RATE_UNITS.PAGE
              : PRICE_RATE_UNITS.MEGAPIXEL,
          per: 1,
        },
      },
      comparison: { meter },
      usageMode: PRICING_USAGE_MODES.METERED,
      rules: [],
      source: { kind: PRICING_SOURCE_KINDS.CATALOG },
      groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
      issues: [],
    }
    function Comparison() {
      const [settings, onChange] = useState(createDefaultPricingScenario)
      return (
        <PricingScenarioNavigation onConfigure={() => {}}>
          <PricingScenarioControls
            settings={settings}
            onChange={onChange}
            plans={[measuredPlan]}
          />
          <ModelPriceQuote
            quote={quoteModelPrice(measuredPlan, {
              ...settings,
              purpose: PRICING_PURPOSES.TOKEN_INDEX,
              usage: {},
            })}
          />
        </PricingScenarioNavigation>
      )
    }
    const user = userEvent.setup()
    render(<Comparison />)
    const groupLabel =
      meter === PRICING_METERS.PAGES
        ? "modelList:scenario.groups.other"
        : "modelList:scenario.groups.image"
    await user.click(await screen.findByText(groupLabel))
    const input = await screen.findByRole("spinbutton", {
      name: `modelList:scenario.${meter}`,
    })
    expect(input).toHaveValue(1)
    await user.clear(input)
    await user.tab()
    await user.click(screen.getByText(groupLabel))
    expect(input).not.toBeVisible()
    await user.click(
      await screen.findByRole("button", {
        name: `modelList:scenario.configure · modelList:scenario.${meter}`,
      }),
    )
    expect(input).toHaveFocus()
    expect(input).toHaveAttribute("data-pricing-highlight", "true")
    await user.type(input, meter === PRICING_METERS.PAGES ? "3" : "2.5")
    await user.tab()
    expect(await screen.findByText("$0.025000")).toBeVisible()
    expect(input).toHaveValue(meter === "pages" ? 3 : 2.5)
  },
)
