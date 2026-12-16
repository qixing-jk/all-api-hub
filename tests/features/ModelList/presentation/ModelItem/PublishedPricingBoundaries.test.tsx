import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { ModelPricingSchedule } from "~/features/ModelList/presentation/ModelItem/ModelPricingSchedule"
import { ModelPricingTierComparison } from "~/features/ModelList/presentation/ModelItem/ModelPricingTierComparison"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import zhModelList from "~/locales/zh-CN/modelList.json"
import {
  PRICE_RATE_UNITS,
  PRICING_METERS,
  PRICING_SOURCE_KINDS,
  PRICING_SOURCE_NOTE_KINDS,
} from "~/services/modelPricing/pricingConstants"
import { cleanup, screen } from "~~/tests/test-utils/render"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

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
  vi.useRealTimers()
})

it("keeps the default routing note and its source once when the card expands", () => {
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: {
      kind: PRICING_SOURCE_KINDS.CATALOG,
      notes: [
        {
          kind: PRICING_SOURCE_NOTE_KINDS.ROUTING_CONTEXT,
          routeName: "Direct",
          dedicated: false,
          multiplier: 1.8,
        },
      ],
      url: "https://example.invalid/pricing",
    },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          input: {
            amount: 3.6,
            currency: CURRENCIES.USD,
            unit: PRICE_RATE_UNITS.TOKEN,
            per: 1000000,
          },
        },
      },
    ],
  }
  render(
    <>
      <ModelPublishedPricing pricing={pricing} tiersDisplayedInDrawer />
      <ModelPublishedPricing
        pricing={pricing}
        details
        routingInSummary
        sourceLabel="Krill"
      />
    </>,
  )
  expect(screen.getAllByText(/pricingNotes.routingContext/)).toHaveLength(1)
  expect(screen.getAllByRole("link", { name: "scenario.source" })).toHaveLength(
    1,
  )
  expect(screen.getByText("Krill")).toBeVisible()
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

it("converts conditional published tiers to the selected display currency", () => {
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: { kind: "catalog" },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          input: { amount: 7, currency: "CNY", unit: "token", per: 1_000_000 },
        },
      },
      {
        id: "long",
        conditions: [{ kind: "range", axis: "inputTokens", min: 200_000 }],
        rates: {
          input: { amount: 14, currency: "CNY", unit: "token", per: 1_000_000 },
        },
      },
    ],
  }
  const { container } = render(
    <ModelPublishedPricing
      pricing={pricing}
      priceDisplay={{ target: CURRENCIES.USD }}
      exchangeRate={7}
    />,
  )

  expect(container).toHaveTextContent("$1.00/M")
  expect(container).not.toHaveTextContent("¥")
})

it("keeps the published currency when no exchange rate can be applied", () => {
  render(
    <ModelPricingSchedule
      source={{ kind: "catalog" }}
      schedule={[
        {
          id: "base",
          conditions: [],
          rates: {
            image: { amount: 0.243, currency: "CNY", unit: "image", per: 1 },
          },
        },
      ]}
      priceDisplay={{ target: CURRENCIES.USD }}
    />,
  )

  const baseRates = screen.getByRole("group", { name: "scenario.baseRates" })
  expect(baseRates).toHaveTextContent("CNY: ¥0.2430 / scenario.imageUnit")
})

it("keeps six decimal places when converting published rates", () => {
  render(
    <ModelPricingTierComparison
      meters={["input"]}
      isAvailableForUser
      priceDisplay={{ target: CURRENCIES.USD }}
      exchangeRate={7}
      rows={[
        {
          id: "base",
          label: "Base rates",
          conditions: "Base rates",
          rates: {
            input: {
              amount: 10,
              currency: "CNY",
              unit: "token",
              per: 1_000_000,
            },
          },
        },
      ]}
    />,
  )

  expect(screen.getByText("$1.428571")).toBeVisible()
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
  expect(container).not.toHaveTextContent("$0")
})

it.each([
  ["USD", true, 7, "¥7"],
  ["CNY", false, 7, "$1"],
  ["CNY", false, NaN, "¥7"],
] as const)(
  "preserves currency semantics for %s rates (convert=%s, rate=%s)",
  (currency, showCny, exchangeRate, expected) => {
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
        priceDisplay={{ target: showCny ? "CNY" : "USD" }}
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
    <ModelPublishedPricing
      pricing={pricing}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.USD }}
    />,
  )
  expect(container).toHaveTextContent(
    "$0.0347 / scenario.compactRateUnits.image",
  )
  expect(
    screen.getByText('scenario.displayConversion {"rate":7}'),
  ).toBeVisible()
  expect(screen.queryByText(/scenario.siteConversion/)).not.toBeInTheDocument()
  rerender(
    <ModelPublishedPricing
      pricing={pricing}
      exchangeRate={7}
      priceDisplay={{ target: CURRENCIES.CNY }}
    />,
  )
  expect(container).toHaveTextContent(
    "¥0.2430 / scenario.compactRateUnits.image",
  )
  rerender(
    <ModelPublishedPricing
      pricing={{
        ...pricing,
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              image: { amount: 1, currency: "USD", unit: "image", per: 1 },
            },
          },
        ],
      }}
      priceDisplay={{ showReference: true }}
      exchangeRate={8}
    />,
  )
  expect(container).toHaveTextContent("$1.00")
  expect(container).toHaveTextContent("≈ ¥8.00")
  expect(screen.getByText(/scenario.siteConversion/)).toHaveTextContent("7.2")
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

it("shows the starting published rate and every single-axis tier", () => {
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
  expect(screen.getByText(/720p \$0\.2000/)).toBeVisible()
  expect(screen.getByText(/1080p \$0\.4000/)).toBeVisible()
})

it("keeps matching labels and a reference price when only some rules match", () => {
  const videoSeconds = {
    amount: 0.4,
    currency: "USD",
    unit: "second",
    per: 1,
  } as const
  const tier = (value: string) => ({
    id: value,
    conditions: [
      { kind: "selection" as const, axis: "videoQuality" as const, value },
    ],
    rates: { videoSeconds },
  })
  const { container } = render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog" },
        schedule: [
          tier("1080p"),
          {
            ...tier("other"),
            rates: { videoSeconds: { ...videoSeconds, unit: "request" } },
          },
          {
            ...tier("custom"),
            rates: {
              videoSeconds: { ...videoSeconds, amount: 0 },
              request: { ...videoSeconds, unit: "request" },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.getByText(/scenario.referenceRate/)).toBeVisible()
  expect(container).toHaveTextContent(
    "1080p $0.4000 / scenario.compactRateUnits.second",
  )
  expect(container).toHaveTextContent(
    "custom $0 / scenario.compactRateUnits.second",
  )
  expect(container).not.toHaveTextContent("other $")
})

it.each([
  ["token", "input", 1_000_000, "/M"],
  ["request", "request", 1, " / scenario.requestUnit"],
  ["second", "videoSeconds", 1, " / scenario.compactRateUnits.second"],
] as const)(
  "shows the same %s suffix on a free starting rate and a paid badge",
  (unit, meter, per, suffix) => {
    const { container } = render(
      <ModelPublishedPricing
        pricing={{
          source: { kind: "catalog" },
          schedule: [0, 1].map((amount) => ({
            id: String(amount),
            conditions: [
              {
                kind: "selection",
                axis: "videoQuality",
                value: amount ? "premium" : "basic",
              },
            ],
            rates: { [meter]: { amount, currency: "USD", unit, per } },
          })),
        }}
        priceDisplay={{ showReference: false }}
      />,
    )
    expect(container).toHaveTextContent(`$0${suffix}`)
    expect(container).toHaveTextContent(`premium $1.00${suffix}`)
  },
)

it("names the starting tier without repeating its amount in the badge list", () => {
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
                currency: "CNY",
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
                currency: "CNY",
                unit: "second",
                per: 1,
              },
            },
          },
        ],
      }}
      isRouteOffer
      priceDisplay={{ showReference: false }}
    />,
  )

  expect(screen.getByText(/720p · scenario.startingRate/)).toBeVisible()
  expect(screen.getAllByText(/¥0\.2000/)).toHaveLength(1)
  expect(screen.getByText(/1080p ¥0\.4000/)).toBeVisible()
  expect(screen.queryByText(/720p ¥0\.2000/)).not.toBeInTheDocument()
})

it.each([
  ["2026-12-01T02:00:00.000Z", "scenario.currentPeak", "Asia/Shanghai"],
  ["2026-12-01T22:00:00.000Z", "scenario.currentOffPeak", "Asia/Shanghai"],
  ["2026-12-01T22:00:00.000Z", "scenario.currentOffPeak", "Unknown/Zone"],
])(
  "shows the active time-window rate beside the alternate period rate at %s",
  (time, label, timeZone) => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(time))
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
                  amount: 0.6,
                  currency: "CNY",
                  unit: "token",
                  per: 1_000_000,
                },
              },
            },
            {
              id: "peak-morning",
              conditions: [
                {
                  kind: "time-window",
                  timeZone,
                  startMinute: 540,
                  endMinute: 720,
                  days:
                    timeZone === "Unknown/Zone" ? undefined : [1, 2, 3, 4, 5],
                },
              ],
              rates: {
                input: {
                  amount: 1.2,
                  currency: "CNY",
                  unit: "token",
                  per: 1_000_000,
                },
              },
            },
          ],
        }}
        priceDisplay={{ target: CURRENCIES.CNY }}
      />,
    )

    expect(screen.getByText(label)).toBeVisible()
    if (timeZone === "Unknown/Zone")
      expect(container).toHaveTextContent(timeZone)
    expect(container).toHaveTextContent("¥1.20/M")
    expect(container).toHaveTextContent("¥0.6000/M")
  },
)

it("shows the published base rates until the user opens the price tiers", async () => {
  const user = userEvent.setup()
  render(
    <ModelPublishedPricing
      priceDisplay={{ target: CURRENCIES.USD }}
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
  expect(screen.getByText("$1.00")).toBeVisible()
  expect(
    screen.getByText('scenario.displayConversion {"rate":7}'),
  ).toBeVisible()
  expect(screen.queryByText(/\$2/)).not.toBeInTheDocument()
  const trigger = screen.getByRole("button", {
    name: /^scenario.viewPriceTiers.*2/,
  })
  expect(trigger).toHaveTextContent(/scenario.viewPriceTiers.*2/)
  await user.click(trigger)
  expect(trigger).toHaveTextContent("scenario.hidePriceTiers")
  expect(screen.getByText(/\$2/)).toBeVisible()
  await user.click(trigger)
  expect(screen.queryByText(/\$2/)).not.toBeInTheDocument()
  expect(screen.getByText("$1.00")).toBeVisible()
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
              kind: PRICING_SOURCE_NOTE_KINDS.ROUTING_CONTEXT,
              channelName: "Dedicated",
              dedicated: true,
              multiplier: 1,
            },
            {
              kind: PRICING_SOURCE_NOTE_KINDS.ROUTING_CONTEXT,
              dedicated: false,
              multiplier: 2,
            },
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

it("shows the published currency as the main price with an optional converted footnote", () => {
  const pricing: Parameters<typeof ModelPublishedPricing>[0]["pricing"] = {
    source: { kind: "catalog" },
    schedule: [
      {
        id: "base",
        conditions: [],
        rates: {
          input: {
            amount: 25,
            currency: "CNY",
            unit: "token",
            per: 1_000_000,
          },
          output: {
            amount: 150,
            currency: "CNY",
            unit: "token",
            per: 1_000_000,
          },
        },
      },
    ],
  }
  const { container, rerender } = render(
    <ModelPublishedPricing
      pricing={pricing}
      exchangeRate={7.2}
      priceDisplay={{ showReference: true }}
    />,
  )

  expect(container).toHaveTextContent("¥25.00/M")
  expect(container).toHaveTextContent("≈ $3.47/M")
  expect(container).toHaveTextContent("¥150.00/M")
  expect(container).toHaveTextContent("≈ $20.83/M")

  rerender(
    <ModelPublishedPricing
      pricing={pricing}
      exchangeRate={7.2}
      priceDisplay={{ showReference: false }}
    />,
  )
  expect(container).toHaveTextContent("¥25.00/M")
  expect(container).not.toHaveTextContent("≈ $3.47/M")
})

it("renders 12-hour cache write and SVG authoring meters", () => {
  locale.language = "zh-CN"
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
                amount: 20,
                currency: "CNY",
                unit: "token",
                per: 1_000_000,
              },
              output: {
                amount: 120,
                currency: "CNY",
                unit: "token",
                per: 1_000_000,
              },
              [PRICING_METERS.CACHE_WRITE12H]: {
                amount: 5,
                currency: "CNY",
                unit: "token",
                per: 1_000_000,
              },
              [PRICING_METERS.SVG_INPUT]: {
                amount: 8,
                currency: "CNY",
                unit: "token",
                per: 1_000_000,
              },
              [PRICING_METERS.SVG_OUTPUT]: {
                amount: 40,
                currency: "CNY",
                unit: "token",
                per: 1_000_000,
              },
            },
          },
        ],
      }}
      exchangeRate={7.2}
      priceDisplay={{ showReference: false }}
    />,
  )

  expect(container).toHaveTextContent("12 小时缓存写入")
  expect(container).toHaveTextContent("SVG 创作输入")
  expect(container).toHaveTextContent("SVG 创作输出")
  expect(container).toHaveTextContent("¥5.00/M")
  expect(container).toHaveTextContent("¥8.00/M")
  expect(container).toHaveTextContent("¥40.00/M")
})

it("keeps schedule detail prices in the published currency with an optional converted line", () => {
  const { container } = render(
    <ModelPricingSchedule
      schedule={[
        {
          id: "base",
          conditions: [],
          rates: {
            input: {
              amount: 25,
              currency: "CNY",
              unit: "token",
              per: 1_000_000,
            },
          },
        },
      ]}
      source={{ kind: "catalog" }}
      exchangeRate={7.2}
      priceDisplay={{ showReference: true }}
    />,
  )

  expect(container).toHaveTextContent("CNY: ¥25.0000")
  expect(container).toHaveTextContent("≈ $3.4722")
})

it("discloses excluded charges next to a published rate", () => {
  render(
    <ModelPublishedPricing
      pricing={{
        source: { kind: "catalog", hasUnpricedCharges: true },
        schedule: [
          {
            id: "base",
            conditions: [],
            rates: {
              request: { amount: 1, currency: "USD", unit: "request", per: 1 },
            },
          },
        ],
      }}
    />,
  )
  expect(screen.getByText("scenario.additionalChargesExcluded")).toBeVisible()
  expect(screen.getByText(/\$1/)).toBeVisible()
})
