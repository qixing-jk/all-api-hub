import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { loadModelCardSample } from "~/features/DevPanel/modelCardLoaders"
import {
  projectModelCard,
  projectOfferPrice,
} from "~/features/ModelList/presentation/modelCardProjection"
import { ModelDisplay } from "~/features/ModelList/presentation/ModelDisplay"
import ModelItem from "~/features/ModelList/presentation/ModelItem"
import {
  ModelGroupQuotes,
  QUOTE_PARTS,
} from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import {
  previewRouteRows,
  switchRows,
} from "~/features/ModelList/presentation/ModelItem/modelRouteComparison"
import { PricePreview } from "~/features/ModelList/presentation/PricePreview"
import {
  previewTimeZone,
  projectPriceSchedule,
} from "~/features/ModelList/presentation/priceSchedule"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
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

function expandClock() {
  const toggle = screen.getByRole("button", { name: /pricePreview.adjust/ })
  if (toggle.getAttribute("aria-expanded") === "false") fireEvent.click(toggle)
}

function previewTimeInput() {
  return screen.getByLabelText(/pricePreview.time/, { selector: "input" })
}

function setTime(value: string) {
  expandClock()
  const input = previewTimeInput()
  // React ignores unchanged input values when the live clock matches the preview.
  if (input instanceof HTMLInputElement && input.value === value) {
    fireEvent.change(input, {
      target: { value: value === "00:00" ? "00:01" : "00:00" },
    })
  }
  fireEvent.change(input, { target: { value } })
}

it("offers manual preview on demand without inventing list-wide periods", async () => {
  const user = userEvent.setup()
  renderModelList(<PricePreview timeZone="UTC">{null}</PricePreview>)
  const controls = within(screen.getByRole("region"))
  expect(controls.queryByRole("slider")).toBeNull()
  expect(controls.queryByRole("combobox")).toBeNull()
  const adjust = controls.getByRole("button", { name: /pricePreview.adjust/ })
  await user.click(adjust)
  expect(controls.getByRole("slider")).toBeVisible()
  expect(controls.queryByRole("button", { name: "14:30" })).toBeNull()
  fireEvent.change(
    controls.getByLabelText(/pricePreview.time/, { selector: "input" }),
    { target: { value: "10:17" } },
  )
  await user.click(adjust)
  expect(controls.queryByRole("slider")).toBeNull()
  expect(controls.getByText(/10:17/)).toBeVisible()
  await user.click(controls.getByText(/pricePreview.restore/))
  expect(controls.getByText(/pricePreview.now/)).toBeVisible()
})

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
  setTime("00:30")
  const selected = () =>
    screen.getByRole("button", { pressed: true, name: "A" })
  const lowest = () => screen.getByText("modelList:groupQuotes.lowestComplete")
  expect(screen.queryByText("modelList:groupQuotes.lowest")).toBeNull()
  expect(selected()).toBeVisible()
  expect(screen.getByText("$1.00/M")).toBeVisible()
  expect(screen.getByRole("group", { name: "A" })).toContainElement(lowest())
  setTime("14:30")
  expect(
    screen.getByRole("button", { pressed: false, name: "B" }),
  ).toBeVisible()
  expect(screen.getByRole("group", { name: "B" })).toContainElement(lowest())
  expect(selected()).toBeVisible()
  expect(screen.getByText("$5.00/M")).toBeVisible()
  expect(select).not.toHaveBeenCalled()
})

it("ranks complete directory prices without replacing a separate rate preview", async () => {
  const user = userEvent.setup()
  const base = row("base", 2)
  base.rates.output = base.rates.input!
  const night = row("night", 1, valley)
  night.rates.output = night.rates.input!
  const rows = [
    route("active", [base, night]),
    route("incomplete", [row("base", 0.5)]),
    ...["b", "c", "d"].map((id) => route(id, [base])),
  ]
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelGroupQuotes
        groups={rows.map(({ offer }) => offer.scope.id)}
        currentOffer={rows[0]!.offer}
        currentPrice={rows[0]}
        preview={projectPriceSchedule(
          [base, night],
          new Date("2026-12-16T00:15Z"),
        )}
        fallbackPricing={<span>Separate rate preview</span>}
        showQuickSwitch
        readRows={() => rows}
        onSelect={vi.fn()}
      />
    </PricePreview>,
  )
  setTime("00:30")
  await user.click(screen.getByRole("button", { name: /directory.expand/ }))
  expect(screen.getByText("Separate rate preview")).toBeVisible()
  expect(screen.getByRole("group", { name: "active" })).toHaveTextContent(
    "groupQuotes.lowestComplete",
  )
  expect(
    screen.getByRole("group", { name: "incomplete" }),
  ).not.toHaveTextContent("groupQuotes.lowest")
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
    setTime("08:30")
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
    expandClock()
    const date = screen.getByLabelText(/pricePreview.date/) as HTMLInputElement
    expect(date.value).toBe("2026-12-16")
    act(() => vi.advanceTimersByTime(500))
    expect(date.value).toBe("2026-12-17")
    setTime("08:30")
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

function timedModels() {
  return calculateModelListPrices({
    rawItems: loadModelCardSample("timed").items,
    getGroupCandidates: () => undefined,
    comparisonCurrency: CURRENCIES.USD,
    priceComparisonWeights: {
      input: 80,
      output: 20,
      cacheRead: 0,
      cacheWrite: 0,
    },
    isPriceComparisonActive: true,
  })
}

it("restores the preview after filtering the last timed model out of the list", () => {
  const models = timedModels()
  const list = (empty: boolean, source = false) => (
    <ModelDisplay
      models={empty ? [] : models}
      showEndpointTypes={false}
      verificationSummariesByKey={{}}
      handleGroupClick={vi.fn()}
      emptyState={
        source
          ? {
              hasSourceModels: true,
            }
          : undefined
      }
    />
  )
  const { rerender } = renderModelList(list(false))
  setTime("08:30")
  for (const source of [false, true]) {
    rerender(list(true, source))
    expect(screen.queryByRole("slider")).toBeNull()
    rerender(list(false))
    expandClock()
    expect(screen.getAllByRole("slider")[0]).toHaveAttribute(
      "aria-valuenow",
      "510",
    )
  }
})

it("preserves the previous preview when the chosen minute is skipped by daylight saving", () => {
  renderModelList(
    <PricePreview timeZone="America/New_York">{null}</PricePreview>,
  )
  expandClock()
  const date = screen.getByLabelText(/pricePreview.date/)
  const time = previewTimeInput()
  fireEvent.change(time, { target: { value: "01:30" } })
  fireEvent.change(date, { target: { value: "2026-03-08" } })
  fireEvent.change(time, { target: { value: "02:30" } })
  expect(time).toHaveValue("01:30")
  expect(screen.getByRole("alert")).toHaveTextContent(
    /pricePreview.invalidTime/,
  )
  fireEvent.change(time, { target: { value: "03:05" } })
  fireEvent.change(time, { target: { value: "" } })
  expect(time).toHaveValue("03:05")
  expect(screen.queryByRole("alert")).toBeNull()
})

it("does not sample a later price for nonexistent spring-forward boundaries", () => {
  const gap = {
    ...valley,
    timeZone: "America/New_York",
    startMinute: 150,
    endMinute: 195,
  }
  expect(
    projectPriceSchedule(
      [row("base", 1), row("gap", 2, gap)],
      new Date("2026-03-08T07:05Z"),
    ),
  ).toBeUndefined()
})

it("keeps a canonical four digit date across weekly navigation", () => {
  const view = projectPriceSchedule(
    [row("night", 1, { ...valley, timeZone: "UTC", days: [1] })],
    new Date("0100-06-01T08:00Z"),
  )
  expect(view?.time?.clock.date).toBe("0100-06-01")
  expect(view?.time?.days.size).toBeGreaterThanOrEqual(7)
})

it("counts equivalent clock names once and rejects genuinely mixed or invalid schedules", () => {
  const rules = (timeZone: string) => [
    row("first", 1, { ...valley, timeZone: "Etc/UTC" }),
    row("second", 2, { ...valley, timeZone }),
  ]
  const at = new Date("2026-03-08T07:05Z")
  expect(previewTimeZone(rules("UTC"))).toBe("UTC")
  expect(projectPriceSchedule(rules("UTC"), at)?.activeIds).toEqual(["second"])
  expect(projectPriceSchedule(rules(zone), at)).toBeUndefined()
  expect(previewTimeZone(rules(zone))).toBe(
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  )
  expect(
    previewTimeZone([row("invalid", 1, { ...valley, timeZone: "No/Zone" })]),
  ).toBeUndefined()
})

it.each([
  [1001, 200001],
  [0, 190001],
])(
  "keeps the base when an override from %i to %i leaves lengths uncovered",
  (min, maxExclusive) => {
    const range = {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
    } as const
    const rules = [
      row("base", 10),
      row("long", 50, { ...range, min: 200001 }),
      row("short", 20, valley, { ...range, min, maxExclusive }),
    ]
    expect(
      projectPriceSchedule(rules, new Date("2026-12-16T00:15Z")),
    ).toBeUndefined()
  },
)

function route(id: string, schedule: PricingPlan["rules"]) {
  return {
    offer: { scope: { kind: MODEL_OFFER_SCOPE_KINDS.ROUTE, id, label: id } },
    ...projectOfferPrice({
      publishedPricing: {
        source: { kind: PRICING_SOURCE_KINDS.CATALOG },
        schedule,
      },
    }),
  }
}
const nightAt = new Date("2026-12-16T00:15Z")

it("does not compare a declined timed projection against previewed rates", () => {
  const rows = [
    route("valid", [row("base", 2), row("night", 4, valley)]),
    route("mixed", [
      row("cheap", 1),
      row("night", 3, valley),
      row("other", 6, { ...valley, timeZone: "UTC" }),
    ]),
  ]
  const projected = previewRouteRows(rows, { at: nightAt, preview: true })
  expect(projected[0]?.rates[0]?.[1].amount).toBe(4)
  expect(projected[1]?.flatRates).toEqual([])
  expect(projected[1]?.rates).toEqual([])
  expect(projected[1]?.schedule).toEqual(rows[1]?.schedule)
})

it("keeps the ordinary meters of a partial long-context route outside peak hours", () => {
  const range = {
    kind: PRICING_CONDITION_KINDS.RANGE,
    axis: PRICING_RANGE_AXES.INPUT_TOKENS,
  } as const
  const short = { ...range, maxExclusive: 200001 }
  const output = row("ordinary-output", 4, short)
  output.rates = { output: output.rates.input! }
  const peak = row("peak", 3, short, valley)
  peak.rates.output = output.rates.output!
  const rows = [
    route("partial", [
      row("base", 2),
      output,
      row("long", 4, { ...range, min: 200001 }),
      peak,
    ]),
  ]
  const [ordinary] = previewRouteRows(rows, {
    at: new Date("2026-12-16T05:00Z"),
    preview: true,
  })
  expect(ordinary?.rates).toMatchObject([
    ["input", { amount: 2 }],
    ["output", { amount: 4 }],
  ])
  expect(
    previewRouteRows(rows, { at: nightAt, preview: true })[0]?.rates,
  ).toMatchObject([
    ["input", { amount: 3 }],
    ["output", { amount: 4 }],
  ])
})

it("only excludes incomplete timed routes from lowest candidates during a preview", () => {
  const complete = row("base", 5)
  complete.rates.output = complete.rates.input!
  const rows = [
    route("A", [complete]),
    route("B", [row("base", 1), row("night", 2, valley)]),
  ]
  expect(switchRows(rows)[1]?.incomplete).toBeFalsy()
  expect(
    switchRows(previewRouteRows(rows, { at: nightAt, preview: true }), true)[1]
      ?.incomplete,
  ).toBe(true)
})

it("updates timed route alternatives while a group remains selected", () => {
  const group = route("group", [row("normal", 2), row("night", 8, valley)])
  const current = {
    ...group,
    offer: {
      scope: { ...group.offer.scope, kind: MODEL_OFFER_SCOPE_KINDS.GROUP },
    },
  }
  const alternative = route("route", [row("base", 6), row("night", 1, valley)])
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelGroupQuotes
        groups={["group", "route"]}
        currentGroup="group"
        currentOffer={current.offer}
        currentPrice={current}
        hasRouteOffer
        showQuickSwitch
        readRows={() => [current, alternative]}
        onSelect={vi.fn()}
        part={QUOTE_PARTS.SUMMARY}
      />
    </PricePreview>,
  )
  setTime("00:30")
  expect(screen.getByText("-50%")).toBeVisible()
  expect(screen.getByText("$2.00/M")).toBeVisible()
})

it("supports keyboard and pointer navigation without choosing a price during a vertical scroll", () => {
  renderModelList(<PricePreview timeZone="UTC">{null}</PricePreview>)
  expandClock()
  const slider = screen.getByRole("slider")
  const date = screen.getByLabelText(/pricePreview.date/)
  fireEvent.change(date, { target: { value: "2026-12-16" } })
  fireEvent.click(screen.getByRole("button", { name: "Sat" }), { detail: 0 })
  setTime("10:00")
  expect(date).toHaveValue("2026-12-19")
  expect(slider).toHaveAttribute("aria-valuenow", "600")
  fireEvent.keyDown(slider, { key: "PageUp" })
  expect(slider).toHaveAttribute("aria-valuenow", "660")
  fireEvent.keyDown(slider, { key: "Tab" })
  fireEvent.change(date, { target: { value: "" } })
  expect(date).toHaveValue("2026-12-19")
  const pointer = {
    isPrimary: true,
    button: 0,
    clientX: 40,
    clientY: 20,
    pointerId: 1,
    pointerType: "touch",
  }
  vi.spyOn(slider, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 100, 20),
  )
  const capture = vi.spyOn(slider, "hasPointerCapture").mockReturnValue(true)
  fireEvent.pointerDown(slider, pointer)
  fireEvent.pointerMove(slider, { ...pointer, clientX: 42, clientY: 60 })
  expect(slider).toHaveAttribute("aria-valuenow", "660")
  fireEvent.pointerMove(slider, { ...pointer, clientX: 50 })
  expect(slider).toHaveAttribute("aria-valuenow", "720")
  fireEvent.pointerUp(slider, { ...pointer, clientX: 120 })
  expect(slider).toHaveAttribute("aria-valuenow", "1439")
  capture.mockReturnValue(false)
  fireEvent.pointerUp(slider, pointer)
  fireEvent.pointerMove(slider, pointer)
  fireEvent.pointerDown(slider, { ...pointer, button: 2 })
  expect(slider).toHaveAttribute("aria-valuenow", "1439")
  fireEvent.pointerDown(slider, {
    ...pointer,
    pointerType: "mouse",
    clientX: 25,
  })
  capture.mockReturnValue(true)
  fireEvent.pointerMove(slider, {
    ...pointer,
    pointerType: "mouse",
    clientX: 50,
  })
  expect(slider).toHaveAttribute("aria-valuenow", "720")
  const monday = screen.getByRole("button", { name: "Mon" })
  fireEvent.click(monday, { detail: 0 })
  expect(date).toHaveValue("2026-12-14")
  const week = monday.parentElement!
  vi.spyOn(week, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 100, 20),
  )
  fireEvent.pointerDown(week, {
    ...pointer,
    pointerType: "mouse",
    clientX: 100,
  })
  fireEvent.click(monday, { detail: 1 })
  expect(date).toHaveValue("2026-12-20")
})

it("offers the day's slots even when both prices fit in the summary", async () => {
  const user = userEvent.setup()
  const schedule = [row("base", 2), row("night", 1, valley)]
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelPublishedPricing
        pricing={{ source: { kind: PRICING_SOURCE_KINDS.CATALOG }, schedule }}
      />
    </PricePreview>,
  )
  setTime("12:17")
  const period = screen.getByRole("combobox", { name: /pricePreview.period/ })
  expect(period).toHaveTextContent("08:30–24:00")
  await user.click(period)
  await user.click(screen.getByRole("option", { name: "00:30–08:30" }))
  expect(period).toHaveTextContent("00:30–08:30")
  expect(previewTimeInput()).toHaveValue("00:30")
})

it("shows a gap and the next price when switching between multiple daily periods", async () => {
  const user = userEvent.setup()
  const schedule = [0, 60, 120, 180].map((startMinute, i) =>
    row(String(i), i + 1, {
      ...valley,
      startMinute,
      endMinute: startMinute + 60,
    }),
  )
  const { container } = renderModelList(
    <PricePreview timeZone={zone}>
      <ModelPublishedPricing
        pricing={{ source: { kind: PRICING_SOURCE_KINDS.CATALOG }, schedule }}
      />
    </PricePreview>,
  )
  setTime("08:30")
  expect(screen.getByText(/pricePreview.next/)).toHaveTextContent("00:00")
  const period = screen.getByRole("combobox", { name: /pricePreview.period/ })
  expect(period).toHaveTextContent("04:00–24:00")
  await user.click(period)
  const options = within(await screen.findByRole("listbox"))
  expect(options.getAllByRole("option")).toHaveLength(5)
  expect(
    options.getByRole("option", { name: /04:00–24:00/ }),
  ).toHaveTextContent(/pricePreview.gap/)
  await user.click(options.getByRole("option", { name: "02:00–03:00" }))
  expect(period).toHaveTextContent("02:00–03:00")
  expect(previewTimeInput()).toHaveValue("02:00")
  expect(screen.queryByText(/pricePreview.gap/)).toBeNull()
  expect(
    container.querySelector('[data-slot="model-rate-value"]'),
  ).toHaveTextContent("$3.00/M")
})

it.each([false, true])(
  "shows a separate preview for a comparison without changing the quote (published pricing %s)",
  (published) => {
    const item = timedModels()[0]!
    const price = item.calculatedPrice
    const quote = price.quote!
    const schedule = quote.publishedSchedule!
    const publishedPricing = published
      ? { source: quote.source, schedule }
      : undefined
    renderModelList(
      <PricePreview timeZone={zone}>
        <ModelItem
          {...item}
          calculatedPrice={{ ...price, publishedPricing }}
          showEndpointTypes={false}
        />
      </PricePreview>,
    )
    expect(screen.queryByText(/scenario.publishedPrices/)).toBeNull()
    setTime("08:30")
    expect(screen.getByText(/scenario.publishedPrices/)).toBeVisible()
    expect(screen.getAllByRole("slider")).toHaveLength(2)
    fireEvent.click(screen.getByText(/pricePreview.restore/))
    expect(screen.getAllByRole("slider")).toHaveLength(1)
  },
)

it("keeps the main input meter before provider-specific cache write rates", () => {
  const base = row("base", 2)
  base.rates = {
    cacheWrite12h: { ...base.rates.input!, amount: 4 },
    input: base.rates.input!,
  }
  renderModelList(
    <ModelPublishedPricing
      pricing={{
        source: { kind: PRICING_SOURCE_KINDS.CATALOG },
        schedule: [base, row("night", 1, valley)],
      }}
    />,
  )
  expect(screen.getAllByRole("columnheader")[1]).toHaveTextContent(/input/i)
})

it("keeps source and group evidence accessible after all tiers fit in the summary", () => {
  const item = timedModels()[0]!
  const schedule = [row("base", 2), row("night", 1, valley)]
  const source = { kind: PRICING_SOURCE_KINDS.CATALOG }
  function project(
    evidence: Partial<
      NonNullable<typeof item.calculatedPrice.publishedPricing>
    >,
  ) {
    return projectModelCard(
      {
        ...item,
        readOfferPrices: undefined,
        calculatedPrice: {
          ...item.calculatedPrice,
          quote: undefined,
          isComparisonActive: false,
          publishedPricing: { source, schedule, ...evidence },
        },
      },
      { previewAt: nightAt },
    ).sections
  }
  expect(project({}).remaining).toEqual([])
  expect(project({}).modelDetails?.showPricingDetails).toBeFalsy()
  expect(
    project({ source: { ...source, url: "https://example.com/pricing" } })
      .modelDetails?.showPricingDetails,
  ).toBe(true)
  expect(
    project({ groupRateBasis: { multiplier: 2, included: true } }).modelDetails
      ?.showPricingDetails,
  ).toBe(true)
})

it("keeps weekday strips and the next available rate in sync across a day without prices", () => {
  const schedule = [row("weekday", 1, { ...valley, days: [1, 2, 3, 4, 5] })]
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelPublishedPricing
        pricing={{ source: { kind: PRICING_SOURCE_KINDS.CATALOG }, schedule }}
      />
    </PricePreview>,
  )
  expandClock()
  const controls = within(
    screen.getByRole("region", { name: /pricePreview.title/ }),
  )
  fireEvent.click(controls.getByRole("button", { name: "Sat" }), {
    detail: 0,
  })
  expect(screen.getByText(/pricePreview.next/)).toHaveTextContent("00:30")
  expect(
    screen.queryByRole("combobox", { name: /pricePreview.period/ }),
  ).toBeNull()
  fireEvent.click(controls.getByRole("button", { name: /pricePreview.adjust/ }))
  const monday = screen.getByRole("button", { name: "Mon" })
  fireEvent.click(monday, { detail: 0 })
  setTime("00:30")
  expect(screen.queryByText(/pricePreview.gap/)).toBeNull()
  expect(monday).toHaveAttribute("aria-pressed", "true")
})

it("declines conflicting ordinary meters and keeps quoted or fixed rows unchanged", () => {
  const short = {
    kind: PRICING_CONDITION_KINDS.RANGE,
    axis: PRICING_RANGE_AXES.INPUT_TOKENS,
    maxExclusive: 200001,
  } as const
  const ambiguous = route("overlap", [
    row("base", 2),
    row("short", 3, short),
    row("timed", 5, short, valley),
    row("long", 7, { ...short, min: 200001, maxExclusive: undefined }),
  ])
  const fixed = route("fixed", [row("base", 2)])
  const quoted = {
    ...ambiguous,
    ...projectOfferPrice(timedModels()[0]!.calculatedPrice),
  }
  const rows = [ambiguous, fixed, quoted]
  expect(previewRouteRows(rows, null)).toBe(rows)
  const result = previewRouteRows(rows, {
    at: new Date("2026-12-16T05:00Z"),
    preview: true,
  })
  expect(result[0]?.flatRates).toEqual([])
  const [live] = previewRouteRows(rows, {
    at: new Date("2026-12-16T05:00Z"),
    preview: false,
  })
  expect(live?.usesBaseRates).toBe(true)
  expect(live?.rates).toEqual(ambiguous.rates)
  expect(live?.flatRates).toEqual(ambiguous.flatRates)
  expect(result[1]).toBe(fixed)
  expect(result[2]).toBe(quoted)
  expect(
    switchRows([
      { ...fixed, offer: { scope: { kind: MODEL_OFFER_SCOPE_KINDS.SOURCE } } },
    ]),
  ).toEqual([])
})

it("keeps four simultaneous length tiers in the original schedule", () => {
  const schedule = [0, 100, 200, 300].map((min, index) =>
    row(String(min), index, valley, {
      kind: PRICING_CONDITION_KINDS.RANGE,
      axis: PRICING_RANGE_AXES.INPUT_TOKENS,
      min,
      maxExclusive: min + 100,
    }),
  )
  expect(projectPriceSchedule(schedule, nightAt)).toBeUndefined()
})

it("retains base cache writes in long tiers with independent peak input rates", () => {
  const range = {
    kind: PRICING_CONDITION_KINDS.RANGE,
    axis: PRICING_RANGE_AXES.INPUT_TOKENS,
  } as const
  const base = row("base", 10)
  base.rates.cacheWrite1h = { ...base.rates.input!, amount: 12 }
  const peak = row("peak", 20, valley, { ...range, maxExclusive: 200001 })
  peak.rates.cacheWrite1h = base.rates.cacheWrite1h
  const long = row("long", 30, { ...range, min: 200001 })
  const view = projectPriceSchedule([base, long, peak], nightAt)
  expect(view?.summary.map((rule) => rule.rates)).toMatchObject([
    { input: { amount: 20 }, cacheWrite1h: { amount: 12 } },
    { input: { amount: 30 }, cacheWrite1h: { amount: 12 } },
  ])
  expect(view?.remaining).toEqual([base])
  expect(long.rates.cacheWrite1h).toBeUndefined()
})

it.each([2, 5])(
  "labels published base rates only in live mode when the timed projection is declined (%i routes)",
  (count) => {
    const rows = [
      route("fixed", [row("base", 2)]),
      route("mixed", [
        row("base", 1),
        row("night", 3, valley),
        row("other", 6, { ...valley, timeZone: "UTC" }),
      ]),
      ...Array.from({ length: count - 2 }, (_, i) =>
        route("extra-" + i, [row("base", 5)]),
      ),
    ]
    renderModelList(
      <PricePreview timeZone={zone}>
        <ModelGroupQuotes
          groups={rows.map(({ offer }) => offer.scope.id)}
          currentGroup="fixed"
          currentOffer={rows[0]!.offer}
          currentPrice={rows[0]}
          hasRouteOffer
          showQuickSwitch
          readRows={() => rows}
          onSelect={vi.fn()}
          expanded
        />
      </PricePreview>,
    )
    const mixed = within(screen.getByRole("group", { name: "mixed" }))
    expect(mixed.getByText("-50%")).toBeVisible()
    expect(mixed.getByText(/scenario.baseRates/)).toBeVisible()
    const detailLabel = within(
      within(screen.getByRole("list")).getByText("mixed").parentElement!,
    )
    expect(detailLabel.getByText(/scenario.baseRates/)).toBeVisible()
    setTime("00:30")
    expect(mixed.queryByText("-50%")).toBeNull()
    expect(mixed.queryByText(/scenario.baseRates/)).toBeNull()
    expect(detailLabel.queryByText(/scenario.baseRates/)).toBeNull()
    fireEvent.click(screen.getByText(/pricePreview.restore/))
    expect(mixed.getByText("-50%")).toBeVisible()
    expect(mixed.getByText(/scenario.baseRates/)).toBeVisible()
  },
)

it("keeps quote candidates independent of missing meters in rate-based comparisons", () => {
  const priced = row("peak", 4, valley)
  priced.rates.cacheWrite = priced.rates.input!
  const quote = projectOfferPrice(timedModels()[0]!.calculatedPrice).routeQuote!
  const rows = [
    route("metered", [priced]),
    { ...route("quoted", [row("base", 1)]), routeQuote: quote },
  ]
  expect(quote).toBeDefined()
  expect(
    switchRows(previewRouteRows(rows, { at: nightAt, preview: true }), true)[1]
      ?.incomplete,
  ).toBeFalsy()
})

it("does not label a conditional-only route as a base rate when live projection is unavailable", () => {
  const conditional = route("mixed", [
    row("night", 3, valley),
    row("other", 6, { ...valley, timeZone: "UTC" }),
  ])
  expect(
    previewRouteRows([conditional], { at: nightAt, preview: false })[0],
  ).toBe(conditional)
})

it("keeps pairwise deltas but withholds the minimum when a timed route cannot be priced", () => {
  const rows = [
    route("fixed", [row("base", 2)]),
    route("valid", [row("base", 4), row("night", 1, valley)]),
    route("mixed", [
      row("base", 3),
      row("night", 0.5, valley),
      row("other", 6, { ...valley, timeZone: "UTC" }),
    ]),
  ]
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelGroupQuotes
        groups={["fixed", "valid", "mixed"]}
        currentGroup="fixed"
        currentOffer={rows[0]!.offer}
        currentPrice={rows[0]}
        hasRouteOffer
        showQuickSwitch
        readRows={() => rows}
        onSelect={vi.fn()}
        part={QUOTE_PARTS.SUMMARY}
      />
    </PricePreview>,
  )
  setTime("00:30")
  expect(screen.getByText("-50%")).toBeVisible()
  expect(screen.queryByText("modelList:groupQuotes.lowest")).toBeNull()
  fireEvent.click(screen.getByText(/pricePreview.restore/))
  expect(screen.getByText("modelList:groupQuotes.lowest")).toBeVisible()
})

it("keeps the USD minimum independent of token meters in a different currency", () => {
  const other = row("night", 3, valley)
  other.rates.input = { ...other.rates.input!, currency: "CNY" }
  other.rates.output = other.rates.input
  const partial = row("base", 1)
  partial.rates.input = { ...partial.rates.input!, currency: "CNY" }
  const rows = [
    route("fixed", [row("base", 2)]),
    route("valid", [row("base", 3), row("night", 1, valley)]),
    route("mixed", [other]),
    route("partial", [partial]),
  ]
  renderModelList(
    <PricePreview timeZone={zone}>
      <ModelGroupQuotes
        groups={rows.map((row) => row.offer.scope.id)}
        currentGroup="fixed"
        currentOffer={rows[0]!.offer}
        currentPrice={rows[0]}
        hasRouteOffer
        showQuickSwitch
        readRows={() => rows}
        onSelect={vi.fn()}
        part={QUOTE_PARTS.SUMMARY}
      />
    </PricePreview>,
  )
  setTime("00:30")
  expect(screen.getByText("-50%")).toBeVisible()
  expect(screen.getByRole("group", { name: "valid" })).toContainElement(
    screen.getByText("modelList:groupQuotes.lowest"),
  )
})

it("does not apply timed completeness to a fixed-only currency", () => {
  const timed = row("night", 3, valley)
  timed.rates.input = { ...timed.rates.input!, currency: "CNY" }
  const full = row("base", 2)
  full.rates.image = {
    ...full.rates.input!,
    unit: PRICE_RATE_UNITS.IMAGE,
    per: 1,
  }
  full.rates.output = full.rates.input!
  const rows = [
    route("fixed", [row("base", 1)]),
    route("full", [full]),
    route("other", [timed]),
  ]
  const projected = previewRouteRows(rows, { at: nightAt, preview: true })
  expect(projected[2]?.rates).toMatchObject([["input", { currency: "CNY" }]])
  expect(switchRows(projected, true)[0]?.incomplete).toBeFalsy()
})
