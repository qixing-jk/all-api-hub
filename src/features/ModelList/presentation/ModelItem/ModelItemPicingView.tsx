import { useTranslation } from "react-i18next"

import { cn } from "~/lib/utils"
import {
  resolvePriceAmount,
  type TokenPricesUSD,
} from "~/services/models/utils/modelPricing"
import { type CurrencyType } from "~/types"

interface PriceViewProps {
  prices: Partial<TokenPricesUSD>
  sourceCurrency?: CurrencyType
  exchangeRate: number
  showRealPrice: boolean
  tokenBillingType: boolean
  isAvailableForUser: boolean
  formatPriceCompact: (price: number, currency?: CurrencyType) => string
}
export const PriceView = ({
  prices,
  sourceCurrency = "USD",
  exchangeRate,
  showRealPrice,
  tokenBillingType,
  isAvailableForUser,
  formatPriceCompact,
}: PriceViewProps) => {
  const { t } = useTranslation("modelList")
  const currency = showRealPrice ? "CNY" : "USD"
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
                  value: formatPriceCompact(
                    sourceCurrency === currency
                      ? item.amount
                      : sourceCurrency === "CNY"
                        ? item.amount / exchangeRate
                        : resolvePriceAmount(
                            item.amount,
                            currency,
                            exchangeRate,
                          ),
                    currency,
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
  className,
}: {
  items: {
    key: string
    label: string
    value: string
    suffix?: string
    className: string
  }[]
  isAvailableForUser: boolean
  className?: string
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-6 gap-y-density-2",
        className,
      )}
    >
      {items.map((item) => (
        <div key={item.key} className="flex items-center space-x-2">
          <span className="text-sm text-muted-foreground dark:text-foreground">
            {item.label}
          </span>
          <span
            className={`text-sm font-medium ${item.suffix ? "whitespace-nowrap" : ""} ${isAvailableForUser ? item.className : "text-muted-foreground"}`}
          >
            {item.value}
            {item.suffix && (
              <span className="text-muted-foreground dark:text-secondary-foreground">
                {item.suffix}
              </span>
            )}
          </span>
        </div>
      ))}
    </div>
  )
}
