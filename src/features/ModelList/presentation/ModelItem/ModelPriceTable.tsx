import { useId } from "react"
import { useTranslation } from "react-i18next"

import {
  pricingMeterLabels,
  pricingRateUnitLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  PRICE_RATE_UNITS,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import {
  PRICE_METERS,
  type PriceMeter,
  type PriceRate,
} from "~/services/modelPricing/pricingPlan"
import {
  type MODEL_DISPLAY_FACT_TYPES,
  type ModelDisplayFact,
  type ModelPriceTableEntry,
} from "~/services/models/modelDisplayFacts"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"
import { formatQuotaAmount } from "~/services/quotaAssets/quotaAsset"

import { useModelDisplayFactText } from "./useModelDisplayFactText"

/** Reads a native token rate for a column shared with currency rates. */
function getQuotaTokenRate(entry: ModelPriceTableEntry, meter: PriceMeter) {
  if ("quota" in entry && "tokenRates" in entry.quota)
    return entry.quota.tokenRates[meter as keyof typeof entry.quota.tokenRates]
}

/** Formats a published currency rate at the same denominator in rows and details. */
function formatPublishedCurrencyRate(rate: PriceRate) {
  const denominator =
    rate.unit === PRICE_RATE_UNITS.TOKEN ? TOKENS_PER_MILLION : 1
  return formatPriceCompact(
    (rate.amount / rate.per) * denominator,
    rate.currency,
  )
}

/** Displays published rates in their original currencies and native quota units. */
export function ModelPriceTable({
  fact,
}: {
  fact: Extract<
    ModelDisplayFact,
    { type: typeof MODEL_DISPLAY_FACT_TYPES.PriceTable }
  >
}) {
  const { t, i18n } = useTranslation("modelList")
  const tableId = useId()
  const { resolveLabel } = useModelDisplayFactText()
  const labels = pricingMeterLabels(t)
  const units = pricingRateUnitLabels(t)
  const currencyRows = fact.entries.filter((entry) => "rates" in entry)
  const columns = PRICE_METERS.flatMap((meter) => {
    const rate = currencyRows.find((entry) => entry.rates[meter])?.rates[meter]
    const unit =
      rate?.unit ??
      (fact.entries.some((entry) => getQuotaTokenRate(entry, meter))
        ? PRICE_RATE_UNITS.TOKEN
        : undefined)
    return unit ? [{ key: meter, label: labels[meter], unit: units[unit] }] : []
  })
  const quotaColumn = fact.entries.some(
    (entry) => "quota" in entry && "amount" in entry.quota,
  )
  return (
    <div className="max-w-full overflow-x-auto overscroll-x-contain">
      <table
        aria-label={resolveLabel(fact.label)}
        className="w-full min-w-max border-collapse text-left text-xs"
      >
        <thead>
          <tr>
            <th scope="col" className="pr-4 pb-density-2 whitespace-nowrap">
              {resolveLabel(fact.label)}
            </th>
            {columns.map(({ key, label, unit }) => (
              <th
                key={key}
                scope="col"
                className="px-3 pb-density-2 text-right whitespace-nowrap"
              >
                {label}
                <span className="block font-normal text-muted-foreground">
                  / {unit}
                </span>
              </th>
            ))}
            {quotaColumn && (
              <th
                scope="col"
                className="px-3 pb-density-2 text-right whitespace-nowrap"
              >
                {t("scenario.originalRate")}
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {fact.entries.map((entry, index) => {
            const rulesUnavailable = "rates" in entry && entry.rulesUnavailable
            const quota = "quota" in entry ? entry.quota : undefined
            return (
              <tr key={index} className="border-t border-border">
                <th
                  scope="row"
                  aria-label={
                    rulesUnavailable ? resolveLabel(entry.label) : undefined
                  }
                  aria-describedby={
                    rulesUnavailable ? `${tableId}-${index}` : undefined
                  }
                  className="py-density-2 pr-4 font-normal"
                >
                  <span className="whitespace-nowrap">
                    {resolveLabel(entry.label)}
                  </span>
                  {rulesUnavailable && (
                    <span
                      id={`${tableId}-${index}`}
                      className="block text-muted-foreground"
                    >
                      {t("unavailablePriceReasons.pricingRulesUnavailable")}
                    </span>
                  )}
                </th>
                {columns.map(({ key }) => {
                  const rate = "rates" in entry ? entry.rates[key] : undefined
                  const tokenQuota = getQuotaTokenRate(entry, key)
                  return (
                    <td
                      key={key}
                      className="px-3 py-density-2 text-right whitespace-nowrap tabular-nums"
                    >
                      {rate
                        ? formatPublishedCurrencyRate(rate)
                        : quota && tokenQuota
                          ? formatQuotaAmount(
                              tokenQuota.amount *
                                (TOKENS_PER_MILLION / tokenQuota.per),
                              quota.asset,
                              i18n.language,
                            )
                          : "—"}
                    </td>
                  )
                })}
                {quotaColumn && (
                  <td className="px-3 py-density-2 text-right whitespace-nowrap tabular-nums">
                    {quota && "amount" in quota
                      ? `${formatQuotaAmount(quota.amount, quota.asset, i18n.language)} / ${units[quota.unit]}`
                      : "—"}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
