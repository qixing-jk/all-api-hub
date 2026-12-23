import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { projectOfferPrice } from "~/features/ModelList/presentation/modelCardProjection"
import {
  ModelGroupQuotes,
  QUOTE_PARTS,
} from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import type { ModelOfferPrice } from "~/features/ModelList/presentation/modelListItems"
import {
  DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  MODEL_PRICE_COMPARISON_PRESETS,
} from "~/features/ModelList/pricing/priceComparison"
import {
  calculateModelListPrices,
  rankModelListPrices,
} from "~/features/ModelList/pricing/priceEvaluation"
import { PricingScenarioNavigation } from "~/features/ModelList/pricing/pricingScenarioNavigation"
import enModelList from "~/locales/en/modelList.json"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  MODEL_PRICING_BILLING_TYPES as BILLING,
  MODEL_OFFER_DETAIL_KINDS,
  type ModelOfferScopeDetail,
} from "~/services/modelList/pricingModel"
import {
  MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE,
  PRICE_RATE_UNITS,
  PRICING_METERS,
  PRICING_SOURCE_KINDS,
  QUOTE_STATUSES,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import type { QuoteResult } from "~/services/modelPricing/pricingPlan"
import type { PublishedPricing } from "~/services/modelPricing/publishedPricing"
import type { CurrencyType } from "~/types"
import { testI18n } from "~~/tests/test-utils/i18n"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"
import { render, screen, within } from "~~/tests/test-utils/render"

function rowsFor(offers: ModelOfferPrice[]) {
  return () =>
    offers.map((row) => ({
      ...row,
      ...projectOfferPrice(row.price, undefined, row.offer.scope, row),
    }))
}

function routeOffer(id: string, price?: ModelOfferPrice["price"]) {
  return {
    offer: { scope: { kind: OFFER_SCOPE.ROUTE, id, label: id } },
    price,
  } satisfies ModelOfferPrice
}

const publishedPricing: PublishedPricing = {
  source: { kind: PRICING_SOURCE_KINDS.CATALOG },
  schedule: [
    {
      id: "base",
      conditions: [],
      rates: {
        input: {
          amount: 0.25,
          currency: CURRENCIES.USD,
          unit: PRICE_RATE_UNITS.TOKEN,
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
  currency: CURRENCIES.USD,
  unit: QUOTE_UNITS.REQUEST,
  schedule: [],
  lines: [],
  matchedRules: [],
  issues: [],
  source: { kind: PRICING_SOURCE_KINDS.CATALOG },
})

function rates(
  input: number,
  output: number,
  currency: CurrencyType = CURRENCIES.USD,
): { publishedPricing: PublishedPricing } {
  const token = { ...baseSchedule.rates.input!, currency }
  return {
    publishedPricing: {
      ...publishedPricing,
      schedule: [
        {
          ...baseSchedule,
          rates: {
            input: { ...token, amount: input },
            output: { ...token, amount: output },
          },
        },
      ],
    },
  }
}

describe("ModelGroupQuotes", () => {
  it("reserves IDs outside the preview without pricing every group", async () => {
    const groups = ["first", "two", "three", "four", "five", "last"]
    const names: Record<string, string> = {
      first: "last",
      two: "Special",
      last: "Special",
    }
    const rows: ModelOfferPrice[] = groups.map((id) => ({
      offer: {
        scope: {
          kind: OFFER_SCOPE.GROUP,
          id,
          label: names[id] ?? id,
        },
      },
      price: { quote: quote(1) },
    }))
    const user = userEvent.setup()
    const readRows = vi.fn((limit?: number) => rowsFor(rows.slice(0, limit))())
    render(
      <ModelGroupQuotes
        groups={groups}
        groupDisplayNames={names}
        currentGroup="first"
        currentOffer={rows[0]!.offer}
        readRows={readRows}
        showQuickSwitch
        onSelect={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(readRows.mock.calls).toEqual([[5]])
    expect(screen.getByRole("button", { name: /^two · Special/ })).toBeVisible()
    expect(
      screen.getByRole("button", { name: /^first · last/, pressed: true }),
    ).toBeVisible()
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    expect(screen.getByRole("button", { name: /^two · Special/ })).toBeVisible()
    expect(
      screen.getByRole("button", { name: /^first · last/, pressed: true }),
    ).toBeVisible()
  })

  it("copies the original ID for an aliased choice in a short group list", async () => {
    const user = userEvent.setup()
    const groups = ["basic", "plus"]
    const rows: ModelOfferPrice[] = groups.map((id) => ({
      offer: {
        scope: {
          kind: OFFER_SCOPE.GROUP,
          id,
          label: id === "basic" ? "Basic tier" : id,
        },
      },
      price: { quote: quote(1) },
    }))
    render(
      <ModelGroupQuotes
        groups={groups}
        currentGroup="basic"
        currentOffer={rows[0]!.offer}
        readRows={rowsFor(rows)}
        showQuickSwitch
        onSelect={vi.fn()}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(screen.getByRole("button", { name: /directory.copy/ }))
    expect(await navigator.clipboard.readText()).toBe("basic")
  })

  it("distinguishes same-name group quotes in both shortcuts and price details", async () => {
    const groups = ["default", "vip"]
    const rows: ModelOfferPrice[] = groups.map((id) => ({
      offer: {
        scope: { kind: OFFER_SCOPE.GROUP, id, label: "Gold" },
        multiplier: 1,
      },
      price: { quote: quote(1) },
    }))
    const onSelect = vi.fn()
    const user = userEvent.setup()
    render(
      <ModelGroupQuotes
        groups={groups}
        currentGroup="default"
        currentOffer={rows[0]!.offer}
        readRows={rowsFor(rows)}
        showQuickSwitch
        expanded
        onSelect={onSelect}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(screen.getByRole("button", { name: /^vip · Gold/ }))
    expect(onSelect).toHaveBeenCalledWith("vip")
    expect(screen.getAllByText(/default · Gold/).length).toBeGreaterThan(1)
  })

  function browse(
    rows: (ReturnType<typeof routeOffer> &
      Pick<ModelOfferPrice, "publishedUnitPrices">)[],
    current = 0,
    locked = false,
  ) {
    const onSelect = vi.fn()
    render(
      <ModelGroupQuotes
        groups={rows.map((row) => row.offer.scope.id)}
        currentOffer={rows[current]!.offer}
        currentGroup={rows[current]!.offer.scope.id}
        readRows={(limit) => rowsFor(rows.slice(0, limit))()}
        routeMode={{ browsing: true, locked, candidateCount: rows.length }}
        onSelect={onSelect}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    return onSelect
  }

  it("keeps manual pin wording and restore action in expanded single-account route details", async () => {
    const rows = [routeOffer("A", rates(1, 2)), routeOffer("B", rates(2, 3))]
    const onReset = vi.fn()
    render(
      <ModelGroupQuotes
        groups={["A", "B"]}
        currentOffer={rows[0]!.offer}
        currentGroup="A"
        readRows={rowsFor(rows)}
        onSelect={vi.fn()}
        onReset={onReset}
        routeMode={{ browsing: true, locked: true, candidateCount: 2 }}
        expanded
        part={QUOTE_PARTS.ROWS}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText(/groupQuotes.routePinned/)).toHaveTextContent("A")
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /restoreAuto/ }))
    expect(onReset).toHaveBeenCalledOnce()
  })

  it("keeps the current label beside a manual pin and explains ambiguous audio icons in words", async () => {
    const makeAudio = (
      id: string,
      input: number,
      audioInput: number,
      audioOutput: number,
    ) => {
      const token = baseSchedule.rates.input!
      return routeOffer(id, {
        publishedPricing: {
          ...publishedPricing,
          schedule: [
            {
              ...baseSchedule,
              rates: {
                input: { ...token, amount: input },
                audioInput: { ...token, amount: audioInput },
                audioOutput: { ...token, amount: audioOutput },
              },
            },
          ],
        },
      })
    }
    const select = browse(
      [
        makeAudio("A", 1, 1, 5),
        makeAudio("B", 3, 2, 1),
        makeAudio("C", 4, 4, 4),
      ],
      0,
      true,
    )
    expect(screen.queryByRole("button", { name: /meterLegend/ })).toBeNull()
    const current = screen.getByRole("group", { name: "A" })
    expect(current).toHaveTextContent("groupQuotes.currentRouteBadge")
    expect(current).toHaveTextContent("groupQuotes.routePinned")
    expect(
      within(screen.getByRole("group", { name: "C" })).queryByRole("button", {
        name: /lowestByMeter/,
      }),
    ).toBeNull()
    const user = userEvent.setup()
    await user.click(within(current).getByText("+1"))
    expect(screen.getByRole("dialog")).toHaveTextContent("scenario.audioInput")
    expect(select).not.toHaveBeenCalled()
  })

  it.each([
    { extra: [PRICING_METERS.CACHE_WRITE1H] },
    {
      extra: [
        PRICING_METERS.CACHE_READ,
        PRICING_METERS.CACHE_WRITE,
        PRICING_METERS.AUDIO_INPUT,
      ],
    },
  ])(
    "lists minima by name when the matrix cannot show $extra alongside input and output",
    async ({ extra }) => {
      const offer = (id: string, input: number, output: number) => {
        const price = rates(input, output)
        const meters = price.publishedPricing.schedule[0]!.rates
        for (const meter of extra)
          meters[meter] = { ...baseSchedule.rates.input!, amount: input }
        return routeOffer(id, price)
      }
      const select = browse([offer("A", 1, 2), offer("B", 2, 1)])
      expect(screen.queryByRole("button", { name: /meterLegend/ })).toBeNull()
      const first = within(screen.getByRole("group", { name: "A" }))
      await userEvent
        .setup()
        .click(first.getByRole("button", { name: /lowestByMeter/ }))
      const dialog = screen.getByRole("dialog")
      expect(dialog).toHaveTextContent("scenario.meters.input")
      for (const meter of extra) expect(dialog).toHaveTextContent(meter)
      expect(select).not.toHaveBeenCalled()
    },
  )

  it("leaves matching meters outside the selected asset out of the matrix", async () => {
    browse([
      routeOffer("Base", rates(1, 5)),
      routeOffer("Other", rates(3, 2)),
      routeOffer("Yuan", rates(2, 1, CURRENCIES.CNY)),
      {
        ...routeOffer("Credits"),
        publishedUnitPrices: (
          [PRICING_METERS.INPUT, PRICING_METERS.OUTPUT] as const
        ).map((meter) => ({
          meter,
          unit: PRICE_RATE_UNITS.TOKEN,
          asset: {
            kind: ASSET_KINDS.Quota,
            id: "points",
            label: "points",
            displayLabel: "points",
            displayScale: 1,
          },
          amount: 1,
          per: 1_000_000,
        })),
      },
    ])
    expect(screen.getAllByRole("button", { name: /notLowest/ })).toHaveLength(2)
    for (const name of ["Yuan", "Credits"]) {
      const row = within(screen.getByRole("group", { name }))
      expect(
        row.queryByRole("button", { name: /notLowest|lowestByMeter/ }),
      ).toBeNull()
      expect(row.getAllByText("·")).toHaveLength(2)
      expect(row.getAllByRole("img", { name: /notComparable/ })).toHaveLength(2)
    }
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /meterLegend/ }))
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "groupQuotes.meterLegendHint",
    )
  })

  it("explains each distinct minimum and tied meter without selecting the previewed route", async () => {
    const user = userEvent.setup()
    const select = browse([
      routeOffer("Base", rates(1, 100)),
      routeOffer("Other", rates(10, 1)),
      routeOffer("Tie", rates(1, 5)),
    ])
    await user.click(screen.getByRole("button", { name: /meterLegend/ }))
    const legend = screen.getByRole("dialog")
    expect(legend).toHaveTextContent("scenario.meters.input")
    expect(legend).toHaveTextContent("scenario.meters.output")
    await user.keyboard("{Escape}")
    const base = within(screen.getByRole("group", { name: "Base" }))
    expect(base.getAllByRole("button", { name: /notLowest/ })).toHaveLength(2)
    const other = within(screen.getByRole("group", { name: "Other" }))
    const winner = other.getByRole("button", { name: /lowestByMeter/ })
    await user.hover(winner)
    expect(await screen.findByRole("dialog")).toHaveTextContent("$1.00/M")
    await user.click(winner)
    await user.keyboard("{Escape}")
    expect(select).not.toHaveBeenCalled()
  })

  it.each([
    ["identical minima", rates(1, 1)],
    ["another currency", rates(2, 2, CURRENCIES.CNY)],
    ["no published rates", undefined],
  ] as const)("shows no winner or legend for %s", (_, price) => {
    browse([routeOffer("Base", rates(1, 1)), routeOffer("Other", price)])
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
    expect(screen.queryByRole("button", { name: /meterLegend/ })).toBeNull()
  })

  it.each([
    [0, 0.5, "—"],
    [0.5, 0, "-100%~0%"],
    [0, 0, "groupQuotes.samePrice"],
  ] as const)(
    "compares cache read %s to %s even with a zero baseline",
    (base, other, expected) => {
      function cached(id: string, amount: number) {
        const price = rates(1, 2)
        price.publishedPricing.schedule[0]!.rates.cacheRead = {
          ...baseSchedule.rates.input!,
          amount,
        }
        return routeOffer(id, price)
      }
      browse([cached("Base", base), cached("Other", other)])
      expect(screen.getByRole("group", { name: "Other" })).toHaveTextContent(
        expected,
      )
      if (base !== other) {
        expect(
          screen.getByRole("group", { name: base ? "Other" : "Base" }),
        ).toHaveTextContent("groupQuotes.lowestAll")
      }
    },
  )

  it("recognizes a dominant route even when every individual minimum is tied, including zero", () => {
    browse([
      routeOffer("Base", rates(1, 2)),
      routeOffer("Best", rates(0, 2)),
      routeOffer("Third", rates(0, 3)),
    ])
    expect(screen.getByRole("group", { name: "Best" })).toHaveTextContent(
      "groupQuotes.lowestAll",
    )
    expect(screen.queryByRole("button", { name: /meterLegend/ })).toBeNull()
  })

  const freeRequest = {
    amount: 0,
    currency: CURRENCIES.USD,
    unit: PRICE_RATE_UNITS.REQUEST,
    per: 1,
  }

  it.each([2, 5])(
    "ignores only same-rule token placeholders when browsing %i routes",
    async (count) => {
      const base = rates(1, 2)
      base.publishedPricing.schedule[0]!.rates.request = freeRequest
      browse(
        [
          routeOffer("Base", base),
          routeOffer("Other", rates(0.25, 3)),
          routeOffer("Third", rates(3, 4)),
          routeOffer("Fourth", rates(3, 3)),
          routeOffer("Fifth", rates(4, 4)),
        ].slice(0, count),
      )
      if (count === 5)
        await userEvent
          .setup()
          .click(screen.getByRole("button", { name: /directory.expand/ }))
      const other = within(screen.getByRole("group", { name: "Other" }))
      expect(other.queryByText(/missingRates/)).toBeNull()
      expect(other.getByRole("button", { name: /lowestByMeter/ })).toBeVisible()
    },
  )

  it.each([2, 5])(
    "compares independently published free calls alongside token rates on %i routes",
    async (count) => {
      const rows = Array.from({ length: count }, (_, i) => {
        const price = rates(i + 1, 2)
        price.publishedPricing.schedule.push({
          id: "calls",
          conditions: [],
          rates: { request: { ...freeRequest, amount: i } },
        })
        return routeOffer(String(i), price)
      })
      browse(rows)
      if (count === 5)
        await userEvent
          .setup()
          .click(screen.getByRole("button", { name: /directory.expand/ }))
      const free = screen.getByRole("group", { name: "0" })
      expect(free).toHaveTextContent("groupQuotes.lowestAll")
      expect(free).not.toHaveTextContent("groupQuotes.missingRates")
    },
  )

  it.each([
    { browsing: false, separate: true },
    { browsing: false, separate: false },
    { browsing: true, separate: true },
    { browsing: true, separate: false },
  ])(
    "shows only independent free calls in the directory summary (browsing $browsing, separate $separate)",
    ({ browsing, separate }) => {
      const price = rates(1, 2)
      const { schedule } = price.publishedPricing
      if (separate)
        schedule.push({
          id: "calls",
          conditions: [],
          rates: { request: freeRequest },
        })
      else schedule[0]!.rates.request = freeRequest
      const current = routeOffer("Current", price)
      const rows = Array.from({ length: 5 }, (_, i) =>
        routeOffer(String(i), rates(3, 4)),
      )
      // Browsing filters can remove the current route while retaining its summary.
      if (!browsing) rows[0] = current
      const { container } = render(
        <ModelGroupQuotes
          groups={rows.map(({ offer }) => offer.scope.id)}
          currentOffer={current.offer}
          currentGroup={current.offer.scope.id}
          currentPrice={projectOfferPrice(price)}
          routeMode={{ browsing, locked: false, candidateCount: rows.length }}
          readRows={rowsFor(rows)}
          showQuickSwitch
          onSelect={vi.fn()}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const summary = within(
        container.querySelector<HTMLElement>(".model-route-price-summary")!,
      )
      expect(summary.getByText("$1.00/M")).toBeVisible()
      const request = summary.queryByText(/^\$0 \/ /)
      if (separate) expect(request).toBeVisible()
      else expect(request).toBeNull()
    },
  )

  it("labels a free request-only route and keeps its price comparable", () => {
    browse(
      [1, 0].map((amount) =>
        routeOffer(String(amount), {
          publishedPricing: {
            ...publishedPricing,
            schedule: [
              {
                ...baseSchedule,
                rates: { request: { ...freeRequest, amount } },
              },
            ],
          },
        }),
      ),
    )
    const free = screen.getByRole("group", { name: "0" })
    expect(free).toHaveTextContent("groupQuotes.lowestRequest")
    expect(free).toHaveTextContent("-100%")
  })

  it("withholds icons when every minimum is tied across different routes", () => {
    browse(
      [rates(1, 3), rates(1, 2), rates(3, 1), rates(2, 1)].map((price, i) =>
        routeOffer(String(i), price),
      ),
    )
    expect(
      screen.queryByRole("button", { name: /meterLegend|lowestByMeter/ }),
    ).toBeNull()
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
  })

  it("does not rank output prices in different currencies despite shared input pricing", () => {
    const mixed = rates(2, 1)
    mixed.publishedPricing.schedule[0]!.rates.output!.currency = CURRENCIES.CNY
    browse([routeOffer("Base", rates(1, 2)), routeOffer("Other", mixed)])
    expect(screen.queryByRole("button", { name: /meterLegend/ })).toBeNull()
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
    expect(screen.getByRole("group", { name: "Other" })).toHaveTextContent(
      "+100%",
    )
  })

  it("names the winning meter when only input prices are published", () => {
    const high = rates(1, 2)
    delete high.publishedPricing.schedule[0]!.rates.output
    browse([routeOffer("High", high), routeOffer("Low", { publishedPricing })])
    expect(screen.getByRole("group", { name: "Low" })).toHaveTextContent(
      "groupQuotes.lowestByMeter",
    )
  })

  it("shows each comparable meter in the directory and leaves other currencies unranked", async () => {
    const rows = [
      rates(1, 3),
      rates(3, 1),
      rates(3, 2),
      rates(4, 4),
      rates(1, 1, CURRENCIES.CNY),
    ].map((price, i) => {
      price.publishedPricing.schedule[0]!.rates.cacheRead = {
        ...price.publishedPricing.schedule[0]!.rates.input!,
        amount: i === 2 ? 0 : 1,
      }
      return routeOffer(String(i), price)
    })
    browse(rows)
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /directory.expand/ }))
    expect(
      screen.getAllByRole("button", { name: /lowestByMeter/ }),
    ).toHaveLength(3)
    const foreign = within(screen.getByRole("group", { name: "4" }))
    expect(foreign.getAllByRole("img", { name: /notComparable/ })).toHaveLength(
      3,
    )
  })

  it("keeps directory minima and a manual pin independent of local search", async () => {
    const user = userEvent.setup()
    const select = browse(
      [
        routeOffer("Base", rates(1, 2)),
        routeOffer("Other", rates(0.25, 3)),
        routeOffer("Third", rates(3, 4)),
        routeOffer("Fourth", rates(3, 3)),
        routeOffer("Fifth", rates(4, 4)),
      ],
      0,
      true,
    )
    const current = screen.getByRole("group", { name: "Base" })
    expect(current).toHaveTextContent("groupQuotes.routePinned")
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    await user.click(screen.getByRole("button", { name: /directory.panel/ }))
    const panel = screen.getByRole("dialog", { name: /compareRoutes/ })
    expect(within(panel).getByRole("searchbox")).toHaveFocus()
    await user.keyboard("{Escape}")
    expect(panel).not.toBeInTheDocument()
    await user.type(screen.getByRole("searchbox"), "Other")
    expect(screen.queryByRole("group", { name: "Base" })).toBeNull()
    const other = within(screen.getByRole("group", { name: "Other" }))
    expect(other.getByRole("button", { name: /notLowest/ })).toBeVisible()
    await user.click(other.getByRole("button", { name: /lowestByMeter/ }))
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(select).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "keeps visible omissions but withholds rankings when truncated (partial %s)",
    async (partial) => {
      const user = userEvent.setup()
      const rows = [
        routeOffer("Base", rates(1, 2)),
        routeOffer("Other", partial ? { publishedPricing } : rates(0.25, 3)),
        routeOffer("Third", rates(3, 4)),
        routeOffer("Fourth", rates(3, 3)),
        routeOffer("Fifth", rates(4, 4)),
      ]
      browse(rows)
      const check = (open: boolean) => {
        const other = screen.getByRole("group", { name: "Other" })
        expect(other).toHaveTextContent("-75%")
        expect(other.textContent?.includes("groupQuotes.missingRates")).toBe(
          partial,
        )
        expect(!!screen.queryByRole("group", { name: "Fifth" })).toBe(open)
        expect(!!screen.queryByRole("button", { name: /meterLegend/ })).toBe(
          open && !partial,
        )
        expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
      }
      check(false)
      await user.click(screen.getByRole("button", { name: /directory.expand/ }))
      check(true)
      await user.click(
        screen.getByRole("button", { name: /disclosure.collapse/ }),
      )
      check(false)
    },
  )

  it("keeps shared deltas but never treats an omitted static output price as free, even when pinned", () => {
    const rows = [
      routeOffer("Partial", { publishedPricing }),
      routeOffer("Full", rates(1, 2)),
    ]
    const view = (current: number) => (
      <ModelGroupQuotes
        groups={["Partial", "Full"]}
        currentOffer={rows[current]!.offer}
        currentGroup={rows[current]!.offer.scope.id}
        readRows={rowsFor(rows)}
        routeMode={{ browsing: true, locked: current === 0, candidateCount: 2 }}
        onSelect={vi.fn()}
        showQuickSwitch
      />
    )
    const { rerender } = render(view(1), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const partial = screen.getByRole("group", { name: "Partial" })
    expect(partial).toHaveTextContent("-75%")
    expect(partial).toHaveTextContent("groupQuotes.missingRates")
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
    rerender(view(0))
    expect(partial).toHaveTextContent("groupQuotes.missingRates")
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
  })

  it("compares rates per token and per million without changing the displayed units", () => {
    const rows: ModelOfferPrice[] = ["Base", "Other"].map((id, index) => ({
      ...routeOffer(id),
      publishedUnitPrices: [
        {
          meter: "input",
          unit: "token",
          asset: {
            kind: "quota",
            id: "points",
            label: "points",
            displayLabel: "points",
            displayScale: 1,
          },
          amount: index ? 2_000_000 : 1,
          per: index ? 1_000_000 : 1,
        },
      ],
    }))
    const props = {
      groups: ["Base", "Other"],
      readRows: rowsFor(rows),
      currentOffer: rows[0]!.offer,
      currentGroup: "Base",
      showQuickSwitch: true,
      onSelect: vi.fn(),
      expanded: true,
    }
    render(
      <>
        <ModelGroupQuotes {...props} part={QUOTE_PARTS.SUMMARY} />
        <ModelGroupQuotes {...props} part={QUOTE_PARTS.ROWS} />
      </>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByRole("group", { name: /^Other/ })).toHaveTextContent(
      "+100%",
    )
    expect(screen.getByRole("group", { name: /^Base/ })).toHaveTextContent(
      "groupQuotes.lowest",
    )
    expect(
      screen.getByText("2,000,000 points/M").closest("dd"),
    ).toHaveTextContent("+100%")
  })

  it("compares flat rates in the ledger, previews amounts and keeps all rates in details", async () => {
    const user = userEvent.setup()
    const asset = {
      kind: "quota",
      id: "seconds",
      label: "credits",
      displayLabel: "credits",
      displayScale: 1,
    } as const
    const rows: ModelOfferPrice[] = ["Base", "Other", "Tier"].map(
      (id, index) => ({
        offer: { scope: { kind: OFFER_SCOPE.ROUTE, id, label: id } },
        publishedUnitPrices: [
          {
            meter: "videoSeconds",
            unit: "second",
            asset,
            amount: 100,
            per: 10,
            condition: "Long video",
          },
          ...(index === 2
            ? []
            : ([
                {
                  meter: "videoSeconds",
                  unit: "second",
                  asset,
                  amount: index ? 30 : 20,
                  per: 10,
                },
                {
                  meter: "image",
                  unit: "image",
                  asset,
                  amount: index ? 2 : 4,
                  per: 1,
                },
                {
                  meter: "request",
                  unit: "request",
                  asset,
                  amount: 1,
                  per: index ? 2 : 1,
                },
              ] as const)),
        ],
      }),
    )
    render(
      <ModelGroupQuotes
        groups={["Base", "Other", "Tier"]}
        readRows={rowsFor(rows)}
        currentOffer={rows[0]!.offer}
        currentGroup="Base"
        showQuickSwitch
        onSelect={vi.fn()}
        expanded
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const alternate = screen.getByRole("group", { name: /^Other/ })
    expect(alternate).not.toHaveTextContent("credits")
    expect(alternate).toHaveTextContent("-50%~+50%")
    expect(screen.getByRole("group", { name: /^Tier/ })).toHaveTextContent(
      "scenario.conditional",
    )
    expect(screen.getAllByText("Long video")).toHaveLength(3)
    expect(screen.getByText("0.5 credits")).toBeVisible()
    await user.click(within(alternate).getByText("-50%~+50%"))
    const preview = await screen.findByRole("dialog")
    expect(preview).toHaveTextContent(
      "3 credits / modelList:scenario.compactRateUnits.second",
    )
    expect(preview).not.toHaveTextContent("Long video")
  })

  it.each([true, false])(
    "prices each route from its own published cache rate (available: %s)",
    async (available) => {
      const user = userEvent.setup()
      const raw = buildModelListItemFixture("rates", { a: 1, b: 1 })
      const unit = {
        id: "credits",
        label: "credits",
        displayLabel: "credits",
        displayScale: 1,
      }
      const asset = { kind: "quota", ...unit } as const
      const publishedOffers = ["a", "b"].map((id, index) => ({
        scope: {
          kind: OFFER_SCOPE.ROUTE,
          id,
          label: "Route " + id,
          details: [
            { kind: MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT, milliseconds: 800 },
            { kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE, percent: 0 },
          ],
        },
        billingType: 0 as const,
        quotaPricing: {
          unit,
          rates: { input: { amount: 1, per: 1_000_000 } },
          adjustments: [],
          comparisonScope: "unit" as const,
          rounding: "none" as const,
        },
        publishedUnitPrices: [
          {
            meter: "input" as const,
            unit: "token" as const,
            asset,
            amount: 1,
            per: 1_000_000,
          },
          ...(index && !available
            ? []
            : [
                {
                  meter: "cacheRead" as const,
                  unit: "token" as const,
                  asset,
                  amount: index ? 4 : 2,
                  per: 1_000_000,
                },
              ]),
          ...(index
            ? []
            : [
                {
                  meter: "cacheRead" as const,
                  unit: "token" as const,
                  asset,
                  amount: 30,
                  per: 1_000_000,
                  condition: "Peak",
                },
              ]),
          {
            meter: "imageCache" as const,
            unit: "token" as const,
            asset,
            amount: 100,
            per: 1_000_000,
          },
          {
            meter: "output" as const,
            unit: "token" as const,
            asset: { ...asset, id: "other" },
            amount: 90,
            per: 1_000_000,
          },
        ],
      }))
      const [item] = calculateModelListPrices({
        rawItems: [{ ...raw, model: { ...raw.model, publishedOffers } }],
        getGroupCandidates: () => undefined,
        comparisonCurrency: CURRENCIES.USD,
        isPriceComparisonActive: true,
        priceComparisonWeights: {
          input: 0,
          output: 0,
          cacheRead: 1,
          cacheWrite: 0,
        },
      })
      const groups = ["a", "b"]
      const prices = item!.readOfferPrices!(groups)
      expect(prices[0]?.quotaPricing?.rates).toEqual({
        input: { amount: 1, per: 1_000_000 },
        cacheRead: { amount: 2, per: 1_000_000 },
      })
      const props = {
        groups,
        currentGroup: "a",
        currentOffer: prices[0]!.offer,
        readRows: () =>
          prices.map((row) => ({
            ...row,
            ...projectOfferPrice(
              row.price,
              undefined,
              row.offer.scope,
              row,
              raw.source,
            ),
          })),
        showQuickSwitch: true,
        onSelect: vi.fn(),
        expanded: true,
      }
      render(
        <>
          <ModelGroupQuotes {...props} part={QUOTE_PARTS.SUMMARY} />
          <ModelGroupQuotes {...props} part={QUOTE_PARTS.ROWS} />
        </>,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      const other = screen.getByRole("group", { name: "Route b" })
      expect(other).toHaveTextContent(/800 ms.*0%/)
      const label = available ? "+100%" : "modelList:groupQuotes.noQuote"
      expect(other).toHaveTextContent(label)
      await user.click(within(other).getByText(label))
      expect(await screen.findByRole("dialog")).toHaveTextContent(
        available ? "4 credits/M" : "1 credits/M",
      )
      expect(screen.getByText("Peak")).toBeVisible()
    },
  )

  it("does not label an out-of-range quota price as free", () => {
    const rows: ModelOfferPrice[] = [
      {
        ...routeOffer("Extreme"),
        publishedUnitPrices: [
          {
            asset: {
              kind: "quota",
              id: "credits",
              label: "credits",
              displayLabel: "credits",
              displayScale: 1,
            },
            meter: "input",
            unit: "token",
            amount: Number.MIN_VALUE,
            per: Number.MAX_VALUE,
          },
          {
            asset: {
              kind: "quota",
              id: "credits",
              label: "credits",
              displayLabel: "credits",
              displayScale: 1,
            },
            meter: "output",
            unit: "token",
            amount: 0,
            per: 1,
          },
        ],
      },
    ]
    render(
      <ModelGroupQuotes
        groups={["Extreme"]}
        expanded
        readRows={rowsFor(rows)}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getAllByText("0 credits")).toHaveLength(1)
  })

  it("keeps per-call and token rates out of a shared per-million heading", () => {
    render(
      <ModelGroupQuotes
        groups={["mixed"]}
        expanded
        readRows={rowsFor([
          {
            offer: {
              scope: { kind: OFFER_SCOPE.GROUP, id: "mixed", label: "Mixed" },
            },
            price: {
              publishedPricing: {
                source: { kind: "catalog" },
                schedule: [
                  {
                    ...baseSchedule,
                    rates: {
                      ...baseSchedule.rates,
                      request: {
                        unit: "request",
                        currency: "USD",
                        amount: 2,
                        per: 1,
                      },
                    },
                  },
                ],
              },
            },
          },
        ])}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const list = screen.getByRole("list")
    expect(list).toHaveAccessibleName("modelList:groupQuotes.view")
    expect(list).toHaveTextContent("$0.2500/M")
    expect(list).toHaveTextContent("$2.00 / modelList:scenario.requestUnit")
  })

  it("shows just the selected route schedule and folds equal peak windows into one row", () => {
    const peak = (startMinute: number) => ({
      id: String(startMinute),
      conditions: [
        {
          kind: "time-window" as const,
          timeZone: "Asia/Shanghai",
          startMinute,
          endMinute: startMinute + 180,
          days: [1, 2],
        },
      ],
      rates: {
        input: { ...baseSchedule.rates.input!, amount: 0.5 },
        output: baseSchedule.rates.input!,
      },
    })
    const offer = {
      scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Alpha" },
    }
    const schedule = [
      {
        ...baseSchedule,
        rates: {
          ...baseSchedule.rates,
          output: baseSchedule.rates.input!,
        },
      },
      peak(540),
      peak(840),
    ]
    render(
      <ModelGroupQuotes
        part={QUOTE_PARTS.ROWS}
        expanded
        selectedRouteDetails
        route={{
          schedule,
          source: publishedPricing.source,
          breakdown: undefined,
        }}
        groups={["a", "b"]}
        currentGroup="a"
        currentOffer={offer}
        readRows={rowsFor([
          {
            offer,
            price: {
              publishedPricing: {
                ...publishedPricing,
                schedule,
              },
            },
          },
          {
            offer: {
              scope: { kind: OFFER_SCOPE.ROUTE, id: "b", label: "Beta" },
            },
            price: {
              publishedPricing: {
                ...publishedPricing,
                schedule: [baseSchedule, peak(60)],
              },
            },
          },
        ])}
        exchangeRate={7}
        priceDisplay={{ showReference: true }}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByRole("table")).toHaveTextContent("$0.5000")
    expect(screen.getAllByRole("row")).toHaveLength(3)
    expect(
      screen.getByRole("row", { name: /9:00–12:00.*14:00–17:00/ }),
    ).toHaveTextContent("¥3.5000")
    expect(screen.getByRole("table")).not.toHaveTextContent("1:00–4:00")
    expect(screen.getByRole("table")).toHaveTextContent(
      "modelList:groupQuotes.sameAsBase",
    )
    expect(
      screen
        .getByRole("row", { name: /9:00–12:00/ })
        .textContent?.match(/Asia\/Shanghai/g),
    ).toHaveLength(1)
  })

  it("compares two-axis image tiers by output mode and pixel bucket without filling missing prices", () => {
    const offer = {
      scope: { kind: OFFER_SCOPE.ROUTE, id: "image", label: "Image" },
    }
    const schedule = ["single", "layer"].flatMap((mode, i) =>
      ["up-to-2.61mp", "up-to-4.63mp", "above-4.63mp"].flatMap((bucket, j) =>
        i === 1 && j === 2
          ? []
          : [
              {
                id: mode + bucket,
                conditions: [
                  {
                    kind: "selection" as const,
                    axis: "imageMode" as const,
                    value: mode,
                  },
                  {
                    kind: "selection" as const,
                    axis: "imagePixelBucket" as const,
                    value: bucket,
                  },
                ],
                rates: {
                  image: {
                    amount: i * 3 + j,
                    currency: "CNY" as const,
                    unit: "image" as const,
                    per: 1,
                  },
                },
              },
            ],
      ),
    )
    render(
      <ModelGroupQuotes
        part={QUOTE_PARTS.ROWS}
        expanded
        selectedRouteDetails
        showRouteList={false}
        route={{
          schedule,
          source: publishedPricing.source,
          breakdown: undefined,
        }}
        groups={["image"]}
        currentGroup="image"
        currentOffer={offer}
        readRows={rowsFor([
          {
            offer,
            price: { publishedPricing: { ...publishedPricing, schedule } },
          },
        ])}
        priceDisplay={{ target: CURRENCIES.CNY }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getAllByRole("row")).toHaveLength(3)
    expect(screen.getAllByRole("columnheader")).toHaveLength(4)
    expect(screen.queryByRole("list")).not.toBeInTheDocument()
    expect(screen.getByRole("row", { name: /singleImage/ })).toHaveTextContent(
      "¥0",
    )
    expect(
      screen.getByRole("row", { name: /layerDecomposition/ }),
    ).toHaveTextContent("¥4.0000")
    expect(
      screen.getByRole("row", { name: /layerDecomposition/ }),
    ).toHaveTextContent("—")
  })

  it("shows the active weighted quote contributions immediately, without repeating base rates", () => {
    const offer = {
      scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Alpha" },
    }
    const weighted: QuoteResult = {
      ...quote(0.4002),
      unit: QUOTE_UNITS.MILLION_SELECTED_TOKENS,
      calculation: { totalWeight: 100, groupMultiplier: 1 },
      lines: [
        {
          meter: "input",
          rate: { ...baseSchedule.rates.input!, amount: 0.25025 },
          quantity: 80,
          amount: 0.2002,
          effectiveUnitRate: 0.25025,
        },
        {
          meter: "output",
          rate: { ...baseSchedule.rates.input!, amount: 1 },
          quantity: 20,
          amount: 0.2,
          effectiveUnitRate: 1,
        },
      ],
    }
    render(
      <ModelGroupQuotes
        part={QUOTE_PARTS.ROWS}
        expanded
        selectedRouteDetails
        showRouteList={false}
        route={{
          schedule: [],
          source: publishedPricing.source,
          breakdown: weighted,
        }}
        groups={["a"]}
        currentGroup="a"
        currentOffer={offer}
        readRows={rowsFor([
          { offer, price: { publishedPricing, quote: weighted } },
        ])}
        priceDisplay={{ showReference: true }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const breakdown = screen.getByRole("region", {
      name: /groupQuotes.breakdown/,
    })
    expect(breakdown).toHaveTextContent("80%")
    expect(breakdown).toHaveTextContent("20%")
    expect(breakdown).toHaveTextContent("$0.2002")
    expect(breakdown).toHaveTextContent("≈ ¥2.80")
    expect(breakdown).toHaveTextContent("$0.40")
    expect(
      screen.queryByText("modelList:scenario.baseRates"),
    ).not.toBeInTheDocument()
  })

  it("keeps prices in the summary and previews a quote without switching", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "default",
            label: "Default",
            description: "Supports all resolutions",
          },
        },
        price: { quote: quote(0.25) },
      },
      {
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "economy",
            label: "Economy",
            description: "Native 1.5K, upscaled above",
          },
        },
        price: { quote: quote(0.1) },
      },
    ]
    render(
      <ModelGroupQuotes
        groups={["default", "economy"]}
        currentGroup="default"
        currentOffer={rows[0]!.offer}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        showQuickSwitch
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText("Supports all resolutions")).toBeVisible()
    expect(screen.getByText("Native 1.5K, upscaled above")).toBeVisible()
    const comparison = screen.getByRole("button", {
      name: /groupQuotes.compareRoutes.*Economy.*-60%/,
    })
    expect(comparison).toBeVisible()
    const economy = screen.getByRole("button", {
      name: /^Economy/,
      pressed: false,
    })
    expect(economy).toHaveAccessibleDescription("Native 1.5K, upscaled above")
    expect(economy).not.toHaveTextContent("$")
    expect(screen.getByRole("button", { pressed: true })).not.toHaveTextContent(
      "$",
    )
    await user.click(comparison)
    expect(screen.getByRole("dialog")).toHaveTextContent(/\$0\.1000 \/.*-60%/)
    expect(onSelect).not.toHaveBeenCalled()
    await user.keyboard("{Escape}")
    expect(comparison).toHaveFocus()
    await user.click(economy)
    expect(onSelect).toHaveBeenCalledWith("economy")
    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.viewRoute" }),
    )
    expect(screen.getAllByText("Native 1.5K, upscaled above")).toHaveLength(2)
  })

  it("keeps the selected route and its facts in place after switching", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    testI18n.addResourceBundle("en", "modelList", enModelList, true, true)
    try {
      const currentScope = {
        kind: OFFER_SCOPE.ROUTE,
        id: "special",
        label: "Special",
        description: "Native 1.5K, upscaled above",
        details: [
          { kind: MODEL_OFFER_DETAIL_KINDS.DISCOUNT, percent: 40 },
          { kind: MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES, count: 5 },
        ],
      }
      const otherScope = {
        kind: OFFER_SCOPE.ROUTE,
        id: "default",
        label: "Default",
      }
      const card = (scope: typeof currentScope | typeof otherScope) => (
        <ModelGroupQuotes
          groups={["special", "default"]}
          currentGroup={scope.id}
          currentOffer={{ scope }}
          currentPrice={projectOfferPrice({
            quote: quote(scope === currentScope ? 0.04 : 0.12),
          })}
          readRows={rowsFor([
            { offer: { scope: currentScope }, price: { quote: quote(0.04) } },
            { offer: { scope: otherScope }, price: { quote: quote(0.12) } },
          ])}
          onSelect={onSelect}
          showQuickSwitch
          isStartingTier

          priceDisplay={{ showReference: false }}
          exchangeRate={7}
        />
      )
      const { rerender } = render(card(currentScope), {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })

      const rows = () =>
        screen.getAllByRole("group", { name: /Special|Default/ })
      const [special, standard] = rows()
      expect(within(special!).getByRole("button")).toHaveAttribute(
        "aria-pressed",
        "true",
      )
      expect(screen.getByText("$0.0400 / call")).toBeVisible()
      expect(standard).not.toHaveTextContent("$")
      expect(standard).toHaveTextContent("+200%")
      expect(special).toHaveTextContent("Lowest")
      expect(standard).not.toHaveTextContent("Lowest")
      expect(screen.getByText("From")).toBeVisible()
      await user.click(within(special!).getByRole("button"))
      expect(onSelect).not.toHaveBeenCalled()
      await user.click(
        within(standard!).getByRole("button", { pressed: false }),
      )
      expect(onSelect).toHaveBeenCalledWith("default")
      rerender(card(otherScope))
      expect(rows()).toEqual([special, standard])
      expect(within(standard!).getByRole("button")).toHaveAttribute(
        "aria-pressed",
        "true",
      )
      expect(special).toHaveTextContent("-67%")
      expect(special).toHaveTextContent("Lowest")
      expect(special).toHaveTextContent("Native 1.5K, upscaled above")
      expect(special).toHaveTextContent("40% discount")
      expect(special).toHaveTextContent("Free input images: 5")
    } finally {
      testI18n.removeResourceBundle("en", "modelList")
    }
  })

  it("retains route status and switching without a current offer", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const rows = [routeOffer("Empty"), routeOffer("Paid", { quote: quote(1) })]
    render(
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        currentGroup="Empty"
        hasRouteOffer
        showQuickSwitch
        onSelect={onSelect}
        readRows={rowsFor(rows)}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const current = screen.getByRole("button", {
      name: /^Empty/,
      pressed: true,
    })
    expect(screen.getByRole("group", { name: "Empty" })).toHaveTextContent(
      "groupQuotes.noQuote",
    )
    await user.click(screen.getByText("—"))
    expect(screen.getByRole("dialog")).toHaveTextContent("$1.00 /")
    await user.keyboard("{Escape}")
    await user.click(current)
    expect(onSelect).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /^Paid/ }))
    expect(onSelect).toHaveBeenCalledWith("Paid")
  })

  it("keeps fallback pricing and searchable routes before an offer is selected", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const id = "route-with-a-long-original-identifier"
    const rows = ["A", "B", "C", "D", id].map((name) => routeOffer(name))
    render(
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        hasRouteOffer
        fallbackPricing={<span>Pending quote</span>}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("Pending quote")).toBeVisible()
    await user.click(screen.getByRole("button", { name: /directory.search/ }))
    const search = screen.getByRole("searchbox")
    expect(search).toHaveFocus()
    await user.type(search, "original")
    const row = within(screen.getByRole("group", { name: id }))
    expect(row.getByText("route-with-a…tifier")).toBeVisible()
    await user.click(row.getByRole("button", { pressed: false }))
    expect(onSelect).toHaveBeenCalledExactlyOnceWith(id)
  })

  it("distinguishes equal group prices from the lowest price after expanding", async () => {
    const user = userEvent.setup()
    const groups = ["Base", "Equal", "Premium", "Plus", "Cheaper"]
    const rows = groups.map((id, index) => ({
      offer: { scope: { kind: OFFER_SCOPE.GROUP, id, label: id } },
      price: { quote: quote([2, 2, 3, 4, 1][index]!) },
    }))
    render(
      <ModelGroupQuotes
        groups={groups}
        currentGroup="Base"
        currentOffer={rows[0]!.offer}
        readRows={rowsFor(rows)}
        onSelect={vi.fn()}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(
      screen.getByRole("button", { name: /Equal.*samePrice/ }),
    ).toBeVisible()
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    expect(
      screen.getByRole("button", { name: /Cheaper.*lowest/ }),
    ).toBeVisible()
  })

  function renderFactRoutes(
    details: ModelOfferScopeDetail[][],
    fifthScope?: { description: string; label: string },
  ) {
    const onSelect = vi.fn()
    const groups = details.map((_, index) => "route-" + (index + 1))
    const rows = groups.map((id, index) => ({
      offer: {
        scope: {
          kind: OFFER_SCOPE.ROUTE,
          id,
          label: id,
          details: details[index],
          ...(index === 4 && fifthScope),
        },
        billingType: BILLING.TOKEN,
      },
      price: { publishedPricing },
    }))
    render(
      <ModelGroupQuotes
        groups={groups}
        currentOffer={rows[0]!.offer}
        publishedOffers={rows.map(({ offer }) => offer)}
        readRows={(limit) => rowsFor(rows.slice(0, limit))()}
        onSelect={onSelect}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    return onSelect
  }

  it("keeps a short route list usable with malformed native metric details", async () => {
    const user = userEvent.setup()
    const nativeDetails = [
      [null, { kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE, percent: 0 }],
      { kind: MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT },
      [
        {
          kind: MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT,
          milliseconds: { toString: null },
        },
      ],
    ] as unknown as ModelOfferScopeDetail[][]
    const onSelect = renderFactRoutes(nativeDetails)
    expect(screen.getByRole("group", { name: "route-1" })).toHaveTextContent(
      "0%",
    )
    expect(screen.queryByText(/medianTtft/)).toBeNull()
    await user.click(screen.getByRole("button", { name: "route-3" }))
    expect(onSelect).toHaveBeenCalledWith("route-3")
  })

  it.each(["latency", "hit"] as const)(
    "omits invalid %s in the fifth preview row and counts only usable metrics beyond it",
    async (invalid) => {
      const user = userEvent.setup()
      const bad = { toString: null } as unknown as number
      const metrics = (
        milliseconds: number,
        percent: number,
      ): ModelOfferScopeDetail[] => [
        { kind: MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT, milliseconds },
        { kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE, percent },
      ]
      const details = [
        metrics(0, 100),
        [],
        [],
        [],
        invalid === "latency" ? metrics(bad, 0) : metrics(125, bad),
        metrics(-1, 101),
        metrics(Infinity, -1),
        metrics(80, 10),
      ]
      const onSelect = renderFactRoutes(details)
      expect(
        screen.getAllByRole("definition").map((el) => el.textContent),
      ).toEqual(["0 ms", "100%"])
      const coverage = { name: /directory.coverage.*3\/8/ }
      expect(screen.getByRole("button", coverage)).toBeVisible()
      await user.click(screen.getByRole("button", { name: /directory.expand/ }))
      expect(screen.getByRole("button", coverage)).toBeVisible()
      const fifth = within(screen.getByRole("group", { name: "route-5" }))
      expect(fifth.getByText(/\$0.2500/)).toBeVisible()
      expect(fifth.getByTitle(/medianTtft/)).toHaveTextContent(
        invalid === "latency" ? "—" : "125 ms",
      )
      expect(fifth.getByTitle(/cacheHitRate/)).toHaveTextContent(
        invalid === "hit" ? "—" : "0%",
      )
      await user.click(fifth.getByRole("button", { name: "route-5" }))
      expect(onSelect).toHaveBeenCalledWith("route-5")
    },
  )

  it("keeps prices, selection and valid facts when the fifth route has malformed terms", async () => {
    const user = userEvent.setup()
    const kinds = MODEL_OFFER_DETAIL_KINDS
    const video = { kind: kinds.REFERENCE_VIDEO, currency: CURRENCIES.USD }
    const peak = {
      kind: kinds.PEAK_WINDOW,
      timeZone: "Asia/Shanghai",
      days: [1],
      windows: [{ startMinute: 540, endMinute: 720 }],
    }
    const malformed = [
      { ...video, rates: {} },
      { ...video, rates: [null] },
      { ...video, rates: [{ label: "HD", amount: {} }] },
      { ...peak, days: [1e15] },
      { ...peak, windows: [null] },
      { ...peak, windows: [{ startMinute: 1, endMinute: {} }] },
      { kind: kinds.EXCESS_INPUT_IMAGE, currency: CURRENCIES.USD, amount: {} },
      { kind: kinds.DISCOUNT, percent: {} },
      { kind: kinds.FREE_INPUT_IMAGES, count: {} },
      { kind: kinds.CUSTOM_BADGE, text: {} },
      { kind: "unsupported" },
    ] as unknown as ModelOfferScopeDetail[]
    const onSelect = renderFactRoutes(
      [
        [],
        [],
        [],
        [],
        [
          ...malformed,
          { kind: kinds.CUSTOM_BADGE, text: "Special route" },
          { kind: kinds.CACHE_HIT_RATE, percent: 0 },
        ],
      ],
      { description: {} as unknown as string, label: {} as unknown as string },
    )
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    const fifth = within(screen.getByRole("group", { name: "route-5" }))
    expect(fifth.getByText("Special route")).toBeVisible()
    expect(fifth.getByText(/\$0.2500/)).toBeVisible()
    expect(fifth.getByTitle(/cacheHitRate/)).toHaveTextContent("0%")
    expect(
      fifth.queryByText(
        /groupQuotes\.(referenceVideo|peakWindow|excessInputImage|discount|freeInputImages)/,
      ),
    ).toBeNull()
    await user.click(fifth.getByRole("button", { name: "route-5" }))
    expect(onSelect).toHaveBeenCalledWith("route-5")
  })

  function renderRouteTiming(windowSeconds: number, computedAtSeconds: number) {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const first = routeOffer("A", { publishedPricing })
    const active = {
      scope: {
        ...first.offer.scope,
        details: [
          {
            kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE,
            percent: 0,
            windowSeconds,
            computedAtSeconds,
          },
        ],
      },
    }
    const rows = [
      { ...first, offer: active },
      ...["B", "C", "D", "E"].map((id) => routeOffer(id, { publishedPricing })),
    ] satisfies ModelOfferPrice[]
    render(
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        currentOffer={active}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const selected = within(screen.getByRole("group", { name: "A" }))
    expect(selected.getByText("0%")).toBeVisible()
    expect(selected.getByText(/\$0.2500/)).toBeVisible()
    return async () => {
      await user.click(screen.getByRole("button", { name: "B" }))
      expect(onSelect).toHaveBeenCalledWith("B")
    }
  }

  it.each([1e15, 0, -1])(
    "keeps route rates and controls usable without an invalid update time (%s)",
    async (computedAtSeconds) => {
      const switchRoute = renderRouteTiming(90, computedAtSeconds)
      expect(screen.queryByRole("time")).toBeNull()
      expect(
        screen.getByTitle(/directory.window/).parentElement,
      ).toHaveTextContent(/^90 sec$/)
      await switchRoute()
    },
  )

  it.each([0, -1, Infinity, { toString: null } as unknown as number])(
    "ignores an invalid cache window but keeps the update time (case %#)",
    async (windowSeconds) => {
      const switchRoute = renderRouteTiming(windowSeconds, 1797879551)
      expect(screen.queryByTitle(/directory.window/)).toBeNull()
      const time = screen.getByRole("time")
      expect(time).toHaveAttribute(
        "datetime",
        new Date(1797879551000).toISOString(),
      )
      expect(time.parentElement?.textContent).toBe(time.textContent)
      await switchRoute()
    },
  )

  it("keeps mismatched meters and sub-hour windows visible in the route directory", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const short = routeOffer("Short", { publishedPricing })
    const active = {
      ...short.offer,
      scope: {
        ...short.offer.scope,
        details: [
          {
            kind: MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE,
            percent: 80,
            windowSeconds: 90,
          },
        ],
      },
    }
    const rows = [
      {
        ...short,
        offer: active,
        publishedUnitPrices: [
          {
            meter: "output",
            unit: "token",
            asset: { kind: "currency", code: "USD" },
            amount: 3,
            per: 1_000_000,
            condition: "Off peak",
          },
        ],
      },
      {
        ...routeOffer("Long"),
        quotaPricing: {
          unit: {
            id: "points",
            label: "points",
            displayLabel: "points",
            displayScale: 1,
          },
          rates: {
            input: { amount: 1, per: 1_000_000 },
            output: { amount: 2, per: 1_000_000 },
            cacheRead: { amount: 3, per: 1_000_000 },
          },
          adjustments: [],
          comparisonScope: "unit",
          rounding: "none",
        },
      },
      ...["B", "C", "D"].map((name) => routeOffer(name, rates(1, 2))),
    ] satisfies ModelOfferPrice[]
    render(
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        currentOffer={active}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByTitle(/directory.window/)).toHaveTextContent("90 sec")
    expect(screen.getByText("Off peak")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "Short", pressed: true }),
    )
    expect(onSelect).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    const shortRow = within(screen.getByRole("group", { name: "Short" }))
    const longRow = within(screen.getByRole("group", { name: "Long" }))
    expect(shortRow.getAllByText(/\$0.2500/)).toHaveLength(1)
    expect(longRow.getAllByText(/points\/M/)).toHaveLength(3)
  })

  it("reveals previews for hidden routes and only ranks a complete list", async () => {
    const user = userEvent.setup()
    const rows = [1, 2, 3, 4, 0].map((amount, index) =>
      routeOffer("Option " + index, { quote: quote(amount) }),
    )
    render(
      <ModelGroupQuotes
        currentOffer={rows[0]!.offer}
        groups={rows.map(({ offer }) => offer.scope.id)}
        readRows={(limit) => rowsFor(rows.slice(0, limit))()}
        onSelect={vi.fn()}
        showQuickSwitch
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.queryByText(/groupQuotes.lowest/)).toBeNull()
    expect(screen.queryByRole("button", { name: "Option 4" })).toBeNull()
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    const last = screen.getByRole("group", { name: "Option 4" })
    expect(last).toHaveTextContent("groupQuotes.lowest")
    await user.click(within(last).getByText("-100%"))
    expect(screen.getByRole("dialog")).toHaveTextContent("$0 /")
    await user.keyboard("{Escape}")
    await user.click(
      screen.getByRole("button", { name: /disclosure.collapse/ }),
    )
    expect(screen.queryByRole("button", { name: "Option 4" })).toBeNull()
  })

  it("explains opposing changes, the lowest marker, and omitted meters in the preview", async () => {
    const user = userEvent.setup()
    const token = baseSchedule.rates.input!
    const rows = [
      routeOffer("Base", {
        publishedPricing: {
          ...publishedPricing,
          schedule: [
            {
              ...baseSchedule,
              rates: {
                input: { ...token, amount: 10 },
                output: { ...token, amount: 1 },
                cacheRead: token,
              },
            },
          ],
        },
      }),
      routeOffer("Other", rates(1, 100)),
    ]
    const props = {
      groups: ["Base", "Other"],
      currentGroup: "Base",
      currentOffer: rows[0]!.offer,
      readRows: rowsFor(rows),
      onSelect: vi.fn(),
    }
    const { rerender } = render(
      <ModelGroupQuotes {...props} showQuickSwitch />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await user.click(screen.getByText("-90%~+9900%"))
    const details = screen.getByRole("dialog")
    expect(details).toHaveTextContent("groupQuotes.mixedRates")
    expect(details).toHaveTextContent("groupQuotes.lowestMeter")
    expect(details).toHaveTextContent("groupQuotes.omittedRates")
    rerender(<ModelGroupQuotes {...props} expanded part={QUOTE_PARTS.ROWS} />)
    expect(screen.queryByText("-90%~+9900%")).toBeNull()
    expect(screen.getByText("-90%").closest("dd")).toHaveTextContent("$1.00/M")
    expect(screen.getByText("+9900%").closest("dd")).toHaveTextContent(
      "$100.00/M",
    )
    expect(screen.getByText("Base").closest("li")).not.toHaveTextContent("%")
  })

  it("compares shared positive meters and distinguishes incompatible or missing prices", async () => {
    const rows = [
      routeOffer("Base", rates(10, 50)),
      routeOffer("Premium", rates(18, 72)),
      routeOffer("Double", rates(20, 100)),
      routeOffer("Uniform", rates(6.25, 31.25000000000001)),
      routeOffer("Different", rates(1, 2, CURRENCIES.CNY)),
      routeOffer("Missing"),
      routeOffer("Equal", rates(10, 50)),
      routeOffer("Call", { quote: quote(0.5) }),
    ]
    render(
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        currentOffer={rows[0]!.offer}
        currentPrice={projectOfferPrice(rows[0]!.price)}
        readRows={rowsFor(rows)}
        onSelect={vi.fn()}
        showQuickSwitch

        priceDisplay={{ showReference: false }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = (name: string) => screen.getByRole("group", { name })
    const user = userEvent.setup()
    await user.click(screen.getByRole("button", { name: /directory.expand/ }))
    expect(row("Base")).toHaveTextContent("$10.00/M")
    expect(row("Premium")).toHaveTextContent("$18.00/M")
    expect(row("Premium")).toHaveTextContent("+44%~+80%")
    expect(row("Uniform")).toHaveTextContent("-38%")
    expect(row("Uniform")).not.toHaveTextContent("-37%")
    expect(row("Double")).toHaveTextContent("+100%")
    expect(row("Different")).toHaveTextContent("groupQuotes.differentUnit")
    expect(row("Missing")).toHaveTextContent("groupQuotes.noQuote")
    expect(row("Call")).not.toHaveTextContent("%")
    expect(row("Equal")).toHaveTextContent("groupQuotes.samePrice")
    await user.click(screen.getByText("+44%~+80%"))
    const details = screen.getByRole("dialog")
    expect(details).toHaveTextContent(
      /input.*\$18.00\/M.*\+80%.*output.*\$72.00\/M.*\+44%/,
    )
    await user.keyboard("{Escape}")
    await user.click(screen.getByText("+100%"))
    expect(screen.getByRole("dialog")).toHaveTextContent(
      /\$20.00\/M.*\+100%.*\$100.00\/M.*\+100%/,
    )
  })

  it("explains different starting resolutions without comparing them in the ledger or drawer", async () => {
    const user = userEvent.setup()
    const rows: ModelOfferPrice[] = ["720p", "1080p"].map((value, index) => ({
      offer: { scope: { kind: OFFER_SCOPE.ROUTE, id: value, label: value } },
      price: {
        isStartingTier: true,
        quote: {
          ...quote(index === 0 ? 0.7 : 0.8),
          currency: CURRENCIES.CNY,
          unit: QUOTE_UNITS.VIDEO_SECOND,
          matchedRules: [
            {
              id: value,
              conditions: [{ kind: "selection", axis: "videoQuality", value }],
              rates: {},
            },
          ],
        },
      },
    }))
    const props = {
      groups: ["720p", "1080p"],
      currentGroup: "720p",
      currentOffer: rows[0]!.offer,
      currentPrice: projectOfferPrice(rows[0]!.price),
      readRows: rowsFor(rows),
      onSelect: vi.fn(),
    }
    const { rerender } = render(
      <ModelGroupQuotes {...props} showQuickSwitch />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const badge = within(
      screen.getByRole("group", { name: "1080p" }),
    ).getByRole("button", { name: /groupQuotes.compareRoutes/ })
    expect(badge).toHaveTextContent(/^—$/)
    expect(screen.queryByText(/groupQuotes.lowest|scenario.lowest/)).toBeNull()
    await user.click(badge)
    const preview = screen.getByRole("dialog")
    expect(preview).toHaveTextContent("¥0.8000")
    expect(preview).not.toHaveTextContent("%")
    expect(preview).toHaveTextContent("groupQuotes.differentStartingTier")
    expect(preview).not.toHaveTextContent("groupQuotes.unmatchedRate")
    expect(props.onSelect).not.toHaveBeenCalled()
    rerender(<ModelGroupQuotes {...props} expanded part={QUOTE_PARTS.ROWS} />)
    expect(screen.getByText("1080p").closest("li")).not.toHaveTextContent("%")
    expect(screen.queryByText(/groupQuotes.lowest|scenario.lowest/)).toBeNull()
  })

  it("compares flat zero request prices but labels required token tiers as conditional", () => {
    const tier: PublishedPricing["schedule"][number] = {
      ...baseSchedule,
      id: "long",
      conditions: [{ kind: "range", axis: "inputTokens", min: 128_000 }],
    }
    const group = (
      id: string,
      amount: number,
      ...tiers: PublishedPricing["schedule"]
    ): ModelOfferPrice => ({
      offer: { scope: { kind: OFFER_SCOPE.GROUP, id, label: id } },
      price: {
        publishedPricing: {
          source: { kind: "catalog" },
          schedule: [
            {
              ...baseSchedule,
              rates: {
                request: { amount, currency: "USD", unit: "request", per: 1 },
              },
            },
            ...tiers,
          ],
        },
      },
    })
    const rows = [group("Paid", 1), group("Free", 0), group("Tiered", 0, tier)]
    render(
      <ModelGroupQuotes
        groups={["Paid", "Free", "Tiered"]}
        currentGroup="Paid"
        showQuickSwitch
        onSelect={vi.fn()}
        readRows={rowsFor(rows)}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByRole("button", { name: /^Tiered/ })).toHaveTextContent(
      "scenario.conditional",
    )
    expect(screen.getByRole("button", { name: /^Free/ })).toHaveTextContent(
      "-100%",
    )
    expect(screen.getByRole("button", { name: /^Free/ })).toHaveTextContent(
      "groupQuotes.lowest",
    )
  })

  it("keeps small price changes signed and tiny positive rates distinct from zero", async () => {
    const rows: ModelOfferPrice[] = [100, 100.4, 99.6, 0.0000004, 99.5].map(
      (amount, index) => ({
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: String(index),
            label: "Rate " + index,
          },
        },
        price: { quote: quote(amount) },
      }),
    )
    render(
      <ModelGroupQuotes
        groups={["0", "1", "2", "3", "4"]}
        currentOffer={rows[0]!.offer}
        currentPrice={projectOfferPrice(rows[0]!.price)}
        readRows={rowsFor(rows)}
        showQuickSwitch
        onSelect={vi.fn()}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const row = (index: number) =>
      screen.getByRole("group", { name: new RegExp("^Rate " + index) })
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /directory.expand/ }))
    expect.soft(row(1)).toHaveTextContent("+<1%")
    expect.soft(row(2)).toHaveTextContent("-<1%")
    await userEvent.setup().click(within(row(3)).getByText("-100%"))
    expect(screen.getByRole("dialog")).toHaveTextContent("$4.00e-7")
    expect(row(4)).toHaveTextContent("-1%")
  })

  it("distinguishes zero, missing and partial quotes with published rates when selected", async () => {
    const offers: ModelOfferPrice[] = [0, 1, undefined].map(
      (amount, index) => ({
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: String(index),
            label: ["Free", "Paid", "Unavailable"][index]!,
          },
        },
        price: amount === undefined ? undefined : { quote: quote(amount) },
      }),
    )
    offers.push({
      offer: { scope: { kind: OFFER_SCOPE.ROUTE, id: "3", label: "Partial" } },
      price: {
        publishedPricing,
        quote: { ...quote(0.1), status: QUOTE_STATUSES.PARTIAL },
      },
    })
    const card = (index: number) => (
      <ModelGroupQuotes
        groups={["0", "1", "2", "3"]}
        currentOffer={offers[index]!.offer}
        currentPrice={projectOfferPrice(offers[index]!.price)}
        readRows={rowsFor(offers)}
        onSelect={vi.fn()}
        showQuickSwitch

        priceDisplay={{ showReference: false }}
        exchangeRate={7}
      />
    )
    const { rerender } = render(card(0), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const free = screen.getByRole("group", { name: "Free" })
    const missing = screen.getByRole("group", { name: "Unavailable" })
    expect(screen.getByText(/^\$0 \//)).toBeVisible()
    expect(free).toHaveTextContent("groupQuotes.lowest")
    const user = userEvent.setup()
    await user.click(screen.getByText("—"))
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "groupQuotes.zeroBaseline",
    )
    expect(screen.getByRole("dialog")).not.toHaveTextContent(/%|Infinity|NaN/)
    await user.keyboard("{Escape}")
    rerender(card(1))
    expect(free).toHaveTextContent("-100%")
    const partialRow = screen.getByRole("group", { name: "Partial" })
    await user.click(within(partialRow).getByText(/groupQuotes.noQuote/))
    expect(screen.getByRole("dialog")).toHaveTextContent("$0.2500/M")
    expect(screen.getByRole("dialog")).toHaveTextContent(
      "groupQuotes.routeNoQuote",
    )
    await user.keyboard("{Escape}")
    expect(partialRow).not.toHaveTextContent(/%|groupQuotes.lowest/)
    rerender(card(2))
    expect(missing).toHaveTextContent("groupQuotes.noQuote")
    expect(within(missing).getByRole("button", { pressed: true })).toBeVisible()
    expect(free).not.toHaveTextContent(/%|groupQuotes.lowest/)
    rerender(card(3))
    expect(
      within(partialRow).getByRole("button", { pressed: true }),
    ).toBeVisible()
    expect(partialRow).toHaveTextContent("groupQuotes.currentRouteBadge")
    expect(screen.getByText("$0.2500/M")).toBeVisible()
    expect(partialRow).toHaveTextContent("groupQuotes.noQuote")
    expect(free).not.toHaveTextContent(/%|groupQuotes.lowest/)
  })

  it("lists token meters in the price column without repeating the route", () => {
    const tokenSchedule = [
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
          output: {
            amount: 1,
            currency: "USD",
            unit: "token",
            per: 1_000_000,
          },
          cacheRead: {
            amount: 0.05,
            currency: "USD",
            unit: "token",
            per: 1_000_000,
          },
        },
      },
    ] as PublishedPricing["schedule"]
    const scope = { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" }

    render(
      <ModelGroupQuotes
        groups={["default"]}
        currentGroup="default"
        currentOffer={{ scope }}
        currentPrice={projectOfferPrice({
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: tokenSchedule,
          },
        })}
        readRows={rowsFor([
          {
            offer: { scope },
            price: {
              publishedPricing: {
                source: { kind: "catalog" },
                schedule: tokenSchedule,
              },
            },
          },
        ])}

        priceDisplay={{ showReference: false }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getAllByText("$0.2500/M")).toHaveLength(1)
    expect(screen.getByText("$1.00/M")).toBeVisible()
    expect(screen.getByText("$0.0500/M")).toBeVisible()
    expect(screen.getByText("modelList:scenario.meters.input")).toBeVisible()
    expect(screen.getByText("modelList:scenario.meters.output")).toBeVisible()
    expect(
      screen.getByText("modelList:scenario.meters.cacheRead"),
    ).toBeVisible()
    expect(screen.queryByRole("button", { name: /Default/ })).toBeNull()
  })

  it("keeps the route trigger while toggling controlled expansion", async () => {
    const user = userEvent.setup()
    const onExpand = vi.fn()
    const scope = { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" }
    const other = { kind: OFFER_SCOPE.ROUTE, id: "alt", label: "Alt" }
    const view = (expanded: boolean) => (
      <ModelGroupQuotes
        groups={["default", "alt"]}
        currentGroup="default"
        currentOffer={{ scope }}
        readRows={rowsFor([
          { offer: { scope }, price: { quote: quote(0.25) } },
          { offer: { scope: other }, price: { quote: quote(0.1) } },
        ])}
        onSelect={vi.fn()}
        expanded={expanded}
        onExpand={onExpand}
        showQuickSwitch
        priceDisplay={{ showReference: false }}
        exchangeRate={7}
      />
    )
    const { rerender } = render(view(false), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const triggerName = "modelList:groupQuotes.viewRoute"
    await user.click(screen.getByRole("button", { name: triggerName }))
    expect(onExpand).toHaveBeenCalledTimes(1)

    rerender(view(true))
    await user.click(screen.getByRole("button", { name: triggerName }))
    expect(onExpand).toHaveBeenCalledTimes(2)
  })

  it("shows each selected-route amount with its unit, supports locking and restoring automatic selection", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onReset = vi.fn()
    const rows: ModelOfferPrice[] = ["Standard", "Other"].map(
      (label, index) => ({
        offer: { scope: { kind: OFFER_SCOPE.ROUTE, id: label, label } },
        price: { quote: quote(index + 1) },
      }),
    )
    const view = (locked: boolean, open = true) => (
      <ModelGroupQuotes
        groups={["Standard", "Other"]}
        currentGroup="Standard"
        currentOffer={rows[0]!.offer}
        readRows={rowsFor(rows)}
        part={QUOTE_PARTS.ROWS}
        selectedRouteDetails
        expanded={open}
        onSelect={onSelect}
        onReset={locked ? onReset : undefined}
      />
    )
    const { rerender } = render(view(false), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    expect(screen.getByText(/groupQuotes.autoRoute/)).toBeVisible()
    const current = screen.getByText("Standard")
    expect(current.closest("li")).toHaveTextContent(
      "$1.00 / modelList:scenario.requestUnit",
    )
    expect(current.closest("li")).not.toHaveTextContent("%")
    expect(screen.getByText("Other").closest("li")).toHaveTextContent(
      /\$2\.00 \/ modelList:scenario.requestUnit\s*\+100%/,
    )
    await user.click(current)
    expect(onSelect).toHaveBeenCalledWith("Standard")
    rerender(view(true))
    expect(screen.getByText(/groupQuotes.lockedRoute/)).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: /groupQuotes.restoreAuto/ }),
    )
    expect(onReset).toHaveBeenCalledOnce()
    rerender(view(false, false))
    expect(screen.queryByText("Standard")).toBeNull()
  })

  it("uses locale plurals and weekdays in route scope details", () => {
    testI18n.addResourceBundle("en", "modelList", enModelList, true, true)
    try {
      const scope = {
        kind: OFFER_SCOPE.ROUTE,
        id: "default",
        label: "Default",
        details: [
          { kind: MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES, count: 1 },
          { kind: MODEL_OFFER_DETAIL_KINDS.CUSTOM_BADGE, text: "Trial" },
          { kind: MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS },
          {
            kind: MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE,
            currency: "CNY" as const,
            amount: 0.2,
          },
          {
            kind: MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO,
            currency: "USD" as const,
            rates: [{ label: "HD", amount: 0.05 }],
          },
          {
            kind: MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW,
            days: [1, 2, 3, 4, 5],
            windows: [{ startMinute: 9 * 60, endMinute: 12 * 60 }],
            timeZone: "Asia/Shanghai",
          },
        ],
      }
      render(
        <ModelGroupQuotes
          groups={["default"]}
          currentGroup="default"
          currentOffer={{ scope }}
          readRows={rowsFor([
            { offer: { scope }, price: { quote: quote(0.25) } },
          ])}

          priceDisplay={{ showReference: false }}
          exchangeRate={7}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )

      expect(screen.getByText(/Free input image: 1/)).toBeVisible()
      expect(screen.getByText("Trial")).toBeVisible()
      expect(screen.getByText(/billed separately/)).toBeVisible()
      expect(
        screen.getByText("Excess input image ¥0.2000 / image"),
      ).toBeVisible()
      expect(screen.getByText("Reference video HD $0.0500/s")).toBeVisible()
      expect(
        screen.getByText(/Peak rates on/).textContent?.replaceAll("⁠", ""),
      ).toBe(
        "Peak rates on Mon, Tue, Wed, Thu, Fri 09:00–12:00 (Asia/Shanghai)",
      )
    } finally {
      testI18n.removeResourceBundle("en", "modelList")
    }
  })

  it("shows the condition and native price of a selectable route", () => {
    render(
      <ModelGroupQuotes
        groups={["r"]}
        expanded
        hasRouteOffer
        readRows={rowsFor([
          {
            offer: {
              scope: { kind: OFFER_SCOPE.ROUTE, id: "r", label: "Merchant" },
            },
            publishedUnitPrices: [
              {
                asset: {
                  kind: "quota",
                  id: "points",
                  label: "credits",
                  displayLabel: "points",
                  displayScale: 1,
                },
                meter: "input",
                unit: "token",
                amount: 6.25,
                per: 1000000,
                condition: "Context ≤ 128k",
              },
            ],
          },
        ])}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("Context ≤ 128k")).toBeVisible()
    expect(screen.getByText("6.25 points")).toBeVisible()
  })

  it("preserves the published decimal when Qulink already quotes per million", () => {
    render(
      <ModelGroupQuotes
        groups={["q"]}
        kind={OFFER_SCOPE.REFERENCE}
        expanded
        readRows={rowsFor([
          {
            offer: {
              scope: { kind: OFFER_SCOPE.REFERENCE, id: "q", label: "P62018" },
            },
            publishedUnitPrices: [
              {
                asset: {
                  kind: "quota",
                  id: "qulink:daily-points",
                  label: "Qulink daily points",
                  displayLabel: "points",
                  displayScale: 1,
                },
                meter: "output",
                unit: "token",
                amount: 15667.2,
                per: 1_000_000,
              },
            ],
          },
        ])}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(screen.getByText("15,667.2 points")).toBeVisible()
  })

  it("previews a scoped native price before expanding the remaining offers", async () => {
    const user = userEvent.setup()
    const raw = buildModelListItemFixture("gpt-image-2", { a: 1 })
    const offers = [
      { id: "quote-a", provider: "Image Provider A", amount: 12 },
      { id: "quote-b", provider: "Image Provider B", amount: 6 },
      { id: "quote-c", provider: "Image Provider C", amount: 6 },
    ].map(({ id, provider, amount }) => ({
      scope: { kind: "reference" as const, id, label: provider },
      billingType: 1 as const,
      publishedUnitPrices: [
        {
          asset: {
            kind: "quota" as const,
            id: "qulink:daily-points",
            label: "Qulink daily points",
            displayLabel: "points",
            displayScale: 1,
          },
          meter: "image" as const,
          unit: PRICE_RATE_UNITS.IMAGE,
          amount,
          per: 1,
        },
      ],
    }))
    const [item] = calculateModelListPrices({
      rawItems: [{ ...raw, model: { ...raw.model, publishedOffers: offers } }],
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    })
    render(
      <ModelGroupQuotes
        groups={item!.referenceOfferIds!}
        kind={OFFER_SCOPE.REFERENCE}
        previewReference
        readRows={(limit) =>
          rowsFor(
            item!.readOfferPrices!(item!.referenceOfferIds!, "reference"),
          )().slice(0, limit)
        }
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={1}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByText("Image Provider A").closest("li"),
    ).toHaveTextContent("12 points")
    expect(screen.queryByText("Image Provider B")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )

    for (const { provider, amount } of offers.map((offer, index) => ({
      provider: offer.scope.label,
      amount: [12, 6, 6][index],
    }))) {
      const row = screen.getByText(provider).closest("li")
      expect(row).toHaveTextContent(`${amount} points`)
      expect(row).toHaveTextContent(
        "/ modelList:scenario.compactRateUnits.image",
      )
    }
  })

  it("shows a reference offer's native price when expanded", async () => {
    const user = userEvent.setup()
    const raw = buildModelListItemFixture("native-reference", { a: 1 })
    const [item] = calculateModelListPrices({
      rawItems: [
        {
          ...raw,
          model: {
            ...raw.model,
            publishedOffers: [
              {
                scope: {
                  kind: OFFER_SCOPE.REFERENCE,
                  id: "image",
                  label: "Image offer",
                },
                billingType: BILLING.PER_CALL,
                publishedUnitPrices: [
                  {
                    asset: {
                      kind: "quota",
                      id: "provider-points",
                      label: "points",
                      displayLabel: "points",
                      displayScale: 1,
                    },
                    meter: "image",
                    unit: "image",
                    amount: 12,
                    per: 1,
                  },
                ],
              },
            ],
          },
        },
      ],
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
    })
    render(
      <ModelGroupQuotes
        groups={item!.referenceOfferIds!}
        kind={OFFER_SCOPE.REFERENCE}
        readRows={rowsFor(
          item!.readOfferPrices!(item!.referenceOfferIds!, "reference"),
        )}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )
    expect(
      screen.getByText("modelList:groupQuotes.referenceReadOnly"),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { pressed: false }),
    ).not.toBeInTheDocument()
    expect(screen.getByText("Image offer").closest("li")).toHaveTextContent(
      "12 points / modelList:scenario.compactRateUnits.image",
    )
    expect(screen.queryByText("modelList:groupQuotes.unpublished")).toBeNull()
  })

  it("compares channel rates, identifies the lowest offer, selects a group, and resets", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const onReset = vi.fn()
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" },
        },
        price: { quote: quote(0.25) },
      },
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "economy", label: "Economy" },
        },
        price: { quote: quote(0.1) },
      },
    ]

    render(
      <ModelGroupQuotes
        groups={["default", "economy"]}
        currentGroup="default"
        currentOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" },
        }}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        onReset={onReset}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByText("modelList:groupQuotes.currentRouteBadge"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: "modelList:groupQuotes.viewRoute",
      }),
    )
    const quoteRow = (name: string) =>
      screen
        .getAllByText(name)
        .map((element) => element.closest("li"))
        .find((element): element is HTMLLIElement => element !== null)
    expect(quoteRow("Default")).toHaveTextContent(
      "$0.25 / modelList:scenario.requestUnit",
    )
    expect(quoteRow("Economy")).toHaveTextContent("$0.1")
    expect(screen.getByText("modelList:scenario.lowest")).toBeVisible()
    await user.click(screen.getByText("Economy"))
    expect(onSelect).toHaveBeenCalledWith("economy")
    await user.click(
      screen.getByRole("button", {
        name: "modelList:groupQuotes.automaticRoute",
      }),
    )
    expect(onReset).toHaveBeenCalledOnce()
  })

  it("trims insignificant zeroes while retaining quote precision", async () => {
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "precise", label: "Precise" },
        },
        price: { quote: quote(0.123456) },
      },
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "rounded", label: "Rounded" },
        },
        price: { quote: quote(0.1) },
      },
    ]
    render(
      <ModelGroupQuotes
        groups={["precise", "rounded"]}
        readRows={rowsFor(rows)}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "modelList:groupQuotes.view" }))

    expect(screen.getByText("$0.123456")).toBeVisible()
    expect(screen.getByText("$0.1")).toBeVisible()
  })

  it("keeps reset available for a pinned single route while collapsed", async () => {
    const user = userEvent.setup()
    const onReset = vi.fn()

    render(
      <ModelGroupQuotes
        groups={["channel"]}
        currentGroup="channel"
        currentOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "channel", label: "Channel" },
        }}
        readRows={() => []}
        onReset={onReset}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    const resetButton = screen.getByRole("button", {
      name: "modelList:groupQuotes.automaticRoute",
    })
    expect(resetButton).toBeVisible()
    await user.click(resetButton)

    expect(onReset).toHaveBeenCalledOnce()
  })

  it("uses the route term when resetting a route-scoped selection", () => {
    render(
      <ModelGroupQuotes
        groups={["route"]}
        currentGroup="route"
        currentOffer={{
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "route",
            label: "Default route",
          },
        }}
        readRows={() => []}
        onReset={vi.fn()}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByRole("button", {
        name: "modelList:groupQuotes.automaticRoute",
      }),
    ).toBeVisible()
  })

  it("labels a selected group when no scoped offer is provided", () => {
    render(
      <ModelGroupQuotes
        groups={["vip"]}
        currentGroup="vip"
        readRows={() => []}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText("modelList:groupQuotes.current")).toBeVisible()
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
          readRows={rowsFor([
            {
              offer: {
                scope: {
                  kind: OFFER_SCOPE.ROUTE,
                  id: "simple",
                  label: "Simple",
                },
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
                  kind: OFFER_SCOPE.ROUTE,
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
                  kind: OFFER_SCOPE.ROUTE,
                  id: "unpublished",
                  label: "Unpublished",
                },
              },
              publishedPriceText: "Contact sales",
            },
          ])}
          priceDisplay={{ target: CURRENCIES.USD }}
          exchangeRate={7}
        />
      </>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )

    expect(screen.getAllByText("$1.00/M")).toHaveLength(1)
    expect(screen.queryByText(/¥/)).not.toBeInTheDocument()
    expect(screen.queryByText("modelList:scenario.conditional")).toBeNull()
    expect(screen.getByText("Contact sales")).toBeVisible()
  })

  it("shows conditional schedules and preserves the reference-only source link", async () => {
    const user = userEvent.setup()
    render(
      <ModelGroupQuotes
        groups={["vip"]}
        kind={OFFER_SCOPE.REFERENCE}
        readRows={rowsFor([
          {
            offer: {
              scope: { kind: OFFER_SCOPE.REFERENCE, id: "vip", label: "VIP" },
            },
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
              scope: {
                kind: OFFER_SCOPE.REFERENCE,
                id: "unknown",
                label: "Unknown",
              },
            },
            publishedPriceText: "Contact sales",
          },
          {
            offer: {
              scope: {
                kind: OFFER_SCOPE.REFERENCE,
                id: "unpublished",
                label: "Unpublished",
              },
            },
            price: {
              publishedPricing: {
                source: { kind: "catalog", rulesUnavailable: true },
                schedule: [],
              },
            },
          },
        ])}
        pricingSourceUrl="https://example.com/pricing"
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )
    expect(screen.getByText(/modelList:contextTokenRange/)).toBeVisible()
    expect(screen.getByText("Contact sales")).toBeVisible()
    expect(screen.getByText("Unpublished").closest("li")).toHaveTextContent(
      "modelList:groupQuotes.unpublished",
    )
    expect(screen.getByText("Unpublished").closest("li")).not.toHaveTextContent(
      "modelList:unavailablePriceReasons.pricingRulesUnavailable",
    )
    expect(
      screen.getByRole("link", { name: "modelList:scenario.source" }),
    ).toHaveAttribute("href", "https://example.com/pricing")
  })

  it("keeps unavailable quotes and non-token published rates distinguishable", async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const rows: ModelOfferPrice[] = [
      {
        offer: { scope: { kind: OFFER_SCOPE.SOURCE } },
        price: { quote: quote(4) },
      },
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "bound", label: "Bound route" },
        },
        price: {
          quote: { ...quote(1), status: QUOTE_STATUSES.PARTIAL, amount: null },
        },
      },
      {
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "request",
            label: "Request route",
          },
          multiplier: 2,
        },
        price: {
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              {
                id: "request",
                conditions: [],
                rates: {
                  request: {
                    amount: 14,
                    currency: "CNY",
                    unit: PRICE_RATE_UNITS.REQUEST,
                    per: 1,
                  },
                },
              },
            ],
          },
        },
      },
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "empty", label: "Empty route" },
        },
        price: {
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [],
          },
        },
        publishedPriceText: "Published route pricing",
      },
      {
        offer: {
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "unpublished",
            label: "Unpublished route",
          },
        },
        price: {
          publishedPricing: { source: { kind: "catalog" }, schedule: [] },
        },
      },
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "token", label: "Token route" },
        },
        price: {
          publishedPricing: {
            source: { kind: "catalog" },
            schedule: [
              {
                id: "token",
                conditions: [],
                rates: {
                  input: {
                    amount: 0.5,
                    currency: "USD",
                    unit: PRICE_RATE_UNITS.TOKEN,
                    per: 1_000_000,
                  },
                },
              },
            ],
          },
        },
      },
    ]

    render(
      <ModelGroupQuotes
        groups={["bound", "request", "empty", "unpublished", "token"]}
        currentGroup="bound"
        currentOffer={{
          scope: {
            kind: OFFER_SCOPE.KEY_BOUND,
            id: "bound",
            label: "Bound route",
          },
        }}
        readRows={rowsFor(rows)}
        onSelect={onSelect}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(
      screen.getByText("modelList:groupQuotes.currentKeyGroup"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.view" }),
    )
    expect(
      screen.getByText("modelList:scenario.noComparisonPrice"),
    ).toBeVisible()
    expect(screen.getByText("Published route pricing")).toBeVisible()
    expect(
      screen.getByText("Unpublished route").closest("li"),
    ).toHaveTextContent("modelList:groupQuotes.unpublished")
    expect(screen.getByText("Token route").closest("li")).toHaveTextContent(
      "modelList:scenario.meters.input$0.5000/M",
    )
    expect(
      screen.getByText(
        (_content, element) =>
          element?.tagName === "DD" &&
          element.textContent === "$2.00 / modelList:scenario.requestUnit",
      ),
    ).toBeVisible()
    expect(screen.getByText("2×")).toBeVisible()
    expect(screen.queryByText("$4.000000")).not.toBeInTheDocument()
    await user.click(screen.getByText("Bound route"))
    expect(onSelect).not.toHaveBeenCalled()
    await user.click(screen.getByText("Request route"))
    expect(onSelect).toHaveBeenCalledWith("request")
  })

  it("shows every conditional route price in the comparison details", async () => {
    const user = userEvent.setup()
    render(
      <ModelGroupQuotes
        groups={["default"]}
        currentOffer={{
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "default" },
        }}
        readRows={rowsFor([
          {
            offer: {
              scope: {
                kind: OFFER_SCOPE.ROUTE,
                id: "default",
                label: "default",
              },
            },
            price: {
              publishedPricing: {
                source: { kind: "catalog" },
                schedule: [
                  {
                    id: "720p",
                    conditions: [
                      {
                        kind: "selection",
                        axis: "videoQuality",
                        value: "720p",
                      },
                    ],
                    rates: {
                      videoSeconds: {
                        amount: 0.08,
                        currency: "CNY",
                        unit: "second",
                        per: 1,
                      },
                    },
                  },
                  {
                    id: "1080p",
                    conditions: [
                      {
                        kind: "selection",
                        axis: "videoQuality",
                        value: "1080p",
                      },
                    ],
                    rates: {
                      videoSeconds: {
                        amount: 0.1,
                        currency: "CNY",
                        unit: "second",
                        per: 1,
                      },
                    },
                  },
                ],
              },
            },
          },
        ])}
        onSelect={vi.fn()}
        priceDisplay={{ target: CURRENCIES.CNY }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.viewRoute" }),
    )

    expect(
      screen.getByRole("group", {
        name: "modelList:scenario.videoQuality: 720p",
      }),
    ).toHaveTextContent("¥0.0800")
    expect(
      screen.getByRole("group", {
        name: "modelList:scenario.videoQuality: 1080p",
      }),
    ).toHaveTextContent("¥0.1000")
  })

  it("keeps the full conditional schedule visible beside comparison quotes", async () => {
    const user = userEvent.setup()
    render(
      <ModelGroupQuotes
        groups={["default"]}
        currentOffer={{
          scope: {
            kind: OFFER_SCOPE.ROUTE,
            id: "default",
            label: "Default route",
          },
        }}
        readRows={rowsFor([
          {
            offer: {
              scope: {
                kind: OFFER_SCOPE.ROUTE,
                id: "default",
                label: "Default route",
              },
            },
            price: {
              quote: quote(0.08),
              publishedPricing: {
                source: { kind: "catalog" },
                schedule: [
                  {
                    id: "720p",
                    conditions: [
                      {
                        kind: "selection",
                        axis: "videoQuality",
                        value: "720p",
                      },
                    ],
                    rates: {
                      videoSeconds: {
                        amount: 0.08,
                        currency: "USD",
                        unit: "second",
                        per: 1,
                      },
                    },
                  },
                  {
                    id: "1080p",
                    conditions: [
                      {
                        kind: "selection",
                        axis: "videoQuality",
                        value: "1080p",
                      },
                    ],
                    rates: {
                      videoSeconds: {
                        amount: 0.1,
                        currency: "USD",
                        unit: "second",
                        per: 1,
                      },
                    },
                  },
                ],
              },
            },
          },
        ])}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:groupQuotes.viewRoute" }),
    )

    expect(screen.getByText("$0.08")).toBeVisible()
    expect(
      screen.getByRole("group", {
        name: "modelList:scenario.videoQuality: 720p",
      }),
    ).toHaveTextContent("$0.0800")
    expect(
      screen.getByRole("group", {
        name: "modelList:scenario.videoQuality: 1080p",
      }),
    ).toHaveTextContent("$0.1000")
  })
  it("converts the footnote from the displayed main quote, not the USD source quote", () => {
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" },
        },
        price: {
          quote: {
            ...quote(30),
            publishedSchedule: [
              {
                id: "base",
                conditions: [],
                rates: {
                  request: {
                    unit: "request",
                    amount: 216,
                    currency: "CNY",
                    per: 1,
                  },
                },
              },
            ],
          },
        },
      },
    ]
    const { container } = render(
      <ModelGroupQuotes
        groups={["default"]}
        currentGroup="default"
        readRows={rowsFor(rows)}

        priceDisplay={{ showReference: true }}
        exchangeRate={7.2}
        expanded
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(container).toHaveTextContent("¥216")
    expect(container).toHaveTextContent("≈ $30")
    expect(container).not.toHaveTextContent("≈ ¥216.00")
  })

  it("keeps the subtotal and missing cache cost beside a single route without a catalog currency", () => {
    const raw = buildModelListItemFixture("partial", { a: 1 }, ["a"])
    const rate = { currency: "USD", unit: "token", per: 1_000_000 } as const
    raw.model.publishedOffers = [
      {
        scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "Standard" },
        billingType: BILLING.TOKEN,
        pricingPlan: {
          rates: {
            input: { ...rate, amount: 1 },
            output: { ...rate, amount: 3 },
          },
          groupMultiplier: "included",
          usageMode: "tokens",
          source: { kind: "catalog" },
          rules: [],
          issues: [],
        },
      },
    ]
    const options = {
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights:
        MODEL_PRICE_COMPARISON_PRESETS["tracelab-coding-agent"].weights,
    }
    const [item] = rankModelListPrices({
      ...options,
      items: calculateModelListPrices({
        ...options,
        rawItems: [raw],
        getGroupCandidates: () => undefined,
        isPriceComparisonActive: true,
      }),
      sortMode: "price-asc",
      compareAcrossSources: true,
    })
    expect(item).toMatchObject({
      isPriceComparable: false,
      isLowestPrice: false,
    })
    testI18n.addResourceBundle("en", "modelList", enModelList, true, true)
    try {
      const { container } = render(
        <ModelGroupQuotes
          groups={["a"]}
          currentGroup="a"
          currentOffer={item!.effectiveOffer}
          currentPrice={projectOfferPrice(item!.calculatedPrice)}
          readRows={() => []}
          isLowestPrice={item!.isLowestPrice}
          priceDisplay={{ target: CURRENCIES.USD }}
        />,
        { withUserPreferencesProvider: false, withThemeProvider: false },
      )
      expect(container).toHaveTextContent("$1.00/M")
      expect(container).toHaveTextContent("$3.00/M")
      expect(container).toHaveTextContent("Known subtotal")
      expect(container).toHaveTextContent("Not comparable · Missing Cache read")
      expect(container).toHaveTextContent("$0.0527")
      expect(container).toHaveTextContent("Not included: Cache read")
      expect(container).not.toHaveTextContent(enModelList.lowestPrice)
    } finally {
      testI18n.removeResourceBundle("en", "modelList")
    }
  })

  it("opens the usage controls for a route with a missing condition", async () => {
    const onConfigure = vi.fn()
    const incomplete: QuoteResult = {
      ...quote(0),
      status: "unavailable",
      amount: null,
      issues: [{ code: "condition-missing" }],
    }
    render(
      <PricingScenarioNavigation onConfigure={onConfigure}>
        <ModelGroupQuotes
          groups={["a"]}
          currentGroup="a"
          currentOffer={{
            scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "A" },
          }}
          currentPrice={projectOfferPrice({
            publishedPricing,
            quote: incomplete,
          })}
          readRows={() => []}
        />
      </PricingScenarioNavigation>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: /scenario.configure/ }))
    expect(onConfigure).toHaveBeenCalledOnce()
  })

  it("retains the published route rate and explains a missing comparison rate", () => {
    const offer = { scope: { kind: OFFER_SCOPE.ROUTE, id: "a", label: "A" } }
    const unpriced = {
      ...quote(0),
      status: "unavailable" as const,
      amount: null,
      issues: [{ code: "exchange-rate-missing" }],
    }
    const { container } = render(
      <ModelGroupQuotes
        groups={["a"]}
        currentGroup="a"
        currentOffer={offer}
        currentPrice={projectOfferPrice({ publishedPricing, quote: unpriced })}
        readRows={() => []}
        priceDisplay={{ target: CURRENCIES.CNY }}
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    expect(container).toHaveTextContent("$0.2500/M")
    expect(container).toHaveTextContent("scenario.missingConversion")
    expect(container).not.toHaveTextContent("scenario.unavailable")
  })

  it("keeps route order, labels the original and converts each rate in the summary and drawer", () => {
    const rows: ModelOfferPrice[] = ["a", "b", "c", "d"].map((id) => ({
      offer: { scope: { kind: OFFER_SCOPE.ROUTE, id, label: id } },
      price: { publishedPricing },
    }))
    const view = (target?: "CNY" | "USD") => (
      <ModelGroupQuotes
        groups={["a", "b", "c", "d"]}
        currentGroup="b"
        currentOffer={rows[1]!.offer}
        readRows={rowsFor(rows)}
        onSelect={vi.fn()}
        showQuickSwitch
        priceDisplay={{ target, showReference: true }}
        exchangeRate={8}
        expanded
      />
    )
    const { container, rerender } = render(view("CNY"), {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const ledger = () =>
      Array.from(container.querySelectorAll("button[aria-pressed]")).slice(0, 4)
    expect(
      ledger().map((row) => row.querySelector("[title]")?.textContent),
    ).toEqual(["a", "b", "c", "d"])
    expect(ledger()[1]).toHaveAttribute("aria-pressed", "true")
    expect(
      container.querySelector(".model-route-price-summary"),
    ).toHaveTextContent("¥2.00/M")
    expect(container.querySelector("li")).toHaveTextContent(
      "originalPrice $0.2500/M",
    )
    rerender(view())
    expect(
      container.querySelector(".model-route-price-summary"),
    ).toHaveTextContent("$0.2500/M")
    expect(container.querySelector("li")).toHaveTextContent("≈ ¥2.00/M")
  })

  it("shows source-currency route prices with an optional converted footnote", () => {
    const cnyPricing: PublishedPricing = {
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
          },
        },
      ],
    }
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" },
        },
        price: { publishedPricing: cnyPricing },
      },
    ]
    const { container } = render(
      <ModelGroupQuotes
        groups={["default"]}
        currentGroup="default"
        readRows={rowsFor(rows)}

        priceDisplay={{ showReference: true }}
        exchangeRate={7.2}
        expanded
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(container).toHaveTextContent("¥25.00/M")
    expect(container).toHaveTextContent("≈ $3.47/M")
  })

  it("hides the converted footnote when the display option is off", () => {
    const cnyPricing: PublishedPricing = {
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
          },
        },
      ],
    }
    const rows: ModelOfferPrice[] = [
      {
        offer: {
          scope: { kind: OFFER_SCOPE.ROUTE, id: "default", label: "Default" },
        },
        price: { publishedPricing: cnyPricing },
      },
    ]
    const { container } = render(
      <ModelGroupQuotes
        groups={["default"]}
        currentGroup="default"
        readRows={rowsFor(rows)}

        priceDisplay={{ showReference: false }}
        exchangeRate={7.2}
        expanded
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(container).toHaveTextContent("¥25.00/M")
    expect(container).not.toHaveTextContent("≈ $3.47/M")
  })
})
