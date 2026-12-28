import {
  CircleAlert,
  CircleCheck,
  CircleMinus,
  Clock,
  Loader2,
  RefreshCw,
} from "lucide-react"
import { useEffect, useId, useRef } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import { useSiteWaitClock } from "~/components/SiteRequestFeedback"
import { Badge, Button, Card } from "~/components/ui"
import { Switch } from "~/components/ui/Switch"
import type { useModelSyncExclusions } from "~/features/ManagedSiteModelSync/exclusions/useModelSyncExclusions"
import {
  getModelSyncHistoryItemKey,
  getModelSyncHistoryResourceId,
} from "~/features/ManagedSiteModelSync/results/executionIdentity"
import ManagedSiteChannelLinkButton from "~/features/ManagedSiteWidgets/ManagedSiteChannelLinkButton"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  getModelSyncItemStatus,
  MODEL_SYNC_ITEM_STATUSES,
  type ExecutionHistoryItemResult,
} from "~/types/managedSiteModelSync"

/** Keep the clock local to the failed row and preserve any upstream detail. */
function FailureDetails({ item }: { item: ExecutionHistoryItemResult }) {
  const { t } = useTranslation("managedSiteModelSync")
  const { running } = useSiteWaitClock(item.retryAt)
  // Deferred attempts have a deadline but no HTTP response.
  const message =
    item.retryAt && !item.httpStatus
      ? running
        ? t("common:siteWait.unsent")
        : t("common:siteWait.unsentReady")
      : item.message
  return (
    <div className={item.retryAt ? "min-w-36" : undefined}>
      {item.retryAt ? (
        <Badge variant="warning">
          {running
            ? t("common:siteWait.limited")
            : t("common:siteWait.wasLimited")}
        </Badge>
      ) : (
        <Badge variant="destructive">{t("execution.status.failed")}</Badge>
      )}
      {message && (
        <p className="mt-density-1 text-xs text-muted-foreground">{message}</p>
      )}
      {item.httpStatus && (
        <p className="mt-density-1 text-xs text-muted-foreground">
          HTTP: {item.httpStatus}
        </p>
      )}
    </div>
  )
}

interface ResultsTableProps {
  items: ExecutionHistoryItemResult[]
  selectedKeys: Set<string>
  onSelectAll: (checked: boolean) => void
  onSelectItem: (resourceKey: string, checked: boolean) => void
  onRunSingle: (ref: ManagedResourceRef) => void
  isRunning: boolean
  runningResourceKey?: string | null
  canUseResource?: (ref: ManagedResourceRef) => boolean
  exclusions?: ReturnType<typeof useModelSyncExclusions>
  visibleColumns?: Partial<{
    status: boolean
    message: boolean
    attempts: boolean
    finishedAt: boolean
  }>
}

/**
 * Table displaying execution results with selection and per-channel actions.
 * @param props Component props bundle.
 * @param props.items Execution results to render.
 * @param props.selectedKeys Selected resource identity keys.
 * @param props.onSelectAll Handler to toggle all selections.
 * @param props.onSelectItem Handler to toggle a single selection.
 * @param props.onRunSingle Trigger to run sync for a single channel.
 * @param props.isRunning Whether any sync is currently running.
 * @param props.runningResourceKey Resource identity key currently executing, if any.
 * @param props.canUseResource Whether the reference belongs to the active managed site.
 * @param props.exclusions Persisted model-sync participation controls.
 * @param props.visibleColumns Optional column visibility overrides.
 * @returns Card containing results table.
 */
export default function ResultsTable({
  items,
  selectedKeys,
  onSelectAll,
  onSelectItem,
  onRunSingle,
  isRunning,
  runningResourceKey,
  visibleColumns,
  canUseResource = () => true,
  exclusions,
}: ResultsTableProps) {
  const { t } = useTranslation("managedSiteModelSync")
  const autoSaveHintId = useId()

  const selectableItems = items.filter(
    (item) => item.resourceRef && canUseResource(item.resourceRef),
  )
  const allSelected =
    selectableItems.length > 0 &&
    selectableItems.every((item) =>
      selectedKeys.has(getModelSyncHistoryItemKey(item)),
    )
  const someSelected = selectedKeys.size > 0 && !allSelected
  const selectAllRef = useRef<HTMLInputElement | null>(null)
  const columns = {
    status: visibleColumns?.status ?? true,
    message: visibleColumns?.message ?? true,
    attempts: visibleColumns?.attempts ?? true,
    finishedAt: visibleColumns?.finishedAt ?? true,
  }

  useEffect(() => {
    const element = selectAllRef.current
    if (!element) return

    element.indeterminate = someSelected
  }, [someSelected])

  return (
    <Card padding="none">
      <div className="relative overflow-x-auto rounded-[var(--corner-inner-radius)]">
        <table className="w-full">
          <thead className="border-b border-border bg-surface-subtle dark:bg-card">
            <tr>
              <th className="px-4 py-density-3 text-left">
                <label className="inline-flex size-(--density-control-xs) cursor-pointer items-center justify-center rounded-xs has-[:disabled]:cursor-not-allowed">
                  <input
                    ref={selectAllRef}
                    type="checkbox"
                    aria-label={t("execution.table.selectAllChannels")}
                    checked={allSelected}
                    disabled={selectableItems.length === 0}
                    onChange={(e) => onSelectAll(e.target.checked)}
                    className="h-4 w-4 rounded border-border-strong text-theme-600 focus:ring-ring"
                  />
                </label>
              </th>
              {columns.status && (
                <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                  {t("execution.table.status")}
                </th>
              )}
              <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                {t("execution.table.channelId")}
              </th>
              <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                {t("execution.table.channelName")}
              </th>
              {columns.message && (
                <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                  {t("execution.table.message")}
                </th>
              )}
              {columns.attempts && (
                <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                  {t("execution.table.attempts")}
                </th>
              )}
              {columns.finishedAt && (
                <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                  {t("execution.table.finishedAt")}
                </th>
              )}
              {exclusions && (
                <th className="px-4 py-density-3 text-left text-sm font-medium text-secondary-foreground">
                  {t("execution.exclusions.title")}
                  <p
                    id={autoSaveHintId}
                    className="mt-density-1 text-xs font-normal text-muted-foreground"
                  >
                    {t("execution.exclusions.autoSave")}
                  </p>
                </th>
              )}
              <th className="sticky right-0 z-20 border-l border-border bg-surface-subtle px-4 py-density-3 text-right text-sm font-medium text-secondary-foreground shadow-[-8px_0_12px_-12px_var(--table-edge-shadow)] dark:bg-card">
                {t("execution.table.actions")}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((item) => {
              const resourceKey = getModelSyncHistoryItemKey(item)
              const available = Boolean(
                item.resourceRef && canUseResource(item.resourceRef),
              )
              const isRunningThis = runningResourceKey === resourceKey
              const isSavingExclusion = Boolean(
                item.resourceRef && exclusions?.isSaving(item.resourceRef),
              )
              const status = getModelSyncItemStatus(item)
              const currentlyExcluded = Boolean(
                available &&
                item.resourceRef &&
                exclusions?.isExcluded(item.resourceRef),
              )

              return (
                <tr
                  key={resourceKey}
                  className="group hover:bg-surface-subtle dark:hover:bg-card"
                >
                  <td className="px-4 py-density-3">
                    <label className="inline-flex size-(--density-control-xs) cursor-pointer items-center justify-center rounded-xs has-[:disabled]:cursor-not-allowed">
                      <input
                        type="checkbox"
                        aria-label={t("execution.table.selectChannel", {
                          name: item.channelName,
                        })}
                        checked={selectedKeys.has(resourceKey)}
                        disabled={!available}
                        onChange={(e) =>
                          onSelectItem(resourceKey, e.target.checked)
                        }
                        className="h-4 w-4 rounded border-border-strong text-theme-600 focus:ring-ring"
                      />
                    </label>
                  </td>
                  {columns.status && (
                    <td className="px-4 py-density-3">
                      {status === MODEL_SYNC_ITEM_STATUSES.Skipped ? (
                        <CircleMinus className="h-5 w-5 text-muted-foreground" />
                      ) : status === MODEL_SYNC_ITEM_STATUSES.Success ? (
                        <CircleCheck className="h-5 w-5 text-success-indicator" />
                      ) : item.retryAt ? (
                        <Clock className="size-5 text-warning-text" />
                      ) : (
                        <CircleAlert className="h-5 w-5 text-destructive-indicator" />
                      )}
                    </td>
                  )}
                  <td className="px-4 py-density-3 text-sm text-foreground">
                    {getModelSyncHistoryResourceId(item)}
                  </td>
                  <td className="px-4 py-density-3 text-sm text-foreground">
                    <ManagedSiteChannelLinkButton
                      resourceRef={
                        available ? (item.resourceRef ?? undefined) : undefined
                      }
                      channelName={item.channelName}
                      className="h-auto min-h-0 justify-start p-0 text-sm"
                    />
                    {currentlyExcluded && (
                      <p className="mt-density-1">
                        <Badge variant="secondary">
                          {t("execution.exclusions.excludedLabel")}
                        </Badge>
                      </p>
                    )}
                    {!available && (
                      <p className="mt-density-1 text-xs text-muted-foreground">
                        {t("execution.table.resourceUnavailable")}
                      </p>
                    )}
                  </td>
                  {columns.message && (
                    <td className="px-4 py-density-3">
                      {status === MODEL_SYNC_ITEM_STATUSES.Skipped ? (
                        <div>
                          <Badge variant="secondary">
                            {t("execution.status.skipped")}
                          </Badge>
                          <p className="mt-density-1 text-xs text-muted-foreground">
                            {t("execution.exclusions.skippedReason")}
                          </p>
                        </div>
                      ) : status === MODEL_SYNC_ITEM_STATUSES.Success ? (
                        <Badge variant="success">
                          {t("execution.status.success")}
                        </Badge>
                      ) : (
                        <FailureDetails item={item} />
                      )}
                    </td>
                  )}
                  {columns.attempts && (
                    <td className="px-4 py-density-3 text-sm text-muted-foreground">
                      {item.attempts}
                    </td>
                  )}
                  {columns.finishedAt && (
                    <td className="px-4 py-density-3 text-sm text-muted-foreground">
                      <DateTime
                        value={
                          item.finishedAt
                            ? new Date(item.finishedAt)
                            : undefined
                        }
                      />
                    </td>
                  )}
                  {exclusions && (
                    <td className="px-4 py-density-3">
                      <Switch
                        size="sm"
                        checked={Boolean(
                          item.resourceRef &&
                          exclusions.isExcluded(item.resourceRef),
                        )}
                        onChange={(excluded) => {
                          if (item.resourceRef)
                            void exclusions.setExcluded(
                              item.resourceRef,
                              excluded,
                            )
                        }}
                        disabled={
                          !available ||
                          isRunning ||
                          exclusions.isLoading ||
                          Boolean(exclusions.error) ||
                          isSavingExclusion
                        }
                        aria-busy={isSavingExclusion}
                        aria-describedby={autoSaveHintId}
                        aria-label={t("execution.exclusions.toggle", {
                          name: item.channelName,
                        })}
                      />
                      {isSavingExclusion && (
                        <span
                          role="status"
                          className="mt-density-1 flex items-center gap-x-1 text-xs whitespace-nowrap text-muted-foreground"
                        >
                          <Loader2
                            className="h-3 w-3 animate-spin"
                            aria-hidden="true"
                          />
                          {t("common:status.saving")}
                        </span>
                      )}
                    </td>
                  )}
                  <td className="sticky right-0 z-10 border-l border-border-subtle bg-card px-4 py-density-3 text-right shadow-[-8px_0_12px_-12px_var(--table-edge-shadow)] group-hover:bg-surface-subtle dark:border-border dark:bg-background dark:group-hover:bg-card">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        item.resourceRef && onRunSingle(item.resourceRef)
                      }
                      disabled={isRunning || !available}
                      loading={isRunningThis}
                      aria-label={t("execution.table.syncChannel")}
                      title={t(
                        available
                          ? "execution.table.syncChannel"
                          : "execution.table.resourceUnavailable",
                      )}
                      leftIcon={<RefreshCw className="h-4 w-4" />}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}
