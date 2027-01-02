import {
  SITE_TYPES,
  type SiteType,
} from "~/services/accountSiteDefinitions/identifiers"

/** Primary membership is independent of available fixtures. Missing sites stay visible. */
export const modelCardShapes = {
  "01": {
    label: "Common ratios",
    sites: [
      SITE_TYPES.ONE_API,
      SITE_TYPES.NEW_API,
      SITE_TYPES.MODELFLARE,
      SITE_TYPES.ANYROUTER,
      SITE_TYPES.VELOERA,
      SITE_TYPES.VO_API,
      SITE_TYPES.SUPER_API,
      SITE_TYPES.NEO_API,
      SITE_TYPES.WONG_GONGYI,
      SITE_TYPES.UNKNOWN,
    ],
  },
  "02": {
    label: "Protocol variants",
    sites: [
      SITE_TYPES.V_API,
      SITE_TYPES.APIYI,
      SITE_TYPES.LAOZHANG,
      SITE_TYPES.SHELL_API,
      SITE_TYPES.RIX_API,
      SITE_TYPES.ONE_HUB,
      SITE_TYPES.DONE_HUB,
    ],
  },
  "03": {
    label: "Group access",
    sites: [SITE_TYPES.PMAPI, SITE_TYPES.CUBENCE],
  },
  "04": {
    label: "Mixed routes",
    sites: [SITE_TYPES.BANANAROUTER, SITE_TYPES.RIGHT_CODE, SITE_TYPES.FOXCODE],
  },
  "05": {
    label: "Bindings and preferences",
    sites: [SITE_TYPES.SUB2API, SITE_TYPES.RELAYFOR, SITE_TYPES.KRILL],
  },
  "06": {
    label: "Catalog details",
    sites: [
      SITE_TYPES.OPENROUTER,
      SITE_TYPES.NANOGPT,
      SITE_TYPES.GPTGOD,
      SITE_TYPES.KIMI,
      SITE_TYPES.KIMI_GLOBAL,
      SITE_TYPES.REQUESTY,
      SITE_TYPES.TRUSTED_ROUTER,
      SITE_TYPES.NOVITA,
    ],
  },
  "07": {
    label: "Unit and mixed pricing",
    sites: [
      SITE_TYPES.APIONE,
      SITE_TYPES.DAYA,
      SITE_TYPES.REFABLE,
      SITE_TYPES.PMPLAN,
      SITE_TYPES.QULINK,
      SITE_TYPES.WEIWAN,
      SITE_TYPES.GRSAI,
    ],
  },
  "08": {
    label: "Meters and references",
    sites: [
      SITE_TYPES.AIHUBMIX,
      SITE_TYPES.AIMLAPI,
      SITE_TYPES.VERCEL_AI_GATEWAY,
      SITE_TYPES.TEAMO_ROUTER,
      SITE_TYPES.MIDCODE,
    ],
  },
  "09": {
    label: "Native quota",
    sites: [SITE_TYPES.DAHL, SITE_TYPES.EMRANK, SITE_TYPES.XIAOEN],
  },
  "10": {
    label: "IDs and unavailable sources",
    sites: [
      SITE_TYPES.SHAREDCHAT,
      SITE_TYPES.FREEMODEL,
      SITE_TYPES.ROUTERPARK,
      SITE_TYPES.VO_API_V2,
      SITE_TYPES.NOFXONE,
      SITE_TYPES.WORKBUDDY,
      SITE_TYPES.CLI_PROXY_API,
      SITE_TYPES.OCTOPUS,
      SITE_TYPES.AXON_HUB,
      SITE_TYPES.CLAUDE_CODE_HUB,
      SITE_TYPES.OMNIROUTE,
      SITE_TYPES.GPT_LOAD,
      SITE_TYPES.MAGPIE,
    ],
  },
} satisfies Record<string, { label: string; sites: SiteType[] }>

/** Same wire contract, evaluated with each registered site's own capabilities. */
function sharedPricing(
  site: (typeof modelCardShapes)["01"]["sites"][number],
  variant: string,
) {
  return {
    site,
    title: site,
    variant: "Shared protocol · " + variant,
    scope: "Account",
  }
}

/** Protocol-derived variants use the same title and scope in every preview. */
function protocol<T extends SiteType>(
  site: T,
  title: string,
  variant: string,
  scope = "Account",
) {
  return { site, title, variant, scope }
}

/** Protocol examples, fixed against the 2026-12-14 adapter contracts. */
export const modelCardFixtures = {
  "six-groups": protocol(
    SITE_TYPES.NEW_API,
    "New API",
    "Six groups · unequal ratios",
  ),
  route: {
    site: SITE_TYPES.BANANAROUTER,
    title: "BananaRouter",
    variant: "Mixed routes",
    scope: "Account",
  },
  detail: {
    site: SITE_TYPES.OPENROUTER,
    title: "OpenRouter",
    variant: "Model details",
    scope: "Public",
  },
  "new-api": {
    site: SITE_TYPES.NEW_API,
    title: "New API",
    variant: "Token ratios",
    scope: "Account",
  },
  sub2api: {
    site: SITE_TYPES.SUB2API,
    title: "Sub2API",
    variant: "Key-bound prices",
    scope: "Runtime key",
  },
  relay: {
    site: SITE_TYPES.RELAYFOR,
    title: "RelayFor",
    variant: "Save and session lock",
    scope: "Account",
  },
  "relay-error": {
    site: SITE_TYPES.RELAYFOR,
    title: "RelayFor",
    variant: "Save rejected",
    scope: "Account",
  },
  reference: {
    site: SITE_TYPES.MIDCODE,
    title: "MidCode",
    variant: "VIP reference",
    scope: "Public",
  },
  ids: {
    site: SITE_TYPES.SHAREDCHAT,
    title: "SharedChat",
    variant: "ID only",
    scope: "Runtime key",
  },
  ratios: sharedPricing(SITE_TYPES.ONE_API, "Unequal ratios"),
  direct: sharedPricing(SITE_TYPES.MODELFLARE, "Direct prices"),
  requests: sharedPricing(SITE_TYPES.ANYROUTER, "Per call"),
  cache: sharedPricing(SITE_TYPES.VELOERA, "Cache rates"),
  vo: sharedPricing(SITE_TYPES.VO_API, "Unequal ratios"),
  super: sharedPricing(SITE_TYPES.SUPER_API, "Per call"),
  neo: sharedPricing(SITE_TYPES.NEO_API, "Cache rates"),
  wong: sharedPricing(SITE_TYPES.WONG_GONGYI, "Direct prices"),
  fallback: sharedPricing(SITE_TYPES.UNKNOWN, "Unequal ratios"),
  unresolved: sharedPricing(SITE_TYPES.NEW_API, "Unparsed expression"),
  meters: {
    site: SITE_TYPES.BANANAROUTER,
    title: "BananaRouter",
    variant: "Peak, image, duration and missing rates",
    scope: "Account",
  },
  rightcode: {
    site: SITE_TYPES.RIGHT_CODE,
    title: "RightCode",
    variant: "Tier estimate and protocol change",
    scope: "Account",
  },
  foxcode: {
    site: SITE_TYPES.FOXCODE,
    title: "FoxCode",
    variant: "Channel multipliers and missing rate",
    scope: "Account",
  },
  "pm-candidates": protocol(
    SITE_TYPES.PMAPI,
    "PM-API",
    "Group query failed · published ratios",
  ),
  "pm-unknown": protocol(
    SITE_TYPES.PMAPI,
    "PM-API",
    "Group query failed · no ratios",
  ),
  "pm-empty": protocol(SITE_TYPES.PMAPI, "PM-API", "No usable groups"),
  "pm-unpriced": protocol(
    SITE_TYPES.PMAPI,
    "PM-API",
    "Usable group without rates",
  ),
  cubence: protocol(
    SITE_TYPES.CUBENCE,
    "Cubence",
    "Shared group · flat, scheduled and tiered",
  ),
  apione: protocol(
    SITE_TYPES.APIONE,
    "APIONE",
    "USD reference rates and variable billing",
    "Public",
  ),
  daya: protocol(
    SITE_TYPES.DAYA,
    "Daya",
    "Discounted tokens and image placeholder",
    "Public",
  ),
  refable: protocol(
    SITE_TYPES.REFABLE,
    "Refable",
    "Separate per-request groups",
  ),
  pmplan: protocol(
    SITE_TYPES.PMPLAN,
    "PM-Plan",
    "Channel minima and plan access",
  ),
  qulink: protocol(SITE_TYPES.QULINK, "Qulink", "Points per million tokens"),
  grsai: protocol(
    SITE_TYPES.GRSAI,
    "Grsai",
    "Credit conversion and variable cost",
  ),
  vapi: protocol(SITE_TYPES.V_API, "V-API", "Group names and access"),
  apiyi: protocol(
    SITE_TYPES.APIYI,
    "APIyi",
    "Shared protocol · Inclusive tier boundary",
  ),
  laozhang: protocol(
    SITE_TYPES.LAOZHANG,
    "LaoZhang",
    "Shared protocol · Unknown cache basis",
  ),
  shell: protocol(
    SITE_TYPES.SHELL_API,
    "Shell API",
    "Shared protocol · Above threshold",
  ),
  rix: protocol(SITE_TYPES.RIX_API, "Rix API", "Text, audio and image tokens"),
  onehub: protocol(
    SITE_TYPES.ONE_HUB,
    "OneHub",
    "Input and output per request",
  ),
  donehub: protocol(
    SITE_TYPES.DONE_HUB,
    "DoneHub",
    "Long context and cache lifetimes",
  ),
  "sub-image": protocol(
    SITE_TYPES.SUB2API,
    "Sub2API",
    "Independent image rate and table estimate",
    "Runtime key",
  ),
  "sub-missing": protocol(
    SITE_TYPES.SUB2API,
    "Sub2API",
    "Group missing",
    "Runtime key",
  ),
  "sub-ids": protocol(
    SITE_TYPES.SUB2API,
    "Sub2API",
    "IDs without pricing",
    "Runtime key",
  ),
  krill: protocol(SITE_TYPES.KRILL, "Krill", "Route and channel included"),
  aihubmix: protocol(
    SITE_TYPES.AIHUBMIX,
    "AIHubMix",
    "Daily promotion",
    "Public",
  ),
  aiml: protocol(
    SITE_TYPES.AIMLAPI,
    "AIMLAPI",
    "Unpriced tool charge",
    "Public",
  ),
  vercel: protocol(
    SITE_TYPES.VERCEL_AI_GATEWAY,
    "Vercel AI Gateway",
    "Video settings required",
    "Public",
  ),
  teamo: protocol(
    SITE_TYPES.TEAMO_ROUTER,
    "TeamoRouter",
    "Charge and official prices",
    "Public",
  ),
  "reference-text": protocol(
    SITE_TYPES.MIDCODE,
    "MidCode",
    "Text and missing VIP prices",
    "Public",
  ),
  freemodel: protocol(
    SITE_TYPES.FREEMODEL,
    "FreeModel",
    "Key-visible IDs",
    "Runtime key",
  ),
  routerpark: protocol(
    SITE_TYPES.ROUTERPARK,
    "Router Park",
    "Pricing disabled",
    "Public",
  ),
  weiwan: protocol(
    SITE_TYPES.WEIWAN,
    "Weiwan",
    "Storefront tickets and CNY per call",
  ),
  dahl: protocol(SITE_TYPES.DAHL, "Dahl", "1:1 Token usage", "Public"),
  emrank: protocol(
    SITE_TYPES.EMRANK,
    "EMRank",
    "Input multiplier and free output",
  ),
  xiaoen: protocol(
    SITE_TYPES.XIAOEN,
    "XiaoEn",
    "Native label and missing price",
  ),
  specs: protocol(
    SITE_TYPES.OPENROUTER,
    "OpenRouter",
    "Specifications and empty parameters",
    "Public",
  ),
  personal: protocol(
    SITE_TYPES.OPENROUTER,
    "OpenRouter",
    "Request and search fees",
    "Personalized",
  ),
  "public-retry": protocol(
    SITE_TYPES.OPENROUTER,
    "OpenRouter",
    "Personalized request",
    "Public",
  ),
  gptgod: protocol(
    SITE_TYPES.GPTGOD,
    "GPT-GOD",
    "Group credit rates",
    "Public",
  ),
  nano: protocol(
    SITE_TYPES.NANOGPT,
    "NanoGPT",
    "Audio tokens and video conditions",
    "Public",
  ),
  kimi: protocol(SITE_TYPES.KIMI, "Kimi", "CNY · Cache lifetimes", "Public"),
  global: protocol(
    SITE_TYPES.KIMI_GLOBAL,
    "Kimi Global",
    "USD · Cache lifetimes",
    "Public",
  ),
  requesty: protocol(SITE_TYPES.REQUESTY, "Requesty", "Per token", "Public"),
  trustedrouter: protocol(
    SITE_TYPES.TRUSTED_ROUTER,
    "TrustedRouter",
    "Lowest route price and prompt tiers",
    "Public",
  ),
  novita: protocol(
    SITE_TYPES.NOVITA,
    "Novita",
    "Per million and incomplete rates",
  ),
  timed: sharedPricing(
    SITE_TYPES.NEW_API,
    "Time windows and group multipliers",
  ),
  empty: {
    site: SITE_TYPES.SHAREDCHAT,
    title: "SharedChat",
    variant: "Empty response",
    scope: "Runtime key",
  },
} as const satisfies Record<
  string,
  { site: SiteType; title: string; variant: string; scope: string }
>

export type ModelCardSample = keyof typeof modelCardFixtures
export const mixedSamples = Object.keys(modelCardFixtures) as ModelCardSample[]

export const MODEL_CARD_SCENARIO_IDS = {
  CHANNELS: "channels",
  MIXED: "mixed",
  BOUNDARIES: "boundaries",
  ROUTES: "routes",
  DETAILS: "details",
  TOKENS: "tokens",
} as const

/** Drawer presets. The original focused samples remain available in the workbench. */
export const modelCardPresets = [
  {
    id: MODEL_CARD_SCENARIO_IDS.CHANNELS,
    label: "Groups & routes",
    description:
      "Item 149 · Switch six groups, compare routes and inspect read-only quotes.",
    samples: [
      "six-groups",
      "route",
      "rightcode",
      "foxcode",
      "pm-candidates",
      "sub2api",
      "krill",
      "relay",
      "relay-error",
      "reference",
    ],
  },
  {
    id: MODEL_CARD_SCENARIO_IDS.MIXED,
    label: "All sites",
    description: "Browse every source by site type and card shape.",
    samples: mixedSamples,
  },
  {
    id: MODEL_CARD_SCENARIO_IDS.BOUNDARIES,
    label: "Edge cases",
    description:
      "Check missing prices, empty catalogs and sites without a model source.",
    samples: [
      "unresolved",
      "foxcode",
      "pm-unknown",
      "pm-empty",
      "pm-unpriced",
      "sub-missing",
      "ids",
      "empty",
    ],
  },
] as const satisfies readonly {
  id: string
  label: string
  description: string
  samples: readonly ModelCardSample[]
}[]

export const modelCardScenarios = [
  ...modelCardPresets,
  {
    id: MODEL_CARD_SCENARIO_IDS.ROUTES,
    label: "Route cards",
    samples: ["route"],
  },
  {
    id: MODEL_CARD_SCENARIO_IDS.DETAILS,
    label: "Detail cards",
    samples: ["detail"],
  },
  {
    id: MODEL_CARD_SCENARIO_IDS.TOKENS,
    label: "Token pricing",
    samples: ["new-api", "sub2api"],
  },
] as const
export type ModelCardScenario = (typeof modelCardScenarios)[number]
