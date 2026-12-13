import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { KiloCodeIcon } from "~/components/icons/KiloCodeIcon"
import { ActionGroup, Button, InlineMessage, Modal } from "~/components/ui"
import { KiloCodeBatchSettings } from "~/features/KiloCodeExport/components/KiloCodeBatchSettings"
import { useKiloCodeExportActions } from "~/features/KiloCodeExport/hooks/useKiloCodeExportActions"
import type { KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { KiloCodeExportGuidance } from "~/features/KiloCodeExport/KiloCodeExportGuidance"
import { useKiloCodeAccountModelDiscovery } from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import { createProfileCredentialExportSource } from "~/services/apiCredentialProfiles/credentialExport"
import {
  KILO_CODE_EXPORT_TARGETS,
  type KiloCodeExportTarget,
} from "~/services/integrations/kiloCode/kiloCodeExport"
import { PRODUCT_ANALYTICS_ENTRYPOINTS } from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"

import { KiloCodeBatchProfileModels } from "./KiloCodeBatchProfileModels"

/** Use the same catalog, default selection and file policy as account-key batches. */
export function KiloCodeBatchProfileExportDialog({
  profiles,
  getDisplayName,
  isPopup,
  onClose,
}: {
  profiles: ApiCredentialProfile[]
  getDisplayName: (profile: ApiCredentialProfile) => string
  isPopup: boolean
  onClose: () => void
}) {
  const { t } = useTranslation(["exportTools", "common"])
  const [exportTarget, setExportTarget] = useState<KiloCodeExportTarget>(
    KILO_CODE_EXPORT_TARGETS.KiloV7,
  )
  const selections = useMemo<KiloCodeAccountExportSelection[]>(
    () =>
      profiles.map((profile) => {
        const displayName = getDisplayName(profile)
        return {
          selectionId: "profile:" + profile.id,
          credential: createProfileCredentialExportSource(profile),
          sourceSnapshots: [profile],
          providerName: displayName,
          legacySiteName: displayName,
          runtimeKey: {
            accountId: profile.id,
            siteName: profile.name,
            baseUrl: profile.baseUrl,
            tokenId: 0,
            tokenName: t("common:labels.apiKey"),
            tokenKey: profile.apiKey,
            requestHeaders: profile.requestHeaders,
          },
        }
      }),
    [profiles, getDisplayName, t],
  )
  const modelDiscovery = useKiloCodeAccountModelDiscovery({
    isOpen: true,
    selections,
  })
  const actions = useKiloCodeExportActions({
    isOpen: true,
    onClose,
    exportTarget,
    accountExportSelections: selections,
    selectedSiteIds: profiles.map((p) => p.id),
    modelDiscovery,
    profileEntrypoint: isPopup
      ? PRODUCT_ANALYTICS_ENTRYPOINTS.Popup
      : PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  })
  const { isKiloV7Export, canExport, isExporting } = actions
  return (
    <Modal
      title={t("exportTools:kiloCode.title")}
      restoreDeferredFocus
      isOpen
      onClose={actions.invalidateAndClose}
      size="lg"
      header={
        <div className="flex items-center gap-2 pr-8 text-base font-semibold">
          <KiloCodeIcon />
          {t("exportTools:kiloCode.title")}
          <span className="text-sm font-normal text-muted-foreground">
            ({profiles.length})
          </span>
        </div>
      }
      footer={
        <div className="space-y-2">
          {modelDiscovery.invalidSelection && (
            <InlineMessage tone="destructive">
              {t("exportTools:kiloCode.messages.invalidProfile")}
            </InlineMessage>
          )}
          {actions.isDownloadTooLarge ? (
            <InlineMessage tone="warning">
              {t("exportTools:kiloCode.messages.settingsFileTooLargeMultiple")}
            </InlineMessage>
          ) : (
            <InlineMessage tone="warning" size="sm">
              {t("exportTools:kiloCode.warning.description")}
            </InlineMessage>
          )}
          <ActionGroup>
            <Button
              type="button"
              className="hidden sm:inline-flex"
              variant="ghost"
              onClick={actions.invalidateAndClose}
            >
              {t("common:actions.cancel")}
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              variant="secondary"
              onClick={actions.handleCopyApiConfigs}
              disabled={!canExport || isExporting}
            >
              {isKiloV7Export
                ? t("exportTools:kiloCode.actions.copyKiloV7Provider")
                : t("exportTools:kiloCode.actions.copyLegacyApiConfigs")}
            </Button>
            <Button
              type="button"
              className="w-full sm:w-auto"
              onClick={actions.handleDownloadSettings}
              disabled={!canExport || isExporting}
            >
              {isKiloV7Export
                ? t("exportTools:kiloCode.actions.downloadKiloV7Settings")
                : t("exportTools:kiloCode.actions.downloadLegacySettings")}
            </Button>
          </ActionGroup>
        </div>
      }
    >
      <KiloCodeBatchSettings
        exportTarget={exportTarget}
        setExportTarget={setExportTarget}
        modelDiscovery={modelDiscovery}
        actions={actions}
        handleRetryModels={(id) => void modelDiscovery.loadModels(id)}
      />
      <KiloCodeBatchProfileModels
        discovery={modelDiscovery}
        isV7={isKiloV7Export}
      />
      <KiloCodeExportGuidance target={exportTarget} collapsible />
    </Modal>
  )
}
