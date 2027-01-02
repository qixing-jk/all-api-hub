import type { TFunction } from "i18next"
import { ChevronDown, Copy } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import { SelectionDockAction } from "~/components/SelectionDock"
import { Button } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"
import { modelOfferSourceLabel } from "~/features/ModelList/catalog/sourceLabels"
import { showModelListSuccess } from "~/features/ModelList/notifications"
import { hasModelAccountActions } from "~/features/ModelList/presentation/modelListItems"
import toast from "~/lib/notify"
import { PRODUCT_ANALYTICS_ACTION_IDS } from "~/services/productAnalytics/contracts"

import type { ControlPanelProps } from "./ControlPanel.types"

type Rows = ControlPanelProps["filteredModels"]

const COPY_FORMATS = {
  Comma: "comma",
  Lines: "lines",
  Account: "account",
  Json: "json",
  Raw: "raw",
} as const
type Format = (typeof COPY_FORMATS)[keyof typeof COPY_FORMATS]

/** Keep comparison groups distinct even when multiple offers share a model. */
export function getModelActionSourceName(
  t: TFunction<"modelList">,
  row: Rows[number],
  group = row.comparisonGroup,
) {
  return [
    row.source &&
      modelOfferSourceLabel(t, row.source, row.sourceIdentity, true).label,
    group,
  ]
    .filter(Boolean)
    .join(" · ")
}

/** Offer individual testing only when every affected card exposes that action. */
export function getModelActionUnavailableReason(
  t: TFunction<"modelList">,
  rows: Rows,
) {
  return rows.every(
    ({ source, sourceIdentity }) =>
      source?.capabilities?.supportsCredentialVerification &&
      hasModelAccountActions(source, sourceIdentity),
  )
    ? t("tools.unsupported")
    : t("tools.switchSource")
}

/** Format visible or explicitly selected quotes in stable display order. */
function formatModelNames(
  t: TFunction<"modelList">,
  rows: Rows,
  format: Format,
) {
  const names = rows.map((row) => row.model.model_name)
  const unique = [...new Set(names)]
  if (format === COPY_FORMATS.Account)
    return rows
      .map((row) =>
        [getModelActionSourceName(t, row), row.model.model_name]
          .filter(Boolean)
          .join(" / "),
      )
      .join("\n")
  if (format === COPY_FORMATS.Json) return JSON.stringify(unique)
  if (format === COPY_FORMATS.Raw) return names.join(",")
  return unique.join(format === COPY_FORMATS.Lines ? "\n" : ",")
}

/** Both entry points use the same one-click default and explicit variants. */
export function CopyModelNames({
  models,
  compact = false,
  mobile = false,
}: {
  models: Rows
  compact?: boolean
  mobile?: boolean
}) {
  const { t } = useTranslation(["modelList"])
  const [open, setOpen] = useState(false)
  const copy = async (format: Format = COPY_FORMATS.Comma) => {
    setOpen(false)

    try {
      await navigator.clipboard.writeText(formatModelNames(t, models, format))
      showModelListSuccess(t("messages.modelNamesCopied"))
    } catch {
      toast.error(t("common:feedback.copyFailed"))
    }
  }
  const formats: Record<Format, string> = {
    [COPY_FORMATS.Comma]: t("tools.comma"),
    [COPY_FORMATS.Lines]: t("tools.lines"),
    [COPY_FORMATS.Account]: t("tools.account"),
    [COPY_FORMATS.Json]: t("tools.json"),
    [COPY_FORMATS.Raw]: t("tools.raw"),
  }
  return (
    <div className="flex items-center">
      {compact ? (
        <SelectionDockAction
          aria-label={t("copyAllNames")}
          disabled={!models.length}
          onClick={() => void copy()}
        >
          <Copy className="size-4" />
        </SelectionDockAction>
      ) : (
        <Button
          variant="outline"
          size="sm"
          disabled={!models.length}
          className="rounded-r-none max-sm:px-2"
          aria-label={t("copyAllNames")}
          onClick={() => void copy()}
          leftIcon={<Copy className="size-4" />}
          analyticsAction={PRODUCT_ANALYTICS_ACTION_IDS.CopyVisibleModelNames}
        >
          {mobile ? t("tools.shortCopy") : t("copyAllNames")}
        </Button>
      )}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant={compact ? "ghost" : "outline"}
            disabled={!models.length}
            className="rounded-l-none px-1"
            aria-label={t("tools.format")}
          >
            <ChevronDown className="size-4" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          side={compact ? "top" : "bottom"}
          className="flex w-fit max-w-[90vw] flex-col items-stretch p-1"
        >
          {Object.values(COPY_FORMATS).map((id) => (
            <Button
              key={id}
              variant="ghost"
              size="sm"
              className="justify-start"
              onClick={() => void copy(id)}
            >
              {formats[id]}
            </Button>
          ))}
        </PopoverContent>
      </Popover>
    </div>
  )
}
