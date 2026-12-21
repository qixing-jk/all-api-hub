import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { cn } from "~/lib/utils"
import { parseDayKey } from "~/utils/core/dayKey"

import {
  clockText,
  DAYS_PER_WEEK,
  MINUTES_PER_DAY,
  MINUTES_PER_HOUR,
  MS_PER_MINUTE,
  priceClock,
  priceInstant,
  weekDate,
} from "./priceClock"
import type { PriceSlot, projectPriceSchedule } from "./priceSchedule"

type Clock = ReturnType<typeof priceClock>
type Timeline = NonNullable<ReturnType<typeof projectPriceSchedule>>["time"]
const PreviewContext = createContext<{
  at: Date
  invalidTime: boolean
  preview: boolean
  select: (clock: Clock) => void
} | null>(null)

/** Read the list clock without subscribing to the price comparison form. */
export function usePricePreview() {
  return useContext(PreviewContext)
}

const TOUCH_POINTER = "touch"
const MIN_DRAG_PX = 5
const SNAP_MINUTES = 5
const LAST_MINUTE = MINUTES_PER_DAY - 1
const MINUTES_PER_PERCENT = MINUTES_PER_DAY / 100
const WARNING_PRICE_RANK = 3

/** Format date-only keys in UTC to keep the weekday independent of the device zone. */
function weekdayFormatter(language: string) {
  return new Intl.DateTimeFormat(language, {
    weekday: "short",
    timeZone: "UTC",
  })
}

/** Capture horizontal drags and let a touch scroll cancel before committing a tap. */
function trackEvents(
  origin: RefObject<{ x: number; y: number } | null>,
  onChange: (position: number) => void,
) {
  const update = (event: PointerEvent<HTMLElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    onChange(Math.max(0, Math.min(1, (event.clientX - left) / width)))
  }
  return {
    // Chromium 114–116 resolves Tailwind's composite touch-pan-y to auto.
    style: { touchAction: "pan-y" as const },
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (!event.isPrimary || event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      if (event.pointerType === TOUCH_POINTER) {
        origin.current = { x: event.clientX, y: event.clientY }
      } else update(event)
    },
    onPointerUp(event: PointerEvent<HTMLElement>) {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) update(event)
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
      // Chromium can send a move before pan-y cancels a scrolling touch.
      if (event.pointerType === TOUCH_POINTER && origin.current) {
        const dx = Math.abs(event.clientX - origin.current.x)
        const dy = Math.abs(event.clientY - origin.current.y)
        if (dx < MIN_DRAG_PX || dx <= dy) return
        origin.current = null
      }
      update(event)
    },
  }
}

const steps: Record<string, number> = {
  ArrowLeft: -1,
  ArrowDown: -1,
  ArrowRight: 1,
  ArrowUp: 1,
  PageUp: MINUTES_PER_HOUR,
  PageDown: -MINUTES_PER_HOUR,
  Home: -MINUTES_PER_DAY,
  End: MINUTES_PER_DAY,
}
const control =
  "min-h-7 min-w-0 max-w-full rounded-md border border-border bg-card px-1.5 text-xs text-foreground"

/** Rank the whole visible week on one scale so each color keeps its meaning. */
function priceSegments(slots?: PriceSlot[], days?: Map<string, PriceSlot[]>) {
  const all = days ? [...days.values()].flat() : (slots ?? [])
  const slotPrice = (rules: PriceSlot["rules"]) =>
    rules[0]?.rates.input?.amount ?? rules[0]?.rates.request?.amount
  const prices = [
    ...new Set(
      all.map((s) => slotPrice(s.rules)).filter((n) => n !== undefined),
    ),
  ].sort((a, b) => a - b)
  return (schedule?: PriceSlot[]) =>
    schedule?.map(({ start, end, rules }) => {
      const rank = prices.indexOf(slotPrice(rules) ?? -1)
      return (
        <span
          key={start}
          style={{ width: (end - start) / MINUTES_PER_PERCENT + "%" }}
          className={cn(
            "first:rounded-s-full last:rounded-e-full",
            !rules.length
              ? "bg-[repeating-linear-gradient(120deg,currentColor_0_1px,transparent_1px_4px)] text-muted-foreground"
              : rank < 0 || prices.length === 1
                ? "bg-primary/40"
                : rank === 0
                  ? "bg-success"
                  : rank >= WARNING_PRICE_RANK
                    ? "bg-warning"
                    : rank === prices.length - 1
                      ? "bg-primary"
                      : "bg-primary/40",
          )}
        />
      )
    })
}

/** Both scales use wall time. A horizontal drag never rewrites the pricing scenario. */
function TimeScale({
  clock,
  slots,
  days,
  weekly = true,
}: {
  clock: Clock
  slots?: PriceSlot[]
  days?: Map<string, PriceSlot[]>
  weekly?: boolean
}) {
  const { t, i18n } = useTranslation("modelList")
  const state = usePricePreview()
  const origin = useRef<{ x: number; y: number } | null>(null)
  if (!state) return null
  const { date, minute } = clock
  const setMinute = (value: number) =>
    state.select({
      ...clock,
      minute: Math.max(0, Math.min(LAST_MINUTE, value)),
    })
  const setDay = (i: number) =>
    state.select({ ...clock, date: weekDate(date, i) })
  const weekday = weekdayFormatter(i18n.language)
  const segments = priceSegments(slots, days)
  return (
    <>
      {weekly && (
        <div
          className="grid grid-cols-7 gap-0.5 select-none"
          {...trackEvents(origin, (value) =>
            setDay(
              Math.min(DAYS_PER_WEEK - 1, Math.floor(value * DAYS_PER_WEEK)),
            ),
          )}
        >
          {Array.from({ length: DAYS_PER_WEEK }, (_, index) => {
            const key = weekDate(date, index)
            return (
              <button
                key={index}
                type="button"
                aria-pressed={date === key}
                className={cn(
                  "min-h-7 min-w-0 cursor-pointer rounded-md bg-muted/60 text-xs wrap-anywhere hover:bg-primary-soft",
                  days
                    ? "aria-pressed:bg-primary-soft aria-pressed:text-link aria-pressed:ring-1 aria-pressed:ring-primary"
                    : "aria-pressed:bg-primary aria-pressed:text-primary-foreground",
                )}
                onClick={(event) => {
                  if (event.detail === 0) setDay(index)
                }}
              >
                {weekday.format(new Date(key))}
                {days && (
                  <span
                    aria-hidden="true"
                    className="mx-1 mb-1 flex h-1 rounded-full ring-1 ring-card"
                  >
                    {segments(days.get(key))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      )}
      {slots?.length !== 1 && (
        <div
          role="slider"
          tabIndex={0}
          aria-label={t("pricePreview.time")}
          aria-valuemin={0}
          aria-valuemax={LAST_MINUTE}
          aria-valuenow={minute}
          aria-valuetext={clockText(minute) + " " + clock.timeZone}
          className="mx-2 cursor-ew-resize rounded-sm pt-2 outline-offset-2 select-none focus-visible:outline-2 focus-visible:outline-ring"
          {...trackEvents(origin, (value) =>
            setMinute(
              Math.round(value * (MINUTES_PER_DAY / SNAP_MINUTES)) *
                SNAP_MINUTES,
            ),
          )}
          onKeyDown={(event) => {
            const step = steps[event.key]
            if (step !== undefined) {
              event.preventDefault()
              setMinute(minute + step)
            }
          }}
        >
          <div className="relative flex h-2.5 overflow-visible rounded-full bg-primary/20">
            {segments(slots)}
            <span
              className="absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary shadow-sm ring-1 ring-primary"
              style={{ left: minute / MINUTES_PER_PERCENT + "%" }}
            />
          </div>
          <div
            aria-hidden="true"
            className="mt-1 flex justify-between text-xs text-muted-foreground tabular-nums"
          >
            {["00", "06", "12", "18", "24"].map((hour) => (
              <span key={hour}>{hour}</span>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

/** Show a schedule in its own zone while sharing the selected instant with the list. */
export function CardPriceTime({ time }: { time: NonNullable<Timeline> }) {
  const { t } = useTranslation("modelList")
  const state = usePricePreview()
  const { clock, weekly, slots, active, scoped } = time
  const label = (slot: PriceSlot) =>
    clockText(slot.start) + "–" + clockText(slot.end)
  return (
    <div className="space-y-density-1.5 min-w-0 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <strong
          className={cn(
            "tabular-nums",
            state?.preview ? "text-warning-text" : "text-foreground",
          )}
        >
          {state?.preview ? t("pricePreview.preview") : t("pricePreview.now")} ·{" "}
          {clockText(clock.minute)}
        </strong>
        <span className="text-muted-foreground">{clock.timeZone}</span>
        {state && scoped && slots.length > 1 ? (
          <select
            className={cn(control, "ms-auto")}
            aria-label={t("pricePreview.period")}
            value={active.start}
            onChange={(e) =>
              state.select({ ...clock, minute: Number(e.target.value) })
            }
          >
            {slots.map((slot) => (
              <option key={slot.start} value={slot.start}>
                {label(slot)}
              </option>
            ))}
          </select>
        ) : (
          <span className="ms-auto tabular-nums">{label(active)}</span>
        )}
      </div>
      <TimeScale clock={clock} slots={slots} weekly={weekly} days={time.days} />
      {!active.rules.length && (
        <p className="text-warning-text">
          {t("pricePreview.gap")}{" "}
          {time.next && (
            <span>
              {t("pricePreview.next")} · {time.next.date}{" "}
              {clockText(time.next.minute)}
            </span>
          )}
        </p>
      )}
    </div>
  )
}

const shortcuts = [30, 510, 870, 1230] as const
const presets = [
  [2, 195],
  [2, 870],
  [4, 1230],
  [5, 600],
  [6, 120],
] as const

/** Offer precise wall-clock inputs, shortcuts and a way back to live time. */
function PreviewControls({
  timeZone,
  sticky,
  reset,
}: {
  timeZone: string
  sticky: boolean
  reset: () => void
}) {
  const { t, i18n } = useTranslation("modelList")
  const state = usePricePreview()!
  const clock = priceClock(state.at, timeZone)
  const { minute, date } = clock
  const weekday = weekdayFormatter(i18n.language)
  return (
    <section
      aria-label={t("pricePreview.title")}
      className={cn(
        "@container mb-density-3 min-w-0 space-y-density-1 border-y border-border-subtle bg-card px-4 py-density-2 text-xs shadow-sm",
        sticky &&
          "lg:sticky lg:top-[calc(var(--options-header-height)+var(--model-toolbar-height,0px))] lg:z-10",
      )}
    >
      <div className="grid grid-cols-2 items-center gap-1.5 @min-[36rem]:flex @min-[36rem]:flex-wrap">
        <div className="col-span-full flex flex-wrap items-center gap-1 @min-[36rem]:contents">
          <strong
            className={cn(
              "me-auto wrap-anywhere tabular-nums",
              state.preview && "text-warning-text",
            )}
          >
            {state.preview ? t("pricePreview.preview") : t("pricePreview.now")}{" "}
            · {weekday.format(new Date(date))} {clockText(minute)} · {timeZone}
          </strong>
          <Button
            className="@min-[36rem]:order-last"
            type="button"
            variant="outline"
            size="xs"
            onClick={reset}
            disabled={!state.preview}
          >
            {t("pricePreview.restore")}
          </Button>
        </div>
        <input
          type="date"
          aria-label={t("pricePreview.date")}
          className={control}
          value={date}
          onChange={(e) => {
            if (parseDayKey(e.target.value))
              state.select({ ...clock, date: e.target.value })
          }}
        />
        <input
          type="time"
          aria-label={t("pricePreview.time")}
          className={control}
          value={clockText(minute)}
          onChange={(e) => {
            if (e.target.value)
              state.select({
                ...clock,
                minute: e.target.valueAsNumber / MS_PER_MINUTE,
              })
          }}
        />
      </div>
      <div className="grid items-center gap-1.5 @min-[50rem]:grid-cols-[1fr_auto]">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          {shortcuts.map((value) => (
            <button
              type="button"
              key={value}
              className="min-h-7 cursor-pointer rounded-md bg-muted/60 px-1.5 tabular-nums hover:bg-primary-soft aria-pressed:text-link"
              aria-pressed={value === minute}
              onClick={() => state.select({ ...clock, minute: value })}
            >
              {clockText(value)}
            </button>
          ))}
          <select
            aria-label={t("pricePreview.presets")}
            className={cn(control, "@max-[36rem]:w-20 @max-[36rem]:grow")}
            value=""
            onChange={(e) => {
              const preset = presets[Number(e.target.value)]
              if (preset)
                state.select({
                  ...clock,
                  date: weekDate(date, preset[0]),
                  minute: preset[1],
                })
            }}
          >
            <option value="" disabled>
              {t("pricePreview.presets")}
            </option>
            {presets.map(([index, value], i) => (
              <option key={i} value={i}>
                {weekday.format(new Date(weekDate(date, index)))}{" "}
                {clockText(value)}
              </option>
            ))}
          </select>
        </div>
        {state.invalidTime ? (
          <p role="alert" className="text-warning-text">
            {t("pricePreview.invalidTime")}
          </p>
        ) : (
          <p className="text-muted-foreground">{t("pricePreview.hint")}</p>
        )}
      </div>
      <TimeScale clock={clock} />
    </section>
  )
}

/** A list owns one transient instant. The comparison form and stored account are independent. */
export function PricePreview({
  children,
  sticky = false,
  timeZone,
}: {
  children: ReactNode
  sticky?: boolean
  timeZone?: string
}) {
  const [invalidTime, setInvalidTime] = useState(false)
  const [selected, setSelected] = useState<Date>()
  const [now, setNow] = useState(() => (timeZone ? new Date() : undefined))
  // Filtering can remove all schedules without unmounting the list.
  const live = !!timeZone && !selected
  if (live !== !!now) setNow(live ? new Date() : undefined)
  useEffect(() => {
    if (!now) return
    const timer = setTimeout(
      () => setNow(new Date()),
      MS_PER_MINUTE - (Date.now() % MS_PER_MINUTE),
    )
    return () => clearTimeout(timer)
  }, [now])
  const at = selected ?? now
  return (
    <PreviewContext.Provider
      value={
        timeZone && at
          ? {
              at,
              preview: !!selected,
              invalidTime,
              select: (clock) => {
                const instant = priceInstant(clock)
                setInvalidTime(!instant)
                if (instant) setSelected(instant)
              },
            }
          : null
      }
    >
      {timeZone && (
        <PreviewControls
          sticky={sticky}
          timeZone={timeZone}
          reset={() => {
            setInvalidTime(false)
            setSelected(undefined)
          }}
        />
      )}
      {children}
    </PreviewContext.Provider>
  )
}
