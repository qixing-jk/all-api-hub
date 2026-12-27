import { useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

import { InlineMessage, NoticeActionButton } from "~/components/ui"
import {
  SITE_REQUEST_WAIT_REASONS,
  type SiteRequestWait,
} from "~/services/apiTransport/requestScheduling"

const QUEUE_HINT_DELAY_MS = 1_000

/** Tick locally only while a visible deadline is pending. */
export function useSiteWaitClock(until?: number) {
  const [, tick] = useState(0)
  const now = Date.now()
  const running = Boolean(until && until > now)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [running])
  return { now, running }
}

/** Keep active and expired counts separate when results have different deadlines. */
export function useSiteLimitSummary(deadlines: number[]) {
  const latest = Math.max(0, ...deadlines)
  const { now } = useSiteWaitClock(latest)
  const cooling = deadlines.filter((until) => until > now).length
  return { latest, cooling, expired: deadlines.length - cooling }
}

/** Separate unsent queue entries from a finished attempt awaiting a manual retry. */
export function SiteRequestFeedback({
  wait,
  retryAt,
  onCancel,
  retryMessage,
  cancelLabel,
}: {
  wait?: SiteRequestWait
  retryAt?: number
  onCancel?: () => void
  retryMessage?: string
  cancelLabel?: string
}) {
  const { t } = useTranslation("common")
  const until = retryAt ?? wait?.earliestAt
  const { now, running } = useSiteWaitClock(until)
  const queuedAt = wait?.queuedAt
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    setVisible(false)
    if (queuedAt === undefined) return
    const timer = setTimeout(
      () => setVisible(true),
      Math.max(0, queuedAt + QUEUE_HINT_DELAY_MS - Date.now()),
    )
    return () => clearTimeout(timer)
  }, [queuedAt])
  if (
    !retryAt &&
    (!wait || (wait.reason !== SITE_REQUEST_WAIT_REASONS.Cooldown && !visible))
  )
    return null
  const time = until ? new Date(until).toLocaleTimeString() : undefined
  const seconds = until ? Math.max(0, Math.ceil((until - now) / 1000)) : 0
  return (
    <InlineMessage
      data-testid="site-request-wait"
      tone={running || wait ? "warning" : "info"}
      role="note"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-density-1">
        <span role="status">
          {retryAt
            ? running
              ? (retryMessage ?? t("siteWait.limited"))
              : t("siteWait.ready")
            : wait?.reason === SITE_REQUEST_WAIT_REASONS.Cooldown
              ? t("siteWait.paused")
              : t("siteWait.queued")}
        </span>
        {running && (
          <span className="tabular-nums">
            {t("siteWait.continueAt", { time, seconds })}
          </span>
        )}
        {wait && onCancel && (
          <NoticeActionButton onClick={onCancel}>
            {cancelLabel ?? t("siteWait.cancel")}
          </NoticeActionButton>
        )}
      </div>
    </InlineMessage>
  )
}
