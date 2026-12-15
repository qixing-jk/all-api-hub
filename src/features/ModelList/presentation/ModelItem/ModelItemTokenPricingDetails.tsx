import { useTranslation } from "react-i18next"

import { CURRENCIES } from "~/constants/money"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import { CALCULATED_PRICE_KINDS } from "~/services/modelPricing/pricingConstants"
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
  const details = [
    { key: "input", label: t("input1MTokens"), amount: prices.input },
    { key: "output", label: t("output1MTokens"), amount: prices.output },
    {
      key: "cache-read",
      label: t("cacheRead1MTokens"),
      amount: prices.cacheRead,
    },
    {
      key: "cache-write",
      label: t("cacheWrite1MTokens"),
      amount: prices.cacheWrite,
    },
  ]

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
