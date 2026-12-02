import type { CalculatedModelItem } from "~/features/ModelList/presentation/modelListItems"
import {
  getModelBillingMode,
  MODEL_LIST_BILLING_MODES,
} from "~/features/ModelList/pricing/billingModes"
import { QUOTE_UNITS } from "~/services/modelPricing/pricingConstants"

export interface PriceComparisonDisplayGroup {
  unit?: string
  quotaAssetLabel?: string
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
    const key = JSON.stringify([
      item.comparableModelIdentity.key,
      item.comparisonPriceDomain ?? [billingMode, unit],
    ])
    const group = groups.get(key) ?? {
      key,
      unit,
      quotaAssetLabel: item.model.quotaPricing?.unit.label,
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
