import type { TFunction } from "i18next"
import { ChevronRight, X } from "lucide-react"
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { SegmentedControl } from "~/components/SegmentedControl"
import { Input } from "~/components/ui"
import { Button } from "~/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "~/components/ui/dialog"
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "~/components/ui/popover"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { ObservationWindow } from "~/features/AccountManagement/components/ObservationWindow"
import {
  getSiteDayBaseline,
  getSiteDayGroupOptions,
  groupSiteDayReadings,
  SITE_DAY_GROUPS,
  type SiteDayBuckets,
  type SiteDayGroup,
  type SiteDayUsagePanelReading,
} from "~/features/UsageAnalytics/siteDayUsageModel"
import { SiteDayUsageRow } from "~/features/UsageAnalytics/SiteDayUsageRow"
import {
  ASSET_KINDS,
  FINANCIAL_COVERAGE,
} from "~/services/amounts/financialConstants"
import { getDisplayCurrency } from "~/services/preferences/currencyDisplay"
import { ACCOUNT_TODAY_METRIC_REASONS } from "~/types/accountTodayStats"
import { formatTokenCount } from "~/utils/core/formatters"
import {
  formatBalanceAmount,
  formatCurrencyDisplayAmount,
} from "~/utils/core/money"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

export type { SiteDayUsagePanelReading } from "~/features/UsageAnalytics/siteDayUsageModel"

const SITE_DAY_MODES = {
  Inline: "inline",
  Popover: "popover",
  Hotspot: "hotspot",
} as const

type SiteDayMode = (typeof SITE_DAY_MODES)[keyof typeof SITE_DAY_MODES]

const triggerClass =
  "h-auto min-h-8 justify-start whitespace-normal px-1 text-left text-xs"

interface SiteDayUsagePanelProps {
  readings: readonly SiteDayUsagePanelReading[]
  mode: SiteDayMode
  focusLimit: number
  onAccountAction?: (accountId: string) => void
}

/** Presents site-day readings consistently across the options page, popup and filtered summary. */
export function SiteDayUsagePanel({
  readings,
  mode,
  focusLimit,
  onAccountAction,
}: SiteDayUsagePanelProps) {
  const { t, i18n } = useTranslation([
    "account",
    "common",
    "optionsOverview",
    "usageAnalytics",
  ])
  const { currencyType, currencyDisplay = currencyType } =
    useUserPreferencesContext()
  const displayCurrency = getDisplayCurrency(currencyDisplay, currencyType)
  const [isOpen, setIsOpen] = useState(false)
  const [search, setSearch] = useState("")
  const [group, setGroup] = useState<SiteDayGroup>(SITE_DAY_GROUPS.All)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const openerRef = useRef<HTMLButtonElement | null>(null)
  const pendingAccountActionRef = useRef<string | null>(null)
  const detailsId = useId()
  const buckets = useMemo(() => groupSiteDayReadings(readings), [readings])
  const baseline = getSiteDayBaseline(readings)
  const canSearch = readings.length > 8
  const query = canSearch ? search.trim().toLocaleLowerCase(i18n.language) : ""
  const hasDetails =
    readings.length > Math.min(focusLimit, buckets.active.length)
  const isExpanded = hasDetails && isOpen
  const allZero = readings.length > 0 && buckets.zero.length === readings.length
  const detailsLabel = t("optionsOverview:usage.siteDay")
  const triggerLabel = isExpanded
    ? t("optionsOverview:usage.hideAllSites")
    : allZero
      ? t("optionsOverview:usage.allSitesNoUsage", { count: readings.length })
      : t("optionsOverview:usage.showAllSites", { count: readings.length })

  /** Updates disclosure state and clears search after closing the details. */
  function changeOpen(open: boolean) {
    setIsOpen(open)
    if (!open) setSearch("")
  }

  /** Clears an active search on Escape and reports whether it consumed the key. */
  function clearSearchOnEscape(event: { preventDefault: () => void }) {
    if (!canSearch || !search) return false
    event.preventDefault()
    setSearch("")
    return true
  }

  /** Defers account navigation until the modal detail layer has closed. */
  function closeDetailsBeforeAccountAction(accountId: string) {
    pendingAccountActionRef.current = accountId
    changeOpen(false)
  }

  /** Opens the queued account editor after Radix releases the detail modal. */
  function handleDetailsCloseAutoFocus(event: Event) {
    const accountId = pendingAccountActionRef.current
    if (accountId) {
      event.preventDefault()
      pendingAccountActionRef.current = null
      openerRef.current = null
      onAccountAction?.(accountId)
      return
    }
    event.preventDefault()
    openerRef.current?.focus()
    openerRef.current = null
  }

  const renderRow = (reading: SiteDayUsagePanelReading) => (
    <SiteDayUsageRow
      key={reading.id}
      reading={reading}
      baseline={baseline}
      locale={i18n.language}
      displayCurrency={displayCurrency}
      t={t}
      onAccountAction={
        mode === SITE_DAY_MODES.Hotspot && onAccountAction
          ? closeDetailsBeforeAccountAction
          : onAccountAction
      }
    />
  )

  useEffect(() => {
    if (!hasDetails) setIsOpen(false)
  }, [hasDetails])

  const details = (
    <SiteDayDetails
      buckets={buckets}
      search={search}
      query={query}
      locale={i18n.language}
      canSearch={canSearch}
      group={group}
      options={getSiteDayGroupOptions(buckets, t, readings.length)}
      setSearch={setSearch}
      setGroup={setGroup}
      renderRow={renderRow}
      t={t}
      scrollable={mode === SITE_DAY_MODES.Hotspot}
    />
  )

  /** Opens the details popover with the requested group already selected. */
  function openDetails(
    opener: HTMLButtonElement,
    selectedGroup: SiteDayGroup = SITE_DAY_GROUPS.All,
  ) {
    openerRef.current = opener
    setGroup(selectedGroup)
    setIsOpen(true)
  }

  if (mode === SITE_DAY_MODES.Hotspot) {
    const leader = buckets.active[0]
    const hasConfirmedZeroWithoutActiveUsage =
      buckets.active.length === 0 && buckets.zero.length > 0
    const pendingCount = readings.filter(
      (reading) =>
        reading.unavailableReason ===
        ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified,
    ).length
    const failedCount = readings.filter(
      (reading) =>
        reading.unavailableReason ===
        ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
    ).length
    const otherUnknownCount = buckets.unknown.filter(
      (reading) =>
        reading.unavailableReason !==
          ACCOUNT_TODAY_METRIC_REASONS.LegacyUnclassified &&
        reading.unavailableReason !==
          ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
    ).length
    const hasPartialCost = readings.some(
      (reading) => reading.costCoverage === FINANCIAL_COVERAGE.Partial,
    )
    const leaderValue = leader?.cost
      ? leader.cost.asset.kind === ASSET_KINDS.Currency
        ? formatBalanceAmount(
            leader.cost,
            i18n.language,
            displayCurrency,
            leader.exchangeRate,
          )
        : formatCurrencyDisplayAmount(
            leader.cost,
            i18n.language,
            displayCurrency,
            leader.exchangeRate,
          )
      : leader?.tokens
        ? `${formatTokenCount(leader.tokens)} ${t("usageAnalytics:summary.totalTokens")}`
        : leader?.requests
          ? `${formatTokenCount(leader.requests)} ${t("usageAnalytics:summary.requests")}`
          : undefined

    return (
      <section aria-label={detailsLabel} className="@container min-w-0">
        <Dialog open={isOpen} onOpenChange={changeOpen}>
          <div className="flex min-w-0 flex-wrap items-center gap-1 rounded-lg bg-muted/30 p-1">
            <Button
              type="button"
              variant="ghost"
              className="min-h-8 min-w-0 grow basis-full justify-start gap-x-1.5 px-1.5 text-left text-xs @min-[22rem]:grow @min-[22rem]:basis-auto"
              aria-expanded={isExpanded}
              aria-haspopup="dialog"
              onClick={(event) => openDetails(event.currentTarget)}
            >
              <span className="min-w-0 truncate text-muted-foreground">
                {allZero
                  ? t("optionsOverview:usage.hotspot.noUsage")
                  : hasConfirmedZeroWithoutActiveUsage
                    ? t("optionsOverview:usage.hotspot.noUsageWithExceptions", {
                        count: buckets.zero.length,
                      })
                    : leader
                      ? `${t("optionsOverview:usage.hotspot.leader")} ${leader.label}`
                      : t("optionsOverview:usage.siteGroups.unknownHeading")}
              </span>
              {leaderValue && (
                <span className="shrink-0 font-semibold text-foreground tabular-nums">
                  {leaderValue}
                </span>
              )}
              {leader && (
                <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">
                  {t("optionsOverview:usage.siteGroups.active", {
                    number: buckets.active.length,
                  })}
                </span>
              )}
              {hasPartialCost && (
                <span className="shrink-0 rounded-full bg-warning-soft px-1.5 py-0.5 text-2xs text-warning-soft-foreground">
                  {t("account:todayMetricAvailability.partial")}
                </span>
              )}
            </Button>
            {pendingCount > 0 && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={t("optionsOverview:usage.hotspot.pendingRefresh", {
                  number: pendingCount,
                })}
                className="h-auto min-h-7 shrink-0 rounded-full bg-warning-soft px-1.5 py-0.5 text-2xs text-warning-soft-foreground hover:bg-warning-soft-hover"
                onClick={(event) =>
                  openDetails(event.currentTarget, SITE_DAY_GROUPS.Unknown)
                }
              >
                {t("optionsOverview:usage.hotspot.pendingRefresh", {
                  number: pendingCount,
                })}
              </Button>
            )}
            {failedCount > 0 && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={t("optionsOverview:usage.hotspot.requestFailed", {
                  number: failedCount,
                })}
                className="h-auto min-h-7 shrink-0 rounded-full bg-destructive-soft px-1.5 py-0.5 text-2xs text-destructive-soft-foreground hover:bg-destructive-soft-hover"
                onClick={(event) =>
                  openDetails(event.currentTarget, SITE_DAY_GROUPS.Unknown)
                }
              >
                {t("optionsOverview:usage.hotspot.requestFailed", {
                  number: failedCount,
                })}
              </Button>
            )}
            {otherUnknownCount > 0 && (
              <Button
                type="button"
                size="xs"
                variant="ghost"
                aria-label={t("optionsOverview:usage.siteGroups.unknown", {
                  number: otherUnknownCount,
                })}
                className="h-auto min-h-7 shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground"
                onClick={(event) =>
                  openDetails(event.currentTarget, SITE_DAY_GROUPS.Unknown)
                }
              >
                {t("optionsOverview:usage.siteGroups.unknown", {
                  number: otherUnknownCount,
                })}
              </Button>
            )}
            <Button
              type="button"
              size="xs"
              variant="ghost"
              aria-label={t("optionsOverview:usage.hotspot.details", {
                count: readings.length,
              })}
              className="ml-auto min-h-8 shrink-0 gap-1 px-1.5 text-xs text-primary"
              aria-expanded={isExpanded}
              aria-haspopup="dialog"
              onClick={(event) => openDetails(event.currentTarget)}
            >
              {t("optionsOverview:usage.hotspot.details", {
                count: readings.length,
              })}
              <ChevronRight aria-hidden="true" className="size-3" />
            </Button>
          </div>
          <DialogContent
            showCloseButton={false}
            aria-describedby={undefined}
            className="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100%-1rem)] max-w-none flex-col gap-2 overflow-hidden p-3 sm:max-w-none"
            onEscapeKeyDown={clearSearchOnEscape}
            onCloseAutoFocus={handleDetailsCloseAutoFocus}
          >
            <div className="flex shrink-0 items-center justify-between gap-2">
              <DialogTitle className="text-sm">{detailsLabel}</DialogTitle>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={t("common:actions.close")}
                onClick={() => changeOpen(false)}
              >
                <X aria-hidden="true" />
              </Button>
            </div>
            {(baseline.reportedDay ||
              baseline.observedAt !== undefined ||
              baseline.window) && (
              <div className="flex shrink-0 flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
                {baseline.reportedDay && (
                  <span>
                    {t("optionsOverview:usage.providerReportingDay")}{" "}
                    {baseline.reportedDay}
                  </span>
                )}
                {baseline.observedAt !== undefined && (
                  <DateTime
                    value={new Date(baseline.observedAt)}
                    mode={TIME_DISPLAY_MODES.Relative}
                    className="text-xs text-muted-foreground"
                    children={(time) =>
                      t("account:financial.observedAtRelative", { time })
                    }
                  />
                )}
                {baseline.window && (
                  <ObservationWindow window={baseline.window} />
                )}
              </div>
            )}
            {details}
          </DialogContent>
        </Dialog>
      </section>
    )
  }

  return (
    <section
      aria-label={detailsLabel}
      className="min-w-0 space-y-2 border-t border-border pt-3"
    >
      <div>
        <h3 className="text-sm font-semibold text-foreground">
          {t("optionsOverview:usage.siteDayFocus")}
        </h3>
        {readings.length > 0 && (
          <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted-foreground">
            <span>
              {t("optionsOverview:usage.providerReportingDay")}
              {baseline.reportedDay ? ` ${baseline.reportedDay}` : ""}
            </span>
            {baseline.observedAt !== undefined && (
              <DateTime
                value={new Date(baseline.observedAt)}
                mode={TIME_DISPLAY_MODES.Relative}
                className="text-xs text-muted-foreground"
                children={(time) =>
                  t("account:financial.observedAtRelative", { time })
                }
              />
            )}
            {baseline.window && <ObservationWindow window={baseline.window} />}
          </div>
        )}
      </div>
      {readings.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {t("optionsOverview:usage.noSiteDayUsage")}
        </p>
      )}
      {(mode === SITE_DAY_MODES.Popover || !isOpen) &&
        buckets.active.length > 0 && (
          <ul className="divide-y divide-border">
            {buckets.active.slice(0, focusLimit).map(renderRow)}
          </ul>
        )}
      {!isOpen && buckets.unknown.length > 0 && (
        <p className="text-xs font-medium text-muted-foreground">
          {t("optionsOverview:usage.siteGroups.unknown", {
            number: buckets.unknown.length,
          })}
        </p>
      )}
      {hasDetails &&
        (mode === SITE_DAY_MODES.Popover ? (
          <Popover open={isOpen} onOpenChange={changeOpen}>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className={triggerClass}
              >
                {triggerLabel}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              align="start"
              collisionPadding={8}
              aria-labelledby={detailsId}
              className="w-[min(24rem,calc(100vw-1rem))] space-y-2 p-3"
              onEscapeKeyDown={clearSearchOnEscape}
            >
              <div className="flex items-center justify-between gap-2">
                <PopoverTitle id={detailsId}>{detailsLabel}</PopoverTitle>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8"
                  aria-label={t("common:actions.close")}
                  onClick={() => changeOpen(false)}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
              {details}
            </PopoverContent>
          </Popover>
        ) : (
          <div
            className="space-y-2"
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !isOpen || event.defaultPrevented)
                return
              event.stopPropagation()
              if (clearSearchOnEscape(event)) return
              event.preventDefault()
              changeOpen(false)
              triggerRef.current?.focus()
            }}
          >
            <Button
              ref={triggerRef}
              type="button"
              size="xs"
              variant="ghost"
              aria-expanded={isOpen}
              aria-controls={isOpen ? detailsId : undefined}
              className={triggerClass}
              onClick={() => changeOpen(!isOpen)}
            >
              {triggerLabel}
            </Button>
            {isOpen && <div id={detailsId}>{details}</div>}
          </div>
        ))}
    </section>
  )
}

/** Renders the searchable groups, keeping confirmed-zero rows collapsed in All. */
function SiteDayDetails({
  buckets,
  search,
  query,
  locale,
  canSearch,
  group,
  options,
  setSearch,
  setGroup,
  renderRow,
  t,
  scrollable = false,
}: {
  buckets: SiteDayBuckets
  search: string
  query: string
  locale: string
  canSearch: boolean
  group: SiteDayGroup
  options: ReturnType<typeof getSiteDayGroupOptions>
  setSearch: (value: string) => void
  setGroup: (value: SiteDayGroup) => void
  renderRow: (reading: SiteDayUsagePanelReading) => ReactNode
  t: TFunction
  scrollable?: boolean
}) {
  const [showZero, setShowZero] = useState(false)
  const zeroId = useId()
  const sections = [
    {
      group: SITE_DAY_GROUPS.Active,
      label: t("optionsOverview:usage.siteGroups.activeHeading"),
    },
    {
      group: SITE_DAY_GROUPS.Unknown,
      label: t("optionsOverview:usage.siteGroups.unknownHeading"),
    },
    {
      group: SITE_DAY_GROUPS.Zero,
      label: t("optionsOverview:usage.siteGroups.zeroHeading"),
    },
  ]
    .filter(
      (section) => group === SITE_DAY_GROUPS.All || group === section.group,
    )
    .map((section) => ({
      ...section,
      rows: buckets[section.group].filter((row) =>
        row.label.toLocaleLowerCase(locale).includes(query),
      ),
    }))
    .filter((section) => section.rows.length > 0)

  return (
    <div
      className={
        scrollable
          ? "@container flex min-h-0 flex-1 flex-col gap-2"
          : "@container space-y-2"
      }
    >
      {canSearch && (
        <Input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          onClear={() => setSearch("")}
          clearButtonLabel={t("common:actions.clear")}
          placeholder={t("optionsOverview:usage.searchSites")}
          aria-label={t("optionsOverview:usage.searchSites")}
          className="h-8 shrink-0 text-xs [&::-webkit-search-cancel-button]:hidden"
        />
      )}
      <SegmentedControl
        value={group}
        onValueChange={setGroup}
        options={options}
        size="sm"
        layout="fill"
        className="grid shrink-0 grid-cols-2 gap-1 @min-[22rem]:grid-cols-4 [&>button]:min-w-0 [&>button]:text-xs"
        aria-label={t("optionsOverview:usage.siteGroups.label")}
      />
      <div
        className={
          scrollable
            ? "min-h-0 flex-1 space-y-2 overflow-y-auto"
            : "max-h-[min(20rem,48vh)] space-y-2 overflow-y-auto"
        }
      >
        {sections.map((section) => {
          const collapsible =
            group === SITE_DAY_GROUPS.All &&
            section.group === SITE_DAY_GROUPS.Zero &&
            !query
          return (
            <div key={section.group}>
              {collapsible ? (
                <button
                  type="button"
                  className="flex min-h-8 w-full items-center gap-1 text-left text-xs font-semibold text-secondary-foreground hover:text-foreground"
                  aria-expanded={showZero}
                  aria-controls={showZero ? zeroId : undefined}
                  onClick={() => setShowZero((open) => !open)}
                >
                  <ChevronRight
                    aria-hidden="true"
                    className={showZero ? "size-3 rotate-90" : "size-3"}
                  />
                  {t("optionsOverview:usage.showZeroSites", {
                    count: section.rows.length,
                  })}
                </button>
              ) : (
                group === SITE_DAY_GROUPS.All && (
                  <h4 className="pb-0.5 text-xs font-semibold text-secondary-foreground">
                    {section.label}
                  </h4>
                )
              )}
              {(!collapsible || showZero) && (
                <ul
                  id={collapsible ? zeroId : undefined}
                  className="divide-y divide-border"
                >
                  {section.rows.map(renderRow)}
                </ul>
              )}
            </div>
          )
        })}
        {sections.length === 0 && (
          <p className="text-xs text-muted-foreground">
            {t("optionsOverview:usage.noSiteSearchResults")}
          </p>
        )}
      </div>
    </div>
  )
}
