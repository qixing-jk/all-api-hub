import type { TFunction } from "i18next"
import { Trans } from "react-i18next"

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import {
  ACCOUNT_DEDUPE_KEEP_STRATEGIES,
  type AccountDedupeKeepStrategy,
} from "~/services/accounts/identity/accountDedupe"

import { DedupeAccountsGroupsList } from "./DedupeAccountsGroupsList"
import type {
  DedupeAccountsDialogGroup,
  DedupeAccountsKeepChangeInput,
} from "./types"

const STRATEGIES = Object.values(ACCOUNT_DEDUPE_KEEP_STRATEGIES)

/**
 * Resolve the localized label for a dedupe keep-strategy option.
 */
function getDedupeStrategyLabel(
  t: TFunction,
  strategy: AccountDedupeKeepStrategy,
) {
  switch (strategy) {
    case ACCOUNT_DEDUPE_KEEP_STRATEGIES.KeepPinned:
      return t("ui:dialog.dedupeAccounts.strategy.keepPinned")
    case ACCOUNT_DEDUPE_KEEP_STRATEGIES.KeepEnabled:
      return t("ui:dialog.dedupeAccounts.strategy.keepEnabled")
    case ACCOUNT_DEDUPE_KEEP_STRATEGIES.KeepMostRecentlyUpdated:
      return t("ui:dialog.dedupeAccounts.strategy.keepMostRecentlyUpdated")
  }
}

export interface DedupeAccountsDialogBodyProps {
  strategy: AccountDedupeKeepStrategy
  onStrategyChange: (strategy: AccountDedupeKeepStrategy) => void
  groups: DedupeAccountsDialogGroup[]
  accountLabelById: Map<string, string>
  deleteCount: number
  pinnedAccountIds: string[]
  orderedIndexByAccountId: Map<string, number>
  detailsOpenByAccountId: Record<string, true>
  onKeepChange: (input: DedupeAccountsKeepChangeInput) => void
  onToggleDetails: (accountId: string) => void
  unscannableCount: number
  hasSuspectedGroups?: boolean
  isWorking: boolean
  t: TFunction
}

/**
 * Modal content for the dedupe flow: strategy selector, preview list, and scan hints.
 */
export function DedupeAccountsDialogBody({
  strategy,
  onStrategyChange,
  groups,
  accountLabelById,
  deleteCount,
  pinnedAccountIds,
  orderedIndexByAccountId,
  detailsOpenByAccountId,
  onKeepChange,
  onToggleDetails,
  unscannableCount,
  hasSuspectedGroups = false,
  isWorking,
  t,
}: DedupeAccountsDialogBodyProps) {
  return (
    <div className="space-y-density-4">
      {groups.length > 0 && (
        <>
          <h3 className="text-sm font-semibold text-foreground">
            {t("ui:dialog.dedupeAccounts.exactTitle")}
          </h3>
          <div className="flex flex-col gap-x-3 gap-y-density-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="min-w-0 space-y-density-1">
              <div className="text-sm font-medium text-foreground">
                {t("ui:dialog.dedupeAccounts.strategyLabel")}
              </div>
              <Select
                value={strategy}
                disabled={isWorking}
                onValueChange={(value) =>
                  onStrategyChange(value as AccountDedupeKeepStrategy)
                }
              >
                <SelectTrigger className="w-full sm:w-[320px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {STRATEGIES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {getDedupeStrategyLabel(t, value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="text-sm text-muted-foreground dark:text-secondary-foreground">
              {t("ui:dialog.dedupeAccounts.summary", {
                groups: groups.length,
                deleteCount,
              })}
            </div>
          </div>
        </>
      )}

      {groups.length > 0 && (
        <div className="text-xs text-muted-foreground">
          {t("ui:dialog.dedupeAccounts.manualPickHint")}
        </div>
      )}

      {groups.length === 0 ? (
        !hasSuspectedGroups && (
          <div className="rounded-lg border border-border bg-surface-subtle px-4 py-density-4 text-sm text-muted-foreground dark:bg-secondary/30 dark:text-secondary-foreground">
            {t("ui:dialog.dedupeAccounts.empty")}
          </div>
        )
      ) : (
        <DedupeAccountsGroupsList
          groups={groups}
          accountLabelById={accountLabelById}
          orderedIndexByAccountId={orderedIndexByAccountId}
          pinnedAccountIds={pinnedAccountIds}
          detailsOpenByAccountId={detailsOpenByAccountId}
          isWorking={isWorking}
          t={t}
          onKeepChange={onKeepChange}
          onToggleDetails={onToggleDetails}
        />
      )}

      {unscannableCount > 0 && (
        <div className="rounded-lg border border-warning-border bg-warning-soft px-4 py-density-4 text-sm text-warning-soft-foreground">
          <Trans
            t={t}
            i18nKey="ui:dialog.dedupeAccounts.unscannableHint"
            values={{ count: unscannableCount }}
          />
        </div>
      )}
    </div>
  )
}
