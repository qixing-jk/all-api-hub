import type { Amount } from "~/services/amounts/balance"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import { formatAssetAmount, MONEY_DECIMAL_PLACES } from "~/utils/core/money"

export const COMPACT_FINANCIAL_AMOUNT = { maximumIntegerDigits: 4 } as const

/** Pad currency to cents without rounding finer source precision or scaling other assets. */
export function formatFinancialDetailAmount(amount: Amount, locale: string) {
  if (amount.asset.kind !== ASSET_KINDS.Currency)
    return formatAssetAmount(amount, locale)
  const [whole, fraction = ""] = amount.value.split(".")
  return formatAssetAmount(
    {
      ...amount,
      value: `${whole}.${fraction.padEnd(MONEY_DECIMAL_PLACES, "0")}`,
    },
    locale,
  )
}
