import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { ACCOUNT_KEY_STATUS_FILTERS } from "~/features/KeyManagement/constants"
import type { AccountKeyResourceStatus } from "~/services/apiAdapters/contracts/accountKeyResource"

export type KeyStatusCounts = Record<
  | (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS]
  | AccountKeyResourceStatus,
  number
>

/** Search-matched inventory counts that also select the visible key status. */
export function KeyInventoryFilters({
  counts,
  countsComplete,
  value,
  onChange,
  disabled,
}: {
  counts: KeyStatusCounts
  countsComplete: boolean
  value: (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS]
  disabled: boolean
  onChange: (
    value: (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS],
  ) => void
}) {
  const { t } = useTranslation("keyManagement")
  const options: readonly [
    (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS],
    string,
  ][] = [
    [ACCOUNT_KEY_STATUS_FILTERS.All, t("native.status.all")],
    [ACCOUNT_KEY_STATUS_FILTERS.Enabled, t("native.status.enabled")],
    [ACCOUNT_KEY_STATUS_FILTERS.Disabled, t("native.status.disabled")],
    [ACCOUNT_KEY_STATUS_FILTERS.Expired, t("native.status.expired")],
    [ACCOUNT_KEY_STATUS_FILTERS.Unknown, t("native.status.unknown")],
  ] as const

  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-density-2 gap-y-density-2"
      role="group"
      aria-label={t("native.statusFilter.label")}
      data-testid="key-management-status-chips"
    >
      {options.map(([status, label]) => (
        <Button
          key={status}
          type="button"
          size="sm"
          variant="outline"
          className="rounded-full shadow-none aria-pressed:border-primary-soft-border aria-pressed:bg-primary-soft aria-pressed:text-primary-soft-foreground"
          disabled={disabled}
          aria-pressed={value === status}
          aria-label={countsComplete ? `${label} ${counts[status]}` : label}
          onClick={() => onChange(status)}
        >
          {label}{" "}
          {countsComplete ? (
            <span className="tabular-nums">{counts[status]}</span>
          ) : null}
        </Button>
      ))}
    </div>
  )
}
