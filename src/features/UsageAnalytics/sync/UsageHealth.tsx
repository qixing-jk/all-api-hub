import { Activity, RefreshCw, TriangleAlert, X } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, IconButton, Input } from "~/components/ui"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { useCurrentTime } from "~/hooks/useCurrentTime"
import { cn } from "~/lib/utils"
import { USAGE_HISTORY_SYNC_STATES } from "~/types/usageHistory"
import { getTimeDisplay, TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import type { UsageReport } from "../workspace/useUsageAnalyticsViewModel"
import UsageHistorySyncStateTable from "./UsageHistorySyncStateTable"
import { USAGE_SYNC_MODES } from "./useUsageSync"

/** Display freshness and control the current run for the selected accounts. */
export function UsageHealthControls({ report }: { report: UsageReport }) {
  const { t, i18n } = useTranslation("usageAnalytics")
  const { sync: s, filters, data } = report
  const now = useCurrentTime()

  const latest = getTimeDisplay(s.latest, {
    mode: TIME_DISPLAY_MODES.Relative,
    locale: i18n.language,
    now,
  })
  const filtered =
    filters.selectedAccountIds.length > 0 || filters.selectedTagIds.length > 0
  const targets = filtered
    ? s.ids.filter((id) => filters.resolvedAccountIds.includes(id))
    : s.ids
  const unknown = !!data.loadError && !data.store
  const showSyncButton =
    filters.availableDayKeys.length > 0 ||
    !s.config.enabled ||
    s.problemCount > 0
  const syncLabel = filtered
    ? t("syncTab.actions.syncSelected") + " · " + targets.length
    : t("actions.syncNow")
  if (s.preview) return null
  if (!s.ids.length) {
    if (!data.hasLoadedData || data.loadError) return null
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={data.isLoading}
        leftIcon={<RefreshCw className="size-4" />}
        onClick={() => void data.loadData({ trackAnalytics: true })}
      >
        {t("common:actions.refresh")}
      </Button>
    )
  }
  return (
    <div className="flex max-w-full flex-wrap items-center gap-1">
      <button
        type="button"
        aria-label={t("dashboard.health")}
        aria-description={
          !s.run && s.problemCount
            ? t("dashboard.issues") + " · " + s.problemCount
            : undefined
        }
        title={t("dashboard.health")}
        className="inline-flex items-center gap-1 rounded-full bg-muted px-1.5 py-2 text-xs font-medium hover:bg-secondary sm:gap-2 sm:px-3"
        onClick={() => s.setOpen(true)}
      >
        <span
          className={cn(
            "size-2 rounded-full",
            s.run
              ? "bg-primary motion-safe:animate-pulse"
              : unknown
                ? "bg-muted-foreground"
                : s.problemCount
                  ? "bg-warning"
                  : s.fresh === s.ids.length
                    ? "bg-success"
                    : "bg-muted-foreground",
          )}
        />
        {s.run ? (
          <span>
            {t("syncTab.actions.syncing")} {s.run.completed}/{s.run.total}
          </span>
        ) : unknown ? (
          t("dashboard.health")
        ) : (
          <>
            {s.latest ? (
              <time title={latest?.absolute}>{latest?.text}</time>
            ) : (
              t("status.never")
            )}{" "}
            · {s.fresh}/{s.ids.length}
            {s.problemCount > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-full bg-background px-1 text-warning-text sm:px-1.5">
                <TriangleAlert className="size-3 sm:hidden" aria-hidden />
                <span className="hidden sm:inline">
                  {t("dashboard.issues")} ·
                </span>
                {s.problemCount}
              </span>
            )}
          </>
        )}
      </button>
      {s.run ? (
        <IconButton
          variant="outline"
          size="sm"
          disabled={s.run.cancelling}
          aria-label={t("common:actions.cancel")}
          onClick={() => void s.cancel()}
        >
          <X className="size-4" />
        </IconButton>
      ) : showSyncButton ? (
        <Button
          size="sm"
          variant={
            !s.config.enabled && !filters.availableDayKeys.length
              ? "outline"
              : "default"
          }
          aria-label={syncLabel}
          className="max-sm:px-2"
          disabled={data.isLoading || !targets.length}
          onClick={() => void s.sync(targets)}
          leftIcon={<RefreshCw className="size-4" />}
        >
          <span className="max-sm:sr-only">{syncLabel}</span>
        </Button>
      ) : null}
    </div>
  )
}

/** Inspect enabled accounts and retry or resume their imports in place. */
export function UsageHealthSheet({ report }: { report: UsageReport }) {
  const { t } = useTranslation("usageAnalytics")
  const { data, filters, sync: s } = report
  const [query, setQuery] = useState("")
  // Both lists follow account order. Offer one retry when they coincide.
  const sameTargets =
    s.stale.length === s.issues.length &&
    s.stale.every((id, i) => id === s.issues[i])
  const search = query.trim().toLowerCase()
  const rows = s.ids
    .map((id) => {
      const status = data.store?.accounts[id]?.status
      return {
        id,
        accountName: filters.accountLabels[id] ?? id,
        state:
          status?.state ??
          (data.store ? USAGE_HISTORY_SYNC_STATES.Never : undefined),
        lastSuccessAt: status?.lastSuccessAt,
        lastSyncAtMs: status?.lastSyncAt ?? null,
        lastWarning: status?.lastWarning,
        lastError: status?.lastError,
      }
    })
    .filter((row) => row.accountName.toLowerCase().includes(search))
  return (
    <Sheet open={s.open} onOpenChange={s.setOpen}>
      <SheetContent className="w-full max-w-full gap-0 sm:max-w-3xl">
        <SheetHeader className="border-b border-border">
          <SheetTitle className="flex items-center gap-2">
            <Activity className="size-5" />
            {t("dashboard.health")}
          </SheetTitle>
          <SheetDescription>
            {data.loadError
              ? t("messages.error.loadTitle")
              : t("syncTab.stateDescription")}
          </SheetDescription>
        </SheetHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto p-4">
          <div className="flex flex-wrap gap-2">
            {s.run && (
              <Button
                size="sm"
                variant="outline"
                disabled={s.run.cancelling}
                onClick={() => void s.cancel()}
              >
                {t("common:actions.cancel")} · {s.run.completed}/{s.run.total}
              </Button>
            )}
            <Button
              size="sm"
              disabled={s.busy || !s.ids.length}
              onClick={() => void s.sync(s.ids)}
            >
              {t("actions.syncNow")} · {s.ids.length}
            </Button>
            {!!s.stale.length && !sameTargets && (
              <Button
                variant="outline"
                size="sm"
                disabled={s.busy}
                onClick={() =>
                  void s.sync(s.stale, USAGE_SYNC_MODES.PendingOnly)
                }
              >
                {t("dashboard.pending")} · {s.stale.length}
              </Button>
            )}
            {!!s.issues.length && (
              <Button
                variant="outline"
                size="sm"
                disabled={s.busy}
                onClick={() => void s.sync(s.issues)}
              >
                {t("common:actions.retry")} · {s.issues.length}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              disabled={s.busy || data.isLoading}
              onClick={() => void data.loadData()}
            >
              {data.loadError
                ? t("common:actions.retry")
                : t("syncTab.actions.refreshStatus")}
            </Button>
          </div>
          <Input
            aria-label={t("syncTab.searchPlaceholder")}
            placeholder={t("syncTab.searchPlaceholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <UsageHistorySyncStateTable
            rows={rows}
            hasAnyAccounts={s.ids.length > 0}
            isLoading={data.isLoading}
            isSyncingAll={s.busy}
            syncingAccountIds={new Set()}
            onSyncAccounts={s.sync}
          />
        </div>
      </SheetContent>
    </Sheet>
  )
}
