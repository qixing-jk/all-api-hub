import { cleanup, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import { ModelPricingTierComparison } from "~/features/ModelList/presentation/ModelItem/ModelPricingTierComparison"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import zhModelList from "~/locales/zh-CN/modelList.json"
import {
  PRICE_RATE_UNITS,
  PRICING_METERS,
} from "~/services/modelPricing/pricingConstants"

const locale = vi.hoisted(() => ({ language: "en" }))
vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({
    i18n: locale,
    t: (key: string, values?: object) => {
      if (locale.language === "zh-CN") {
        const translated = key
          .split(".")
          .reduce<unknown>(
            (value, part) =>
              value && typeof value === "object"
                ? (value as Record<string, unknown>)[part]
                : undefined,
            zhModelList,
          )
        if (typeof translated === "string") return translated
      }
      return values ? `${key} ${JSON.stringify(values)}` : key
    },
  }),
}))
afterEach(() => {
  cleanup()
  locale.language = "en"
})

it("shows structured channel minima with a concise badge and keeps the explanation in details", () => {
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: {
      kind: "estimate",
      notes: [{ kind: "channel-minimum", scope: "account" }],
    },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          input: { amount: 0, currency: "USD", unit: "token", per: 1000000 },
          output: { amount: 3, currency: "USD", unit: "token", per: 1000000 },
        },
      },
    ],
  }
  const props = { pricing, pricePrecision: "estimated" as const }
  const { container, rerender } = render(<ModelPublishedPricing {...props} />)
  expect(container).toHaveTextContent("$0/M")
  expect(container).toHaveTextContent("$3.00/M")
  expect(screen.getByText("minimumReferencePrice")).toHaveAttribute(
    "title",
    "pricingNotes.accountChannelMinimum",
  )
  expect(
    screen.queryByText("pricingNotes.accountChannelMinimum"),
  ).not.toBeInTheDocument()
  rerender(<ModelPublishedPricing {...props} details />)
  expect(screen.getByText("pricingNotes.accountChannelMinimum")).toBeVisible()
})

it("omits a zero request fee when published token rates define the model price", () => {
  const { container } = render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              input: {
                amount: 2,
                currency: "USD",
                unit: "token",
                per: 1_000_000,
              },
              output: {
                amount: 8,
                currency: "USD",
                unit: "token",
                per: 1_000_000,
              },
              [PRICING_METERS.REQUEST]: {
                amount: 0,
                currency: "USD",
                unit: PRICE_RATE_UNITS.REQUEST,
                per: 1,
              },
            },
          },
        ],
      }}
    />,
  )

  expect(container).toHaveTextContent("$2.00/M")
  expect(container).toHaveTextContent("$8.00/M")
  expect(
    screen.queryByText("scenario.rateItems.request", { exact: true }),
  ).toBeNull()
})

it.each([false, true])(
  "labels the request charge separately from its Chinese unit (details=%s)",
  (details) => {
    locale.language = "zh-CN"
    const { container } = render(
      <ModelPublishedPricing
        details={details}
        pricing={{
          source: { kind: "catalog" },
          schedule: [
            {
              id: "base",
              conditions: [],
              rates: {
                request: {
                  amount: 2,
                  currency: "USD",
                  unit: "request",
                  per: 1,
                },
              },
            },
          ],
        }}
      />,
    )
    expect(screen.getByText("请求", { exact: true })).toBeVisible()
    expect(container).not.toHaveTextContent("按次计费")
    expect(container).toHaveTextContent(/\$2(?:\.0+)?\s*\/\s*次/)
    expect(container).not.toHaveTextContent("每次调用:")
  },
)

it("uses the compact image unit next to the item caption and the full unit in details", () => {
  locale.language = "zh-CN"
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: { kind: "catalog" },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          image: { amount: 0.0347, currency: "USD", unit: "image", per: 1 },
        },
      },
    ],
  }
  const { container, rerender } = render(
    <ModelPublishedPricing pricing={pricing} />,
  )
  expect(screen.getByText("图片", { exact: true })).toBeVisible()
  expect(container).toHaveTextContent("$0.0347 / 张")
  expect(container).not.toHaveTextContent("/ 张图片")
  rerender(<ModelPublishedPricing pricing={pricing} details />)
  expect(container).toHaveTextContent("$0.0347 / 张图片")
})

it("shows free token allowances in the compact tier table", () => {
  const rate = {
    amount: 0.1,
    currency: "USD",
    unit: "token",
    per: 1_000_000,
    freeQuantity: 1000,
  } as const
  render(
    <ModelPricingSchedule
      compact
      source={{ kind: "catalog" }}
      schedule={[
        {
          id: "base",
          conditions: [],
          rates: {
            input: rate,
            output: { ...rate, amount: 0.2 },
          },
        },
        {
          id: "long",
          conditions: [{ kind: "range", axis: "inputTokens", min: 100_000 }],
          rates: {
            input: { ...rate, amount: 0.15 },
            output: { ...rate, amount: 0.3 },
          },
        },
      ]}
    />,
  )

  const allowances = screen.getAllByText('scenario.freeQuantity {"value":1000}')
  expect(allowances).toHaveLength(4)
  const firstAllowanceCell = allowances[0]!.closest('[role="cell"]')!
  expect(firstAllowanceCell).toHaveTextContent("$0.1000")
  expect(firstAllowanceCell).toHaveTextContent(
    'scenario.freeQuantity {"value":1000}',
  )
})

it("labels unspecified rates and dims prices unavailable to the current user", () => {
  const baseRate = {
    amount: 0.1,
    currency: "USD",
    unit: "token",
    per: 1_000_000,
  } as const
  render(
    <ModelPricingTierComparison
      meters={["input", "output"]}
      isAvailableForUser={false}
      baseRates={{ input: baseRate }}
      rows={[
        {
          id: "base",
          label: "Base tier",
          conditions: "All requests",
          rates: { input: { ...baseRate, amount: 0.2 } },
        },
      ]}
    />,
  )

  expect(screen.getByText("scenario.unspecified")).toBeVisible()
  expect(screen.getByText("$0.2000")).toHaveClass("text-muted-foreground")
})

it("uses muted compact rate text when published pricing is unavailable", () => {
  render(
    <ModelPricingSchedule
      compact
      isAvailableForUser={false}
      source={{ kind: "catalog" }}
      schedule={[
        {
          id: "base",
          conditions: [],
          rates: {
            input: {
              amount: 0.1,
              currency: "USD",
              unit: "token",
              per: 1_000_000,
            },
          },
        },
        {
          id: "long",
          conditions: [{ kind: "range", axis: "inputTokens", min: 100_000 }],
          rates: {
            input: {
              amount: 0.2,
              currency: "USD",
              unit: "token",
              per: 1_000_000,
            },
          },
        },
      ]}
    />,
  )

  expect(screen.getAllByText("$0.1000")[0]).toHaveClass("text-muted-foreground")
})

it("renders an empty published schedule without inventing a first rate", () => {
  const { container } = render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          {
            id: "conditional-empty",
            conditions: [{ kind: "range", axis: "inputTokens", min: 100_000 }],
            rates: {},
          },
        ],
      }}
    />,
  )

  expect(container).not.toHaveTextContent("scenario.referenceRate")
})

it.each([
  ["USD", true, 7, "¥7"],
  ["CNY", false, 7, "$1"],
  ["CNY", false, NaN, "¥7"],
] as const)(
  "preserves currency semantics for %s rates (convert=%s, rate=%s)",
  (currency, showRealPrice, exchangeRate, expected) => {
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
                  amount: currency === "USD" ? 1 : 7,
                  currency,
                  unit: "request",
                  per: 1,
                },
              },
            },
          ],
        }}
        showRealPrice={showRealPrice}
        exchangeRate={exchangeRate}
      />,
    )
    expect(
      screen.getByText(new RegExp(expected.replace("$", "\\$"))),
    ).toBeVisible()
  },
)

it("discloses the actual display conversion independently of the provider's conversion", () => {
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: {
      kind: "catalog",
      conversion: { originalCurrency: "CNY", cnyPerUsd: 7.2 },
    },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          image: { amount: 0.243, currency: "CNY", unit: "image", per: 1 },
        },
      },
    ],
  }
  const { container, rerender } = render(
    <ModelPublishedPricing pricing={pricing} exchangeRate={7} />,
  )
  expect(container).toHaveTextContent(
    "$0.0347 / scenario.compactRateUnits.image",
  )
  expect(
    screen.getByText('scenario.displayConversion {"rate":7}'),
  ).toBeVisible()
  expect(screen.queryByText(/scenario.siteConversion/)).not.toBeInTheDocument()
  rerender(
    <ModelPublishedPricing pricing={pricing} exchangeRate={7} showRealPrice />,
  )
  expect(container).toHaveTextContent(
    "¥0.2430 / scenario.compactRateUnits.image",
  )
  expect(
    screen.queryByText(/scenario.displayConversion/),
  ).not.toBeInTheDocument()
})

it("previews a reference amount and discloses the complete conditions", async () => {
  render(
    <ModelPublishedPricing
      pricing={{
        source: {
          kind: "catalog",
          rulesUnavailable: true,
          conversion: { originalCurrency: "CNY", cnyPerUsd: 7 },
        },
        schedule: [
          {
            id: "duration",
            conditions: [
              { kind: "measurement", axis: "videoSeconds", lte: 5 },
              { kind: "range", axis: "inputTokens", maxExclusive: 100 },
            ],
            rates: {
              videoSeconds: {
                amount: 0.2,
                currency: "USD",
                unit: "second",
                per: 1,
              },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.getByText("scenario.websiteRulesUnavailable")).toBeVisible()
  expect(screen.queryByText("scenario.conditional")).not.toBeInTheDocument()
  expect(screen.queryByText("scenario.baseRates")).not.toBeInTheDocument()
  expect(screen.getByText(/scenario.referenceRate/)).toBeVisible()
  expect(screen.getByText(/\$0\.20/)).toBeVisible()
  expect(screen.queryByRole("group")).not.toBeInTheDocument()
  const trigger = screen.getByRole("button", {
    name: /^scenario.viewPriceTiers/,
  })
  expect(trigger).toHaveAttribute("aria-expanded", "false")
  await userEvent.setup().click(trigger)
  expect(trigger).toHaveAttribute("aria-expanded", "true")
  expect(screen.getByRole("group").textContent).toContain("≥ 0, ≤ 5")
  expect(screen.getByRole("group")).toHaveAccessibleName(/"min":0/)
  expect(screen.getByText(/scenario.siteConversion/)).toBeVisible()
})

it("shows the lowest published amount for a comparable conditional rate", () => {
  render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          {
            id: "1080p",
            conditions: [
              { kind: "selection", axis: "videoQuality", value: "1080p" },
            ],
            rates: {
              videoSeconds: {
                amount: 0.4,
                currency: "USD",
                unit: "second",
                per: 1,
              },
            },
          },
          {
            id: "720p",
            conditions: [
              { kind: "selection", axis: "videoQuality", value: "720p" },
            ],
            rates: {
              videoSeconds: {
                amount: 0.2,
                currency: "USD",
                unit: "second",
                per: 1,
              },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.getByText(/scenario.startingRate/)).toBeVisible()
  expect(screen.getByText(/\$0\.20/)).toBeVisible()
  expect(screen.queryByText(/\$0\.40/)).not.toBeInTheDocument()
})

it("shows the published base rates until the user opens the price tiers", async () => {
  const user = userEvent.setup()
  render(
    <ModelPublishedPricing
      exchangeRate={7}
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              input: {
                amount: 7,
                currency: "CNY",
                unit: "token",
                per: 1000000,
              },
            },
          },
          {
            id: "long",
            conditions: [{ kind: "range", axis: "inputTokens", min: 200000 }],
            rates: {
              input: {
                amount: 14,
                currency: "CNY",
                unit: "token",
                per: 1000000,
              },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.queryByText("scenario.baseRates")).not.toBeInTheDocument()
  expect(screen.getByText("¥7.00")).toBeVisible()
  expect(
    screen.getByText('scenario.publishedCurrency {"currency":"CNY"}'),
  ).toBeVisible()
  expect(screen.queryByText(/¥14/)).not.toBeInTheDocument()
  const trigger = screen.getByRole("button", {
    name: /^scenario.viewPriceTiers.*2/,
  })
  expect(trigger).toHaveTextContent(/scenario.viewPriceTiers.*2/)
  await user.click(trigger)
  expect(trigger).toHaveTextContent("scenario.hidePriceTiers")
  expect(screen.getByText(/¥14/)).toBeVisible()
  await user.click(trigger)
  expect(screen.queryByText(/¥14/)).not.toBeInTheDocument()
  expect(screen.getByText("¥7.00")).toBeVisible()
})

it.each(["zh", "en"])(
  "falls back between source description languages in %s",
  (language) => {
    locale.language = language
    render(
      <ModelPricingSchedule
        schedule={[]}
        source={{
          kind: "catalog",
          pricingDescription:
            language === "zh" ? { en: "English source" } : { zh: "中文来源" },
          notes: [
            {
              kind: "routing-context",
              channelName: "Dedicated",
              dedicated: true,
              multiplier: 1,
            },
            { kind: "routing-context", dedicated: false, multiplier: 2 },
          ],
        }}
      />,
    )
    expect(
      screen.getByText(language === "zh" ? "English source" : "中文来源", {
        exact: false,
      }),
    ).toBeVisible()
    expect(screen.getByText(/pricingNotes.namedChannel/)).toBeVisible()
    expect(screen.getByText(/pricingNotes.allChannels/)).toBeVisible()
  },
)
