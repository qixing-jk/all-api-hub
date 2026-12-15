import { useTranslation } from "react-i18next"

import { CURRENCY_SYMBOLS } from "~/constants/money"
import { PriceRateView } from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import {
  compactPricingRateUnitLabels,
  getPriceRateTextClass,
  pricingRateItemLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  divideDecimal,
  multiplyDecimal,
  parseDecimal,
} from "~/services/amounts/decimal"
import type { PublishedUnitPrice } from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import { getPriceMeterUnit } from "~/services/modelPricing/pricingPlan"
import { formatQuotaAmount } from "~/services/quotaAssets/quotaAsset"
import type { CurrencyType } from "~/types"
import { formatExactDecimal } from "~/utils/core/decimalFormatting"

/** Split a positive finite number into its scientific significand and exponent. */
function getScientificParts(value: number) {
  const [significand, exponent] = value.toExponential().split("e")
  return [Number(significand), Number(exponent)] as const
}

/** Format a positive rate without materializing a quotient that could underflow. */
function formatScientificRate(
  amount: number,
  per: number,
  unitScale: number,
  conversionRate: number,
) {
  const amountParts = getScientificParts(amount)
  const perParts = getScientificParts(per)
  const conversionParts = getScientificParts(conversionRate)
  const coefficient =
    (amountParts[0] / perParts[0]) * unitScale * conversionParts[0]
  const formattedCoefficient = coefficient.toExponential(2)
  const exponentSeparator = formattedCoefficient.indexOf("e")
  const significand = formattedCoefficient.slice(0, exponentSeparator)
  const shift = Number(formattedCoefficient.slice(exponentSeparator + 1))
  const exponent = amountParts[1] - perParts[1] + conversionParts[1] + shift
  return `${significand}e${exponent >= 0 ? "+" : ""}${exponent}`
}

/** Use decimal display for ordinary prices and significant digits for tiny prices. */
function formatCurrencyUnitRate(
  amount: number,
  per: number,
  unitScale: number,
  conversionRate: number,
  currency: CurrencyType,
  locale: string,
) {
  const symbol = CURRENCY_SYMBOLS[currency]
  if (amount === 0) return `${symbol}0`

  const approximate = (amount / per) * unitScale * conversionRate
  if (approximate >= 1e-12 && Number.isFinite(approximate)) {
    try {
      const numerator = multiplyDecimal(
        multiplyDecimal(String(amount), String(unitScale)),
        String(conversionRate),
      )
      const decimal = divideDecimal(numerator, String(per), 24)
      return `${symbol}${formatExactDecimal(decimal, locale)}`
    } catch {
      // The exact decimal library bounds exponents, even for an ordinary quotient.
      const decimal = parseDecimal(String(approximate))
      if (decimal !== undefined)
        return `${symbol}${formatExactDecimal(decimal, locale)}`
    }
  }

  return `${symbol}${formatScientificRate(amount, per, unitScale, conversionRate)}`
}

/** Displays provider-published rates with optional display conversion. */
export function ModelPublishedUnitPrices({
  prices,
  isAvailableForUser,
  priceDisplay = {},
  exchangeRate,
}: {
  prices: readonly PublishedUnitPrice[]
  isAvailableForUser: boolean
  priceDisplay?: PriceDisplay
  exchangeRate?: number
}) {
  const { t, i18n } = useTranslation("modelList")
  const labels = pricingRateItemLabels(t)
  const units = compactPricingRateUnitLabels(t)
  let hasUnrecognizedUnit = false
  let hasConvertedPrice = false
  const items = prices.flatMap((price, index) => {
    const meterLabel = labels[price.meter]
    const unitLabel = units[price.unit]
    if (
      !meterLabel ||
      !unitLabel ||
      getPriceMeterUnit(price.meter) !== price.unit
    ) {
      hasUnrecognizedUnit = true
      return []
    }
    if (
      !Number.isFinite(price.amount) ||
      price.amount < 0 ||
      !Number.isFinite(price.per) ||
      price.per <= 0
    )
      return []
    const unitScale =
      price.unit === PRICE_RATE_UNITS.TOKEN ? TOKENS_PER_MILLION : 1
    let payment: string
    let secondary: string | undefined
    if (price.asset.kind === "currency") {
      // Project a unit factor: the decimal formatter applies it without underflow.
      const projection = projectPrice(
        { amount: 1, currency: price.asset.code },
        priceDisplay,
        exchangeRate,
      )
      hasConvertedPrice ||= projection.converted
      const formatted = formatProjectedPrice(
        t,
        projection,
        (factor, currency) =>
          formatCurrencyUnitRate(
            price.amount,
            price.per,
            unitScale,
            factor,
            currency,
            i18n.language,
          ),
      )
      payment = formatted.value
      secondary = formatted.secondary
    } else {
      const amount = (price.amount / price.per) * unitScale
      if (!Number.isFinite(amount)) return []
      payment = formatQuotaAmount(amount, price.asset, i18n.language)
    }
    return [
      {
        key: `${index}:${price.asset.kind}:${price.meter}:${price.unit}`,
        label: meterLabel,
        value: payment,
        ...(secondary === undefined ? {} : { secondary }),
        suffix:
          price.unit === PRICE_RATE_UNITS.TOKEN ? "/M" : ` / ${unitLabel}`,
        className: getPriceRateTextClass(price.meter),
      },
    ]
  })
  if (!items.length && !hasUnrecognizedUnit) return null
  return (
    <div className="mt-density-2 space-y-density-2">
      {items.length > 0 && (
        <PriceRateView items={items} isAvailableForUser={isAvailableForUser} />
      )}
      {hasConvertedPrice && (
        <p className="text-xs text-muted-foreground">
          {t("scenario.displayConversion", { rate: exchangeRate })}
        </p>
      )}
      {hasUnrecognizedUnit && (
        <p className="text-sm text-secondary-foreground">
          {t("scenario.unrecognizedRateUnit")}
        </p>
      )}
    </div>
  )
}
