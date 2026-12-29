import type { AuditSource } from "~/services/modelPricing/audit/report"

import * as access from "./modelCardAccessResponses"
import * as catalog from "./modelCardCatalogResponses"
import { routerPackets, stationPackets } from "./modelCardPricingPackets"
import * as protocol from "./modelCardProtocolResponses"
import * as raw from "./modelCardResponses"
import type { ModelCardSample } from "./modelCardScenarios"

const family = (kind: keyof typeof raw.sharedRows) => ({
  pricing: raw.sharedPricingResponse(kind),
})
const shell = {
  pricing: protocol.contextPricing,
  status: { usd_exchange_rate: 7.3 },
}
const station = stationPackets.sub2api
const model = station.plaza.groups[0]!.models[0]!
const pm = access.pmPricing
const channel = raw.midcodeChannels.channels[0]!
const midcode = {
  channels: [
    {
      ...channel,
      group_prices: channel.group_prices.map((group) => ({
        ...group,
        gpt_context_pricing: true,
      })),
    },
    {
      ...channel,
      routing_model: "channel-price",
      group_prices: [],
      price_display: channel.group_prices[0]!.price_display,
      gpt_context_pricing: true,
    },
  ],
}

// Keep native envelopes and dynamic keys intact up to the first lossy parser.
// Extra audit-only branches leave the rendered cards and their quotes untouched.
export const auditPackets = {
  route: {
    models: routerPackets.route.models,
    "group-options": routerPackets.route.groups,
  },
  meters: {
    models: routerPackets.meters.models,
    "group-options": {
      groups: routerPackets.meters.groups.groups.map((group, index) =>
        index === 0 ? { ...group, priceCacheWrite5mTokens: 3 } : group,
      ),
    },
  },
  sub2api: {
    "model-plaza": {
      groups: [
        {
          ...station.plaza.groups[0]!,
          name: "standard",
          user_rate_multiplier: 0.8,
        },
        { id: 10, name: "fallback", rate_multiplier: 1, models: [model] },
      ],
    },
    channels: [
      {
        platforms: [
          {
            groups: [{ id: 9 }],
            supported_models: [
              {
                ...model,
                pricing: {
                  ...model.pricing,
                  cache_write_price: 0,
                  cache_write_1h_price: 0.000003,
                  cache_write_12h_price: 0.000004,
                  intervals: [
                    {
                      min_tokens: 10000,
                      max_tokens: 20000,
                      input_multiplier: 1.2,
                      output_multiplier: 1.3,
                      cache_read_multiplier: 1.5,
                      cache_write_multiplier: 2,
                    },
                    {
                      min_tokens: 30000,
                      input_price: 0.000001,
                      output_price: 0.000003,
                      cache_read_price: 0.0000005,
                      cache_write_price: 0.000002,
                      cache_write_1h_price: 0.000003,
                      cache_write_12h_price: 0.000004,
                    },
                  ],
                },
                time_pricing: {
                  timezone: "UTC",
                  weekdays_only: true,
                  periods: [
                    { start_time: "09:00", end_time: "18:00", multiplier: 1.5 },
                  ],
                },
              },
            ],
          },
        ],
      },
    ],
    "available-groups": station.groups,
    "group-rates": station.groupRates,
    litellm: {
      [model.name]: {
        input_cost_per_token: 0.000001,
        output_cost_per_token: 0.000003,
        cache_read_input_token_cost: 0,
        cache_creation_input_token_cost: 0.000002,
        cache_creation_input_token_cost_above_1hr: 0.000004,
        cache_creation_input_token_cost_above_12hr: 0.000005,
        input_cost_per_token_above_200k_tokens: 0.000002,
        output_cost_per_token_above_200k_tokens: 0.000006,
        input_cost_per_token_batches: 0.0000005,
        output_cost_per_token_batches: 0.0000015,
      },
    },
  },
  "sub-image": { "model-plaza": stationPackets["sub-image"].plaza },
  "sub-missing": { "model-plaza": stationPackets["sub-missing"].plaza },
  "sub-ids": {},
  ids: {},
  empty: {},
  freemodel: {},
  routerpark: {},
  "new-api": { pricing: raw.newApiPricing },
  "six-groups": { pricing: raw.sixGroupPricing },
  ratios: family("ratio"),
  direct: family("direct"),
  requests: family("request"),
  cache: family("cache"),
  vo: family("ratio"),
  super: family("request"),
  neo: family("cache"),
  wong: family("direct"),
  fallback: family("ratio"),
  timed: family("timed"),
  unresolved: family("expression"),
  vapi: { pricing: protocol.vApiPricing },
  apiyi: shell,
  laozhang: shell,
  shell,
  rix: { pricing: protocol.rixPricing },
  onehub: { pricing: protocol.oneHubModels, groups: protocol.hubGroups },
  donehub: { pricing: protocol.doneHubModels, groups: protocol.hubGroups },
  "pm-candidates": { pricing: pm },
  "pm-empty": { pricing: pm },
  "pm-unknown": { pricing: { ...pm, groups: [] } },
  "pm-unpriced": {
    pricing: {
      ...pm,
      models: pm.models.map((row) => ({
        ...row,
        input_per_m: null,
        output_per_m: null,
      })),
    },
  },
  cubence: access.cubence,
  apione: { catalog: access.apione },
  daya: { catalog: access.daya },
  refable: access.refable,
  qulink: { pricing: catalog.qulink },
  grsai: { catalog: access.grsai },
  pmplan: { square: access.pmSquare, eligible: access.pmEligible },
  rightcode: { effective: raw.rightCodeUpstreams },
  foxcode: {
    channels: {
      config: {
        channels: raw.foxCodeChannels.config.channels.map((channel) => ({
          ...channel,
          models: [...channel.models, "channel-image"],
        })),
      },
    },
    pricing: {
      "channel-token": {
        ...raw.foxCodePricing["channel-token"],
        cacheRead: 0.3,
        cacheWrite: 3.75,
      },
      "channel-image": { times: true, perCall: 0.25 },
    },
  },
  relay: { models: raw.relayModels() },
  "relay-error": { models: raw.relayModels(undefined, false) },
  krill: {
    pricing: protocol.krillResponses.pricing,
    channels: protocol.krillResponses.channels,
    dedicated: [
      {
        ...protocol.krillResponses.pricing[0]!,
        provider_id: 37,
        route_key: "direct",
        route_multipliers: {},
      },
    ],
  },
  detail: {
    public: {
      ...raw.openRouterPage,
      data: !Array.isArray(raw.openRouterPage.data)
        ? raw.openRouterPage.data
        : raw.openRouterPage.data.map((row) => ({
            ...row,
            pricing: {
              ...row.pricing,
              overrides: [{ min_prompt_tokens: 1000, prompt: "0.000003" }],
            },
          })),
    },
  },
  specs: { public: catalog.specs },
  personal: { personalized: catalog.personalizedPage },
  "public-retry": { "public-fallback": catalog.fallbackPage },
  reference: { public: midcode, personalized: midcode },
  "reference-text": { public: protocol.textReferences },
  gptgod: { public: catalog.gptGodGroup },
  nano: { public: catalog.nano },
  novita: { public: catalog.novita },
  requesty: { public: catalog.requesty },
  trustedrouter: { public: catalog.trustedRouter },
  kimi: { markdown: catalog.kimi },
  global: { markdown: catalog.globalDoc },
  aihubmix: {
    catalog: protocol.aiHubMixResponses["/api/v1/models"],
    website: {
      success: true,
      data: [
        {
          model: "fixed-image",
          display_input: "$0.04/IMG",
          img_price_config: JSON.stringify({
            generate: { standard: { standard: 0.04 } },
          }),
        },
        {
          model: "daily-window",
          billing_config: JSON.stringify({
            model_name: "daily-window",
            default_tier: "base",
            token_based_tier_configs: {
              base: {
                model_ratio: 1,
                completion_tokens_ratio: 3,
                tier_condition: { min_tokens: 0, max_tokens: -1 },
              },
            },
          }),
        },
      ],
    },
  },
  aiml: { public: protocol.aimlCatalog },
  vercel: { catalog: protocol.vercelModels },
  teamo: { public: protocol.teamoPricing },
  weiwan: { pricing: catalog.weiwan },
  dahl: { catalog: catalog.dahl },
  emrank: { catalog: catalog.emrank },
  xiaoen: { pricing: catalog.xiaoen.prices },
} satisfies Record<ModelCardSample, Partial<Record<AuditSource, unknown>>>
