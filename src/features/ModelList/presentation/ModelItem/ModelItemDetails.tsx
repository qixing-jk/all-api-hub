import { Tag } from "lucide-react"
import React from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Badge } from "~/components/ui"
import {
  formatGroupLabelFromRatios,
  resolveGroupDisplayName,
  resolveKnownGroupRatio,
} from "~/features/ModelList/groups/groupLabels"
import {
  getUnavailablePriceReasonText,
  resolveUnavailablePriceReason,
} from "~/features/ModelList/presentation/ModelItem/ModelItemPricing"
import { ModelItemTokenPricingDetails } from "~/features/ModelList/presentation/ModelItem/ModelItemTokenPricingDetails"
import { ModelPriceQuote } from "~/features/ModelList/presentation/ModelItem/ModelPriceQuote"
import { ModelPublishedPricing } from "~/features/ModelList/presentation/ModelItem/ModelPublishedPricing"
import type { PriceDisplay } from "~/features/ModelList/presentation/priceDisplay"
import { type ModelPricing } from "~/services/modelList/pricingModel"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import type { PublishedPricing } from "~/services/modelPricing/publishedPricing"
import {
  getEndpointTypesText,
  isTokenBillingType,
  type CalculatedPrice,
} from "~/services/models/utils/modelPricing"

import {
  projectModelDetails,
  visibleModelDetails,
  type ModelDetailOptions,
  type ModelDetails,
} from "../modelDetailProjection"
import { ModelDetailBand } from "./ModelDetailBand"

type ModelItemDetailsProps = {
  sourceLabel?: string
  model: ModelPricing
  calculatedPrice: CalculatedPrice
  publishedSchedule?: PublishedPricing["schedule"]
  calculationSchedule?: PublishedPricing["schedule"]
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  groupRatios: Record<string, number>
  effectiveGroup?: string
  groupTitle?: string
  onGroupClick?: (group: string) => void
} & ({ details: ModelDetails } | ModelDetailOptions)

export const ModelItemDetails: React.FC<ModelItemDetailsProps> = ({
  model,
  calculatedPrice,
  publishedSchedule,
  calculationSchedule,
  exchangeRate,
  priceDisplay,
  groupRatios,
  effectiveGroup,
  groupTitle,
  onGroupClick,
  sourceLabel,
  ...options
}) => {
  const { t } = useTranslation("modelList")
  const details =
    "details" in options
      ? options.details
      : visibleModelDetails(
          projectModelDetails(model, calculatedPrice, options),
        )
  if (!details) return null
  const { groups, endpointTypes, quote, showPricingDetails } = details
  const { usableGroups = [], supportedOnlyGroups = [] } = groups ?? {}
  const unavailableReason = resolveUnavailablePriceReason(
    model,
    calculatedPrice,
    { effectiveGroup, groupRatios },
  )
  const showsPublishedTokenRates =
    calculatedPrice.isComparisonActive === false &&
    !!calculatedPrice.perMillionTokens &&
    !unavailableReason

  return (
    <>
      {quote && (
        <ModelPriceQuote
          quote={quote}
          priceDisplay={priceDisplay}
          exchangeRate={exchangeRate}
          calculationSchedule={calculationSchedule}
          groupRateBasis={calculatedPrice.publishedPricing?.groupRateBasis}
          details
          sourceLabel={sourceLabel}
          effectiveGroup={effectiveGroup}
          groupMultiplier={
            effectiveGroup
              ? resolveKnownGroupRatio(effectiveGroup, groupRatios)
              : undefined
          }
          pricePrecision={model.price_metadata?.precision}
          showSummary={!showsPublishedTokenRates && !!unavailableReason}
        />
      )}
      {showPricingDetails &&
        calculatedPrice.publishedPricing &&
        calculatedPrice.publishedPricing.schedule.length > 0 && (
          <ModelPublishedPricing
            pricing={calculatedPrice.publishedPricing}
            routingInSummary={calculatedPrice.isComparisonActive === false}
            schedule={publishedSchedule}
            details
            sourceLabel={sourceLabel}
            effectiveGroup={effectiveGroup}
            exchangeRate={exchangeRate}
            priceDisplay={priceDisplay}
          />
        )}
      <div className="grid grid-cols-1 gap-x-6 gap-y-density-3 not-first:border-t not-first:border-border-subtle not-first:pt-density-3 empty:hidden @min-[34rem]/disclosure:grid-cols-2">
        {/* 可用分组 */}
        {usableGroups.length > 0 && (
          <ModelDetailBand title={groupTitle ?? t("currentUsableGroups")}>
            <div className="flex flex-wrap gap-x-1.5 gap-y-density-1-5">
              {usableGroups.map((group) => {
                const isCurrentGroup = group === effectiveGroup
                const isClickable = Boolean(onGroupClick) && !isCurrentGroup
                const groupRatio = resolveKnownGroupRatio(group, groupRatios)
                const groupLabel = formatGroupLabelFromRatios(
                  group,
                  groupRatios,
                  model.groupDisplayNames,
                )
                const switchGroupLabel = isClickable
                  ? t("clickSwitchGroup", { group: groupLabel })
                  : undefined
                const groupTooltipText = [
                  groupRatio === undefined
                    ? t("groupRatioUnavailable")
                    : t("groupRatioTooltip", {
                        group: resolveGroupDisplayName(
                          group,
                          model.groupDisplayNames,
                        ),
                        ratio: groupRatio,
                      }),
                  switchGroupLabel,
                ]
                  .filter(Boolean)
                  .join("\n")

                return (
                  <Tooltip
                    key={group}
                    content={groupTooltipText}
                    anchorAsChild={isClickable}
                    className="whitespace-pre-line"
                    wrapperClassName={
                      isClickable ? undefined : "inline-flex justify-start"
                    }
                  >
                    {isClickable ? (
                      <Badge asChild variant="secondary" size="sm">
                        <button
                          type="button"
                          onClick={() => onGroupClick?.(group)}
                          aria-label={switchGroupLabel}
                          className="cursor-pointer transition-opacity hover:opacity-80"
                        >
                          {groupLabel}
                        </button>
                      </Badge>
                    ) : (
                      <Badge
                        variant={isCurrentGroup ? "default" : "secondary"}
                        size="sm"
                      >
                        {isCurrentGroup && <Tag className="h-3 w-3" />}
                        {groupLabel}
                      </Badge>
                    )}
                  </Tooltip>
                )
              })}
            </div>
          </ModelDetailBand>
        )}

        {supportedOnlyGroups.length > 0 && (
          <ModelDetailBand title={t("siteSupportedGroups")}>
            <div className="flex flex-wrap gap-x-1.5 gap-y-density-1-5">
              {supportedOnlyGroups.map((group) => (
                <Badge key={group} variant="secondary" size="sm">
                  {resolveGroupDisplayName(group, model.groupDisplayNames)}
                </Badge>
              ))}
            </div>
          </ModelDetailBand>
        )}

        {/* 可用端点类型 */}
        {endpointTypes && (
          <ModelDetailBand title={t("endpointType")}>
            <div className="text-muted-foreground dark:text-secondary-foreground">
              {getEndpointTypesText(endpointTypes)}
            </div>
          </ModelDetailBand>
        )}

        {/* 详细定价信息（仅按量计费模型） */}
        {showPricingDetails &&
          (!calculatedPrice.publishedPricing ||
            calculatedPrice.isComparisonActive !== false) &&
          (!calculatedPrice.quote || showsPublishedTokenRates) &&
          (unavailableReason ||
            calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN ||
            calculatedPrice.perMillionTokens) &&
          isTokenBillingType(model.quota_type) && (
            <ModelDetailBand
              title={t("detailedPricing")}
              className="col-span-full"
            >
              {unavailableReason ? (
                <div className="text-xs leading-snug text-muted-foreground dark:text-secondary-foreground">
                  {getUnavailablePriceReasonText(t, unavailableReason)}
                </div>
              ) : calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN ||
                calculatedPrice.perMillionTokens ? (
                <ModelItemTokenPricingDetails
                  calculatedPrice={calculatedPrice}
                  priceDisplay={priceDisplay}
                  exchangeRate={exchangeRate}
                />
              ) : null}
            </ModelDetailBand>
          )}
      </div>
    </>
  )
}
