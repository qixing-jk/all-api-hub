import { Info, KeyRound, RefreshCw, ShieldAlert, X } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Badge,
  Button,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "~/components/ui"
import { openAccountLoginSettings } from "~/features/AccountManagement/credentialRecovery/accountLoginSettings"
import { cn } from "~/lib/utils"
import type {
  SiteAnnouncementRecord,
  SiteAnnouncementSiteState,
} from "~/types/siteAnnouncements"
import { SITE_ANNOUNCEMENT_STATUS } from "~/types/siteAnnouncements"

import { announcementFailureReason } from "../checkResultClassification"

type DrawerTab = "failed" | "unsupported" | "healthy"
interface Props {
  status: SiteAnnouncementSiteState[]
  records: SiteAnnouncementRecord[]
  isChecking: boolean
  onRetryAccounts: (accountIds: string[]) => Promise<void>
  onViewHistory: (siteKey: string) => void
}

/** Returns a display-safe host while preserving malformed saved URLs. */
function hostOf(baseUrl: string) {
  try {
    return new URL(baseUrl).host
  } catch {
    return baseUrl
  }
}

/** Renders the selected status summary and its focused recovery drawer. */
export function SiteAnnouncementsCheckStatus({
  status,
  records,
  isChecking,
  onRetryAccounts,
  onViewHistory,
}: Props) {
  const { t } = useTranslation("siteAnnouncements")
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<DrawerTab>("failed")
  const failed = useMemo(
    () =>
      status.filter((item) => item.status === SITE_ANNOUNCEMENT_STATUS.Error),
    [status],
  )
  const unsupported = useMemo(
    () =>
      status.filter(
        (item) => item.status === SITE_ANNOUNCEMENT_STATUS.Unsupported,
      ),
    [status],
  )
  const healthy = useMemo(
    () =>
      status.filter(
        (item) =>
          item.status === SITE_ANNOUNCEMENT_STATUS.Success ||
          item.status === SITE_ANNOUNCEMENT_STATUS.Never,
      ),
    [status],
  )
  const retryable = failed.filter((item) => {
    const reason = announcementFailureReason(item.lastError)
    return reason === "refresh" || reason === "gateway"
  })
  const authCount = failed.filter((item) => {
    const reason = announcementFailureReason(item.lastError)
    return reason === "expired" || reason === "login"
  }).length
  const openDrawer = (nextTab: DrawerTab) => {
    setTab(nextTab)
    setOpen(true)
  }
  const openLogin = (accountId: string) => {
    void openAccountLoginSettings(accountId)
  }
  const recordsFor = (site: SiteAnnouncementSiteState) => {
    const ownKeys = new Set([site.siteKey])
    return (
      records.filter((record) => ownKeys.has(record.siteKey)).length ||
      site.records.length
    )
  }
  const retryOne = (site: SiteAnnouncementSiteState) =>
    onRetryAccounts([site.accountId])
  const renderRow = (site: SiteAnnouncementSiteState, failedRow = false) => {
    const reason = announcementFailureReason(site.lastError)
    const canRetry = failedRow && (reason === "refresh" || reason === "gateway")
    const needsLogin = failedRow && (reason === "expired" || reason === "login")
    const historyCount = recordsFor(site)
    return (
      <div
        key={site.siteKey}
        className="border-b border-border py-density-3 last:border-b-0"
      >
        <div className="flex items-start justify-between gap-density-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-density-1">
              <span className="font-medium text-foreground">
                {site.siteName}
              </span>
              <Badge
                size="sm"
                variant={
                  failedRow
                    ? canRetry
                      ? "warning"
                      : needsLogin
                        ? "danger"
                        : "secondary"
                    : tab === "unsupported"
                      ? "info"
                      : "success"
                }
              >
                {failedRow
                  ? canRetry
                    ? t("checkResults.categories.retry")
                    : needsLogin
                      ? t("checkResults.categories.auth")
                      : t("checkResults.failed")
                  : tab === "unsupported"
                    ? t("checkResults.unsupported")
                    : t("checkResults.healthy")}
              </Badge>
            </div>
            <p className="mt-density-1 text-xs break-all text-muted-foreground">
              {hostOf(site.baseUrl)} · {site.siteType}
            </p>
            {failedRow && (
              <p className="mt-density-1 text-sm text-muted-foreground">
                {site.lastError || t("status.failed", { error: "-" })}
              </p>
            )}
            {historyCount > 0 && (
              <p className="mt-density-1 text-xs text-muted-foreground">
                {t("checkResults.cached", { number: historyCount })}
              </p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-2">
            {historyCount > 0 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(false)
                  onViewHistory(site.siteKey)
                }}
              >
                {t("checkResults.viewHistory")}
              </Button>
            )}
            {failedRow && canRetry && (
              <Button
                size="xs"
                variant="outline"
                disabled={isChecking}
                loading={isChecking}
                onClick={() => void retryOne(site)}
                leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              >
                {t("checkResults.retry")}
              </Button>
            )}
            {failedRow && needsLogin && (
              <Button
                size="xs"
                variant="destructive"
                onClick={() => openLogin(site.accountId)}
                leftIcon={<KeyRound className="h-3.5 w-3.5" />}
              >
                {t("checkResults.relogin")}
              </Button>
            )}
          </div>
        </div>
      </div>
    )
  }
  return (
    <>
      {status.length > 0 && (failed.length > 0 || unsupported.length > 0) && (
        <div
          role="status"
          aria-label={t("checkResults.railLabel")}
          className="mb-density-4 flex flex-wrap items-center justify-between gap-density-2 rounded-md border border-border bg-surface-subtle px-3 py-density-2"
        >
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <button
              type="button"
              className="rounded-sm px-2 py-1 text-muted-foreground hover:bg-muted"
              onClick={() => openDrawer("healthy")}
            >
              {healthy.length} {t("checkResults.healthy")}
            </button>
            <button
              type="button"
              className="rounded-sm bg-destructive-soft px-2 py-1 text-destructive-soft-foreground"
              onClick={() => openDrawer("failed")}
            >
              <ShieldAlert className="mr-1 inline h-3.5 w-3.5" />
              {failed.length} {t("checkResults.failed")}{" "}
              <span className="text-xs opacity-80">
                ({authCount} {t("checkResults.authShort")} · {retryable.length}{" "}
                {t("checkResults.retryShort")})
              </span>
            </button>
            {unsupported.length > 0 && (
              <button
                type="button"
                className="rounded-sm px-2 py-1 text-muted-foreground hover:bg-muted"
                onClick={() => openDrawer("unsupported")}
              >
                <Info className="mr-1 inline h-3.5 w-3.5" />
                {unsupported.length} {t("checkResults.unsupported")}
              </button>
            )}
          </div>
          {retryable.length > 0 && (
            <Button
              size="xs"
              variant="warning"
              disabled={isChecking}
              loading={isChecking}
              onClick={() =>
                void onRetryAccounts(retryable.map((item) => item.accountId))
              }
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              {t("checkResults.retryRecoverable", { number: retryable.length })}
            </Button>
          )}
          <Button
            size="xs"
            variant="outline"
            onClick={() => openDrawer(failed.length ? "failed" : "unsupported")}
          >
            {t("checkResults.viewResults")}
          </Button>
        </div>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-full gap-0 p-0 sm:max-w-xl"
          data-testid="site-announcements-check-drawer"
        >
          <SheetHeader className="border-b border-border">
            <SheetTitle>{t("checkResults.title")}</SheetTitle>
            <SheetDescription>
              {t("checkResults.subtitle", { number: status.length })}
            </SheetDescription>
          </SheetHeader>
          <Tabs
            value={tab}
            onValueChange={(value) => setTab(value as DrawerTab)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList variant="line" className="mx-4 shrink-0">
              <TabsTrigger value="failed">
                {t("checkResults.failed")} ({failed.length})
              </TabsTrigger>
              <TabsTrigger value="unsupported">
                {t("checkResults.unsupported")} ({unsupported.length})
              </TabsTrigger>
              <TabsTrigger value="healthy">
                {t("checkResults.healthy")} ({healthy.length})
              </TabsTrigger>
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-4">
              <TabsContent value="failed" className="mt-0">
                {retryable.length > 0 && (
                  <div className="my-density-3 rounded-md bg-warning-soft px-3 py-density-2 text-sm text-warning-soft-foreground">
                    {t("checkResults.retryHint", { number: retryable.length })}
                  </div>
                )}
                {failed.map((site) => renderRow(site, true))}
              </TabsContent>
              <TabsContent value="unsupported" className="mt-0">
                <div className="my-density-3 rounded-md bg-info-soft px-3 py-density-2 text-sm text-info-soft-foreground">
                  {t("checkResults.unsupportedHint")}
                </div>
                {unsupported.map((site) => renderRow(site))}
              </TabsContent>
              <TabsContent value="healthy" className="mt-0">
                {healthy.map((site) => renderRow(site))}
              </TabsContent>
            </div>
          </Tabs>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn("absolute top-4 right-4")}
            onClick={() => setOpen(false)}
            aria-label={t("common:actions.close")}
          >
            <X className="h-4 w-4" />
          </Button>
        </SheetContent>
      </Sheet>
    </>
  )
}
