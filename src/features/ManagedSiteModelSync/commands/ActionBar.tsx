import { RefreshCw } from "lucide-react"
import { useTranslation } from "react-i18next"

import { SelectionDock } from "~/components/SelectionDock"
import { Button } from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import {
  MANAGED_SITE_MODEL_SYNC_ACTIONS,
  type ManagedSiteModelSyncAction,
} from "~/features/ManagedSiteModelSync/commands/actionState"
import {
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

const optionsEntrypoint = PRODUCT_ANALYTICS_ENTRYPOINTS.Options
const actionBarSurface =
  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar

interface ActionBarProps {
  isRunning: boolean
  activeAction?: ManagedSiteModelSyncAction | null
  isRefreshing?: boolean
  failedCount: number
  includesLimited?: boolean
  onRunAll: () => void
  onRetryFailed: () => void
  onRefresh: () => void
}

/**
 * Action button cluster for New API Model Sync execution controls.
 * @param props Component props container with run/retry callbacks.
 * @param props.isRunning Disables buttons while sync is in progress.
 * @param props.activeAction Identifies the action awaiting its execution promise.
 * @param props.isRefreshing Shows refresh progress while the latest snapshot is being reloaded.
 * @param props.failedCount Number of failed items eligible for retry.
 * @param props.includesLimited Indicates that the retry selection contains rate-limited channels.
 * @param props.onRunAll Handler to run all channels.
 * @param props.onRetryFailed Handler to retry failed executions.
 * @param props.onRefresh Handler to refresh execution results.
 */
export default function ActionBar({
  isRunning,
  activeAction,
  isRefreshing,
  failedCount,
  includesLimited,
  onRunAll,
  onRetryFailed,
  onRefresh,
}: ActionBarProps) {
  const { t } = useTranslation("managedSiteModelSync")
  const isBusy = isRunning || activeAction != null

  return (
    <ProductAnalyticsScope
      entrypoint={optionsEntrypoint}
      featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync}
      surfaceId={actionBarSurface}
    >
      <div className="flex flex-wrap gap-x-3 gap-y-density-3">
        <Button
          onClick={onRunAll}
          variant="default"
          disabled={isBusy}
          loading={activeAction === MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_ALL}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          {activeAction === MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_ALL
            ? t("execution.actions.runningAll")
            : t("execution.actions.runAll")}
        </Button>
        <Button
          onClick={onRetryFailed}
          variant="outline"
          disabled={isBusy || failedCount === 0}
          loading={
            activeAction === MANAGED_SITE_MODEL_SYNC_ACTIONS.RETRY_FAILED
          }
        >
          {activeAction === MANAGED_SITE_MODEL_SYNC_ACTIONS.RETRY_FAILED
            ? includesLimited
              ? t("common:status.retrying")
              : t("execution.actions.retryingFailed")
            : includesLimited
              ? t("common:siteWait.retryUnfinished")
              : t("execution.actions.retryFailed")}
        </Button>
        <Button
          onClick={onRefresh}
          variant="ghost"
          disabled={isBusy}
          loading={isRefreshing}
          leftIcon={<RefreshCw className="h-4 w-4" />}
        >
          {isRefreshing
            ? t("common:status.refreshing")
            : t("execution.actions.refresh")}
        </Button>
      </div>
    </ProductAnalyticsScope>
  )
}

/** Both tabs act on their own selection, including rows hidden by a filter. */
export function ModelSyncSelectionDock({
  selectedCount,
  onRunSelected,
  onClear,
  disabled,
  loading,
}: {
  selectedCount: number
  onRunSelected: () => void
  onClear: () => void
  disabled: boolean
  loading: boolean
}) {
  const { t } = useTranslation(["managedSiteModelSync", "ui"])
  if (!selectedCount) return null
  const label = `${t("execution.actions.runSelected")} (${selectedCount})`
  return (
    <SelectionDock
      label={label}
      summary={false}
      closeLabel={t("ui:multiSelect.cancelSelected")}
      onClose={onClear}
      closeDisabled={disabled}
    >
      <Button
        size="sm"
        className="min-h-9 rounded-full"
        onClick={onRunSelected}
        disabled={disabled}
        loading={loading}
      >
        {loading ? t("execution.actions.runningSelected") : label}
      </Button>
    </SelectionDock>
  )
}
