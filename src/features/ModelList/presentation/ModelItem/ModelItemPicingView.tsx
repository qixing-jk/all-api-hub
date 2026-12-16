import { useTranslation } from "react-i18next"

import { CURRENCIES } from "~/constants/money"
import {
  formatProjectedPrice,
  projectPrice,
  type PriceDisplay,
} from "~/features/ModelList/presentation/priceDisplay"
import { cn } from "~/lib/utils"
import { type TokenPricesUSD } from "~/services/models/utils/modelPricing"
import { type CurrencyType } from "~/types"

import { BALANCED_RATE_COUNT, modelRateAmount } from "./ModelQuoteLayout"

interface PriceViewProps {
  prices: Partial<TokenPricesUSD>
  sourceCurrency?: CurrencyType
  exchangeRate?: number
  priceDisplay?: PriceDisplay
  tokenBillingType: boolean
  isAvailableForUser: boolean
  formatPriceCompact: (price: number, currency?: CurrencyType) => string
}
export const PriceView = ({
  prices,
  sourceCurrency = CURRENCIES.USD,
  exchangeRate,
  priceDisplay,
  tokenBillingType,
  isAvailableForUser,
  formatPriceCompact,
}: PriceViewProps) => {
  const { t } = useTranslation("modelList")
  const priceItems = [
    {
      key: "input",
      label: t("scenario.meters.input"),
      amount: prices.input,
      className: "text-pricing-input",
    },
    {
      key: "output",
      label: t("scenario.meters.output"),
      amount: prices.output,
      className: "text-pricing-output",
    },
    {
      key: "cache-read",
      label: t("scenario.meters.cacheRead"),
      amount: prices.cacheRead,
      className: "text-pricing-cache-read",
    },
    {
      key: "cache-write",
      label: t("scenario.meters.cacheWrite"),
      amount: prices.cacheWrite,
      className: "text-pricing-cache-write",
    },
  ]

  return (
    <PriceRateView
      isAvailableForUser={isAvailableForUser}
      items={priceItems
        .filter(
          (item) =>
            tokenBillingType || item.key === "input" || item.key === "output",
        )
        .flatMap((item) =>
          item.amount === undefined
            ? []
            : [
                {
                  ...item,
                  ...formatProjectedPrice(
                    t,
                    projectPrice(
                      { amount: item.amount, currency: sourceCurrency },
                      priceDisplay ?? {},
                      exchangeRate,
                    ),
                    formatPriceCompact,
                  ),
                  suffix: tokenBillingType
                    ? "/M"
                    : ` / ${t("scenario.requestUnit")}`,
                },
              ],
        )}
    />
  )
}

/** Shared rate-row layout for monetary and native quota assets. */
export function PriceRateView({
  items,
  isAvailableForUser,
}: {
  items: {
    key: string
    label?: string
    value: string
    /** Optional converted equivalent shown under the main value. */
    secondary?: string
    suffix?: string
    className: string
  }[]
  isAvailableForUser: boolean
}) {
  const balanced = items.length === BALANCED_RATE_COUNT
  const rates = (
    <div
      className={cn(
        "items-center gap-x-6 gap-y-density-2",
        balanced
          ? "grid grid-cols-1 @min-[17rem]/summary:grid-cols-2 @min-[27rem]/summary:grid-cols-3 @min-[60rem]/summary:grid-cols-6"
          : "flex flex-wrap",
      )}
    >
      {items.map((item) => {
        const primary = (
          <span
            data-slot="model-rate-value"
            className={cn(
              "min-w-0 text-sm wrap-anywhere",
              modelRateAmount,
              isAvailableForUser ? item.className : "text-muted-foreground",
            )}
          >
            {item.value}
            {item.suffix && (
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {item.suffix}
              </span>
            )}
          </span>
        )
        return (
          <div
            key={item.key}
            data-slot="model-rate"
            className="flex min-w-0 flex-wrap items-center gap-x-2"
          >
            {item.label && (
              <span className="text-sm text-muted-foreground dark:text-foreground">
                {item.label}
              </span>
            )}
            {item.secondary ? (
              <span className="flex min-w-0 flex-col wrap-anywhere">
                {primary}
                <span className="text-xs text-muted-foreground">
                  {item.secondary}
                  {item.suffix && (
                    <span className="text-muted-foreground dark:text-secondary-foreground">
                      {item.suffix}
                    </span>
                  )}
                </span>
              </span>
            ) : (
              primary
            )}
          </div>
        )
      })}
    </div>
  )
  return balanced ? (
    <div className="@container/summary w-full">{rates}</div>
  ) : (
    rates
  )
}
