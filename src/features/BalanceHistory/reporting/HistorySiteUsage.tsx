import { useState } from "react"
import { useTranslation } from "react-i18next"

import { SegmentedControl } from "~/components/SegmentedControl"
import { Button, Input } from "~/components/ui"
import { compareDecimal } from "~/services/amounts/decimal"

import type { useBalanceHistoryViewModel } from "../workspace/useBalanceHistoryViewModel"

const USAGE_MODES = { All: "all", Active: "active", Zero: "zero" } as const
type UsageMode = (typeof USAGE_MODES)[keyof typeof USAGE_MODES]

/** Keep observed site readings separate from recorded billing-day totals. */
export function HistorySiteUsage({
  entries,
  days,
}: {
  entries: ReturnType<typeof useBalanceHistoryViewModel>["nativeActivity"]
  days: number
}) {
  const { t, i18n } = useTranslation("balanceHistory")
  const [query, setQuery] = useState("")
  const [mode, setMode] = useState<UsageMode>(USAGE_MODES.All)
  const [expanded, setExpanded] = useState(false)
  const term = query.trim().toLocaleLowerCase()
  const active: typeof entries = []
  const zeros: typeof entries = []
  for (const entry of entries) {
    if (!entry.accountLabel?.toLocaleLowerCase().includes(term)) continue
    const group = compareDecimal(entry.value, "0") === 0 ? zeros : active
    group.push(entry)
  }
  active.sort((a, b) =>
    a.currencyCode === b.currencyCode && a.unit === b.unit
      ? compareDecimal(b.value, a.value)
      : a.unit.localeCompare(b.unit),
  )
  const canToggle = mode === USAGE_MODES.All && !query && zeros.length > 0
  const visible =
    mode === USAGE_MODES.Zero
      ? zeros
      : mode === USAGE_MODES.Active || (canToggle && !expanded)
        ? active
        : [...active, ...zeros]
  return (
    <div className="space-y-density-3">
      <Input
        type="search"
        value={query}
        aria-label={t("filters.searchAccounts")}
        placeholder={t("filters.searchAccounts")}
        onChange={(e) => setQuery(e.target.value)}
      />
      <SegmentedControl
        layout="fit"
        size="sm"
        aria-label={t("optionsOverview:usage.siteDay")}
        value={mode}
        onValueChange={setMode}
        options={[
          { value: USAGE_MODES.All, label: t("dashboard.all") },
          {
            value: USAGE_MODES.Active,
            label: t("dashboard.active") + " · " + active.length,
          },
          {
            value: USAGE_MODES.Zero,
            label: t("dashboard.zero") + " · " + zeros.length,
          },
        ]}
      />
      <ul className="divide-y divide-border">
        {visible.map((entry) => (
          <li key={entry.key} className="py-density-3">
            <div className="flex flex-wrap justify-between gap-2 font-medium">
              <span>{entry.accountLabel}</span>
              <span className="tabular-nums">{entry.amount}</span>
            </div>
            <p className="text-xs text-muted-foreground">
              {entry.latestReading
                ? t("dashboard.noBillingDay")
                : t("native.activityCoverage", {
                    covered: entry.recordedDays.length,
                    total: days,
                  })}{" "}
              ·{" "}
              {entry.observedAt !== undefined &&
                new Date(entry.observedAt).toLocaleString(i18n.language)}
            </p>
          </li>
        ))}
      </ul>
      {canToggle ? (
        <Button
          variant="link"
          size="sm"
          className="px-0"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {t("dashboard.zero")} · {zeros.length} {expanded ? "−" : "+"}
        </Button>
      ) : (
        !visible.length && <p>{t("filters.noResults")}</p>
      )}
    </div>
  )
}
