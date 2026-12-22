import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { Alert, Button, Modal } from "~/components/ui"
import { CompactMultiSelect } from "~/components/ui/CompactMultiSelect"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { ManagedSiteTokenBatchExportDialog } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog"
import { RepairInvalidKeysDeleteConfirm } from "~/features/KeyManagement/repair/RepairInvalidKeysDeleteConfirm"
import { RepairKeyVerification } from "~/features/KeyManagement/repair/RepairKeyVerification"
import {
  filterRepairInvalidResources,
  filterRepairResults,
  getRepairOutcomeCounts,
  REPAIR_RESULT_VIEWS,
  type RepairResultView,
} from "~/features/KeyManagement/repair/repairMissingKeysDialogHelpers"
import { RepairMissingKeysProgressCard } from "~/features/KeyManagement/repair/RepairMissingKeysProgressCard"
import { RepairMissingKeysResultsPanel } from "~/features/KeyManagement/repair/RepairMissingKeysResultsPanel"
import { RepairMissingKeysSetupCard } from "~/features/KeyManagement/repair/RepairMissingKeysSetupCard"
import { RepairMissingKeysStatusBadge } from "~/features/KeyManagement/repair/RepairMissingKeysStatusBadge"
import { RepairPreviousResultSummary } from "~/features/KeyManagement/repair/RepairPreviousResultSummary"
import { RepairRenameOption } from "~/features/KeyManagement/repair/RepairRenameOption"
import { useInvalidKeyDeletion } from "~/features/KeyManagement/repair/useInvalidKeyDeletion"
import { useRepairCreatedKeyManagedSiteImport } from "~/features/KeyManagement/repair/useRepairCreatedKeyManagedSiteImport"
import { useRepairMissingKeysJob } from "~/features/KeyManagement/repair/useRepairMissingKeysJob"
import { useRepairVerificationAccounts } from "~/features/KeyManagement/repair/useRepairVerificationAccounts"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import ManagedSiteTypeSwitcher from "~/features/ManagedSiteWidgets/ManagedSiteTypeSwitcher"
import { AccountKeyProvisioningDialog } from "~/features/TokenProvisioning/creation/AccountKeyProvisioningDialog"
import {
  canContinueRepairWithUserInput,
  getRepairRetryTargets,
  hasUncertainRepairWrite,
  needsRepairAttention,
} from "~/services/accounts/accountKeyAutoProvisioning/repairRecovery"
import { canCreateAccountKeyResources } from "~/services/accounts/keys/keyProductCapabilities"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import type { DisplaySiteData } from "~/types"
import type { AccountKeyRepairOutcome } from "~/types/accountKeyAutoProvisioning"
import {
  ACCOUNT_KEY_AUTO_PROVISION_MODES,
  ACCOUNT_KEY_REPAIR_JOB_STATES,
  IDLE_ACCOUNT_KEY_REPAIR_JOB_ID,
} from "~/types/accountKeyAutoProvisioning"

interface RepairMissingKeysDialogProps {
  isOpen: boolean
  onClose: () => void
  accounts: DisplaySiteData[]
  startOnOpen: boolean
  initialAccountId?: string
}

/**
 * Shares selection and settings across account key checks and retries.
 */
export function RepairMissingKeysDialog(props: RepairMissingKeysDialogProps) {
  const { isOpen, onClose, accounts, startOnOpen, initialAccountId } = props
  const { t } = useTranslation(["keyManagement", "common"])
  const { managedSiteType } = useUserPreferencesContext()
  const [searchTerm, setSearchTerm] = useState("")
  const [interactiveAccountId, setInteractiveAccountId] = useState<
    string | null
  >(null)
  const [outcomeFilter, setOutcomeFilter] =
    useState<AccountKeyRepairOutcome | null>(null)
  const [activeView, setActiveView] = useState<RepairResultView>(
    REPAIR_RESULT_VIEWS.AccountCoverage,
  )
  const [renameAutoTemplateTokens, setRenameAutoTemplateTokens] = useState(true)
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[] | null>(
    null,
  )
  const enabledAccounts = useMemo(
    () => accounts.filter((account) => !account.disabled),
    [accounts],
  )
  const accountIds = useMemo(() => {
    const selection =
      selectedAccountIds ??
      (initialAccountId
        ? [initialAccountId]
        : enabledAccounts.map((account) => account.id))
    return selection.filter((id) =>
      enabledAccounts.some((account) => account.id === id),
    )
  }, [selectedAccountIds, initialAccountId, enabledAccounts])
  const [runningJobId, setRunningJobId] = useState<string | null>(null)
  const [previousResultJobId, setPreviousResultJobId] = useState<string | null>(
    null,
  )
  const [isPreviousResultExpanded, setIsPreviousResultExpanded] =
    useState(false)
  const {
    error,
    handleCancelAudit,
    handleStartAudit,
    isCancelling,
    isStarting,
    progress,
    setProgress,
  } = useRepairMissingKeysJob({
    accounts,
    accountIds,
    isOpen,
    renameAutoTemplateTokens,
    startOnOpen,
    t,
  })

  const disabledAccountIds = useMemo(() => {
    return new Set(
      accounts.filter((account) => account.disabled).map((a) => a.id),
    )
  }, [accounts])

  const visibleResults = useMemo(() => {
    if (!progress) return []
    const results = progress.results.filter(
      (result) => !disabledAccountIds.has(result.accountId),
    )
    if (progress.state !== ACCOUNT_KEY_REPAIR_JOB_STATES.Running) {
      results.sort(
        (a, b) =>
          Number(needsRepairAttention(b)) - Number(needsRepairAttention(a)),
      )
    }
    return results
  }, [disabledAccountIds, progress])

  const invalidResources = useMemo(() => {
    return visibleResults.flatMap((result) => result.invalidResources)
  }, [visibleResults])

  const filteredResults = useMemo(() => {
    return filterRepairResults({
      outcomeFilter,
      results: visibleResults,
      searchTerm,
    })
  }, [outcomeFilter, searchTerm, visibleResults])

  const filteredInvalidResources = useMemo(
    () => filterRepairInvalidResources(invalidResources, searchTerm),
    [invalidResources, searchTerm],
  )

  const {
    cleanupLinkedChannels,
    setCleanupLinkedChannels,
    deleteResultMessage,
    handleDeleteInvalidResources,
    isDeleteConfirmOpen,
    isDeletingInvalidResources,
    resetInvalidResourceDeletionState,
    selectedInvalidResourceKeys,
    selectedInvalidResources,
    setIsDeleteConfirmOpen,
    setSelectedInvalidResourceKeys,
  } = useInvalidKeyDeletion({
    jobId: progress?.jobId,
    invalidResources,
    setProgress,
    t,
  })

  const outcomeCounts = useMemo(() => {
    return getRepairOutcomeCounts(visibleResults)
  }, [visibleResults])

  const isRunning = progress?.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Running
  const isTerminalProgress =
    progress?.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Completed ||
    progress?.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Failed ||
    progress?.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled
  const continuableAccountIds = new Set(
    isTerminalProgress
      ? visibleResults
          .filter(
            (result) =>
              canContinueRepairWithUserInput(result) &&
              accounts.some(
                (account) =>
                  account.id === result.accountId &&
                  canCreateAccountKeyResources(account),
              ),
          )
          .map((result) => result.accountId)
      : [],
  )
  const interactiveAccount = accounts.find(
    (account) =>
      account.id === interactiveAccountId &&
      canCreateAccountKeyResources(account),
  )
  const isPreviousResult =
    Boolean(progress) &&
    isTerminalProgress &&
    progress?.jobId !== runningJobId &&
    (previousResultJobId === null || progress?.jobId === previousResultJobId)
  const shouldShowPreviousResultSummary =
    isPreviousResult && !isPreviousResultExpanded
  const shouldShowCheckSetup =
    !progress ||
    progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Idle ||
    shouldShowPreviousResultSummary
  const shouldShowProgressDetails =
    Boolean(progress) &&
    progress?.state !== ACCOUNT_KEY_REPAIR_JOB_STATES.Idle &&
    (!isPreviousResult || isPreviousResultExpanded)
  const shouldShowReadonlyPreviousResult =
    Boolean(progress) && isPreviousResult && isPreviousResultExpanded
  const showRetryOptions = !isRunning && !shouldShowReadonlyPreviousResult
  const statusProgress = shouldShowPreviousResultSummary ? null : progress
  const getVerificationAccount = useRepairVerificationAccounts(
    isOpen && isTerminalProgress && shouldShowProgressDetails,
    enabledAccounts,
    visibleResults,
  )

  const repairCreatedImport = useRepairCreatedKeyManagedSiteImport({
    accounts,
    isOpen,
    isCurrentSessionResult: !isPreviousResult,
    managedSiteType,
    progress,
    setProgress,
    t,
  })

  const { retryIds, resumeIds } = useMemo(() => {
    if (!isTerminalProgress || !progress) return { retryIds: [], resumeIds: [] }
    return getRepairRetryTargets(accountIds, enabledAccounts, progress)
  }, [accountIds, enabledAccounts, isTerminalProgress, progress])
  const startDisabled = !accountIds.length || isCancelling
  const uncertainWriteJobId = progress?.results.some(hasUncertainRepairWrite)
    ? progress.jobId
    : undefined
  const handleStartRepair = (runIds: string[], sourceJobId?: string) => {
    setActiveView(REPAIR_RESULT_VIEWS.AccountCoverage)
    setSearchTerm("")
    setOutcomeFilter(null)
    setPreviousResultJobId(progress?.jobId ?? IDLE_ACCOUNT_KEY_REPAIR_JOB_ID)
    setIsPreviousResultExpanded(false)
    if (sourceJobId) void handleStartAudit(runIds, sourceJobId)
    else if (uncertainWriteJobId)
      void handleStartAudit(runIds, undefined, uncertainWriteJobId)
    else void handleStartAudit(runIds)
  }

  useEffect(() => {
    if (!isOpen) {
      setInteractiveAccountId(null)
      setSearchTerm("")
      setOutcomeFilter(null)
      setActiveView(REPAIR_RESULT_VIEWS.AccountCoverage)
      setPreviousResultJobId(null)
      setIsPreviousResultExpanded(false)
      resetInvalidResourceDeletionState()
    }
  }, [isOpen, resetInvalidResourceDeletionState])

  useEffect(() => {
    if (!isOpen) return
    if (!startOnOpen) return

    setIsPreviousResultExpanded(true)
  }, [isOpen, startOnOpen])

  useEffect(() => {
    // Keep this job and its selection across a background wait. Closing a
    // finished result returns subsequent visits to the usual history view.
    if (!isOpen) {
      if (!isRunning) {
        setRunningJobId(null)
        setSelectedAccountIds(null)
      }
      return
    }
    if (selectedAccountIds === null && accountIds.length > 0) {
      setSelectedAccountIds(accountIds)
    }
    if (isRunning && progress) {
      setRunningJobId(progress.jobId)
      setPreviousResultJobId(null)
      setIsPreviousResultExpanded(true)
    }
  }, [accountIds, isOpen, isRunning, progress, selectedAccountIds])

  const renameOption = (
    <RepairRenameOption
      checked={renameAutoTemplateTokens}
      onCheckedChange={setRenameAutoTemplateTokens}
      t={t}
    />
  )
  const accountScope = (
    <div className="space-y-density-2">
      <CompactMultiSelect
        displayMode="summary"
        allSelectedLabel={t(
          "keyManagement:repairMissingKeys.scope.allSelected",
        )}
        label={t("keyManagement:repairMissingKeys.scope.label")}
        options={enabledAccounts.map((account) => ({
          value: account.id,
          label: account.name,
        }))}
        selected={accountIds}
        onChange={setSelectedAccountIds}
        disabled={isStarting || isRunning}
      />
    </div>
  )

  const handleReturnToCheckSetup = () => {
    setIsPreviousResultExpanded(false)
  }

  return (
    <>
      <Modal
        isOpen={isOpen && !repairCreatedImport.isBatchImportOpen}
        onClose={onClose}
        size="lg"
        panelClassName="sm:max-w-3xl"
        header={
          <div className="space-y-density-1 pr-10">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-density-2">
              <h2 className="text-base font-semibold">
                {t("repairMissingKeys.title")}
              </h2>
              <RepairMissingKeysStatusBadge progress={statusProgress} t={t} />
            </div>
            <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
              {t("repairMissingKeys.description")}
            </p>
          </div>
        }
        footer={
          shouldShowCheckSetup || (isStarting && !isRunning) ? (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {isStarting && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void handleCancelAudit()}
                >
                  {t("keyManagement:repairMissingKeys.actions.cancel")}
                </Button>
              )}
              {shouldShowCheckSetup && (
                <Button
                  type="button"
                  className={isStarting ? undefined : "w-full sm:w-auto"}
                  loading={isStarting}
                  disabled={startDisabled}
                  onClick={() => void handleStartRepair(accountIds)}
                >
                  {isStarting
                    ? t("common:status.starting")
                    : t("keyManagement:repairMissingKeys.actions.start")}
                </Button>
              )}
            </div>
          ) : shouldShowReadonlyPreviousResult ? (
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleReturnToCheckSetup}
              >
                {t("repairMissingKeys.previousResult.backToSetup")}
              </Button>
            </div>
          ) : isRunning ? (
            <p className="text-xs text-muted-foreground dark:text-secondary-foreground">
              {t("repairMissingKeys.runningNote")}
            </p>
          ) : null
        }
      >
        {error ? <Alert variant="destructive" description={error} /> : null}

        {shouldShowCheckSetup ? (
          <RepairMissingKeysSetupCard
            accountScope={accountScope}
            previousResultSummary={
              shouldShowPreviousResultSummary ? (
                <>
                  {uncertainWriteJobId && (
                    <Alert
                      variant="warning"
                      compact
                      description={t(
                        progress?.state ===
                          ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled
                          ? "keyManagement:repairMissingKeys.stopped"
                          : "keyManagement:repairMissingKeys.failureGuidance.mutationStateUncertain",
                      )}
                    />
                  )}
                  <RepairPreviousResultSummary
                    onViewResult={() => setIsPreviousResultExpanded(true)}
                    t={t}
                  />
                </>
              ) : null
            }
            renameOption={renameOption}
            t={t}
          />
        ) : null}

        {shouldShowProgressDetails && progress ? (
          <div className="space-y-density-4">
            {showRetryOptions ? (
              <details className="open:space-y-density-3">
                <summary className="cursor-pointer text-sm font-medium text-secondary-foreground">
                  {t("repairMissingKeys.scope.edit", {
                    total: accountIds.length,
                  })}
                </summary>
                {accountScope}
                {renameOption}
              </details>
            ) : null}

            <RepairMissingKeysProgressCard
              progress={progress}
              isCancelling={isCancelling}
              isStarting={isStarting}
              isStartDisabled={startDisabled}
              onCancelAudit={() => void handleCancelAudit()}
              onStartAudit={() => handleStartRepair(accountIds)}
              selectedCount={accountIds.length}
              resumeCount={resumeIds.length}
              onResume={() => handleStartRepair(resumeIds, progress.jobId)}
              retryCount={showRetryOptions ? retryIds.length : 0}
              onRetryFailed={() => handleStartRepair(retryIds, progress.jobId)}
              resumeOnly={shouldShowReadonlyPreviousResult}
              t={t}
            />

            {repairCreatedImport.createdReferenceCount > 0 ? (
              <div
                className="space-y-density-3 rounded-lg border border-border bg-surface-subtle/70 px-3 py-density-3 dark:bg-background/40"
                data-testid={
                  KEY_MANAGEMENT_TEST_IDS.repairCreatedManagedSiteImportCard
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-density-3">
                  <div className="min-w-0 space-y-density-1">
                    <div className="text-sm font-medium">
                      {t(
                        "keyManagement:repairMissingKeys.managedSiteImport.title",
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground dark:text-secondary-foreground">
                      {t(
                        "keyManagement:repairMissingKeys.managedSiteImport.target",
                        {
                          count: repairCreatedImport.createdReferenceCount,
                          site: getManagedSiteLabel(t, managedSiteType),
                        },
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-x-2 gap-y-density-2">
                    <ManagedSiteTypeSwitcher
                      ariaLabel={t(
                        "keyManagement:repairMissingKeys.managedSiteImport.changeTarget",
                      )}
                      size="sm"
                      triggerClassName="w-auto min-w-[172px]"
                      triggerTestId={
                        KEY_MANAGEMENT_TEST_IDS.repairCreatedManagedSiteImportTargetSwitcher
                      }
                      disabled={repairCreatedImport.isResolving}
                    />
                    <Button
                      type="button"
                      size="sm"
                      loading={repairCreatedImport.isResolving}
                      data-testid={
                        KEY_MANAGEMENT_TEST_IDS.repairCreatedManagedSiteImportButton
                      }
                      onClick={() => void repairCreatedImport.openBatchImport()}
                    >
                      {repairCreatedImport.isResolving
                        ? t("common:status.loading")
                        : t(
                            "keyManagement:repairMissingKeys.managedSiteImport.action",
                            {
                              count: repairCreatedImport.createdReferenceCount,
                            },
                          )}
                    </Button>
                  </div>
                </div>
                {repairCreatedImport.importFeedback ? (
                  <Alert
                    variant={repairCreatedImport.importFeedback.variant}
                    compact
                    description={repairCreatedImport.importFeedback.description}
                  >
                    {repairCreatedImport.importFeedback.action ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={repairCreatedImport.isResolving}
                        onClick={() => {
                          if (
                            repairCreatedImport.importFeedback?.action ===
                            "configure-managed-site"
                          ) {
                            void repairCreatedImport.openManagedSiteConfiguration()
                            return
                          }

                          void repairCreatedImport.openRegularBatchImport()
                        }}
                      >
                        {t(
                          repairCreatedImport.importFeedback.action ===
                            "configure-managed-site"
                            ? "keyManagement:repairMissingKeys.managedSiteImport.openConfiguration"
                            : "keyManagement:repairMissingKeys.managedSiteImport.useRegularImport",
                        )}
                      </Button>
                    ) : null}
                  </Alert>
                ) : null}
              </div>
            ) : null}

            <RepairMissingKeysResultsPanel
              isRunning={isRunning}
              isStopped={
                progress.state === ACCOUNT_KEY_REPAIR_JOB_STATES.Cancelled ||
                progress.interrupted
              }
              continuableAccountIds={continuableAccountIds}
              renderVerification={(result) => {
                const account = getVerificationAccount(result)
                return account ? (
                  <RepairKeyVerification
                    key={`${result.siteType}:${result.siteUrlOrigin}`}
                    account={account}
                    t={t}
                  />
                ) : null
              }}
              onContinue={setInteractiveAccountId}
              activeView={activeView}
              deleteResultMessage={deleteResultMessage}
              filteredInvalidResources={filteredInvalidResources}
              filteredResults={filteredResults}
              invalidResources={invalidResources}
              outcomeCounts={outcomeCounts}
              outcomeFilter={outcomeFilter}
              readOnly={shouldShowReadonlyPreviousResult}
              searchTerm={searchTerm}
              selectedInvalidResourceKeys={selectedInvalidResourceKeys}
              selectedInvalidResources={selectedInvalidResources}
              visibleResults={visibleResults}
              onActiveViewChange={setActiveView}
              onOpenDeleteConfirm={() => setIsDeleteConfirmOpen(true)}
              onOutcomeFilterChange={setOutcomeFilter}
              onSearchTermChange={setSearchTerm}
              onSelectedInvalidResourceKeysChange={
                setSelectedInvalidResourceKeys
              }
              t={t}
            />
          </div>
        ) : null}

        <RepairInvalidKeysDeleteConfirm
          cleanupLinkedChannels={cleanupLinkedChannels}
          setCleanupLinkedChannels={setCleanupLinkedChannels}
          isOpen={isDeleteConfirmOpen}
          isWorking={isDeletingInvalidResources}
          selectedInvalidResources={selectedInvalidResources}
          onClose={() => setIsDeleteConfirmOpen(false)}
          onConfirm={() => void handleDeleteInvalidResources()}
          t={t}
        />
      </Modal>
      {isOpen && interactiveAccount ? (
        <AccountKeyProvisioningDialog
          account={interactiveAccount}
          mode={ACCOUNT_KEY_AUTO_PROVISION_MODES.AllGroups}
          onClose={() => setInteractiveAccountId(null)}
        />
      ) : null}
      <ManagedSiteTokenBatchExportDialog
        isOpen={isOpen && repairCreatedImport.isBatchImportOpen}
        onClose={repairCreatedImport.closeBatchImport}
        items={repairCreatedImport.batchImportItems}
        intent={repairCreatedImport.batchImportIntent ?? undefined}
        onCompleted={repairCreatedImport.handleBatchImportCompleted}
      />
    </>
  )
}
