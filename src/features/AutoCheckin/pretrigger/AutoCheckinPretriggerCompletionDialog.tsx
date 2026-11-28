import { useTranslation } from "react-i18next"

import { Button, WorkflowTransitionButton } from "~/components/ui"
import { ActionGroup } from "~/components/ui/ActionGroup"
import { Modal } from "~/components/ui/Dialog/Modal"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { trackProductAnalyticsActionStarted } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { AutoCheckinRunSummary } from "~/types/autoCheckin"
import { openAutoCheckinPage } from "~/utils/navigation"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"

interface AutoCheckinPretriggerCompletionDialogProps {
  isOpen: boolean
  summary: AutoCheckinRunSummary | null
  pendingRetry: boolean
  onClose: () => void
}

const isOnOptionsPage = (): boolean => {
  if (typeof window === "undefined") {
    return false
  }
  try {
    const url = new URL(window.location.href)
    return /options\.html/i.test(url.pathname)
  } catch {
    return false
  }
}

const COMPLETION_DIALOG_ANALYTICS_CONTEXT = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AutoCheckin,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAutoCheckinActionBar,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
} as const

/**
 * Completion dialog for a pre-triggered daily auto check-in run.
 *
 * This is shared by the automatic UI-open pre-trigger flow and any dev-only
 * debug/simulation controls so the summary UI stays consistent.
 */
export function AutoCheckinPretriggerCompletionDialog({
  isOpen,
  summary,
  pendingRetry,
  onClose,
}: AutoCheckinPretriggerCompletionDialogProps) {
  const { t } = useTranslation("autoCheckin")

  const handleClose = () => {
    void trackProductAnalyticsActionStarted({
      ...COMPLETION_DIALOG_ANALYTICS_CONTEXT,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CloseRedemptionBatchResult,
    })
    onClose()
  }

  const header = (
    <div className="text-lg font-semibold text-foreground">
      {t("uiOpenPretrigger.dialogTitle")}
    </div>
  )

  const handleViewDetails = async () => {
    void trackProductAnalyticsActionStarted({
      ...COMPLETION_DIALOG_ANALYTICS_CONTEXT,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAutoCheckinSettingsPage,
    })
    const targetHash = `#${MENU_ITEM_IDS.AUTO_CHECKIN}`

    if (isOnOptionsPage()) {
      pushWithinOptionsPage(targetHash)
    } else {
      await openAutoCheckinPage()
    }

    onClose()
  }

  const footer = (
    <ActionGroup layout="stack-on-narrow">
      <Button
        type="button"
        variant="secondary"
        className="flex-1"
        onClick={handleClose}
      >
        {t("common:actions.close")}
      </Button>
      <WorkflowTransitionButton
        type="button"
        variant="default"
        className="flex-1"
        onClick={handleViewDetails}
      >
        {t("uiOpenPretrigger.viewDetails")}
      </WorkflowTransitionButton>
    </ActionGroup>
  )

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      header={header}
      footer={footer}
    >
      <div className="space-y-density-4">
        <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
          {t("uiOpenPretrigger.dialogDescription")}
        </p>

        {summary && (
          <div className="grid grid-cols-2 gap-x-3 gap-y-density-3 rounded-lg border border-border bg-surface-subtle px-3 py-density-3 text-sm dark:bg-secondary">
            <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {t("status.summary.eligible")}
              </span>
              <span className="font-medium text-foreground">
                {summary.totalEligible}
              </span>
            </div>
            <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {t("status.summary.executed")}
              </span>
              <span className="font-medium text-foreground">
                {summary.executed}
              </span>
            </div>
            <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {t("status.summary.success")}
              </span>
              <span className="font-medium text-foreground">
                {summary.successCount}
              </span>
            </div>
            <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {t("status.summary.failed")}
              </span>
              <span className="font-medium text-foreground">
                {summary.failedCount}
              </span>
            </div>
            <div className="flex items-center justify-between gap-x-3 gap-y-density-3">
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {t("status.summary.skipped")}
              </span>
              <span className="font-medium text-foreground">
                {summary.skippedCount}
              </span>
            </div>
            {pendingRetry && (
              <div className="col-span-2 text-xs text-warning-text">
                {t("status.pendingRetry")}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}
