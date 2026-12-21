import { isEqual } from "lodash-es"
import { ChevronDown, TriangleAlert } from "lucide-react"
import { memo, useId, useState } from "react"
import { useTranslation } from "react-i18next"

import { Badge, Button } from "~/components/ui"
import {
  MODEL_LIST_ACCOUNT_ERROR_TYPES,
  type ModelListAccountErrorType,
} from "~/features/ModelList/catalog/modelDataStates"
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
  activeAccountIds?: string[]
  onRetry?: () => void
  onAccountClick?: (accountId: string) => void
}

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
  onAccountClick,
}: {
  item: AccountSummaryItem
  isActive: boolean
  onAccountClick: AccountSummaryBarProps["onAccountClick"]
}) {
  const { t } = useTranslation("modelList")

  const getStatusPresentation = (
    item: AccountSummaryItem,
  ): StatusPresentation => {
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

    return {
      label: t("accountSummary.models", { count: item.count }),
      className: "text-success-text",
    }
  }

  const statusPresentation = getStatusPresentation(item)

  if (isUnavailable(item) && !isActive) {
    return (
      <span
        className="inline-flex items-baseline gap-1"
        title={statusPresentation.title}
      >
        <span className="font-medium">{item.name}</span>
        <span className={statusPresentation.className}>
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
      className="max-w-56 shrink-0 cursor-pointer"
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
        <span className={cn("ml-1", statusPresentation.className)}>
          {item.errorType || item.isLoading
            ? statusPresentation.label
            : item.count}
        </span>
      </button>
    </Badge>
  )
}, isEqual)

/**
 * Shows clickable badges summarizing model counts per account.
 * @param props Component props.
 * @param props.items Accounts with model counts and error states.
 * @param props.activeAccountIds Currently highlighted account ids.
 * @param props.onAccountClick Callback when a badge is clicked.
 * @returns Card containing account summary badges or null when empty.
 */
export function AccountSummaryBar({
  items,
  activeAccountIds = [],
  onRetry,
  onAccountClick,
}: AccountSummaryBarProps) {
  const { t } = useTranslation("modelList")
  const [isExpanded, setIsExpanded] = useState(false)
  const failureRegionId = useId()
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
  const showDetails = isExpanded && foldedItems.length > 0
  const foldedIds = new Set(foldedItems.map((item) => item.accountId))
  const visibleItems = items.filter((item) => !foldedIds.has(item.accountId))

  /** Uses the same account control in both visible and expanded groups. */
  const renderAccountBadge = (item: AccountSummaryItem) => (
    <AccountSummaryBadge
      key={item.accountId}
      item={item}
      isActive={activeAccountIdSet.has(item.accountId)}
      onAccountClick={onAccountClick}
    />
  )

  return (
    <>
      {onRetry && failedItems.length > 0 && (
        <span role="alert" className="sr-only">
          {t("accountSummary.incomplete")} ·{" "}
          {failedItems.map((item) => item.name).join(", ")}
        </span>
      )}
      <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1 text-xs">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          {visibleItems.map(renderAccountBadge)}
        </div>
        {foldedItems.length > 0 && (
          <Badge asChild variant="warning" className="max-w-[55%] shrink-0">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-controls={isExpanded ? failureRegionId : undefined}
              onClick={() => setIsExpanded((expanded) => !expanded)}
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
              <ChevronDown
                aria-hidden="true"
                className={cn(isExpanded && "rotate-180")}
              />
            </button>
          </Badge>
        )}
        {onRetry && failedItems.length > 0 && (
          <Button
            type="button"
            size="sm"
            variant="link"
            className="h-auto min-h-0 shrink-0 p-1 text-xs"
            onClick={onRetry}
          >
            {t("common:actions.retry")}
          </Button>
        )}
      </div>
      {showDetails && (
        <div
          role="group"
          aria-label={t("accountSummary.unavailableAccounts", {
            count: foldedItems.length,
          })}
          id={failureRegionId}
          className="mt-1 max-h-[16dvh] min-w-0 space-y-1 overflow-auto text-xs wrap-anywhere text-warning-text"
        >
          {foldedItems.map((item) => (
            <div key={item.accountId}>
              {renderAccountBadge(item)}
              {item.errorMessage && (
                <span className="max-sm:block sm:ml-1">
                  {item.errorMessage}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}
