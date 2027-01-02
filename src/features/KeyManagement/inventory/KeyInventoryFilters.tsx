import type { TFunction } from "i18next"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { ACCOUNT_KEY_STATUS_FILTERS } from "~/features/KeyManagement/constants"
import type { AccountKeyResourceStatus } from "~/services/apiAdapters/contracts/accountKeyResource"

export type KeyStatusCounts = Record<
  | (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS]
  | AccountKeyResourceStatus,
  number
>

export type KeyInventoryStatus =
  (typeof ACCOUNT_KEY_STATUS_FILTERS)[keyof typeof ACCOUNT_KEY_STATUS_FILTERS]

/** Returns the translated status options shared by the chips and empty-state labels. */
export function getKeyInventoryStatusOptions(t: TFunction) {
  return [
    {
      value: ACCOUNT_KEY_STATUS_FILTERS.All,
      label: t("keyManagement:native.status.all"),
    },
    {
      value: ACCOUNT_KEY_STATUS_FILTERS.Enabled,
      label: t("keyManagement:native.status.enabled"),
    },
    {
      value: ACCOUNT_KEY_STATUS_FILTERS.Disabled,
      label: t("keyManagement:native.status.disabled"),
    },
    {
      value: ACCOUNT_KEY_STATUS_FILTERS.Expired,
      label: t("keyManagement:native.status.expired"),
    },
    {
      value: ACCOUNT_KEY_STATUS_FILTERS.Unknown,
      label: t("keyManagement:native.status.unknown"),
    },
  ] as const
}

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
  value: KeyInventoryStatus
  disabled: boolean
  onChange: (value: KeyInventoryStatus) => void
}) {
  const { t } = useTranslation("keyManagement")
  const options = getKeyInventoryStatusOptions(t)

  return (
    <div
      className="flex min-w-0 flex-wrap items-center gap-x-density-2 gap-y-density-2"
      role="group"
      aria-label={t("native.statusFilter.label")}
      data-testid="key-management-status-chips"
    >
      {options.map(({ value: status, label }) => (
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
