import { useTranslation } from "react-i18next"

import { Alert } from "~/components/ui"
import {
  KILO_CODE_EXPORT_TARGETS,
  type KiloCodeExportTarget,
} from "~/services/integrations/kiloCode/kiloCodeExport"

interface KiloCodeExportGuidanceProps {
  collapsible?: boolean
  target: KiloCodeExportTarget
}

/** Target-aware instructions for using a Kilo Code export. */
export function KiloCodeExportGuidance({
  target,
  collapsible = false,
}: KiloCodeExportGuidanceProps) {
  const { t } = useTranslation("exportTools")
  const instructions =
    target === KILO_CODE_EXPORT_TARGETS.KiloV7
      ? [
          {
            id: "catalog",
            text: t("exportTools:kiloCode.help.kiloV7CatalogInstructions"),
          },
          {
            id: "download",
            text: t("exportTools:kiloCode.help.kiloV7DownloadInstructions"),
          },
          {
            id: "copy",
            text: t("exportTools:kiloCode.help.kiloV7CopyInstructions"),
          },
          {
            id: "api-key-editor",
            text: t("exportTools:kiloCode.help.kiloV7ApiKeyEditorNote"),
          },
        ]
      : [
          {
            id: "single-model",
            text: t("exportTools:kiloCode.help.legacySingleModelInstructions"),
          },
          {
            id: "download",
            text: t("exportTools:kiloCode.help.legacyDownloadInstructions"),
          },
          {
            id: "copy",
            text: t("exportTools:kiloCode.help.legacyCopyInstructions"),
          },
        ]

  const content = (
    <div className="space-y-density-2 text-sm">
      {instructions.map(({ id, text }) => (
        <p key={id}>{text}</p>
      ))}
    </div>
  )
  const title = t("exportTools:kiloCode.help.usageTitle")
  if (collapsible)
    return (
      <details className="text-sm text-muted-foreground">
        <summary className="cursor-pointer py-1 font-medium text-foreground">
          {title}
        </summary>
        {content}
      </details>
    )
  return (
    <Alert variant="primary" title={title}>
      {content}
    </Alert>
  )
}
