import { useId } from "react"
import { useTranslation } from "react-i18next"

import { NoticeActionButton, SearchableSelect } from "~/components/ui"
import { getSelectFetchResult } from "~/components/ui/SelectFetchFeedback"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import { type useProfileVerification } from "~/features/ApiCredentialProfiles/verification/useProfileVerification"
import { buildProbeState } from "~/features/Verification/api/probeState"
import { VerificationConfigSection } from "~/features/Verification/api/VerificationConfigSection"
import { VerificationModeSelect } from "~/features/Verification/api/VerificationMode"
import {
  useVerificationModelPicker,
  VerificationResetNote,
} from "~/features/Verification/api/VerificationModelFeedback"
import {
  VerificationRequestProfileEnhancement,
  VerificationRequestProfileHint,
  VerificationRequestProfileSelect,
} from "~/features/Verification/api/VerificationRequestProfile"
import {
  API_TYPES,
  API_VERIFICATION_REQUEST_PROFILES,
  MODEL_TEST_MODALITIES,
  type ApiVerificationApiType,
} from "~/services/verification/aiApiVerification"
import { getApiVerificationApiTypeLabel } from "~/services/verification/aiApiVerification/i18n"

/** Connection controls; workspace layout and result rows stay with the dialog. */
export function ProfileVerificationConfiguration({
  controller,
}: {
  controller: Pick<
    ReturnType<typeof useProfileVerification>,
    | "isRunning"
    | "apiType"
    | "setApiType"
    | "modelSwitch"
    | "modelId"
    | "setModelId"
    | "verificationMode"
    | "setVerificationMode"
    | "requestProfile"
    | "showRequestProfileHint"
    | "setRequestProfile"
    | "requestProfileEnhanced"
    | "setRequestProfileEnhanced"
    | "catalogIds"
    | "simulatedIds"
    | "simulatedIncomplete"
    | "simulatedFailed"
    | "simulatedEmpty"
    | "hasSimulatedResult"
    | "modelOptions"
    | "incompleteCatalog"
    | "resetModelDiscovery"
    | "isFetchingModels"
    | "fetchModelsError"
    | "fetchedModelCount"
    | "replaceProbes"
    | "setPersistedSummary"
    | "isAnyProbeRunning"
    | "canClose"
    | "hasApiTypeOverride"
    | "savedApiTypeLabel"
    | "fetchModels"
    | "runSingleProbe"
    | "modelModality"
    | "tools"
  >
}) {
  const { t } = useTranslation(["aiApiVerification", "apiCredentialProfiles"])
  const {
    isRunning,
    apiType,
    setApiType,
    modelSwitch,
    modelId,
    setModelId,
    verificationMode,
    setVerificationMode,
    requestProfile,
    showRequestProfileHint,
    setRequestProfile,
    requestProfileEnhanced,
    setRequestProfileEnhanced,
    catalogIds,
    simulatedIds,
    simulatedIncomplete,
    simulatedFailed,
    simulatedEmpty,
    hasSimulatedResult,
    incompleteCatalog,
    resetModelDiscovery,
    isFetchingModels,
    fetchModelsError,
    fetchedModelCount,
    replaceProbes,
    setPersistedSummary,
    isAnyProbeRunning,
    canClose,
    hasApiTypeOverride,
    savedApiTypeLabel,
    fetchModels,
    runSingleProbe,
    modelModality,
    tools,
  } = controller
  const onModelChange = (value: string) => {
    setModelId(value)
    setPersistedSummary(null)
  }
  const retryModels = () =>
    void (hasSimulatedResult ? runSingleProbe("models") : fetchModels(apiType))
  const usesOrdinaryClient =
    requestProfile === API_VERIFICATION_REQUEST_PROFILES.Default
  // Keep the ordinary lookup guidance visible until a simulated profile has
  // produced a result. Once it has, the simulated result owns the feedback and the
  // ordinary warning cannot remain stale beside the recovered list.
  const useCatalogFeedback = usesOrdinaryClient || !hasSimulatedResult
  const feedbackIds = useCatalogFeedback
    ? catalogIds
    : simulatedEmpty
      ? []
      : simulatedIds
  const feedbackChoices = useCatalogFeedback ? catalogIds : simulatedIds
  const feedbackIncomplete = useCatalogFeedback
    ? !!incompleteCatalog
    : simulatedIncomplete
  const feedbackLoading = useCatalogFeedback && isFetchingModels
  const feedbackError = useCatalogFeedback
    ? fetchModelsError
    : simulatedFailed
      ? t("apiCredentialProfiles:verify.modelsFetchFailed")
      : null
  const feedbackCount = useCatalogFeedback
    ? fetchedModelCount
    : simulatedFailed
      ? null
      : simulatedEmpty
        ? 0
        : simulatedIds.length
  // A confirmed ID needs no inline warning. Let users looking for other IDs retry in the menu.
  const retryInPicker =
    feedbackIncomplete &&
    !feedbackLoading &&
    !feedbackError &&
    feedbackIds.includes(modelId.trim())
  const { picker, feedback } = useVerificationModelPicker({
    apiType,
    modelId,
    modelSwitch,
    ids: feedbackIds,
    choices: feedbackChoices,
    incomplete: feedbackIncomplete,
    loading: feedbackLoading,
    failed: !!feedbackError,
    fetched: feedbackCount !== null,
    disabled: !canClose,
    onChange: onModelChange,
    onRetry: retryModels,
  })
  const overrideHintId = useId()
  return (
    <div className="space-y-density-3">
      <VerificationConfigSection
        running={isRunning || isAnyProbeRunning || tools.isRunning}
      >
        <div className="grid grid-cols-1 gap-3">
          <div>
            <VerificationRequestProfileSelect
              value={requestProfile}
              apiType={apiType}
              onChange={setRequestProfile}
              disabled={!canClose}
            />
          </div>

          <div className="space-y-density-1-5">
            <div className="flex items-center gap-x-2 gap-y-density-2">
              <div className="text-xs text-muted-foreground">
                {t("aiApiVerification:verifyDialog.meta.apiType")}
              </div>
            </div>
            <SearchableSelect
              data-verification-api-type=""
              aria-label={t("aiApiVerification:verifyDialog.meta.apiType")}
              options={Object.values(API_TYPES).map((value) => ({
                value,
                label: getApiVerificationApiTypeLabel(t, value),
              }))}
              aria-describedby={hasApiTypeOverride ? overrideHintId : undefined}
              value={apiType}
              onChange={(value) => {
                const nextApiType = value as ApiVerificationApiType
                setApiType(nextApiType)
                resetModelDiscovery()
                setPersistedSummary(null)
                replaceProbes(buildProbeState(nextApiType, null, modelModality))
                void fetchModels(nextApiType)
              }}
              disabled={!canClose}
            />
            {hasApiTypeOverride && (
              <p
                id={overrideHintId}
                className="text-xs text-muted-foreground"
                role="note"
              >
                {t("apiCredentialProfiles:verify.override.description", {
                  savedApiType: savedApiTypeLabel,
                })}
              </p>
            )}
          </div>

          <div className="space-y-density-1-5">
            <div className="flex items-center">
              <div className="text-xs text-muted-foreground">
                {t("aiApiVerification:verifyDialog.meta.model")}
              </div>
            </div>

            <SearchableSelect
              aria-label={t("aiApiVerification:verifyDialog.meta.model")}
              data-testid={API_CREDENTIAL_PROFILES_TEST_IDS.verifyModelId}
              {...picker}
              value={modelId}
              onChange={onModelChange}
              placeholder={t(
                "apiCredentialProfiles:verify.modelPickerPlaceholder",
              )}
              loading={feedbackLoading}
              onRetryFetch={retryModels}
              retryFetchDisabled={!canClose}
              footer={
                retryInPicker && (
                  <div className="text-xs text-muted-foreground">
                    {t("aiApiVerification:modelsResult.truncated", {
                      total: feedbackIds.length,
                    })}{" "}
                    <NoticeActionButton
                      disabled={!canClose}
                      onClick={retryModels}
                    >
                      {t("aiApiVerification:verifyDialog.modelCheck.retry")}
                    </NoticeActionButton>
                  </div>
                )
              }
              fetchResult={getSelectFetchResult(feedbackError, feedbackCount)}
              allowCustomValue
              disabled={!canClose}
            />
            {feedback}
          </div>

          {modelModality === MODEL_TEST_MODALITIES.Text ? (
            <VerificationModeSelect
              value={verificationMode}
              onChange={setVerificationMode}
              disabled={!canClose}
            />
          ) : null}

          {(modelModality === MODEL_TEST_MODALITIES.Image ||
            modelModality === MODEL_TEST_MODALITIES.Video) && (
            <div className="col-span-full rounded-md border border-warning-border bg-warning-soft px-3 py-density-2 text-xs text-warning-soft-foreground">
              {modelModality === MODEL_TEST_MODALITIES.Image
                ? t("aiApiVerification:verifyDialog.modalityNotice.image")
                : t("aiApiVerification:verifyDialog.modalityNotice.video")}
            </div>
          )}
        </div>
        {requestProfile !== API_VERIFICATION_REQUEST_PROFILES.Default && (
          <div className="mt-density-3">
            <VerificationRequestProfileEnhancement
              value={requestProfileEnhanced}
              onChange={setRequestProfileEnhanced}
              disabled={!canClose}
            />
          </div>
        )}
        <VerificationResetNote {...modelSwitch} />
      </VerificationConfigSection>
      {showRequestProfileHint && (
        <VerificationRequestProfileHint profile={requestProfile} />
      )}
    </div>
  )
}
