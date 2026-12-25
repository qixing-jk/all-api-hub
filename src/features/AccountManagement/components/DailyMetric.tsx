import { useTranslation } from "react-i18next"

/** Let the tallest wrapped label set the value baseline for both cashflow columns. */
export const DAILY_METRIC_LAYOUT =
  "grid min-w-0 grid-rows-[auto_1fr] gap-y-0.5 wrap-anywhere supports-[grid-template-rows:subgrid]:row-span-2 supports-[grid-template-rows:subgrid]:grid-rows-subgrid"

/** Links each incomplete value to the single visible daily coverage note. */
export function PartialDailyMarker() {
  const { t } = useTranslation("account")
  const label = t("todayMetricAvailability.partial")
  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className="ml-0.5 text-xs font-semibold text-muted-foreground"
    >
      *
    </span>
  )
}
