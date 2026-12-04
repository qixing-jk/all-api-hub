import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { MODEL_LIST_GROUP_SELECTION_SCOPES } from "~/features/ModelList/groups/groupSelectionScopes"
import { ModelItemDescription } from "~/features/ModelList/presentation/ModelItem/ModelItemDescription"
import { ModelItemPerCallPricingView } from "~/features/ModelList/presentation/ModelItem/ModelItemPerCallPricingView"
import { PriceView } from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import { ModelItemPricing } from "~/features/ModelList/presentation/ModelItem/ModelItemPricing"
import { ModelItemTokenPricingDetails } from "~/features/ModelList/presentation/ModelItem/ModelItemTokenPricingDetails"
import { ModelPresentationSummary } from "~/features/ModelList/presentation/ModelItem/ModelPresentationFacts"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import { DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS } from "~/features/ModelList/pricing/priceComparison"
import { createKimiOpenPlatformProviderModelCatalog } from "~/services/apiAdapters/kimiOpenPlatform/providerModelCatalog"
import { normalizeOpenRouterPricingPlan } from "~/services/apiAdapters/openrouter/models/pricingPlan"
import * as kimiService from "~/services/apiService/kimiOpenPlatform"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  MODEL_UNAVAILABLE_PRICE_REASONS,
  type ModelPricing,
  type ModelUnavailablePriceReason,
} from "~/services/modelList/pricingModel"
import { resolveCanonicalPricingPlan } from "~/services/modelPricing/canonicalPricingPlan"
import {
  CALCULATED_PRICE_KINDS,
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_ISSUE_CODES,
  PRICING_ISSUE_REASONS,
  PRICING_PURPOSES,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_NOTE_KINDS,
  PRICING_USAGE_MODES,
  QUOTE_STATUSES,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { readPublishedPricing } from "~/services/modelPricing/publishedPricing"
import {
  QUOTA_COMPARISON_SCOPES,
  QUOTA_ROUNDING_MODES,
} from "~/services/modelPricing/quotaPricing"
import { quoteCanonicalModelPrice } from "~/services/modelPricing/quoteCanonicalModelPrice"
import { quoteModelPrice } from "~/services/modelPricing/quoteModelPrice"
import { calculateModelPrice } from "~/services/models/utils/modelPricing"
import { render as appRender } from "~~/tests/test-utils/render"

import qulinkGptImage2 from "../../fixtures/qulink-gpt-image-2.json"

it.each([
  ["request", "25 credits / scenario.requestUnit", "text-pricing-per-call"],
  ["token", "25 credits/M", "text-pricing-input"],
  ["second", "25 credits / scenario.second", "text-pricing-per-call"],
] as const)(
  "renders a published %s rate in the compact price row",
  (unit, value, color) => {
    render(
      <ModelItemPricing
        model={createModel({
          presentation: {
            publishedRate: {
              group: { fallback: "Default" },
              asset: {
                id: "https://example.invalid/credits",
                label: "Credit",
                displayScale: 1,
                displayLabel: "credits",
              },
              amount: 25,
              unit,
            },
          },
        })}
        calculatedPrice={{ kind: "unavailable", billingMode: "token" }}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showPricing={false}
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(priceText(value)).toHaveClass(color)
    if (unit === "request")
      expect(screen.getByText("scenario.rateItems.request")).toBeVisible()
    expect(screen.queryByText(/displayFacts.publishedRate|Default/)).toBeNull()
    expect(screen.queryByText(/¥|lowestPrice/)).toBeNull()
  },
)

it("uses the same token meter labels for native input, output, and cache rates", () => {
  render(
    <ModelItemPricing
      model={createModel({
        presentation: {
          publishedRate: {
            group: { fallback: "OpenAI" },
            asset: {
              id: "https://gptgod.online/credits",
              label: "Credit",
              displayScale: 1,
              displayLabel: "credits",
            },
            unit: "token",
            tokenRates: {
              input: { amount: 600_000, per: 1_000_000 },
              output: { amount: 1_800_000, per: 1_000_000 },
              cacheRead: { amount: 150_000, per: 1_000_000 },
            },
          },
        },
      })}
      calculatedPrice={{ kind: "unavailable", billingMode: "token" }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.CNY }}
      showPricing={false}
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(priceText("600,000 credits/M")).toHaveClass("text-pricing-input")
  expect(priceText("1,800,000 credits/M")).toHaveClass("text-pricing-output")
  expect(priceText("150,000 credits/M")).toHaveClass("text-pricing-cache-read")
})

it("shows published dollar rates with New API's token meter labels and units", () => {
  const rate = {
    amount: 15,
    currency: "USD",
    unit: "token",
    per: 1_000_000,
  } as const
  render(
    <ModelItemPricing
      model={createModel({
        presentation: {
          publishedRate: {
            group: { fallback: "Default" },
            rates: { input: rate, output: { ...rate, amount: 60 } },
          },
        },
      })}
      calculatedPrice={{ kind: "unavailable", billingMode: "token" }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing={false}
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(screen.getByText("scenario.meters.input")).toBeVisible()
  expect(screen.getByText("scenario.meters.output")).toBeVisible()
  expect(priceText("USD:15/M")).toHaveClass("text-pricing-input")
  expect(priceText("USD:60/M")).toHaveClass("text-pricing-output")
  expect(screen.queryByText(/displayFacts.publishedRate|Default/)).toBeNull()
})

const priceText = (value: string) =>
  screen.getByText(
    (_text, element) =>
      element?.tagName === "SPAN" && element.textContent === value,
  )

it("retains flat cache lifetimes through both the price summary and token details", () => {
  isTokenBillingTypeMock.mockReturnValueOnce(true)
  const model = createModel({
    token_price_usd_per_million: {
      input: 1,
      output: 2,
      cache_write_1h: 0,
      cache_write_12h: 4,
    },
  })
  const calculatedPrice = calculateModelPrice(model, 1)
  const { rerender } = render(
    <ModelItemPricing
      model={model}
      calculatedPrice={calculatedPrice}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(priceText("USD:0/M")).toBeVisible()
  expect(priceText("USD:4/M")).toBeVisible()
  rerender(<ModelItemTokenPricingDetails calculatedPrice={calculatedPrice} />)
  expect(screen.getByText(/scenario.cacheWrite1h/)).toBeVisible()
  expect(screen.getByText(/scenario.cacheWrite12h/)).toBeVisible()
})

it("shows one currency and one group badge for calculated per-call pricing", () => {
  render(
    <ModelItemPricing
      model={createModel({
        pricingPlansByGroup: {
          standard: {
            rates: {
              request: { amount: 0.12, currency: "CNY", unit: "request" },
            },
            rules: [],
            groupMultiplier: "included",
            usageMode: "request",
            source: { kind: "catalog" },
            issues: [],
          },
        },
        groupDisplayNames: { standard: "Default" },
      })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.PER_CALL,
        usdPerCall: 0.0167,
      }}
      exchangeRate={7.2}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      effectiveGroup="standard"
      showsOptimalGroup
      groupRatios={{}}
    />,
  )

  expect(priceText("USD:0.0167 / scenario.requestUnit")).toBeVisible()
  expect(screen.getByText("optimalGroup:Default")).toBeVisible()
  expect(screen.queryByText("Default")).not.toBeInTheDocument()
  expect(screen.queryByText(/^CNY:/)).not.toBeInTheDocument()
})

it("describes the missing route quote without dismissing independent reference rates", () => {
  render(
    <ModelItemPricing
      model={createModel({
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
        publishedOffers: [
          {
            scope: { kind: "reference", id: "ref", label: "image" },
            billingType: 1,
            publishedUnitPrices: qulinkGptImage2.publishedUnitPrices,
          },
        ],
      })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
        isComparisonActive: false,
      }}
      isRouteOffer
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(screen.getByText("groupQuotes.routeNoQuote")).toBeVisible()
  expect(
    screen.queryByText("unavailablePriceReasons.officialPriceMissing"),
  ).not.toBeInTheDocument()
})
it("shows Qulink native image prices in points per image", () => {
  render(
    <ModelItemPricing
      model={createModel({
        ...qulinkGptImage2,
      })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
        isComparisonActive: false,
      }}
      exchangeRate={1}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("12 points")).toBeVisible()
  expect(screen.getAllByText("6 points")).toHaveLength(2)
  expect(screen.getByText("12 points").parentElement).toHaveTextContent(
    "12 points / scenario.compactRateUnits.image",
  )
  expect(screen.getAllByText("6 points")[0]?.parentElement).toHaveTextContent(
    "6 points / scenario.compactRateUnits.image",
  )
  expect(screen.getAllByText("6 points")[1]?.parentElement).toHaveTextContent(
    "6 points / scenario.compactRateUnits.image",
  )
  expect(screen.getByText("scenario.rateItems.image")).toBeVisible()
  expect(screen.getByText("scenario.rateItems.outputImage")).toBeVisible()
  expect(screen.getByText("scenario.rateItems.referenceImage")).toBeVisible()
  expect(
    screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).not.toBeInTheDocument()
})

it("identifies an unknown published unit without suggesting a refresh", () => {
  const [imageRate] = qulinkGptImage2.publishedUnitPrices
  render(
    <ModelItemPricing
      model={createModel({
        publishedUnitPrices: [
          { ...imageRate!, unit: "fortnight" } as unknown as NonNullable<
            ModelPricing["publishedUnitPrices"]
          >[number],
        ],
      })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
      }}
      exchangeRate={1}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("scenario.unrecognizedRateUnit")).toBeVisible()
  expect(
    screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).not.toBeInTheDocument()
})

it("shows published image prices with a specific comparison unavailability reason", () => {
  render(
    <ModelItemPricing
      model={createModel(qulinkGptImage2)}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
        reason: MODEL_UNAVAILABLE_PRICE_REASONS.GROUP_RATIO_UNAVAILABLE,
      }}
      exchangeRate={1}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("12 points")).toBeVisible()
  expect(
    screen.getByText("unavailablePriceReasons.groupRatioUnavailable"),
  ).toBeVisible()
})

it.each([
  { showCny: false, amount: "USD:0.015", otherCurrency: /CNY:/ },
  { showCny: true, amount: "CNY:0.12", otherCurrency: /USD:/ },
])(
  "shows only $amount for published per-call pricing",
  ({ showCny, amount, otherCurrency }) => {
    const request = {
      amount: 0.12,
      currency: "CNY",
      unit: "request",
      per: 1,
    } as const
    render(
      <ModelItemPricing
        model={createModel({
          pricingPlansByGroup: {
            standard: {
              rates: { request },
              rules: [],
              groupMultiplier: "included",
              usageMode: "request",
              source: { kind: "catalog" },
              issues: [],
            },
          },
          groupDisplayNames: { standard: "Default" },
        })}
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          billingMode: "per-call",
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [{ id: "base", conditions: [], rates: { request } }],
          },
        }}
        exchangeRate={8}
        priceDisplay={{ target: showCny ? "CNY" : "USD" }}
        showPricing
        isAvailableForUser
        effectiveGroup="standard"
        showsOptimalGroup
        groupRatios={{}}
      />,
    )

    expect(priceText(`${amount} / scenario.requestUnit`)).toBeVisible()
    expect(screen.getByText("scenario.rateItems.request")).toBeVisible()
    expect(screen.getByText("optimalGroup:Default")).toBeVisible()
    expect(screen.queryByText(/^Default · /)).not.toBeInTheDocument()
    expect(screen.queryByText(otherCurrency)).not.toBeInTheDocument()
  },
)

it("identifies image and reference-image charges with the same unit", () => {
  const image = {
    amount: 0.0347,
    currency: "USD",
    unit: "image",
    per: 1,
  } as const
  render(
    <ModelItemPricing
      model={createModel({ quota_type: 1 })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
        isComparisonActive: false,
        publishedPricing: {
          source: { kind: "catalog" },
          schedule: [
            {
              id: "base",
              conditions: [],
              rates: {
                image,
                referenceImage: { ...image, amount: 0.01 },
              },
            },
          ],
        },
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("scenario.rateItems.image")).toBeVisible()
  expect(screen.getByText("scenario.rateItems.referenceImage")).toBeVisible()
  expect(
    priceText("USD:0.0347 / scenario.compactRateUnits.image"),
  ).toBeVisible()
  expect(priceText("USD:0.01 / scenario.compactRateUnits.image")).toBeVisible()
})

it("renders local pricing explanations through translation keys without labeling them as upstream prose", () => {
  render(
    <ModelItemPricing
      model={createModel({})}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "token",
        isComparisonActive: false,
        publishedPricing: {
          schedule: [],
          source: {
            kind: "catalog",
            notes: [{ kind: PRICING_SOURCE_NOTE_KINDS.AMBIGUOUS_CHARGES }],
          },
        },
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(screen.getByText("pricingNotes.ambiguousCharges")).toBeVisible()
  expect(
    screen.queryByText(/scenario.sitePricingDescription/),
  ).not.toBeInTheDocument()
})

it("directs users to the native quota description when a monetary price is unavailable", () => {
  render(
    <ModelItemPricing
      model={createModel({
        price_metadata: {
          source: "provider-catalog",
          precision: "unavailable",
          unavailable_reason: MODEL_UNAVAILABLE_PRICE_REASONS.NATIVE_QUOTA_ONLY,
        },
      })}
      calculatedPrice={{ kind: "unavailable", billingMode: "per-call" }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(
    screen.getByText("unavailablePriceReasons.nativeQuotaOnly"),
  ).toBeVisible()
  expect(
    screen.queryByText("unavailablePriceReasons.officialPriceMissing"),
  ).toBeNull()
})

const accountPricingUrl = "https://example.test/pricing?search=expression-model"

function renderUnresolvedPricing({
  reason,
  url,
  metadataUrl,
  unavailableReason,
  plan = {
    rates: {},
    rules: [],
    groupMultiplier: "pending",
    source: { kind: "account" },
    issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE, reason }],
  },
}: {
  reason?: PricingPlan["issues"][number]["reason"]
  url?: string
  metadataUrl?: string
  unavailableReason?: ModelUnavailablePriceReason
  plan?: PricingPlan | null
}) {
  const model = createModel({
    pricingPlan: plan ?? undefined,
    price_metadata: {
      source: "none",
      precision: "unavailable",
      source_url: metadataUrl,
      unavailable_reason: unavailableReason,
    },
  })
  const publishedPricing = readPublishedPricing(
    resolveCanonicalPricingPlan(model, 1),
    1,
  )
  render(
    <ModelItemPricing
      model={model}
      calculatedPrice={{
        kind: "unavailable",
        billingMode: "token",
        isComparisonActive: false,
        publishedPricing: {
          ...publishedPricing,
          source: { ...publishedPricing.source, url },
        },
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
}

it.each([...Object.values(PRICING_ISSUE_REASONS), undefined])(
  "keeps the account pricing source for an unsupported rule without rates (%s)",
  (reason) => {
    renderUnresolvedPricing({ reason, url: accountPricingUrl })
    expect(screen.getByText("scenario.unsupportedRule")).toBeVisible()
    expect(
      screen.getByRole("link", { name: "scenario.source" }),
    ).toHaveAttribute("href", accountPricingUrl)
    expect(screen.queryByRole("table")).toBeNull()
  },
)

it("prefers model metadata over the fallback source for an unsupported rule", () => {
  const metadataUrl = "https://example.test/specific-rule"
  renderUnresolvedPricing({ url: accountPricingUrl, metadataUrl })
  expect(screen.getByRole("link")).toHaveAttribute("href", metadataUrl)
})

it("keeps the source alongside a more specific reason for unavailability", () => {
  renderUnresolvedPricing({
    url: accountPricingUrl,
    unavailableReason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
  })
  expect(screen.getByText("noUsableGroupsForModel")).toBeVisible()
  expect(screen.getByRole("link")).toHaveAttribute("href", accountPricingUrl)
})

it("labels an unpublished pricing rule without claiming a usable price", () => {
  renderUnresolvedPricing({
    unavailableReason:
      MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_RULES_UNAVAILABLE,
  })
  expect(screen.getByText("groupQuotes.unpublished")).toBeVisible()
})

it("omits the pricing link for an unsupported rule without a source", () => {
  renderUnresolvedPricing({})
  expect(screen.queryByRole("link")).toBeNull()
})

it("does not treat a catalog without pricing as an unresolved account rule", () => {
  renderUnresolvedPricing({
    plan: normalizeOpenRouterPricingPlan(undefined),
    url: "https://openrouter.ai/demo/specs",
    unavailableReason: MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
  })
  expect(
    screen.getByText("unavailablePriceReasons.officialPriceMissing"),
  ).toBeVisible()
  expect(screen.queryByRole("link")).toBeNull()
})

it("does not turn a synthetic missing-price plan into an account pricing link", () => {
  renderUnresolvedPricing({ plan: null, url: accountPricingUrl })
  expect(
    screen.getByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).toBeVisible()
  expect(screen.queryByRole("link")).toBeNull()
})

it("shows the declared billing reason and source for an empty structured schedule without asking to load it", () => {
  const source = {
    kind: "catalog" as const,
    rulesUnavailable: true,
    url: "https://api.aimlapi.com/v1/models?include=pricing",
    pricingDescription: { en: "Runtime billing has no upfront formula." },
  }
  render(
    <ModelItemPricing
      model={createModel({
        pricingPlan: {
          rates: {},
          rules: [],
          groupMultiplier: "included",
          usageMode: "custom",
          source,
          issues: [],
        },
      })}
      calculatedPrice={{
        kind: "unavailable",
        billingMode: "token",
        isComparisonActive: false,
        publishedPricing: { source, schedule: [] },
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(
    screen.getByText(/Runtime billing has no upfront formula/),
  ).toBeVisible()
  expect(screen.getByRole("link", { name: "scenario.source" })).toHaveAttribute(
    "href",
    source.url,
  )
  expect(
    screen.queryByText("scenario.loadPricingDetails"),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).not.toBeInTheDocument()
})

it.each([
  "input",
  "videoSeconds",
  "audio",
  "image",
  "request",
  "videoInputTokens",
  "imageCache",
  "codeExecution",
] as const)(
  "shows published %s rates without a quote or category-specific price shape",
  (meter) => {
    const model = createModel({})
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          kind: "unavailable",
          billingMode: "token",
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              {
                id: "base",
                conditions: [],
                rates: {
                  [meter]: {
                    amount: 0.157,
                    currency: "USD",
                    per:
                      meter === "videoInputTokens" || meter === "imageCache"
                        ? 1000000
                        : 1,
                    unit:
                      meter === "videoInputTokens" || meter === "imageCache"
                        ? "token"
                        : meter === "codeExecution"
                          ? "request"
                          : "second",
                  },
                },
              },
            ],
          },
        }}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(screen.getByText(/0.157/)).toBeVisible()
    if (["videoInputTokens", "imageCache", "codeExecution"].includes(meter))
      expect(screen.getByText(`scenario.${meter}`)).toBeVisible()
    expect(
      screen.queryByText("scenario.noComparisonPrice"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /scenario.configure/ }),
    ).not.toBeInTheDocument()
  },
)

it.each([
  { videoQuality: undefined, precision: "exact" as const },
  { videoQuality: "720p", precision: "estimated" as const },
])(
  "browses all published video prices and preserves $precision evidence without comparison settings",
  async ({ videoQuality, precision }) => {
    const rate = (amount: number) => ({
      amount,
      currency: "USD" as const,
      unit: "second" as const,
      per: 1,
    })
    const model = createModel({
      price_metadata: { source: "provider-catalog", precision },
      pricingPlan: {
        rates: {},
        requiresRuleMatch: true,
        rules: [
          {
            id: "720p",
            conditions: [
              { kind: "selection", axis: "videoQuality", value: "720p" },
            ],
            rates: { videoSeconds: rate(0.157) },
          },
          {
            id: "1080p",
            conditions: [
              { kind: "selection", axis: "videoQuality", value: "1080p" },
            ],
            rates: { videoSeconds: rate(0.235) },
          },
        ],
        usageMode: "metered",
        comparison: { meter: "videoSeconds" },
        issues:
          precision === "estimated"
            ? [{ code: "unverified-axis", reason: "source-conflict" }]
            : [],
        groupMultiplier: "included",
        source: { kind: "catalog" },
      },
    })
    const quote = quoteCanonicalModelPrice(
      model,
      { purpose: "token-index", videoQuality, usage: {} },
      { currency: "USD" },
    )
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          ...calculateModelPrice(model, 1),
          quote,
          publishedPricing: readPublishedPricing(model.pricingPlan!, 1),
          isComparisonActive: false,
        }}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "scenario.viewPriceTiers" }))
    expect(screen.getByText("scenario.videoQuality: 720p")).toBeVisible()
    expect(screen.getByText("scenario.videoQuality: 1080p")).toBeVisible()
    expect(
      within(
        screen.getByRole("group", { name: "scenario.videoQuality: 720p" }),
      ).getByText(/0.157/),
    ).toBeVisible()
    expect(
      within(
        screen.getByRole("group", { name: "scenario.videoQuality: 1080p" }),
      ).getByText(/0.2350/),
    ).toBeVisible()
    if (precision === "estimated") {
      expect(screen.getByText("estimatedPrice")).toBeVisible()
      expect(screen.getByText("scenario.sourceConflict")).toBeVisible()
    } else {
      expect(screen.queryByText("estimatedPrice")).not.toBeInTheDocument()
      expect(
        screen.queryByText("scenario.sourceConflict"),
      ).not.toBeInTheDocument()
    }
    expect(
      screen.queryByText("scenario.calculationDetails"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("scenario.noComparisonPrice"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /scenario.configure/ }),
    ).not.toBeInTheDocument()
  },
)

it.each([false, true])(
  "shows published variable video rates with rule guidance (comparison=%s)",
  (isComparisonActive) => {
    const model = createModel({
      pricingPlan: {
        rates: {
          videoSeconds: {
            amount: 0.157,
            currency: "USD",
            unit: "second",
            per: 1,
          },
        },
        usageMode: "metered",
        comparison: { meter: "videoSeconds" },
        rules: [],
        issues: [],
        groupMultiplier: "included",
        source: { kind: "catalog", rulesUnavailable: true },
      },
      price_metadata: { source: "provider-catalog", precision: "unavailable" },
    })
    const quote = quoteCanonicalModelPrice(
      model,
      { purpose: "request", usage: { videoSeconds: 10 } },
      { currency: "USD" },
    )
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          ...calculateModelPrice(model, 1),
          quote,
          publishedPricing: {
            source: model.pricingPlan!.source,
            schedule: [
              { id: "base", conditions: [], rates: model.pricingPlan!.rates },
              ...model.pricingPlan!.rules,
            ],
          },
          isComparisonActive,
        }}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(screen.getByText(/0.157/)).toBeVisible()
    expect(
      screen.getByText("unavailablePriceReasons.pricingRulesUnavailable"),
    ).toBeVisible()
    expect(
      screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).not.toBeInTheDocument()
  },
)

it.each(["card", "details"])(
  "keeps partial token rates while hiding missing card rates and muting missing detail rates in %s",
  (view) => {
    const model = createModel({
      pricingPlan: {
        rates: {
          input: { amount: 0.07, currency: "USD", unit: "token", per: 1000000 },
          cacheRead: {
            amount: 0,
            currency: "USD",
            unit: "token",
            per: 1000000,
          },
        },
        rules: [],
        issues: [],
        source: { kind: "catalog" },
        groupMultiplier: "included",
      },
    })
    const price = calculateModelPrice(model, 1)
    render(
      view === "card" ? (
        <ModelItemPricing
          model={model}
          calculatedPrice={{ ...price, isComparisonActive: false }}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing
          isAvailableForUser
          groupRatios={{}}
        />
      ) : (
        <ModelItemTokenPricingDetails
          calculatedPrice={price}
          exchangeRate={7}
        />
      ),
    )
    if (view === "card") {
      expect(
        screen.queryByText("ui:billing.notProvided"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("scenario.meters.output"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("scenario.meters.cacheWrite"),
      ).not.toBeInTheDocument()
    } else {
      const missing = screen.getAllByText("ui:billing.notProvided")
      expect(missing).toHaveLength(2)
      missing.forEach((value) =>
        expect(value).toHaveClass("text-muted-foreground"),
      )
    }
    expect(
      screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).not.toBeInTheDocument()
    expect(
      view === "card"
        ? priceText("USD:0.07/M")
        : screen.getByText("USD: $0.0700"),
    ).toBeVisible()
    expect(
      view === "card" ? priceText("USD:0/M") : screen.getByText("USD: $0"),
    ).toBeVisible()
  },
)

it.each(["exact", "reference"])(
  "shows published prices without a confidence badge, including legacy cache (%s)",
  (precision) => {
    isTokenBillingTypeMock.mockReturnValue(true)
    const model = createModel({
      token_price_usd_per_million: { input: 2, output: 10 },
      price_metadata: { source: "provider-catalog", precision },
    })
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={createCalculatedPrice({ inputUSD: 2, outputUSD: 10 })}
        exchangeRate={7}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(screen.queryByText("referencePrice")).not.toBeInTheDocument()
    expect(priceText("USD:2/M")).toBeVisible()
    expect(priceText("USD:10/M")).toBeVisible()
    expect(screen.queryByText("estimatedPrice")).not.toBeInTheDocument()
  },
)

it("removes trailing zeroes from native CNY published request prices", () => {
  formatPriceCompactMock.mockReturnValueOnce("¥0.0150")

  render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              request: {
                amount: 0.015,
                currency: "CNY",
                unit: "request",
                per: 1,
              },
            },
          },
        ],
      }}
      compactRequestPrice
      priceDisplay={{ target: "CNY" }}
    />,
  )

  expect(priceText("¥0.015 / scenario.requestUnit")).toBeVisible()
})

it("warns when native token rates are available but the source omits billing rules", () => {
  const model = createModel({
    pricingPlan: {
      rates: {},
      rules: [],
      issues: [],
      source: { kind: "account", rulesUnavailable: true },
      groupMultiplier: "included",
    },
  })
  render(
    <ModelItemPricing
      model={model}
      calculatedPrice={{
        ...createCalculatedPrice(),
        perMillionTokens: {
          input: { amount: 2, currency: "USD" },
          output: { amount: 10, currency: "USD" },
        },
      }}
      exchangeRate={7}
      priceDisplay={{ target: "USD" }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(screen.getByText("referencePrice")).toBeVisible()
  expect(
    screen.getByText("unavailablePriceReasons.pricingRulesUnavailable"),
  ).toBeVisible()
  expect(priceText("USD:2/M")).toBeVisible()
})

it.each([true, false])(
  "shows native published USD rates normally (CNY=%s)",
  (showCny) => {
    const model = createModel({
      price_metadata: { source: "provider-catalog", precision: "exact" },
    })
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          ...createCalculatedPrice(),
          perMillionTokens: {
            input: { amount: 2, currency: "USD" },
            output: { amount: 10, currency: "USD" },
          },
        }}
        exchangeRate={7}
        priceDisplay={{ target: showCny ? "CNY" : "USD" }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(screen.queryByText("referencePrice")).not.toBeInTheDocument()
    expect(screen.queryByText("estimatedPrice")).not.toBeInTheDocument()
    if (showCny) expect(screen.getByText("convertedPrice")).toBeVisible()
    else expect(screen.queryByText("convertedPrice")).not.toBeInTheDocument()
  },
)

it.each([
  {
    sourceCurrency: "CNY" as const,
    showRealPrice: true,
    showsConversion: false,
  },
  {
    sourceCurrency: "CNY" as const,
    showRealPrice: false,
    showsConversion: true,
  },
  {
    sourceCurrency: "USD" as const,
    showRealPrice: true,
    showsConversion: true,
  },
  {
    sourceCurrency: "USD" as const,
    showRealPrice: false,
    showsConversion: false,
  },
])(
  "shows a published-price currency badge only when source and display currencies differ",
  ({ sourceCurrency, showRealPrice, showsConversion }) => {
    render(
      <ModelPublishedPricing
        pricing={{
          source: { kind: "catalog" },
          schedule: [
            {
              id: "base",
              conditions: [],
              rates: {
                request: {
                  amount: 0.015,
                  currency: sourceCurrency,
                  unit: "request",
                  per: 1,
                },
              },
            },
          ],
        }}
        exchangeRate={7.2}
        priceDisplay={{ target: showRealPrice ? "CNY" : "USD" }}
      />,
    )

    const badge = screen.queryByText(/scenario\.displayConversion/)
    if (showsConversion) expect(badge).toBeInTheDocument()
    else expect(badge).not.toBeInTheDocument()
  },
)

it("labels a quote when its model pricing plan has incomplete rules", () => {
  const rate = {
    amount: 0.000003,
    currency: "USD" as const,
    unit: "token" as const,
    per: 1,
  }
  const model = createModel({
    pricingPlan: {
      rates: { input: rate, output: { ...rate, amount: 0.000009 } },
      rules: [],
      issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }],
      source: { kind: "account" },
      groupMultiplier: "included",
    },
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.CHANNEL_PRICING,
      precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
    },
  })
  const quote = quoteModelPrice(
    {
      rates: { input: rate, output: { ...rate, amount: 0.000009 } },
      rules: [],
      issues: [],
      source: { kind: "account" },
      groupMultiplier: "included",
    },
    { purpose: PRICING_PURPOSES.TOKEN_INDEX, usage: { input: 1 } },
  )

  render(
    <ModelItemPricing
      model={model}
      calculatedPrice={{ ...createCalculatedPrice(), quote } as any}
      exchangeRate={1}
      priceDisplay={{ target: "USD" }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("referencePrice")).toBeVisible()
  expect(
    screen.getByText("unavailablePriceReasons.pricingRulesUnavailable"),
  ).toBeVisible()
})

it("labels published reference rates when the model pricing rules are incomplete", () => {
  const rate = {
    amount: 0.000003,
    currency: "USD" as const,
    unit: "token" as const,
    per: 1,
  }
  const model = createModel({
    pricingPlan: {
      rates: { input: rate, output: { ...rate, amount: 0.000009 } },
      rules: [],
      issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }],
      source: { kind: "account" },
      groupMultiplier: "included",
    },
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.CHANNEL_PRICING,
      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      unavailable_reason:
        MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
    },
  })

  render(
    <ModelItemPricing
      model={model}
      calculatedPrice={
        {
          kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "account" },
            schedule: [{ id: "base", conditions: [], rates: { input: rate } }],
          },
        } as any
      }
      exchangeRate={1}
      priceDisplay={{ target: "USD" }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )

  expect(screen.getByText("referencePrice")).toBeVisible()
  expect(
    screen.getByText("unavailablePriceReasons.pricingRulesUnavailable"),
  ).toBeVisible()
})

it.each([true, false])(
  "shows published CNY rates while browsing (CNY=%s)",
  (showCny) => {
    const rate = (amount: number) => ({
      amount,
      currency: "CNY" as const,
      per: 1000000,
      unit: "token" as const,
    })
    const model = createModel({
      pricingPlan: {
        rates: { input: rate(20), output: rate(100), cacheRead: rate(2) },
        rules: [],
        issues: [],
        source: { kind: "catalog" },
        groupMultiplier: "included",
      },
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        unavailable_reason:
          MODEL_UNAVAILABLE_PRICE_REASONS.PRICING_SOURCE_UNAVAILABLE,
      },
    })
    const price = calculateModelPrice(model, 1)
    expect(price.kind).toBe(CALCULATED_PRICE_KINDS.UNAVAILABLE)
    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{ ...price, isComparisonActive: false }}
        exchangeRate={5}
        priceDisplay={{ target: showCny ? "CNY" : "USD" }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(priceText(showCny ? "CNY:20/M" : "USD:4/M")).toBeVisible()
    expect(screen.queryByText("referencePrice")).not.toBeInTheDocument()
    expect(
      screen.queryByText("unavailablePriceReasons.pricingRulesUnavailable"),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).not.toBeInTheDocument()
    if (!showCny) {
      expect(screen.getByText("convertedPrice")).toHaveAttribute(
        "title",
        "convertedPriceTitle",
      )
      expect(screen.queryByText("estimatedPrice")).not.toBeInTheDocument()
    }
  },
)

/**
 * The China console publishes its table in CNY and the row carries no
 * canonical USD field, so its metadata reports the USD price as unavailable.
 * Both sort modes must still show the published price instead of an
 * unavailable-price message, and a source without an exchange rate must be
 * declined rather than converted with a guessed rate.
 */
describe("published CNY catalog prices", () => {
  const CNY_RATES = {
    modelId: "kimi-k3",
    currency: "CNY" as const,
    inputPrice: 20,
    outputPrice: 100,
  }

  const buildRow = async () => {
    vi.mocked(kimiService.fetchKimiPricingDoc).mockResolvedValue([CNY_RATES])
    const capability = createKimiOpenPlatformProviderModelCatalog(
      SITE_TYPES.KIMI,
    )
    const response = await capability.fetchPricing({})
    return response.data[0] as unknown as ModelPricing
  }

  const quoteRow = (model: ModelPricing, cnyPerUsd?: number) =>
    quoteCanonicalModelPrice(
      model,
      {
        purpose: PRICING_PURPOSES.TOKEN_INDEX,
        usage: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
      },
      {
        groupMultiplier: 1,
        currency: "USD",
        ...(cnyPerUsd === undefined ? {} : { cnyPerUsd }),
      },
    )

  beforeEach(() => {
    vi.clearAllMocks()
    isTokenBillingTypeMock.mockReturnValue(true)
  })

  it("shows the published CNY rates while browsing without a price sort", async () => {
    const model = await buildRow()
    const price = calculateModelPrice(model, 1)
    expect(price.kind).toBe(CALCULATED_PRICE_KINDS.UNAVAILABLE)

    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          ...price,
          quote: quoteRow(model, 7.2),
          isComparisonActive: false,
        }}
        exchangeRate={7.2}
        priceDisplay={{ target: CURRENCIES.CNY }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )

    expect(priceText("CNY:20/M")).toBeVisible()
    expect(
      screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).not.toBeInTheDocument()
  })

  it("quotes the published CNY rates in USD when sorting by price", async () => {
    const model = await buildRow()
    const quote = quoteRow(model, 7.2)
    expect(quote.status).toBe(QUOTE_STATUSES.COMPLETE)
    expect(quote.amount).toBeGreaterThan(0)

    render(
      <ModelItemPricing
        model={model}
        calculatedPrice={{
          ...calculateModelPrice(model, 1),
          quote,
          isComparisonActive: true,
        }}
        exchangeRate={7.2}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )

    expect(
      screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
    ).not.toBeInTheDocument()
    // The converted quote replaces the published-price view while sorted.
    expect(screen.getByText("scenario.calculationDetails")).toBeVisible()
  })

  it("refuses to convert the published rates without an exchange rate", async () => {
    const model = await buildRow()
    const quote = quoteRow(model)

    expect(quote.status).toBe(QUOTE_STATUSES.UNAVAILABLE)
    expect(quote.amount).toBeNull()
    expect(quote.issues.length).toBeGreaterThan(0)
    expect(
      quote.issues.every(
        (issue) => issue.code === PRICING_ISSUE_CODES.EXCHANGE_RATE_MISSING,
      ),
    ).toBe(true)
  })
})

const { formatPriceCompactMock, isTokenBillingTypeMock } = vi.hoisted(() => ({
  formatPriceCompactMock: vi.fn(
    (price: number, currency?: string) => `${currency}:${price}`,
  ),
  isTokenBillingTypeMock: vi.fn(),
}))

// These presentational components receive their state through props.
const render = (ui: Parameters<typeof appRender>[0]) =>
  appRender(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

vi.mock("~/services/apiService/kimiOpenPlatform", () => ({
  fetchKimiAccountModelCatalog: vi.fn(),
  fetchKimiPricingDoc: vi.fn(),
}))

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()

  return {
    ...actual,
    useTranslation: () => ({
      i18n: { language: "en" },
      t: (
        key: string,
        options?: {
          group?: string
        },
      ) => (options?.group ? `${key}:${options.group}` : key),
    }),
  }
})

vi.mock("~/services/models/utils/modelPricing", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/models/utils/modelPricing")
    >()

  return {
    ...actual,
    formatPriceCompact: (price: number, currency?: string) =>
      formatPriceCompactMock(price, currency),
    isTokenBillingType: (quotaType: number) =>
      isTokenBillingTypeMock(quotaType),
  }
})

const createCalculatedPrice = (overrides: Record<string, unknown> = {}) => {
  if (overrides.priceAvailability === "unavailable") {
    return {
      kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
      billingMode: "token",
      reason: overrides.unavailableReason,
    } as const
  }

  if ("perCallPrice" in overrides) {
    return {
      kind: CALCULATED_PRICE_KINDS.PER_CALL,
      usdPerCall: overrides.perCallPrice,
    } as any
  }

  return {
    kind: CALCULATED_PRICE_KINDS.TOKEN,
    usdPerMillionTokens: {
      input: overrides.inputUSD ?? 1.25,
      output: overrides.outputUSD ?? 2.5,
    },
  } as any
}

const createModel = (overrides?: Record<string, unknown>) =>
  ({
    model_name: "gpt-4o-mini",
    model_description: "Fast multimodal model",
    quota_type: 0,
    model_ratio: 3,
    ...overrides,
  }) as any

it.each([
  [true, 3],
  [false, 3],
  [true, 0],
  [false, 0],
  [true, 0.25],
  [false, 0.25],
] as const)(
  "shows native input multipliers and free output without monetary pricing (CNY=%s, multiplier=%s)",
  (showCny, inputMultiplier) => {
    const model = createModel({
      quotaPricing: {
        unit: {
          id: "https://example.test/token",
          label: "Token",
          displayLabel: "M Token",
          displayScale: 1e6,
        },
        rates: {
          input: { amount: inputMultiplier, per: 1 },
          output: { amount: 0, per: 1 },
        },
        adjustments: [],
        comparisonScope: QUOTA_COMPARISON_SCOPES.Source,
        rounding: QUOTA_ROUNDING_MODES.Floor,
        sourceUrl: "https://example.test/pricing",
      },
      price_metadata: {
        source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
        precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
        unavailable_reason:
          MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
      },
    })
    const { container } = render(
      <ModelItemPricing
        model={model}
        calculatedPrice={calculateModelPrice(model, 1)}
        exchangeRate={7}
        priceDisplay={{ target: showCny ? "CNY" : "USD" }}
        showPricing={false}
        isAvailableForUser
        groupRatios={{}}
      />,
    )
    expect(screen.getAllByText(`${inputMultiplier} M Token`)[0]).toBeVisible()
    expect(screen.getByText("output")).toBeVisible()
    expect(container.textContent).not.toMatch(/USD|CNY|[$¥￥]/)
    expect(
      screen.queryByText("unavailablePriceReasons.officialPriceMissing"),
    ).not.toBeInTheDocument()
  },
)

describe("Model item pricing and description", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    formatPriceCompactMock.mockImplementation(
      (price: number, currency?: string) => `${currency}:${price}`,
    )
    isTokenBillingTypeMock.mockReturnValue(true)
  })

  it("does not repeat a request rate already shown as a published unit price", () => {
    const requestRate = {
      amount: 0.005,
      currency: "USD",
      per: 1,
      unit: "request",
    }
    const model = createModel({
      pricingPlan: {
        rates: { request: requestRate },
        rules: [],
        issues: [],
        groupMultiplier: "included",
        usageMode: "request",
        source: { kind: "catalog" },
      },
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "request",
          unit: "request",
          amount: requestRate.amount,
          per: requestRate.per,
        },
      ],
    })

    render(
      <ModelItemPricing
        model={model}
        usesCardDisclosure
        calculatedPrice={{
          kind: CALCULATED_PRICE_KINDS.PER_CALL,
          usdPerCall: 0.005,
          isComparisonActive: false,
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              { id: "base", conditions: [], rates: { request: requestRate } },
              {
                id: "long-context",
                conditions: [
                  { kind: "range", axis: "input-tokens", min: 200001 },
                ],
                rates: { request: requestRate },
              },
            ],
          } as any,
        }}
        exchangeRate={1}
        priceDisplay={{ target: CURRENCIES.USD }}
        showPricing
        isAvailableForUser
        groupRatios={{}}
      />,
    )

    expect(
      screen.getByRole("columnheader", { name: "scenario.rateItems.request" }),
    ).toBeVisible()
    expect(screen.getAllByRole("cell")).toHaveLength(2)
    expect(screen.getAllByText(/0\.005/)).toHaveLength(2)
    expect(
      screen.queryByRole("button", { name: "scenario.viewPriceTiers" }),
    ).not.toBeInTheDocument()
  })

  describe("ModelItemDescription", () => {
    it("renders nothing when the model has no description", () => {
      const { container } = render(
        <ModelItemDescription
          model={createModel({ model_description: "" })}
          isAvailableForUser={true}
        />,
      )

      expect(container).toBeEmptyDOMElement()
    })

    it("renders the description with availability-aware styling and tooltip text", () => {
      render(
        <ModelItemDescription
          model={createModel({
            model_description: "Reasoning tuned for coding",
          })}
          isAvailableForUser={false}
        />,
      )

      const description = screen.getByText("Reasoning tuned for coding")
      expect(description).toHaveAttribute("title", "Reasoning tuned for coding")
      expect(description).toHaveClass("text-faint-foreground")
    })

    it("uses the available styling when the model is accessible to the user", () => {
      render(
        <ModelItemDescription
          model={createModel({ model_description: "Available to this group" })}
          isAvailableForUser={true}
        />,
      )

      expect(screen.getByText("Available to this group")).toHaveClass(
        "text-muted-foreground",
      )
    })
  })

  describe("PriceView", () => {
    it("formats token-billing prices in USD and appends the per-million suffix", () => {
      render(
        <PriceView
          prices={{ input: 1.25, output: 2.5 }}
          exchangeRate={7.2}
          priceDisplay={{ target: CURRENCIES.USD }}
          tokenBillingType={true}
          isAvailableForUser={true}
          formatPriceCompact={formatPriceCompactMock}
        />,
      )

      expect(screen.getByText("scenario.meters.input")).toBeInTheDocument()
      expect(screen.getByText("scenario.meters.output")).toBeInTheDocument()
      expect(priceText("USD:1.25/M")).toHaveClass("text-pricing-input")
      expect(priceText("USD:2.5/M")).toHaveClass("text-pricing-output")
      expect(formatPriceCompactMock).toHaveBeenCalledWith(1.25, "USD")
      expect(formatPriceCompactMock).toHaveBeenCalledWith(2.5, "USD")
    })

    it("formats CNY per-call rates and dims unavailable models", () => {
      render(
        <PriceView
          prices={{ input: 1.25, output: 2.5 }}
          exchangeRate={7.2}
          priceDisplay={{ target: CURRENCIES.CNY }}
          tokenBillingType={false}
          isAvailableForUser={false}
          formatPriceCompact={formatPriceCompactMock}
        />,
      )

      expect(priceText("CNY:9 / scenario.requestUnit")).toHaveClass(
        "text-muted-foreground",
      )
      expect(priceText("CNY:18 / scenario.requestUnit")).toHaveClass(
        "text-muted-foreground",
      )
      expect(screen.queryByText("CNY:9/M")).toBeNull()
      expect(formatPriceCompactMock).toHaveBeenCalledWith(9, "CNY")
      expect(formatPriceCompactMock).toHaveBeenCalledWith(18, "CNY")
    })

    it("conditionally renders cache prices including an explicit free meter", () => {
      render(
        <PriceView
          prices={{
            input: 1,
            output: 2,
            cacheRead: 0,
            cacheWrite: 1.25,
          }}
          exchangeRate={8}
          priceDisplay={{ target: CURRENCIES.CNY }}
          tokenBillingType={true}
          isAvailableForUser={true}
          formatPriceCompact={formatPriceCompactMock}
        />,
      )

      expect(screen.getByText("scenario.meters.cacheRead")).toBeInTheDocument()
      expect(screen.getByText("scenario.meters.cacheWrite")).toBeInTheDocument()
      expect(priceText("CNY:0/M")).toBeInTheDocument()
      expect(priceText("CNY:10/M")).toBeInTheDocument()
    })

    it("hides cache rates when no cache meters are supplied", () => {
      render(
        <PriceView
          prices={{ input: 1, output: 2 }}
          exchangeRate={8}
          priceDisplay={{ target: CURRENCIES.USD }}
          tokenBillingType={true}
          isAvailableForUser={true}
          formatPriceCompact={formatPriceCompactMock}
        />,
      )

      expect(
        screen.queryByText("scenario.meters.cacheRead"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("scenario.meters.cacheWrite"),
      ).not.toBeInTheDocument()
      expect(
        screen.queryByText("ui:billing.notProvided"),
      ).not.toBeInTheDocument()
    })
  })

  describe("ModelItemPerCallPricingView", () => {
    it("does not show an uncharged request beside token prices", () => {
      render(
        <ModelItemPerCallPricingView
          perCallPrice={0}
          isAvailableForUser={true}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          tokenBillingType={true}
        />,
      )

      expect(screen.queryByText("scenario.rateItems.request")).toBeNull()
    })

    it("renders numeric per-call prices in the selected currency", () => {
      render(
        <ModelItemPerCallPricingView
          perCallPrice={4}
          isAvailableForUser={true}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.CNY }}
          tokenBillingType={false}
        />,
      )

      expect(priceText("CNY:28 / scenario.requestUnit")).toHaveClass(
        "text-pricing-per-call",
      )
      expect(formatPriceCompactMock).toHaveBeenCalledWith(28, "CNY")
    })

    it("renders object per-call prices through the shared input and output view", () => {
      render(
        <ModelItemPerCallPricingView
          perCallPrice={{ input: 0.2, output: 0.5 }}
          isAvailableForUser={false}
          exchangeRate={10}
          priceDisplay={{ target: CURRENCIES.USD }}
          tokenBillingType={false}
        />,
      )

      expect(priceText("USD:0.2 / scenario.requestUnit")).toHaveClass(
        "text-muted-foreground",
      )
      expect(priceText("USD:0.5 / scenario.requestUnit")).toHaveClass(
        "text-muted-foreground",
      )
      expect(formatPriceCompactMock).toHaveBeenCalledWith(0.2, "USD")
      expect(formatPriceCompactMock).toHaveBeenCalledWith(0.5, "USD")
    })

    it("falls back to zero for falsy numeric per-call prices and dims unavailable models", () => {
      render(
        <ModelItemPerCallPricingView
          perCallPrice={0}
          isAvailableForUser={false}
          exchangeRate={10}
          priceDisplay={{ target: CURRENCIES.USD }}
          tokenBillingType={false}
        />,
      )

      expect(priceText("USD:0 / scenario.requestUnit")).toHaveClass(
        "text-muted-foreground",
      )
      expect(formatPriceCompactMock).toHaveBeenCalledWith(0, "USD")
    })

    it("falls back to zero when showing real-currency per-call prices", () => {
      render(
        <ModelItemPerCallPricingView
          perCallPrice={0}
          isAvailableForUser={true}
          exchangeRate={10}
          priceDisplay={{ target: CURRENCIES.CNY }}
          tokenBillingType={false}
        />,
      )

      expect(priceText("CNY:0 / scenario.requestUnit")).toHaveClass(
        "text-pricing-per-call",
      )
      expect(formatPriceCompactMock).toHaveBeenCalledWith(0, "CNY")
    })
  })

  describe("ModelItemPricing", () => {
    it("shows native per-call pricing without a missing-currency error", () => {
      const model = createModel({
        presentation: {
          summaryLayout: "inline",
          summaryFacts: [
            {
              type: "text",
              label: {
                fallback: "Request price",
                translationKey: "displayFacts.nativeRequestPrice",
              },
              value: "1 point/call",
            },
            {
              type: "text",
              label: { fallback: "Time card" },
              value: {
                fallback: "Unlimited calls while active",
                translationKey: "displayFacts.timeCardUnlimitedCalls",
              },
            },
          ],
        },
        price_metadata: {
          source: MODEL_PRICE_SOURCE_KINDS.NONE,
          precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
          unavailable_reason:
            MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
        },
      })

      render(
        <>
          <ModelPresentationSummary presentation={model.presentation} />
          <ModelItemPricing
            model={model}
            calculatedPrice={createCalculatedPrice({
              priceAvailability: "unavailable",
              unavailableReason:
                MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_MISSING,
            })}
            exchangeRate={7.2}
            priceDisplay={{ target: "CNY" }}
            showPricing
            isAvailableForUser
            groupRatios={{}}
          />
        </>,
      )

      expect(screen.getByText("1 point/call")).toBeVisible()
      expect(
        screen.queryByText("unavailablePriceReasons.officialPriceMissing"),
      ).not.toBeInTheDocument()
    })

    it("returns nothing when pricing is hidden", () => {
      const { container } = render(
        <ModelItemPricing
          model={createModel()}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={false}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(container).toBeEmptyDOMElement()
    })

    it("renders token billing prices without internal ratio metadata", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 3.5 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={false}
          groupRatios={{}}
        />,
      )

      expect(priceText("USD:1.25/M")).toBeInTheDocument()
      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
      expect(screen.queryByText("3.5x")).not.toBeInTheDocument()
    })

    it("renders per-call pricing when the model charges per request", () => {
      isTokenBillingTypeMock.mockReturnValue(false)

      render(
        <ModelItemPricing
          model={createModel({ quota_type: 2 })}
          calculatedPrice={createCalculatedPrice({ perCallPrice: 6 })}
          exchangeRate={5}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(screen.queryByText("perCall")).not.toBeInTheDocument()
      expect(priceText("USD:6 / scenario.requestUnit")).toBeInTheDocument()
      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
    })

    it("renders explicit zero per-call prices instead of treating them as missing", () => {
      isTokenBillingTypeMock.mockReturnValue(false)

      render(
        <ModelItemPricing
          model={createModel({ quota_type: 2 })}
          calculatedPrice={createCalculatedPrice({ perCallPrice: 0 })}
          exchangeRate={5}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(screen.queryByText("perCall")).not.toBeInTheDocument()
      expect(priceText("USD:0 / scenario.requestUnit")).toBeInTheDocument()
      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
    })

    it("renders the optimal-group indicator beside prices and uses title-only explanation for the lowest price", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 2 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={true}
          effectiveGroup="vip"
          groupRatios={{ vip: 2 }}
          showsOptimalGroup={true}
        />,
      )

      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
      expect(screen.getByText("optimalGroup:vip (2x)")).toBeInTheDocument()
      expect(screen.getByText("optimalGroup:vip (2x)")).toHaveAttribute(
        "title",
        "optimalGroupLowestPriceWithinBillingMode:vip (2x)",
      )
      expect(screen.queryByText("lowestPrice")).toBeNull()
    })

    it("uses the selected-group explanation when showing an auto-picked group without a lowest-price badge", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 2 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={false}
          effectiveGroup="vip"
          groupRatios={{ vip: 2 }}
          showsOptimalGroup={true}
        />,
      )

      expect(screen.getByText("optimalGroup:vip (2x)")).toHaveAttribute(
        "title",
        "optimalGroupWithinSelectedGroups:vip (2x)",
      )
      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
    })

    it("uses account-filter copy for all-accounts lowest-price metadata", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 2 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={true}
          effectiveGroup="vip"
          groupRatios={{ vip: 2 }}
          showsOptimalGroup={true}
          groupSelectionScope={MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS}
        />,
      )

      expect(screen.getByText("optimalGroup:vip (2x)")).toHaveAttribute(
        "title",
        "optimalGroupLowestPriceWithinAccountFilters:vip (2x)",
      )
    })

    it("shows a lowest-price badge for rows without group semantics", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 0 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={true}
          groupRatios={{}}
          groupSelectionScope={MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS}
        />,
      )

      expect(screen.getByText("lowestPrice")).toHaveAttribute(
        "title",
        "lowestPriceWithinAccountFilters",
      )
      expect(screen.queryByText(/^optimalGroup:/)).toBeNull()
    })

    it("shows a lowest-price badge without implying the effective group is optimal", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 2 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={true}
          effectiveGroup="vip"
          groupRatios={{ vip: 1 }}
          showsOptimalGroup={false}
          groupSelectionScope={MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS}
        />,
      )

      expect(screen.getByText("lowestPrice")).toHaveAttribute(
        "title",
        "lowestPriceWithinAccountFilters",
      )
      expect(screen.queryByText(/^optimalGroup:/)).toBeNull()
    })

    it("shows unavailable pricing metadata without formatting a zero price or ratio", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_ratio: 0,
            completion_ratio: 0,
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.MODEL_LIST_ONLY,
            },
          })}
          calculatedPrice={createCalculatedPrice({
            inputUSD: 0,
            inputCNY: 0,
            outputUSD: 0,
            outputCNY: 0,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(
        screen.getByText("unavailablePriceReasons.modelListOnly"),
      ).toBeInTheDocument()
      expect(screen.queryByText("USD:0/M")).toBeNull()
      expect(screen.queryByText("CNY:0/M")).toBeNull()
      expect(screen.queryByText("0x")).toBeNull()
      expect(formatPriceCompactMock).not.toHaveBeenCalled()
    })

    it("shows the key-group unavailable reason when Sub2API group resolution is missing", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_name: "example-runtime-model",
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.KEY_GROUP_UNKNOWN,
            },
          })}
          calculatedPrice={createCalculatedPrice({
            priceAvailability: "unavailable",
            unavailableReason:
              MODEL_UNAVAILABLE_PRICE_REASONS.KEY_GROUP_UNKNOWN,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(
        screen.getByText("unavailablePriceReasons.keyGroupUnknown"),
      ).toBeInTheDocument()
      expect(formatPriceCompactMock).not.toHaveBeenCalled()
    })

    it("uses generic unavailable copy when pricing has no specific reason", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.NONE,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
            },
          })}
          calculatedPrice={createCalculatedPrice({
            priceAvailability: "unavailable",
            unavailableReason: undefined,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(
        screen.getByText("unavailablePriceReasons.pricingSourceUnavailable"),
      ).toBeInTheDocument()
      expect(formatPriceCompactMock).not.toHaveBeenCalled()
    })

    it("distinguishes malformed official prices from missing price data", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
              precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
              unavailable_reason:
                MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_INVALID,
            },
          })}
          calculatedPrice={createCalculatedPrice({
            priceAvailability: "unavailable",
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{}}
        />,
      )

      expect(
        screen.getByText("unavailablePriceReasons.officialPriceInvalid"),
      ).toBeInTheDocument()
      expect(formatPriceCompactMock).not.toHaveBeenCalled()
    })

    it("uses no-usable-group copy without claiming a multiplier is missing", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel()}
          calculatedPrice={createCalculatedPrice({
            priceAvailability: "unavailable",
            unavailableReason: MODEL_UNAVAILABLE_PRICE_REASONS.NO_USABLE_GROUP,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={false}
          groupRatios={{}}
        />,
      )

      expect(screen.getByText("noUsableGroupsForModel")).toBeInTheDocument()
      expect(
        screen.queryByText("unavailablePriceReasons.groupRatioUnavailable"),
      ).not.toBeInTheDocument()
      expect(formatPriceCompactMock).not.toHaveBeenCalled()
    })

    it("labels estimated Sub2API prices with short source text", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_ratio: 0,
            completion_ratio: 0,
            token_price_usd_per_million: {
              input: 0.25,
              output: 1,
            },
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
              precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
              source_date: "2026-06-14",
            },
          })}
          calculatedPrice={createCalculatedPrice({
            inputUSD: 0.25,
            inputCNY: 1.75,
            outputUSD: 1,
            outputCNY: 7,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{ default: 1 }}
        />,
      )

      expect(screen.getByText("estimatedPrice")).toHaveAttribute(
        "title",
        "estimatedPriceTitle",
      )
      expect(screen.getByText("estimatedPrice")).toHaveClass("shrink-0")
      expect(priceText("USD:0.25/M")).toBeInTheDocument()
      expect(screen.queryByText("official-rate-estimate")).toBeNull()
      expect(screen.queryByText("2026-06-14")).toBeNull()
    })

    it("keeps estimate context without exposing its effective group ratio", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_ratio: 0,
            completion_ratio: 0,
            token_price_usd_per_million: {
              input: 0.25,
              output: 1,
            },
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
              precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
            },
          })}
          calculatedPrice={createCalculatedPrice({
            inputUSD: 0.25,
            inputCNY: 1.75,
            outputUSD: 1,
            outputCNY: 7,
          })}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          effectiveGroup="vip"
          groupRatios={{ vip: 2 }}
        />,
      )

      expect(screen.getByText("estimatedPrice")).toBeInTheDocument()
      expect(screen.queryByText("groupRatio")).not.toBeInTheDocument()
      expect(screen.queryByText("2x")).not.toBeInTheDocument()
      expect(screen.queryByText("0x")).toBeNull()
    })

    it("omits internal ratio metadata when an estimate has no effective group", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_ratio: 0,
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
              precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
            },
          })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          groupRatios={{ default: 1 }}
        />,
      )

      expect(screen.getByText("estimatedPrice")).toBeInTheDocument()
      expect(screen.queryByText("modelRatio")).not.toBeInTheDocument()
      expect(screen.queryByText("groupRatio")).not.toBeInTheDocument()
    })

    it("explains an unavailable estimated group multiplier without rendering an undefined ratio", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({
            model_ratio: 0,
            completion_ratio: 0,
            token_price_usd_per_million: {
              input: 0.25,
              output: 1,
            },
            price_metadata: {
              source: MODEL_PRICE_SOURCE_KINDS.OFFICIAL_RATE_ESTIMATE,
              precision: MODEL_PRICE_PRECISION_KINDS.ESTIMATED,
            },
          })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          effectiveGroup="vip"
          groupRatios={{}}
        />,
      )

      expect(
        screen.getByText("unavailablePriceReasons.groupRatioUnavailable"),
      ).toBeInTheDocument()
      expect(screen.queryByText("groupRatio")).not.toBeInTheDocument()
      expect(screen.queryByText("undefinedx")).not.toBeInTheDocument()
    })

    it("uses account-filter copy for all-accounts auto-picked groups", () => {
      isTokenBillingTypeMock.mockReturnValue(true)

      render(
        <ModelItemPricing
          model={createModel({ model_ratio: 2 })}
          calculatedPrice={createCalculatedPrice()}
          exchangeRate={7}
          priceDisplay={{ target: CURRENCIES.USD }}
          showPricing={true}
          isAvailableForUser={true}
          isLowestPrice={false}
          effectiveGroup="vip"
          groupRatios={{ vip: 2 }}
          showsOptimalGroup={true}
          groupSelectionScope={MODEL_LIST_GROUP_SELECTION_SCOPES.ALL_ACCOUNTS}
        />,
      )

      expect(screen.getByText("optimalGroup:vip (2x)")).toHaveAttribute(
        "title",
        "optimalGroupWithinAccountFilters:vip (2x)",
      )
    })
  })
})

it("renders a scenario image quote when a flat per-call price cannot describe the model", () => {
  const plan = {
    usageMode: PRICING_USAGE_MODES.IMAGE,
    rates: {
      image: {
        amount: 0.2,
        currency: "USD" as const,
        unit: PRICE_RATE_UNITS.IMAGE,
        per: 1,
      },
    },
    rules: [],
    source: { kind: "account" as const },
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    issues: [],
  }
  render(
    <ModelItemPricing
      model={createModel({ quota_type: 1, pricingPlan: plan })}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "per-call",
        isComparisonActive: true,
        quote: quoteModelPrice(plan, {
          purpose: PRICING_PURPOSES.REQUEST,
          usage: { image: 2 },
        }),
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing={true}
      isAvailableForUser={true}
      groupRatios={{ default: 1 }}
    />,
  )
  expect(screen.getByText("$0.4")).toBeVisible()
  expect(
    screen.queryByText("unavailablePriceReasons.pricingSourceUnavailable"),
  ).not.toBeInTheDocument()
})

it("keeps published unit prices and a tier badge visible while browsing an incomplete quote", () => {
  const plan = {
    rates: {},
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
        rates: {},
      },
    ],
    issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }],
  }
  render(
    <ModelItemPricing
      model={createModel({ pricingPlan: plan })}
      calculatedPrice={{
        ...createCalculatedPrice(),
        isComparisonActive: false,
        quote: {
          status: QUOTE_STATUSES.UNAVAILABLE,
          amount: null,
          issues: [{ code: PRICING_ISSUE_CODES.UNSUPPORTED_RULE }],
        },
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{ default: 1 }}
    />,
  )
  expect(screen.getByText("scenario.tiered")).toBeVisible()
  expect(screen.queryByText("scenario.unavailable")).not.toBeInTheDocument()
})

it("renders structured placeholder guidance even when legacy prices are unavailable", () => {
  const model = createModel({
    pricingPlan: normalizeOpenRouterPricingPlan({
      prompt: "-1",
      completion: "-1",
    }),
    price_metadata: {
      source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
      precision: MODEL_PRICE_PRECISION_KINDS.UNAVAILABLE,
      unavailable_reason:
        MODEL_UNAVAILABLE_PRICE_REASONS.OFFICIAL_PRICE_INVALID,
    },
  })
  const quote = quoteCanonicalModelPrice(
    model,
    { purpose: PRICING_PURPOSES.TOKEN_INDEX, usage: { input: 80, output: 20 } },
    {},
  )
  render(
    <ModelItemPricing
      model={model}
      calculatedPrice={{
        kind: CALCULATED_PRICE_KINDS.UNAVAILABLE,
        billingMode: "token",
        quote,
        isComparisonActive: true,
      }}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
      showPricing
      isAvailableForUser
      groupRatios={{}}
    />,
  )
  expect(screen.getByText("scenario.fixedPriceUnavailable")).toBeVisible()
  expect(screen.queryByText("scenario.unsupportedRule")).not.toBeInTheDocument()
})
