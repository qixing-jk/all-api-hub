import type { TFunction } from "i18next"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { KiloCodeIcon } from "~/components/icons/KiloCodeIcon"
import {
  ActionGroup,
  Alert,
  Button,
  FormField,
  Modal,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { DialogClose } from "~/components/ui/dialog"
import { SELECT_FETCH_STATUSES } from "~/components/ui/SelectFetchFeedback"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import {
  KILO_CODE_MODEL_STATUSES,
  useKiloCodeProfileModelDiscovery,
} from "~/features/ApiCredentialProfiles/export/useKiloCodeProfileModelDiscovery"
import { KiloCodeDefaultModelSelect } from "~/features/KiloCodeExport/KiloCodeDefaultModelSelect"
import { KiloCodeExportGuidance } from "~/features/KiloCodeExport/KiloCodeExportGuidance"
import { KILO_CODE_EXPORT_TEST_IDS } from "~/features/KiloCodeExport/kiloCodeExportTestIds"
import toast from "~/lib/notify"
import {
  getKiloCodeApiConfigProfileNames,
  KILO_CODE_EXPORT_TARGET_OPTIONS,
  KILO_CODE_EXPORT_TARGETS,
  KILO_CODE_PROVIDER_PROTOCOLS,
  type KiloCodeExportTarget,
  type KiloCodeLegacySelection,
  type KiloCodeProviderProtocol,
  type KiloCodeRuntimeKeyExportInput,
} from "~/services/integrations/kiloCode/kiloCodeExport"
import { getKiloCodeExportAnalyticsTarget } from "~/services/integrations/kiloCode/kiloCodeExportAnalytics"
import { buildKiloCodeExportOutput } from "~/services/integrations/kiloCode/kiloCodeExportPolicy"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { downloadBlob } from "~/utils/browser/download"
import { createLogger } from "~/utils/core/logger"

/** Unified logger scoped to the Kilo Code export dialog for API credential profiles. */
const logger = createLogger("KiloCodeProfileExportDialog")
const KILO_CODE_PROVIDER_PROTOCOL_OPTIONS: ReadonlyArray<{
  value: KiloCodeProviderProtocol
}> = [
  { value: KILO_CODE_PROVIDER_PROTOCOLS.OpenAICompatible },
  { value: KILO_CODE_PROVIDER_PROTOCOLS.OpenAIResponses },
  { value: KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages },
]

/** Translate a normalized Kilo Code provider protocol with extractable keys. */
function translateProviderProtocol(
  t: TFunction,
  protocol: KiloCodeProviderProtocol,
) {
  switch (protocol) {
    case KILO_CODE_PROVIDER_PROTOCOLS.OpenAIResponses:
      return t("exportTools:kiloCode.protocols.openAIResponses")
    case KILO_CODE_PROVIDER_PROTOCOLS.AnthropicMessages:
      return t("exportTools:kiloCode.protocols.anthropicMessages")
    default:
      return t("exportTools:kiloCode.protocols.openAICompatible")
  }
}
const exportDialogSurface =
  PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesExportDialog
const exportDialogAnalyticsContext = {
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
  surfaceId: exportDialogSurface,
}

interface KiloCodeProfileExportDialogProps {
  isOpen: boolean
  onClose: () => void
  profile: ApiCredentialProfile
}

/** Modal dialog for exporting a single API credential profile as Kilo Code settings JSON. */
export function KiloCodeProfileExportDialog({
  isOpen,
  onClose,
  profile,
}: KiloCodeProfileExportDialogProps) {
  const { t } = useTranslation(["exportTools", "common"])
  const selectionId = `profile:${profile.id}`
  const runtimeKey = useMemo<KiloCodeRuntimeKeyExportInput>(
    () => ({
      accountId: profile.id,
      siteName: profile.name,
      baseUrl: profile.baseUrl,
      tokenId: 0,
      tokenName: t("common:labels.apiKey"),
      tokenKey: profile.apiKey,
      requestHeaders: profile.requestHeaders,
    }),
    [
      profile.apiKey,
      profile.baseUrl,
      profile.id,
      profile.name,
      profile.requestHeaders,
      t,
    ],
  )
  const {
    invalidProfile,
    legacyModelId,
    loadModels,
    modelIds,
    modelStatus,
    preparedV7ModelIds,
    removeManualModel,
    selectLegacyModel,
    selectV7Protocol,
    selectV7Model,
    v7DefaultModelId,
    v7ManualModelId,
    v7Protocol,
    v7Selection,
    validV7Default,
  } = useKiloCodeProfileModelDiscovery({
    isOpen,
    profileName: profile.name,
    runtimeKey,
    selectionId,
  })
  const [exportTarget, setExportTarget] = useState<KiloCodeExportTarget>(
    KILO_CODE_EXPORT_TARGETS.KiloV7,
  )
  const [isDownloadTooLarge, setIsDownloadTooLarge] = useState(false)
  const pendingRetryFocusRef = useRef(false)
  const pendingRemoveFocusRef = useRef(false)
  const retryButtonRef = useRef<HTMLButtonElement>(null)
  const v7ModelSelectorRef = useRef<HTMLButtonElement>(null)
  const legacyModelSelectorRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    pendingRetryFocusRef.current = false
    pendingRemoveFocusRef.current = false
    if (!isOpen) return
    setExportTarget(KILO_CODE_EXPORT_TARGETS.KiloV7)
    setIsDownloadTooLarge(false)
  }, [isOpen, runtimeKey])

  const legacySelection = useMemo<KiloCodeLegacySelection>(
    () => ({ ...runtimeKey, legacyModelId: legacyModelId.trim() || undefined }),
    [legacyModelId, runtimeKey],
  )
  const currentLegacyProfileName = useMemo(() => {
    const profileNames = getKiloCodeApiConfigProfileNames({
      selections: [legacySelection],
    })
    return profileNames[0] ?? ""
  }, [legacySelection])
  const legacyModelOptions = useMemo(
    () => modelIds.map((id) => ({ value: id, label: id })),
    [modelIds],
  )

  const isKiloV7Target = exportTarget === KILO_CODE_EXPORT_TARGETS.KiloV7
  const modelFetchResult =
    modelStatus === KILO_CODE_MODEL_STATUSES.Error
      ? { status: SELECT_FETCH_STATUSES.Error }
      : modelStatus === KILO_CODE_MODEL_STATUSES.Loaded
        ? { status: SELECT_FETCH_STATUSES.Success, count: modelIds.length }
        : null
  const isLoadingModels = modelStatus === KILO_CODE_MODEL_STATUSES.Loading
  const showModelRecovery =
    !invalidProfile &&
    (modelStatus === KILO_CODE_MODEL_STATUSES.Error ||
      (modelStatus === KILO_CODE_MODEL_STATUSES.Loaded &&
        modelIds.length === 0))
  const canExport =
    !invalidProfile &&
    (isKiloV7Target
      ? Boolean(validV7Default)
      : Boolean(currentLegacyProfileName && legacyModelId.trim()))
  const fallbackExportInsights = {
    itemCount: 1,
    modelCount: isKiloV7Target ? preparedV7ModelIds.length : 1,
    selectedCount: 1,
    kiloCodeExportTarget: getKiloCodeExportAnalyticsTarget(exportTarget),
  }

  useEffect(() => {
    if (
      !pendingRetryFocusRef.current ||
      modelStatus === KILO_CODE_MODEL_STATUSES.Loading
    ) {
      return
    }

    pendingRetryFocusRef.current = false
    if (modelStatus === KILO_CODE_MODEL_STATUSES.Error) {
      retryButtonRef.current?.focus()
      return
    }
    const activeModelSelector = isKiloV7Target
      ? v7ModelSelectorRef.current
      : legacyModelSelectorRef.current
    activeModelSelector?.focus()
  }, [isKiloV7Target, modelStatus])

  useEffect(() => {
    if (!pendingRemoveFocusRef.current || v7ManualModelId.trim()) return
    pendingRemoveFocusRef.current = false
    v7ModelSelectorRef.current?.focus()
  }, [v7ManualModelId])

  const handleRetryModels = () => {
    pendingRetryFocusRef.current = true
    setIsDownloadTooLarge(false)
    void loadModels()
  }

  const handleV7ModelChange = (value: string) => {
    selectV7Model(value)
    setIsDownloadTooLarge(false)
  }

  const handleRemoveManualModel = () => {
    pendingRemoveFocusRef.current = true
    removeManualModel()
    setIsDownloadTooLarge(false)
  }

  const buildCurrentExportOutput = useCallback(() => {
    if (invalidProfile) {
      throw new Error("The profile is invalid")
    }
    if (isKiloV7Target) {
      if (!validV7Default) {
        throw new Error("A valid V7 default model is required")
      }
      return buildKiloCodeExportOutput({
        target: KILO_CODE_EXPORT_TARGETS.KiloV7,
        selections: [v7Selection],
        defaultModel: validV7Default,
      })
    }

    return buildKiloCodeExportOutput({
      target: KILO_CODE_EXPORT_TARGETS.Legacy,
      selections: [legacySelection],
      currentLegacyProfileName,
    })
  }, [
    currentLegacyProfileName,
    invalidProfile,
    isKiloV7Target,
    legacySelection,
    v7Selection,
    validV7Default,
  ])

  const handleCopyApiConfigs = async () => {
    if (!canExport) {
      toast.error(t("exportTools:kiloCode.messages.modelIdRequiredTitle"))
      return
    }
    if (typeof navigator === "undefined") return

    const tracker = startProductAnalyticsAction({
      ...exportDialogAnalyticsContext,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyApiCredentialExportConfig,
    })
    let actionInsights = fallbackExportInsights

    try {
      const output = buildCurrentExportOutput()
      actionInsights = {
        ...fallbackExportInsights,
        itemCount: output.itemCount,
        modelCount: output.modelCount,
      }
      await navigator.clipboard.writeText(
        JSON.stringify(output.copyPayload, null, 2),
      )
      toast.success(t("exportTools:kiloCode.messages.copiedExportConfig"))
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
        insights: actionInsights,
      })
    } catch {
      toast.error(t("common:feedback.copyFailed"))
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: actionInsights,
      })
    }
  }

  const handleDownloadSettings = async () => {
    if (!canExport) {
      toast.error(t("exportTools:kiloCode.messages.modelIdRequiredTitle"))
      return
    }

    const tracker = startProductAnalyticsAction({
      ...exportDialogAnalyticsContext,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportApiCredentialSettingsFile,
    })
    let actionInsights = fallbackExportInsights
    setIsDownloadTooLarge(false)

    try {
      const output = buildCurrentExportOutput()
      actionInsights = {
        ...fallbackExportInsights,
        itemCount: output.itemCount,
        modelCount: output.modelCount,
      }

      if (output.isDownloadTooLarge) {
        setIsDownloadTooLarge(true)
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          insights: actionInsights,
        })
        return
      }

      const blob = new Blob([output.downloadJson], {
        type: "application/json",
      })
      downloadBlob(blob, output.filename)

      toast.success(t("exportTools:kiloCode.messages.downloadedSettings"))
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success, {
        insights: actionInsights,
      })
    } catch (error) {
      logger.error("Failed to download Kilo Code settings file", error)
      toast.error(t("exportTools:kiloCode.messages.downloadFailed"))
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: actionInsights,
      })
    }
  }

  return (
    <Modal
      restoreDeferredFocus
      isOpen={isOpen}
      onClose={onClose}
      header={
        <div className="flex items-center gap-x-2 gap-y-density-2">
          <KiloCodeIcon size="lg" className="text-muted-foreground" />
          <div className="min-w-0">
            <div className="text-base font-semibold text-foreground">
              {t("exportTools:kiloCode.title")}
            </div>
            <p className="truncate text-sm text-muted-foreground dark:text-secondary-foreground">
              {profile.name} · {profile.baseUrl}
            </p>
          </div>
        </div>
      }
      footer={
        <ProductAnalyticsScope
          entrypoint={exportDialogAnalyticsContext.entrypoint}
          featureId={exportDialogAnalyticsContext.featureId}
          surfaceId={exportDialogSurface}
        >
          <ActionGroup>
            <DialogClose asChild>
              <Button variant="ghost" type="button">
                {t("common:actions.cancel")}
              </Button>
            </DialogClose>
            <Button
              type="button"
              variant="secondary"
              onClick={handleCopyApiConfigs}
              disabled={!canExport}
            >
              {isKiloV7Target
                ? t("exportTools:kiloCode.actions.copyKiloV7Provider")
                : t("exportTools:kiloCode.actions.copyLegacyApiConfigs")}
            </Button>
            <Button
              type="button"
              onClick={handleDownloadSettings}
              disabled={!canExport}
            >
              {isKiloV7Target
                ? t("exportTools:kiloCode.actions.downloadKiloV7Settings")
                : t("exportTools:kiloCode.actions.downloadLegacySettings")}
            </Button>
          </ActionGroup>
        </ProductAnalyticsScope>
      }
    >
      <div className="space-y-density-4">
        {invalidProfile ? (
          <Alert
            variant="destructive"
            title={t("exportTools:kiloCode.messages.invalidProfile")}
          />
        ) : null}

        {showModelRecovery ? (
          <Alert
            variant={
              modelStatus === KILO_CODE_MODEL_STATUSES.Error
                ? "destructive"
                : "info"
            }
            title={
              modelStatus === KILO_CODE_MODEL_STATUSES.Error
                ? t("exportTools:kiloCode.messages.loadModelsFailed")
                : t("exportTools:kiloCode.messages.noModelsTitle")
            }
            description={t("exportTools:kiloCode.messages.noModelsDescription")}
          >
            <Button
              ref={retryButtonRef}
              type="button"
              variant="outline"
              onClick={handleRetryModels}
            >
              {t("exportTools:kiloCode.actions.retryModels")}
            </Button>
          </Alert>
        ) : null}

        {isDownloadTooLarge ? (
          <Alert
            variant="warning"
            title={t("exportTools:kiloCode.warning.title")}
            description={t(
              "exportTools:kiloCode.messages.settingsFileTooLargeSingle",
            )}
          />
        ) : null}

        <FormField
          label={t("exportTools:kiloCode.labels.exportTarget")}
          htmlFor="kilo-code-export-target"
        >
          <Select
            value={exportTarget}
            onValueChange={(value) => {
              const target = KILO_CODE_EXPORT_TARGET_OPTIONS.find(
                (candidate) => candidate === value,
              )
              if (target) {
                setExportTarget(target)
                setIsDownloadTooLarge(false)
              }
            }}
          >
            <SelectTrigger id="kilo-code-export-target">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={KILO_CODE_EXPORT_TARGETS.KiloV7}>
                {t("exportTools:kiloCode.targets.kiloV7")}
              </SelectItem>
              <SelectItem value={KILO_CODE_EXPORT_TARGETS.Legacy}>
                {t("exportTools:kiloCode.targets.legacy")}
              </SelectItem>
            </SelectContent>
          </Select>
        </FormField>

        {isKiloV7Target ? (
          <>
            <FormField
              label={t("exportTools:kiloCode.labels.providerProtocol")}
              htmlFor="kilo-code-provider-protocol"
            >
              <Select
                value={v7Protocol}
                onValueChange={(value) => {
                  const option = KILO_CODE_PROVIDER_PROTOCOL_OPTIONS.find(
                    (candidate) => candidate.value === value,
                  )
                  if (!option) return
                  selectV7Protocol(option.value)
                  setIsDownloadTooLarge(false)
                }}
              >
                <SelectTrigger id="kilo-code-provider-protocol">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {KILO_CODE_PROVIDER_PROTOCOL_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {translateProviderProtocol(t, option.value)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
            <FormField
              label={t("exportTools:kiloCode.labels.defaultModel")}
              description={t("exportTools:kiloCode.descriptions.modelId")}
            >
              <KiloCodeDefaultModelSelect
                ref={v7ModelSelectorRef}
                aria-label={t("exportTools:kiloCode.labels.defaultModel")}
                value={validV7Default?.modelId ?? v7DefaultModelId}
                modelIds={preparedV7ModelIds}
                onChange={handleV7ModelChange}
                placeholder={t("exportTools:kiloCode.placeholders.modelId")}
                loading={isLoadingModels}
                onRetryFetch={handleRetryModels}
                fetchResult={modelFetchResult}
                allowCustomValue
                disabled={isLoadingModels}
              />
            </FormField>
          </>
        ) : (
          <FormField
            label={t("exportTools:kiloCode.labels.legacyModelId")}
            description={t("exportTools:kiloCode.descriptions.modelId")}
          >
            <SearchableSelect
              ref={legacyModelSelectorRef}
              aria-label={t("exportTools:kiloCode.labels.legacyModelId")}
              value={legacyModelId}
              onChange={(value) => {
                selectLegacyModel(value)
                setIsDownloadTooLarge(false)
              }}
              placeholder={t("exportTools:kiloCode.placeholders.modelId")}
              loading={isLoadingModels}
              onRetryFetch={handleRetryModels}
              fetchResult={modelFetchResult}
              options={legacyModelOptions}
              allowCustomValue
              disabled={isLoadingModels}
            />
          </FormField>
        )}

        {isKiloV7Target && v7ManualModelId.trim() ? (
          <div className="flex items-center justify-between gap-x-3 gap-y-density-3 rounded-md border border-border px-3 py-density-2 text-sm">
            <span className="min-w-0 flex-1 truncate">{v7ManualModelId}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-testid={KILO_CODE_EXPORT_TEST_IDS.removeManualModel}
              onClick={handleRemoveManualModel}
            >
              {t("exportTools:kiloCode.actions.removeManualModel")}
            </Button>
          </div>
        ) : null}

        <KiloCodeExportGuidance target={exportTarget} />

        <Alert
          variant="warning"
          title={t("exportTools:kiloCode.warning.title")}
          description={t("exportTools:kiloCode.warning.description")}
        />
      </div>
    </Modal>
  )
}
