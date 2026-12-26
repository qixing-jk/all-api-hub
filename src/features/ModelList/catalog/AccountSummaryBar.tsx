import { isEqual } from "lodash-es"
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  TriangleAlert,
} from "lucide-react"
import { memo, useId, useLayoutEffect, useState, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Alert, Badge, Button, Input } from "~/components/ui"
import {
  MODEL_LIST_ACCOUNT_ERROR_TYPES,
  type ModelListAccountErrorType,
} from "~/features/ModelList/catalog/modelDataStates"
import { useHorizontalScrollControls } from "~/hooks/useHorizontalScrollControls"
import { cn } from "~/lib/utils"

interface AccountSummaryItem {
  accountId: string
  name: string
  count: number
  /** Whether the query retains data, independent of the current model filters. */
  hasData?: boolean
  isLoading?: boolean
  errorType?: ModelListAccountErrorType
  errorMessage?: string
}

interface AccountSummaryBarProps {
  items: AccountSummaryItem[]
  fallbackAccounts?: { id: string; name: string }[]
  activeAccountIds?: string[]
  onRetry?: () => void
  onAccountClick?: (accountId: string) => void
}

const SOURCE_PANELS = {
  FAILURES: "failures",
  CATALOG: "catalog",
} as const
type SourcePanel = (typeof SOURCE_PANELS)[keyof typeof SOURCE_PANELS]

interface StatusPresentation {
  label: string
  className: string
  title?: string
}

const isUnavailable = (item: AccountSummaryItem) =>
  !item.isLoading && item.hasData === false && Boolean(item.errorType)

/** Renders one account filter and owns its status presentation. */
const AccountSummaryBadge = memo(function AccountSummaryBadge({
  item,
  isActive,
  isFallback,
  onAccountClick,
}: {
  item: AccountSummaryItem
  isActive: boolean
  isFallback?: boolean
  onAccountClick?: AccountSummaryBarProps["onAccountClick"]
}) {
  const { t } = useTranslation("modelList")

  const getStatusPresentation = (): StatusPresentation => {
    if (item.isLoading) {
      return {
        label: t("accountSummary.loading"),
        className: "text-warning-text",
      }
    }

    if (item.errorType === MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED) {
      return {
        label: t("accountSummary.loadFailed"),
        className: "text-destructive-text",
        title: item.errorMessage,
      }
    }

    if (item.errorType === MODEL_LIST_ACCOUNT_ERROR_TYPES.INVALID_FORMAT) {
      return {
        label: t("accountSummary.incompatible"),
        className: "text-destructive-text",
        title: item.errorMessage,
      }
    }

    if (item.errorType === MODEL_LIST_ACCOUNT_ERROR_TYPES.UNSUPPORTED_SOURCE) {
      return {
        label: t("accountSummary.unsupported"),
        className: "text-info-text",
        title: item.errorMessage,
      }
    }

    if (item.errorType === MODEL_LIST_ACCOUNT_ERROR_TYPES.PARTIAL_LOAD_FAILED) {
      return {
        label: t("accountSummary.partialLoadFailed"),
        className: "text-warning-text",
        title: item.errorMessage,
      }
    }

    if (isFallback) {
      return {
        label: t("providerCatalogFallbackNotice.badge"),
        className: "text-warning-text",
      }
    }

    return {
      label: t("accountSummary.models", { count: item.count }),
      className: "text-success-text",
    }
  }

  const statusPresentation = getStatusPresentation()

  if (isUnavailable(item) && !isActive) {
    return (
      <span
        className="inline-flex max-w-full items-baseline gap-1"
        title={statusPresentation.title}
      >
        <span className="font-medium">{item.name}</span>
        <span
          className={cn(
            "shrink-0 whitespace-nowrap",
            statusPresentation.className,
          )}
        >
          {statusPresentation.label}
        </span>
      </span>
    )
  }

  return (
    <Badge
      asChild
      variant={isActive ? "default" : "secondary"}
      size="default"
      className="max-w-56 shrink-0 cursor-pointer whitespace-nowrap"
      title={statusPresentation.title}
      aria-label={
        statusPresentation.title
          ? `${item.name} ${statusPresentation.label} ${statusPresentation.title}`
          : `${item.name} ${statusPresentation.label}`
      }
    >
      <button
        type="button"
        aria-pressed={isActive}
        onClick={() => onAccountClick?.(item.accountId)}
      >
        <span className="truncate font-medium">{item.name}</span>
        <span className={cn("ms-1 shrink-0", statusPresentation.className)}>
          {item.errorType || item.isLoading || isFallback
            ? statusPresentation.label
            : item.count}
        </span>
      </button>
    </Badge>
  )
}, isEqual)

/** Search only the disclosed errors, keeping retry and account filters independent. */
function FailureDetails({
  items,
  id,
}: {
  items: AccountSummaryItem[]
  id: string
}) {
  const { t } = useTranslation("modelList")
  const [query, setQuery] = useState("")
  const searchable = items.length > 1
  const needle = searchable ? query.trim().toLowerCase() : ""
  const matches = needle
    ? items.filter(
        ({ name, errorMessage }) =>
          name.toLowerCase().includes(needle) ||
          errorMessage?.toLowerCase().includes(needle),
      )
    : items
  const label = t("accountSummary.searchErrors")
  return (
    <div
      role="group"
      aria-label={t("accountSummary.unavailableAccounts", {
        count: items.length,
      })}
      id={id}
      className="mt-1 min-w-0 rounded-md bg-card px-3 text-xs wrap-anywhere"
    >
      {searchable && (
        <div className="pt-2">
          <Input
            type="search"
            size="sm"
            aria-label={label}
            placeholder={label}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      )}
      <div className="max-h-[20dvh] divide-y divide-border-subtle overflow-auto">
        {matches.map((item) => (
          <div key={item.accountId} className="py-1.5">
            <AccountSummaryBadge item={item} isActive={false} />
            {item.errorMessage && (
              <span className="text-muted-foreground max-sm:block sm:ms-2">
                {item.errorMessage}
              </span>
            )}
          </div>
        ))}
        {!matches.length && (
          <p role="status" className="py-2 text-muted-foreground">
            {t("accountSummary.noMatches")}
          </p>
        )}
      </div>
    </div>
  )
}

/** Keep both arrows mounted while scrolling so the viewport keeps its width. */
function AccountFilterStrip({ children }: { children: ReactNode }) {
  const { t } = useTranslation("modelList")
  const {
    scrollRef,
    canScrollLeft,
    canScrollRight,
    scrollLeft,
    scrollRight,
    updateScrollState,
  } = useHorizontalScrollControls<HTMLDivElement>()
  useLayoutEffect(updateScrollState, [children, updateScrollState])
  const scrollable = canScrollLeft || canScrollRight
  return (
    <div className="flex min-w-0 flex-[1_1_15rem] items-center">
      {scrollable && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="w-6 shrink-0"
          aria-label={t("accountSummary.scrollLeft")}
          disabled={!canScrollLeft}
          onClick={scrollLeft}
        >
          <ChevronLeft aria-hidden />
        </Button>
      )}
      <div
        ref={scrollRef}
        className="scrollbar-hide flex min-w-0 flex-1 items-center gap-1 overflow-x-auto p-0.5 whitespace-nowrap"
      >
        {children}
      </div>
      {scrollable && (
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="w-6 shrink-0"
          aria-label={t("accountSummary.scrollRight")}
          disabled={!canScrollRight}
          onClick={scrollRight}
        >
          <ChevronRight aria-hidden />
        </Button>
      )}
    </div>
  )
}

/** Link each summary badge to its details only while the panel is mounted. */
function SourcePanelToggle({
  panel,
  expanded,
  regionId,
  onToggle,
  children,
}: {
  panel: SourcePanel
  expanded: boolean
  regionId: string
  onToggle: (panel: SourcePanel) => void
  children: ReactNode
}) {
  return (
    <Badge
      asChild
      variant={panel === SOURCE_PANELS.FAILURES ? "destructive" : "warning"}
      className="max-w-full cursor-pointer px-2"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={expanded ? regionId : undefined}
        onClick={() => onToggle(panel)}
      >
        {children}
        <ChevronDown aria-hidden className={cn(expanded && "rotate-180")} />
      </button>
    </Badge>
  )
}

/** Account filters and mutually exclusive source diagnostics. */
export function AccountSummaryBar({
  items,
  fallbackAccounts = [],
  activeAccountIds = [],
  onRetry,
  onAccountClick,
}: AccountSummaryBarProps) {
  const { t } = useTranslation("modelList")
  const [panel, setPanel] = useState<SourcePanel>()
  const failureRegionId = useId()
  const catalogRegionId = useId()
  const fallbackIds = new Set(fallbackAccounts.map(({ id }) => id))
  const activeAccountIdSet = new Set(activeAccountIds)

  if (!items || items.length === 0) {
    return null
  }

  const failedItems = items.filter((item) => !item.isLoading && item.errorType)

  const allUnavailable = items.every(isUnavailable)
  const foldedItems = items.filter(
    (item) =>
      !allUnavailable &&
      isUnavailable(item) &&
      !activeAccountIdSet.has(item.accountId),
  )
  const singleFailure = foldedItems.length === 1 ? foldedItems[0] : undefined
  const showDetails = panel === SOURCE_PANELS.FAILURES && foldedItems.length > 0
  const showCatalog =
    panel === SOURCE_PANELS.CATALOG && fallbackAccounts.length > 0
  const foldedIds = new Set(foldedItems.map((item) => item.accountId))
  const visibleItems = items.filter((item) => !foldedIds.has(item.accountId))

  const canRetry = onRetry && failedItems.length > 0
  const togglePanel = (next: SourcePanel) =>
    setPanel(panel === next ? undefined : next)

  return (
    <>
      {canRetry && (
        <span role="alert" className="sr-only">
          {t("accountSummary.incomplete")} ·{" "}
          {failedItems.map((item) => item.name).join(", ")}
        </span>
      )}
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs">
        <AccountFilterStrip>
          {visibleItems.map((item) => (
            <AccountSummaryBadge
              key={item.accountId}
              item={item}
              isActive={activeAccountIdSet.has(item.accountId)}
              isFallback={fallbackIds.has(item.accountId)}
              onAccountClick={onAccountClick}
            />
          ))}
        </AccountFilterStrip>
        {canRetry && (
          <Button
            type="button"
            size="sm"
            variant="link"
            className="h-auto min-h-0 shrink-0 gap-1 p-1 text-xs sm:order-last"
            onClick={() => onRetry()}
          >
            <RefreshCw aria-hidden className="size-3" />
            {t("common:actions.retry")}
          </Button>
        )}
        {foldedItems.length > 0 && (
          <SourcePanelToggle
            panel={SOURCE_PANELS.FAILURES}
            expanded={showDetails}
            regionId={failureRegionId}
            onToggle={togglePanel}
          >
            <TriangleAlert aria-hidden />
            <span className="truncate">
              {singleFailure?.errorType ===
                MODEL_LIST_ACCOUNT_ERROR_TYPES.LOAD_FAILED &&
              onRetry &&
              !showDetails
                ? singleFailure.name + " · " + t("accountSummary.loadFailed")
                : t("accountSummary.unavailableAccounts", {
                    count: foldedItems.length,
                  })}
            </span>
          </SourcePanelToggle>
        )}
        {fallbackAccounts.length > 0 && (
          <SourcePanelToggle
            panel={SOURCE_PANELS.CATALOG}
            expanded={showCatalog}
            regionId={catalogRegionId}
            onToggle={togglePanel}
          >
            {t("providerCatalogFallbackNotice.summary", {
              total: fallbackAccounts.length,
            })}
          </SourcePanelToggle>
        )}
      </div>
      {showCatalog && (
        <Alert
          id={catalogRegionId}
          variant="warning"
          compact
          className="mt-1 max-h-[28dvh] overflow-auto"
          title={t("providerCatalogFallbackNotice.title")}
          description={t(
            "providerCatalogFallbackNotice.allAccountsDescription",
          )}
        >
          <ul className="mt-1 flex flex-wrap gap-1">
            {fallbackAccounts.map(({ id, name }) => (
              <li key={id} className="max-w-full">
                <Badge
                  asChild
                  variant={activeAccountIdSet.has(id) ? "default" : "warning"}
                  className="max-w-full cursor-pointer wrap-anywhere"
                >
                  <button
                    type="button"
                    aria-pressed={activeAccountIdSet.has(id)}
                    onClick={() => onAccountClick?.(id)}
                  >
                    {name}
                  </button>
                </Badge>
              </li>
            ))}
          </ul>
        </Alert>
      )}
      {showDetails && (
        <FailureDetails items={foldedItems} id={failureRegionId} />
      )}
    </>
  )
}
