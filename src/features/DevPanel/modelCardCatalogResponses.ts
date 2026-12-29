/** Protocol fixtures for runtime lists and public catalogs. */
export const openai = { data: [{ id: "free-chat", object: "model" }] }
export const claude = { data: [], has_more: false }
export const routerPark = { data: ["park-chat"], has_more: false }

export const weiwan = {
  service: {
    models: ["storefront-call"],
    unit: "幕票",
    model_pricing: [
      {
        id: "storefront-call",
        tier: "standard",
        price_per_call: 1,
        price_milli_cny: 15,
      },
    ],
  },
}

export const dahl = { data: [{ id: "dahl-model" }] }
export const emrank = {
  data: [
    {
      id: "example/embedding",
      kind: "embedding",
      owned_by: "example",
      modelratio: 3,
      available: true,
      context_tokens: 8192,
      supported_dimensions: [1024],
    },
  ],
}
export const xiaoen = {
  runtime: { data: [{ id: "credit-call" }, { id: "unlisted-model" }] },
  prices: {
    success: true,
    data: {
      models: [
        {
          name: "credit-call",
          priceLabel: "15 credits per call",
          priceType: "call",
        },
        { name: "unavailable-model", priceLabel: "7 credits" },
      ],
    },
  },
}

export const specs = {
  data: [
    {
      id: "demo/specs",
      name: "Catalog Vision",
      context_length: 65536,
      architecture: { modality: "text+image->text", tokenizer: "Example BPE" },
      supported_parameters: [],
      benchmarks: {
        design_arena: [
          {
            arena: "Extended visual reasoning and structured output evaluation",
            category: "Document understanding",
            elo: 1234,
            rank: 4,
            win_rate: 65,
          },
          {
            arena: "Image analysis",
            category: "Multilingual",
            elo: 1288,
            rank: 2,
            win_rate: 72,
          },
        ],
      },
    },
    { id: "demo/empty", supported_parameters: [] },
  ],
  total_count: 2,
  links: { next: null },
}

export const personalizedPage = {
  data: [
    {
      id: "demo/private",
      name: "Account Search",
      pricing: {
        prompt: "0.000001",
        completion: "0.000004",
        request: "0.03",
        web_search: "0.01",
      },
      supported_parameters: ["tools", "structured_outputs"],
    },
  ],
  total_count: 1,
  links: { next: null },
}
export const fallbackPage = {
  data: [
    {
      id: "demo/public",
      name: "Public Catalog Model",
      pricing: { prompt: "0.000002", completion: "0.000005" },
    },
  ],
  total_count: 1,
  links: { next: null },
}
export const gptGodGroup = {
  code: "standard",
  multiplier: 1.5,
  pricing: [
    {
      model: "demo/credits",
      billing_type: "official",
      multiplier: 2,
      input_credits: 500,
      output_credits: 3000,
      cached_credits: 50,
    },
  ],
}

/** The group directory supplies membership independently of the priced detail. */
export function gptGodCatalogPacket(detail = gptGodGroup) {
  return {
    models: [{ model: "demo/credits" }],
    groups: [
      {
        summary: {
          code: "standard",
          name: "Standard",
          is_default: 1,
          models: ["*"],
        },
        detail,
      },
    ],
  }
}

export const nano = {
  object: "list",
  data: [
    {
      id: "demo/omni",
      pricing: {
        prompt: 1,
        completion: 3,
        cacheReadInputPer1kTokens: 0.0002,
        audio_input: 9,
        video_request: { prompt: 5, completion: 8, cached_prompt: 0.5 },
      },
      architecture: { input_modalities: ["text", "audio", "video"] },
    },
  ],
}
export const requesty = {
  data: [
    {
      id: "demo/per-token",
      input_price: "0.000002",
      output_price: "0.000007",
      cached_price: "0.0000005",
    },
  ],
}
export const trustedRouter = {
  data: [
    {
      id: "demo/prompt-tiers",
      architecture: { output_modalities: ["text"] },
      pricing: {
        prompt: "0.000001",
        completion: "0.000005",
        tiers: [
          {
            max_prompt_tokens: 100000,
            prompt: "0.000001",
            completion: "0.000005",
          },
          {
            max_prompt_tokens: null,
            prompt: "0.000002",
            completion: "0.00001",
          },
        ],
      },
    },
    {
      id: "demo/per-image",
      architecture: { output_modalities: ["image"] },
      pricing: { prompt: "0", completion: "0", image: "0.04" },
    },
  ],
}
export const novita = {
  data: [
    {
      id: "demo/direct",
      display_name: "Standard Chat",
      pricing: {
        prompt: { price_per_m_decimal: "1.25" },
        completion: { price_per_m: 50000 },
      },
      endpoints: ["openai"],
    },
    {
      id: "demo/no-output",
      pricing: {
        prompt: { price_per_m: 10000 },
        input_cache_read: { price_per_m: 2500 },
      },
    },
    {
      id: "demo/no-input",
      pricing: { completion: { price_per_m_decimal: "4.00" } },
    },
  ],
}

const columns =
  'columns={[{title:"Model"},{title:"Unit"},{title:"Input Price"},{title:"Output Price"},{title:"Cache Write Price (TTL 5 min)"},{title:"Cache Write Price (TTL 1 h)"},{title:"Context Window"}]}'
export const kimi = `<DocTable ${columns} rows={[["kimi-k2.6","1M tokens","¥6","¥20","¥8","¥12","262,144 tokens"]]} />`
export const globalDoc = `<DocTable ${columns} rows={[["kimi-k2.6","1M tokens","$1","$4","$1.25","$2","262,144 tokens"]]} />`

export const qulink = [
  ...[
    {
      route: "P46512",
      amounts: [50.292, 251.46, 5.0292, 62.865, 100.584],
      median_ttft: 3211,
      cache_hit_rate: 26.660117111717202,
    },
    {
      route: "Alternate",
      amounts: [50.292, 251.46, 0, 62.865, 201.168],
      median_ttft: 85,
      cache_hit_rate: 0,
    },
  ].map(({ route, amounts, ...metrics }) => ({
    ...metrics,
    model_name: "gpt-5.6",
    points_enabled: true,
    route_choice: route,
    provider_name: route,
    public_pricing: {
      version: 1,
      status: "complete",
      currency: "POINTS",
      kind: "tokens",
      groups: [
        {
          items: [
            "input",
            "output",
            "cache_read",
            "cache_write",
            "cache_write_1h",
          ].map((key, index) => ({
            key,
            amount: amounts[index],
            unit: "million_tokens",
          })),
        },
      ],
    },
  })),
  {
    model_name: "image",
    points_enabled: true,
    billing_type: "per_call",
    billing_mode: "fixed",
    price_currency: "POINTS",
    price_unit: "per_image",
    points_fixed_price: 1.25,
  },
]
