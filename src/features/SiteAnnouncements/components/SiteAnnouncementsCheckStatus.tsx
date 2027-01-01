import {
  ArrowLeft,
  ChevronDown,
  ListFilter,
  RefreshCw,
  Search,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react"
import { useId, useMemo, useRef, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  InlineMessage,
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import { cn } from "~/lib/utils"
import type {
  SiteAnnouncementRecord,
  SiteAnnouncementStatusView,
} from "~/types/siteAnnouncements"

import { classifyAnnouncementCheckFailure } from "../checkResultClassification"
import {
  checkGroupOrder,
  countCheckResultFilters,
  countCheckSiteTypes,
  defaultCheckResultFilters,
  failureReasons,
  filterCheckResults,
  groupCheckFailures,
  groupCheckResults,
  type CheckGroup,
  type CheckResultFilters,
} from "../checkResults"
import { buildSiteOptions } from "../utils"
import {
  AnnouncementCheckFilters,
  checkFailureIcons,
  checkGroupIcons,
  useCheckResultLabels,
} from "./AnnouncementCheckFilters"
import { AnnouncementCheckRow } from "./AnnouncementCheckRow"

type Site = SiteAnnouncementStatusView
const healthyPreviewSize = 8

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

/** Render one accessible status group with a single heading and disclosure control. */
function ResultGroup({
  label,
  count,
  icon: [Icon, tone],
  summary,
  collapsedContent,
  action,
  open,

  onOpenChange,
  child = false,
  children,
}: {
  label: string
  count: number
  icon: readonly [LucideIcon, string]
  summary?: ReactNode
  collapsedContent?: ReactNode
  action?: ReactNode
  open: boolean
  onOpenChange: (open: boolean) => void
  child?: boolean
  children: ReactNode
}) {
  const Heading = child ? "h4" : "h3"
  return (
    <Collapsible asChild open={open} onOpenChange={onOpenChange}>
      <section
        className={
          child
            ? "border-t border-border"
            : "rounded-lg border border-border bg-background"
        }
      >
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-density-2",
            child
              ? "bg-surface-subtle"
              : "rounded-lg data-[open=true]:rounded-b-none",
          )}
          data-open={open}
        >
          <Heading className="min-w-0 flex-1 basis-40">
            <CollapsibleTrigger className="group flex w-full items-center gap-2 rounded-sm text-left focus-visible:outline-2 focus-visible:outline-ring">
              <Icon
                className={cn("shrink-0", child ? "size-3.5" : "size-4", tone)}
                aria-hidden="true"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span
                  className={cn(
                    "flex flex-wrap items-center gap-2 font-semibold",
                    child ? "text-xs" : "text-sm",
                  )}
                >
                  <span>{label}</span>{" "}
                  <span className="rounded-full bg-muted px-1.5 text-xs font-medium text-muted-foreground tabular-nums">
                    {count}
                  </span>
                </span>
                {summary && (
                  <span className="text-xs font-normal wrap-anywhere text-muted-foreground">
                    {summary}
                  </span>
                )}
              </span>
              <ChevronDown
                className="size-4 shrink-0 text-muted-foreground group-data-[state=closed]:-rotate-90"
                aria-hidden="true"
              />
            </CollapsibleTrigger>
          </Heading>
          {action}
        </div>
        {open ? (
          <CollapsibleContent>{children}</CollapsibleContent>
        ) : (
          collapsedContent
        )}
      </section>
    </Collapsible>
  )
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
  const { t, i18n } = useTranslation("siteAnnouncements")
  const labels = useCheckResultLabels()
  const [open, setOpen] = useState(false)
  const resultsRef = useRef<HTMLDivElement>(null)
  const [filters, setFilters] = useState(defaultCheckResultFilters)
  const [disclosures, setDisclosures] = useState<
    Partial<Record<CheckGroup | (typeof failureReasons)[number], boolean>>
  >({})
  const [showAllHealthy, setShowAllHealthy] = useState(false)
  const entryGroup = useRef<CheckGroup | undefined>(undefined)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const groupNodes = useRef<Partial<Record<CheckGroup, HTMLDivElement | null>>>(
    {},
  )
  const scopeTitle = useId()
  const sites = useMemo(() => groupCheckResults(status), [status])
  const failures = useMemo(() => groupCheckFailures(sites.failed), [sites])
  const history = useMemo(() => {
    const byKey = new Map<string, ReturnType<typeof buildSiteOptions>[number]>()
    for (const option of buildSiteOptions(records, status)) {
      for (const key of option.sourceKeys ?? [option.value])
        byKey.set(key, option)
    }
    return byKey
  }, [records, status])
  const cachedCounts = useMemo(() => {
    const counts = new Map<string, number>()
    for (const record of records)
      counts.set(record.siteKey, (counts.get(record.siteKey) ?? 0) + 1)
    return counts
  }, [records])
  const cachedCount = (site: Site) => cachedCounts.get(site.siteKey) ?? 0
  const compare = useMemo(
    () => new Intl.Collator(i18n.language).compare,
    [i18n.language],
  )
  const activeCount = countCheckResultFilters(filters)
  const hasCriteria = activeCount > (filters.sort ? 1 : 0)
  const matching = open
    ? filterCheckResults(
        status,
        filters,
        cachedCount,
        (reason) => labels.details[reason],
        compare,
      )
    : []
  const visible = groupCheckResults(matching)
  const visibleFailures = groupCheckFailures(visible.failed)
  const retryable = visibleFailures.retry.filter((site) => !site.unavailable)
  const recoverable = failures.retry.filter((site) => !site.unavailable)
  const show = (target: CheckGroup | undefined, opener: HTMLButtonElement) => {
    entryGroup.current = target
    openerRef.current = opener
    setFilters(defaultCheckResultFilters)
    setDisclosures(target ? { [target]: true } : {})
    setShowAllHealthy(false)
    setOpen(true)
  }
  const changeFilters = (next: CheckResultFilters) => {
    // Reveal newly matching sources. A sort-only change keeps manual disclosures.
    if (filters.sort === next.sort || next === defaultCheckResultFilters) {
      setDisclosures({})
    }
    if (resultsRef.current) resultsRef.current.scrollTop = 0
    setFilters(next)
  }
  const renderSite = (site: Site, grouped: boolean) => {
    const group = history.get(site.siteKey)
    return (
      <AnnouncementCheckRow
        key={site.siteKey}
        site={site}
        categoryLabel={
          labels.reasons[classifyAnnouncementCheckFailure(site.lastError)]
        }
        grouped={grouped}
        disabled={isChecking}
        checking={!!checkingKeys?.includes(site.siteKey)}
        cached={cachedCount(site)}
        onCheck={() => void onRetryAccounts([site])}
        onHistory={
          grouped && group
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
    <InlineMessage tone="info">{progress}</InlineMessage>
  )
  const batch = (rows: Site[], label: string, icon = false) => (
    <Button
      variant="outline"
      size="xs"
      disabled={isChecking || !rows.some((site) => !site.unavailable)}
      onClick={() => void onRetryAccounts(rows)}
      leftIcon={
        icon ? (
          <RefreshCw className="size-3.5 text-warning-indicator" />
        ) : undefined
      }
      className="h-auto min-h-(--density-control-xs) whitespace-normal"
    >
      {label} ({rows.length})
    </Button>
  )
  const failureSummary = (groups: ReturnType<typeof groupCheckFailures>) =>
    failureReasons
      .filter((reason) => groups[reason].length)
      .map((reason) => `${groups[reason].length} ${labels.reasons[reason]}`)
      .join(" · ")
  const hints = {
    auth: t("checkResults.authHint"),
    retry:
      retryable.length > 0
        ? t("checkResults.retryHint", { count: retryable.length })
        : undefined,
    unknown: labels.details.unknown,
  }
  const renderGroup = (key: CheckGroup) => {
    const rows = visible[key]
    if (!rows.length) return null

    const expanded = disclosures[key] ?? (key === "failed" || hasCriteria)
    const canExpandHealthy =
      key === "healthy" && activeCount === 0 && rows.length > healthyPreviewSize
    const shown =
      canExpandHealthy && !showAllHealthy
        ? rows.slice(0, healthyPreviewSize)
        : rows

    const unchecked =
      key === "never" ? rows.filter((site) => !site.unavailable) : []
    const breakdown = key === "healthy" ? countCheckSiteTypes(rows) : []
    const unavailableCount =
      key === "healthy" ? rows.filter((site) => site.unavailable).length : 0
    const summary = {
      healthy: breakdown.length > 0 && (
        <>
          {breakdown
            .slice(0, 3)
            .map(([type, count]) => `${type} ${count}`)
            .join(" · ")}
          {breakdown.length > 3 && (
            <>
              {" "}
              · {t("checkResults.otherTypes", { count: breakdown.length - 3 })}
            </>
          )}
          {unavailableCount > 0 && (
            <>
              {" "}
              ·{" "}
              <TriangleAlert
                className="inline size-3 text-warning-indicator"
                aria-hidden="true"
              />{" "}
              {t("checkResults.unavailableCount", { count: unavailableCount })}
            </>
          )}
        </>
      ),
      failed: failureSummary(visibleFailures),
      unsupported: t("checkResults.unsupportedSummary"),
      never: t("checkResults.neverHint"),
    }[key]
    return (
      <div
        key={key}
        ref={(node) => {
          groupNodes.current[key] = node
        }}
      >
        <ResultGroup
          label={labels.groups[key]}
          count={rows.length}
          icon={checkGroupIcons[key]}
          summary={summary}
          collapsedContent={
            key === "healthy" && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-border px-3 py-density-2 text-xs">
                {breakdown.map(([type, count]) => (
                  <span
                    key={type}
                    className="rounded-sm bg-muted px-1.5 py-0.5 text-muted-foreground"
                  >
                    {type} · {count}
                  </span>
                ))}
                <Button
                  size="xs"
                  variant="link"
                  className="px-0"
                  onClick={() =>
                    setDisclosures((current) => ({ ...current, healthy: true }))
                  }
                >
                  {t("checkResults.expandHealthy")} ({rows.length})
                </Button>
              </div>
            )
          }
          action={
            key === "failed" && retryable.length > 0
              ? batch(retryable, t("checkResults.retryRecoverable"), true)
              : unchecked.length > 0
                ? batch(unchecked, t("checkResults.checkGroup"))
                : undefined
          }
          open={expanded}
          onOpenChange={(value) =>
            setDisclosures((current) => ({ ...current, [key]: value }))
          }
        >
          {key === "failed" ? (
            failureReasons.map((reason) => {
              const group = visibleFailures[reason]
              return (
                group.length > 0 && (
                  <ResultGroup
                    key={reason}
                    child
                    open={disclosures[reason] ?? true}
                    onOpenChange={(value) =>
                      setDisclosures((current) => ({
                        ...current,
                        [reason]: value,
                      }))
                    }
                    label={labels.reasons[reason]}
                    count={group.length}
                    icon={checkFailureIcons[reason]}
                    summary={hints[reason]}
                    action={
                      reason === "retry" && retryable.length > 0
                        ? batch(retryable, t("checkResults.retryGroup"), true)
                        : undefined
                    }
                  >
                    <div className="px-3">
                      {group.map((site) => renderSite(site, true))}
                    </div>
                  </ResultGroup>
                )
              )
            })
          ) : (
            <div className="border-t border-border px-3">
              {key === "unsupported" && (
                <InlineMessage role="note" size="sm" className="mt-density-2">
                  {t("checkResults.unsupportedHint")}
                </InlineMessage>
              )}
              {shown.map((site) => renderSite(site, true))}
              {canExpandHealthy && (
                <Button
                  variant="link"
                  size="xs"
                  className="my-density-2"
                  onClick={() => setShowAllHealthy(!showAllHealthy)}
                >
                  {showAllHealthy
                    ? t("checkResults.showFewer")
                    : t("checkResults.showMore", {
                        count: rows.length - healthyPreviewSize,
                      })}
                </Button>
              )}
            </div>
          )}
        </ResultGroup>
      </div>
    )
  }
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
            {checkGroupOrder.map((key) => {
              const [Icon, tone] = checkGroupIcons[key]
              return (
                sites[key].length > 0 && (
                  <button
                    key={key}
                    type="button"
                    onClick={(event) => show(key, event.currentTarget)}
                    className={cn(
                      "rounded-sm px-2 py-1 text-left hover:bg-muted",
                      key === "failed"
                        ? "bg-destructive-soft text-destructive-soft-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    <Icon
                      className={cn("mr-1 inline size-3.5", tone)}
                      aria-hidden="true"
                    />
                    {sites[key].length} {labels.groups[key]}
                    {key === "failed" && (
                      <span className="text-xs">
                        {" "}
                        ({failureSummary(failures)})
                      </span>
                    )}
                  </button>
                )
              )
            })}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {recoverable.length > 0 &&
              batch(recoverable, t("checkResults.retryRecoverable"), true)}
            <Button
              size="xs"
              variant="outline"
              onClick={(event) => show(undefined, event.currentTarget)}
            >
              {t("checkResults.viewResults")}
            </Button>
          </div>
        </div>
      )}
      {!open && message && <div className="mb-density-2">{message}</div>}
      {selectedSites.length > 0 && (
        <section
          aria-labelledby={scopeTitle}
          className="mb-density-3 rounded-lg border border-border bg-surface-subtle px-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-border py-density-1">
            <h2
              id={scopeTitle}
              className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground"
            >
              <ListFilter className="size-3.5" aria-hidden="true" />
              {t("checkResults.currentSite")}
            </h2>
            <Button
              variant="link"
              size="xs"
              leftIcon={<ArrowLeft className="size-3.5" />}
              onClick={onBack}
            >
              {t("checkResults.back")}
            </Button>
          </div>
          {selectedSites.map((site) => renderSite(site, false))}
        </section>
      )}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-full gap-0 p-0 sm:max-w-[37.5rem]"
          data-testid="site-announcements-check-drawer"
          onOpenAutoFocus={(event) => {
            const target =
              entryGroup.current && groupNodes.current[entryGroup.current]
            const trigger =
              target && target.querySelector<HTMLButtonElement>("h3 button")
            if (!trigger) return
            event.preventDefault()
            trigger.focus({ preventScroll: true })
            trigger.scrollIntoView?.({ block: "start" })
          }}
          onCloseAutoFocus={(event) => {
            const opener = openerRef.current
            openerRef.current = null
            if (!opener?.isConnected) return
            event.preventDefault()
            opener.focus({ preventScroll: true })
          }}
        >
          <SheetHeader className="shrink-0 border-b border-border pr-12">
            <SheetTitle>{t("checkResults.title")}</SheetTitle>
            <SheetDescription>
              {t("checkResults.subtitle", { count: status.length })}
            </SheetDescription>
          </SheetHeader>
          <div className="max-h-[50vh] shrink-0 overflow-y-auto">
            <AnnouncementCheckFilters
              sites={status}
              groups={sites}
              failures={failures}
              filters={filters}
              activeCount={activeCount}
              matchCount={matching.length}
              onChange={changeFilters}
            />
          </div>
          <div
            ref={resultsRef}
            className="min-h-0 flex-1 space-y-density-2 overflow-y-auto bg-surface-subtle px-4 py-density-3"
          >
            {sites.failed.length > 0 &&
              (!filters.statuses.length ||
                filters.statuses.includes("failed")) && (
                <div className="flex flex-wrap gap-2">
                  {batch(visible.failed, t("checkResults.retryVisible"))}
                  {batch(sites.failed, t("checkResults.retryAll"))}
                </div>
              )}
            {message}
            {matching.length > 0 ? (
              checkGroupOrder.map(renderGroup)
            ) : (
              <InlineMessage
                role="note"
                icon={<Search className="size-4" />}
                className="my-density-4 justify-center py-density-4"
              >
                {status.length
                  ? t("checkResults.noMatches")
                  : t("checkResults.empty")}
              </InlineMessage>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
