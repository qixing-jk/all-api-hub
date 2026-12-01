import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { ModelGroupQuotes } from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import type { ModelOfferPrice } from "~/features/ModelList/presentation/modelListItems"
import {
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import type { PublishedPricing } from "~/services/modelPricing/publishedPricing"
import { render, screen } from "~~/tests/test-utils/render"

const publishedPricing: PublishedPricing = {
  source: { kind: "catalog" },
  schedule: [
    {
      id: "base",
      conditions: [],
      rates: {
        input: {
          amount: 0.25,
          currency: "USD",
          unit: "token",
          per: 1_000_000,
        },
      },
    },
  ],
}
const baseSchedule = publishedPricing.schedule[0]!
const quote = (amount: number): QuoteResult => ({
  status: QUOTE_STATUSES.COMPLETE,
  amount,
  currency: "USD",
  unit: QUOTE_UNITS.REQUEST,
  schedule: [],
  lines: [],
  matchedRules: [],
  issues: [],
  source: { kind: "catalog" },
})

describe("ModelGroupQuotes", () => {
  it("compares channel rates, identifies the lowest offer, selects a group, and resets", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onReset = vi.fn()
    const rows: ModelOfferPrice[] = [
      {
        offer: { scope: { kind: "route", id: "default", label: "Default" } },
        price: { quote: quote(0.25) },
      },
      {
        offer: { scope: { kind: "route", id: "economy", label: "Economy" } },
        price: { quote: quote(0.1) },
      },
    ]

    render(
      <ModelGroupQuotes
        groups={["default", "economy"]}
        currentGroup="default"
        currentOffer={{
          scope: { kind: "route", id: "default", label: "Default" },
        }}
        readOfferPrices={vi.fn(() => rows)}
        onSelect={onSelect}
        onReset={onReset}
        showRealPrice={false}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText("modelList:groupQuotes.currentRoute")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )
    expect(screen.getByText("Default").closest("li")).toHaveTextContent(
      "$0.250000",
    )
    expect(screen.getByText("Economy").closest("li")).toHaveTextContent(
      "$0.100000",
    )
    expect(screen.getByText("modelList:scenario.lowest")).toBeVisible()
    await user.click(screen.getByText("Economy"))
    expect(onSelect).toHaveBeenCalledWith("economy")
    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.automatic" }),
    )
    expect(onReset).toHaveBeenCalledOnce()
  })

  it("keeps reset available for a pinned single route while collapsed", async () => {
    const user = userEvent.setup()
    const onReset = vi.fn()

    render(
      <ModelGroupQuotes
        groups={["channel"]}
        currentGroup="channel"
        currentOffer={{
          scope: { kind: "route", id: "channel", label: "Channel" },
        }}
        readOfferPrices={() => []}
        onReset={onReset}
        showRealPrice={false}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const resetButton = screen.getByRole("button", {
      name: "modelList:groupQuotes.automatic",
    })
    expect(resetButton).toBeVisible()
    await user.click(resetButton)

    expect(onReset).toHaveBeenCalledOnce()
  })

  it("converts simple published rates and preserves conditional source rates", async () => {
    const user = userEvent.setup()
    const simpleSchedule: PublishedPricing["schedule"] = [
      {
        id: "simple",
        conditions: [],
        rates: {
          input: {
            amount: 1,
            currency: "USD",
            unit: "token",
            per: 1_000_000,
          },
        },
      },
    ]
    render(
      <>
        <ModelGroupQuotes
          groups={["simple", "conditional", "unpublished"]}
          readOfferPrices={() => [
            {
              offer: {
                scope: { kind: "route", id: "simple", label: "Simple" },
              },
              price: {
                publishedPricing: {
                  source: { kind: "catalog" },
                  schedule: simpleSchedule,
                },
              },
            },
            {
              offer: {
                scope: {
                  kind: "route",
                  id: "conditional",
                  label: "Conditional",
                },
              },
              price: {
                publishedPricing: {
                  source: { kind: "catalog" },
                  schedule: [
                    ...simpleSchedule,
                    {
                      id: "tier",
                      conditions: [
                        {
                          kind: "range",
                          axis: "inputTokens",
                          min: 100_000,
                        },
                      ],
                      rates: {
                        input: {
                          amount: 2,
                          currency: "USD",
                          unit: "token",
                          per: 1_000_000,
                        },
                      },
                    },
                  ],
                },
              },
            },
            {
              offer: {
                scope: {
                  kind: "route",
                  id: "unpublished",
                  label: "Unpublished",
                },
              },
              publishedPriceText: "Contact sales",
            },
          ]}
          showRealPrice={true}
          exchangeRate={7}
        />
      </>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )

    expect(screen.getByText("¥7.00/M")).toBeVisible()
    expect(screen.getByText("$1.00/M")).toBeVisible()
    expect(screen.getByText("modelList:scenario.conditional")).toBeVisible()
    expect(screen.getByText("Contact sales")).toBeVisible()
  })

  it("shows conditional schedules and preserves the reference-only source link", async () => {
    const user = userEvent.setup()
    render(
      <ModelGroupQuotes
        groups={["vip"]}
        kind="reference"
        readOfferPrices={() => [
          {
            offer: { scope: { kind: "reference", id: "vip", label: "VIP" } },
            price: {
              publishedPricing: {
                ...publishedPricing,
                schedule: [
                  ...publishedPricing.schedule,
                  {
                    id: "long",
                    conditions: [
                      { kind: "range", axis: "inputTokens", min: 100_000 },
                    ],
                    rates: baseSchedule.rates,
                  },
                ],
              },
            },
          },
          {
            offer: {
              scope: { kind: "reference", id: "unknown", label: "Unknown" },
            },
            publishedPriceText: "Contact sales",
          },
        ]}
        pricingSourceUrl="https://example.com/pricing"
        showRealPrice={false}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )
    expect(screen.getByText(/modelList:contextTokenRange/)).toBeVisible()
    expect(screen.getByText("Contact sales")).toBeVisible()
    expect(
      screen.getByRole("link", { name: "modelList:scenario.source" }),
    ).toHaveAttribute("href", "https://example.com/pricing")
  })
})
