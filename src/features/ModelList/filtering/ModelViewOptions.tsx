import { Copy, FlaskConical, SlidersHorizontal } from "lucide-react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Button, Label, Switch } from "~/components/ui"
import { InlineMessage } from "~/components/ui/InlineMessage"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select"
import { CURRENCY_DISPLAY_MODES, isSupportedCurrency } from "~/constants/money"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"

import { MODEL_LIST_GROUP_SEMANTICS } from "../catalog/modelManagementSources"
import { resolvePriceCurrencies } from "../presentation/priceDisplay"
import { MODEL_LIST_TEST_IDS } from "../testIds"
import type { ControlPanelProps } from "./ControlPanel.types"
import { isModelListPriceSortMode } from "./sortModes"

/** Display preferences and actions on the current filtered set. */
export function ModelViewOptions({
  options,
  showCurrencyControls,
  isAllAccountsSource,
  groupExpansion,
  handleCopyModelNames,
  onCompareRoutes,
  onBatchVerifyModels,
}: {
  options: ControlPanelProps
  showCurrencyControls: boolean
  isAllAccountsSource: boolean
  groupExpansion?: { label: string; hint: string }
  handleCopyModelNames: () => void
  onCompareRoutes?: () => void
  onBatchVerifyModels?: () => void
}) {
  const { t } = useTranslation(["modelList", "settings"])
  const {
    selectedSource,
    setExpandGroups,
    expandGroups = false,
    setShowUnavailableModels,
    showUnavailableModels = false,
    currencyDisplay,
    setCurrencyDisplay,
    showConvertedPrice = true,
    setShowConvertedPrice = () => {},
    showEndpointTypes,
    setShowEndpointTypes,
    sortMode,
    filteredModels,
  } = options
  return (
    <ProductAnalyticsScope
      entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
      featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
      surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListControlPanel}
    >
      <div className="space-y-3">
        <fieldset className="w-full min-w-0">
          <legend className="sr-only">{t("displayOptions")}</legend>
          <div className="flex flex-col items-start gap-3 text-sm">
            {groupExpansion && setExpandGroups && (
              <Tooltip content={groupExpansion.hint}>
                <label className="flex cursor-pointer items-center space-x-2">
                  <Switch
                    checked={expandGroups}
                    onChange={setExpandGroups}
                    size="sm"
                    aria-label={groupExpansion.label}
                  />
                  <Label className="cursor-pointer">
                    {groupExpansion.label}
                  </Label>
                </label>
              </Tooltip>
            )}
            {setShowUnavailableModels &&
              selectedSource?.groupSemantics ===
                MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY && (
                <Tooltip content={t("unavailableModelsHint")}>
                  <label className="flex cursor-pointer items-center space-x-2">
                    <Switch
                      checked={showUnavailableModels}
                      onChange={setShowUnavailableModels}
                      aria-label={t("showUnavailableModels")}
                      size="sm"
                    />
                    <Label className="cursor-pointer">
                      {t("showUnavailableModels")}
                    </Label>
                  </label>
                </Tooltip>
              )}
            {showCurrencyControls && (
              <>
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">
                    {t("priceCurrency")}
                  </span>
                  <Select
                    value={currencyDisplay}
                    onValueChange={(value) => {
                      if (
                        value === CURRENCY_DISPLAY_MODES.Original ||
                        isSupportedCurrency(value)
                      )
                        setCurrencyDisplay(value)
                    }}
                  >
                    <SelectTrigger
                      size="sm"
                      className="w-fit"
                      aria-label={t("priceCurrency")}
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={CURRENCY_DISPLAY_MODES.Original}>
                        {t("originalCurrency")}
                      </SelectItem>
                      <SelectItem value={CURRENCY_DISPLAY_MODES.USD}>
                        {t("settings:display.usd")}
                      </SelectItem>
                      <SelectItem value={CURRENCY_DISPLAY_MODES.CNY}>
                        {t("settings:display.cny")}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <Tooltip content={t("showConvertedPriceHint")}>
                  <label className="flex cursor-pointer items-center gap-2">
                    <Switch
                      checked={showConvertedPrice}
                      onChange={setShowConvertedPrice}
                      size="sm"
                      aria-label={t("showConvertedPrice")}
                    />
                    <span>{t("showConvertedPrice")}</span>
                  </label>
                </Tooltip>
              </>
            )}
            <Tooltip content={t("endpointTypesHint")}>
              <label className="flex cursor-pointer items-center space-x-2">
                <Switch
                  checked={showEndpointTypes}
                  onChange={setShowEndpointTypes}
                  size="sm"
                />
                <Label className="cursor-pointer">{t("endpointTypes")}</Label>
              </label>
            </Tooltip>
          </div>
          {showCurrencyControls &&
            (isModelListPriceSortMode(sortMode) ||
              (isAllAccountsSource &&
                currencyDisplay === CURRENCY_DISPLAY_MODES.Original &&
                filteredModels.some(
                  (row) => row.isLowestPrice && !row.model.quotaPricing,
                ))) && (
              <InlineMessage role="note" size="sm" className="mt-density-2">
                {t("comparison.currency", {
                  currency:
                    resolvePriceCurrencies(currencyDisplay).comparisonCurrency,
                })}
              </InlineMessage>
            )}
        </fieldset>

        <fieldset className="w-full min-w-0 border-t pt-3">
          <legend className="sr-only">
            {t("controlPanelSections.actions")}
          </legend>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-density-2 [@container(min-width:50rem)]:justify-end">
            {onCompareRoutes && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onCompareRoutes}
                leftIcon={<SlidersHorizontal className="size-4" />}
              >
                {t("comparison.currentAccount")}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleCopyModelNames}
              leftIcon={<Copy className="h-4 w-4" />}
              analyticsAction={
                PRODUCT_ANALYTICS_ACTION_IDS.CopyVisibleModelNames
              }
            >
              {t("copyAllNames")}
            </Button>

            {onBatchVerifyModels ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={onBatchVerifyModels}
                disabled={filteredModels.length === 0}
                data-testid={MODEL_LIST_TEST_IDS.batchVerifyButton}
                leftIcon={<FlaskConical className="h-4 w-4" />}
                analyticsAction={
                  PRODUCT_ANALYTICS_ACTION_IDS.OpenBatchModelVerifyDialog
                }
              >
                {t("batchVerify.actions.open")}
              </Button>
            ) : null}
          </div>
        </fieldset>
      </div>
    </ProductAnalyticsScope>
  )
}
