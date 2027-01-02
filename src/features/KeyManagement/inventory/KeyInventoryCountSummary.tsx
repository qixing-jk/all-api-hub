import { useTranslation } from "react-i18next"

import type { KeyManagementAggregateCounts } from "~/features/KeyManagement/types"

/** Compact account counts keep unknown inventory separate from complete totals. */
export function KeyInventoryInlineCountSummary({
  counts,
  searching,
  native,
}: {
  counts: KeyManagementAggregateCounts
  searching: boolean
  native: boolean
}) {
  const { t } = useTranslation("keyManagement")
  if (native && !searching) return null

  const parts: string[] = []
  if (counts.total !== null) {
    parts.push(
      searching && !native
        ? t("filteredCountSummary", {
            showing: counts.knownShowing,
            total: counts.total,
            count: counts.total,
          })
        : t("copyKeyDialog.totalKeys", { count: counts.total }),
    )
  } else if (searching && !native) {
    parts.push(t("showingCount", { count: counts.knownShowing }))
  } else if (counts.knownTotal > 0) {
    parts.push(t("knownTotalKeys", { count: counts.knownTotal }))
  }
  if (!native && counts.enabled !== null) {
    parts.push(t("enabledCount", { count: counts.enabled }))
  }

  return parts.length ? (
    <span className="text-sm text-muted-foreground">{parts.join(" · ")}</span>
  ) : null
}

/** Displays inventory totals beside the filters that affect the result count. */
export function KeyInventoryCountSummary({
  counts,
}: {
  counts: KeyManagementAggregateCounts
}) {
  const { t } = useTranslation("keyManagement")

  return (
    <div
      className="mb-density-4 flex flex-wrap items-center gap-x-6 gap-y-density-2 text-sm text-muted-foreground"
      data-testid="key-management-inventory-counts"
    >
      {counts.total !== null ? (
        <span>{t("totalKeys", { count: counts.total })}</span>
      ) : counts.knownTotal > 0 ? (
        <span>{t("knownTotalKeys", { count: counts.knownTotal })}</span>
      ) : null}
      {counts.enabled !== null ? (
        <span>{t("enabledCount", { count: counts.enabled })}</span>
      ) : null}
      <span>
        {t("showingCount", { count: counts.showing ?? counts.knownShowing })}
      </span>
    </div>
  )
}
