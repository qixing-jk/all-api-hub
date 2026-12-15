import type { OneHubModelPricing } from "~/services/apiService/oneHub/type"

import { newApiPricing, sub2Api } from "./modelCardResponses"

// Constructed protocol packets, 2026-12-14. Each loader uses the corresponding
// service parser and adapter. These are not observations of a live account.
export const vApiPricing = {
  success: true,
  data: [
    {
      ...newApiPricing.data[0],
      model_name: "group-names",
      enable_groups: ["default", "priority", "hidden"],
    },
  ],
  group_ratio: { default: 1, priority: 2, hidden: 3 },
  group_names: { default: "Default", priority: "Priority" },
}

export const contextPricing = {
  ...newApiPricing,
  data: [
    {
      ...newApiPricing.data[0],
      model_name: "context-tiers",
      billing_mode: "tiered_expr",
    },
  ],
  group_ratio: { default: 1, priority: 2 },
  ModelConditionalPricing: {
    "context-tiers": {
      Currency: "USD",
      Conditions: [
        { MinTokens: 0, MaxTokens: 1000, InputRatio: 1, CompletionRatio: 3 },
        { MinTokens: 1001, MaxTokens: -1, InputRatio: 2, CompletionRatio: 3 },
      ],
    },
  },
}
export const rixPricing = {
  group_info: { default: { GroupRatio: 1 }, priority: { GroupRatio: 2 } },
  level_info: {},
  user_info: null,
  vendor_info: [],
  model_info: [
    {
      model_name: "media-token",
      enable_groups: ["default", "priority"],
      price_config: {
        original_price: {
          conditions: [
            {
              price: {
                quota_type: "token",
                currency: "USD",
                input_token_price: 1,
                output_token_price: 3,
                image_token_price: 4,
                audio_completion_token_price: 6,
              },
            },
          ],
        },
      },
    },
  ],
}
export const hubGroups = {
  default: { id: 1, symbol: "default", name: "Default", ratio: 1 },
  priority: { id: 2, symbol: "priority", name: "Priority", ratio: 2 },
}
export const oneHubModels: OneHubModelPricing = {
  "dual-call": {
    groups: ["default", "priority"],
    owned_by: "Example",
    price: {
      type: "times",
      input: 30,
      output: 90,
      model: "dual-call",
      channel_type: 1,
      locked: false,
    },
  },
}
export const doneHubModels: OneHubModelPricing = {
  "long-context": {
    groups: ["default", "priority"],
    owned_by: "Example",
    price: {
      type: "tokens",
      input: 1,
      output: 3,
      model: "long-context",
      channel_type: 1,
      locked: false,
      extra_ratios: { cached_tokens: 0.1 },
      long_context: { threshold: 1000, input_ratio: 2, output_ratio: 1.5 },
    },
  },
}

// Sub2API dashboard and runtime responses, including a distinct image rate.
export const imagePricing = {
  ...sub2Api,
  runtime: {
    object: "list",
    data: [
      { id: "image-size", object: "model" },
      { id: "estimate-only", object: "model" },
    ],
  },
  groupRates: { "9": 0.5 },
  plaza: {
    groups: [
      {
        id: 9,
        image_rate_independent: true,
        image_rate_multiplier: 0.8,
        models: [
          {
            name: "image-size",
            pricing: {
              billing_mode: "image",
              intervals: [
                { tier_label: "1K", min_tokens: 0, per_request_price: 0.1 },
                { tier_label: "2K", min_tokens: 0, per_request_price: 0.2 },
              ],
            },
          },
        ],
      },
    ],
  },
  priceTable: {
    source: "Protocol fixture",
    source_date: "2026-12-14",
    models: { "estimate-only": { input: 2, output: 6 } },
  },
}
export const krillResponses = {
  pricing: [
    {
      model_name: "routed-token",
      enabled: true,
      billing_mode: "token",
      input_token_price: "2",
      output_token_price: "10",
      cache_read_input_token_price: "0.2",
      cache_creation_token_price: "2.5",
      cache_creation_1h_token_price: "4",
      request_price_usd: "0",
      route_multipliers: { direct: "0.9" },
    },
  ],
  settings: { data: { routes: [{ key: "direct", name: "Direct" }] } },
  routes: { data: [{ model_name: "routed-token", provider_id: 37 }] },
  dedicated: { data: [] },
  channels: [
    { id: 37, name: "Pro", billing_multiplier: "2", default_routed: true },
  ],
}

const aiHubMixCatalog = [
  {
    model_id: "daily-window",
    pricing: { input: 2, output: 8 },
    promotion: {
      name: "Morning",
      off_percent: 50,
      time_type: "daily",
      daily: { ranges: ["09:00-12:00"] },
    },
  },
]
/** Both account endpoints fail. A successful empty list would retain account scope. */
export const aiHubMixResponses: Record<string, unknown> = {
  "/api/v1/models": { success: true, data: aiHubMixCatalog },
  "/call/mdl_info": { success: true, data: [{ model: "daily-window" }] },
  "/api/user/available_models": {
    success: false,
    message: "MOCK · API unavailable",
  },
  "/call/usr/avail_mdls": {
    success: false,
    message: "MOCK · Website unavailable",
  },
}
export const aimlCatalog = {
  data: [
    {
      id: "tools/model",
      info: { name: "Tools model", developer: "Provider" },
      type: "openai/chat-completions",
      pricing: {
        kind: "fixed",
        currency: "USD",
        units: [
          {
            type: "charge",
            name: "token",
            content: "text",
            origin: "provided",
            phase: "inference",
            price: 2,
            per: 1000000,
            variable: false,
          },
          {
            type: "charge",
            name: "call",
            content: "structured",
            origin: "generated",
            price: 0.01,
            per: 1,
            variable: false,
            tag: { type: "tool", name: "future_tool" },
          },
        ],
        thresholds: [],
      },
    },
  ],
}
export const vercelModels = {
  data: [
    {
      id: "video-conditional",
      type: "video",
      pricing: {
        video_duration_pricing: [
          {
            mode: "pro",
            resolution: "720p",
            audio: false,
            cost_per_second: "0.1",
          },
          {
            mode: "pro",
            resolution: "720p",
            audio: true,
            cost_per_second: "0.3",
          },
        ],
      },
    },
  ],
}
export const teamoPricing = {
  models: [
    {
      id: "reference-token",
      billing_mode: "token",
      cost: { input: 0.5, output: 2 },
      list_cost: { currency: "USD", input: 1, output: 4 },
      discount_rate: 0.5,
    },
  ],
}
export const textReferences = {
  channels: [
    {
      name: "Custom terms",
      routing_model: "custom-terms",
      billing_type: "token",
      protocol: "responses",
      group_prices: [
        {
          group_name: "Enterprise",
          price_display: "By agreement",
          vip_prices: [{ name: "VIP", price_display: "" }],
        },
      ],
    },
  ],
}
