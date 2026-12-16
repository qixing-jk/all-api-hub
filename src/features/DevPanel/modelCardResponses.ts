// Keep samples at the wire boundary. There are no credentials or saved accounts.
// BananaRouter /api/models and /api/tokens/group-options, gpt-image-2.
export const bananaModels = [
  {
    id: 4,
    name: "gpt-image-2",
    modelCode: "gpt-image-2",
    aliases: ["gpt-image-2-vip"],
    type: "image",
    vendor: "OpenAI",
    adapterType: "openai",
    allowedPricingShapes: [
      "fixed_call",
      "token",
      "image_count",
      "image_quality",
    ],
    officialTokenPrices: {
      inputImageTokens: 8,
      inputTextTokens: 5,
      outputImageTokens: 30,
    },
  },
]

export const bananaGroupOptions = {
  groups: [
    {
      id: 1,
      code: "default-特价",
      name: "default-特价",
      modelId: 4,
      modelCode: "gpt-image-2",
      groupType: "public",
      description: "1.5k分辨率原生，2k、4k分辨率是自动超分",
      pricingShape: "fixed_call",
      billingType: "per_call",
      pricePerCall: 0.04,
      priceBadgeType: "discount",
      priceBadgeDiscount: 96,
      inputImageFreeCount: 5,
    },
    {
      id: 2,
      code: "default",
      name: "default",
      modelId: 4,
      modelCode: "gpt-image-2",
      groupType: "public",
      description: "支持全分辨率，质量参数和4K",
      pricingShape: "fixed_call",
      billingType: "per_call",
      pricePerCall: 0.12,
      priceBadgeType: "custom",
      priceBadgeText: "支持4K图",
      inputImageFreeCount: 5,
    },
    {
      id: 3,
      code: "OAI-5x",
      name: "OAI-5x",
      modelId: 4,
      modelCode: "gpt-image-2",
      groupType: "public",
      pricingShape: "token",
      billingType: "per_token",
      priceInputTextTokens: 25,
      priceInputImageTokens: 40,
      priceOutputImageTokens: 150,
    },
  ],
}

// OpenRouter /api/v1/models?output_modalities=all, one public result.
export const openRouterPage = {
  data: [
    {
      id: "openai/gpt-4o",
      name: "OpenAI: GPT-4o",
      canonical_slug: "openai/gpt-4o",
      created: 1715558400,
      context_length: 128000,
      pricing: {
        prompt: "0.0000025",
        completion: "0.00001",
        input_cache_read: "0.00000125",
      },
      architecture: {
        modality: "text+image+file->text",
        input_modalities: ["text", "image", "file"],
        output_modalities: ["text"],
        tokenizer: "GPT",
        instruct_type: null,
      },
      top_provider: {
        context_length: 128000,
        max_completion_tokens: 16384,
        is_moderated: true,
      },
      per_request_limits: null,
      supported_parameters: [
        "frequency_penalty",
        "logit_bias",
        "logprobs",
        "max_completion_tokens",
        "max_tokens",
        "prediction",
        "presence_penalty",
        "response_format",
        "seed",
        "stop",
        "structured_outputs",
        "temperature",
        "tool_choice",
        "tools",
        "top_logprobs",
        "top_p",
        "web_search_options",
      ],
    },
  ],
  total_count: 1,
  links: { next: null },
}

// New API /api/pricing. Cache and completion ratios are relative to input.
export const newApiPricing = {
  success: true,
  data: [
    {
      model_name: "claude-sonnet-4-5",
      quota_type: 0,
      model_ratio: 1.5,
      completion_ratio: 5,
      model_price: 0,
      cache_ratio: 0.1,
      create_cache_ratio: 1.25,
      vendor_id: 1,
      enable_groups: ["default", "priority"],
      supported_endpoint_types: ["anthropic", "openai"],
    },
  ],
  vendors: [{ id: 1, name: "Anthropic" }],
  group_ratio: { default: 1, priority: 1 },
  usable_group: { default: "Default", priority: "Priority" },
}

const ratios = {
  default: 1,
  vip: 0.5,
  standard: 1.2,
  priority: 1.5,
  turbo: 2,
  express: 3,
}
export const sixGroupPricing = {
  ...newApiPricing,
  data: newApiPricing.data.map((row) => ({
    ...row,
    model_name: "six-group-chat",
    enable_groups: Object.keys(ratios),
  })),
  group_ratio: ratios,
  usable_group: Object.fromEntries(
    Object.keys(ratios).map((group) => [group, group]),
  ),
}

// Sub2API /v1/models plus dashboard data after envelope removal. The key's
// group binds the visible model to the station's per-token USD prices.
export const sub2Api = {
  runtime: {
    object: "list",
    data: [{ id: "gpt-5-mini", object: "model", owned_by: "openai" }],
  },
  key: { id: 1, name: "OpenAI", group_id: 9 },
  groups: [{ id: 9, name: "default", rate_multiplier: 1 }],
  groupRates: { "9": 0.8 },
  plaza: {
    groups: [
      {
        id: 9,
        models: [
          {
            name: "gpt-5-mini",
            pricing: {
              billing_mode: "token",
              input_price: 0.00000025,
              output_price: 0.000002,
              cache_read_price: 0.000000025,
            },
          },
        ],
      },
    ],
  },
}

// Protocol examples based on RelayForModelItem and parseMidcodeChannelCatalog.
/** Replaying a save changes the preference in this response only. */
export function relayModels(selected = "standard", includeLocked = true) {
  const model = {
    model: "gpt-4o-mini",
    selected_group: selected,
    accessible: true,
    effective_prices:
      selected === "premium"
        ? { input: 4, output: 8 }
        : { input: 1, output: 2 },
    model_groups: [
      { name: "standard", available: true },
      { name: "premium", available: true },
    ],
  }
  return {
    items: includeLocked
      ? [
          model,
          {
            ...model,
            model: "gpt-4o",
            selected_group: "standard",
            active_session: true,
          },
        ]
      : [model],
  }
}

export const midcodeChannels = {
  channels: [
    {
      name: "GPT 5.6 Sol",
      routing_model: "gpt-5.6-sol",
      model_provider: "OpenAI",
      protocol: "responses",
      billing_type: "token",
      group_prices: [
        {
          group_name: "gpt-pro",
          price_display: "¥4.2500 / 1M 输入 + ¥19.1250 / 1M 输出",
          vip_prices: [
            {
              name: "VIP",
              price_display: "¥3.0000 / 1M 输入 + ¥15.0000 / 1M 输出",
            },
          ],
        },
      ],
    },
  ],
}

// SharedChat uses the OpenAI-compatible /models data envelope.
export const sharedChatModels = {
  object: "list",
  data: [{ id: "gpt-5-codex", object: "model" }],
}
export const emptyModels = { object: "list", data: [] }

// Constructed /api/pricing variants share the same group access envelope.
const sharedRow = {
  model_name: "ratio-model",
  quota_type: 0,
  model_ratio: 1,
  completion_ratio: 3,
  model_price: 0,
  enable_groups: ["default", "priority"],
  supported_endpoint_types: ["openai"],
}
export const sharedRows = {
  ratio: sharedRow,
  direct: {
    ...sharedRow,
    model_name: "direct-model",
    token_price_usd_per_million: { input: 1.5, output: 5 },
  },
  request: {
    ...sharedRow,
    model_name: "request-model",
    quota_type: 1,
    model_price: 0.16,
  },
  cache: {
    ...sharedRow,
    model_name: "cache-model",
    cache_ratio: 0.1,
    create_cache_ratio: 1.25,
  },
  timed: {
    ...sharedRow,
    model_name: "time-window-model",
    billing_mode: "tiered_expr",
    billing_expr:
      '((hour("Asia/Shanghai") >= 9 && hour("Asia/Shanghai") < 12) || (hour("Asia/Shanghai") >= 14 && hour("Asia/Shanghai") < 18)) ? tier("peak", p * 3 + c * 9 + cr * 0.1) : tier("off", p * 1.5 + c * 4.5 + cr * 0.05)',
  },
  expression: {
    ...sharedRow,
    model_name: "expression-model",
    billing_mode: "tiered_expr",
    billing_expr: "arbitrary()",
  },
}
export const sharedPricingResponse = (key: keyof typeof sharedRows) => ({
  success: true,
  data: [sharedRows[key]],
  group_ratio: { default: 1, priority: 2 },
  usable_group: { default: "Default", priority: "Priority" },
})

// Constructed /models/effective entries. Each upstream provides its own protocols.
export const rightCodeUpstreams = [
  {
    upstream_id: 1,
    name: "Standard",
    prefix: "/standard",
    effective_upstream_rate: 1,
    supported_protocols: ["responses" as const],
    models: [
      {
        model_id: 1,
        name: "channel-model",
        billing_mode: "tiered",
        effective_price_config: {
          tiers: [
            { max_context_length: 32000, input_price: 1, output_price: 2 },
            { input_price: 3, output_price: 6 },
          ],
        },
      },
    ],
  },
  {
    upstream_id: 2,
    name: "Premium",
    prefix: "/premium",
    effective_upstream_rate: 2,
    supported_protocols: ["messages" as const],
    models: [
      {
        model_id: 1,
        name: "channel-model",
        billing_mode: "token",
        effective_price_config: { input_price: 4, output_price: 8 },
      },
    ],
  },
]

// FoxCode channel and pricing responses, after removing their HTTP envelopes.
export const foxCodeChannels = {
  config: {
    channels: [
      {
        key: "standard",
        name: "Standard",
        models: ["channel-token"],
        groupKey: "anthropic",
        quotaMultiplier: 1,
      },
      {
        key: "priority",
        name: "Priority",
        models: ["channel-token"],
        groupKey: "openai",
        quotaMultiplier: 2,
      },
      {
        key: "missing",
        name: "Unknown multiplier",
        models: ["channel-token"],
        groupKeys: [],
      },
    ],
  },
}
export const foxCodePricing = {
  "channel-token": { times: false, input: 4, output: 8 },
}

// Constructed from the production BananaRouter pricing workflow fixtures.
export const meterModels = [
  {
    id: 1,
    modelCode: "peak-token",
    type: "llm",
    allowedPricingShapes: ["token"],
  },
  {
    id: 2,
    modelCode: "image-count",
    type: "image",
    allowedPricingShapes: ["image_count"],
  },
  {
    id: 3,
    modelCode: "duration",
    type: "video",
    allowedPricingShapes: ["video_duration"],
  },
  {
    id: 4,
    modelCode: "no-price",
    type: "image",
    allowedPricingShapes: ["image_count"],
  },
].map((model) => ({
  ...model,
  name: model.modelCode,
  aliases: [],
  vendor: "fixture",
  adapterType: "openai",
}))
export const meterGroups = {
  groups: [
    {
      id: 1,
      modelId: 1,
      modelCode: "peak-token",
      code: "standard",
      name: "Standard",
      pricingShape: "token",
      billingType: "token",
      priceInputTokens: 10,
      priceOutputTokens: 50,
      pricePeakInputTokens: 20,
      pricePeakOutputTokens: 80,
      priceBadgeType: "discount",
      priceBadgeDiscount: 40,
      inputImageFreeCount: 5,
    },
    {
      id: 5,
      modelId: 1,
      modelCode: "peak-token",
      code: "premium",
      name: "Premium",
      pricingShape: "token",
      billingType: "token",
      priceInputTokens: 30,
      priceOutputTokens: 90,
      priceInput200kTokens: 40,
      priceOutput200kTokens: 100,
    },
    {
      id: 2,
      modelId: 2,
      modelCode: "image-count",
      code: "image",
      name: "Image",
      pricingShape: "image_count",
      billingType: "per_call",
      pricePerCall: 0.243,
    },
    {
      id: 3,
      modelId: 3,
      modelCode: "duration",
      code: "video",
      name: "Video",
      pricingShape: "video_duration",
      billingType: "per_call",
      price480pPerSec: 0.08,
      price720pPerSec: 0.15,
    },
    {
      id: 4,
      modelId: 4,
      modelCode: "no-price",
      code: "unpriced",
      name: "Unpriced",
      pricingShape: "image_count",
      billingType: "per_call",
    },
  ],
}
