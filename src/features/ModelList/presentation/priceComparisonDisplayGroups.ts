import type { TFunction } from "i18next"

import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import {
  getModelBillingMode,
  MODEL_LIST_BILLING_MODES,
} from "~/features/ModelList/pricing/billingModes"
import {
  pricingQuoteUnitLabel,
  pricingRateUnitLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import type { PublishedUnitPrice } from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  QUOTE_UNITS,
} from "~/services/modelPricing/pricingConstants"
import {
  getPriceMeterUnit,
  type QuoteResult,
} from "~/services/modelPricing/pricingPlan"
import { getBillingModeText } from "~/services/models/utils/modelPricing"

const publishedComparisonUnits = new Set<PublishedUnitPrice["unit"]>([
  PRICE_RATE_UNITS.TOKEN,
  PRICE_RATE_UNITS.REQUEST,
  PRICE_RATE_UNITS.IMAGE,
  PRICE_RATE_UNITS.SECOND,
  PRICE_RATE_UNITS.CHARACTER,
  PRICE_RATE_UNITS.PAGE,
  PRICE_RATE_UNITS.MEGAPIXEL,
  PRICE_RATE_UNITS.SEARCH,
  PRICE_RATE_UNITS.SEARCH_UNIT,
])

const PUBLISHED_UNIT_PRICE_DOMAIN = "published-unit-prices"
const UNRECOGNIZED_PUBLISHED_UNIT = "unrecognized"

export interface PriceComparisonDisplayGroup {
  unit?: QuoteResult["unit"]
  quotaAssetLabel?: string
  publishedUnit?: PublishedUnitPrice["unit"]
  hasPublishedUnitPrices?: boolean
  key: string
  modelName: string
  quotaType: number
  comparableItems: CalculatedModelItem[]
  notComparedItems: CalculatedModelItem[]
}

export const MODEL_DISPLAY_ENTRY_KINDS = {
  MODEL: "model",
  PRICE_COMPARISON_GROUP: "price-comparison-group",
} as const

export type ModelDisplayEntry =
  | { kind: typeof MODEL_DISPLAY_ENTRY_KINDS.MODEL; item: CalculatedModelItem }
  | {
      kind: typeof MODEL_DISPLAY_ENTRY_KINDS.PRICE_COMPARISON_GROUP
      group: PriceComparisonDisplayGroup
    }

/** Groups model prices by the same asset, scope, and unit used for ranking. */
export function createPriceComparisonDisplayGroups(
  models: CalculatedModelItem[],
): PriceComparisonDisplayGroup[] {
  const groups = new Map<string, PriceComparisonDisplayGroup>()

  models.forEach((item) => {
    const billingMode = getModelBillingMode(item.model.quota_type)
    const unit =
      item.calculatedPrice.quote?.unit ??
      (item.model.price_metadata?.billing_mode_known === false
        ? QUOTE_UNITS.UNRESOLVED
        : billingMode === MODEL_LIST_BILLING_MODES.TOKEN_BASED
          ? QUOTE_UNITS.MILLION_SELECTED_TOKENS
          : QUOTE_UNITS.REQUEST)
    const publishedPrices = item.calculatedPrice.quote
      ? undefined
      : item.model.publishedUnitPrices
    const hasPublishedUnitPrices = Boolean(publishedPrices?.length)
    const publishedUnit = publishedPrices?.find(
      ({ meter, unit }) =>
        publishedComparisonUnits.has(unit) && getPriceMeterUnit(meter) === unit,
    )?.unit
    const key = JSON.stringify([
      item.comparableModelIdentity.key,
      hasPublishedUnitPrices
        ? [
            PUBLISHED_UNIT_PRICE_DOMAIN,
            publishedUnit ?? UNRECOGNIZED_PUBLISHED_UNIT,
          ]
        : (item.comparisonPriceDomain ?? [billingMode, unit]),
    ])
    const group = groups.get(key) ?? {
      key,
      unit,
      quotaAssetLabel: item.model.quotaPricing?.unit.label,
      ...(hasPublishedUnitPrices
        ? { hasPublishedUnitPrices, publishedUnit }
        : {}),
      modelName: item.comparableModelIdentity.displayName,
      quotaType: item.model.quota_type,
      comparableItems: [],
      notComparedItems: [],
    }

    if (item.isPriceComparable) {
      group.comparableItems.push(item)
    } else {
      group.notComparedItems.push(item)
    }
    groups.set(key, group)
  })

  return Array.from(groups.values())
}

/** Labels comparison groups using their published unit, asset, or quote unit. */
export function getPriceComparisonGroupBillingLabel(
  t: TFunction<"modelList">,
  group: PriceComparisonDisplayGroup,
): string {
  if (group.hasPublishedUnitPrices) {
    if (!group.publishedUnit) return t("scenario.unrecognizedRateUnit")
    if (group.publishedUnit === PRICE_RATE_UNITS.IMAGE)
      return t("scenario.image")
    return pricingRateUnitLabels(t)[group.publishedUnit]
  }
  if (typeof group.quotaAssetLabel === "string") return group.quotaAssetLabel

  switch (group.unit) {
    case QUOTE_UNITS.IMAGE:
      return t("scenario.image")
    case QUOTE_UNITS.UNRESOLVED:
      return t("scenario.sitePricingDescription")
    case QUOTE_UNITS.PAGE:
    case QUOTE_UNITS.MEGAPIXEL:
    case QUOTE_UNITS.VIDEO_SECOND:
    case QUOTE_UNITS.AUDIO_SECOND:
    case QUOTE_UNITS.THOUSAND_CHARACTERS:
    case QUOTE_UNITS.SEARCH_UNIT:
    case QUOTE_UNITS.MILLION_VIDEO_OUTPUT_TOKENS:
      return pricingQuoteUnitLabel(t, group.unit)
    default:
      return getBillingModeText(group.quotaType)
  }
}
