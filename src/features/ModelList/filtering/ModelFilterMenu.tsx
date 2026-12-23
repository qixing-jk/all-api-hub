import { ListFilter } from "lucide-react"
import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { HelpHintIcon } from "~/components/icons/productIcons"
import Tooltip from "~/components/Tooltip"
import {
  Button,
  CompactMultiSelect,
  FormField,
  Label,
  SearchableSelect,
} from "~/components/ui"

import { ControlDisclosure } from "./ControlDisclosure"
import type { ControlPanelProps } from "./ControlPanel.types"
import type { useModelListFilterViewModel } from "./useModelListFilterViewModel"

/** Keep the group and capability hints accessible beside their labels. */
function FilterLabel({ label, hint }: { label: string; hint: string }) {
  return (
    <div className="flex items-center gap-x-1.5 gap-y-density-1-5">
      <Label>{label}</Label>
      <Tooltip content={hint} anchorAsChild>
        <button
          type="button"
          aria-label={hint}
          className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-faint-foreground transition-colors hover:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:outline-none dark:text-muted-foreground dark:hover:text-secondary-foreground"
        >
          <HelpHintIcon className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  )
}

/** Secondary filters use the same selections and handlers as the toolbar chips. */
export function ModelFilterMenu({
  options,
  filters,
  showPricing,
  freeSwitch,
  reset,
}: {
  options: ControlPanelProps
  filters: ReturnType<typeof useModelListFilterViewModel>
  showPricing: boolean
  freeSwitch: ReactNode
  reset: ReactNode
}) {
  const { t } = useTranslation("modelList")
  const { selectedBillingMode, selectedGroups, supportsModelCapabilityFilter } =
    options
  const {
    billingModeOptions,
    handleBillingModeChange,
    showGroupFilter,
    groupFilterLabel,
    groupFilterHint,
    hasPublishedGroups,
    groupOptions,
    handleGroupSelectionChange,
    modelCapabilityHint,
    modelCapabilityOptions,
    handleModelCapabilityChange,
    selectedModelCapabilities,
    selectedVerificationResults,
    verificationResultOptions,
    handleVerificationResultSelectionChange,
  } = filters
  return (
    <ControlDisclosure
      label={t("controlPanelSections.filters")}
      trigger={
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="px-2"
          leftIcon={<ListFilter className="size-4" />}
        >
          {t("controlPanelSections.filters")}
        </Button>
      }
    >
      <div className="grid min-w-0 grid-cols-1 gap-4">
        {options.accountFilters && (
          <div className="space-y-1">
            <Label>{t("accountSummary.title")}</Label>
            {options.accountFilters}
          </div>
        )}
        {freeSwitch}
        {showPricing && (
          <FormField label={t("billingMode")}>
            {({ id }) => (
              <SearchableSelect
                id={id}
                options={billingModeOptions}
                value={selectedBillingMode}
                onChange={handleBillingModeChange}
                placeholder={t("allBillingModes")}
              />
            )}
          </FormField>
        )}

        {showGroupFilter && (
          <div className="space-y-density-2">
            <FilterLabel label={groupFilterLabel} hint={groupFilterHint} />
            <CompactMultiSelect
              aria-label={hasPublishedGroups ? groupFilterLabel : undefined}
              options={groupOptions}
              wrapOptionLabels
              selected={selectedGroups}
              onChange={handleGroupSelectionChange}
              size="default"
              displayMode="summary"
              placeholder={t("allGroups")}
              emptyMessage={t("allGroups")}
            />
          </div>
        )}

        {supportsModelCapabilityFilter && (
          <div className="space-y-density-2">
            <FilterLabel
              label={t("modelCapabilityFilter.label")}
              hint={modelCapabilityHint}
            />
            <CompactMultiSelect
              options={modelCapabilityOptions}
              selected={selectedModelCapabilities}
              onChange={handleModelCapabilityChange}
              size="default"
              displayMode="summary"
              placeholder={t("modelCapabilityFilter.options.all")}
              emptyMessage={t("modelCapabilityFilter.options.all")}
            />
          </div>
        )}

        <FormField label={t("verificationResults.label")}>
          <CompactMultiSelect
            options={verificationResultOptions}
            selected={selectedVerificationResults}
            onChange={handleVerificationResultSelectionChange}
            size="default"
            displayMode="summary"
            placeholder={t("verificationResults.all")}
            emptyMessage={t("verificationResults.none")}
          />
        </FormField>

        {reset}
      </div>
    </ControlDisclosure>
  )
}
