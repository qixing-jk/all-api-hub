import type { TFunction } from "i18next"
import { Search, ShieldCheck, TriangleAlert, X } from "lucide-react"
import {
  useRef,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react"

import {
  Badge,
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  SegmentedControl,
  TagFilter,
} from "~/components/ui"
import { RepairAccountCoverageList } from "~/features/KeyManagement/repair/RepairAccountCoverageList"
import { RepairInvalidKeysList } from "~/features/KeyManagement/repair/RepairInvalidKeysList"
import {
  getRepairResultViewLabel,
  REPAIR_RESULT_VIEWS,
  type RepairResultView,
} from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import { useRepairResultListMaxHeight } from "~/features/KeyManagement/repair/useRepairResultListMaxHeight"
import type {
  AccountKeyRepairAccountResult,
  AccountKeyRepairInvalidResource,
  AccountKeyRepairOutcome,
} from "~/types/accountKeyAutoProvisioning"
import { ACCOUNT_KEY_REPAIR_OUTCOMES } from "~/types/accountKeyAutoProvisioning"

interface RepairMissingKeysResultsPanelProps {
  isStopped?: boolean
  isRunning?: boolean
  continuableAccountIds?: ReadonlySet<string>
  renderVerification?: (result: AccountKeyRepairAccountResult) => ReactNode
  onContinue?: (accountId: string) => void
  activeView: RepairResultView
  deleteResultMessage: string
  filteredInvalidResources: AccountKeyRepairInvalidResource[]
  filteredResults: AccountKeyRepairAccountResult[]
  invalidResources: AccountKeyRepairInvalidResource[]
  outcomeCounts: Record<AccountKeyRepairOutcome, number>
  outcomeFilter: AccountKeyRepairOutcome | null
  readOnly?: boolean
  searchTerm: string
  selectedInvalidResourceKeys: Set<string>
  selectedInvalidResources: AccountKeyRepairInvalidResource[]
  visibleResults: AccountKeyRepairAccountResult[]
  onActiveViewChange: (view: RepairResultView) => void
  onOpenDeleteConfirm: () => void
  onOutcomeFilterChange: (outcome: AccountKeyRepairOutcome | null) => void
  onSearchTermChange: (value: string) => void
  onSelectedInvalidResourceKeysChange: Dispatch<SetStateAction<Set<string>>>
  t: TFunction
}

/**
 * Coordinates result view switching, search, filtering, and result lists.
 */
export function RepairMissingKeysResultsPanel({
  isStopped,
  isRunning,
  continuableAccountIds,
  renderVerification,
  onContinue,
  activeView,
  deleteResultMessage,
  filteredInvalidResources,
  filteredResults,
  invalidResources,
  outcomeCounts,
  outcomeFilter,
  readOnly = false,
  searchTerm,
  selectedInvalidResourceKeys,
  selectedInvalidResources,
  visibleResults,
  onActiveViewChange,
  onOpenDeleteConfirm,
  onOutcomeFilterChange,
  onSearchTermChange,
  onSelectedInvalidResourceKeysChange,
  t,
}: RepairMissingKeysResultsPanelProps) {
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const resultListRef = useRef<HTMLDivElement | null>(null)
  const resultListMaxHeight = useRepairResultListMaxHeight(resultListRef)

  return (
    <>
      <SegmentedControl
        aria-label={t("keyManagement:repairMissingKeys.views.label")}
        value={activeView}
        onValueChange={onActiveViewChange}
        size="sm"
        className="w-full"
        options={[
          {
            value: REPAIR_RESULT_VIEWS.AccountCoverage,
            label: getRepairResultViewLabel(
              t,
              REPAIR_RESULT_VIEWS.AccountCoverage,
            ),
            leftIcon: (
              <ShieldCheck
                aria-hidden="true"
                data-testid="repair-missing-keys-account-coverage-view-icon"
                className="h-4 w-4"
              />
            ),
          },
          {
            value: REPAIR_RESULT_VIEWS.InvalidKeys,
            label: (
              <>
                {getRepairResultViewLabel(t, REPAIR_RESULT_VIEWS.InvalidKeys)}
                {invalidResources.length > 0 ? (
                  <Badge
                    variant="warning"
                    size="sm"
                    className="ml-2"
                    aria-hidden="true"
                  >
                    {invalidResources.length}
                  </Badge>
                ) : null}
              </>
            ),
            leftIcon: (
              <TriangleAlert
                aria-hidden="true"
                data-testid="repair-missing-keys-invalid-keys-view-icon"
                className="h-4 w-4"
              />
            ),
          },
        ]}
      />

      <Card>
        <CardHeader
          data-testid="repair-missing-keys-results-header"
          padding="sm"
        >
          <div
            data-testid="repair-missing-keys-result-heading-row"
            className="flex min-h-(--density-control) items-center"
          >
            <div
              data-testid="repair-missing-keys-result-heading"
              className="flex items-baseline gap-x-2 gap-y-density-2"
            >
              <CardTitle className="text-sm">
                {t("keyManagement:repairMissingKeys.resultsTitle")}
              </CardTitle>
              <span
                data-testid="repair-missing-keys-result-count"
                className="text-xs leading-none text-muted-foreground tabular-nums"
              >
                {activeView === REPAIR_RESULT_VIEWS.AccountCoverage
                  ? `${filteredResults.length}/${visibleResults.length}`
                  : `${filteredInvalidResources.length}/${invalidResources.length}`}
              </span>
            </div>
          </div>

          <CardAction className="w-full sm:w-80">
            <Label htmlFor="repair-missing-keys-search" className="sr-only">
              {t("keyManagement:repairMissingKeys.searchLabel")}
            </Label>
            <Input
              ref={searchInputRef}
              id="repair-missing-keys-search"
              type="text"
              placeholder={t(
                "keyManagement:repairMissingKeys.searchPlaceholder",
              )}
              aria-label={t("keyManagement:repairMissingKeys.searchLabel")}
              value={searchTerm}
              onChange={(event) => onSearchTermChange(event.target.value)}
              leftIcon={<Search className="h-4 w-4" />}
              rightIcon={
                searchTerm ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchTermChange("")
                      searchInputRef.current?.focus()
                    }}
                    className="min-h-(--density-control-xs) rounded px-1 py-density-1 hover:bg-muted dark:hover:bg-secondary"
                    aria-label={t("common:actions.clear")}
                  >
                    <X className="h-4 w-4" />
                  </button>
                ) : null
              }
              containerClassName="w-full"
            />
          </CardAction>
        </CardHeader>

        {activeView === REPAIR_RESULT_VIEWS.AccountCoverage ? (
          <CardContent
            padding="sm"
            spacing="none"
            className="border-b border-border"
          >
            <div className="space-y-density-2">
              <TagFilter
                mode="single"
                value={outcomeFilter}
                onChange={(value) =>
                  onOutcomeFilterChange(value as AccountKeyRepairOutcome | null)
                }
                allCount={visibleResults.length}
                options={[
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Covered,
                    label: t(
                      "keyManagement:repairMissingKeys.outcomes.covered",
                    ),
                    count: outcomeCounts.covered,
                    variant: "success",
                  },
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Repaired,
                    label: t(
                      "keyManagement:repairMissingKeys.outcomes.repaired",
                    ),
                    count: outcomeCounts.repaired,
                    variant: "success",
                  },
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Partial,
                    label: t(
                      "keyManagement:repairMissingKeys.outcomes.partial",
                    ),
                    count: outcomeCounts.partial,
                    variant: "warning",
                  },
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Blocked,
                    label: t(
                      "keyManagement:repairMissingKeys.outcomes.blocked",
                    ),
                    count: outcomeCounts.blocked,
                    variant: "warning",
                  },
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Skipped,
                    label: t(
                      "keyManagement:repairMissingKeys.outcomes.skipped",
                    ),
                    count: outcomeCounts.skipped,
                    variant: "warning",
                  },
                  {
                    value: ACCOUNT_KEY_REPAIR_OUTCOMES.Failed,
                    label: t("keyManagement:repairMissingKeys.outcomes.failed"),
                    count: outcomeCounts.failed,
                    variant: "danger",
                  },
                ]}
              />
            </div>
          </CardContent>
        ) : null}

        <CardContent padding="none" spacing="none">
          <div
            ref={resultListRef}
            className="overflow-y-auto"
            style={
              resultListMaxHeight === null
                ? undefined
                : { maxHeight: resultListMaxHeight }
            }
          >
            {activeView === REPAIR_RESULT_VIEWS.InvalidKeys ? (
              <RepairInvalidKeysList
                deleteResultMessage={deleteResultMessage}
                filteredInvalidResources={filteredInvalidResources}
                invalidResources={invalidResources}
                readOnly={readOnly}
                selectedInvalidResourceKeys={selectedInvalidResourceKeys}
                selectedInvalidResources={selectedInvalidResources}
                onOpenDeleteConfirm={onOpenDeleteConfirm}
                onSelectedInvalidResourceKeysChange={
                  onSelectedInvalidResourceKeysChange
                }
                t={t}
              />
            ) : (isRunning || isStopped) &&
              visibleResults.length === 0 &&
              !searchTerm.trim() &&
              !outcomeFilter ? (
              <p
                role="status"
                className="py-density-6 text-center text-sm text-muted-foreground"
              >
                {isStopped
                  ? t("keyManagement:repairMissingKeys.stoppedEmpty")
                  : t("keyManagement:repairMissingKeys.waiting")}
              </p>
            ) : (
              <RepairAccountCoverageList
                continuableAccountIds={continuableAccountIds}
                renderVerification={renderVerification}
                onContinue={readOnly ? undefined : onContinue}
                filteredResults={filteredResults}
                searchTerm={searchTerm}
                t={t}
              />
            )}
          </div>
        </CardContent>
      </Card>
    </>
  )
}
