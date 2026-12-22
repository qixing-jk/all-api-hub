import type { TFunction } from "i18next"
import { ChevronDown, Search } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { Badge, Button, EmptyState } from "~/components/ui"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/ui/collapsible"
import {
  getInventoryIssueLabel,
  getRepairAccountFeedback,
  getRepairFailureMessage,
  getRepairOutcomeLabel,
  getRequirementOutcomeLabel,
  isSuccessfulRepairOutcome,
  OUTCOME_BADGE_VARIANTS,
  REQUIREMENT_OUTCOME_BADGE_VARIANTS,
} from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import { getRepairAccountResultTestId } from "~/features/KeyManagement/testIds"
import { cn } from "~/lib/utils"
import { buildAccountKeyResourceRuntimeKeyId } from "~/services/accounts/keys/accountRuntimeKeys"
import type { AccountKeyRepairAccountResult } from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES,
  ACCOUNT_KEY_REPAIR_OUTCOMES,
} from "~/types/accountKeyAutoProvisioning"

interface RepairAccountCoverageListProps {
  renderVerification?: (result: AccountKeyRepairAccountResult) => ReactNode
  continuableAccountIds?: ReadonlySet<string>
  onContinue?: (accountId: string) => void
  filteredResults: AccountKeyRepairAccountResult[]
  searchTerm: string
  t: TFunction
}

interface RepairAccountSummaryProps {
  expandable: boolean
  feedbackMessage: string
  open: boolean
  result: AccountKeyRepairAccountResult
  t: TFunction
}

interface RepairAccountDetailsProps {
  result: AccountKeyRepairAccountResult
  t: TFunction
}

interface RepairAccountCoverageItemProps {
  verification?: ReactNode
  onContinue?: () => void
  openWhenSearching: boolean
  result: AccountKeyRepairAccountResult
  t: TFunction
}

/** Renders the account identity, outcome, and optional disclosure indicator. */
function RepairAccountSummary({
  expandable,
  feedbackMessage,
  open,
  result,
  t,
}: RepairAccountSummaryProps) {
  return (
    <div className="grid w-full min-w-0 gap-density-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
      <div className="min-w-0 space-y-density-1">
        <div className="flex min-w-0 items-center gap-density-2">
          <span className="min-w-0 truncate text-sm font-medium">
            {result.accountName}
          </span>
          <Badge
            variant="outline"
            size="sm"
            className="shrink-0 border-border px-2 py-0.5 text-2xs font-medium"
            title={result.siteType}
          >
            {result.siteType}
          </Badge>
        </div>
        <div className="truncate text-xs text-muted-foreground dark:text-secondary-foreground">
          {result.siteUrlOrigin}
        </div>
      </div>

      <div className="flex min-w-0 items-start justify-between gap-density-2 sm:max-w-md sm:items-center sm:justify-end">
        {feedbackMessage ? (
          <span
            className={cn(
              "min-w-0 flex-1 text-xs leading-5 break-words whitespace-pre-line sm:max-w-72 sm:text-right",
              result.outcome === ACCOUNT_KEY_REPAIR_OUTCOMES.Failed
                ? "text-destructive-text"
                : "text-muted-foreground dark:text-secondary-foreground",
            )}
          >
            {feedbackMessage}
          </span>
        ) : null}
        <Badge
          variant={OUTCOME_BADGE_VARIANTS[result.outcome]}
          size="sm"
          className="w-fit shrink-0 border-transparent"
        >
          {getRepairOutcomeLabel(t, result.outcome)}
        </Badge>
        {expandable ? (
          <ChevronDown
            aria-hidden="true"
            className={cn(
              "mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform sm:mt-0",
              open ? "rotate-180" : "rotate-0",
            )}
          />
        ) : null}
      </div>
    </div>
  )
}

/** Renders inventory, requirement, and rename details inside one account card. */
function RepairAccountDetails({ result, t }: RepairAccountDetailsProps) {
  const renameCounts = result.renameResults.reduce(
    (counts, renameResult) => {
      counts[renameResult.outcome] += 1
      return counts
    },
    {
      [ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied]: 0,
      [ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected]: 0,
      [ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain]: 0,
    },
  )

  return (
    <div className="space-y-density-2-5">
      {result.inventoryIssues?.length ? (
        <ul className="space-y-density-1 rounded-md bg-warning-soft px-3 py-density-2 text-xs text-warning-soft-foreground">
          {result.inventoryIssues.map((issue) => (
            <li key={issue.code}>{getInventoryIssueLabel(t, issue)}</li>
          ))}
        </ul>
      ) : null}

      {result.requirementResults.length > 0 ? (
        <ul className="space-y-density-2">
          {result.requirementResults.map((requirementResult) => {
            const requirementFailureMessage =
              "failure" in requirementResult
                ? getRepairFailureMessage(t, requirementResult.failure)
                : undefined

            return (
              <li
                key={requirementResult.requirement.requirementKey}
                className="flex min-w-0 flex-wrap items-center justify-between gap-density-2 rounded-md border border-border-subtle px-3 py-density-2 dark:border-border"
              >
                <span className="min-w-0 truncate text-xs font-medium text-secondary-foreground">
                  {requirementResult.requirement.displayName}
                </span>
                <Badge
                  variant={
                    REQUIREMENT_OUTCOME_BADGE_VARIANTS[
                      requirementResult.outcome
                    ]
                  }
                  size="sm"
                  className="shrink-0 border-transparent"
                >
                  {getRequirementOutcomeLabel(t, requirementResult.outcome)}
                </Badge>
                {requirementFailureMessage ? (
                  <p className="w-full text-xs break-words text-destructive-text">
                    {requirementFailureMessage}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : null}

      {result.renameResults.length > 0 ? (
        <div className="flex flex-wrap gap-density-2 text-xs">
          {renameCounts[ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied] > 0 ? (
            <Badge variant="success" size="sm">
              {t(
                "keyManagement:repairMissingKeys.renameSummary.accountApplied",
                {
                  count:
                    renameCounts[ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Applied],
                },
              )}
            </Badge>
          ) : null}
          {renameCounts[ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected] > 0 ? (
            <Badge variant="danger" size="sm">
              {t(
                "keyManagement:repairMissingKeys.renameSummary.accountRejected",
                {
                  count:
                    renameCounts[ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Rejected],
                },
              )}
            </Badge>
          ) : null}
          {renameCounts[ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain] > 0 ? (
            <Badge variant="warning" size="sm">
              {t(
                "keyManagement:repairMissingKeys.renameSummary.accountUncertain",
                {
                  count:
                    renameCounts[
                      ACCOUNT_KEY_REPAIR_MUTATION_OUTCOMES.Uncertain
                    ],
                },
              )}
            </Badge>
          ) : null}
          {result.renameResults.map((rename) =>
            "failure" in rename ? (
              <p
                key={buildAccountKeyResourceRuntimeKeyId(rename.ref)}
                className="w-full break-words text-destructive-text"
              >
                {getRepairFailureMessage(t, rename.failure)}
              </p>
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  )
}

/** Renders one static or expandable account result card. */
function RepairAccountCoverageItem({
  onContinue,
  verification,
  openWhenSearching,
  result,
  t,
}: RepairAccountCoverageItemProps) {
  const feedbackMessage = getRepairAccountFeedback(t, result)
  const hasDetails = Boolean(
    result.inventoryIssues?.length ||
    result.requirementResults.length ||
    result.renameResults.length,
  )
  const [open, setOpen] = useState(
    hasDetails && !isSuccessfulRepairOutcome(result.outcome),
  )

  useEffect(() => {
    if (hasDetails && openWhenSearching) {
      setOpen(true)
    }
  }, [hasDetails, openWhenSearching])

  const summary = (
    <RepairAccountSummary
      expandable={hasDetails}
      feedbackMessage={feedbackMessage}
      open={open}
      result={result}
      t={t}
    />
  )

  return (
    <li data-testid={getRepairAccountResultTestId(result.accountId)}>
      {hasDetails ? (
        <Collapsible
          open={open}
          onOpenChange={setOpen}
          className="overflow-hidden rounded-lg border border-border [--corner-inset:1px] corners-concentric"
        >
          <CollapsibleTrigger
            aria-label={t("keyManagement:actions.detailsFor", {
              name: result.accountName,
            })}
            className="w-full rounded-[var(--corner-inner-radius)] px-3 py-density-3 text-left transition-colors hover:bg-surface-subtle focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none focus-visible:ring-inset data-[state=open]:rounded-b-none dark:hover:bg-secondary/60"
          >
            {summary}
          </CollapsibleTrigger>
          <CollapsibleContent className="border-t border-border-subtle px-3 py-density-2-5 dark:border-border">
            <RepairAccountDetails result={result} t={t} />
          </CollapsibleContent>
        </Collapsible>
      ) : (
        <div className="rounded-lg border border-border px-3 py-density-3">
          {summary}
        </div>
      )}
      {verification}
      {onContinue ? (
        <Button
          className="mt-density-2"
          size="sm"
          variant="outline"
          onClick={onContinue}
        >
          {t("keyManagement:provisioning.continue")}
        </Button>
      ) : null}
    </li>
  )
}

/** Renders per-account repair outcomes and expandable result details. */
export function RepairAccountCoverageList({
  renderVerification,
  continuableAccountIds,
  onContinue,
  filteredResults,
  searchTerm,
  t,
}: RepairAccountCoverageListProps) {
  if (filteredResults.length === 0) {
    return (
      <EmptyState
        icon={<Search className="h-12 w-12" />}
        title={t("keyManagement:repairMissingKeys.noMatchingResults")}
        className="py-density-10"
      />
    )
  }

  return (
    <ul className="space-y-density-2 px-2 py-density-2">
      {filteredResults.map((result) => (
        <RepairAccountCoverageItem
          key={`${result.accountId}-${result.finishedAt}`}
          verification={renderVerification?.(result)}
          openWhenSearching={Boolean(searchTerm.trim())}
          result={result}
          onContinue={
            onContinue && continuableAccountIds?.has(result.accountId)
              ? () => onContinue(result.accountId)
              : undefined
          }
          t={t}
        />
      ))}
    </ul>
  )
}
