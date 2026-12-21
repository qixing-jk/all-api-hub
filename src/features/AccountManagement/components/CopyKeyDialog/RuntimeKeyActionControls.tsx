import { Check, Copy } from "lucide-react"
import {
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react"
import { useTranslation } from "react-i18next"

import { DeferredDialog } from "~/components/DeferredDialog"
import { IconButton } from "~/components/ui"
import { useFeatureGuidanceContext } from "~/contexts/FeatureGuidanceContext"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { ClaudeCodeRouterImportDialog } from "~/features/CredentialExport/ClaudeCodeRouterImportDialog"
import { CursorPlusExportDialog } from "~/features/CredentialExport/CursorPlusExportDialog"
import {
  createDeeplinkExportMenuActions,
  DEEPLINK_EXPORT_TARGETS,
  type DeeplinkExportTarget,
} from "~/features/CredentialExport/DeeplinkExportDialog"
import {
  EXPORT_ACTION_TARGETS,
  ExportActionsMenu,
} from "~/features/CredentialExport/ExportActionsMenu"
import { KelivoExportDialog } from "~/features/CredentialExport/KelivoExportDialog"
import type { KeyResourceActionPolicy } from "~/features/KeyManagement/presentation/keyResourceCard"
import { useChannelDialog } from "~/features/ManagedSiteChannels/editor/ChannelDialog"
import { ManagedSiteImportButton } from "~/features/ManagedSiteWidgets/ManagedSiteImportButton"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile/registry"
import { resolveAccountKeyForUserCommand } from "~/services/accounts/keys/accountKeyCommands"
import {
  collectAccountRuntimeKeySecrets,
  getAccountRuntimeKeyExportId,
  isServiceCredentialRuntimeKey,
  type AccountRuntimeKey,
  type ServiceCredentialRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import {
  createAccountRuntimeKeyExportSource,
  resolveAccountRuntimeKeyExternalApiBaseUrl,
} from "~/services/accounts/utils/credentialExport"
import { buildApiCredentialProfileName } from "~/services/apiCredentialProfiles/accountImport/accountTokenProfileName"
import {
  createProfileCredentialExportData,
  createProfileCredentialExportSource,
} from "~/services/apiCredentialProfiles/credentialExport"
import {
  resolveCredentialExport,
  type CredentialExportSource,
} from "~/services/integrations/credentialExport"
import type { KelivoProviderExportInput } from "~/services/integrations/kelivo"
import { getManagedSiteLabel } from "~/services/managedSites/utils/managedSite"
import { startProductAnalyticsAction } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import type { DisplaySiteData } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { showResultToast } from "~/utils/feedback/operationFeedback"

const logger = createLogger("RuntimeKeyActionControls")

interface RuntimeKeyActionControlsProps {
  runtimeKey: AccountRuntimeKey
  actionPolicy: Pick<KeyResourceActionPolicy, "copySecret" | "exportSecret">
  copiedRuntimeKeyId: string | null
  onCopyKey: (runtimeKey: AccountRuntimeKey) => void
  account: DisplaySiteData
  onOpenDeeplinkExport?: (
    target: DeeplinkExportTarget,
    source: CredentialExportSource,
  ) => void
}

// Kilo Code export dialogs and the Cherry Studio integration are only needed
// after the user picks those export targets; keep their bundles out of the
// popup's first-paint import graph.
const LazyKiloCodeExportDialog = lazy(() =>
  import("~/features/KiloCodeExport/KiloCodeExportDialog").then((m) => ({
    default: m.KiloCodeExportDialog,
  })),
)
const LazyKiloCodeProfileExportDialog = lazy(() =>
  import("~/features/ApiCredentialProfiles/export/KiloCodeProfileExportDialog").then(
    (m) => ({ default: m.KiloCodeProfileExportDialog }),
  ),
)

const buildServiceCredentialExportProfile = (
  account: DisplaySiteData,
  runtimeKey: ServiceCredentialRuntimeKey,
): ApiCredentialProfile => {
  const now = Date.now()
  return {
    id: `service-credential:${account.id}:${runtimeKey.service}`,
    name: buildApiCredentialProfileName({
      accountName: account.name,
      fallbackAccountName: account.name,
      tokenName: runtimeKey.label,
    }),
    apiType: API_TYPES.OPENAI_COMPATIBLE,
    baseUrl: runtimeKey.baseUrl,
    apiKey: runtimeKey.secret,
    tagIds: account.tagIds ?? [],
    notes: "",
    createdAt: now,
    updatedAt: now,
  }
}

/**
 * Renders quick-list actions that are permitted by the normalized key policy.
 */
export function RuntimeKeyActionControls({
  runtimeKey,
  actionPolicy,
  copiedRuntimeKeyId,
  onCopyKey,
  account,
  onOpenDeeplinkExport,
}: RuntimeKeyActionControlsProps) {
  const { t } = useTranslation(["keyManagement", "settings", "exportTools"])
  const { managedSiteType, claudeCodeRouterBaseUrl, claudeCodeRouterApiKey } =
    useUserPreferencesContext()
  const { markGatewayGuidanceOnboardingCompleted } = useFeatureGuidanceContext()
  const { openWithAccount } = useChannelDialog()

  const [isClaudeCodeRouterOpen, setIsClaudeCodeRouterOpen] = useState(false)

  const [isKiloCodeDialogOpen, setIsKiloCodeDialogOpen] = useState(false)
  const exportTriggerRef = useRef<HTMLButtonElement>(null)
  const [isCursorPlusDialogOpen, setIsCursorPlusDialogOpen] = useState(false)
  const [kelivoExportInput, setKelivoExportInput] =
    useState<KelivoProviderExportInput | null>(null)

  useEffect(() => {
    if (!actionPolicy.exportSecret) {
      setKelivoExportInput(null)
    }
  }, [actionPolicy.exportSecret])

  const managedSiteLabel = getManagedSiteLabel(t, managedSiteType)
  const serviceCredentialProfile = useMemo(
    () =>
      isServiceCredentialRuntimeKey(runtimeKey)
        ? buildServiceCredentialExportProfile(account, runtimeKey)
        : null,
    [account, runtimeKey],
  )
  const runtimeExportSource = useMemo(
    () => createAccountRuntimeKeyExportSource(account, runtimeKey),
    [account, runtimeKey],
  )
  const exportSource = useMemo(
    () =>
      serviceCredentialProfile
        ? createProfileCredentialExportSource(serviceCredentialProfile)
        : createAccountRuntimeKeyExportSource(account, runtimeKey, {
            preferCurrentSecret: true,
          }),
    [account, runtimeKey, serviceCredentialProfile],
  )
  const kelivoActionId = serviceCredentialProfile
    ? PRODUCT_ANALYTICS_ACTION_IDS.CopyServiceCredentialKelivoImportCode
    : PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountTokenKelivoImportCode
  const handleCopy = (event: MouseEvent) => {
    event.stopPropagation()
    void onCopyKey(runtimeKey)
  }

  const handleUseInCherry = async () => {
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportAccountTokenToCherryStudio,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    try {
      const { OpenInCherryStudio } =
        await import("~/services/integrations/cherryStudio")
      if (serviceCredentialProfile) {
        OpenInCherryStudio(
          createProfileCredentialExportData(serviceCredentialProfile),
        )
      } else {
        OpenInCherryStudio(await resolveCredentialExport(runtimeExportSource))
      }
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
    } catch (error) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: t("messages:errors.operation.failed", {
          error: getErrorMessage(error, t("messages:errors.unknown")),
        }),
      })
    }
  }

  const handleOpenKelivoExportDialog = async () => {
    try {
      let exportInput: KelivoProviderExportInput
      if (serviceCredentialProfile) {
        exportInput = serviceCredentialProfile
      } else {
        const resolvedRuntimeKey = await resolveAccountKeyForUserCommand(
          account,
          runtimeKey,
        )
        exportInput = {
          apiType: API_TYPES.OPENAI_COMPATIBLE,
          name: buildApiCredentialProfileName({
            accountName: account.name,
            fallbackAccountName: account.name,
            tokenName: resolvedRuntimeKey.label,
          }),
          baseUrl: getAccountSiteProductProfile(account.siteType).urls
            .useGatewayForAccountRowActions
            ? resolveAccountRuntimeKeyExternalApiBaseUrl(
                account,
                resolvedRuntimeKey,
              )
            : resolvedRuntimeKey.baseUrl,
          apiKey: resolvedRuntimeKey.secret,
        }
      }

      setKelivoExportInput(exportInput)
    } catch (error) {
      const tracker = startProductAnalyticsAction({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
        actionId: kelivoActionId,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: t("messages:errors.operation.failed", {
          error:
            toSanitizedErrorSummary(
              error,
              collectAccountRuntimeKeySecrets([runtimeKey]),
            ) || t("messages:errors.unknown"),
        }),
      })
    }
  }

  const handleOpenDeeplinkExport = (target: DeeplinkExportTarget) => {
    onOpenDeeplinkExport?.(target, exportSource)
  }

  const markGatewayGuidanceComplete = () => {
    void Promise.resolve(markGatewayGuidanceOnboardingCompleted()).catch(
      (error) =>
        logger.error(
          "Failed to mark gateway guidance onboarding complete",
          error,
        ),
    )
  }

  const handleImportToManagedSite = async () => {
    const tracker = startProductAnalyticsAction({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ImportManagedSiteSingleToken,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    try {
      const result = await openWithAccount(
        account,
        runtimeKey,
        (channelResult) => {
          showResultToast(channelResult)
          if (channelResult?.success) {
            markGatewayGuidanceComplete()
          }
        },
      )

      if (result.opened || result.deferred) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
        return
      }

      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Skipped)
    } catch (error) {
      tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      })
      showResultToast({
        success: false,
        message: t("messages:errors.operation.failed", {
          error: getErrorMessage(error, t("messages:errors.unknown")),
        }),
      })
    }
  }

  const handleOpenClaudeCodeRouter = () => {
    if (!claudeCodeRouterBaseUrl) {
      showResultToast({
        success: false,
        message: t("exportTools:claudeCodeRouter.messages.configMissing"),
      })
      return
    }
    setIsClaudeCodeRouterOpen(true)
  }

  const renderKiloCodeExportDialog = () => {
    if (!isKiloCodeDialogOpen) return null
    const closeDialog = () => setIsKiloCodeDialogOpen(false)

    return (
      <DeferredDialog isOpen={isKiloCodeDialogOpen} onClose={closeDialog}>
        {serviceCredentialProfile ? (
          <LazyKiloCodeProfileExportDialog
            isOpen={true}
            onClose={closeDialog}
            profile={serviceCredentialProfile}
          />
        ) : (
          <LazyKiloCodeExportDialog
            isOpen={true}
            onClose={closeDialog}
            initialSelectedSiteIds={[account.id]}
            initialSelectedTokenIdsBySite={{
              [account.id]: [getAccountRuntimeKeyExportId(runtimeKey)],
            }}
          />
        )}
      </DeferredDialog>
    )
  }

  const renderClaudeCodeRouterImportDialog = () => {
    if (!isClaudeCodeRouterOpen) return null

    return (
      <ClaudeCodeRouterImportDialog
        isOpen={true}
        onClose={() => setIsClaudeCodeRouterOpen(false)}
        source={exportSource}
        routerBaseUrl={claudeCodeRouterBaseUrl}
        routerApiKey={claudeCodeRouterApiKey}
      />
    )
  }

  if (!actionPolicy.copySecret && !actionPolicy.exportSecret) return null

  return (
    <>
      {renderKiloCodeExportDialog()}
      {isCursorPlusDialogOpen ? (
        <CursorPlusExportDialog
          isOpen={true}
          onClose={() => setIsCursorPlusDialogOpen(false)}
          source={runtimeExportSource}
        />
      ) : null}
      {actionPolicy.exportSecret && kelivoExportInput ? (
        <KelivoExportDialog
          isOpen={true}
          onClose={() => setKelivoExportInput(null)}
          initialValue={kelivoExportInput}
          analyticsContext={{
            featureId: PRODUCT_ANALYTICS_FEATURE_IDS.AccountManagement,
            actionId: kelivoActionId,
            surfaceId:
              PRODUCT_ANALYTICS_SURFACE_IDS.OptionsAccountManagementRowActions,
            entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
          }}
        />
      ) : null}
      {renderClaudeCodeRouterImportDialog()}

      <div className="flex flex-wrap items-center gap-x-1 gap-y-density-1 sm:gap-x-1.5 sm:gap-y-density-1-5">
        {actionPolicy.copySecret ? (
          <IconButton
            aria-label={
              copiedRuntimeKeyId === runtimeKey.id
                ? t("keyManagement:copyKeyDialog.copied")
                : t("keyManagement:copyKeyDialog.copy")
            }
            variant="ghost"
            size="sm"
            onClick={handleCopy}
          >
            {copiedRuntimeKeyId === runtimeKey.id ? (
              <Check className="h-4 w-4 text-success-indicator" />
            ) : (
              <Copy className="h-4 w-4 text-muted-foreground" />
            )}
          </IconButton>
        ) : null}
        {actionPolicy.exportSecret ? (
          <>
            <ManagedSiteImportButton
              managedSiteType={managedSiteType}
              managedSiteLabel={managedSiteLabel}
              onImport={handleImportToManagedSite}
              testId={
                ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogImportToManagedSiteButton
              }
            />
            <ExportActionsMenu
              triggerRef={exportTriggerRef}
              triggerTestId={
                ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogExportMenuButton
              }
              actions={{
                [EXPORT_ACTION_TARGETS.CherryStudio]: {
                  onSelect: handleUseInCherry,
                },
                [EXPORT_ACTION_TARGETS.Kelivo]: {
                  onSelect: handleOpenKelivoExportDialog,
                },
                ...(onOpenDeeplinkExport
                  ? createDeeplinkExportMenuActions({
                      testIds: {
                        [DEEPLINK_EXPORT_TARGETS.CCSwitch]:
                          ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogExportToCCSwitchButton,
                        [DEEPLINK_EXPORT_TARGETS.AiToolbox]:
                          ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogExportToAiToolboxButton,
                      },
                      onSelect: handleOpenDeeplinkExport,
                    })
                  : {}),
                [EXPORT_ACTION_TARGETS.CursorPlus]: {
                  testId:
                    ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogExportToCursorPlusButton,
                  onSelect: () => setIsCursorPlusDialogOpen(true),
                },
                [EXPORT_ACTION_TARGETS.KiloCode]: {
                  onSelect: () => {
                    // The selected menu item disappears; return focus to its trigger.
                    exportTriggerRef.current?.focus()
                    setIsKiloCodeDialogOpen(true)
                  },
                },

                [EXPORT_ACTION_TARGETS.ClaudeCodeRouter]: {
                  onSelect: handleOpenClaudeCodeRouter,
                },
              }}
            />
          </>
        ) : null}
      </div>
    </>
  )
}
