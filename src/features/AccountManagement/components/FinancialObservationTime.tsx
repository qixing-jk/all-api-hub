import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

/** Show observation age beside its amount, with exact time on hover, focus or tap. */
export function FinancialObservationTime({
  observedAt,
}: {
  observedAt: number
}) {
  const { t } = useTranslation("account")
  const date = new Date(observedAt)
  if (!Number.isFinite(date.getTime())) return null
  return (
    <DateTime
      value={date}
      mode={TIME_DISPLAY_MODES.Relative}
      label={t("financial.observedAt")}
      className="text-xs font-normal text-muted-foreground"
    />
  )
}
