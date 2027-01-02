import type { Dispatch, RefObject, SetStateAction } from "react"
import { useCallback, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  fetchApiCredentialModelCatalog,
  normalizeApiCredentialModelIds,
} from "~/services/apiCredentialProfiles/modelCatalog"
import {
  pickDefaultVerificationModelId,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("VerifyApiCredentialProfileDialog")

type ModelCatalog = { ids: string[]; incomplete: boolean }
type SimulatedCatalog = {
  ids: string[]
  incomplete: boolean
  failed: boolean
  empty: boolean
  hasResult: boolean
}
type ModelDiscovery = {
  catalog: ModelCatalog | null
  diagnostic: string | null
}

const initialDiscovery: ModelDiscovery = { catalog: null, diagnostic: null }

/** Discover models within the active profile and API-type request, discarding cancelled results. */
export function useProfileModelDiscovery({
  profile,
  setModelId,
  probesRef,
  apiTypeRef,
  preserveCurrentProbeStateForModel,
}: {
  profile: ApiCredentialProfile | null
  setModelId: Dispatch<SetStateAction<string>>
  probesRef: RefObject<ProbeItemState[]>
  apiTypeRef: RefObject<ApiVerificationApiType>
  preserveCurrentProbeStateForModel: (
    nextModelId: string,
    nextApiType: ApiVerificationApiType,
  ) => void
}) {
  const { t } = useTranslation(["aiApiVerification", "apiCredentialProfiles"])
  const [discovery, setDiscovery] = useState(initialDiscovery)
  const [simulatedCatalog, setSimulatedCatalog] = useState<SimulatedCatalog>({
    ids: [],
    incomplete: false,
    failed: false,
    empty: false,
    hasResult: false,
  })
  const simulatedIds = simulatedCatalog.ids
  // A CLI response can offer choices but cannot settle the ordinary lookup.
  const { catalog, diagnostic } = discovery
  const catalogIds = catalog?.ids ?? []
  // Keep the last usable choices on a failed refresh, including distinct CLI suggestions.
  const modelOptions =
    diagnostic !== null
      ? normalizeApiCredentialModelIds([...catalogIds, ...simulatedIds])
      : catalogIds.length
        ? catalogIds
        : simulatedIds
  // Probe completion and request cancellation must use the same snapshot, even between renders.
  const discoveryRef = useRef(initialDiscovery)
  const updateDiscovery = useCallback((next: ModelDiscovery) => {
    discoveryRef.current = next
    setDiscovery(next)
  }, [])
  const [isFetchingModels, setIsFetchingModels] = useState(false)
  const fetchModelsError =
    diagnostic === null
      ? null
      : diagnostic || t("apiCredentialProfiles:verify.modelsFetchFailed")
  const fetchModelsRequestIdRef = useRef(0)
  const fetchModelsAbortControllerRef = useRef<AbortController | null>(null)
  const fetchModels = useCallback(
    async (nextApiType: ApiVerificationApiType) => {
      if (!profile) return

      const requestId = (fetchModelsRequestIdRef.current += 1)
      fetchModelsAbortControllerRef.current?.abort()
      const abortController = new AbortController()
      fetchModelsAbortControllerRef.current = abortController
      updateDiscovery({ ...discoveryRef.current, diagnostic: null })
      setIsFetchingModels(true)

      try {
        const { ids, incomplete } = await fetchApiCredentialModelCatalog({
          apiType: nextApiType,
          baseUrl: profile.baseUrl,
          apiKey: profile.apiKey,
          requestHeaders: profile.requestHeaders,
          abortSignal: abortController.signal,
        })

        if (fetchModelsRequestIdRef.current !== requestId) return
        const normalized = normalizeApiCredentialModelIds(ids)

        updateDiscovery({
          catalog: { ids: normalized, incomplete },
          diagnostic: null,
        })
        const suggestedModelId = pickDefaultVerificationModelId(normalized)
        if (suggestedModelId) {
          setModelId((current) => {
            if (current.trim()) return current

            const hasActiveProbeState = probesRef.current.some(
              (probe) => probe.isRunning || probe.result,
            )
            if (hasActiveProbeState && nextApiType === apiTypeRef.current) {
              preserveCurrentProbeStateForModel(suggestedModelId, nextApiType)
            }

            return suggestedModelId
          })
        }
      } catch (error) {
        if (
          abortController.signal.aborted ||
          fetchModelsRequestIdRef.current !== requestId
        ) {
          return
        }

        const message = toSanitizedErrorSummary(error, [
          profile.apiKey,
          ...Object.values(profile.requestHeaders ?? {}),
          profile.baseUrl,
        ])

        logger.error("Failed to fetch models", { message })

        if (fetchModelsRequestIdRef.current !== requestId) return

        updateDiscovery({ ...discoveryRef.current, diagnostic: message })
      } finally {
        if (fetchModelsAbortControllerRef.current === abortController) {
          fetchModelsAbortControllerRef.current = null
        }
        if (fetchModelsRequestIdRef.current === requestId) {
          setIsFetchingModels(false)
        }
      }
    },
    [
      preserveCurrentProbeStateForModel,
      profile,
      probesRef,
      apiTypeRef,
      setModelId,
      updateDiscovery,
    ],
  )

  const cancelModelDiscovery = useCallback(() => {
    fetchModelsAbortControllerRef.current?.abort()
    fetchModelsAbortControllerRef.current = null
  }, [])
  const resetModelDiscovery = useCallback(() => {
    updateDiscovery(initialDiscovery)
    setSimulatedCatalog({
      ids: [],
      incomplete: false,
      failed: false,
      empty: false,
      hasResult: false,
    })
  }, [updateDiscovery])
  return {
    catalogIds,
    simulatedIds,
    simulatedIncomplete: simulatedCatalog.incomplete,
    simulatedFailed: simulatedCatalog.failed,
    simulatedEmpty: simulatedCatalog.empty,
    hasSimulatedResult: simulatedCatalog.hasResult,
    modelOptions,
    incompleteCatalog: catalog?.incomplete,
    clearSimulatedCatalog: () =>
      setSimulatedCatalog({
        ids: [],
        incomplete: false,
        failed: false,
        empty: false,
        hasResult: false,
      }),
    acceptProbeModels: (
      ids: string[],
      incomplete: boolean,
      simulated: boolean,
      failed: boolean,
      failureKind?: string,
    ) => {
      if (simulated) {
        setSimulatedCatalog((current) => ({
          ids:
            ids.length || failureKind !== "empty"
              ? ids.length
                ? ids
                : current.ids
              : [],
          incomplete,
          failed: failed && failureKind !== "empty",
          empty: failureKind === "empty",
          hasResult: true,
        }))
        return
      }
      if (!ids.length) return
      const current = discoveryRef.current
      // A partial probe may seed an empty picker, never replace existing choices.
      if (
        current.catalog?.ids.length &&
        (incomplete ||
          (!current.catalog.incomplete && current.diagnostic === null))
      ) {
        return
      }
      updateDiscovery({
        catalog: { ids, incomplete },
        diagnostic: incomplete ? current.diagnostic : null,
      })
      if (incomplete) return
      if (fetchModelsAbortControllerRef.current) {
        // The probe has already supplied a usable list. Ignore late discovery failures.
        fetchModelsRequestIdRef.current += 1
        cancelModelDiscovery()
        setIsFetchingModels(false)
      }
    },
    isFetchingModels,
    fetchModelsError,
    fetchedModelCount:
      isFetchingModels || fetchModelsError || catalog?.incomplete
        ? null
        : (catalog?.ids.length ?? null),
    fetchModels,
    cancelModelDiscovery,
    resetModelDiscovery,
  }
}
