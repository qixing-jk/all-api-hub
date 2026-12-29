import {
  AIHUBMIX_API_ORIGIN,
  AIMLAPI_API_BASE_URL,
  APIONE_ORIGIN,
  APIONE_SQUARE_PATH,
  BANANAROUTER_WEB_ORIGIN,
  GPTGOD_WEB_ORIGIN,
  GRSAI_CONSOLE_API_ORIGIN,
  KIMI_CONSOLE_ORIGIN,
  KIMI_GLOBAL_CONSOLE_ORIGIN,
  MIDCODE_WEB_ORIGIN,
  NANOGPT_API_ORIGIN,
  NOVITA_OPENAPI_BASE_URL,
  OPENROUTER_WEB_ORIGIN,
  REQUESTY_API_BASE_URL,
  SITE_TYPES as S,
  TRUSTED_ROUTER_API_BASE_URL,
  VERCEL_AI_GATEWAY_API_ORIGIN,
  WEIWAN_ORIGINS,
  type SiteType,
} from "~/services/accountSiteDefinitions/identifiers"
import { AIMLAPI_ENDPOINTS } from "~/services/apiService/aimlapi/constants"
import { BANANAROUTER_ENDPOINTS } from "~/services/apiService/bananarouter/constants"
import { DAHL_MODELS_ENDPOINT } from "~/services/apiService/dahl/constants"
import { DAYA_ENDPOINTS } from "~/services/apiService/daya/constants"
import { EMRANK_ENDPOINTS } from "~/services/apiService/emrank/constants"
import { FOXCODE_ENDPOINTS } from "~/services/apiService/foxcode/constants"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { GRSAI_ENDPOINTS } from "~/services/apiService/grsai/constants"
import { KRILL_ENDPOINTS } from "~/services/apiService/krill/constants"
import { MIDCODE_ENDPOINTS } from "~/services/apiService/midcode/constants"
import { PMAPI_ENDPOINTS } from "~/services/apiService/pmapi/constants"
import { PMPLAN_ENDPOINTS } from "~/services/apiService/pmplan/constants"
import { REFABLE_ENDPOINTS } from "~/services/apiService/refable/constants"
import { RELAYFOR_ENDPOINTS } from "~/services/apiService/relayfor/constants"
import { RIGHTCODE_ENDPOINTS } from "~/services/apiService/rightcode/constants"
import {
  SUB2API_AVAILABLE_CHANNELS_ENDPOINT,
  SUB2API_AVAILABLE_GROUPS_ENDPOINT,
  SUB2API_GROUP_RATES_ENDPOINT,
  SUB2API_MODEL_PLAZA_ENDPOINT,
} from "~/services/apiService/sub2api/type"
import { WEIWAN_ENDPOINTS } from "~/services/apiService/weiwan/constants"
import { XIAOEN_ENDPOINTS } from "~/services/apiService/xiaoen/constants"
import { isRecord } from "~/utils/core/object"

import { familySites, shellSites } from "./contracts"
import { AUDIT_SOURCES as sourceIds, type AuditSource } from "./report"

const envelope = {
  Data: "data",
  Upstreams: "upstreams",
  Pricing: "pricing",
} as const

type Endpoint = [
  path: string,
  source: AuditSource,
  unwrap?: (typeof envelope)[keyof typeof envelope],
]
const family: Endpoint = ["/api/pricing", sourceIds.Pricing]
const hub: Endpoint[] = [
  ["/api/available_model", sourceIds.Pricing, envelope.Data],
  ["/api/user_group_map", sourceIds.GroupList, envelope.Data],
]
const markdown: Endpoint = ["/docs/pricing.md", sourceIds.Markdown]

/** Match registered endpoint suffixes behind optional deployment prefixes. A public request can omit siteType, never infer a protocol from /models alone. */
const origins: Record<string, SiteType> = {
  ...Object.fromEntries(WEIWAN_ORIGINS.map((origin) => [origin, S.WEIWAN])),
  [APIONE_ORIGIN]: S.APIONE,
  [AIHUBMIX_API_ORIGIN]: S.AIHUBMIX,
  [OPENROUTER_WEB_ORIGIN]: S.OPENROUTER,
  [new URL(REQUESTY_API_BASE_URL).origin]: S.REQUESTY,
  [new URL(TRUSTED_ROUTER_API_BASE_URL).origin]: S.TRUSTED_ROUTER,
  [MIDCODE_WEB_ORIGIN]: S.MIDCODE,
  [GPTGOD_WEB_ORIGIN]: S.GPTGOD,
  [NANOGPT_API_ORIGIN]: S.NANOGPT,
  [AIMLAPI_API_BASE_URL]: S.AIMLAPI,
  [KIMI_CONSOLE_ORIGIN]: S.KIMI,
  [KIMI_GLOBAL_CONSOLE_ORIGIN]: S.KIMI_GLOBAL,
  [BANANAROUTER_WEB_ORIGIN]: S.BANANAROUTER,
  [GRSAI_CONSOLE_API_ORIGIN]: S.GRSAI,
  [VERCEL_AI_GATEWAY_API_ORIGIN]: S.VERCEL_AI_GATEWAY,
  [new URL(NOVITA_OPENAPI_BASE_URL).origin]: S.NOVITA,
  "https://teamorouter.com": S.TEAMO_ROUTER,
}
const endpoints: Partial<Record<SiteType, Endpoint[]>> = {
  [S.ONE_HUB]: hub,
  [S.DONE_HUB]: hub,
  [S.RIX_API]: [family],
  [S.BANANAROUTER]: [
    [BANANAROUTER_ENDPOINTS.Models, sourceIds.Models],
    [BANANAROUTER_ENDPOINTS.TokenGroups, sourceIds.Groups],
  ],
  [S.SUB2API]: [
    [SUB2API_MODEL_PLAZA_ENDPOINT, sourceIds.Plaza, envelope.Data],
    [SUB2API_AVAILABLE_CHANNELS_ENDPOINT, sourceIds.Channels, envelope.Data],
    [SUB2API_GROUP_RATES_ENDPOINT, sourceIds.GroupRates, envelope.Data],
    [
      SUB2API_AVAILABLE_GROUPS_ENDPOINT,
      sourceIds.AvailableGroups,
      envelope.Data,
    ],
  ],
  [S.OPENROUTER]: [
    ["/api/v1/models", sourceIds.Public],
    ["/api/v1/models/user", sourceIds.Personalized],
  ],
  [S.MIDCODE]: [
    [MIDCODE_ENDPOINTS.PublicChannels, sourceIds.Public],
    [MIDCODE_ENDPOINTS.Channels, sourceIds.Personalized],
  ],
  [S.KIMI]: [markdown],
  [S.KIMI_GLOBAL]: [markdown],
  [S.GPTGOD]: [
    [GPTGOD_ENDPOINTS.Groups + "/:code", sourceIds.Public, envelope.Data],
  ],
  [S.NANOGPT]: [["/api/v1/models", sourceIds.Public]],
  [S.REQUESTY]: [["/v1/models", sourceIds.Public]],
  [S.TRUSTED_ROUTER]: [["/v1/models", sourceIds.Public]],
  [S.NOVITA]: [["/openai/v1/models", sourceIds.Public]],
  [S.AIMLAPI]: [[AIMLAPI_ENDPOINTS.Models, sourceIds.Public]],
  [S.TEAMO_ROUTER]: [["/v1/models/pricing", sourceIds.Public]],
  [S.VERCEL_AI_GATEWAY]: [["/v1/models", sourceIds.Catalog]],
  [S.AIHUBMIX]: [
    ["/api/v1/models", sourceIds.Catalog],
    ["/call/mdl_info", sourceIds.Website],
  ],
  [S.CUBENCE]: [
    ["/api/model-plaza", sourceIds.CubencePlaza],
    ["/api/v1/share-groups/available", sourceIds.GroupList],
  ],
  [S.PMAPI]: [[PMAPI_ENDPOINTS.Pricing, sourceIds.Pricing, envelope.Data]],
  [S.PMPLAN]: [
    [PMPLAN_ENDPOINTS.ModelSquare, sourceIds.Square],
    [PMPLAN_ENDPOINTS.Models, sourceIds.Eligible],
  ],
  [S.APIONE]: [[APIONE_SQUARE_PATH, sourceIds.Catalog, envelope.Data]],
  [S.DAYA]: [[DAYA_ENDPOINTS.CatalogModels, sourceIds.Catalog, envelope.Data]],
  [S.REFABLE]: [
    [REFABLE_ENDPOINTS.ModelsAvailable, sourceIds.Models, envelope.Data],
    [REFABLE_ENDPOINTS.PublicConfig, sourceIds.Config, envelope.Data],
  ],
  [S.KRILL]: [
    [KRILL_ENDPOINTS.ModelPricing, sourceIds.Pricing, envelope.Data],
    [KRILL_ENDPOINTS.Channels, sourceIds.Channels, envelope.Data],
    [KRILL_ENDPOINTS.DedicatedModels, sourceIds.Dedicated, envelope.Data],
  ],
  [S.FOXCODE]: [
    [FOXCODE_ENDPOINTS.Channels, sourceIds.Channels, envelope.Data],
    [FOXCODE_ENDPOINTS.Pricing, sourceIds.Pricing, envelope.Pricing],
  ],
  [S.RELAYFOR]: [[RELAYFOR_ENDPOINTS.models, sourceIds.Models]],
  [S.RIGHT_CODE]: [
    [RIGHTCODE_ENDPOINTS.modelPricing, sourceIds.Effective, envelope.Upstreams],
  ],
  [S.QULINK]: [
    ["/api/dist/marketplace/models", sourceIds.Pricing, envelope.Data],
  ],
  [S.GRSAI]: [
    [GRSAI_ENDPOINTS.modelList, sourceIds.Catalog, envelope.Data],
    [GRSAI_ENDPOINTS.modelListV2, sourceIds.Catalog, envelope.Data],
  ],
  [S.XIAOEN]: [[XIAOEN_ENDPOINTS.Models, sourceIds.Pricing]],
  [S.EMRANK]: [[EMRANK_ENDPOINTS.Catalog, sourceIds.Catalog]],
  [S.WEIWAN]: [[WEIWAN_ENDPOINTS.Storefront, sourceIds.Pricing, envelope.Data]],
  [S.DAHL]: [[DAHL_MODELS_ENDPOINT, sourceIds.Catalog]],
}

/** Exposed to the offline matrix so dropping a secondary transport fails lint. */
export function pricingEndpoints(site: SiteType): Endpoint[] {
  if (familySites.includes(site)) return [family]
  if (shellSites.includes(site))
    return [family, ["/api/status", sourceIds.Status, envelope.Data]]
  return endpoints[site] ?? []
}

/** Extract only the relevant wire body. No URL, headers or request context reach the report. */
export function pricingWirePacket(hint: unknown, url: string, raw: unknown) {
  const { pathname, origin } = new URL(url)
  const site =
    Object.values(S).find((value) => value === hint) ?? origins[origin]
  if (!site) return
  const requestPath = pathname.replace(/\/$/, "")
  const endpoint = pricingEndpoints(site).find(([path]) =>
    site === S.GPTGOD
      ? requestPath.replace(/\/[^/]+$/, "/:code") === path
      : requestPath.endsWith(path),
  )
  if (!endpoint) return
  const [, source, unwrap] = endpoint
  let body =
    typeof raw === "string" && source !== sourceIds.Markdown
      ? (JSON.parse(raw) as unknown)
      : raw
  if (site === S.AIHUBMIX && Array.isArray(body)) body = { data: body }
  if (
    (site === S.RIX_API || site === S.AIHUBMIX || site === S.TEAMO_ROUTER) &&
    isRecord(body) &&
    isRecord(body.data)
  )
    body = body.data
  if (unwrap && isRecord(body)) {
    if (unwrap === envelope.Pricing)
      body = isRecord(body.data) ? body.data.pricing : undefined
    else body = body[unwrap]
  }
  if (site === S.QULINK && isRecord(body) && Array.isArray(body.data))
    body = body.data
  return { site, source, body }
}
