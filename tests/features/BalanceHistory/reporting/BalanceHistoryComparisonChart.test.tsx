import { expect, it, onTestFinished, vi } from "vitest"

import * as charts from "~/components/charts/EChart"
import { CURRENCIES } from "~/constants/money"
import { BALANCE_HISTORY_TREND_CHART_TYPES } from "~/features/BalanceHistory/contracts"
import { BalanceHistoryComparisonChart } from "~/features/BalanceHistory/reporting/BalanceHistoryComparisonChart"
import {
  buildMultiSeriesTrendOption,
  COMPARISON_DOCK,
} from "~/features/BalanceHistory/reporting/echartsOptions"
import { fireEvent, render } from "~~/tests/test-utils/render"

const days = ["2025-12-31", "2026-01-01"]

function comparisonOption(values: number[]) {
  return buildMultiSeriesTrendOption({
    dayKeys: days,
    series: [
      { name: "Alpha", values },
      { name: "Alpha", archived: true, values },
    ],
    comparison: {
      wallet: "Wallet",
      archive: "Archive",
      unit: CURRENCIES.USD,
      walletStart: days[0]!,
      archiveEnd: days[1]!,
    },
    yAxisLabel: CURRENCIES.USD,
    chartType: BALANCE_HISTORY_TREND_CHART_TYPES.Line,
  })
}

it.each([0, -8])(
  "gives matching constant balances of %s room on both axes",
  (amount) => {
    const option = comparisonOption([amount, amount])
    const [left, right] = option.yAxis as { min: number; max: number }[]
    expect(left!.min).toBeLessThan(amount)
    expect(left!.max).toBeGreaterThan(amount)
    expect(right).toMatchObject({ min: left!.min, max: left!.max })
  },
)

it("keeps both month and day on ticks across New Year", () => {
  const axis = comparisonOption([12, 13]).xAxis as {
    axisLabel: { formatter: (date: string) => string }
  }
  expect(days.map(axis.axisLabel.formatter)).toEqual(["12/31", "01/01"])
})

it("repositions a long list above or below the plot and releases controls when it shrinks", () => {
  const { tooltip } = comparisonOption([12, 13])
  const { position } = tooltip as {
    position: (
      point: number[],
      params: unknown[],
      element: HTMLElement,
      rect: null,
      size: { viewSize: number[]; contentSize: number[] },
    ) => number[]
  }
  const plot = document.createElement("div")
  const tip = plot.appendChild(document.createElement("div"))
  let top = 20
  plot.getBoundingClientRect = () => new DOMRect(0, top, 320, 200)
  let height = window.innerHeight
  Object.defineProperty(tip, "offsetHeight", { get: () => height })
  const place = (x: number, width = 320, plotHeight = 200) =>
    position([x, 80], [], tip, null, {
      viewSize: [width, plotHeight],
      contentSize: [160, tip.style.maxHeight ? 100 : height],
    })
  const [left, below] = place(10)
  expect(left).toBe(0)
  expect(below).toBeGreaterThan(200)
  expect(tip.dataset.scrollDock).toBe(COMPARISON_DOCK.Below)
  expect(tip.style.pointerEvents).toBe("auto")
  expect(top + below! + parseFloat(tip.style.maxHeight)).toBeLessThanOrEqual(
    window.innerHeight,
  )

  top = window.innerHeight - 220
  const [right, above] = place(310)
  expect(right! + 160).toBe(320)
  expect(above! + parseFloat(tip.style.maxHeight)).toBeLessThan(0)
  expect(tip.dataset.scrollDock).toBe(COMPARISON_DOCK.Above)

  top = 20
  const [, overlay] = place(10, 320, window.innerHeight - 40)
  expect(top + overlay!).toBeGreaterThanOrEqual(0)
  expect(top + overlay! + parseFloat(tip.style.maxHeight)).toBeLessThanOrEqual(
    window.innerHeight,
  )
  expect(tip.dataset.scrollDock).toBeUndefined()

  height = 60
  expect(place(10)[1]).toBeGreaterThan(200)
  expect(tip.style.pointerEvents).toBe("none")
  expect(place(200, 800)[0]).toBeGreaterThan(200)
  expect(place(790, 800)[0]! + 160).toBeLessThan(790)
  expect(tip.style.maxHeight).toBe("")
  expect(tip.style.pointerEvents).toBe("none")
})

it.each([
  ["mousemove", COMPARISON_DOCK.Below],
  ["pointermove", COMPARISON_DOCK.Above],
] as const)(
  "keeps the selected day after reading but forwards deliberate %s sweeps with the tooltip %s",
  async (type, dock) => {
    const select = vi.fn()
    const chart = vi.spyOn(charts, "EChart").mockImplementation(() => (
      <>
        <canvas onMouseMove={select} onPointerMove={select} />
        <div data-scroll-dock={dock}>Amounts</div>
      </>
    ))
    onTestFinished(() => chart.mockRestore())
    const { container, findByText } = render(
      <BalanceHistoryComparisonChart
        option={comparisonOption([12, 13])}
        entries={[]}
        label="Balance"
        bars={false}
      />,
    )
    const tip = await findByText("Amounts")
    const canvas = container.querySelector("canvas")!
    const above = dock === COMPARISON_DOCK.Above
    tip.getBoundingClientRect = () =>
      new DOMRect(0, above ? 100 : 200, 200, 100)
    const move = (x: number, y: number, time: number) => {
      const event = new PointerEvent(type, {
        bubbles: true,
        pointerType: "mouse",
        clientX: x,
        clientY: above ? 400 - y : y,
      })
      Object.defineProperty(event, "timeStamp", { value: time })
      fireEvent(canvas, event)
    }
    move(40, 80, 0)
    move(42, 90, 10)
    move(60, 90, 20)
    move(65, 95, 30)
    expect(select).toHaveBeenCalledTimes(3)
    // The same diagonal step starts a new approach once the reader pauses.
    move(70, 100, 280)
    move(75, 120, 290)
    move(75, 119, 295)
    expect(select).toHaveBeenCalledTimes(3)
    if (type === "pointermove") {
      fireEvent.pointerMove(canvas, {
        pointerType: "touch",
        clientX: 80,
        clientY: 270,
      })
      expect(select).toHaveBeenCalledTimes(4)
    }
    fireEvent(
      tip,
      new PointerEvent(type, { bubbles: true, pointerType: "mouse" }),
    )
    select.mockClear()
    move(80, 130, 300)
    expect(select).toHaveBeenCalledOnce()
  },
)
