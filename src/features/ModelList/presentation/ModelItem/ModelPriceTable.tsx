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
import { PRICE_METERS } from "~/services/modelPricing/pricingPlan"
import {
  type MODEL_DISPLAY_FACT_TYPES,
  type ModelDisplayFact,
} from "~/services/models/modelDisplayFacts"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"

import { useModelDisplayFactText } from "./useModelDisplayFactText"

/** Compare published variants in their native currency, without choosing user eligibility. */
export function ModelPriceTable({
  fact,
}: {
  fact: Extract<
    ModelDisplayFact,
    { type: typeof MODEL_DISPLAY_FACT_TYPES.PriceTable }
  >
}) {
  const { t } = useTranslation("modelList")
  const tableId = useId()
  const { resolveLabel } = useModelDisplayFactText()
  const labels = pricingMeterLabels(t)
  const units = pricingRateUnitLabels(t)
  const columns = PRICE_METERS.flatMap((meter) => {
    const rate = fact.entries.find((entry) => entry.rates[meter])?.rates[meter]
    return rate ? [{ meter, unit: rate.unit }] : []
  })
  return (
    <div className="max-w-full overflow-x-auto">
      <table
        aria-label={resolveLabel(fact.label)}
        className="w-full border-collapse text-left text-xs"
      >
        <thead>
          <tr>
            <th scope="col" className="pr-4 pb-density-2">
              {resolveLabel(fact.label)}
            </th>
            {columns.map(({ meter, unit }) => (
              <th
                key={meter}
                scope="col"
                className="px-3 pb-density-2 text-right whitespace-nowrap"
              >
                {labels[meter]}
                <span className="block font-normal text-muted-foreground">
                  / {units[unit]}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {fact.entries.map((entry, index) => (
            <tr key={index} className="border-t border-border">
              <th
                scope="row"
                aria-label={
                  entry.rulesUnavailable ? resolveLabel(entry.label) : undefined
                }
                aria-describedby={
                  entry.rulesUnavailable ? `${tableId}-${index}` : undefined
                }
                className="py-density-2 pr-4 font-normal"
              >
                {resolveLabel(entry.label)}
                {entry.rulesUnavailable && (
                  <span
                    id={`${tableId}-${index}`}
                    className="block text-muted-foreground"
                  >
                    {t("unavailablePriceReasons.pricingRulesUnavailable")}
                  </span>
                )}
              </th>
              {columns.map(({ meter }) => {
                const rate = entry.rates[meter]
                const amount = rate
                  ? (rate.amount / rate.per) *
                    (rate.unit === PRICE_RATE_UNITS.TOKEN
                      ? TOKENS_PER_MILLION
                      : 1)
                  : undefined
                return (
                  <td
                    key={meter}
                    className="px-3 py-density-2 text-right whitespace-nowrap tabular-nums"
                  >
                    {rate && amount !== undefined
                      ? formatPriceCompact(amount, rate.currency)
                      : "—"}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
