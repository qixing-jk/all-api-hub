import { expect, it } from "vitest"

import { ModelPublishedUnitPrices } from "~/features/ModelList/presentation/ModelItem/ModelPublishedUnitPrices"
import type { PublishedUnitPrice } from "~/services/modelList/pricingModel"
import { render, screen } from "~~/tests/test-utils/render"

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
        showRealPrice={exchangeRate !== undefined}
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
      showRealPrice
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

it("does not render an unknown price unit as an undefined label", () => {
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

  expect(screen.queryByText(/fortnight|undefined/)).toBeNull()
  expect(screen.queryByText("$0.0100")).toBeNull()
})
