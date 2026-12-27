import { useMemo, useState, type MouseEvent } from "react"

import { chartSeriesColor } from "~/components/charts/chartColors"
import { EChart } from "~/components/charts/EChart"
import type { EChartsOption } from "~/components/charts/echarts"
import { cn } from "~/lib/utils"

import { COMPARISON_DOCK } from "./echartsOptions"

type Point = { x: number; y: number }

const DOCK_JITTER_PX = 2
const ROUNDING_PX = 1
const SWEEP_IDLE_MS = 250

/** Protect the path from the last point sent to the axis to the near edge of the list. */
function createDockApproach() {
  let origin: (Point & { timeStamp: number }) | undefined
  let approach: Point | undefined
  let sweepDirection = 0
  const reset = () => {
    origin = approach = undefined
    sweepDirection = 0
  }

  const move = (event: MouseEvent<HTMLDivElement>) => {
    if (!(event.target instanceof HTMLCanvasElement)) return reset()
    const { clientX: x, clientY: y, timeStamp } = event
    const tip =
      event.currentTarget.querySelector<HTMLElement>("[data-scroll-dock]")
    if (origin && tip && tip.style.visibility !== "hidden") {
      const { left, right, top, bottom } = tip.getBoundingClientRect()
      const edge =
        tip.dataset.scrollDock === COMPARISON_DOCK.Above ? bottom : top
      const progress = (y - origin.y) / (edge - origin.y)
      const previous = approach ?? origin
      const advance = Math.abs(edge - previous.y) - Math.abs(edge - y)
      const dx = x - previous.x
      const distanceX = Math.abs(dx)
      // Integer mouse coordinates can make a diagonal step one pixel wider
      // than its advance, even on the first move toward the list.
      const slack = approach ? DOCK_JITTER_PX : ROUNDING_PX
      const sideways = distanceX > Math.max(0, advance) + slack
      // Rounded diagonal steps can continue a sweep. After a pause to read
      // the selected day, allow a fresh approach from that same point.
      const sweeping =
        timeStamp - origin.timeStamp < SWEEP_IDLE_MS &&
        sweepDirection * dx > 0 &&
        distanceX >= advance
      sweepDirection = sweeping || (approach && sideways) ? Math.sign(dx) : 0
      if (
        !sweeping &&
        !sideways &&
        advance >= -DOCK_JITTER_PX &&
        progress > 0 &&
        progress <= 1 &&
        x >= origin.x + (left - origin.x) * progress - DOCK_JITTER_PX &&
        x <= origin.x + (right - origin.x) * progress + DOCK_JITTER_PX
      ) {
        // Allow one pixel sideways per pixel toward the list. Carry any excess
        // forward so a slow horizontal turn cannot reuse the jitter allowance.
        if (advance > 0) {
          approach = {
            x: previous.x + Math.max(-advance, Math.min(advance, dx)),
            y,
          }
        }
        event.stopPropagation()
        return
      }
    } else sweepDirection = 0
    origin = { x, y, timeStamp }
    approach = undefined
  }
  return { move, reset }
}

/** Wrapping controls keep each account selectable without clipping a paged canvas legend. */
export function BalanceHistoryComparisonChart({
  option,
  entries,
  label,
  bars,
}: {
  option: EChartsOption
  entries: { name: string; archived: boolean; amount?: string }[]
  label: string
  bars: boolean
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>({})
  // ZRender uses pointer events on Edge and mouse events elsewhere. Browsers
  // can emit both for one move, with different coordinate precision.
  const { chart, mouse, pointer } = useMemo(
    () => ({
      chart: { ...option, legend: { show: false, selected } },
      mouse: createDockApproach(),
      pointer: createDockApproach(),
    }),
    [option, selected],
  )
  return (
    <>
      <div className="flex max-h-28 flex-wrap gap-x-3 overflow-y-auto">
        {entries.map(({ name, archived }, index) => (
          <button
            type="button"
            key={name}
            aria-pressed={selected[name] !== false}
            onClick={() =>
              setSelected((current) => ({
                ...current,
                [name]: current[name] === false,
              }))
            }
            className="inline-flex min-h-6 min-w-0 items-center gap-1.5 text-start [overflow-wrap:anywhere] hover:text-foreground aria-[pressed=false]:line-through aria-[pressed=false]:opacity-60"
          >
            <span
              aria-hidden
              style={{ color: chartSeriesColor(index) }}
              className={cn(
                "shrink-0",
                bars ? "h-3 w-4 rounded-xs bg-current" : "size-2 rounded-full",
                !bars && (archived ? "border-2 border-current" : "bg-current"),
                bars &&
                  archived &&
                  "border border-dashed border-foreground opacity-60",
              )}
            />
            {name}
          </button>
        ))}
      </div>
      <div
        className="h-56 w-full min-w-0 sm:h-80"
        role="img"
        onMouseMoveCapture={mouse.move}
        onMouseLeave={mouse.reset}
        onPointerLeave={pointer.reset}
        onPointerMoveCapture={(event) => {
          if (event.pointerType === "mouse") pointer.move(event)
        }}
        aria-label={[
          label,
          ...entries.map(({ name, amount }) =>
            amount ? `${name} ${amount}` : name,
          ),
        ].join(". ")}
      >
        <EChart option={chart} />
      </div>
    </>
  )
}
