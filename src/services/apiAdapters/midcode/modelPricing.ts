import { CURRENCIES } from "~/constants/money"
import { MIDCODE_BILLING_TYPES } from "~/services/apiService/midcode/constants"
import {
  PRICE_RATE_UNITS,
  PRICING_CONDITION_KINDS,
  PRICING_GROUP_MULTIPLIERS,
  PRICING_SELECTION_AXES,
  PRICING_SOURCE_KINDS,
  PRICING_USAGE_MODES,
  TOKENS_PER_MILLION,
} from "~/services/modelPricing/pricingConstants"
import type {
  PriceRate,
  PricingPlan,
} from "~/services/modelPricing/pricingPlan"

const rate = (value: string, unit: PriceRate["unit"]): PriceRate => ({
  amount: Number(value),
  currency: CURRENCIES.CNY,
  unit,
  per: unit === PRICE_RATE_UNITS.TOKEN ? TOKENS_PER_MILLION : 1,
})

const plan = (
  usageMode: PricingPlan["usageMode"],
  rates: PricingPlan["rates"],
  rules: PricingPlan["rules"] = [],
): PricingPlan | undefined => {
  if (
    [rates, ...rules.map((rule) => rule.rates)].some((rates) =>
      Object.values(rates).some((rate) => !Number.isFinite(rate.amount)),
    )
  )
    return undefined
  return {
    rates,
    rules,
    usageMode,
    ...(rules.length ? { requiresRuleMatch: true } : {}),
    groupMultiplier: PRICING_GROUP_MULTIPLIERS.INCLUDED,
    source: { kind: PRICING_SOURCE_KINDS.CATALOG },
    issues: [],
  }
}

/** Parse complete formats emitted by FanAPI's buildPriceDisplay; never infer missing rates. */
export function parseMidcodePrice(
  text: string,
  billingType: string,
  contextPricing: boolean,
): PricingPlan | undefined {
  if (billingType === MIDCODE_BILLING_TYPES.Image) {
    if (
      !/^[1-4]k ¥\d+(?:\.\d+)?(?: \/ [1-4]k ¥\d+(?:\.\d+)?)* \/ 张$/.test(text)
    )
      return undefined
    const sizes = [...text.matchAll(/([1-4]k) ¥(\d+(?:\.\d+)?)/g)]
    if (new Set(sizes.map((match) => match[1])).size !== sizes.length)
      return undefined
    return plan(
      PRICING_USAGE_MODES.IMAGE,
      {},
      sizes.map((match) => ({
        id: match[1]!,
        conditions: [
          {
            kind: PRICING_CONDITION_KINDS.SELECTION,
            axis: PRICING_SELECTION_AXES.IMAGE_SIZE,
            value: match[1]!,
          },
        ],
        rates: { image: rate(match[2]!, PRICE_RATE_UNITS.IMAGE) },
      })),
    )
  }
  if (
    (
      [
        MIDCODE_BILLING_TYPES.Count,
        MIDCODE_BILLING_TYPES.Video,
        MIDCODE_BILLING_TYPES.Audio,
      ] as readonly string[]
    ).includes(billingType)
  ) {
    const match = /^¥(\d+(?:\.\d+)?) \/ (次|秒)$/.exec(text)
    if (
      !match ||
      match[2] !== (billingType === MIDCODE_BILLING_TYPES.Count ? "次" : "秒")
    )
      return undefined
    if (billingType === MIDCODE_BILLING_TYPES.Count)
      return plan(PRICING_USAGE_MODES.REQUEST, {
        request: rate(match[1]!, PRICE_RATE_UNITS.REQUEST),
      })
    if (billingType === MIDCODE_BILLING_TYPES.Video)
      return plan(PRICING_USAGE_MODES.METERED, {
        videoSeconds: rate(match[1]!, PRICE_RATE_UNITS.SECOND),
      })
    return plan(PRICING_USAGE_MODES.METERED, {
      audio: rate(match[1]!, PRICE_RATE_UNITS.SECOND),
    })
  }
  if (billingType !== MIDCODE_BILLING_TYPES.Token) return undefined
  const match =
    /^¥(\d+(?:\.\d+)?) \/ 1M 输入 \+ ¥(\d+(?:\.\d+)?) \/ 1M 输出(?:\n缓存写入 ¥(\d+(?:\.\d+)?)(?: \+ 缓存读取 ¥(\d+(?:\.\d+)?))? \/ 1M|\n缓存读取 ¥(\d+(?:\.\d+)?) \/ 1M)?$/.exec(
      text,
    )
  if (!match) return undefined
  const tokenRate = (value: string) => rate(value, PRICE_RATE_UNITS.TOKEN)
  const rates: PricingPlan["rates"] = {
    input: tokenRate(match[1]!),
    output: tokenRate(match[2]!),
    ...(match[3] ? { cacheWrite: tokenRate(match[3]) } : {}),
    ...(match[4] || match[5]
      ? { cacheRead: tokenRate((match[4] || match[5])!) }
      : {}),
  }
  const result = plan(PRICING_USAGE_MODES.TOKENS, rates)
  if (!result) return undefined
  return {
    ...result,
    source: {
      ...result.source,
      // The current deployment still flags context tiers without publishing
      // their thresholds. Expose its rates without inventing a complete quote.
      ...(contextPricing ? { rulesUnavailable: true } : {}),
    },
  }
}
