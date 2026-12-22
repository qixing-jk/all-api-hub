import { useState } from "react"
import { useTranslation } from "react-i18next"

import { KiloCodeIcon } from "~/components/icons/KiloCodeIcon"
import { ActionGroup, Button, InlineMessage, Modal } from "~/components/ui"
import { KiloCodeBatchSettings } from "~/features/KiloCodeExport/components/KiloCodeBatchSettings"
import { useKiloCodeExportActions } from "~/features/KiloCodeExport/hooks/useKiloCodeExportActions"
import type { KiloCodeAccountExportSelection } from "~/features/KiloCodeExport/kiloCodeAccountExport"
import { KiloCodeExportGuidance } from "~/features/KiloCodeExport/KiloCodeExportGuidance"
import { useKiloCodeAccountModelDiscovery } from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import {
  KILO_CODE_EXPORT_TARGETS,
  type KiloCodeExportTarget,
} from "~/services/integrations/kiloCode/kiloCodeExport"

import { KiloCodeBatchModels } from "./components/KiloCodeBatchModels"

/** Review a fixed list selection without reloading or expanding its credential inventory. */
export function KiloCodeBatchExportDialog({
  selections,
  profileEntrypoint,
  onClose,
}: {
  selections: KiloCodeAccountExportSelection[]
  profileEntrypoint?: Parameters<
    typeof useKiloCodeExportActions
  >[0]["profileEntrypoint"]
  onClose: () => void
}) {
  const { t } = useTranslation(["exportTools", "common"])
  const [exportTarget, setExportTarget] = useState<KiloCodeExportTarget>(
    KILO_CODE_EXPORT_TARGETS.KiloV7,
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
    modelDiscovery,
    selectedSiteIds: Array.from(
      new Set(selections.map(({ runtimeKey }) => runtimeKey.accountId)),
    ),
    profileEntrypoint,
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
            ({selections.length})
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
      <KiloCodeBatchModels discovery={modelDiscovery} isV7={isKiloV7Export} />
      <KiloCodeExportGuidance target={exportTarget} collapsible />
    </Modal>
  )
}
