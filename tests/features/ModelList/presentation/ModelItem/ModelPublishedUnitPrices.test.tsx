import { expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { ModelPublishedUnitPrices } from "~/features/ModelList/presentation/ModelItem/ModelPublishedUnitPrices"
import type { PublishedUnitPrice } from "~/services/modelList/pricingModel"
import { render, screen } from "~~/tests/test-utils/render"

const currencyImageRate = {
  asset: { kind: "currency", code: "USD" },
  meter: "image",
  unit: "image",
  amount: 0.25,
  per: 1,
} as const satisfies PublishedUnitPrice

it("preserves a very small positive currency rate instead of rounding to zero", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 0.0000001,
          per: 1_000_000,
        },
      ]}
      isAvailableForUser
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByText("$0.0000001")).toBeVisible()
  expect(screen.getByText("$0.0000001").parentElement).toHaveTextContent(
    "$0.0000001/M",
  )
  expect(screen.queryByText("$0.000000")).toBeNull()
})

it.each([
  { amount: 1e-25, per: 1, unit: "image", expected: "$1.00e-25" },
  { amount: 1e-221, per: 1, unit: "image", expected: "$1.00e-221" },
  { amount: 1e-320, per: 1_000_000, unit: "token", expected: "$1.00e-320" },
  { amount: 1e-300, per: 1e30, unit: "image", expected: "$1.00e-330" },
  {
    amount: 1e-300,
    per: 1e30,
    unit: "image",
    exchangeRate: 7,
    expected: "¥7.00e-330",
  },
] as const)(
  "keeps $amount per $per $unit visible as $expected below the decimal display range",
  ({ amount, per, unit, expected, ...options }) => {
    const exchangeRate =
      "exchangeRate" in options ? options.exchangeRate : undefined
    render(
      <ModelPublishedUnitPrices
        prices={[
          {
            asset: { kind: "currency", code: "USD" },
            meter: unit === "token" ? "input" : "image",
            unit,
            amount,
            per,
          },
        ]}
        isAvailableForUser
        priceDisplay={{ target: exchangeRate ? "CNY" : "USD" }}
        exchangeRate={exchangeRate}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText(expected)).toBeVisible()
  },
)

it.each([
  { amount: 0.0000001, expected: "$0.0000001" },
  { amount: 0, expected: "$0" },
])(
  "formats $amount exactly for currency unit rates",
  ({ amount, expected }) => {
    render(
      <ModelPublishedUnitPrices
        prices={[
          {
            asset: { kind: "currency", code: "USD" },
            meter: "input",
            unit: "token",
            amount,
            per: 1_000_000,
          },
        ]}
        isAvailableForUser
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText(expected)).toBeVisible()
  },
)

it("retains the native CNY asset symbol", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          asset: { kind: "currency", code: "CNY" },
          meter: "outputImage",
          unit: "image",
          amount: 0.25,
          per: 1,
        },
      ]}
      isAvailableForUser
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByText("¥0.25")).toBeVisible()
  expect(screen.getByText("¥0.25").parentElement).toHaveTextContent(
    "¥0.25 / modelList:scenario.compactRateUnits.image",
  )
})

it.each([
  { amount: 1e-120, per: 2e-120, expected: "$0.5" },
  { amount: 1e101, per: 1e101, expected: "$1" },
  { amount: 1e101, per: 1, expected: "$1.00e+101" },
])(
  "shows $expected per image when exact arithmetic cannot represent $amount per $per",
  ({ amount, per, expected }) => {
    render(
      <ModelPublishedUnitPrices
        prices={[{ ...currencyImageRate, amount, per }]}
        isAvailableForUser
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText(expected)).toBeVisible()
    expect(screen.getByText(expected).parentElement).toHaveTextContent(
      `${expected} / modelList:scenario.compactRateUnits.image`,
    )
  },
)

it.each([
  { amount: Infinity, per: 1 },
  { amount: -1, per: 1 },
  { amount: 1, per: NaN },
  { amount: 1, per: 0 },
])(
  "renders no rate for an invalid amount or denominator ($amount / $per)",
  ({ amount, per }) => {
    const { container } = render(
      <ModelPublishedUnitPrices
        prices={[{ ...currencyImageRate, amount, per }]}
        isAvailableForUser
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(container).toBeEmptyDOMElement()
  },
)

it("keeps a valid currency rate visible when a quota rate overflows", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          asset: {
            kind: "quota",
            id: "points",
            label: "Points",
            displayScale: 1,
            displayLabel: "points",
          },
          meter: "outputImage",
          unit: "image",
          amount: Number.MAX_VALUE,
          per: 0.5,
        },
        currencyImageRate,
      ]}
      isAvailableForUser
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByText("$0.25")).toBeVisible()
  expect(
    screen.queryByText("modelList:scenario.rateItems.outputImage"),
  ).not.toBeInTheDocument()
})

it("converts published USD prices, including tiny rates and zero, while preserving native assets", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 1e-7,
          per: 1_000_000,
        },
        {
          asset: { kind: "currency", code: "USD" },
          meter: "output",
          unit: "token",
          amount: 0,
          per: 1_000_000,
        },
        {
          asset: { kind: "currency", code: "CNY" },
          meter: "outputImage",
          unit: "image",
          amount: 0.25,
          per: 1,
        },
        {
          asset: {
            kind: "quota",
            id: "points",
            label: "Points",
            displayScale: 1,
            displayLabel: "points",
          },
          meter: "image",
          unit: "image",
          amount: 12,
          per: 1,
        },
      ]}
      isAvailableForUser
      priceDisplay={{ target: CURRENCIES.CNY }}
      exchangeRate={7}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByText("¥0.0000007").parentElement).toHaveTextContent(
    "¥0.0000007/M",
  )
  expect(screen.getByText("¥0").parentElement).toHaveTextContent("¥0/M")
  expect(screen.getByText("¥0.25")).toBeVisible()
  expect(screen.getByText("12 points")).toBeVisible()
  expect(screen.getByText(/modelList:scenario.displayConversion/)).toBeVisible()
  expect(screen.queryByText(/^\$/)).toBeNull()
})

it("explains an unknown billing unit without rendering its rate", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "fortnight",
          amount: 0.01,
          per: 1,
        } as unknown as PublishedUnitPrice,
      ]}
      isAvailableForUser
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(
    screen.getByText("modelList:scenario.unrecognizedRateUnit"),
  ).toBeVisible()
  expect(screen.queryByText(/fortnight|undefined|^\$/)).not.toBeInTheDocument()
})

it("explains a known unit that does not match its meter", () => {
  render(
    <ModelPublishedUnitPrices
      prices={[
        {
          ...currencyImageRate,
          meter: "input",
          unit: "image",
        } as unknown as PublishedUnitPrice,
      ]}
      isAvailableForUser
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(
    screen.getByText("modelList:scenario.unrecognizedRateUnit"),
  ).toBeVisible()
  expect(screen.queryByText(/\$0\.25/)).not.toBeInTheDocument()
})

it("projects each published currency independently and keeps the original beside a converted price", () => {
  const prices = [
    currencyImageRate,
    {
      ...currencyImageRate,
      asset: { kind: "currency", code: "CNY" },
      amount: 4,
    } as const,
  ]
  const view = (
    target?: "USD" | "CNY",
    showReference = true,
    exchangeRate = 8,
  ) => (
    <ModelPublishedUnitPrices
      prices={prices}
      isAvailableForUser
      exchangeRate={exchangeRate}
      priceDisplay={{ target, showReference }}
    />
  )
  const { rerender, container } = render(view("USD"), {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  expect(screen.getByText("$0.5")).toBeVisible()
  expect(container).toHaveTextContent("≈ ¥2")
  expect(container).toHaveTextContent("originalPrice ¥4")
  rerender(view("CNY", false))
  expect(screen.getByText("¥2")).toBeVisible()
  expect(container).not.toHaveTextContent("$")
  rerender(view())
  expect(screen.getByText("¥4")).toBeVisible()
  expect(screen.getByText("$0.25")).toBeVisible()
  rerender(view("USD", true, 0))
  expect(screen.getByText("¥4")).toBeVisible()
  expect(container).not.toHaveTextContent("$4")
})
