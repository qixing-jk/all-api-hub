import { RefreshCw, ShieldAlert } from "lucide-react"
import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  InlineMessage,
  Input,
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
import { cn } from "~/lib/utils"
import type {
  SiteAnnouncementRecord,
  SiteAnnouncementStatusView,
} from "~/types/siteAnnouncements"

import { classifyAnnouncementCheckFailure } from "../checkResultClassification"
import { buildSiteOptions } from "../utils"
import { AnnouncementCheckRow } from "./AnnouncementCheckRow"

type Site = SiteAnnouncementStatusView
type DrawerTab = "failed" | "unsupported" | "healthy" | "never"
const reasons = ["auth", "retry", "unknown"] as const
type Filter = "all" | (typeof reasons)[number]

interface Props {
  status: Site[]
  records: SiteAnnouncementRecord[]
  isChecking: boolean
  checkingKeys?: string[] | null
  feedback?: string
  selectedSites?: Site[]
  onRetryAccounts: (sites: Site[]) => Promise<void>
  onViewHistory: (siteKey: string) => void
  onBack?: () => void
}

/** Status metrics use source counts. The announcement feed and its read actions use site groups. */
export function SiteAnnouncementsCheckStatus({
  status,
  records,
  isChecking,
  checkingKeys,
  feedback,
  selectedSites = [],
  onRetryAccounts,
  onViewHistory,
  onBack,
}: Props) {
  const { t } = useTranslation("siteAnnouncements")
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState<DrawerTab>("failed")
  const [filter, setFilter] = useState<Filter>("all")
  const [query, setQuery] = useState("")
  const sites = useMemo(
    () => ({
      failed: status.filter((s) => s.status === "error"),
      unsupported: status.filter((s) => s.status === "unsupported"),
      healthy: status.filter((s) => s.status === "success"),
      never: status.filter((s) => s.status === "never"),
    }),
    [status],
  )
  const groups = useMemo(() => {
    const result: { [key in Exclude<Filter, "all">]: Site[] } = {
      auth: [],
      retry: [],
      unknown: [],
    }
    for (const site of sites.failed)
      result[classifyAnnouncementCheckFailure(site.lastError)].push(site)
    return result
  }, [sites])
  const history = useMemo(() => {
    const byKey = new Map<
      string,
      { value: string; announcementCount: number }
    >()
    for (const option of buildSiteOptions(records, status)) {
      for (const key of option.sourceKeys ?? [option.value])
        byKey.set(key, option)
    }
    return byKey
  }, [records, status])
  const categories = {
    auth: t("checkResults.categories.auth"),
    retry: t("checkResults.categories.retry"),
    unknown: t("checkResults.categories.unknown"),
  }
  const labels = {
    failed: t("checkResults.failed"),
    unsupported: t("checkResults.unsupported"),
    healthy: t("checkResults.healthy"),
    never: t("checkResults.never"),
  }
  const tabs: DrawerTab[] = ["failed", "unsupported", "healthy"]
  if (sites.never.length || tab === "never") tabs.push("never")
  const recoverable = groups.retry.filter((site) => !site.unavailable)
  const changeTab = (next: DrawerTab) => {
    setTab(next)
    setFilter("all")
    setQuery("")
  }
  const show = (next: DrawerTab) => {
    changeTab(next)
    setOpen(true)
  }
  const matches = (site: Site) =>
    [site.siteName, site.baseUrl, site.siteType].some((value) =>
      value.toLowerCase().includes(query.trim().toLowerCase()),
    )
  const visible =
    tab === "failed"
      ? reasons.flatMap((reason) =>
          filter === "all" || filter === reason
            ? groups[reason].filter(matches)
            : [],
        )
      : sites[tab].filter(matches)
  const renderSite = (site: Site, drawer: boolean) => {
    const group = history.get(site.siteKey)
    return (
      <AnnouncementCheckRow
        key={site.siteKey}
        site={site}
        categoryLabel={
          categories[classifyAnnouncementCheckFailure(site.lastError)]
        }
        disabled={isChecking}
        checking={!!checkingKeys?.includes(site.siteKey)}
        cached={group?.announcementCount ?? 0}
        onCheck={() => void onRetryAccounts([site])}
        onHistory={
          drawer && group
            ? () => {
                setOpen(false)
                onViewHistory(group.value)
              }
            : undefined
        }
      />
    )
  }
  const progress = checkingKeys?.length
    ? t("checkResults.checking", { count: checkingKeys.length })
    : feedback
  const message = progress && (
    <InlineMessage className="mb-density-2" tone="info">
      {progress}
    </InlineMessage>
  )
  const batch = (rows: Site[], label: string) => (
    <Button
      variant="outline"
      size="xs"
      disabled={isChecking || !rows.some((site) => !site.unavailable)}
      onClick={() => void onRetryAccounts(rows)}
    >
      {label} ({rows.length})
    </Button>
  )
  if (!status.length && !progress) return null
  return (
    <>
      {status.length > 0 && (
        <div
          role="status"
          aria-label={t("checkResults.railLabel")}
          className="mb-density-4 flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-surface-subtle px-3 py-density-2"
        >
          <div className="flex flex-wrap items-center gap-1 text-sm">
            {(["healthy", "failed", "unsupported", "never"] as const).map(
              (key) =>
                sites[key].length > 0 && (
                  <button
                    key={key}
                    type="button"
                    onClick={() => show(key)}
                    className={cn(
                      "rounded-sm px-2 py-1 text-left hover:bg-muted",
                      key === "failed"
                        ? "bg-destructive-soft text-destructive-soft-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {key === "failed" && (
                      <ShieldAlert className="mr-1 inline size-3.5" />
                    )}
                    {sites[key].length} {labels[key]}
                    {key === "failed" && (
                      <span className="text-xs">
                        {" "}
                        (
                        {reasons
                          .filter((reason) => groups[reason].length)
                          .map(
                            (reason) =>
                              groups[reason].length + " " + categories[reason],
                          )
                          .join(" · ")}
                        )
                      </span>
                    )}
                  </button>
                ),
            )}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {recoverable.length > 0 && (
              <Button
                size="xs"
                variant="ghost"
                className="bg-warning-soft text-warning-soft-foreground"
                disabled={isChecking}
                leftIcon={<RefreshCw className="size-3.5" />}
                onClick={() => void onRetryAccounts(recoverable)}
              >
                {t("checkResults.retryRecoverable")} ({recoverable.length})
              </Button>
            )}
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                show(tabs.find((key) => sites[key].length) ?? "healthy")
              }
            >
              {t("checkResults.viewResults")}
            </Button>
          </div>
        </div>
      )}
      {!open && message}
      {selectedSites.length > 0 && (
        <section className="mb-density-3 border-l-2 border-primary bg-surface-subtle px-3">
          {selectedSites.map((site) => renderSite(site, false))}
          <Button variant="link" size="xs" onClick={onBack}>
            {t("checkResults.back")}
          </Button>
        </section>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-full gap-0 p-0 sm:max-w-xl"
          data-testid="site-announcements-check-drawer"
        >
          <SheetHeader className="border-b border-border pr-12">
            <SheetTitle>{t("checkResults.title")}</SheetTitle>
            <SheetDescription>
              {t("checkResults.subtitle", { count: status.length })}
            </SheetDescription>
          </SheetHeader>
          <Tabs
            value={tab}
            onValueChange={(v) => changeTab(v as DrawerTab)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <TabsList variant="line" className="mx-3 shrink-0 flex-wrap gap-1">
              {tabs.map((key) => (
                <TabsTrigger className="px-1.5" key={key} value={key}>
                  {labels[key]} ({sites[key].length})
                </TabsTrigger>
              ))}
            </TabsList>
            <div className="min-h-0 flex-1 overflow-y-auto px-4" key={tab}>
              <div className="my-density-2">
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onClear={() => setQuery("")}
                  clearButtonLabel={t("search.clear")}
                  placeholder={t("checkResults.search")}
                  aria-label={t("checkResults.search")}
                  className="[&::-webkit-search-cancel-button]:appearance-none"
                />
              </div>
              {tab === "failed" && sites.failed.length > 0 && (
                <div className="mb-density-2 space-y-density-2">
                  <div className="flex flex-wrap gap-1">
                    {(["all", ...reasons] as const).map(
                      (reason) =>
                        (reason === "all" ||
                          groups[reason].length > 0 ||
                          filter === reason) && (
                          <Button
                            key={reason}
                            size="xs"
                            variant={filter === reason ? "secondary" : "ghost"}
                            aria-pressed={filter === reason}
                            onClick={() => setFilter(reason)}
                          >
                            {reason === "all"
                              ? t("checkResults.all")
                              : categories[reason]}{" "}
                            (
                            {reason === "all"
                              ? sites.failed.length
                              : groups[reason].length}
                            )
                          </Button>
                        ),
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {batch(visible, t("checkResults.retryVisible"))}
                    {batch(sites.failed, t("checkResults.retryAll"))}
                  </div>
                  {recoverable.length > 0 && (
                    <InlineMessage role="note" size="sm" tone="warning">
                      {t("checkResults.retryHint", {
                        count: recoverable.length,
                      })}
                    </InlineMessage>
                  )}
                </div>
              )}
              {tab === "unsupported" && (
                <InlineMessage role="note" size="sm" tone="info">
                  {t("checkResults.unsupportedHint")}
                </InlineMessage>
              )}
              {message}
              <TabsContent value={tab}>
                {visible.map((site) => renderSite(site, true))}
                {!visible.length && (
                  <InlineMessage role="note" className="my-density-4">
                    {sites[tab].length
                      ? t("checkResults.noMatches")
                      : t("checkResults.empty")}
                  </InlineMessage>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </SheetContent>
      </Sheet>
    </>
  )
}
