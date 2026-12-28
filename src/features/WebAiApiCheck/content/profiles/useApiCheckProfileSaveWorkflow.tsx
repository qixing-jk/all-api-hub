import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { parseDatePickerTimestamp } from "~/components/ui/datePickerValue"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { type ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import {
  buildApiCheckAnalyticsInsights,
  contentApiCheckAnalyticsScope,
} from "~/features/WebAiApiCheck/content/modal/apiCheckModalAnalytics"
import { API_CHECK_VALIDATION_ERRORS } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import type { ApiCheckValidationError } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import type { ApiCheckSession } from "~/features/WebAiApiCheck/content/modal/apiCheckSession"
import { type useApiCheckProbeRunner } from "~/features/WebAiApiCheck/content/probes/useApiCheckProbeRunner"
import { normalizeApiCheckSourceUrl } from "~/features/WebAiApiCheck/content/profiles/apiCheckSourceUrl"
import { WEB_AI_API_CHECK_TEST_IDS } from "~/features/WebAiApiCheck/content/testIds"
import toast from "~/lib/notify/content"
import {
  resolveProductAnalyticsErrorCategoryFromError,
  startProductAnalyticsAction,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { type ApiVerificationApiType } from "~/services/verification/aiApiVerification"
import {
  createProfileModelVerificationHistoryTarget,
  createProfileVerificationHistoryTarget,
  createVerificationHistorySummary,
  verificationResultHistoryStorage,
} from "~/services/verification/verificationResultHistory"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { createLogger } from "~/utils/core/logger"

const logger = createLogger("ApiCheckProfileSaveWorkflow")

/**
 * Converts an HTML date input value into a local day-level timestamp.
 */
export function parseDateInputValue(value: string): number | null {
  return parseDatePickerTimestamp(value)
}

type SaveOptions = {
  draft: {
    baseUrl: string
    apiKey: string
    apiType: ApiVerificationApiType
    trigger: ApiCheckOpenModalDetail["trigger"]
    pageUrl: string
    notes: string
    sourceUrl: string
    expiresAtInput: string
    selectedTagIds: string[]
  }
  setValidationError: (error: ApiCheckValidationError | null) => void
  recordBaseUrlHistory: (baseUrl: string) => void
  getCurrentVerificationResultsSnapshot: ReturnType<
    typeof useApiCheckProbeRunner
  >["getCurrentVerificationResultsSnapshot"]
}

/** Both complete and partial saves offer the same library destination. */
export function openApiProfiles() {
  void sendRuntimeMessage({
    action: RuntimeActionIds.OpenSettingsApiCredentialProfiles,
  }).catch(() => {})
}

/** Link only the probe results that belonged to the profile when Save was clicked. */
async function persistPreSaveVerificationHistory(
  profileId: string,
  snapshot: ReturnType<SaveOptions["getCurrentVerificationResultsSnapshot"]>,
) {
  if (!snapshot) return true

  const target = snapshot.modelId
    ? createProfileModelVerificationHistoryTarget(profileId, snapshot.modelId)
    : createProfileVerificationHistoryTarget(profileId)
  if (!target) return false

  const summary = createVerificationHistorySummary({
    target,
    apiType: snapshot.apiType,
    results: snapshot.results,
    preferredModelId: snapshot.modelId,
  })
  if (!summary) return false

  try {
    await verificationResultHistoryStorage.upsertLatestSummary(summary)
    return true
  } catch (error) {
    logger.error("Failed to persist pre-save verification history", {
      error,
    })
    return false
  }
}

/** Saves a profile and links its pre-save verification history before success feedback. */
export function useApiCheckProfileSaveWorkflow({
  draft,
  setValidationError,
  recordBaseUrlHistory,
  getCurrentVerificationResultsSnapshot,
}: SaveOptions) {
  const {
    baseUrl,
    apiKey,
    apiType,
    trigger,
    pageUrl,
    notes,
    sourceUrl,
    expiresAtInput,
    selectedTagIds,
  } = draft
  const { t } = useTranslation(["webAiApiCheck", "common", "aiApiVerification"])
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const canSaveProfile = !!baseUrl.trim() && !!apiKey.trim() && !isSavingProfile

  const successToast = useRef<string | undefined>(undefined)
  const handleSaveProfile = async (
    previous: ApiCheckSession["saved"] = null,
    sourceSavedSeparately = false,
  ) => {
    const tracker = startProductAnalyticsAction({
      ...contentApiCheckAnalyticsScope,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateApiCredentialProfile,
    })

    setValidationError(null)

    const trimmedBaseUrl = baseUrl.trim()
    const trimmedApiKey = apiKey.trim()

    if (!trimmedBaseUrl || !trimmedApiKey) {
      setValidationError(API_CHECK_VALIDATION_ERRORS.MissingCredentials)
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Skipped, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
        insights: buildApiCheckAnalyticsInsights(apiType, trigger),
      })
      return
    }
    recordBaseUrlHistory(trimmedBaseUrl)

    const trimmedNotes = notes.trim()
    const normalizedSourceUrl = normalizeApiCheckSourceUrl(sourceUrl)
    const expiresAt = parseDateInputValue(expiresAtInput)

    setIsSavingProfile(true)
    try {
      const snapshot = getCurrentVerificationResultsSnapshot()
      const response = await sendWebAiApiCheckMessage(
        WebAiApiCheckMessageTypes.SaveProfile,
        {
          apiType,
          baseUrl: trimmedBaseUrl,
          apiKey: trimmedApiKey,
          pageUrl: pageUrl || window.location.href,
          // Omission means unspecified. Explicit empties undo confirmed values.
          ...(selectedTagIds.length || (previous && previous.tags !== "[]")
            ? { tagIds: selectedTagIds }
            : {}),
          ...(trimmedNotes || previous?.notes.trim()
            ? { notes: trimmedNotes }
            : {}),
          ...(normalizedSourceUrl ||
          sourceSavedSeparately ||
          normalizeApiCheckSourceUrl(previous?.sourceUrl)
            ? { sourceUrl: normalizedSourceUrl ?? "" }
            : {}),
          ...(expiresAt !== null || previous?.expiresAt ? { expiresAt } : {}),
        },
      )

      if (response?.success) {
        const historyComplete = await persistPreSaveVerificationHistory(
          response.profileId,
          snapshot,
        )

        if (successToast.current) toast.dismiss(successToast.current)
        if (!response.metadataIncomplete) {
          successToast.current = toast.success(
            (toastInstance) => (
              <div className="flex min-w-0 items-center gap-x-2 gap-y-density-2">
                <span className="min-w-0 flex-1 truncate">
                  {t("webAiApiCheck:modal.messages.savedToProfiles", {
                    name:
                      typeof response.name === "string" ? response.name : "",
                  })}
                </span>
                <button
                  type="button"
                  data-testid={
                    WEB_AI_API_CHECK_TEST_IDS.openApiProfilesToastButton
                  }
                  className="min-h-(--density-control-xs) shrink-0 rounded-md bg-primary px-2 py-density-1 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                  onClick={() => {
                    openApiProfiles()
                    toast.dismiss(toastInstance.id)
                  }}
                >
                  {t("webAiApiCheck:modal.actions.openApiProfiles")}
                </button>
              </div>
            ),
            { duration: 8000 },
          )
        }
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
          insights: buildApiCheckAnalyticsInsights(apiType, trigger),
        })
        return {
          metadataIncomplete: response.metadataIncomplete,
          historyComplete,
          historyResults: snapshot?.results ?? [],
        }
      } else {
        toast.error(
          response?.error ||
            t("webAiApiCheck:modal.errors.saveToProfilesFailed"),
        )
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory:
            response?.errorCategory ??
            PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
          insights: buildApiCheckAnalyticsInsights(apiType, trigger),
        })
      }
    } catch (error) {
      toast.error(t("webAiApiCheck:modal.errors.saveToProfilesFailed"))
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: resolveProductAnalyticsErrorCategoryFromError(error),
        insights: buildApiCheckAnalyticsInsights(apiType, trigger),
      })
    } finally {
      setIsSavingProfile(false)
    }
  }
  return { canSaveProfile, isSavingProfile, saveProfile: handleSaveProfile }
}
