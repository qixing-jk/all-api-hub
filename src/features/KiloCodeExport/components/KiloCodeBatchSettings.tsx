import { useTranslation } from "react-i18next"

import {
  FormField,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import type { useKiloCodeExportActions } from "~/features/KiloCodeExport/hooks/useKiloCodeExportActions"
import { KiloCodeDefaultModelSelect } from "~/features/KiloCodeExport/KiloCodeDefaultModelSelect"
import { KILO_CODE_EXPORT_TEST_IDS } from "~/features/KiloCodeExport/kiloCodeExportTestIds"
import { getKiloModelFetchResult } from "~/features/KiloCodeExport/presentation"
import {
  KILO_CODE_ACCOUNT_MODEL_STATUSES,
  type useKiloCodeAccountModelDiscovery,
} from "~/features/KiloCodeExport/useKiloCodeAccountModelDiscovery"
import {
  KILO_CODE_EXPORT_TARGET_OPTIONS,
  KILO_CODE_EXPORT_TARGETS,
  type KiloCodeExportTarget,
} from "~/services/integrations/kiloCode/kiloCodeExport"

/** Both account keys and saved profiles export one default provider and model. */
export function KiloCodeBatchSettings({
  exportTarget,
  setExportTarget,
  modelDiscovery,
  actions,
  handleRetryModels,
}: {
  exportTarget: KiloCodeExportTarget
  setExportTarget: (target: KiloCodeExportTarget) => void
  modelDiscovery: ReturnType<typeof useKiloCodeAccountModelDiscovery>
  actions: ReturnType<typeof useKiloCodeExportActions>
  handleRetryModels: (selectionId: string) => void
}) {
  const { t } = useTranslation("exportTools")
  const {
    preparedCatalog,
    v7DefaultModel,
    selectV7DefaultModel,
    selectV7DefaultProvider,
    getModelInventory,
  } = modelDiscovery
  const {
    isKiloV7Export,
    legacyFilename,
    profileNames,
    effectiveCurrentApiConfigName,
    setCurrentApiConfigName,
    hasExportableProfiles,
  } = actions
  const defaultProviderOptions =
    preparedCatalog?.providers.map((provider) => ({
      value: provider.selectionId,
      label: provider.providerName,
    })) ?? []
  // A generated host or ordinal is the only way to distinguish duplicate names.
  const hasDisambiguatedNames = defaultProviderOptions.some(
    (option, index) =>
      option.label !== modelDiscovery.v7Selections[index]?.providerName,
  )
  const selectedDefaultProvider = preparedCatalog?.providers.find(
    (provider) => provider.selectionId === v7DefaultModel?.selectionId,
  )
  const selectedDefaultInventory = selectedDefaultProvider
    ? getModelInventory(selectedDefaultProvider.selectionId)
    : null
  return (
    <>
      <FormField
        label={t("exportTools:kiloCode.labels.exportTarget")}
        htmlFor="kilo-code-account-export-target"
      >
        <Select
          value={exportTarget}
          onValueChange={(value) => {
            const target = KILO_CODE_EXPORT_TARGET_OPTIONS.find(
              (candidate) => candidate === value,
            )
            if (target) {
              setExportTarget(target)
            }
          }}
        >
          <SelectTrigger id="kilo-code-account-export-target">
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

      {isKiloV7Export && (
        <div className="grid gap-x-3 gap-y-density-3 sm:grid-cols-2">
          <FormField
            label={t("exportTools:kiloCode.labels.defaultProvider")}
            htmlFor="kilo-code-account-default-provider"
          >
            <SearchableSelect
              id="kilo-code-account-default-provider"
              aria-label={t("exportTools:kiloCode.labels.defaultProvider")}
              data-testid={KILO_CODE_EXPORT_TEST_IDS.defaultProvider}
              value={v7DefaultModel?.selectionId ?? ""}
              options={defaultProviderOptions}
              className={
                hasDisambiguatedNames
                  ? "[&>span]:wrap-anywhere [&>span]:whitespace-normal"
                  : undefined
              }
              listClassName={
                hasDisambiguatedNames
                  ? "[&_[data-slot=command-item]>span]:whitespace-normal [&_[data-slot=command-item]>span]:wrap-anywhere"
                  : undefined
              }
              onChange={(selectionId) => {
                selectV7DefaultProvider(selectionId)
              }}
              placeholder={t("exportTools:kiloCode.labels.defaultProvider")}
              disabled={!preparedCatalog}
            />
          </FormField>

          <FormField label={t("exportTools:kiloCode.labels.defaultModel")}>
            <KiloCodeDefaultModelSelect
              aria-label={t("exportTools:kiloCode.labels.defaultModel")}
              value={v7DefaultModel?.modelId ?? ""}
              modelIds={selectedDefaultProvider?.modelIds ?? []}
              loading={
                selectedDefaultInventory?.status ===
                KILO_CODE_ACCOUNT_MODEL_STATUSES.Loading
              }
              onRetryFetch={
                selectedDefaultProvider
                  ? () => handleRetryModels(selectedDefaultProvider.selectionId)
                  : undefined
              }
              fetchResult={getKiloModelFetchResult(
                selectedDefaultInventory,
                v7DefaultModel?.modelId,
              )}
              onChange={(modelId) => {
                selectV7DefaultModel(modelId)
              }}
              placeholder={t("exportTools:kiloCode.placeholders.modelId")}
              allowCustomValue
              disabled={!selectedDefaultProvider}
            />
          </FormField>
        </div>
      )}

      {!isKiloV7Export && (
        <FormField
          label={t("exportTools:kiloCode.labels.currentApiConfigName")}
          description={t(
            "exportTools:kiloCode.descriptions.currentApiConfigName",
            {
              filename: legacyFilename,
            },
          )}
        >
          <Select
            value={effectiveCurrentApiConfigName}
            onValueChange={setCurrentApiConfigName}
            disabled={!hasExportableProfiles}
          >
            <SelectTrigger className="min-w-0">
              <SelectValue
                placeholder={t(
                  "exportTools:kiloCode.placeholders.currentApiConfigName",
                )}
              />
            </SelectTrigger>
            <SelectContent>
              {profileNames.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}
    </>
  )
}
