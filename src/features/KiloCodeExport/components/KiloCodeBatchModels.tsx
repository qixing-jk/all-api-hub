import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  Button,
  FormField,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import {
  getKiloModelFetchResult,
  KILO_CODE_PROTOCOL_OPTIONS,
} from "~/features/KiloCodeExport/presentation"
import {
  KILO_CODE_ACCOUNT_MODEL_STATUSES,
  type useKiloCodeAccountModelDiscovery,
} from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import { getKiloCodeV7ProviderNames } from "~/services/integrations/kiloCode/kiloCodeV7Catalog"

/** Keep focus in the same provider row when an action hides its own button. */
function focusField(button: HTMLButtonElement, fieldId: string) {
  button.ownerDocument.getElementById(fieldId)?.focus()
}

/** Review each provider in place, keeping model recovery tied to its own key. */
export function KiloCodeBatchModels({
  discovery,
  isV7,
}: {
  discovery: ReturnType<typeof useKiloCodeAccountModelDiscovery>
  isV7: boolean
}) {
  const { t } = useTranslation(["exportTools", "keyManagement"])
  const [editingSelectionId, setEditingSelectionId] = useState<string | null>(
    null,
  )
  const protocolLabel = t("exportTools:kiloCode.labels.providerProtocol")
  const modelLabel = t("exportTools:kiloCode.labels.modelId")
  const retryLabel = t("exportTools:kiloCode.actions.retryModels")
  return (
    <ul className="divide-y">
      {getKiloCodeV7ProviderNames(discovery.v7Selections).map(
        ({ selection, name: providerName }, index) => {
          const { selectionId, protocol, baseUrl, manualModelId } = selection
          const protocolFieldId = "protocol-" + selectionId
          const modelFieldId = "model-" + selectionId
          const inventory = discovery.getModelInventory(selectionId)
          const loading =
            inventory.status === KILO_CODE_ACCOUNT_MODEL_STATUSES.Loading
          const failed =
            inventory.status === KILO_CODE_ACCOUNT_MODEL_STATUSES.Error
          const modelId =
            (isV7
              ? manualModelId
              : discovery.legacySelections[index]?.legacyModelId) ?? ""
          const modelIds =
            modelId && !inventory.modelIds.includes(modelId)
              ? [...inventory.modelIds, modelId]
              : inventory.modelIds
          const needsModel = !inventory.modelIds.length && !loading
          // SearchableSelect owns the draft, so keep it mounted if discovery finishes mid-edit.
          const editing = editingSelectionId === selectionId
          const showModel =
            !isV7 || !inventory.modelIds.length || !!manualModelId || editing
          const retry = () => void discovery.loadModels(selectionId)
          return (
            <li
              key={selectionId}
              className="grid items-center gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-2 sm:gap-x-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-sm">
                  <strong
                    className={
                      selection.providerName === providerName
                        ? "truncate font-medium"
                        : "font-medium wrap-anywhere"
                    }
                    title={providerName}
                  >
                    {providerName}
                  </strong>
                  {isV7 && (!failed || modelIds.length > 0) && (
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {loading
                        ? t("common:status.loading")
                        : t("keyManagement:keyDetails.modelCount", {
                            count: modelIds.length,
                          })}
                    </span>
                  )}
                </div>
                <p
                  className="truncate text-xs text-muted-foreground"
                  title={baseUrl}
                >
                  {baseUrl}
                </p>
              </div>
              {isV7 && (
                <FormField
                  label={protocolLabel}
                  htmlFor={protocolFieldId}
                  className="min-w-0 gap-y-1"
                  labelClassName="text-xs text-muted-foreground"
                >
                  <Select
                    value={protocol}
                    onValueChange={(value) => {
                      const option = KILO_CODE_PROTOCOL_OPTIONS.find(
                        (item) => item.value === value,
                      )
                      if (option)
                        discovery.selectV7Protocol(selectionId, option.value)
                    }}
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-full"
                      id={protocolFieldId}
                      aria-label={protocolLabel + " " + providerName}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {KILO_CODE_PROTOCOL_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {t(option.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>
              )}
              {showModel && (
                <FormField
                  label={modelLabel}
                  htmlFor={modelFieldId}
                  className={
                    isV7 ? "min-w-0 gap-y-1 sm:col-span-2" : "min-w-0 gap-y-1"
                  }
                  labelClassName="text-xs text-muted-foreground"
                  wrapLabelAction
                  labelAction={
                    (!inventory.modelIds.length || failed) && (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="px-0"
                        aria-label={retryLabel + " " + providerName}
                        disabled={loading}
                        onClick={(event) => {
                          // The retry button becomes disabled and can disappear on success.
                          focusField(
                            event.currentTarget,
                            isV7 ? protocolFieldId : modelFieldId,
                          )
                          retry()
                        }}
                      >
                        {retryLabel}
                      </Button>
                    )
                  }
                  description={
                    needsModel && !modelId
                      ? t("ui:searchableSelect.manualInputHint")
                      : undefined
                  }
                >
                  <SearchableSelect
                    id={modelFieldId}
                    aria-label={modelLabel + " " + providerName}
                    open={editing}
                    onOpenChange={(open) =>
                      setEditingSelectionId(open ? selectionId : null)
                    }
                    value={modelId}
                    options={modelIds.map((value) => ({ label: value, value }))}
                    onChange={(value) =>
                      isV7
                        ? discovery.selectV7ManualModel(selectionId, value)
                        : discovery.selectLegacyModel(selectionId, value)
                    }
                    allowCustomValue
                    loading={loading}
                    fetchResult={getKiloModelFetchResult(inventory, modelId)}
                    onRetryFetch={retry}
                    placeholder={t("exportTools:kiloCode.placeholders.modelId")}
                  />
                  {isV7 && manualModelId && (
                    <Button
                      type="button"
                      variant="link"
                      size="xs"
                      className="justify-self-start px-0"
                      onClick={(event) => {
                        // A successful retry hides the manual picker on removal.
                        focusField(
                          event.currentTarget,
                          inventory.modelIds.length
                            ? protocolFieldId
                            : modelFieldId,
                        )
                        discovery.removeV7ManualModel(selectionId)
                      }}
                    >
                      {t("exportTools:kiloCode.actions.removeManualModel")}
                    </Button>
                  )}
                </FormField>
              )}
            </li>
          )
        },
      )}
    </ul>
  )
}
