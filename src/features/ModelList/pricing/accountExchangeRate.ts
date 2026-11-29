import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import type { ModelPriceMetadata } from "~/services/modelList/pricingModel"
import type { DisplaySiteData } from "~/types"

/** Uses catalog display conversion when reported, otherwise the account rate. */
export function resolveKnownAccountExchangeRate(
  account?: DisplaySiteData,
  metadata?: Pick<ModelPriceMetadata, "usd_to_cny_rate">,
): number | undefined {
  const providerRate = metadata?.usd_to_cny_rate
  if (
    providerRate !== undefined &&
    Number.isFinite(providerRate) &&
    providerRate > 0
  )
    return providerRate
  const rate = account?.exchangeRate
  return rate !== undefined && Number.isFinite(rate) && rate > 0
    ? rate
    : undefined
}

/** Resolves the CNY-per-USD rate for display, with the UI fallback. */
export function resolveAccountExchangeRate(
  account?: DisplaySiteData,
  metadata?: Pick<ModelPriceMetadata, "usd_to_cny_rate">,
): number {
  return (
    resolveKnownAccountExchangeRate(account, metadata) ??
    DEFAULT_USD_TO_CNY_RATE
  )
}
