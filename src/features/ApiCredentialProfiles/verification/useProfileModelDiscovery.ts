import type { Dispatch, RefObject, SetStateAction } from "react"
import { useCallback, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import type { ProbeItemState } from "~/features/Verification/api/types"
import {
  fetchApiCredentialModelIds,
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
  const [catalog, setCatalog] = useState<{
    ids: string[]
    incomplete: boolean
  } | null>(null)
  const [isFetchingModels, setIsFetchingModels] = useState(false)
  const [fetchModelsDiagnostic, setFetchModelsDiagnostic] = useState<
    string | null
  >(null)
  const fetchModelsError =
    fetchModelsDiagnostic === null
      ? null
      : fetchModelsDiagnostic ||
        t("apiCredentialProfiles:verify.modelsFetchFailed")
  const fetchModelsRequestIdRef = useRef(0)
  const fetchModelsAbortControllerRef = useRef<AbortController | null>(null)
  const fetchModels = useCallback(
    async (nextApiType: ApiVerificationApiType) => {
      if (!profile) return

      const requestId = (fetchModelsRequestIdRef.current += 1)
      fetchModelsAbortControllerRef.current?.abort()
      const abortController = new AbortController()
      fetchModelsAbortControllerRef.current = abortController
      setFetchModelsDiagnostic(null)
      setIsFetchingModels(true)

      try {
        const normalized = normalizeApiCredentialModelIds(
          await fetchApiCredentialModelIds({
            apiType: nextApiType,
            baseUrl: profile.baseUrl,
            apiKey: profile.apiKey,
            requestHeaders: profile.requestHeaders,
            abortSignal: abortController.signal,
          }),
        )

        if (fetchModelsRequestIdRef.current !== requestId) return

        setCatalog({ ids: normalized, incomplete: false })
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

        setFetchModelsDiagnostic(message)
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
    ],
  )

  const cancelModelDiscovery = useCallback(() => {
    fetchModelsAbortControllerRef.current?.abort()
    fetchModelsAbortControllerRef.current = null
  }, [])
  const resetModelDiscovery = useCallback(() => {
    setCatalog(null)
    setFetchModelsDiagnostic(null)
  }, [])
  return {
    modelOptions: catalog?.ids ?? [],
    incompleteCatalog: catalog?.incomplete,
    acceptProbeModels: (ids: string[], incomplete: boolean) => {
      // Preserve a populated discovery catalog. A failed or empty lookup can recover via the probe.
      if (!ids.length) return
      setCatalog((current) =>
        current?.ids.length &&
        !current.incomplete &&
        (incomplete || !fetchModelsError)
          ? current
          : { ids, incomplete },
      )
      // A partial probe cannot settle an independent lookup or clear its error.
      if (incomplete) return
      if (fetchModelsAbortControllerRef.current) {
        // The probe has already supplied a usable list. Ignore late discovery failures.
        fetchModelsRequestIdRef.current += 1
        cancelModelDiscovery()
        setIsFetchingModels(false)
      }
      setFetchModelsDiagnostic(null)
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
