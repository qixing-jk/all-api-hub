import { Info } from "lucide-react"
import { useTranslation } from "react-i18next"

import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { cn } from "~/lib/utils"

import type { directoryCounts, DirectoryRow } from "./modelDirectory"

type ChannelProps = {
  current: DirectoryRow
  counts: ReturnType<typeof directoryCounts>
  panel?: boolean
}

const SECONDS_PER_HOUR = 3600
const metricLayout =
  "flex flex-wrap items-baseline justify-between gap-x-1 @min-[290px]/stats:justify-start @min-[290px]/stats:gap-x-1.5"

/** Native offers may include unchecked JSON for either optional timing field. */
function positiveSeconds(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined
}

/** Read the selected route without moving the comparison list or its filters. */
export function ChannelInfo({ current, counts, panel }: ChannelProps) {
  const { t, i18n } = useTranslation("modelList")
  const language = i18n.resolvedLanguage ?? i18n.language
  const windowSeconds = positiveSeconds(current.hitDetails?.windowSeconds)
  const computedAtSeconds = positiveSeconds(
    current.hitDetails?.computedAtSeconds,
  )
  const hours = windowSeconds && windowSeconds % SECONDS_PER_HOUR === 0
  const window =
    windowSeconds &&
    new Intl.NumberFormat(language, {
      style: "unit",
      unit: hours ? "hour" : "second",
    }).format(hours ? windowSeconds / SECONDS_PER_HOUR : windowSeconds)
  const timestamp = computedAtSeconds && new Date(computedAtSeconds * 1000)
  const updated =
    timestamp && Number.isFinite(timestamp.getTime()) ? timestamp : undefined
  const fullTime = updated
    ? new Intl.DateTimeFormat(language, {
        dateStyle: "medium",
        timeStyle: "long",
      }).format(updated)
    : undefined
  return (
    <section
      aria-label={t("directory.info")}
      className={cn(
        "@container/stats min-w-0 text-xs tabular-nums",
        "border-t border-border-subtle",
        panel
          ? "pt-2 lg:border-t-0 lg:pt-0"
          : "mt-1 pt-1 @min-[720px]:[--coverage-anchor-width:--spacing(68)]",
      )}
    >
      {panel && (
        <h3
          className="mb-2 hidden truncate font-medium lg:block"
          title={current.scope.label}
        >
          {t("groupQuotes.currentRoute", { group: current.scope.label })}
        </h3>
      )}
      <dl className="grid gap-x-3 gap-y-1 @min-[290px]/stats:grid-cols-2">
        <div className={metricLayout}>
          <dt
            className="text-muted-foreground"
            title={t("displayFacts.medianTtft")}
          >
            {t("directory.ttft")}
          </dt>
          <dd className="font-medium">{current.latency ?? "—"}</dd>
        </div>
        <div className={metricLayout}>
          <dt className="text-muted-foreground">
            {t("displayFacts.cacheHitRate")}
          </dt>
          <dd className="font-medium">{current.hit ?? "—"}</dd>
        </div>
      </dl>
      <div className="mt-0.5 flex flex-wrap items-center justify-between gap-x-1 text-muted-foreground">
        <span>
          {window && <span title={t("directory.window")}>{window}</span>}
          {window && updated ? " · " : null}
          {updated && (
            <time
              dateTime={updated.toISOString()}
              title={fullTime}
              aria-label={fullTime}
            >
              {t("directory.updated")}{" "}
              {new Intl.DateTimeFormat(language, { timeStyle: "short" }).format(
                updated,
              )}
            </time>
          )}
        </span>
        <Coverage counts={counts} />
      </div>
    </section>
  )
}

/** The four segments are mutually exclusive, even when both metrics exist. */
function Coverage({ counts }: { counts: ChannelProps["counts"] }) {
  const { t } = useTranslation("modelList")
  const { has, all, both, hit, latency, none } = counts
  const segments = [
    { label: t("directory.both"), value: both, color: "bg-success" },
    {
      label: t("directory.onlyLatency"),
      value: latency - both,
      color: "bg-primary",
    },
    { label: t("directory.onlyHit"), value: hit - both, color: "bg-warning" },
    { label: t("directory.none"), value: none, color: "bg-border-strong" },
  ]
  const label = t("directory.coverage") + " " + has + "/" + all
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="relative inline-flex min-h-6 cursor-pointer items-center gap-1 underline decoration-dotted underline-offset-4 hover:text-link"
        >
          {label}
          <Info aria-hidden className="size-3" />
          {/* In the split card, extend the anchor to the popover width so
              end alignment starts at the button and clears the sidebar. */}
          <PopoverAnchor asChild>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 start-0 w-[var(--coverage-anchor-width,100%)]"
            />
          </PopoverAnchor>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        aria-label={label}
        className="w-68 max-w-[calc(100vw-2rem)] space-y-2 p-[calc(--spacing(3)-1px)] text-xs shadow-lg"
      >
        <div className="font-medium">{label}</div>
        <div aria-hidden className="flex h-1.5 overflow-hidden rounded-full">
          {segments.map(({ label, value, color }) => (
            <span key={label} className={color} style={{ flex: value }} />
          ))}
        </div>
        <ul className="grid grid-cols-2 gap-1 tabular-nums">
          {segments.map(({ label, value, color }) => (
            <li key={label} className="flex items-center gap-1">
              <span
                aria-hidden
                className={cn("size-2 shrink-0 rounded-full", color)}
              />
              {label} {value}
            </li>
          ))}
        </ul>
        <p className="text-muted-foreground">{t("directory.missing")}</p>
      </PopoverContent>
    </Popover>
  )
}
