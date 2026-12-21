import { useTranslation } from "react-i18next"

import { QUOTE_UNITS } from "~/services/modelPricing/pricingConstants"

import { MODEL_MANAGEMENT_SOURCE_KINDS } from "../catalog/modelManagementSources"
import { modelOfferSourceLabel } from "../catalog/sourceLabels"
import {
  getModelItemKey,
  type CalculatedModelItem,
} from "../presentation/modelListItems"
import { createPriceComparisonDisplayGroups } from "../presentation/priceComparisonDisplayGroups"
import type { PriceDisplay } from "../presentation/priceDisplay"
import {
  formatScenarioQuote,
  missingPriceMeters,
} from "../presentation/scenarioQuote"
import { resolveKnownAccountExchangeRate } from "./accountExchangeRate"
import {
  pricingMeterLabels,
  pricingQuoteUnitLabel,
} from "./pricingScenarioOptions"

/** While the editor covers the list, mirror one coherent comparison without ranking partial prices. */
export function ScenarioOfferSummary({
  models,
  duplicateAccountNames,
  priceDisplay,
}: {
  models: CalculatedModelItem[]
  duplicateAccountNames: ReadonlySet<string>
  priceDisplay: PriceDisplay
}) {
  const { t } = useTranslation("modelList")
  const [group, other] = createPriceComparisonDisplayGroups(models)
  if (
    !group ||
    other ||
    !models.every(
      (item) => item.calculatedPrice.quote && !item.model.quotaPricing,
    )
  )
    return null
  const offers = [...group.comparableItems, ...group.notComparedItems].map(
    (item) => {
      const source = modelOfferSourceLabel(
        t,
        item.source,
        item.sourceIdentity,
        item.source.kind === MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT &&
          duplicateAccountNames.has(item.source.account.name),
      )
      return {
        item,
        label: [source.compactLabel, item.effectiveGroup]
          .filter(Boolean)
          .join(" · "),
      }
    },
  )
  // Two identically named keys on the same host cannot safely identify a price.
  if (new Set(offers.map((offer) => offer.label)).size !== offers.length)
    return null
  const meters = pricingMeterLabels(t)
  return (
    <div
      aria-live="polite"
      className="sticky top-0 z-10 mb-3 max-h-[18dvh] space-y-1 overflow-auto rounded-md bg-muted p-2 text-xs"
    >
      <strong className="block truncate">{group.modelName}</strong>
      {offers.map(({ item, label }) => {
        const {
          source,
          model,
          calculatedPrice: { quote },
        } = item
        if (!quote || source.kind !== MODEL_MANAGEMENT_SOURCE_KINDS.ACCOUNT)
          return null
        const account = source.account
        const amount =
          item.isPriceComparable &&
          formatScenarioQuote(
            t,
            quote,
            priceDisplay,
            resolveKnownAccountExchangeRate(account, model.price_metadata),
          )
        const unit =
          quote.unit === QUOTE_UNITS.MILLION_SELECTED_TOKENS
            ? "M"
            : pricingQuoteUnitLabel(t, quote.unit)
        const missing = missingPriceMeters(quote)
        return (
          <div
            key={getModelItemKey(item)}
            className="flex items-baseline justify-between gap-2"
          >
            <span className="min-w-0 wrap-anywhere" title={label}>
              {label}
            </span>
            {amount ? (
              <span className="shrink-0 font-medium tabular-nums">
                {amount.value} /{unit}
              </span>
            ) : (
              <span className="max-w-[65%] text-right text-warning-text">
                {missing.length > 0 &&
                  t("scenario.missingRateLabel") +
                    " " +
                    missing.map((m) => meters[m]).join(", ") +
                    " · "}
                {t("scenario.notComparable")}
              </span>
            )}
          </div>
        )
      })}
    </div>
  )
}
