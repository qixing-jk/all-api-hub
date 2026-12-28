/** Protocol fixtures for account group evidence, after transport envelope checks. */
export const pmPricing = {
  groups: [
    { name: "standard", ratio: 1 },
    { name: "plus", ratio: 2 },
  ],
  models: [
    {
      model: "group-chat",
      available: false,
      billing: "per_token",
      groups: ["standard", "plus"],
      input_per_m: 2,
      output_per_m: 6,
      vendor: "Example",
    },
  ],
}

const token = {
  is_active: true,
  group_ids: [11],
  billing_mode: "token",
  input_price: 3,
  output_price: 9,
  cache_read_price: 1,
  cache_write_price: 5,
  pricing_tiers: [],
}
export const cubence = {
  plaza: {
    success: true,
    data: {
      models: [
        { ...token, model_name: "shared-chat" },
        {
          ...token,
          model_name: "shared-schedule",
          groups: [{ id: 11, schedule_enabled: true }],
        },
        {
          ...token,
          model_name: "shared-tier",
          pricing_tiers: [{ min_tokens: 1000 }],
        },
      ],
    },
  },
  groups: {
    success: true,
    data: [
      {
        id: 11,
        name: "Standard",
        multiplier: 2,
        is_active: true,
        supported_protocols: ["openai"],
      },
    ],
  },
}

export const pmSquare = {
  plan: "lite",
  total: 2,
  available: 1,
  models: [
    {
      name: "plan-chat",
      input_micro: 1000000,
      output_micro: 3000000,
      channel_count: 4,
      tiers: ["lite", "pro"],
      available_now: true,
    },
    {
      name: "plan-pro",
      input_micro: 2000000,
      output_micro: 8000000,
      channel_count: 3,
      tiers: ["pro"],
      available_now: false,
    },
  ],
}
export const pmEligible = {
  models: [
    {
      name: "plan-chat",
      input_micro: 3000000,
      output_micro: 7000000,
      channel_count: 2,
    },
  ],
}

export const apione = {
  items: [
    {
      id: "square-chat",
      groups: [
        {
          groupId: 5,
          groupName: "Value",
          multiplier: 2000,
          eligibleProviderCount: 1,
        },
      ],
      available: true,
      price: {
        inputPriceMicro: "1500000",
        outputPriceMicro: "6000000",
        cacheReadPriceMicro: "375000",
        cache5mWritePriceMicro: "1875000",
        cache1hWritePriceMicro: "3000000",
      },
    },
    {
      id: "square-video",
      available: false,
      price: {
        billingMode: "duration",
        inputPriceMicro: "100000",
        outputPriceMicro: "200000",
      },
    },
  ],
}

export const daya = [
  {
    model: "discount-chat",
    provider_name: "Example",
    protocols: ["OpenAI Chat Completions"],
    output_modalities: ["text"],
    display_discount_multiplier: 0.5,
    input_price_per_million: 2,
    output_price_per_million: 8,
    context_window: 128000,
  },
  {
    model: "image-only",
    provider_name: "Example",
    protocols: ["OpenAI Images"],
    output_modalities: ["image"],
    input_price_per_million: 3,
    output_price_per_million: 0,
  },
]
export const refable = {
  models: {
    list: [
      {
        name: "dual-price",
        provider_type: "openai",
        input_price: 5,
        output_price: 15,
        per_request_price: 0.25,
        context_length: 64000,
      },
    ],
  },
  config: { currency: { cnyRate: 6.7 } },
}
export const grsai = {
  list: [
    { id: "1", name: "credit-image", credits: 3330 },
    { id: "2", name: "variable-video", credits: null },
  ],
}
