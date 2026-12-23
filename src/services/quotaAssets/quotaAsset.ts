import type { QuotaAsset } from "~/services/amounts/assets"
import {
  compareDecimal,
  divideDecimalByInteger,
  parseDecimal,
} from "~/services/amounts/decimal"
import { WORKBUDDY_CREDITS } from "~/services/apiService/workbuddy/constants"
import {
  formatCompactDecimal,
  formatExactDecimal,
  type CompactDecimalOptions,
} from "~/utils/core/decimalFormatting"
import { t } from "~/utils/i18n/core"

export type { QuotaAsset } from "~/services/amounts/assets"

/** Stored amounts are atomic; scaling belongs only at the display boundary. */
export function formatQuotaAmount(
  amount: number | string,
  asset: QuotaAsset,
  locale?: string,
  compact = false,
  options: CompactDecimalOptions = {},
) {
  const value = parseDecimal(amount)
  // The stored unit is language independent, including for a restored account.
  if (asset.id === WORKBUDDY_CREDITS.id) {
    const unit = t("account:workBuddy.unit", { lng: locale })
    if (unit) asset = { ...asset, label: unit, displayLabel: unit }
  }
  if (value === undefined) return `- ${asset.label}`
  try {
    const scaled = divideDecimalByInteger(value, asset.displayScale)
    // Atomic units avoid tiny rounded millions and repeated compact scales such as "10K M Token".
    const atomic =
      compact &&
      ((compareDecimal(scaled.replace(/^-/, ""), "0.01") < 0 &&
        scaled !== "0") ||
        (options.maximumIntegerDigits !== undefined &&
          scaled.replace(/^-/, "").split(".")[0]!.length >=
            options.maximumIntegerDigits))
    return `${(compact ? formatCompactDecimal : formatExactDecimal)(atomic ? value : scaled, locale, options)} ${atomic ? asset.label : asset.displayLabel}`
  } catch {
    // An unsupported display scale cannot change the underlying atomic value.
    return `${(compact ? formatCompactDecimal : formatExactDecimal)(value, locale, options)} ${asset.label}`
  }
}
