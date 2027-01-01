import { FlaskConical, ListChecks } from "lucide-react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

import { MODEL_LIST_TEST_IDS } from "../testIds"
import type { ControlPanelProps } from "./ControlPanel.types"
import {
  CopyModelNames,
  getModelActionUnavailableReason,
} from "./CopyModelNames"
import { useModelBatchWindow } from "./ModelSelection"

type Rows = ControlPanelProps["filteredModels"]

/** Keep the disabled reason below the toolbar, outside its width calculation. */
export function ModelActionHint({ models, onBatch }: ModelActionProps) {
  const { t } = useTranslation(["modelList"])
  const state = useModelBatchWindow()
  const reason = state?.selection
    ? state.selectionReason
    : !models.length
      ? t("noMatchingModels")
      : !onBatch
        ? getModelActionUnavailableReason(t, models)
        : undefined
  if (!reason || state?.batchOpen) return null
  return (
    <p className="mt-1 text-xs text-muted-foreground" role="status">
      {reason}
    </p>
  )
}

type ModelActionProps = { models: Rows; onBatch?: () => void }

/** Copy the filtered list while batch testing follows the active selection. */
export function ModelActions({
  models,
  onBatch,
  mobile = false,
}: ModelActionProps & { mobile?: boolean }) {
  const { t } = useTranslation(["modelList"])
  const state = useModelBatchWindow()
  const selectionLabel = state?.selection ? t("tools.exit") : t("tools.select")
  const count = state?.count ?? models.length
  const batchLabel = state?.selection
    ? t("tools.testSelected")
    : t("batchVerify.actions.open")
  return (
    <ProductAnalyticsScope
      entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
      featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
      surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel}
    >
      <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-md bg-muted/50 p-1 max-sm:justify-between max-sm:gap-1 max-sm:[&_button]:min-h-9 max-sm:[&_button]:text-xs">
        <CopyModelNames models={models} mobile={mobile} />
        <Button
          size="sm"
          variant="outline"
          className="enabled:border-primary/50 enabled:text-primary max-sm:px-2"
          disabled={
            !state?.batchOpen &&
            (state?.selection
              ? !state.openSelectedBatch
              : !models.length || !onBatch)
          }
          aria-label={
            state?.batchOpen
              ? t("tools.resume")
              : state?.selection
                ? batchLabel + " " + count
                : batchLabel
          }
          data-testid={MODEL_LIST_TEST_IDS.batchVerifyButton}
          leftIcon={<FlaskConical className="size-4" />}
          analyticsAction={
            PRODUCT_ANALYTICS_ACTION_IDS.OpenBatchModelVerifyDialog
          }
          onClick={() => {
            if (state?.batchOpen) state.minimize(false)
            else if (state?.selection) state.openSelectedBatch?.()
            else onBatch?.()
          }}
        >
          {state?.batchOpen
            ? t("tools.resume")
            : (mobile
                ? state?.selection
                  ? t("tools.shortSelected")
                  : t("tools.shortBatch")
                : batchLabel) +
              " " +
              count}
        </Button>
        {state && (
          <Button
            variant="outline"
            size="sm"
            aria-label={selectionLabel}
            disabled={(!models.length && !state.selection) || state.batchOpen}
            aria-pressed={!!state.selection}
            className="max-sm:px-2"
            onClick={state.enter}
            leftIcon={<ListChecks className="size-4 max-sm:hidden" />}
          >
            {mobile
              ? state.selection
                ? t("tools.shortExit")
                : t("tools.shortSelect")
              : selectionLabel}
          </Button>
        )}
      </div>
    </ProductAnalyticsScope>
  )
}
