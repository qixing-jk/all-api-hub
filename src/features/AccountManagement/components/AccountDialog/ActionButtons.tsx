import { Check, Pencil, Sparkles, Zap } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { useSiteWaitClock } from "~/components/SiteRequestFeedback"
import { ActionGroup, Button } from "~/components/ui"
import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import {
  ACCOUNT_POST_SAVE_WORKFLOW_STEPS,
  type AccountPostSaveWorkflowStep,
} from "~/services/accounts/accountPostSaveWorkflow"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"

import {
  ACCOUNT_DIALOG_FORM_SOURCES,
  ACCOUNT_DIALOG_PHASES,
  type AccountDialogFormSource,
  type AccountDialogPhase,
} from "./models"

export interface AutoDetectPresentation {
  idleLabel: string
  pendingLabel: string
  reDetectLabel?: string
  multiline?: boolean
}

interface ActionButtonsProps {
  mode: DialogMode
  url: string
  autoDetectPresentation?: AutoDetectPresentation
  phase: AccountDialogPhase
  formSource: AccountDialogFormSource
  retryAt?: number
  isDetecting: boolean
  isSaving: boolean
  isFormValid: boolean
  hasValidationIssues?: boolean
  isSubmissionBlocked?: boolean
  onAutoDetect: () => void
  detectFromCredential?: boolean
  onShowManualForm: () => void
  onClose: () => void
  onAutoConfig: () => Promise<void>
  isAutoConfiguring: boolean
  accountPostSaveWorkflowStep: AccountPostSaveWorkflowStep
  formId?: string
  showAccountActions?: boolean
  compactTokenActions?: ReactNode
  migrationStaged?: boolean
  balanceOnly?: boolean
}

/**
 * Action bar within the account dialog handling detect/manual modes and form submission.
 * Renders auto-detect, manual-switch, auto-config, cancel, and submit buttons based on state.
 */
export default function ActionButtons({
  mode,
  url,
  autoDetectPresentation,
  phase,
  formSource,
  retryAt,
  isDetecting,
  isSaving,
  isFormValid,
  hasValidationIssues = false,
  isSubmissionBlocked = false,
  onAutoDetect,
  detectFromCredential,
  onShowManualForm,
  onClose,
  onAutoConfig,
  isAutoConfiguring,
  accountPostSaveWorkflowStep,
  formId,
  showAccountActions = false,
  compactTokenActions,
  migrationStaged = false,
  balanceOnly = false,
}: ActionButtonsProps) {
  const { t } = useTranslation(["accountDialog", "common", "settings"])
  const { managedSiteType } = useUserPreferencesContext()
  const { running: cooling } = useSiteWaitClock(retryAt)
  const isAddMode = mode === DIALOG_MODES.ADD
  const isDetected = formSource === ACCOUNT_DIALOG_FORM_SOURCES.DETECTED
  const shouldShowAddDetectionActions =
    isAddMode &&
    !showAccountActions &&
    (phase === ACCOUNT_DIALOG_PHASES.SITE_INPUT ||
      (!hasValidationIssues &&
        !isDetected &&
        (!isFormValid || isSubmissionBlocked)))
  const managedSiteLabel = getManagedSiteLabel(t, managedSiteType)
  const canAutoConfigure = isFormValid && !isSubmissionBlocked
  const canSubmit = !isSubmissionBlocked && (isFormValid || hasValidationIssues)
  const detectionStatusId = isDetecting
    ? "account-dialog-detection-save-status"
    : undefined
  const detectionStatus = isDetecting
    ? t("accountDialog:reDetect.saveDisabledWhileDetecting")
    : undefined
  const autoConfigTitle = canAutoConfigure
    ? t("accountDialog:actions.autoConfigTitle", {
        managedSite: managedSiteLabel,
      })
    : t("accountDialog:actions.autoConfigRequiresValidAccount")
  const autoConfigLoadingLabelByStep: Partial<
    Record<AccountPostSaveWorkflowStep, string>
  > = {
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.SavingAccount]: t(
      "accountDialog:actions.workflow.savingAccount",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.LoadingSavedAccount]: t(
      "accountDialog:actions.workflow.loadingSavedAccount",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.CheckingToken]: t(
      "accountDialog:actions.workflow.checkingToken",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.CreatingToken]: t(
      "accountDialog:actions.workflow.creatingToken",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.WaitingForOneTimeKeyAcknowledgement]: t(
      "accountDialog:actions.workflow.waitingForOneTimeKey",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.WaitingForKeyInput]: t(
      "accountDialog:actions.workflow.waitingForKeyInput",
    ),
    [ACCOUNT_POST_SAVE_WORKFLOW_STEPS.OpeningManagedSiteDialog]: t(
      "accountDialog:actions.workflow.openingManagedSiteDialog",
    ),
  }
  const autoConfigLoadingLabel =
    autoConfigLoadingLabelByStep[accountPostSaveWorkflowStep] ??
    t("accountDialog:actions.configuring")
  const autoDetectLabel = isDetecting
    ? (autoDetectPresentation?.pendingLabel ??
      t("accountDialog:mode.detecting"))
    : (autoDetectPresentation?.idleLabel ?? t("accountDialog:mode.autoDetect"))
  const submitSiteDetection =
    phase === ACCOUNT_DIALOG_PHASES.SITE_INPUT && !!formId

  const detectionActions = (
    <>
      <Button
        type={submitSiteDetection ? "submit" : "button"}
        form={submitSiteDetection ? formId : undefined}
        onClick={submitSiteDetection ? undefined : onAutoDetect}
        disabled={cooling || !url.trim()}
        loading={isDetecting}
        className={
          autoDetectPresentation?.multiline
            ? "h-auto min-h-(--density-control) flex-1 whitespace-normal"
            : "flex-1"
        }
        variant="default"
        data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton}
        leftIcon={!isDetecting ? <Sparkles className="h-4 w-4" /> : undefined}
      >
        {autoDetectLabel}
      </Button>
      <Button
        type="button"
        onClick={onShowManualForm}
        disabled={!url.trim()}
        className="flex-1"
        variant="outline"
        data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.manualAddButton}
        leftIcon={<Pencil className="h-4 w-4" />}
      >
        {t("accountDialog:mode.manualAdd")}
      </Button>
    </>
  )

  if (shouldShowAddDetectionActions) {
    return (
      <ActionGroup className="grid grid-cols-2 items-stretch">
        {detectionActions}
      </ActionGroup>
    )
  }

  const actions = (
    <>
      {hasValidationIssues &&
        !isDetected &&
        !detectFromCredential &&
        isAddMode && (
          <Button
            type="button"
            onClick={onAutoDetect}
            disabled={cooling || !url.trim()}
            loading={isDetecting}
            className="w-full sm:w-auto"
            variant="outline"
            leftIcon={
              !isDetecting ? <Sparkles className="h-4 w-4" /> : undefined
            }
            data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton}
          >
            {autoDetectLabel}
          </Button>
        )}
      {detectFromCredential && mode !== DIALOG_MODES.EDIT && (
        <Button
          type="button"
          onClick={onAutoDetect}
          disabled={cooling}
          loading={isDetecting}
          className="w-full sm:w-auto"
          variant="outline"
          leftIcon={!isDetecting ? <Sparkles className="h-4 w-4" /> : undefined}
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.autoDetectButton}
        >
          {autoDetectLabel}
        </Button>
      )}
      {mode === DIALOG_MODES.EDIT && (
        <Button
          type="button"
          onClick={onAutoDetect}
          disabled={cooling || !url.trim()}
          loading={isDetecting}
          title={
            isDetecting ? undefined : t("accountDialog:reDetect.buttonTooltip")
          }
          className="w-full sm:w-auto"
          variant="outline"
          leftIcon={!isDetecting ? <Sparkles className="h-4 w-4" /> : undefined}
          data-testid="account-dialog-redetect-button"
        >
          {isDetecting
            ? autoDetectLabel
            : (autoDetectPresentation?.reDetectLabel ??
              t("accountDialog:mode.reDetect"))}
        </Button>
      )}

      {isAddMode && !balanceOnly && !hasValidationIssues && (
        <Button
          type="button"
          onClick={onAutoConfig}
          disabled={!canAutoConfigure || isSaving || isDetecting}
          aria-describedby={detectionStatusId}
          loading={isAutoConfiguring}
          className="w-full sm:w-auto"
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.autoConfigButton}
          aria-label={t("accountDialog:actions.autoConfigAriaLabel", {
            managedSite: managedSiteLabel,
          })}
          title={isDetecting ? detectionStatus : autoConfigTitle}
          variant="outline"
          leftIcon={
            !isAutoConfiguring ? <Zap className="h-4 w-4" /> : undefined
          }
        >
          {isAutoConfiguring
            ? autoConfigLoadingLabel
            : t("accountDialog:actions.configToManagedSite", {
                managedSite: managedSiteLabel,
              })}
        </Button>
      )}

      {isDetecting && (
        <span id={detectionStatusId} role="status" className="sr-only">
          {detectionStatus}
        </span>
      )}
      <Button
        type="submit"
        form={formId}
        disabled={!canSubmit || isAutoConfiguring || isDetecting}
        aria-busy={isDetecting || undefined}
        aria-describedby={detectionStatusId}
        title={detectionStatus}
        loading={isSaving}
        className="w-full sm:w-auto"
        variant="default"
        data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.confirmAddButton}
        leftIcon={!isSaving ? <Check className="h-4 w-4" /> : undefined}
      >
        {isSaving
          ? t("common:status.saving")
          : isAddMode
            ? isDetected
              ? t("accountDialog:actions.confirmAdd")
              : t("accountDialog:actions.saveAccount")
            : migrationStaged
              ? t("reDetect.saveAndMigrate")
              : t("accountDialog:actions.saveChanges")}
      </Button>
    </>
  )
  const cancel = (
    <Button
      type="button"
      onClick={onClose}
      variant="secondary"
      className="hidden sm:inline-flex"
    >
      {t("common:actions.cancel")}
    </Button>
  )

  return (
    <div
      className={
        compactTokenActions
          ? "flex flex-col gap-density-2 sm:flex-row sm:items-center sm:justify-between"
          : "flex flex-col-reverse gap-density-2 sm:flex-row sm:items-center sm:justify-between"
      }
    >
      {cancel}
      {compactTokenActions ?? (
        <ActionGroup className="flex-col-reverse items-stretch sm:flex-row sm:items-center">
          {actions}
        </ActionGroup>
      )}
    </div>
  )
}
