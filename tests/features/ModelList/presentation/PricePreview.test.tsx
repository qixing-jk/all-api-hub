import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { projectOfferPrice } from "~/features/ModelList/presentation/modelCardProjection"
import {
  ModelGroupQuotes,
  QUOTE_PARTS,
} from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import { PricePreview } from "~/features/ModelList/presentation/PricePreview"
import { projectPriceSchedule } from "~/features/ModelList/presentation/priceSchedule"
import {
  MODEL_OFFER_SCOPE_KINDS,
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_RANGE_AXES,
  PRICING_SOURCE_KINDS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type { PricingPlan } from "~/services/modelPricing/pricingPlan"
import { act, fireEvent, screen, within } from "~~/tests/test-utils/render"
import { renderModelList } from "~~/tests/test-utils/renderModelList"

function row(
  id: string,
  amount: number,
  ...conditions: PricingPlan["rules"][number]["conditions"]
): PricingPlan["rules"][number] {
  return {
    id,
    conditions,
    rates: {
      input: {
        amount,
        per: TOKENS_PER_MILLION,
        unit: PRICE_RATE_UNITS.TOKEN,
        currency: "USD",
      },
    },
  }
}
const zone = "Asia/Shanghai"
const valley = {
  kind: PRICING_CONDITION_KINDS.TIME_WINDOW,
  timeZone: zone,
  startMinute: 30,
  endMinute: 510,
} as const

it("keeps the same instant across sites and shows both daily rates once across midnight", () => {
  const rules = [row("ordinary", 0.55), row("night", 0.1375, valley)]
  const before = projectPriceSchedule(rules, new Date("2026-12-16T00:29:00Z"))
  expect(before?.activeIds).toEqual(["night"])
  expect(before?.summary).toHaveLength(2)
  expect(before?.remaining).toEqual([])
  expect(
    projectPriceSchedule(rules, new Date("2026-12-16T00:30:00Z"))?.activeIds,
  ).toEqual(["ordinary"])
  expect(
    projectPriceSchedule(
      [rules[0]!, row("night", 0.1375, { ...valley, timeZone: "UTC" })],
      new Date("2026-12-16T00:29:00Z"),
    )?.activeIds,
  ).toEqual(["ordinary"])
})

it("displays a shared meter header without implying any input length was selected", () => {
  renderModelList(
    <ModelPublishedPricing
      pricing={{
        source: { kind: PRICING_SOURCE_KINDS.CATALOG },
        schedule: [
          row("short", 0, {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            maxExclusive: 272001,
          }),
          row("long", 2, {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            min: 272001,
          }),
        ],
      }}
    />,
  )
  const table = within(screen.getByRole("table"))
  expect(table.getAllByRole("row")).toHaveLength(3)
  expect(table.getByText(/272,001/)).toBeVisible()
  expect(table.getByText(/^\$0/)).toBeVisible()
  expect(screen.queryByRole("button")).toBeNull()
})

it("keeps the independent long tier available under a timed short override", () => {
  const rules = [
    row("default", 10),
    row("long", 50, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      min: 200001,
    }),
    row("rush", 20, valley, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      maxExclusive: 200001,
    }),
  ]
  const view = projectPriceSchedule(rules, new Date("2026-12-16T00:15Z"))
  expect(view?.summary.map((rule) => rule.id)).toEqual(["rush", "long"])
  expect(view?.remaining.map((rule) => rule.id)).toEqual(["default"])
  expect(view?.activeIds).toEqual([])
})

it("uses the selected day's windows and retains only the remaining rows in details", () => {
  const weekly = [[1, 2, 3, 4], [5], [6], [0]].flatMap((days, i) => {
    const points = [
      [0, 510, 1260, 1440],
      [0, 510, 1080, 1320, 1440],
      [0, 540, 1440],
      [0, 240, 720, 1440],
    ][i]!
    return points.slice(1).map((endMinute, j) =>
      row(i + "-" + j, j + 1, {
        ...valley,
        startMinute: points[j]!,
        endMinute,
        days,
      }),
    )
  })
  const fri = projectPriceSchedule(weekly, new Date("2026-12-18T12:30Z"))
  expect(fri?.time?.slots).toHaveLength(4)
  expect(fri?.summary.map((r) => r.id)).toEqual(["1-2"])
  expect(fri?.remaining).toHaveLength(11)
  expect(
    projectPriceSchedule(weekly, new Date("2026-12-19T02:00Z"))?.remaining,
  ).toHaveLength(10)
})

it("distinguishes missing hours from free rates and finds the next priced window", () => {
  const view = projectPriceSchedule(
    [row("open", 0, { ...valley, days: [1] })],
    new Date("2026-12-20T10:00Z"),
  )
  expect(view?.time?.active.rules).toHaveLength(0)
  expect(view?.time?.next).toEqual({ date: "2026-12-21", minute: 30 })
})
it("keeps 21 weekly time and length tiers partitioned between the summary and details", () => {
  const rules = [
    [
      [1, 2, 3, 4],
      [0, 540, 1260, 1440],
    ],
    [[5], [0, 600, 1200, 1440]],
    [
      [6, 0],
      [0, 1440],
    ],
  ].flatMap(([days, points], i) =>
    points!.slice(1).flatMap((endMinute, j) =>
      [0, 100, 200].map((min, k) =>
        row(
          [i, j, k].join("-"),
          j + k,
          { ...valley, days, startMinute: points![j]!, endMinute },
          {
            kind: PRICING_CONDITION_KINDS.RANGE,
            axis: PRICING_RANGE_AXES.INPUT_TOKENS,
            min,
            maxExclusive: k === 2 ? undefined : min + 100,
          },
        ),
      ),
    ),
  )
  const view = projectPriceSchedule(rules, new Date("2026-12-20T10:00Z"))
  expect(view?.summary).toHaveLength(3)
  expect(view?.remaining).toHaveLength(18)
  expect(view?.time?.slots).toHaveLength(1)
})

it("moves the local input-price recommendation without changing the selected route or committing a lock", async () => {
  const user = userEvent.setup()
  const select = vi.fn()
  const offers = [
    ["A", 5, 1],
    ["B", 3, 4],
    ["C", 2, 0],
  ] as const
  const rows = offers.map(([id, normal, night]) => {
    const schedule = [row("base", normal), row("overnight", night, valley)]
    if (id !== "C")
      for (const rule of schedule)
        rule.rates.cacheWrite = { ...rule.rates.input!, amount: 2 }
    const price = {
      publishedPricing: {
        source: { kind: PRICING_SOURCE_KINDS.CATALOG },
        schedule,
      },
    }
    return {
      offer: { scope: { kind: MODEL_OFFER_SCOPE_KINDS.ROUTE, id, label: id } },
      ...projectOfferPrice(price),
    }
  })
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelGroupQuotes
        groups={["A", "B", "C"]}
        currentGroup="A"
        currentOffer={rows[0]!.offer}
        currentPrice={rows[0]}
        hasRouteOffer
        showQuickSwitch
        readRows={() => rows}
        onSelect={select}
        part={QUOTE_PARTS.SUMMARY}
      />
    </PricePreview>,
  )
  await user.click(screen.getByRole("button", { name: "00:30" }))
  const selected = () =>
    screen.getByRole("button", { pressed: true, name: "A" })
  const lowest = () => screen.getByText("modelList:groupQuotes.lowest")
  expect(selected()).toBeVisible()
  expect(screen.getByText("$1.00/M")).toBeVisible()
  expect(screen.getByRole("group", { name: "A" })).toContainElement(lowest())
  await user.click(screen.getByRole("button", { name: "14:30" }))
  expect(
    screen.getByRole("button", { pressed: false, name: "B" }),
  ).toBeVisible()
  expect(screen.getByRole("group", { name: "B" })).toContainElement(lowest())
  expect(selected()).toBeVisible()
  expect(screen.getByText("$5.00/M")).toBeVisible()
  expect(select).not.toHaveBeenCalled()
})

it("resumes live prices immediately after a fixed-only filter and preserves manual previews", () => {
  vi.useFakeTimers()
  try {
    const list = (timeZone?: string) => (
      <PricePreview timeZone={timeZone}>
        <ModelPublishedPricing
          pricing={{
            source: { kind: PRICING_SOURCE_KINDS.CATALOG },
            schedule: timeZone
              ? [
                  row("base", 2),
                  row("night", 1, { ...valley, timeZone, endMinute: 540 }),
                ]
              : [row("fixed", 4)],
          }}
        />
      </PricePreview>
    )
    vi.setSystemTime(new Date("2026-12-16T08:59Z"))
    const { rerender } = renderModelList(list("UTC"))
    const active = () =>
      screen
        .getAllByRole("row")
        .find((row) => within(row).queryByText(/scenario.matched/))
    expect(active()).toHaveTextContent("$1.0000")
    rerender(list())
    vi.setSystemTime(new Date("2026-12-16T09:04:03Z"))
    rerender(list("UTC"))
    expect(active()).toHaveTextContent("$2.0000")
    act(() => vi.advanceTimersByTime(57000))
    expect(screen.getAllByRole("slider")[0]).toHaveAttribute(
      "aria-valuenow",
      "545",
    )
    fireEvent.click(screen.getByText("08:30"))
    rerender(list())
    rerender(list("UTC"))
    expect(active()).toHaveTextContent("$1.0000")
    expect(screen.getAllByRole("slider")[0]).toHaveAttribute(
      "aria-valuenow",
      "510",
    )
  } finally {
    vi.useRealTimers()
  }
})

it("follows midnight, freezes a preview across ticks, and resumes at the real time", () => {
  vi.useFakeTimers()
  try {
    vi.setSystemTime(new Date("2026-12-16T15:59:59.500Z"))
    renderModelList(
      <PricePreview timeZone={zone}>
        <ModelPublishedPricing
          pricing={{
            source: { kind: PRICING_SOURCE_KINDS.CATALOG },
            schedule: [row("base", 4), row("night", 1, valley)],
          }}
        />
      </PricePreview>,
    )
    const date = screen.getByLabelText(/pricePreview.date/) as HTMLInputElement
    expect(date.value).toBe("2026-12-16")
    act(() => vi.advanceTimersByTime(500))
    expect(date.value).toBe("2026-12-17")
    fireEvent.click(screen.getByText("08:30"))
    act(() => vi.advanceTimersByTime(60000))
    for (const slider of screen.getAllByRole("slider"))
      expect(slider).toHaveAttribute("aria-valuenow", "510")
    fireEvent.click(screen.getByText(/pricePreview.restore/))
    for (const slider of screen.getAllByRole("slider"))
      expect(slider).toHaveAttribute("aria-valuenow", "1")
  } finally {
    vi.useRealTimers()
  }
})

it("compares token rows while retaining a separately published zero request fee in details", () => {
  const base = row("base", 1)
  base.rates.request = {
    unit: PRICE_RATE_UNITS.REQUEST,
    currency: "USD",
    amount: 0,
    per: 1,
  }
  const view = projectPriceSchedule(
    [
      base,
      row("long", 2, {
        kind: PRICING_CONDITION_KINDS.RANGE,
        axis: PRICING_RANGE_AXES.INPUT_TOKENS,
        min: 1001,
      }),
    ],
    new Date(),
  )
  expect(view?.summary[0]?.rates).toEqual({ input: base.rates.input })
  expect(view?.remaining[0]?.rates).toEqual({ request: base.rates.request })
  expect(base.rates.request.amount).toBe(0)
})
