import {
  SITE_TYPES as S,
  type SiteType,
} from "~/services/accountSiteDefinitions/identifiers"
import { pricingSchema } from "~/services/apiAdapters/openrouter/models/modelPresentationContract"
import { LITELLM_TOKEN_FIELDS } from "~/services/modelPricing/liteLlmPricingPlan"

import { AUDIT_SOURCES, type AuditSource } from "./report"

// Only static segments may be exported. "*" consumes exactly one native
// dictionary key, including ids containing dots, brackets and URL separators.
type Fields = Record<string, string>
const family = {
  "data[]":
    "quota_type model_ratio completion_ratio model_price cache_ratio create_cache_ratio billing_mode billing_expr billing_usage_schema",
  "data[].price_presentation": "kind settlement",
  "data[].price_presentation.items[]": "key amount unit resolution video_input",
  "data[].token_price_usd_per_million":
    "input output cache_read cache_write cache_write_1h cache_write_12h",
  group_ratio: "*",
}
const shell = {
  ...family,
  "data[]": family["data[]"] + " pricing_version",
  "ModelConditionalPricing.*.Conditions[]":
    "InputRatio CompletionRatio MinTokens MaxTokens FixedPrice",
  "ModelConditionalPricing.*": "Currency",
}
const hub = {
  "*.price": "input output type",
  "*.price.extra_ratios":
    "cached_tokens cached_read_tokens cached_write_tokens cached_write_1h_tokens openai_cache_write_tokens",
  "*.price.long_context": "threshold input_ratio output_ratio",
}
const group = { "*": "ratio" }
const midcode = {
  "channels[]": "price_display gpt_context_pricing",
  "channels[].group_prices[]": "price_display gpt_context_pricing",
  "channels[].group_prices[].vip_prices[]": "price_display",
}
const routerFields = Object.keys(pricingSchema.shape).join(" ")
const router = {
  "data[].pricing": routerFields,
  "data[].pricing.overrides[]":
    routerFields + " min_prompt_tokens utc_start utc_end utc_days",
}
const relay = "input output cache_read cache_write"
const config = "data[].billing_config"
const tier = config + ".token_based_tier_configs.*"
const tokenFields =
  "input_price output_price cache_read_price cache_write_price cache_write_1h_price cache_write_12h_price per_request_price"
const apioneTokens =
  "inputPriceMicro outputPriceMicro cacheReadPriceMicro cache5mWritePriceMicro cache1hWritePriceMicro imageInputPriceMicro imageOutputPriceMicro"
const krillRates =
  "input_token_price output_token_price cache_read_input_token_price cache_creation_token_price cache_creation_5m_token_price cache_creation_1h_token_price"
const krill = {
  "[]": krillRates + " request_price_usd",
  "[].route_multipliers": "*",
  "[].high_context_rule": krillRates + " input_tokens_threshold",
  "[].time_window_rules[]":
    "input_token_price output_token_price cache_read_input_token_price start_minute end_minute",
}
const liteRates = LITELLM_TOKEN_FIELDS.map(({ field }) => field).join(" ")
const right =
  "input_price output_price cache_read_input_price cache_creation_input_price request_price"
type SourceFields = Partial<Record<AuditSource, Fields>>
const native: Partial<Record<SiteType, Record<string, Fields>>> = {
  [S.SUB2API]: {
    "available-groups": { "[]": "rate_multiplier" },
    "group-rates": { "": "*" },
    litellm: {
      "*": liteRates,
      "*.tiered_pricing[]": liteRates,
      "*.off_peak_pricing": liteRates,
    },
  },
  [S.ONE_HUB]: { pricing: hub, groups: group },
  [S.DONE_HUB]: { pricing: hub, groups: group },
  [S.RIX_API]: {
    pricing: {
      "group_info.*": "GroupRatio",
      "model_info[].price_config.original_price.conditions[].price":
        "input_token_price output_token_price image_token_price audio_token_price audio_completion_token_price cache_read_token_price cache_create_token_price cache_create_1h_token_price image_output_token_price audio_cache_read_token_price video_output_token_price model_price per_second_price ratio_override",
    },
  },
  [S.PMAPI]: {
    pricing: {
      "groups[]": "ratio",
      "models[]": "input_per_m output_per_m price",
    },
  },
  [S.CUBENCE]: {
    plaza: {
      "data.models[]": tokenFields,
      "data.models[].pricing_tiers[]": "min_tokens max_tokens " + tokenFields,
    },
    groups: { "data[]": "multiplier" },
  },
  [S.APIONE]: {
    catalog: {
      // Anonymous square responses leave both unset. Flag any new rates inside.
      "items[].memberPrice": "",
      "items[].webPrice": "",
      "items[].groups[]": "multiplier",
      "items[].price":
        apioneTokens +
        " billingMode perImageNanoUsd perSecondNanoUsd has1mContext context1mThreshold inputPremiumNum inputPremiumDenom outputPremiumNum outputPremiumDenom context1mInputPriceMicro context1mOutputPriceMicro context1mCacheReadPriceMicro context1mCache5mWritePriceMicro context1mCache1hWritePriceMicro context1mImageInputPriceMicro context1mImageOutputPriceMicro",
      "items[].price.contextTiers[]": apioneTokens + " threshold",
      "items[].price.videoRates[]":
        "resolution inputVideo audioOutput generationMode inputPriceMicro outputPriceMicro perImageNanoUsd freeImages perSecondNanoUsd",
    },
  },
  [S.DAYA]: {
    catalog: {
      "[]": "display_discount_multiplier input_price_per_million output_price_per_million",
    },
  },
  [S.REFABLE]: {
    models: { "list[]": tokenFields },
    config: { currency: "cnyRate" },
  },
  [S.QULINK]: {
    pricing: {
      "[]": "points_input_price points_output_price points_fixed_price billing_mode billing_type price_unit price_currency route_choice",
      "[].public_pricing": "version status kind currency",
      "[].public_pricing.groups[]": "condition notes",
      "[].public_pricing.groups[].items[]": "key amount unit",
    },
  },
  [S.GRSAI]: { catalog: { "list[]": "credits" } },
  [S.PMPLAN]: {
    square: { "models[]": "input_micro output_micro" },
    eligible: { "models[]": "input_micro output_micro" },
  },
  [S.RIGHT_CODE]: {
    effective: {
      "[]": "effective_upstream_rate",
      "[].models[]": right + " effective_total_rate",
      "[].models[].effective_price_config": right,
      "[].models[].effective_price_config.tiers[]":
        "max_context_length " + right,
    },
  },
  [S.FOXCODE]: {
    pricing: { "*": "input output times cacheRead cacheWrite perCall" },
    channels: { "config.channels[]": "quotaMultiplier" },
  },
  [S.RELAYFOR]: {
    models: {
      "items[]":
        "effective_multiplier price_multiplier effective_request_price base_request_price prompt_audit_price effective_compaction_price subscription_multiplier long_context_threshold",
      "items[].model_groups[]": "effective_multiplier",
      "items[].effective_prices": relay,
      "items[].base_prices": relay,
      "items[].long_context_effective_prices": relay,
      "items[].long_context_base_prices": relay,
      "items[].pricing": "prompt_ratio completion_ratio",
    },
  },
  [S.KRILL]: {
    pricing: krill,
    dedicated: {
      ...krill,
      "[]":
        krill["[]"] +
        " " +
        krillRates
          .split(" ")
          .map((k) => "high_context_" + k)
          .join(" "),
    },
    channels: { "[]": "billing_multiplier" },
  },
  [S.OPENROUTER]: {
    public: router,
    personalized: router,
    "public-fallback": router,
  },
  [S.MIDCODE]: { public: midcode, personalized: midcode },
  [S.GPTGOD]: {
    public: {
      "": "multiplier",
      "pricing[]":
        "multiplier billing_type input_price price_unit input_credits output_credits cached_credits",
      "pricing[].tiers[]":
        "min max input_credits output_credits cached_credits",
    },
  },
  [S.NANOGPT]: {
    public: {
      "data[].pricing":
        "prompt completion cacheReadInputPer1kTokens cacheWriteInputPer1kTokens audio_input",
      "data[].pricing.video_request": "prompt completion cached_prompt",
    },
  },
  [S.NOVITA]: {
    public: Object.fromEntries(
      ["prompt", "completion", "input_cache_read"].map((key) => [
        "data[].pricing." + key,
        "price_per_m price_per_m_decimal",
      ]),
    ),
  },
  [S.REQUESTY]: {
    public: { "data[]": "input_price output_price cached_price" },
  },
  [S.TRUSTED_ROUTER]: {
    public: {
      "data[].pricing":
        "prompt completion input_cache_read prompt_max completion_max image image_max request input_character input_byte input_audio_minute input_audio_hour minimum",
      "data[].pricing.tiers[]":
        "max_prompt_tokens prompt completion input_cache_read",
    },
  },
  [S.AIHUBMIX]: {
    catalog: {
      "data[].pricing": "input output cache_read cache_write",
      "data[].promotion": "off_percent",
    },
    website: {
      "data[].img_price_config.generate.standard": "*",
      "data[].img_price_config.edit.standard": "*",
      [tier]:
        "model_ratio completion_tokens_ratio prompt_tokens_ratio cached_tokens_ratio explicit_cached_tokens_ratio implicit_cached_tokens_ratio input_audio_tokens_ratio cached_audio_tokens_ratio output_audio_tokens_ratio input_image_tokens_ratio output_image_tokens_ratio input_video_tokens_ratio input_document_tokens_ratio cache_write_tokens_ratio cache_write_5_minutes_tokens_ratio cache_write_1_hour_tokens_ratio",
      [tier + ".tier_condition"]: "min_tokens max_tokens",
      [tier + ".output_tier_condition"]: "min_tokens max_tokens",
      [config + ".per_unit_price_config"]:
        "web_search_price cache_storage_price search_units_price",
      ...Object.fromEntries(
        ["video_generation", "image_generation", "image_input"].flatMap(
          (key) => [
            [config + ".metered_price_config." + key, "fallback_unit_price"],
            [
              config + ".metered_price_config." + key + ".price_rules[]",
              "unit_price",
            ],
          ],
        ),
      ),
    },
  },
  [S.AIMLAPI]: { public: { "data[].pricing.units[]": "price per" } },
  [S.VERCEL_AI_GATEWAY]: {
    catalog: {
      "data[].pricing": "input output input_cache_read input_cache_write",
      "data[].pricing.image_dimension_quality_pricing[]": "cost",
      "data[].pricing.video_duration_pricing[]": "cost_per_second",
    },
  },
  [S.TEAMO_ROUTER]: {
    public: {
      "models[]": "discount_rate",
      "models[].cost":
        "input output cache_read cached_input cache_creation cache_creation_1h image_input",
      "models[].list_cost":
        "input output cache_read cached_input cache_creation cache_creation_1h image_input",
      "models[].context_tier_pricing": "input_multiplier output_multiplier",
      "models[].per_call_tiers[]": "cost list_cost",
    },
  },
  [S.WEIWAN]: {
    pricing: {
      "service.model_pricing[]": "price_milli_cny price_per_call tier",
      service: "unit price_per_call",
    },
  },
  [S.DAHL]: { catalog: {} },
  [S.EMRANK]: { catalog: { "data[]": "modelratio" } },
  [S.XIAOEN]: { pricing: { "data.models[]": "priceLabel priceType" } },
} satisfies Partial<Record<SiteType, SourceFields>>

export const shellSites: SiteType[] = [S.APIYI, S.LAOZHANG, S.SHELL_API]
export const familySites: SiteType[] = [
  S.NEW_API,
  S.ONE_API,
  S.MODELFLARE,
  S.ANYROUTER,
  S.VELOERA,
  S.VO_API,
  S.SUPER_API,
  S.NEO_API,
  S.WONG_GONGYI,
  S.UNKNOWN,
  S.V_API,
]

/** Both FoxCode and the New API media schema reject unexpected columns. */
export function isClosedPricingObject(
  site: SiteType,
  source: string,
  path: string,
) {
  return (
    source === AUDIT_SOURCES.Pricing &&
    ((site === S.FOXCODE && path === "*") ||
      path === "data[].price_presentation" ||
      path === "data[].price_presentation.items[]")
  )
}

/** Notes can carry pricing conditions that the Qulink normalizer cannot apply. */
export function expectsEmptyNotes(site: SiteType, path: string) {
  return site === S.QULINK && path === "[].public_pricing.groups[].notes"
}

/** These wire fields require a finite nonnegative number before any projection. */
export function expectsNumericRate(
  site: SiteType,
  source: string,
  path: string,
) {
  if (source !== AUDIT_SOURCES.Pricing) return false
  if (site === S.WEIWAN)
    return [
      "service.price_per_call",
      "service.model_pricing[].price_milli_cny",
      "service.model_pricing[].price_per_call",
    ].includes(path)
  if (site === S.QULINK)
    return [
      "[].points_input_price",
      "[].points_output_price",
      "[].points_fixed_price",
      "[].public_pricing.groups[].items[].amount",
    ].includes(path)
  if (site === S.FOXCODE) return path.startsWith("*.") && path !== "*.times"
  return (
    (familySites.includes(site) || shellSites.includes(site)) &&
    [
      "data[].cache_ratio",
      "data[].create_cache_ratio",
      "data[].model_ratio",
      "data[].completion_ratio",
      "data[].price_presentation.items[].amount",
    ].includes(path)
  )
}

/** Shared wire contracts are independent of site display and account policy. */
export function pricingContract(
  site: SiteType,
  source: string,
): Fields | undefined {
  if (familySites.includes(site) && source === AUDIT_SOURCES.Pricing)
    return family
  if (shellSites.includes(site))
    return source === AUDIT_SOURCES.Status
      ? { "": "usd_exchange_rate price" }
      : shell
  return native[site]?.[source]
}
