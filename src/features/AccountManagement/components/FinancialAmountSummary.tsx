import { useTranslation } from "react-i18next"

import { FINANCIAL_METRIC_KINDS } from "~/components/financialMetricKinds"
import { FinancialMetricLabel } from "~/components/FinancialMetricLabel"
import { Caption } from "~/components/ui"
import { cn } from "~/lib/utils"
import type { Amount } from "~/services/amounts/balance"
import { formatAssetAmount, formatCompactAssetAmount } from "~/utils/core/money"

import { DAILY_METRIC_LAYOUT, PartialDailyMarker } from "./DailyMetric"

export const FINANCIAL_AMOUNT_TONES = {
  Income: "income",
  Expense: "expense",
} as const

const VISIBLE_AMOUNT_LIMIT = 2
const toneClasses = {
  [FINANCIAL_AMOUNT_TONES.Income]: "text-cashflow-income",
  [FINANCIAL_AMOUNT_TONES.Expense]: "text-cashflow-expense",
}

export type FinancialSummaryAmount = Amount & {
  qualifier?: string
  partial?: boolean
}

/** A bounded overview with full native amounts and intervals available on demand. */
export function FinancialAmountSummary({
  label,
  amounts,
  emptyLabel,
  tone,
  compactCoverage = false,
}: {
  label: string
  amounts: FinancialSummaryAmount[]
  emptyLabel: string
  tone?: (typeof FINANCIAL_AMOUNT_TONES)[keyof typeof FINANCIAL_AMOUNT_TONES]
  compactCoverage?: boolean
}) {
  const { t, i18n } = useTranslation("account")
  return (
    <section
      aria-label={label}
      className={compactCoverage ? DAILY_METRIC_LAYOUT : "min-w-0 space-y-1"}
    >
      <div className="flex items-end">
        <Caption className="min-w-0 font-medium">
          {tone ? (
            <FinancialMetricLabel
              className="@max-[26rem]:pl-0"
              iconClassName="@max-[26rem]:hidden"
              kind={
                tone === FINANCIAL_AMOUNT_TONES.Income
                  ? FINANCIAL_METRIC_KINDS.Income
                  : FINANCIAL_METRIC_KINDS.Consumption
              }
            >
              {label}
            </FinancialMetricLabel>
          ) : (
            label
          )}
        </Caption>
      </div>
      <div className="min-w-0 space-y-0.5">
        {amounts.length ? (
          amounts.slice(0, VISIBLE_AMOUNT_LIMIT).map((amount, index) => {
            const isSecondaryAmount = index > 0
            const text = formatAssetAmount(amount, i18n.language)
            const compactText = formatCompactAssetAmount(amount, i18n.language)
            const currencyCodeAmount =
              compactCoverage && compactText.match(/^([A-Z]{3})\s+(.+)$/u)
            return (
              <div key={index}>
                <div className="flex min-w-0 items-start">
                  <p
                    title={text}
                    className={cn(
                      "min-w-0 tracking-tight tabular-nums",
                      isSecondaryAmount
                        ? "text-sm font-medium text-muted-foreground"
                        : [
                            "text-base font-semibold @max-[21rem]:text-sm",
                            tone ? toneClasses[tone] : "text-foreground",
                          ],
                      "leading-snug",
                    )}
                  >
                    {compactCoverage ? (
                      <span className="inline-flex flex-wrap items-baseline gap-x-1">
                        {currencyCodeAmount && (
                          <span>{currencyCodeAmount[1]}</span>
                        )}
                        <span className="inline-flex items-baseline whitespace-nowrap">
                          {currencyCodeAmount
                            ? currencyCodeAmount[2]
                            : compactText}
                          {amount.partial && <PartialDailyMarker />}
                        </span>
                      </span>
                    ) : (
                      compactText
                    )}
                  </p>
                  {!compactCoverage && amount.partial && <PartialDailyMarker />}
                </div>
                {amount.partial
                  ? !compactCoverage && (
                      <Caption as="p">
                        {t("todayMetricAvailability.partial")}
                      </Caption>
                    )
                  : amount.qualifier && (
                      <Caption as="p">{amount.qualifier}</Caption>
                    )}
              </div>
            )
          })
        ) : (
          <p className="text-sm text-muted-foreground">{emptyLabel}</p>
        )}
        {amounts.length > VISIBLE_AMOUNT_LIMIT && (
          <Caption as="p">+{amounts.length - VISIBLE_AMOUNT_LIMIT}</Caption>
        )}
      </div>
    </section>
  )
}
