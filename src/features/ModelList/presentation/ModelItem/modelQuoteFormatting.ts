import type { TFunction } from "i18next"

import {
  formatWeekdayList,
  type compactPricingRateUnitLabels,
} from "~/features/ModelList/pricing/pricingScenarioOptions"
import {
  MODEL_OFFER_DETAIL_KINDS,
  readOfferDetails,
  type PublishedModelOffer,
} from "~/services/modelList/pricingModel"
import {
  PRICE_RATE_UNITS,
  PRICING_METERS,
} from "~/services/modelPricing/pricingConstants"
import type { PriceMeter, PriceRate } from "~/services/modelPricing/pricingPlan"
import { formatPriceCompact } from "~/services/models/utils/modelPricing"
import { formatQuotaAmount } from "~/services/quotaAssets/quotaAsset"

import type { ProjectedQuoteRow } from "../modelCardProjection"
import { formatDuration, formatPercent } from "./modelFactFormatting"

/** Format the same complete weighted quota quote in previews and expanded comparisons. */
export function formatQuotaRouteQuote(
  quote: ProjectedQuoteRow["routeQuote"],
  language: string,
) {
  if (!quote?.quotaUnit || quote.amount === null) return undefined
  // Remove floating-point tails only from the compact label.
  return (
    formatQuotaAmount(
      Number(quote.amount.toPrecision(15)),
      quote.quotaUnit,
      language,
    ) + "/M"
  )
}

type ScopePresentation = {
  description?: string
  facts: string[]
}

/** Splits provider copy from app-owned facts so layouts can style them apart. */
export function getScopePresentation(
  scope: Pick<PublishedModelOffer["scope"], "description" | "details">,
  t: TFunction<"modelList">,
  language: string,
): ScopePresentation {
  const clock = (minute: number) =>
    `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`
  const facts = readOfferDetails(scope.details).flatMap((detail) => {
    switch (detail.kind) {
      case MODEL_OFFER_DETAIL_KINDS.MEDIAN_TTFT:
        return [
          t("displayFacts.medianTtft") +
            " " +
            formatDuration(detail.milliseconds, language),
        ]
      case MODEL_OFFER_DETAIL_KINDS.CACHE_HIT_RATE:
        return [
          t("displayFacts.cacheHitRate") +
            " " +
            formatPercent(detail.percent, language),
        ]
      case MODEL_OFFER_DETAIL_KINDS.DISCOUNT:
        return [t("groupQuotes.discount", { percent: detail.percent })]
      case MODEL_OFFER_DETAIL_KINDS.CUSTOM_BADGE:
        return [detail.text]
      case MODEL_OFFER_DETAIL_KINDS.FREE_INPUT_IMAGES:
        return [t("groupQuotes.freeInputImages", { count: detail.count })]
      case MODEL_OFFER_DETAIL_KINDS.PEAK_WINDOW:
        return [
          t("groupQuotes.peakWindow", {
            days: formatWeekdayList(detail.days, language),
            windows: detail.windows
              .map(
                ({ startMinute, endMinute }) =>
                  `${clock(startMinute)}–${clock(endMinute)}`,
              )
              .join(", "),
            timeZone: detail.timeZone,
          }),
        ]
      case MODEL_OFFER_DETAIL_KINDS.SEPARATE_IMAGE_METERS:
        return [t("groupQuotes.separateImageMeters")]
      case MODEL_OFFER_DETAIL_KINDS.EXCESS_INPUT_IMAGE:
        return [
          t("groupQuotes.excessInputImage", {
            price: formatPriceCompact(detail.amount, detail.currency),
          }),
        ]
      case MODEL_OFFER_DETAIL_KINDS.REFERENCE_VIDEO:
        return [
          t("groupQuotes.referenceVideo", {
            rates: detail.rates
              .map(
                ({ label, amount }) =>
                  `${label} ${formatPriceCompact(amount, detail.currency)}/s`,
              )
              .join(" · "),
          }),
        ]
    }
  })
  return {
    ...(typeof scope.description === "string" && scope.description
      ? { description: scope.description }
      : {}),
    facts,
  }
}

/** Localizes app-owned scope facts and appends the provider description. */
export function formatScopeDescription(
  scope: Pick<PublishedModelOffer["scope"], "description" | "details">,
  t: TFunction<"modelList">,
  language: string,
) {
  const { description, facts } = getScopePresentation(scope, t, language)
  return [description, ...facts].filter(Boolean).join(" · ")
}

/** A zero request placeholder belongs to its token rule. A separate free call remains visible. */
export function visibleRateEntries(
  rates: [PriceMeter, PriceRate][],
  schedule?: ProjectedQuoteRow["schedule"],
) {
  const isToken = (rate: PriceRate) => rate.unit === PRICE_RATE_UNITS.TOKEN
  if (!rates.some(([, rate]) => isToken(rate))) return rates
  return rates.filter(([meter, rate]) => {
    if (meter !== PRICING_METERS.REQUEST || rate.amount !== 0) return true
    // A projected row flattens multiple rules but retains their rate objects.
    if (!schedule) return false
    return !schedule.some(
      (rule) =>
        rule.rates.request === rate && Object.values(rule.rates).some(isToken),
    )
  })
}

type UnitLabels = ReturnType<typeof compactPricingRateUnitLabels>

/** Token rates use the compact per-million suffix throughout the card. */
export function rateSuffix(rate: PriceRate, labels: UnitLabels) {
  return rate.unit === PRICE_RATE_UNITS.TOKEN ? "/M" : ` / ${labels[rate.unit]}`
}
