import { useId } from "react"
import { useTranslation } from "react-i18next"

import { PriceRateView } from "~/features/ModelList/presentation/ModelItem/ModelItemPicingView"
import { TOKENS_PER_MILLION } from "~/services/modelPricing/pricingConstants"
import {
  QUOTA_QUOTE_STATUSES,
  QUOTA_ROUNDING_MODES,
  quotaPricingPlanSchema,
  type QuotaPricingPlan,
  type QuotaQuote,
} from "~/services/modelPricing/quotaPricing"
import {
  projectQuotaQuoteAmount,
  QUOTE_AMOUNT_KINDS,
} from "~/services/modelPricing/quoteAmount"
import { formatQuotaAmount } from "~/services/quotaAssets/quotaAsset"

import { ModelExternalLink } from "../ModelCardActions"

/** Adapts native assets to the same published-rate rows used by currency prices. */
export function ModelQuotaPricing({
  plan,
  quote,
  isComparisonActive = false,
  isAvailableForUser = true,
}: {
  plan: QuotaPricingPlan
  quote?: QuotaQuote
  isComparisonActive?: boolean
  isAvailableForUser?: boolean
}) {
  const { t, i18n } = useTranslation("modelList")
  const ruleId = useId()
  const parsed = quotaPricingPlanSchema.safeParse(plan)
  if (!parsed.success)
    return (
      <p className="mt-density-2 text-xs text-muted-foreground">
        {t("quotaBilling.invalid")}
      </p>
    )
  const current = parsed.data
  const quoteAmount = quote
    ? projectQuotaQuoteAmount(current, quote, QUOTE_AMOUNT_KINDS.UnitComparison)
        .amount
    : undefined
  const quantity = (value: number) =>
    formatQuotaAmount(value, current.unit, i18n.language)
  const meters = [
    { key: "input", label: t("input"), className: "text-pricing-input" },
    { key: "output", label: t("output"), className: "text-pricing-output" },
    {
      key: "cacheRead",
      label: t("cacheRead"),
      className: "text-pricing-cache-read",
    },
    {
      key: "cacheWrite",
      label: t("cacheWrite"),
      className: "text-pricing-cache-write",
    },
  ] as const
  const items = meters.flatMap((meter) => {
    const rate = current.rates[meter.key]
    return rate
      ? [
          {
            ...meter,
            value: quantity((rate.amount / rate.per) * TOKENS_PER_MILLION),
          },
        ]
      : []
  })
  const showComparison =
    isComparisonActive &&
    quoteAmount !== undefined &&
    quote !== undefined &&
    quote.status !== QUOTA_QUOTE_STATUSES.Unavailable
  const showReferenceInComparison =
    showComparison && quote.status === QUOTA_QUOTE_STATUSES.Reference
  const rules = [
    current.adjustments.length && !showReferenceInComparison
      ? t("quotaBilling.reference")
      : undefined,
    current.adjustments.length
      ? t("quotaBilling.adjustments", {
          names: current.adjustments
            .map((item) =>
              i18n.language.startsWith("zh")
                ? (item.label.zh ?? item.label.en)
                : item.label.en,
            )
            .join(", "),
        })
      : undefined,
    current.rounding === QUOTA_ROUNDING_MODES.Floor
      ? t("quotaBilling.floor")
      : undefined,
  ]
    .filter(Boolean)
    .join(" ")
  return (
    <div className="mt-density-2 space-y-density-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-density-2">
        <span className="text-xs text-muted-foreground">
          {t("quotaBilling.perMillionModeledTokens")}
        </span>
        <PriceRateView items={items} isAvailableForUser={isAvailableForUser} />
        {current.sourceUrl && (
          <ModelExternalLink
            aria-describedby={rules ? ruleId : undefined}
            href={current.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="text-xs text-muted-foreground underline underline-offset-2"
          >
            {t("quotaBilling.source")}
          </ModelExternalLink>
        )}
      </div>
      {rules && (
        <p id={ruleId} className="text-xs text-muted-foreground">
          {rules}
        </p>
      )}
      {showComparison && (
        <p className="text-xs text-muted-foreground">
          {t("quotaBilling.comparison", {
            amount: quantity(Number(quoteAmount.value)),
          })}
          {showReferenceInComparison && ` ${t("quotaBilling.reference")}`}
        </p>
      )}
    </div>
  )
}
