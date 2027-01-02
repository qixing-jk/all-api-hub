import PQueue from "p-queue"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  getBatchVerifyOrigin,
  MODEL_LIST_BATCH_VERIFY_CONCURRENCY,
  selectBatchVerifyRuntimeKeys,
  type BatchVerifyApiTypeMode,
  type BatchVerifyModelItem,
} from "~/features/ModelList/verification/batchVerification"
import {
  BATCH_PREFLIGHT_STATUSES,
  BATCH_VERIFY_ROW_STATUSES,
  BATCH_VERIFY_ROW_SUMMARIES,
  buildRows,
  getDefaultApiTypeMode,
  getDefaultSelectedProbeIds,
  isAccountBatchVerifyModelItem,
  isCompletedStatus,
  type AccountBatchVerifyModelItem,
  type BatchPreflight,
  type BatchVerifyRow,
  type BatchVerifyRowStatus,
} from "~/features/ModelList/verification/batchVerificationState"
import { executeBatchModelVerification } from "~/features/ModelList/verification/executeBatchModelVerification"
import { useBatchVerificationHistory } from "~/features/ModelList/verification/useBatchVerificationHistory"
import { useBatchVerificationRuntimeKeys } from "~/features/ModelList/verification/useBatchVerificationRuntimeKeys"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  type ProductAnalyticsErrorCategory,
} from "~/services/productAnalytics/contracts"
import {
  API_VERIFICATION_MODES,
  type ApiVerificationMode,
  type ApiVerificationProbeId,
} from "~/services/verification/aiApiVerification"

import { useFavoriteTestKeys } from "./useFavoriteTestKeys"

export type BatchVerifyRunOutcome = {
  modelId: string
  status: BatchVerifyRowStatus
}

/** Accounts whose keys are read at once while the dialog preflight runs. */
const BATCH_PREFLIGHT_CONCURRENCY = 2

/** Queues live for a single run, including its final history flush. */
function createBatchQueue(concurrency: number) {
  const queues = new Map<string, PQueue>()
  return function schedule<T>(key: string, task: () => Promise<T>) {
    let queue = queues.get(key)
    if (!queue) {
      queue = new PQueue({ concurrency })
      queues.set(key, queue)
    }
    return queue.add(task)
  }
}

/** Own the selection snapshot and cancellable run behind the batch verification view. */
export function useBatchVerifyModels({
  isOpen,
  items,
}: {
  isOpen: boolean
  items: BatchVerifyModelItem[]
}) {
  const [rows, setRows] = useState<BatchVerifyRow[]>(() => buildRows(items))
  const [verificationMode, setVerificationMode] = useState<ApiVerificationMode>(
    API_VERIFICATION_MODES.Streaming,
  )
  const [apiTypeMode, setApiTypeMode] = useState<BatchVerifyApiTypeMode>(() =>
    getDefaultApiTypeMode(items),
  )
  const [selectedProbeIds, setSelectedProbeIds] = useState<
    ApiVerificationProbeId[]
  >(() => getDefaultSelectedProbeIds(items))
  const [selectedModelKeys, setSelectedModelKeys] = useState<string[]>(() =>
    items.map((item) => item.key),
  )
  const [concurrency, setConcurrency] = useState(
    MODEL_LIST_BATCH_VERIFY_CONCURRENCY,
  )
  const [temporaryConcurrency, setTemporaryConcurrency] = useState<
    number | null
  >(null)
  const [preflight, setPreflight] = useState(new Map<string, BatchPreflight>())
  const [isRunning, setIsRunning] = useState(false)
  const [hasStarted, setHasStarted] = useState(false)
  const [lastRunProbeCalls, setLastRunProbeCalls] = useState<number | null>(
    null,
  )
  const shouldStopRef = useRef(false)
  const batchAbortControllerRef = useRef<AbortController | null>(null)
  const batchFailureCategoryRef = useRef<
    ProductAnalyticsErrorCategory | undefined
  >(undefined)
  const previousDialogSnapshotRef = useRef({
    isOpen: false,
    items,
  })
  const {
    preflightAccount,
    getAccountRuntimeKeys,
    getResolvedRuntimeKey,
    clearCachedRuntimeKeyPromises,
  } = useBatchVerificationRuntimeKeys()
  const { persistResult, flushPendingResults } = useBatchVerificationHistory()
  useEffect(() => {
    const previousSnapshot = previousDialogSnapshotRef.current

    if (!isOpen) {
      previousDialogSnapshotRef.current = { isOpen, items }
      return
    }

    const opened = !previousSnapshot.isOpen
    const itemsChanged = previousSnapshot.items !== items
    if (!opened && !itemsChanged) return
    if (isRunning) return

    previousDialogSnapshotRef.current = { isOpen, items }
    shouldStopRef.current = false
    clearCachedRuntimeKeyPromises()
    setConcurrency(MODEL_LIST_BATCH_VERIFY_CONCURRENCY)
    setRows(buildRows(items))
    setApiTypeMode(getDefaultApiTypeMode(items))
    setVerificationMode(API_VERIFICATION_MODES.Streaming)
    setSelectedProbeIds(getDefaultSelectedProbeIds(items))
    setSelectedModelKeys(items.map((item) => item.key))
    setIsRunning(false)
    setHasStarted(false)
    setLastRunProbeCalls(null)
  }, [clearCachedRuntimeKeyPromises, isOpen, isRunning, items])

  useEffect(() => {
    if (!isOpen || hasStarted) return
    let active = true
    // Service credentials may include the secret itself. Defer those reads to execution.
    const deferred = new Map<string, BatchPreflight>()
    const accounts = new Map<string, AccountBatchVerifyModelItem[]>()
    for (const item of items) {
      if (item.favorite || !isAccountBatchVerifyModelItem(item)) continue
      if (
        getSiteTypeCapabilities(item.source.account.siteType).account
          ?.serviceCredential
      ) {
        deferred.set(item.key, { status: BATCH_PREFLIGHT_STATUSES.Deferred })
        continue
      }
      const id = item.source.account.id
      if (!accounts.has(id)) accounts.set(id, [])
      accounts.get(id)?.push(item)
    }
    setPreflight(deferred)
    const queue = Array.from(accounts.values())
    const check = async () => {
      while (active) {
        const group = queue.shift()
        if (!group?.[0]) return
        const keys = await preflightAccount(group[0]).catch(() => null)
        if (!active) return
        const updates = group.map((item) => {
          const match = keys && selectBatchVerifyRuntimeKeys(keys, item)
          const key = match?.compatibleRuntimeKeys[0]
          const result: BatchPreflight = key
            ? {
                status: BATCH_PREFLIGHT_STATUSES.Ready,
                key: { id: key.id, baseUrl: key.baseUrl },
              }
            : {
                status: !match
                  ? BATCH_PREFLIGHT_STATUSES.Unknown
                  : match.hasUnreadableMatch
                    ? BATCH_PREFLIGHT_STATUSES.SecretUnavailable
                    : BATCH_PREFLIGHT_STATUSES.NoKey,
              }
          return [item.key, result] as const
        })
        setPreflight((current) => new Map([...current, ...updates]))
      }
    }
    // Two workers keep one slow account from delaying every other account's
    // preflight. Reads stay per-account cached, so each account is fetched once.
    for (let worker = 0; worker < BATCH_PREFLIGHT_CONCURRENCY; worker += 1)
      void check()
    return () => {
      active = false
    }
  }, [items, isOpen, preflightAccount, hasStarted])
  useEffect(
    () => () => {
      batchAbortControllerRef.current?.abort()
    },
    [],
  )
  const summary = useMemo(() => {
    return rows.reduce(
      (acc, row) => {
        acc.total += 1
        if (row.status === BATCH_VERIFY_ROW_STATUSES.STOPPED) acc.stopped++
        if (row.status === BATCH_VERIFY_ROW_STATUSES.PASS) acc.pass += 1
        if (row.status === BATCH_VERIFY_ROW_STATUSES.FAIL) acc.fail += 1
        if (row.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED) acc.skipped += 1
        if (row.status === BATCH_VERIFY_ROW_STATUSES.RUNNING) acc.running += 1
        if (row.status === BATCH_VERIFY_ROW_STATUSES.PENDING) acc.pending += 1
        if (isCompletedStatus(row.status)) acc.completed += 1
        return acc
      },
      {
        total: 0,
        completed: 0,
        pass: 0,
        fail: 0,
        stopped: 0,
        skipped: 0,
        running: 0,
        pending: 0,
      },
    )
  }, [rows])

  const favoriteKeys = useFavoriteTestKeys(items, isOpen)
  const resolvedPreflight = new Map(preflight)
  for (const item of items) {
    if (!item.favorite) continue
    const { inventory, selected } = favoriteKeys.selection(item)
    if (selected) {
      resolvedPreflight.set(item.key, {
        status: BATCH_PREFLIGHT_STATUSES.Ready,
        key: { id: selected.keyId, baseUrl: selected.baseUrl },
      })
    } else if (inventory) {
      resolvedPreflight.set(item.key, {
        status: inventory.failed
          ? BATCH_PREFLIGHT_STATUSES.Unknown
          : BATCH_PREFLIGHT_STATUSES.NoKey,
      })
    }
  }
  const selectableKeys = items.some((item) => item.favorite)
    ? new Set(
        items
          .filter(
            (item) => !item.favorite || favoriteKeys.selection(item).selected,
          )
          .map((item) => item.key),
      )
    : undefined
  const readyKeys = selectableKeys
    ? selectedModelKeys.filter((key) => selectableKeys.has(key))
    : selectedModelKeys
  const canClose = !isRunning
  const selectedModelKeySet = useMemo(() => new Set(readyKeys), [readyKeys])
  const canStart = readyKeys.length > 0 && selectedProbeIds.length > 0
  const areAllModelsSelected =
    readyKeys.length > 0 &&
    readyKeys.length === (selectableKeys?.size ?? items.length)

  const chooseFavoriteKey = (key: string, value: string) => {
    favoriteKeys.choose(key, value)
    setSelectedModelKeys((current) =>
      current.includes(key) ? current : [...current, key],
    )
  }

  const updateRow = useCallback(
    (key: string, patch: Partial<Omit<BatchVerifyRow, "item">>) => {
      setRows((currentRows) =>
        currentRows.map((row) =>
          row.item.key === key ? { ...row, ...patch } : row,
        ),
      )
    },
    [],
  )

  const toggleProbe = useCallback((probeId: ApiVerificationProbeId) => {
    setSelectedProbeIds((currentProbeIds) =>
      currentProbeIds.includes(probeId)
        ? currentProbeIds.filter((currentProbeId) => currentProbeId !== probeId)
        : [...currentProbeIds, probeId],
    )
  }, [])

  const toggleModel = useCallback((modelKey: string) => {
    setSelectedModelKeys((currentModelKeys) =>
      currentModelKeys.includes(modelKey)
        ? currentModelKeys.filter(
            (currentModelKey) => currentModelKey !== modelKey,
          )
        : [...currentModelKeys, modelKey],
    )
  }, [])

  const selectAllModels = useCallback(() => {
    setSelectedModelKeys(items.map((item) => item.key))
  }, [items])

  const clearSelectedModels = useCallback(() => {
    setSelectedModelKeys([])
  }, [])

  const markUnfinishedRowsStopped = useCallback(() => {
    setRows((currentRows) =>
      currentRows.map((row) =>
        row.status === BATCH_VERIFY_ROW_STATUSES.PENDING ||
        row.status === BATCH_VERIFY_ROW_STATUSES.RUNNING
          ? {
              ...row,
              status: BATCH_VERIFY_ROW_STATUSES.STOPPED,
              summary: BATCH_VERIFY_ROW_SUMMARIES.Stopped,
              results: [],
            }
          : row,
      ),
    )
  }, [])

  const runBatch = async (retry?: Set<string>, retryLimit?: number) => {
    if (isRunning || !canStart) return

    const selectedItems = items.flatMap((item) => {
      const resolved =
        selectedModelKeySet.has(item.key) && (!retry || retry.has(item.key))
          ? favoriteKeys.resolve(item)
          : undefined
      return resolved ? [resolved] : []
    })
    shouldStopRef.current = false
    if (!selectedItems.length) return
    if (hasStarted) clearCachedRuntimeKeyPromises()
    const limit = retryLimit ?? concurrency
    setTemporaryConcurrency(retryLimit ?? null)
    const abortController = new AbortController()
    batchAbortControllerRef.current = abortController
    batchFailureCategoryRef.current = undefined
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.StartBatchModelVerify,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListBatchVerifyDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    setHasStarted(true)
    setIsRunning(true)
    setRows(
      buildRows(items).map((row, index) =>
        retry &&
        (!retry.has(row.item.key) || !selectedModelKeySet.has(row.item.key))
          ? (rows[index] ?? row)
          : selectedModelKeySet.has(row.item.key)
            ? row
            : {
                ...row,
                status: BATCH_VERIFY_ROW_STATUSES.SKIPPED,
                summary: BATCH_VERIFY_ROW_SUMMARIES.NotSelected,
              },
      ),
    )

    // Credential reads are bounded separately. Never hold an account slot
    // while waiting for an inference gateway shared by other accounts.
    const prepare = createBatchQueue(limit)
    const probe = createBatchQueue(limit)
    const claimedRequests = new Set<string>()
    let probeCalls = 0
    const runOne = (item: BatchVerifyModelItem, abortSignal: AbortSignal) =>
      executeBatchModelVerification(item, {
        apiTypeMode,
        verificationMode,
        selectedProbeIds,
        abortSignal,
        claimedRequests,
        prepare,
        scheduleProbes: (url, task) =>
          probe(getBatchVerifyOrigin(item, url), task),
        shouldStop: () => shouldStopRef.current,
        getAccountRuntimeKeys: (target) =>
          getAccountRuntimeKeys(target, abortSignal),
        getResolvedRuntimeKey,
        onProbeStart: () => {
          probeCalls += 1
        },
        persistResult,
        recordFailureCategory: (errorCategory) => {
          if (
            errorCategory &&
            errorCategory !== PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown
          ) {
            batchFailureCategoryRef.current ??= errorCategory
          }
        },
        publish: (patch) => updateRow(item.key, patch),
      })
    const selectedOutcomes: BatchVerifyRunOutcome[] = []

    try {
      await Promise.all(
        selectedItems.map(async (item) => {
          const outcome = await runOne(item, abortController.signal)
          if (outcome) {
            selectedOutcomes.push({ modelId: item.modelId, status: outcome })
          }
        }),
      )
    } finally {
      const cancelled =
        shouldStopRef.current ||
        (abortController.signal.aborted &&
          selectedOutcomes.length < selectedItems.length)
      if (cancelled) {
        markUnfinishedRowsStopped()
      }
      // Flush the last partial batch on every exit path, including stop and
      // failure, so completed results always reach storage.
      await flushPendingResults()
      if (batchAbortControllerRef.current === abortController) {
        batchAbortControllerRef.current = null
      }
      setTemporaryConcurrency(null)
      setLastRunProbeCalls(probeCalls)
      setIsRunning(false)
      const completionInsights = {
        itemCount: selectedItems.length,
        successCount: selectedOutcomes.filter(
          (outcome) => outcome.status === BATCH_VERIFY_ROW_STATUSES.PASS,
        ).length,
        failureCount: selectedOutcomes.filter(
          (outcome) => outcome.status === BATCH_VERIFY_ROW_STATUSES.FAIL,
        ).length,
      }
      if (cancelled) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
      } else if (
        selectedOutcomes.some(
          (outcome) => outcome.status === BATCH_VERIFY_ROW_STATUSES.FAIL,
        )
      ) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory:
            batchFailureCategoryRef.current ??
            PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: completionInsights,
        })
      } else if (
        selectedOutcomes.every(
          (outcome) => outcome.status === BATCH_VERIFY_ROW_STATUSES.SKIPPED,
        )
      ) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Skipped)
      } else {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
          insights: completionInsights,
        })
      }
    }
    return selectedOutcomes
  }

  const stopBatch = () => {
    shouldStopRef.current = true
    batchAbortControllerRef.current?.abort()
  }

  return {
    rows,
    favoriteKeys,
    chooseFavoriteKey,
    preflight: resolvedPreflight,
    concurrency,
    temporaryConcurrency,
    setConcurrency,
    selectedModelKeys: readyKeys,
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
  }
}
