import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { VerificationStatusBadge } from "~/features/Verification/api/VerificationStatusBadge"
import {
  API_VERIFICATION_HISTORY_STATUSES,
  getVerificationSummaryLatencyMs,
  type ApiVerificationHistorySummary,
} from "~/services/verification/verificationResultHistory"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

export type VerificationHistorySummaryProps = {
  summary?: ApiVerificationHistorySummary | null
  className?: string
  badgeClassName?: string
  hideTimestamp?: boolean
}

/**
 * Compact verification history summary that avoids repeating equivalent
 * "last verified / unverified" copy next to the status badge.
 * Formats relative time (e.g. "5 minutes ago") with absolute time in tooltip.
 */
export function VerificationHistorySummary({
  summary,
  className,
  badgeClassName,
  hideTimestamp = false,
}: VerificationHistorySummaryProps) {
  const { t } = useTranslation("aiApiVerification")
  const latencyMs = getVerificationSummaryLatencyMs(summary)
  const date = summary?.verifiedAt ? new Date(summary.verifiedAt) : undefined

  return (
    <div
      className={
        className ??
        "flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1-5 sm:gap-x-2 sm:gap-y-density-2"
      }
    >
      <span
        className={hideTimestamp ? "text-xs text-muted-foreground" : "sr-only"}
      >
        {t("verifyDialog.history.lastVerified")}
      </span>
      <VerificationStatusBadge
        className={badgeClassName}
        status={summary?.status ?? API_VERIFICATION_HISTORY_STATUSES.Unverified}
        latencyMs={latencyMs}
      />
      {!hideTimestamp && date ? (
        <span className="inline-flex min-w-0 items-center gap-x-1.5 gap-y-density-1-5">
          <span
            aria-hidden="true"
            className="h-1 w-1 shrink-0 rounded-full bg-surface-strong"
          />
          <DateTime
            value={date}
            mode={TIME_DISPLAY_MODES.Relative}
            className="truncate text-2xs text-muted-foreground sm:text-xs"
          />
        </span>
      ) : null}
    </div>
  )
}
