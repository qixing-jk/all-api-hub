import { History, KeyRound, RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { WorkflowTransitionIcon } from "~/components/icons/WorkflowTransitionIcon"
import { Badge, Button, InlineMessage } from "~/components/ui"
import { openAccountLoginSettings } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import notify from "~/lib/notify"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { resolveAnnouncementSource } from "~/services/siteAnnouncements/sources"
import type { SiteAnnouncementStatusView } from "~/types/siteAnnouncements"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import {
  announcementFailureReason,
  classifyAnnouncementCheckFailure,
} from "../checkResultClassification"
import { announcementHost, getAnnouncementSourceUrl } from "../utils"
import { useCheckResultLabels } from "./AnnouncementCheckFilters"

interface Props {
  categoryLabel: string
  grouped: boolean
  site: SiteAnnouncementStatusView
  disabled: boolean
  checking: boolean
  cached: number
  onHistory?: () => void
  onCheck: () => void
}

/** Show the same source, timestamp and recovery actions in the drawer and selected scope. */
export function AnnouncementCheckRow({
  categoryLabel,
  grouped,
  site,
  disabled,
  checking,
  cached,
  onHistory,
  onCheck,
}: Props) {
  const { t } = useTranslation("siteAnnouncements")
  const failed = site.status === "error"
  const unsupported = site.status === "unsupported"
  const reason = announcementFailureReason(site.lastError)
  const { details } = useCheckResultLabels()
  const category = classifyAnnouncementCheckFailure(site.lastError)
  const auth = failed && category === "auth"
  const sourceLabel = t(
    site.sourceScope === "account"
      ? "checkResults.accountSource"
      : "checkResults.siteSource",
  )
  const rowLabel = `${site.siteName} · ${sourceLabel}`
  const sourceUrl = getAnnouncementSourceUrl(site) ?? site.baseUrl
  const openLogin = async () => {
    try {
      const account = await accountQueries.getAccountById(site.accountId)
      if (
        !account ||
        account.disabled ||
        !resolveAnnouncementSource(site, account)
      ) {
        notify.warning(t("checkResults.unavailable"))
        return
      }
      await openAccountLoginSettings(account.id)
    } catch {
      notify.error(t("messages.loadFailed"))
    }
  }
  return (
    <article
      aria-label={rowLabel}
      className="flex flex-wrap items-start justify-between gap-x-3 gap-y-density-2 border-b border-border py-density-3 text-sm last:border-0"
    >
      <div className="min-w-0 flex-1 basis-56 wrap-anywhere">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{site.siteName}</span>
          {!grouped && (
            <Badge
              size="sm"
              variant={
                failed
                  ? auth
                    ? "danger"
                    : "warning"
                  : unsupported
                    ? "info"
                    : site.status === "never"
                      ? "secondary"
                      : "success"
              }
            >
              {failed
                ? categoryLabel
                : unsupported
                  ? t("checkResults.unsupported")
                  : site.status === "never"
                    ? t("checkResults.never")
                    : t("checkResults.healthy")}
            </Badge>
          )}
        </div>
        <p className="mt-density-1 text-xs text-muted-foreground">
          {announcementHost(site.baseUrl)} · {site.siteType} · {sourceLabel}
        </p>

        {unsupported && !grouped && <p>{t("status.unsupported")}</p>}
        <div className="mt-density-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {site.status !== "never" && (
            <DateTime
              value={
                site.lastCheckedAt ? new Date(site.lastCheckedAt) : undefined
              }
              mode={TIME_DISPLAY_MODES.Relative}
              fallback="-"
            >
              {(time) => t("status.lastChecked", { time })}
            </DateTime>
          )}
          {cached > 0 && (
            <span>{t("checkResults.cached", { count: cached })}</span>
          )}
        </div>
        {failed && <p className="mt-density-1">{details[reason]}</p>}
        {failed && site.lastError && (
          <details className="mt-density-1 text-xs text-muted-foreground">
            <summary className="cursor-pointer">
              {t("checkResults.raw")}
            </summary>
            <p className="mt-density-1 whitespace-pre-wrap">{site.lastError}</p>
          </details>
        )}
        {site.unavailable && (
          <InlineMessage role="note" tone="warning" size="sm">
            {t("checkResults.unavailable")}
          </InlineMessage>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {cached > 0 && onHistory && (
          <Button
            size="xs"
            variant="ghost"
            leftIcon={<History className="size-3.5" />}
            onClick={onHistory}
          >
            {t("checkResults.viewHistory")}
          </Button>
        )}
        {unsupported && /^https?:\/\//i.test(sourceUrl) && (
          <Button size="xs" variant="outline" asChild>
            <a href={sourceUrl} target="_blank" rel="noopener noreferrer">
              <WorkflowTransitionIcon className="size-3.5" />
              {t("checkResults.openSite")}
            </a>
          </Button>
        )}
        {!site.unavailable && (failed || site.status === "never") && (
          <Button
            size="xs"
            variant="outline"
            disabled={disabled}
            loading={checking}
            onClick={onCheck}
            leftIcon={<RefreshCw className="size-3.5" />}
            aria-label={`${rowLabel} · ${
              failed ? t("checkResults.retry") : t("actions.checkNow")
            }`}
          >
            {failed ? t("checkResults.retry") : t("actions.checkNow")}
          </Button>
        )}
        {!site.unavailable && auth && (
          <Button
            size="xs"
            variant="secondary"
            leftIcon={<KeyRound className="size-3.5" />}
            onClick={() => void openLogin()}
          >
            {t("checkResults.relogin")}
          </Button>
        )}
      </div>
    </article>
  )
}
