import { ChevronDown } from "lucide-react"
import {
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Button } from "~/components/ui"
import { useBalanceAsOf } from "~/features/AccountManagement/data/useBalanceAsOf"
import type { DisplaySiteData } from "~/types"

import { HistoryAge } from "../../FinancialObservationTime"
import { FinancialLedger } from "./FinancialLedger"
import {
  getFinancialSummary,
  type FinancialSummaryInput,
} from "./financialSummary"

const COLLAPSE_KEY = "Escape"

export interface FinancialBalanceDisplayProps extends FinancialSummaryInput {
  activityNote?: string
  syncedAt?: number
  activitySite?: DisplaySiteData
  refreshing: boolean
  onRefresh: () => void
  onVisit?: () => void
  subscriptionDetails?: ReactNode
  usageDetails?: ReactNode
  summary?: ReactNode
}

/** Put the dot in the gap. At each right-aligned line end it falls outside the clipped button. */
export function FinancialSummaryItem({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-flex max-w-full min-w-0 items-center gap-1">
      {children}
      <span aria-hidden className="absolute left-full w-3 text-center">
        ·
      </span>
    </span>
  )
}

/** One anchor and one inline disclosure, shared by every metric in this row. */
export function FinancialBalanceDisplay(props: FinancialBalanceDisplayProps) {
  const { snapshot, manual, allowances, summary } = props
  const { t, i18n } = useTranslation("account")
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement>(null)
  const collapse = () => {
    setExpanded(false)
    const trigger = opener.current?.isConnected
      ? opener.current
      : toggle.current
    trigger?.focus()
  }
  const disclosure = {
    "aria-controls": expanded ? id : undefined,
    "aria-expanded": expanded,
    onClick: (event: MouseEvent<HTMLButtonElement>) => {
      opener.current = event.currentTarget
      setExpanded((value) => !value)
    },
  }
  const timeSources = useMemo(
    () => [
      { balanceSnapshot: snapshot, manualBalanceSnapshot: manual, allowances },
    ],
    [snapshot, manual, allowances],
  )
  const asOf = useBalanceAsOf(timeSources)
  const {
    amount,
    history,
    planHistory,
    title,
    planTitle,
    warning,
    notice,
    planNotice,
    planAttention,
    expired,
    label,
    inactive,
    activationLabel,
    datedActivation,
    showPlanSummary,
    planPrimary,
    planLabel,
    planAmount,
    extra,
    assetLabel,
    attention,
    incomplete,
    plan,
    visit,
    retry,
  } = getFinancialSummary(props, asOf, t, i18n.language)
  const warningDescription = attention
    ? [t("financial.attention"), attention].join(" · ")
    : undefined
  const primaryAttention = planPrimary ? planAttention : expired
  const secondary = amount && notice
  const separator = <span aria-hidden>·</span>
  return (
    <div
      className="contents"
      onKeyDown={(event) => {
        if (expanded && event.key === COLLAPSE_KEY && !event.defaultPrevented) {
          event.stopPropagation()
          collapse()
        }
      }}
    >
      <div className="grid min-w-0 justify-items-end gap-0.5 text-right tabular-nums @max-sm/account-row:contents">
        <div className="flex w-full min-w-0 items-center justify-end gap-1 @max-sm/account-row:col-start-4 @max-sm/account-row:row-start-1 @max-sm/account-row:max-w-[62cqw] @max-sm/account-row:self-start">
          <Button
            variant="ghost"
            size="sm"
            {...disclosure}
            title={title}
            aria-label={[
              label,
              amount,
              warning,
              manual ? t("financial.manual") : undefined,
            ]
              .filter(Boolean)
              .join(" · ")}
            className="h-auto min-h-6 min-w-0 shrink justify-end gap-1 px-0 py-0 text-base font-semibold tracking-tight hover:bg-transparent has-[>svg]:px-0 dark:hover:bg-transparent"
          >
            {amount ? (
              <span className="truncate tabular-nums">{amount}</span>
            ) : (
              <span
                className={
                  primaryAttention
                    ? "truncate text-xs font-semibold text-warning-text"
                    : "truncate text-xs font-medium text-muted-foreground"
                }
              >
                {notice ?? activationLabel ?? planLabel}
              </span>
            )}
          </Button>
          <Tooltip
            anchorAsChild
            content={warningDescription ?? ""}
            positionStrategy="fixed"
            portalContainer={
              typeof document === "undefined" ? undefined : document.body
            }
            disabled={expanded || !warningDescription}
            includeAccessibleDescription={false}
          >
            <Button
              variant="ghost"
              size="sm"
              ref={toggle}
              {...disclosure}
              aria-label={
                expanded
                  ? `${t("ui:dialog.collapse")} · ${t("financial.details")}`
                  : t("financial.details")
              }
              aria-description={warningDescription}
              className="relative h-6 min-h-6 shrink-0 gap-0.5 px-1 text-xs text-muted-foreground has-[>svg]:px-1"
            >
              {/* Both labels reserve the same width so toggling preserves the amount column. */}
              <span className="grid justify-items-end @max-sm/account-row:hidden">
                <span
                  aria-hidden={expanded}
                  className="col-start-1 row-start-1 aria-hidden:invisible"
                >
                  {t("financial.shortDetails")}
                </span>
                <span
                  aria-hidden={!expanded}
                  className="col-start-1 row-start-1 aria-hidden:invisible"
                >
                  {t("ui:dialog.collapse")}
                </span>
              </span>
              <ChevronDown
                aria-hidden
                className={expanded ? "size-4 rotate-180" : "size-4"}
              />
              {warningDescription && (
                <span className="absolute top-1 right-0 size-[5px] shrink-0 rounded-full bg-warning-text" />
              )}
            </Button>
          </Tooltip>
        </div>
        {(history ||
          secondary ||
          summary ||
          showPlanSummary ||
          manual ||
          extra > 0 ||
          assetLabel) && (
          <button
            type="button"
            {...disclosure}
            className="flex w-full min-w-0 cursor-pointer flex-wrap items-center justify-end gap-x-3 gap-y-0.5 overflow-x-clip rounded-sm text-right text-xs wrap-anywhere text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset @max-sm/account-row:col-span-3 @max-sm/account-row:col-start-2 @max-sm/account-row:row-start-3 @max-sm/account-row:w-[calc(100%-1.75rem)] @max-sm/account-row:rounded-none @max-sm/account-row:border-t @max-sm/account-row:border-border/50 @max-sm/account-row:pt-1"
          >
            {history && (
              <FinancialSummaryItem>
                <HistoryAge history={history} />
              </FinancialSummaryItem>
            )}
            {secondary && (
              <FinancialSummaryItem>
                <span
                  className={
                    primaryAttention ? "text-2xs text-warning-text" : "text-2xs"
                  }
                >
                  {secondary}
                </span>
              </FinancialSummaryItem>
            )}
            {manual && (
              <FinancialSummaryItem>
                <span className="truncate">{t("financial.manual")}</span>
              </FinancialSummaryItem>
            )}
            {summary}
            {showPlanSummary && (
              <FinancialSummaryItem>
                {planPrimary ? (
                  <span className="line-clamp-2">{planLabel}</span>
                ) : (
                  <span title={planTitle}>
                    {t("financial.shortPlan")} {planAmount}{" "}
                    {planHistory && (
                      <>
                        {planAmount && separator}{" "}
                        <HistoryAge history={planHistory} />
                      </>
                    )}
                    {planNotice && (
                      <>
                        {(planAmount || planHistory) && separator}{" "}
                        <span
                          className={
                            planAttention ? "text-warning-text" : undefined
                          }
                        >
                          {planNotice}
                        </span>
                      </>
                    )}
                  </span>
                )}
                {activationLabel && (
                  <>
                    {separator}
                    <span
                      title={inactive}
                      className={
                        datedActivation ? "min-w-0" : "text-warning-text"
                      }
                    >
                      {activationLabel}
                    </span>
                  </>
                )}
                {extra > 0 && <span className="shrink-0">+{extra}</span>}
              </FinancialSummaryItem>
            )}
            {!showPlanSummary && ((!plan && assetLabel) || extra > 0) && (
              <FinancialSummaryItem>
                {!plan && assetLabel && (
                  <span className="truncate">{assetLabel}</span>
                )}
                {extra > 0 && <span className="shrink-0">+{extra}</span>}
              </FinancialSummaryItem>
            )}
          </button>
        )}
      </div>
      {expanded && (
        <FinancialLedger
          {...props}
          id={id}
          asOf={asOf}
          collapse={collapse}
          warningDescription={warningDescription}
          incomplete={incomplete}
          retry={retry}
          visit={visit}
        />
      )}
    </div>
  )
}
