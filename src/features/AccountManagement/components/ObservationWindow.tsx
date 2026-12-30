import { Clock3 } from "lucide-react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import type { BalancePosition } from "~/services/amounts/balance"
import { describeObservationWindow } from "~/utils/core/observationWindow"

type Window = NonNullable<BalancePosition["window"]>

/** Shows a compact clock range with precise times and the source timezone on demand. */
export function ObservationWindow({
  window,
  today = false,
}: {
  window: Window
  /** A day-to-date interval starts at the local day boundary and ends no later than the next one. */
  today?: boolean
}) {
  const { t, i18n } = useTranslation("account")
  const { summary, range, reset } = describeObservationWindow(
    window,
    t,
    i18n.language,
    today,
  )
  return (
    <Tooltip
      anchorAsChild
      openOnClick
      content={[range, reset && `${t("financial.resetsAt")} · ${reset}`]
        .filter(Boolean)
        .join(" · ")}
    >
      <button
        type="button"
        aria-label={`${t("financial.period")} · ${summary}`}
        className="inline-flex max-w-full cursor-help items-center gap-1.5 rounded-sm text-left text-muted-foreground tabular-nums outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Clock3 aria-hidden="true" className="size-3 shrink-0" />
        <span className="min-w-0 break-words">{summary}</span>
      </button>
    </Tooltip>
  )
}
