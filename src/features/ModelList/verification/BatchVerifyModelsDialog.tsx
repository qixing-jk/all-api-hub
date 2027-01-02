import type { TFunction } from "i18next"
import type { HTMLAttributes } from "react"
import {
  forwardRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react"
import { useTranslation } from "react-i18next"
import { Virtuoso } from "react-virtuoso"

import {
  ActionGroup,
  Badge,
  Button,
  Checkbox,
  Heading5,
  Modal,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { formatModelListSourceLabel } from "~/features/ModelList/catalog/sourceLabels"
import {
  getBatchVerifyModelCheckboxTestId,
  getBatchVerifyRowTestId,
} from "~/features/ModelList/testIds"
import {
  MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES,
  MODEL_LIST_BATCH_VERIFY_CONCURRENCY,
  type BatchVerifyApiTypeMode,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  BATCH_PREFLIGHT_STATUSES,
  BATCH_VERIFY_ROW_STATUSES,
  BATCH_VERIFY_ROW_SUMMARIES,
  isAccountBatchVerifyModelItem,
  isBatchModelProbe,
  summarizeBatchPreflight,
  type BatchPreflight,
  type BatchVerifyRow,
} from "~/features/ModelList/verification/batchVerificationState"
import {
  useBatchVerifyModels,
  type BatchVerifyRunOutcome,
} from "~/features/ModelList/verification/useBatchVerifyModels"
import { formatLatency } from "~/features/Verification/api/utils"
import { VerificationMediaPreview } from "~/features/Verification/api/VerificationMediaPreview"
import { useIsSmallScreen } from "~/hooks/useMediaQuery"
import { cn } from "~/lib/utils"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_PROBE_STATUSES,
  getApiVerificationProbeDefinitions,
  getProbesForModality,
  MODEL_TEST_MODALITIES,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
  type ApiVerificationProbeResult,
} from "~/services/verification/aiApiVerification"
import {
  getApiVerificationApiTypeLabel,
  getApiVerificationModeLabel,
  getApiVerificationProbeLabel,
} from "~/services/verification/aiApiVerification/i18n"

import { useModelBatchWindow } from "../filtering/ModelSelection"
import { getModelListSourceIdentityKey } from "../presentation/modelListItems"

/** Resolve a failed probe row to localized, stable user-facing feedback. */
function resolveFailureSummaryText(
  t: TFunction,
  result: ApiVerificationProbeResult,
) {
  const fallback =
    result.summary.trim() || t("modelList:batchVerify.messages.unexpected")

  if (!result.summaryKey) {
    return fallback
  }

  return t(`aiApiVerification:${result.summaryKey}`, {
    ...(result.summaryParams ?? {}),
    defaultValue: fallback,
  })
}

/** Translate the current row outcome without changing or replaying its probes. */
function getRowSummary(t: TFunction, row: BatchVerifyRow): string {
  switch (row.summary) {
    case BATCH_VERIFY_ROW_SUMMARIES.Pending:
      return t("modelList:batchVerify.messages.pending")
    case BATCH_VERIFY_ROW_SUMMARIES.Running:
      return t("modelList:batchVerify.status.running")
    case BATCH_VERIFY_ROW_SUMMARIES.SecretUnavailable:
      return t("modelList:keyDialog.secretUnavailable")
    case BATCH_VERIFY_ROW_SUMMARIES.NoKey:
      return t("modelList:batchVerify.messages.noCompatibleRuntimeKey")
    case BATCH_VERIFY_ROW_SUMMARIES.NoProbes:
      return t("modelList:batchVerify.messages.noApplicableProbes")
    case BATCH_VERIFY_ROW_SUMMARIES.InventoryOnly:
      return t("aiApiVerification:verifyDialog.status.unverified")
    case BATCH_VERIFY_ROW_SUMMARIES.Stopped:
      return t("modelList:batchVerify.messages.stopped")
    case BATCH_VERIFY_ROW_SUMMARIES.Duplicate:
      return t("modelList:tools.duplicate")
    case BATCH_VERIFY_ROW_SUMMARIES.NotSelected:
      return t("modelList:batchVerify.messages.notSelected")
    case BATCH_VERIFY_ROW_SUMMARIES.Failed:
      return ""
    case BATCH_VERIFY_ROW_SUMMARIES.Results:
      return t("modelList:batchVerify.messages.probeSummary", {
        count: row.results.length,
        pass: row.results.filter(
          (result) => result.status === API_VERIFICATION_PROBE_STATUSES.Pass,
        ).length,
        fail: row.results.filter(
          (result) => result.status === API_VERIFICATION_PROBE_STATUSES.Fail,
        ).length,
        unsupported: row.results.filter(
          (result) =>
            result.status === API_VERIFICATION_PROBE_STATUSES.Unsupported,
        ).length,
      })
    default:
      return row.summary
  }
}

const ALL_ROWS = "all"
const RATE_LIMIT_STATUS = 429
const ROW_FILTERS = [
  ALL_ROWS,
  BATCH_VERIFY_ROW_STATUSES.PASS,
  BATCH_VERIFY_ROW_STATUSES.FAIL,
  BATCH_VERIFY_ROW_STATUSES.SKIPPED,
  BATCH_VERIFY_ROW_STATUSES.STOPPED,
] as const

/** Explain preflight separately from the result of a completed run. */
function preflightLabel(
  t: TFunction,
  status: BatchPreflight["status"] | undefined,
) {
  switch (status) {
    case BATCH_PREFLIGHT_STATUSES.Ready:
      return t("modelList:tools.ready")
    case BATCH_PREFLIGHT_STATUSES.NoKey:
      return t("modelList:batchVerify.messages.noCompatibleRuntimeKey")
    case BATCH_PREFLIGHT_STATUSES.SecretUnavailable:
      return t("modelList:keyDialog.secretUnavailable")
    case BATCH_PREFLIGHT_STATUSES.Unknown:
      return t("modelList:tools.unknown")
    case BATCH_PREFLIGHT_STATUSES.Deferred:
      return t("modelList:tools.deferred")
    default:
      return t("modelList:tools.checking")
  }
}

/** Group by account or profile, independent of model name and quote order. */
function sourceId(row: BatchVerifyRow) {
  return getModelListSourceIdentityKey(row.item)
}

/** Cap the batch row list to half the viewport while preserving a test-safe fallback. */
function getBatchVerifyListMaxHeight() {
  return typeof window === "undefined" ? 360 : window.innerHeight * 0.5
}

const BatchVerifyRowsList = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function BatchVerifyRowsList({ children, className, ...props }, ref) {
  return (
    <div
      ref={ref}
      className={cn("min-w-0 overflow-x-hidden", className)}
      {...props}
    >
      {children}
    </div>
  )
})

const BatchVerifyRowsItem = forwardRef<
  HTMLDivElement,
  HTMLAttributes<HTMLDivElement>
>(function BatchVerifyRowsItem({ children, className, ...props }, ref) {
  return (
    <div ref={ref} className={cn("px-0 py-0", className)} {...props}>
      {children}
    </div>
  )
})

const WORKBENCH_TABS = {
  Results: "results",
  Setup: "setup",
} as const
type WorkbenchTab = (typeof WORKBENCH_TABS)[keyof typeof WORKBENCH_TABS]

const CONCURRENCY_SETTINGS = {
  Min: 1,
  Max: 16,
  WarningAbove: 6,
  Presets: [1, 2, 4],
} as const
const VALID_CONCURRENCY = /^([1-9]|1[0-6])$/

type BatchVerifyModelsDialogProps = {
  isOpen: boolean
  onClose: () => void
  outside?: number
  onManageKey?: (item: BatchVerifyModelItem) => void
  items: BatchVerifyModelItem[]
  onComplete?: (outcomes: BatchVerifyRunOutcome[]) => void
}
/**
 * Dialog for running a New API-style batch model availability test over the
 * frozen selection or filtered list.
 */
export function BatchVerifyModelsDialog({
  isOpen,
  onClose,
  onManageKey,
  outside = 0,
  items,
  onComplete,
}: BatchVerifyModelsDialogProps) {
  const { t, i18n } = useTranslation(["modelList", "aiApiVerification"])
  const {
    rows,
    favoriteKeys,
    chooseFavoriteKey,
    concurrency,
    temporaryConcurrency,
    setConcurrency,
    preflight,
    selectedModelKeys,
    verificationMode,
    setVerificationMode,
    apiTypeMode,
    setApiTypeMode,
    selectedProbeIds,
    selectedModelKeySet,
    isRunning,
    hasStarted,
    lastRunProbeCalls,
    summary,
    canClose,
    canStart,
    areAllModelsSelected,
    toggleProbe,
    toggleModel,
    selectAllModels,
    clearSelectedModels,
    runBatch,
    stopBatch,
  } = useBatchVerifyModels({ isOpen, items })
  const runAndReport = async (...args: Parameters<typeof runBatch>) => {
    const outcomes = await runBatch(...args)
    if (outcomes) onComplete?.(outcomes)
  }
  const windowState = useModelBatchWindow()
  const [filter, setFilter] = useState<(typeof ROW_FILTERS)[number]>(ALL_ROWS)
  const [query, setQuery] = useState("")
  const [activeRunKeys, setActiveRunKeys] = useState<Set<string>>(new Set())
  const [concurrencyInput, setConcurrencyInput] = useState(String(concurrency))
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>(
    WORKBENCH_TABS.Results,
  )
  const isSmallScreen = useIsSmallScreen()
  const [desktopExpanded, setDesktopExpanded] = useState(false)
  const configExpanded = isSmallScreen
    ? workbenchTab === WORKBENCH_TABS.Setup
    : desktopExpanded
  const [concurrencyPopoverOpen, setConcurrencyPopoverOpen] = useState(false)
  const concurrencyTrigger = useRef<HTMLButtonElement>(null)
  const concurrencyBoundary = useRef<HTMLDivElement>(null)
  const setupBar = useRef<HTMLDivElement>(null)
  const concurrencyPopover = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const bar = setupBar.current
    const anchor = concurrencyBoundary.current
    const popover = concurrencyPopover.current
    if (!isOpen || !concurrencyPopoverOpen || !bar || !anchor || !popover)
      return

    const placePopover = () => {
      // The top bar is the containing block in either position. Use its safe
      // right edge when there's no room to start the editor at the chip.
      const gap = bar.clientWidth - anchor.offsetLeft - popover.offsetWidth
      popover.style.setProperty("--concurrency-right", `${Math.max(0, gap)}px`)
      popover.style.setProperty(
        "--concurrency-top",
        gap >= 0 ? `${anchor.offsetTop + anchor.offsetHeight}px` : "100%",
      )
    }

    placePopover()
    const observer = new ResizeObserver(placePopover)
    observer.observe(bar)
    // Wrapping and changes to the labels can move the chip within the same bar.
    for (const control of bar.children) observer.observe(control)
    return () => observer.disconnect()
  }, [isOpen, isSmallScreen, concurrencyPopoverOpen])

  useEffect(() => {
    if (!concurrencyPopoverOpen) return
    const dismissOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !concurrencyBoundary.current?.contains(event.target)
      )
        setConcurrencyPopoverOpen(false)
    }
    document.addEventListener("pointerdown", dismissOutside, true)
    return () =>
      document.removeEventListener("pointerdown", dismissOutside, true)
  }, [concurrencyPopoverOpen])
  useEffect(() => {
    if (isOpen) {
      setWorkbenchTab(WORKBENCH_TABS.Results)
      setDesktopExpanded(false)
    }
  }, [isOpen])
  useEffect(() => {
    if (isRunning) {
      setDesktopExpanded(false)
      setConcurrencyPopoverOpen(false)
    }
  }, [isRunning])
  useEffect(() => {
    if (isOpen) setConcurrencyInput(String(concurrency))
  }, [isOpen, concurrency])
  const concurrencyValue = Number(concurrencyInput)
  const concurrencyValid = VALID_CONCURRENCY.test(concurrencyInput)
  const selectedItems = useMemo(
    () =>
      items.flatMap((item) => {
        const resolved = selectedModelKeySet.has(item.key)
          ? favoriteKeys.resolve(item)
          : undefined
        return resolved ? [resolved] : []
      }),
    [items, selectedModelKeySet, favoriteKeys],
  )
  const { estimate, requestLimit, duplicates, counts, originCount } = useMemo(
    () =>
      summarizeBatchPreflight(
        selectedItems,
        apiTypeMode,
        selectedProbeIds,
        preflight,
      ),
    [selectedItems, apiTypeMode, selectedProbeIds, preflight],
  )
  const failed = rows.filter(
    (row) =>
      row.status === BATCH_VERIFY_ROW_STATUSES.FAIL &&
      selectedModelKeySet.has(row.item.key),
  )
  const limited = failed.filter((row) =>
    row.results.some(
      (result) =>
        result.status === API_VERIFICATION_PROBE_STATUSES.Fail &&
        (result.output as { inferredHttpStatus?: number } | undefined)
          ?.inferredHttpStatus === RATE_LIMIT_STATUS &&
        isBatchModelProbe(row.item, result.id),
    ),
  )
  const retry = (targets: BatchVerifyRow[], retryLimit?: number) => {
    setFilter(ALL_ROWS)
    setQuery("")
    const targetKeys = new Set(targets.map((row) => row.item.key))
    setActiveRunKeys(targetKeys)
    void runAndReport(targetKeys, retryLimit)
  }

  const grouped = useMemo(() => {
    const groups = new Map<string, BatchVerifyRow[]>()
    for (const row of rows) {
      if (
        (filter !== ALL_ROWS && row.status !== filter) ||
        !row.item.modelId.toLowerCase().includes(query.trim().toLowerCase())
      )
        continue
      const id = sourceId(row)
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)?.push(row)
    }
    return Array.from(groups.values()).flat()
  }, [rows, filter, query])
  const multi =
    new Set(rows.map(sourceId)).size > 1 ||
    rows.some((row) => row.item.comparisonGroup !== undefined)
  const hidden =
    selectedModelKeys.length -
    grouped.filter((row) => selectedModelKeySet.has(row.item.key)).length
  const [listHeight, setListHeight] = useState(0)
  useEffect(() => {
    if (!hasStarted) setListHeight(0)
  }, [rows, hasStarted])
  const apiTypeOptions = useMemo(
    () => [
      {
        value: MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        label: t("modelList:batchVerify.apiType.auto"),
      },
      {
        value: API_TYPES.OPENAI_COMPATIBLE,
        label: getApiVerificationApiTypeLabel(t, API_TYPES.OPENAI_COMPATIBLE),
      },
      {
        value: API_TYPES.OPENAI,
        label: getApiVerificationApiTypeLabel(t, API_TYPES.OPENAI),
      },
      {
        value: API_TYPES.ANTHROPIC,
        label: getApiVerificationApiTypeLabel(t, API_TYPES.ANTHROPIC),
      },
      {
        value: API_TYPES.GOOGLE,
        label: getApiVerificationApiTypeLabel(t, API_TYPES.GOOGLE),
      },
    ],
    [t],
  )

  const probeOptions = useMemo(() => {
    const seenProbeIds = new Set<ApiVerificationProbeId>()
    const options: { id: ApiVerificationProbeId; label: string }[] = []

    const addProbe = (probeId: ApiVerificationProbeId) => {
      if (seenProbeIds.has(probeId)) return
      seenProbeIds.add(probeId)
      options.push({
        id: probeId,
        label: getApiVerificationProbeLabel(t, probeId),
      })
    }

    for (const apiType of Object.values(API_TYPES)) {
      for (const probe of getApiVerificationProbeDefinitions(apiType)) {
        addProbe(probe.id)
      }
    }

    for (const modality of Object.values(MODEL_TEST_MODALITIES)) {
      for (const probe of getProbesForModality(modality)) {
        addProbe(probe.id)
      }
    }

    return options
  }, [t])

  const getRowSourceLabel = (row: BatchVerifyRow) =>
    formatModelListSourceLabel(
      row.item.source,
      {
        formatProfileLabel: ({ name, host }) =>
          t("modelList:sourceLabels.profileBadge", { name, host }),
        formatProviderCatalogLabel: ({ providerName }) =>
          t("modelList:sourceLabels.providerCatalogBadge", {
            provider: providerName,
          }),
        formatPersonalizedCatalogLabel: ({ accountName }) =>
          t("modelList:sourceLabels.personalizedCatalogBadge", {
            account: accountName,
          }),
      },
      row.item.favorite ? undefined : row.item.sourceIdentity,
    )

  const renderRow = (row: BatchVerifyRow, index: number) => {
    const favorite = row.item.favorite
    const { inventory, selected } = favoriteKeys.selection(row.item)
    const check = isAccountBatchVerifyModelItem(row.item)
      ? preflight.get(row.item.key)?.status
      : BATCH_PREFLIGHT_STATUSES.Ready
    const rowSummary = hasStarted
      ? getRowSummary(t, row)
      : duplicates.has(row.item.key)
        ? t("modelList:tools.duplicate")
        : preflightLabel(t, check)
    const keyStatus = hasStarted ? row.summary : check
    const missing =
      keyStatus === BATCH_VERIFY_ROW_SUMMARIES.NoKey ||
      keyStatus === BATCH_VERIFY_ROW_SUMMARIES.SecretUnavailable
    const sourceLabel = getRowSourceLabel(row)

    const statusText =
      row.status === BATCH_VERIFY_ROW_STATUSES.STOPPED
        ? t("modelList:tools.stopped")
        : row.status === BATCH_VERIFY_ROW_STATUSES.PASS
          ? t("modelList:batchVerify.status.pass")
          : row.status === BATCH_VERIFY_ROW_STATUSES.FAIL
            ? t("modelList:batchVerify.status.fail")
            : row.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED
              ? t("modelList:batchVerify.status.skipped")
              : row.status === BATCH_VERIFY_ROW_STATUSES.RUNNING
                ? t("modelList:batchVerify.status.running")
                : t("modelList:batchVerify.status.pending")
    const statusDotClass =
      row.status === BATCH_VERIFY_ROW_STATUSES.PASS
        ? "bg-success"
        : row.status === BATCH_VERIFY_ROW_STATUSES.FAIL
          ? "bg-destructive"
          : row.status === BATCH_VERIFY_ROW_STATUSES.RUNNING
            ? "bg-primary animate-pulse"
            : row.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED
              ? "bg-warning"
              : "bg-muted-foreground"

    return (
      <div
        data-testid={getBatchVerifyRowTestId(row.item.key)}
        className="border-b border-border-subtle px-3 py-density-3 dark:border-border"
      >
        {(!index || sourceId(grouped[index - 1]!) !== sourceId(row)) && (
          <h4 className="-mx-3 -mt-density-3 mb-density-2 border-b border-border-subtle bg-muted/30 px-3 py-density-2 text-xs font-semibold text-muted-foreground dark:border-border">
            {favorite?.providerName ?? sourceLabel.label}
          </h4>
        )}
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-2 gap-y-density-1 sm:gap-x-3">
          <Checkbox
            checked={selectedModelKeySet.has(row.item.key)}
            onCheckedChange={() => toggleModel(row.item.key)}
            disabled={isRunning || (!!favorite && !selected)}
            aria-label={t("modelList:batchVerify.modelSelection.toggle", {
              model: row.item.modelId,
            })}
            data-testid={getBatchVerifyModelCheckboxTestId(row.item.key)}
            className="mt-0.5"
          />
          <div className="min-w-0">
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-1">
              <div className="min-w-0 text-sm font-semibold wrap-anywhere text-foreground">
                {row.item.modelId}
              </div>
              {!multi && (
                <span
                  className="sr-only"
                  title={sourceLabel.title ?? sourceLabel.label}
                >
                  {sourceLabel.label}
                </span>
              )}
              {row.item.comparisonGroup && (
                <Badge variant="outline" size="sm">
                  {row.item.comparisonGroup}
                </Badge>
              )}
            </div>
            {favorite && (
              <div className="mt-density-1 text-xs text-muted-foreground dark:text-secondary-foreground">
                {favorite.group && <span>{favorite.group} · </span>}
                {favorite.quotedAt && (
                  <span>
                    {new Date(favorite.quotedAt).toLocaleString(
                      i18n.resolvedLanguage || i18n.language,
                      {
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        hourCycle: "h23",
                      },
                    )}{" "}
                    ·{" "}
                  </span>
                )}
                {!inventory ? (
                  t("modelList:keyDialog.loading")
                ) : inventory.options.length === 0 ? (
                  inventory.failed ? (
                    t("modelList:status.fallback.loadKeysFailedFallback")
                  ) : (
                    t("modelList:batchVerify.messages.noCompatibleRuntimeKey")
                  )
                ) : favorite.chooseFrom ? (
                  <SearchableSelect
                    aria-label={t("modelList:favorites.chooseAccountKey")}
                    placeholder={t("modelList:favorites.chooseAccountKey")}
                    options={inventory.options}
                    value={selected?.value ?? ""}
                    onChange={(value) => chooseFavoriteKey(row.item.key, value)}
                    disabled={isRunning}
                  />
                ) : !row.runtimeKeyName && selected ? (
                  t("modelList:batchVerify.runtimeKeyUsed", {
                    name: selected.label,
                  })
                ) : null}
              </div>
            )}
            {rowSummary && (!favorite || hasStarted) && (
              <div className="mt-density-1 text-xs wrap-anywhere text-muted-foreground dark:text-secondary-foreground">
                {rowSummary}
              </div>
            )}
            {missing && row.item.keyRecovery && onManageKey && !isRunning && (
              <Button
                variant="link"
                className="px-0"
                size="sm"
                onClick={() => onManageKey(row.item)}
              >
                {t("modelList:actions.openSelectedAccountKeys")}
              </Button>
            )}
          </div>
          <div className="flex flex-col items-end gap-x-2 gap-y-1 pt-0.5 text-right sm:flex-row-reverse sm:items-center">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span
                className={cn("size-2 rounded-full", statusDotClass)}
                aria-hidden="true"
              />
              <span>{statusText}</span>
            </span>
            {Number.isFinite(row.latencyMs) && row.latencyMs > 0 && (
              <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                {formatLatency(row.latencyMs)}
              </span>
            )}
          </div>
        </div>
        {row.status === BATCH_VERIFY_ROW_STATUSES.FAIL && !isRunning && (
          <div className="mt-density-2 flex justify-end">
            <Button
              variant="link"
              size="sm"
              className="h-auto px-0 text-xs"
              aria-label={`${t("modelList:tools.retry")} ${row.item.modelId}`}
              disabled={
                !selectedModelKeySet.has(row.item.key) ||
                !canStart ||
                !concurrencyValid
              }
              onClick={() => retry([row])}
            >
              {t("modelList:tools.retry")}
            </Button>
          </div>
        )}
      </div>
    )
  }

  const filterLabels = {
    [ALL_ROWS]: t("modelList:batchVerify.counts.total", {
      value: summary.total,
    }),
    [BATCH_VERIFY_ROW_STATUSES.PASS]: t("modelList:batchVerify.counts.pass", {
      value: summary.pass,
    }),
    [BATCH_VERIFY_ROW_STATUSES.FAIL]: t("modelList:batchVerify.counts.fail", {
      value: summary.fail,
    }),
    [BATCH_VERIFY_ROW_STATUSES.SKIPPED]: t(
      "modelList:batchVerify.counts.skipped",
      { value: summary.skipped },
    ),
    [BATCH_VERIFY_ROW_STATUSES.STOPPED]:
      t("modelList:tools.stopped") + " " + summary.stopped,
  }
  const header = (
    <div className="min-w-0">
      <Heading5 className="truncate">
        {items[0]?.favorite
          ? t("modelList:favorites.testModel")
          : t("modelList:batchVerify.title")}
      </Heading5>
      <div className="mt-density-1 text-xs text-muted-foreground">
        {items[0]?.favorite
          ? items[0].modelId
          : multi
            ? t("modelList:tools.scope", {
                models: new Set(selectedItems.map((item) => item.modelId)).size,
                offers: selectedModelKeys.length,
              })
            : t("modelList:batchVerify.subtitle", {
                count: selectedModelKeys.length,
              })}
        {outside > 0 && (
          <> · {t("modelList:tools.outside", { value: outside })}</>
        )}
      </div>
    </div>
  )

  const rateLimitMessage =
    temporaryConcurrency === null
      ? undefined
      : t("modelList:batchVerify.footer.rateLimited", {
          configured: concurrency,
        })
  const activeRunRows = rows.filter((row) => activeRunKeys.has(row.item.key))
  const activeCompletedCount = activeRunRows.filter(
    (row) =>
      row.status === BATCH_VERIFY_ROW_STATUSES.PASS ||
      row.status === BATCH_VERIFY_ROW_STATUSES.FAIL ||
      row.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED,
  ).length
  // Only a stop in the current run interrupts live progress. Once idle, keep
  // unfinished models from earlier runs visible after a partial retry.
  const unfinishedCount =
    isRunning &&
    !activeRunRows.some(
      (row) => row.status === BATCH_VERIFY_ROW_STATUSES.STOPPED,
    )
      ? 0
      : summary.stopped
  const showRateLimitMessage =
    isRunning && unfinishedCount === 0 && rateLimitMessage !== undefined
  let footerMessage: string
  if (showRateLimitMessage) {
    footerMessage = rateLimitMessage
  } else if (unfinishedCount > 0) {
    footerMessage = t("modelList:batchVerify.footer.stopped", {
      count: unfinishedCount,
    })
  } else if (isRunning) {
    footerMessage = t("modelList:batchVerify.footer.running", {
      completed: activeCompletedCount,
      count: activeRunKeys.size,
    })
  } else if (hasStarted) {
    const skipped = rows.filter(
      (row) =>
        row.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED &&
        row.summary !== BATCH_VERIFY_ROW_SUMMARIES.NotSelected,
    ).length
    const results = [
      t("modelList:batchVerify.footer.finished"),
      t("modelList:batchVerify.footer.passed", { count: summary.pass }),
      t("modelList:batchVerify.footer.failed", { count: summary.fail }),
      t("modelList:batchVerify.footer.skipped", { count: skipped }),
    ]
    footerMessage = results.join(" · ")
  } else if (selectedModelKeys.length === 0) {
    footerMessage = t("modelList:batchVerify.modelSelection.noneSelected")
  } else if (selectedProbeIds.length === 0) {
    footerMessage = t("modelList:batchVerify.probes.noneSelected")
  } else if (!concurrencyValid) {
    footerMessage = t("modelList:tools.concurrencyInvalid")
  } else if (counts.pending > 0) {
    footerMessage = t("modelList:batchVerify.footer.checking")
  } else if (counts.ready === 0 && counts.deferred + counts.unknown > 0) {
    footerMessage = t("modelList:batchVerify.footer.checkOnStart")
  } else {
    footerMessage = t("modelList:batchVerify.footer.ready", {
      count: counts.ready,
    })
  }

  const footer = (
    <ProductAnalyticsScope
      entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
      featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
      surfaceId={
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog
      }
    >
      <div className="relative flex flex-col gap-x-2 gap-y-density-2 sm:flex-row sm:items-center sm:justify-between">
        <p
          role="status"
          className={cn(
            "min-w-0 text-xs font-medium text-foreground",
            showRateLimitMessage && "text-warning-text",
          )}
        >
          {footerMessage}
        </p>
        <ActionGroup className="shrink-0">
          <details className="text-xs text-muted-foreground sm:relative">
            <summary className="cursor-pointer rounded-md px-2 py-1 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
              {t("modelList:batchVerify.details")}
            </summary>
            <div className="absolute right-0 bottom-full z-20 mb-2 max-h-[45dvh] w-80 max-w-full space-y-density-2 overflow-auto rounded-md border border-border bg-background p-3 shadow-lg max-sm:left-0 sm:max-w-none">
              <p className="font-medium">
                {t("modelList:tools.requests", { value: estimate })}
              </p>
              <dl className="flex flex-wrap gap-x-3 gap-y-1 tabular-nums">
                {[
                  [t("modelList:batchVerify.workbench.ready"), counts.ready],
                  [
                    t("modelList:batchVerify.workbench.missing"),
                    counts.missing,
                  ],
                  [
                    t("modelList:batchVerify.workbench.unreadable"),
                    counts.unreadable,
                  ],
                  [
                    t("modelList:batchVerify.workbench.merged"),
                    duplicates.size,
                  ],
                  [
                    t("modelList:batchVerify.workbench.deferred"),
                    counts.deferred,
                  ],
                  [
                    t("modelList:batchVerify.workbench.unknown"),
                    counts.unknown,
                  ],
                  [
                    t("modelList:batchVerify.workbench.pending"),
                    counts.pending,
                  ],
                  [
                    t("modelList:batchVerify.workbench.inapplicable"),
                    counts.inapplicable,
                  ],
                ].map(
                  ([label, value], index) =>
                    (index <= 1 || !!value) && (
                      <div key={label} className="flex gap-1">
                        <dt className="text-muted-foreground">{label}</dt>
                        <dd>
                          {value}
                          {index === 0 && " / " + selectedModelKeys.length}
                        </dd>
                      </div>
                    ),
                )}
              </dl>
              {originCount > 0 && concurrencyValid && (
                <p className="text-muted-foreground">
                  {t("modelList:batchVerify.workbench.origins", {
                    origins: originCount,
                    limit: concurrency,
                  })}
                </p>
              )}
              <p>
                {t("modelList:batchVerify.apiType.label")} ·{" "}
                {
                  apiTypeOptions.find((option) => option.value === apiTypeMode)
                    ?.label
                }
              </p>
              {lastRunProbeCalls !== null && !isRunning && (
                <div>
                  <p>
                    {t("modelList:tools.rerunRequestLimit", {
                      count: requestLimit,
                    })}
                  </p>
                  <p>
                    {t("modelList:tools.lastRunProbeCalls", {
                      value: lastRunProbeCalls,
                    })}
                  </p>
                </div>
              )}
              {rows.map((row) => {
                if (!row.results.length) return null
                return (
                  <div
                    key={row.item.key}
                    className="border-t border-border pt-density-2 wrap-anywhere"
                  >
                    <p className="font-medium text-foreground">
                      {row.item.modelId}
                    </p>
                    {multi && <p>{getRowSourceLabel(row).label}</p>}
                    {row.runtimeKeyName && (
                      <p>
                        {t("modelList:batchVerify.runtimeKeyUsed", {
                          name: row.runtimeKeyName,
                        })}
                      </p>
                    )}
                    {row.results.map((result) => (
                      <div key={result.id} className="mt-density-1">
                        <p>
                          {getApiVerificationProbeLabel(t, result.id)}
                          {result.mode
                            ? ` · ${getApiVerificationModeLabel(t, result.mode)}`
                            : ""}
                          {` · ${formatLatency(result.latencyMs)}`}
                          {" · "}
                          {result.status ===
                          API_VERIFICATION_PROBE_STATUSES.Pass
                            ? t("modelList:batchVerify.status.pass")
                            : result.status ===
                                API_VERIFICATION_PROBE_STATUSES.Fail
                              ? t("modelList:batchVerify.status.fail")
                              : t(
                                  "aiApiVerification:verifyDialog.status.unsupported",
                                )}
                        </p>
                        {result.status ===
                          API_VERIFICATION_PROBE_STATUSES.Fail && (
                          <p className="text-destructive-text">
                            {resolveFailureSummaryText(t, result)}
                          </p>
                        )}
                        {result.media && (
                          <VerificationMediaPreview media={result.media} />
                        )}
                      </div>
                    ))}
                  </div>
                )
              })}
              <p>{t("modelList:batchVerify.idleHint")}</p>
              <p>{t("modelList:batchVerify.warning")}</p>
            </div>
          </details>
          {isRunning && windowState && (
            <Button
              variant="secondary"
              onClick={() => windowState.minimize(true)}
            >
              {t("modelList:tools.minimize")}
            </Button>
          )}
          {canClose && (
            <Button
              variant="secondary"
              className="hidden sm:inline-flex"
              onClick={onClose}
            >
              {t("common:actions.close")}
            </Button>
          )}
          {isRunning ? (
            <Button
              variant="outline"
              className="border-destructive text-destructive-text hover:bg-destructive-soft"
              onClick={stopBatch}
              analyticsAction={
                PRODUCT_ANALYTICS_ACTION_IDS.StopBatchModelVerify
              }
            >
              {t("modelList:batchVerify.actions.stop")}
            </Button>
          ) : (
            <Button
              onClick={() => {
                setFilter(ALL_ROWS)
                setQuery("")
                setWorkbenchTab(WORKBENCH_TABS.Results)
                setActiveRunKeys(new Set(selectedModelKeys))
                void runAndReport()
              }}
              disabled={!canStart || !concurrencyValid}
            >
              {hasStarted
                ? t("modelList:batchVerify.actions.rerun")
                : t("modelList:batchVerify.actions.start")}
            </Button>
          )}
        </ActionGroup>
      </div>
    </ProductAnalyticsScope>
  )
  const listMaxHeight = getBatchVerifyListMaxHeight()
  const listContainerHeight = Math.min(
    listHeight || listMaxHeight,
    listMaxHeight,
  )

  if (windowState?.minimized)
    return (
      <div className="flex h-20 justify-center">
        <Button
          className="fixed bottom-3 z-40 rounded-full shadow-xl"
          onClick={() => windowState.minimize(false)}
        >
          {t("modelList:tools.resume")} · {summary.completed}/{summary.total} ·{" "}
          {t("modelList:batchVerify.counts.fail", { value: summary.fail })}
        </Button>
      </div>
    )
  return (
    <Modal
      isOpen={isOpen}
      onClose={canClose ? onClose : () => {}}
      header={header}
      footer={footer}
      size="xl"
      closeOnEsc={canClose}
      closeOnBackdropClick={canClose}
    >
      <ProductAnalyticsScope
        entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
        featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
        surfaceId={
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog
        }
      >
        <div
          ref={setupBar}
          className="relative mb-density-2 flex flex-wrap items-center gap-x-3 gap-y-density-1 border-b border-border-subtle bg-muted/20 px-3 py-density-1 dark:border-border"
        >
          <label
            className={cn(
              "flex min-w-0 items-center gap-1 text-xs text-muted-foreground",
              isSmallScreen && !configExpanded && "hidden",
            )}
          >
            <span className="whitespace-nowrap">
              {t("modelList:batchVerify.apiType.label")}
            </span>
            <SearchableSelect
              aria-label={t("modelList:batchVerify.apiType.label")}
              className="h-8 w-36 border-0 bg-transparent px-2 shadow-none"
              options={apiTypeOptions}
              value={apiTypeMode}
              onChange={(value) =>
                setApiTypeMode(value as BatchVerifyApiTypeMode)
              }
              disabled={isRunning}
            />
          </label>
          <div
            className={cn(
              "min-w-0",
              isSmallScreen && !configExpanded && "hidden",
            )}
          >
            <Select
              value={verificationMode}
              onValueChange={(value) =>
                setVerificationMode(value as ApiVerificationMode)
              }
              disabled={isRunning}
            >
              <SelectTrigger
                aria-label={t("aiApiVerification:verifyDialog.meta.mode")}
                className="h-8 w-auto min-w-32 border-0 bg-transparent shadow-none"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.values(API_VERIFICATION_MODES).map((mode) => (
                  <SelectItem key={mode} value={mode}>
                    {getApiVerificationModeLabel(t, mode)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button
            size="sm"
            variant="ghost"
            className="hidden h-8 px-2 text-xs sm:inline-flex"
            aria-expanded={configExpanded}
            onClick={() => setDesktopExpanded((value) => !value)}
          >
            {t("modelList:batchVerify.probes.label")} ·{" "}
            {selectedProbeIds.length}
            <span
              className="max-w-40 truncate"
              title={selectedProbeIds
                .map((id) => getApiVerificationProbeLabel(t, id))
                .join(", ")}
            >
              {" · "}
              {selectedProbeIds
                .map((id) => getApiVerificationProbeLabel(t, id))
                .join(", ")}
            </span>{" "}
            ▾
          </Button>
          {isSmallScreen && !configExpanded && (
            <span className="min-w-0 truncate text-xs text-muted-foreground">
              {getApiVerificationModeLabel(t, verificationMode)} ·{" "}
              {t("modelList:batchVerify.probes.label")}{" "}
              {selectedProbeIds.length}
            </span>
          )}
          <div
            ref={concurrencyBoundary}
            data-escape-boundary={concurrencyPopoverOpen ? "" : undefined}
            onKeyDown={(event) => {
              if (
                event.key === "Escape" &&
                concurrencyPopoverOpen &&
                !event.nativeEvent.isComposing
              ) {
                event.stopPropagation()
                setConcurrencyPopoverOpen(false)
                concurrencyTrigger.current?.focus()
              }
            }}
          >
            <Button
              ref={concurrencyTrigger}
              size="sm"
              variant="secondary"
              aria-label={`${t("modelList:tools.concurrent")} ${temporaryConcurrency ?? (concurrencyValid ? concurrency : t("modelList:tools.invalidShort"))}`}
              title={
                rateLimitMessage ??
                (!concurrencyValid
                  ? t("modelList:tools.concurrencyInvalid")
                  : undefined)
              }
              aria-expanded={concurrencyPopoverOpen}
              onClick={() => setConcurrencyPopoverOpen((open) => !open)}
              disabled={isRunning}
              className={cn(
                "h-8 rounded-md px-2 text-xs font-medium whitespace-nowrap",
                temporaryConcurrency !== null && "text-warning-text",
                !concurrencyValid && "text-destructive-text",
                concurrencyValid &&
                  concurrencyValue > CONCURRENCY_SETTINGS.WarningAbove &&
                  "text-warning-text",
              )}
            >
              {t("modelList:tools.concurrentShort")}{" "}
              {temporaryConcurrency ??
                (concurrencyValid
                  ? concurrency
                  : t("modelList:tools.invalidShort"))}
              {temporaryConcurrency !== null && (
                <> ({t("modelList:tools.temporaryShort")})</>
              )}
              {" ▾"}
            </Button>
            {concurrencyPopoverOpen && (
              <div
                ref={concurrencyPopover}
                role="dialog"
                aria-label={t("modelList:tools.concurrent")}
                className="absolute top-full right-0 z-50 mt-1 w-64 max-w-full space-y-density-2 rounded-lg border border-border bg-background p-3 shadow-lg sm:top-[var(--concurrency-top,100%)] sm:right-[var(--concurrency-right,0px)]"
              >
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>{t("modelList:tools.concurrent")}</span>
                  <span className="text-muted-foreground">1–16</span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("modelList:tools.decrease")}
                    disabled={
                      !concurrencyValid ||
                      concurrencyValue <= CONCURRENCY_SETTINGS.Min
                    }
                    onClick={() => {
                      const value = concurrencyValue - 1
                      setConcurrencyInput(String(value))
                      setConcurrency(value)
                    }}
                  >
                    −
                  </Button>
                  <input
                    type="range"
                    min={CONCURRENCY_SETTINGS.Min}
                    max={CONCURRENCY_SETTINGS.Max}
                    value={
                      concurrencyValid
                        ? concurrencyValue
                        : MODEL_LIST_BATCH_VERIFY_CONCURRENCY
                    }
                    aria-label={t("modelList:tools.concurrent")}
                    disabled={isRunning}
                    onChange={(event) => {
                      const value = event.target.value
                      setConcurrencyInput(value)
                      setConcurrency(Number(value))
                    }}
                    className="min-w-0 flex-1 accent-primary"
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    value={concurrencyInput}
                    aria-label={t("modelList:tools.concurrent")}
                    aria-invalid={!concurrencyValid}
                    disabled={isRunning}
                    onChange={(event) => {
                      const value = event.target.value
                      setConcurrencyInput(value)
                      if (VALID_CONCURRENCY.test(value))
                        setConcurrency(Number(value))
                    }}
                    className={cn(
                      "h-8 w-12 rounded-md border bg-background text-center text-sm",
                      concurrencyValid ? "border-border" : "border-destructive",
                    )}
                  />
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("modelList:tools.increase")}
                    disabled={
                      !concurrencyValid ||
                      concurrencyValue >= CONCURRENCY_SETTINGS.Max
                    }
                    onClick={() => {
                      const value = concurrencyValue + 1
                      setConcurrencyInput(String(value))
                      setConcurrency(value)
                    }}
                  >
                    +
                  </Button>
                </div>
                <div className="flex items-center gap-1 text-xs text-muted-foreground">
                  {CONCURRENCY_SETTINGS.Presets.map((value) => (
                    <Button
                      key={value}
                      size="sm"
                      variant={
                        concurrencyValid && concurrencyValue === value
                          ? "secondary"
                          : "ghost"
                      }
                      aria-pressed={
                        concurrencyValid && concurrencyValue === value
                      }
                      disabled={isRunning}
                      onClick={() => {
                        setConcurrencyInput(String(value))
                        setConcurrency(value)
                      }}
                    >
                      {value}
                    </Button>
                  ))}
                </div>
                {!concurrencyValid && (
                  <p className="text-xs text-destructive-text" role="alert">
                    {t("modelList:tools.concurrencyInvalid")}
                  </p>
                )}
                {concurrencyValid &&
                  concurrencyValue > CONCURRENCY_SETTINGS.WarningAbove && (
                    <p className="text-xs text-warning-text">
                      {t("modelList:tools.concurrencyWarning")}
                    </p>
                  )}
              </div>
            )}
          </div>
        </div>
        <div className="space-y-density-4">
          <div className="flex gap-1 border-b border-border-subtle sm:hidden dark:border-border">
            {Object.values(WORKBENCH_TABS).map((tab) => (
              <Button
                key={tab}
                size="sm"
                variant="ghost"
                aria-pressed={workbenchTab === tab}
                className={cn(
                  "h-auto min-h-9 min-w-0 flex-1 rounded-none border-b-2 border-transparent px-1 text-xs whitespace-nowrap",
                  workbenchTab === tab && "border-primary text-foreground",
                  tab === WORKBENCH_TABS.Setup &&
                    !concurrencyValid &&
                    "text-destructive-text hover:text-destructive-text",
                )}
                onClick={() => setWorkbenchTab(tab)}
              >
                {tab === WORKBENCH_TABS.Results
                  ? t("modelList:batchVerify.modelSelection.label")
                  : t("common:labels.settings")}
              </Button>
            ))}
          </div>
          <div className="space-y-density-4" hidden={!configExpanded}>
            <div className="space-y-density-2">
              <div className="text-xs text-muted-foreground">
                {t("modelList:batchVerify.probes.label")}
              </div>
              <div className="flex flex-wrap gap-x-2 gap-y-density-2">
                {probeOptions.map((probe) => (
                  <label
                    key={probe.id}
                    className="flex cursor-pointer items-center gap-x-2 px-2 py-density-1-5 text-xs"
                  >
                    <Checkbox
                      checked={selectedProbeIds.includes(probe.id)}
                      onCheckedChange={() => toggleProbe(probe.id)}
                      disabled={isRunning}
                    />
                    <span>{probe.label}</span>
                    {probe.id === API_VERIFICATION_PROBE_IDS.ImageGeneration ||
                    probe.id === API_VERIFICATION_PROBE_IDS.VideoGeneration ? (
                      <span className="text-xs text-warning-text">
                        (
                        {t(
                          "aiApiVerification:verifyDialog.modalityNotice.quotaCost",
                          {
                            defaultValue: "按次计费",
                          },
                        )}
                        )
                      </span>
                    ) : null}
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div
            className="space-y-density-2"
            hidden={isSmallScreen && configExpanded}
          >
            <div
              role="group"
              aria-label={t("modelList:batchVerify.filters")}
              className="grid min-w-0 items-center gap-x-3 gap-y-density-1-5 rounded-md border border-border bg-muted/20 px-2 py-density-2 md:grid-cols-[minmax(0,1fr)_auto]"
            >
              <input
                type="search"
                className="w-full min-w-0 rounded-md border bg-background px-2 py-1 text-sm"
                aria-label={t("modelList:searchModels")}
                placeholder={t("modelList:searchModels")}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              <div className="flex min-w-0 flex-wrap items-center gap-x-1">
                {ROW_FILTERS.map((status) => (
                  <Button
                    size="sm"
                    key={status}
                    variant="ghost"
                    aria-pressed={filter === status}
                    className={cn(
                      "h-auto min-h-7 rounded-sm px-1.5 py-0.5 text-xs whitespace-nowrap",
                      filter === status && "bg-primary/10 text-foreground",
                    )}
                    disabled={!hasStarted && status !== ALL_ROWS}
                    onClick={() => setFilter(status)}
                  >
                    {filterLabels[status]}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-density-1">
              <div className="flex max-w-full items-center gap-2">
                <span className="text-xs text-muted-foreground">
                  {t("modelList:batchVerify.modelSelection.selectedSummary", {
                    count: selectedModelKeys.length,
                    selected: selectedModelKeys.length,
                    total: items.length,
                  })}
                </span>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-8 px-1 text-xs"
                  onClick={
                    areAllModelsSelected ? clearSelectedModels : selectAllModels
                  }
                  disabled={isRunning || items.length === 0}
                  analyticsAction={
                    PRODUCT_ANALYTICS_ACTION_IDS.ToggleBatchModelSelection
                  }
                >
                  {areAllModelsSelected
                    ? t("modelList:batchVerify.modelSelection.clearAll")
                    : t("modelList:batchVerify.modelSelection.selectAll")}
                </Button>
              </div>
              <div className="flex flex-wrap gap-1 empty:hidden">
                {!isRunning && failed.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={!canStart || !concurrencyValid}
                    onClick={() => retry(failed)}
                  >
                    {t("modelList:tools.retry")} {failed.length}
                  </Button>
                )}
                {!isRunning && limited.length > 0 && (
                  <Button
                    size="sm"
                    disabled={!canStart || !concurrencyValid}
                    variant="outline"
                    onClick={() => retry(limited, 1)}
                  >
                    {t("modelList:tools.rate")} ({limited.length})
                  </Button>
                )}
              </div>
            </div>
            {hidden > 0 && (
              <p className="text-xs text-muted-foreground">
                {t("modelList:tools.hidden", { value: hidden })}
              </p>
            )}
            {!grouped.length && <p>{t("modelList:noMatchingModels")}</p>}
            <div
              className="overflow-hidden border-t border-border-subtle dark:border-border"
              style={{ height: listContainerHeight }}
            >
              <Virtuoso
                className="h-full"
                data={grouped}
                computeItemKey={(_, row) => row.item.key}
                components={{
                  Item: BatchVerifyRowsItem,
                  List: BatchVerifyRowsList,
                }}
                totalListHeightChanged={setListHeight}
                style={{ height: "100%" }}
                itemContent={(index, row) => renderRow(row, index)}
              />
            </div>
          </div>
        </div>
      </ProductAnalyticsScope>
    </Modal>
  )
}
