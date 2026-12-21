import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import {
  subscribeToVerificationResultHistoryChanges,
  verificationResultHistoryStorage,
} from "~/services/verification/verificationResultHistory/storage"
import type {
  ApiVerificationHistorySummary,
  ApiVerificationHistoryTarget,
} from "~/services/verification/verificationResultHistory/types"
import { serializeVerificationHistoryTarget } from "~/services/verification/verificationResultHistory/utils"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("VerificationResultHistoryHook")

/**
 * Quiet period before a storage change triggers a reload.
 *
 * A batch verification writes once per flushed batch, and every write notifies
 * every context. Collapsing a burst into one reload keeps the model list from
 * re-reading and re-rendering once per write.
 */
const STORAGE_CHANGE_RELOAD_DEBOUNCE_MS = 200

const loadTargetSummaries = (targets: ApiVerificationHistoryTarget[]) =>
  verificationResultHistoryStorage.getLatestSummaries(targets)

const loadProfileSummaries = (profileIds: string[]) =>
  verificationResultHistoryStorage.getLatestProfileSummaries(profileIds)

/** Shares storage subscription, stale-request protection, and error handling. */
function useStoredVerificationSummaries<T>(
  stableItems: T[],
  stableItemSignature: string,
  loadSummaries: (
    items: T[],
  ) => Promise<Record<string, ApiVerificationHistorySummary>>,
) {
  const [summariesByKey, setSummariesByKey] = useState<
    Record<string, ApiVerificationHistorySummary>
  >({})
  // A missing entry means "untested" only after this exact target set loaded.
  const [loadedSignature, setLoadedSignature] = useState<string>()
  const latestRequestIdRef = useRef(0)
  const stableItemsRef = useRef(stableItems)

  useEffect(() => {
    stableItemsRef.current = stableItems
  }, [stableItems, stableItemSignature])

  const reload = useCallback(async () => {
    const currentItems = stableItemsRef.current
    const requestId = ++latestRequestIdRef.current
    setLoadedSignature(undefined)

    if (stableItemSignature === "[]" || currentItems.length === 0) {
      if (requestId !== latestRequestIdRef.current) return

      setSummariesByKey((prev) => (Object.keys(prev).length === 0 ? prev : {}))
      return
    }

    try {
      const nextSummaries = await loadSummaries(currentItems)
      if (requestId !== latestRequestIdRef.current) return

      setSummariesByKey(nextSummaries)
      setLoadedSignature(stableItemSignature)
    } catch (error) {
      if (requestId !== latestRequestIdRef.current) return

      logger.error("Failed to load verification result history", error)
      setSummariesByKey((prev) => (Object.keys(prev).length === 0 ? prev : {}))
    }
  }, [loadSummaries, stableItemSignature])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined

    const unsubscribe = subscribeToVerificationResultHistoryChanges(() => {
      if (timer !== undefined) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = undefined
        void reload()
      }, STORAGE_CHANGE_RELOAD_DEBOUNCE_MS)
    })

    return () => {
      unsubscribe()
      // Drop a pending reload so an unmounted hook cannot commit state.
      if (timer !== undefined) clearTimeout(timer)
      latestRequestIdRef.current += 1
    }
  }, [reload])

  return {
    summariesByKey,
    isReady: loadedSignature === stableItemSignature,
    reload,
  }
}

/**
 * Loads persisted verification summaries for a known set of UI targets and keeps
 * them fresh when extension storage changes.
 */
export function useVerificationResultHistorySummaries(
  targets: ApiVerificationHistoryTarget[],
) {
  const { stableTargets, stableTargetSignature } = useMemo(() => {
    const seen = new Set<string>()
    const next: Array<{ target: ApiVerificationHistoryTarget; key: string }> =
      []

    for (const target of targets) {
      const key = serializeVerificationHistoryTarget(target)
      if (seen.has(key)) continue
      seen.add(key)
      next.push({ target, key })
    }

    next.sort((a, b) => a.key.localeCompare(b.key))

    return {
      stableTargets: next.map(({ target }) => target),
      stableTargetSignature: JSON.stringify(next.map(({ key }) => key)),
    }
  }, [targets])

  return useStoredVerificationSummaries(
    stableTargets,
    stableTargetSignature,
    loadTargetSummaries,
  )
}

/** Loads the newest profile- or model-scoped API verification per profile. */
export function useLatestProfileVerificationSummaries(profileIds: string[]) {
  const { stableProfileIds, stableProfileIdSignature } = useMemo(() => {
    const normalizedProfileIds = Array.from(
      new Set(profileIds.map((profileId) => profileId.trim()).filter(Boolean)),
    ).sort((a, b) => a.localeCompare(b))

    return {
      stableProfileIds: normalizedProfileIds,
      stableProfileIdSignature: JSON.stringify(normalizedProfileIds),
    }
  }, [profileIds])

  return useStoredVerificationSummaries(
    stableProfileIds,
    stableProfileIdSignature,
    loadProfileSummaries,
  )
}
