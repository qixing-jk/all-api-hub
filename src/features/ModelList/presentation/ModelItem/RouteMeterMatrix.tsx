import type { TFunction } from "i18next"
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowUpFromLine,
  CodeXml,
  FileText,
  HardDriveDownload,
  HardDriveUpload,
  Image,
  Search,
  Ticket,
  Video,
  Volume2,
  type LucideIcon,
} from "lucide-react"
import type { ReactNode } from "react"

import { HelpHintIcon } from "~/components/icons/productIcons"
import { cn } from "~/lib/utils"
import { PRICING_METERS as METER } from "~/services/modelPricing/pricingConstants"
import type { PriceMeter } from "~/services/modelPricing/pricingPlan"

import type { RouteComparison } from "./modelRouteComparison"
import { RoutePreview } from "./RoutePreview"

const icons: Partial<Record<PriceMeter, LucideIcon>> = {
  [METER.INPUT]: ArrowDownToLine,
  [METER.OUTPUT]: ArrowUpFromLine,
  [METER.CACHE_READ]: HardDriveDownload,
  [METER.CACHE_WRITE]: HardDriveUpload,
  [METER.REQUEST]: Ticket,
  [METER.IMAGE_INPUT]: Image,
  [METER.IMAGE_OUTPUT]: Image,
  [METER.AUDIO_INPUT]: Volume2,
  [METER.AUDIO_OUTPUT]: Volume2,
  [METER.VIDEO_OUTPUT]: Video,
  [METER.SEARCH]: Search,
  [METER.CODE_EXECUTION]: CodeXml,
  [METER.PAGES]: FileText,
}

type Columns = RouteComparison["columns"]
type Props = { columns: Columns; t: TFunction<"modelList"> }
const PAIR_SIZE = 2
const MAX_ICON_COLUMNS = 4

// Keep all tracks in the same row at the same container breakpoint.
const pairLayout = {
  grid: "@min-[282px]:grid",
  row: "@min-[282px]:grid-cols-subgrid @min-[282px]:not-supports-[grid-template-columns:subgrid]:grid-cols-[minmax(0,1fr)_auto_min(38cqw,12rem)]",
  facts: "@max-[282px]:row-start-3",
  cells:
    "@min-[282px]:col-span-1 @min-[282px]:col-start-2 @min-[282px]:row-start-1 @min-[282px]:ps-0",
  status: "@min-[282px]:col-start-3",
}
const wideLayout: typeof pairLayout = {
  grid: "@min-[360px]:grid",
  row: "@min-[360px]:grid-cols-subgrid @min-[360px]:not-supports-[grid-template-columns:subgrid]:grid-cols-[minmax(0,1fr)_auto_min(38cqw,12rem)]",
  facts: "@max-[360px]:row-start-3",
  cells:
    "@min-[360px]:col-span-1 @min-[360px]:col-start-2 @min-[360px]:row-start-1 @min-[360px]:ps-0",
  status: "@min-[360px]:col-start-3",
}

/** Only assign icon slots when each column can be identified unambiguously. */
export function getMeterMatrix(columns: Columns) {
  if (columns.length < PAIR_SIZE || columns.length > MAX_ICON_COLUMNS) return
  const symbols = new Set<LucideIcon>()
  const cells: (Columns[number] & { Icon: LucideIcon })[] = []
  for (const column of columns) {
    const Icon = icons[column.meter]
    if (!Icon || symbols.has(Icon)) return
    symbols.add(Icon)
    cells.push({ ...column, Icon })
  }
  return {
    cells,
    layout: columns.length === PAIR_SIZE ? pairLayout : wideLayout,
  }
}

type MatrixProps = {
  matrix: NonNullable<ReturnType<typeof getMeterMatrix>>
  t: Props["t"]
}

/** Explain only the columns visible in this card. */
export function RouteMeterLegend({ matrix, t }: MatrixProps) {
  return (
    <MeterHint
      label={t("modelList:groupQuotes.meterLegend")}
      className="gap-0.5 p-1 text-success-text"
      content={
        <div className="w-56 max-w-full space-y-2">
          <p className="flex items-center gap-1 font-semibold text-success-text">
            <ArrowDown className="size-4" aria-hidden="true" />
            {t("modelList:groupQuotes.meterLegend")}
          </p>
          <ul className="space-y-1">
            {matrix.cells.map(({ meter, label, Icon }) => {
              return (
                <li key={meter} className="flex items-center gap-2">
                  <Icon
                    className="size-4 text-success-text"
                    aria-hidden="true"
                  />
                  {label}
                </li>
              )
            })}
          </ul>
          <p className="text-muted-foreground">
            {t("modelList:groupQuotes.meterLegendHint")}
          </p>
        </div>
      }
    >
      <ArrowDown className="size-3" aria-hidden="true" />
      <HelpHintIcon
        className="size-4 text-muted-foreground"
        aria-hidden="true"
      />
    </MeterHint>
  )
}

/** Shared pictograms and long meter sets need explicit names. */
export function RouteMeterSummary({ columns, id, t }: Props & { id: string }) {
  const wins = columns.filter((column) => column.winner === id)
  if (!wins.length) return null
  const label = t("modelList:groupQuotes.lowestByMeter", {
    meter: wins.map(({ label }) => label).join(" · "),
    lowest: t("modelList:groupQuotes.lowest"),
  })
  return (
    <MeterHint
      label={label}
      className="max-w-full gap-1 bg-success-soft px-1.5 py-0.5 text-success-text"
      content={
        <>
          <p className="font-semibold text-success-text">
            {t("modelList:groupQuotes.lowest")}
          </p>
          {wins.map(({ meter, label }) => (
            <p key={meter}>{label}</p>
          ))}
        </>
      }
    >
      <ArrowDown aria-hidden="true" className="size-3 shrink-0" />
      {wins[0]?.label}
      {wins.length > 1 && <span>+{wins.length - 1}</span>}
    </MeterHint>
  )
}

/** Use a compact centered popup for the legend and individual meter prices. */
function MeterHint({
  label,
  className,
  children,
  content,
}: {
  label: string
  className: string
  children: ReactNode
  content: ReactNode
}) {
  return (
    <RoutePreview
      label={label}
      align="center"
      contentClassName="w-max max-w-[calc(100vw-2rem)] p-2 text-xs wrap-anywhere"
      className={cn(
        "relative inline-flex cursor-pointer items-center justify-center rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        className,
      )}
      trigger={children}
    >
      {content}
    </RoutePreview>
  )
}

/** Every cell is a sibling of the selection button, including dimmed prices. */
export function RouteMeterMatrix({
  matrix,
  t,
  id,
  entries,
  className,
}: MatrixProps & {
  className?: string
  id: string
  entries: { key: string; value: string }[]
}) {
  return (
    <div
      className={
        className ??
        cn(
          "col-span-full row-start-2 flex items-center gap-0.5 ps-5.5 @min-[620px]:col-start-3",
          matrix.layout.cells,
        )
      }
    >
      {matrix.cells.map(({ meter, label, winner, Icon }) => {
        const amount = entries.find((entry) => entry.key === meter)?.value
        const lit = winner === id
        const state = lit
          ? t("modelList:groupQuotes.lowestByMeter", {
              meter: label,
              lowest: t("modelList:groupQuotes.lowest"),
            })
          : t("modelList:groupQuotes.notLowest", { meter: label })
        return amount ? (
          <MeterHint
            key={meter}
            label={state}
            className={cn(
              "size-6 border",
              lit
                ? "border-success-border bg-success-soft text-success-text"
                : "border-transparent text-muted-foreground",
            )}
            content={
              <>
                <p className="font-semibold">{state}</p>
                <p className="tabular-nums">{amount}</p>
              </>
            }
          >
            <Icon
              aria-hidden="true"
              className={cn("size-3.5", !lit && "opacity-25")}
              strokeWidth={lit ? 2.2 : 1.8}
            />
          </MeterHint>
        ) : (
          <span
            key={meter}
            role="img"
            aria-label={t("modelList:groupQuotes.notComparable", {
              meter: label,
            })}
            className="w-6 text-center text-muted-foreground"
          >
            ·
          </span>
        )
      })}
    </div>
  )
}
