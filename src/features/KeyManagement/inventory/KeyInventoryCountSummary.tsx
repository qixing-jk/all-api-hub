import { useTranslation } from "react-i18next"

import type { KeyManagementAggregateCounts } from "~/features/KeyManagement/types"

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
