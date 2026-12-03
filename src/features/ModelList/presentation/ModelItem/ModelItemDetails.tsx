import { DollarSign, Server, Tag } from "lucide-react"
import React from "react"
import { useTranslation } from "react-i18next"

import Tooltip from "~/components/Tooltip"
import { Badge } from "~/components/ui"
import {
  MODEL_GROUP_ACCESS_STATES,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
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
import { type ModelPricing } from "~/services/modelList/pricingModel"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import {
  getEndpointTypesText,
  isTokenBillingType,
  type CalculatedPrice,
} from "~/services/models/utils/modelPricing"

interface ModelItemDetailsProps {
  sourceLabel?: string
  model: ModelPricing
  calculatedPrice: CalculatedPrice
  exchangeRate: number
  showEndpointTypes: boolean
  groupRatios: Record<string, number>
  groupContext: ModelGroupContext
  effectiveGroup?: string
  showGroupDetails: boolean
  showPricingDetails: boolean
  onGroupClick?: (group: string) => void
}

export const ModelItemDetails: React.FC<ModelItemDetailsProps> = ({
  model,
  calculatedPrice,
  exchangeRate,
  showEndpointTypes,
  groupRatios,
  groupContext,
  effectiveGroup,
  showGroupDetails,
  showPricingDetails,
  onGroupClick,
  sourceLabel,
}) => {
  const { t } = useTranslation("modelList")
  const hasGroupSemantics =
    groupContext.accessState !== MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE
  const shouldShowGroupDetails = showGroupDetails && hasGroupSemantics
  const shouldShowEndpointTypes =
    showEndpointTypes &&
    model.supported_endpoint_types?.some((endpoint) => endpoint.trim())

  if (
    !shouldShowGroupDetails &&
    !shouldShowEndpointTypes &&
    !showPricingDetails
  ) {
    return null
  }

  const usableGroupSet = new Set(groupContext.usableGroups)
  const supportedOnlyGroups = groupContext.supportedGroups.filter(
    (group) => !usableGroupSet.has(group),
  )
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
      {showPricingDetails &&
        calculatedPrice.quote &&
        calculatedPrice.isComparisonActive !== false && (
          <ModelPriceQuote
            quote={calculatedPrice.quote}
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
        calculatedPrice.isComparisonActive === false &&
        calculatedPrice.publishedPricing &&
        !calculatedPrice.publishedPricing.schedule.some(
          (rule) => rule.conditions.length > 0,
        ) && (
          <ModelPublishedPricing
            pricing={calculatedPrice.publishedPricing}
            details
            sourceLabel={sourceLabel}
            effectiveGroup={effectiveGroup}
          />
        )}
      <div className="grid grid-cols-1 gap-x-4 gap-y-density-4 text-sm md:grid-cols-2">
        {/* 可用分组 */}
        {shouldShowGroupDetails && groupContext.usableGroups.length > 0 && (
          <div>
            <div className="mb-density-2 flex items-center space-x-2">
              <Tag className="h-4 w-4 text-faint-foreground dark:text-muted-foreground" />
              <span className="font-medium text-secondary-foreground">
                {t("currentUsableGroups")}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-1.5 gap-y-density-1-5">
              {groupContext.usableGroups.map((group) => {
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
          </div>
        )}

        {shouldShowGroupDetails && supportedOnlyGroups.length > 0 && (
          <div>
            <div className="mb-density-2 flex items-center space-x-2">
              <Tag className="h-4 w-4 text-faint-foreground dark:text-muted-foreground" />
              <span className="font-medium text-secondary-foreground">
                {t("siteSupportedGroups")}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-1.5 gap-y-density-1-5">
              {supportedOnlyGroups.map((group) => (
                <Badge key={group} variant="secondary" size="sm">
                  {resolveGroupDisplayName(group, model.groupDisplayNames)}
                </Badge>
              ))}
            </div>
          </div>
        )}

        {/* 可用端点类型 */}
        {shouldShowEndpointTypes && (
          <div>
            <div className="mb-density-2 flex items-center space-x-2">
              <Server className="h-4 w-4 text-faint-foreground dark:text-muted-foreground" />
              <span className="font-medium text-secondary-foreground">
                {t("endpointType")}
              </span>
            </div>
            <div className="text-muted-foreground dark:text-secondary-foreground">
              {getEndpointTypesText(model.supported_endpoint_types)}
            </div>
          </div>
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
            <div className="md:col-span-2">
              <div className="mb-density-2 flex items-center space-x-2">
                <DollarSign className="h-4 w-4 text-faint-foreground dark:text-muted-foreground" />
                <span className="font-medium text-secondary-foreground">
                  {t("detailedPricing")}
                </span>
              </div>
              {unavailableReason ? (
                <div className="text-xs leading-snug text-muted-foreground dark:text-secondary-foreground">
                  {getUnavailablePriceReasonText(t, unavailableReason)}
                </div>
              ) : calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN ||
                calculatedPrice.perMillionTokens ? (
                <ModelItemTokenPricingDetails
                  calculatedPrice={calculatedPrice}
                  exchangeRate={exchangeRate}
                />
              ) : null}
            </div>
          )}
      </div>
    </>
  )
}
