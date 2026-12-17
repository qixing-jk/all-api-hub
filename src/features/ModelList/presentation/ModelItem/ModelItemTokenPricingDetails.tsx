import { useTranslation } from "react-i18next"

import { CURRENCIES } from "~/constants/money"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import { pricingRateItemLabels } from "~/features/ModelList/pricing/pricingScenarioOptions"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
import { FLAT_TOKEN_METERS } from "~/services/modelPricing/pricingPlan"
import {
  formatPrice,
  projectTokenPrices,
  type CalculatedPrice,
} from "~/services/models/utils/modelPricing"

import { ModelRate, ModelRateGrid } from "./ModelQuoteLayout"

/** Shows the available flat token prices in the selected currency. */
export function ModelItemTokenPricingDetails({
  calculatedPrice,
  exchangeRate,
  priceDisplay = {},
}: {
  calculatedPrice: CalculatedPrice
  exchangeRate?: number
  priceDisplay?: PriceDisplay
}) {
  const { t } = useTranslation("modelList")
  const projected = calculatedPrice.perMillionTokens
    ? projectTokenPrices(calculatedPrice.perMillionTokens)
    : undefined
  const prices =
    projected?.prices ??
    (calculatedPrice.kind === CALCULATED_PRICE_KINDS.TOKEN
      ? calculatedPrice.usdPerMillionTokens
      : {})
  const sourceCurrency = projected?.currency ?? CURRENCIES.USD
  const format = (amount: number) => {
    const projection = projectPrice(
      { amount, currency: sourceCurrency },
      priceDisplay,
      exchangeRate,
    )
    const { value, secondary } = formatProjectedPrice(
      t,
      projection,
      formatPrice,
    )
    return (
      <>
        <div className="font-medium text-foreground">
          {projection.main.currency}: {value}
        </div>
        {secondary && <div className="text-muted-foreground">{secondary}</div>}
      </>
    )
  }
  const labels: Partial<Record<keyof typeof prices, string>> = {
    input: t("input1MTokens"),
    output: t("output1MTokens"),
    cacheRead: t("cacheRead1MTokens"),
    cacheWrite: t("cacheWrite1MTokens"),
  }
  const meterLabels = pricingRateItemLabels(t)
  const details = FLAT_TOKEN_METERS.flatMap((key) => {
    const amount = prices[key]
    // Keep the four existing unknown-price placeholders. Only show duration
    // variants when explicitly supplied.
    if (amount === undefined && !labels[key]) return []
    return [{ key, amount, label: labels[key] ?? meterLabels[key] + " /M" }]
  })

  return (
    <ModelRateGrid>
      {details.map((price) => (
        <ModelRate key={price.key} label={price.label}>
          {price.amount === undefined ? (
            <div className="text-muted-foreground">
              {t("ui:billing.notProvided")}
            </div>
          ) : (
            format(price.amount)
          )}
        </ModelRate>
      ))}
    </ModelRateGrid>
  )
}
