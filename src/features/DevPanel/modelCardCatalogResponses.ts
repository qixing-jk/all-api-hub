/** Protocol fixtures for runtime lists and public catalogs. */
export const openai = { data: [{ id: "free-chat", object: "model" }] }
export const claude = { data: [], has_more: false }
export const routerPark = { data: ["park-chat"], has_more: false }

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
