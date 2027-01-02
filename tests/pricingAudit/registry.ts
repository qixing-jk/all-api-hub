import { SITE_TYPES } from "~/constants/siteType"
import type { auditPackets } from "~/features/DevPanel/auditPackets"
import { gptGodCatalogPacket } from "~/features/DevPanel/modelCardCatalogResponses"
import { replayAIHubMixCatalog } from "~/features/DevPanel/modelCardLoaders"
import {
  aiHubMixResponses,
  krillResponses,
} from "~/features/DevPanel/modelCardProtocolResponses"
import type { ModelCardSample } from "~/features/DevPanel/modelCardScenarios"
import {
  createAimlApiCatalogRows,
  createAimlApiCatalogSnapshot,
} from "~/services/apiAdapters/aimlapi/modelCatalog"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import { buildBananaRouterModelCatalog } from "~/services/apiAdapters/bananarouter/modelPricing"
import { buildCubenceCatalog } from "~/services/apiAdapters/cubence/modelCatalog"
import { createDahlSnapshot } from "~/services/apiAdapters/dahl/modelPricing"
import { buildDayaCatalog } from "~/services/apiAdapters/daya/modelCatalog"
import { createEmRankSnapshot } from "~/services/apiAdapters/emrank/modelCatalog"
import { buildFoxCodeCatalog } from "~/services/apiAdapters/foxcode/modelCatalog"
import { createGptGodCatalog } from "~/services/apiAdapters/gptgod/modelCatalog"
import { buildGrsaiPricingResponse } from "~/services/apiAdapters/grsai/catalogMapping"
import { createKimiPublicCatalog } from "~/services/apiAdapters/kimiOpenPlatform/providerModelCatalog"
import { createKrillCatalogSnapshot } from "~/services/apiAdapters/krill/modelCatalog"
import { createMidcodeCatalogResponse } from "~/services/apiAdapters/midcode/modelCatalog"
import { parseMidcodeChannelCatalog } from "~/services/apiAdapters/midcode/modelCatalogProjection"
import { createNanoGptCatalog } from "~/services/apiAdapters/nanogpt/providerModelCatalog"
import { applyFamilyGroupEvidence } from "~/services/apiAdapters/newApi/account/groupEvidence"
import { normalizeApiYiModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/apiyiModelPricing"
import {
  normalizeNewApiModelPricingResponse,
  normalizeVApiModelPricingResponse,
} from "~/services/apiAdapters/newApi/pricing/modelPricingDto"
import { normalizeQulinkModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/qulinkModelPricing"
import { normalizeRixApiModelPricingResponse } from "~/services/apiAdapters/newApi/pricing/rixApiModelPricing"
import {
  bindNovitaCatalog,
  createNovitaCatalogPricingResponse,
} from "~/services/apiAdapters/novita/providerModelCatalog"
import { createOpenRouterCatalogPricingResponse } from "~/services/apiAdapters/openrouter/models/providerModelCatalog"
import { loadPmApiCatalog } from "~/services/apiAdapters/pmapi/modelCatalog"
import { buildPmplanCatalog } from "~/services/apiAdapters/pmplan/modelCatalog"
import { buildRefableCatalog } from "~/services/apiAdapters/refable/modelPricing"
import { buildRelayForPricingResponse } from "~/services/apiAdapters/relayfor/modelPricing"
import { createRequestyCatalog } from "~/services/apiAdapters/requesty/models/providerModelCatalog"
import { buildRightCodePricingResponse } from "~/services/apiAdapters/rightcode/models/catalogMapping"
import { applySub2ApiPriceEstimates } from "~/services/apiAdapters/sub2api/models/catalogPricing"
import { resolveSub2ApiKeyGroupForPriceEstimation } from "~/services/apiAdapters/sub2api/models/dashboardEstimates"
import { createSub2ApiPlazaCatalog } from "~/services/apiAdapters/sub2api/models/plazaCatalog"
import { createTeamorouterCatalogSnapshot } from "~/services/apiAdapters/teamorouter/modelCatalog"
import { createTrustedRouterCatalog } from "~/services/apiAdapters/trustedrouter/models/providerModelCatalog"
import { createWeiwanCatalog } from "~/services/apiAdapters/weiwan/modelPricing"
import { parseXiaoenPricing } from "~/services/apiAdapters/xiaoen/modelCatalog"
import { AIMLAPI_CATALOG_PRICING_URL } from "~/services/apiService/aimlapi/constants"
import { parseAimlApiModelCatalog } from "~/services/apiService/aimlapi/models"
import { parseAimlApiPrices } from "~/services/apiService/aimlapi/pricing"
import { parseSquare } from "~/services/apiService/apione/catalog"
import {
  parseBananaRouterGroups,
  parseBananaRouterModels,
} from "~/services/apiService/bananarouter/models"
import { parseCubenceModels } from "~/services/apiService/cubence/catalog"
import { parseCubenceGroups } from "~/services/apiService/cubence/keys"
import { parseDahlModels } from "~/services/apiService/dahl"
import { parseEmRankModels } from "~/services/apiService/emrank/catalog"
import { parseFoxCodeChannels } from "~/services/apiService/foxcode/catalog"
import { isGrsaiModelList } from "~/services/apiService/grsai/parsing"
import {
  parseKrillModelPricing,
  parseKrillPricingContext,
} from "~/services/apiService/krill/catalog"
import { parseKrillChannels } from "~/services/apiService/krill/keys"
import { MIDCODE_ENDPOINTS } from "~/services/apiService/midcode/constants"
import { parseNanoGptCatalog } from "~/services/apiService/nanogpt/catalog"
import { parseNovitaPublicModelCatalog } from "~/services/apiService/novita/publicModelCatalog"
import { transformModelPricing } from "~/services/apiService/oneHub/transform"
import { openRouterPersonalizedModelCatalogPageSchema } from "~/services/apiService/openrouter/personalizedModelCatalogSchemas"
import { openRouterPublicModelCatalogPageSchema } from "~/services/apiService/openrouter/publicModelCatalogSchemas"
import { parsePmApiTokenGroups } from "~/services/apiService/pmapi/keys"
import {
  parsePmplanModels,
  parsePmplanModelSquare,
} from "~/services/apiService/pmplan/models"
import { parseRefableCnyRate } from "~/services/apiService/refable/currency"
import { parseRefableAvailableModels } from "~/services/apiService/refable/models"
import { parseRequestyCatalog } from "~/services/apiService/requesty/publicModelCatalog"
import { parseSub2ApiNativeKey } from "~/services/apiService/sub2api/parsing"
import { parseTeamorouterPriceTable } from "~/services/apiService/teamorouter/models"
import { parseTrustedRouterCatalog } from "~/services/apiService/trustedrouter/publicModelCatalog"
import {
  createVercelCatalogSnapshot,
  parseVercelCatalogModel,
} from "~/services/apiService/vercelAiGateway/models"
import { KIMI_OPEN_PLATFORM_DEPLOYMENTS } from "~/services/kimiOpenPlatform/deployments"
import { parseKimiPricingDoc } from "~/services/kimiOpenPlatform/pricingDoc"
import { loadCatalogWithPublicFallback } from "~/services/modelCatalog/loader"
import type { ModelCatalogSnapshot } from "~/services/modelCatalog/snapshot"
import { MODEL_CATALOG_SCOPES as scope } from "~/services/modelList/pricingModel"
import { AUDIT_SOURCES } from "~/services/modelPricing/audit/report"
import { normalizeLiteLlmPriceTable } from "~/services/modelPricing/modelPriceTable"
import mediaPricing from "~~/tests/fixtures/newApi/mediaPricing.json"

/** Keep captured responses out of the browser bundle and use the native pricing envelope. */
export const capturedMedia = {
  site: SITE_TYPES.NEW_API,
  fixture: "new-api-media",
  source: AUDIT_SOURCES.Pricing,
  body: {
    data: mediaPricing,
    group_ratio: {},
    usable_group: {},
    success: true,
  },
  project: normalizeNewApiModelPricingResponse,
}

export type Packets = typeof auditPackets
export type Project<K extends ModelCardSample> = (
  input: Packets[K],
  source: string,
) => ModelCatalogSnapshot | Promise<ModelCatalogSnapshot>
const base = "https://preview.example.invalid"
const family = ({ pricing }: { pricing: unknown }) =>
  normalizeNewApiModelPricingResponse(pricing)
const shell: Project<"shell" | "apiyi" | "laozhang"> = (
  { pricing, status },
  source,
) => {
  // The status exchange rate is consulted only for CNY tiers.
  if (source === AUDIT_SOURCES.Status)
    pricing.ModelConditionalPricing["context-tiers"].Currency = "CNY"
  return applyFamilyGroupEvidence(
    normalizeApiYiModelPricingResponse(pricing, status),
  )
}
const banana: Project<"route" | "meters"> = (p) =>
  buildBananaRouterModelCatalog(
    parseBananaRouterModels(p.models),
    parseBananaRouterGroups(p["group-options"]),
    base,
  )
const publicPage = (body: unknown) =>
  createOpenRouterCatalogPricingResponse(
    openRouterPublicModelCatalogPageSchema.parse(body).data,
    scope.PROVIDER,
  )
const relay: Project<"relay" | "relay-error"> = (p) =>
  buildRelayForPricingResponse(p.models)
const pm = (pricing: unknown, groups?: string[]) =>
  loadPmApiCatalog(pricing, base, async () => {
    if (!groups) throw new Error("Group lookup failed")
    return parsePmApiTokenGroups(groups)
  })

/** Exercise each independent fallback with higher-priority evidence absent. */
const station: Project<"sub2api"> = (p, source) => {
  if (source === AUDIT_SOURCES.Plaza)
    return createSub2ApiPlazaCatalog(p["model-plaza"])
  const key = parseSub2ApiNativeKey({ id: 1, name: "OpenAI", group_id: 9 })
  return applySub2ApiPriceEstimates({
    models: [{ id: "gpt-5-mini" }],
    group: resolveSub2ApiKeyGroupForPriceEstimation({
      resourceId: "1",
      resolvedKey: key.key,
      keys: [key],
      groups: p["available-groups"],
    }),
    groupRates:
      source === AUDIT_SOURCES.AvailableGroups ? {} : p["group-rates"],
    pricingCatalogs:
      source === AUDIT_SOURCES.Channels
        ? { channels: p.channels }
        : source === AUDIT_SOURCES.LiteLLM
          ? {}
          : { plaza: p["model-plaza"] },
    priceTable: normalizeLiteLlmPriceTable(p.litellm),
  })
}

/** Missing group membership prevents station pricing regardless of the rate. */
function plaza(p: Packets["sub-image" | "sub-missing"], missing: boolean) {
  const models = p["model-plaza"].groups.flatMap((group) =>
    group.models.map(({ name }) => ({ id: name })),
  )
  return applySub2ApiPriceEstimates({
    models,
    group: missing ? null : { groupId: "9", groupName: "default" },
    groupRates: { 9: 0.5 },
    pricingCatalogs: { plaza: p["model-plaza"] },
    priceTable: { source: "none", models: {} },
  })
}

/** A required projection for every priced sample. No network, cache or account state. */
export const projections: {
  [K in ModelCardSample]: keyof Packets[K] extends never ? null : Project<K>
} = {
  route: banana,
  meters: banana,
  sub2api: station,
  "sub-image": (p) => plaza(p, false),
  "sub-missing": (p) => plaza(p, true),
  "sub-ids": null,
  ids: null,
  empty: null,
  routerpark: null,
  freemodel: null,
  "new-api": family,
  "six-groups": family,
  ratios: family,
  direct: family,
  requests: family,
  cache: family,
  vo: family,
  super: family,
  neo: family,
  wong: family,
  fallback: family,
  timed: family,
  unresolved: family,
  vapi: (p) => normalizeVApiModelPricingResponse(p.pricing),
  apiyi: shell,
  laozhang: shell,
  shell,
  rix: (p) => normalizeRixApiModelPricingResponse(p.pricing),
  onehub: (p) =>
    applyFamilyGroupEvidence(transformModelPricing(p.pricing, p.groups)),
  donehub: (p) =>
    applyFamilyGroupEvidence(transformModelPricing(p.pricing, p.groups, true)),
  "pm-candidates": (p) => pm(p.pricing),
  "pm-unknown": (p) => pm(p.pricing),
  "pm-empty": (p) => pm(p.pricing, []),
  "pm-unpriced": (p) => pm(p.pricing, ["standard"]),
  cubence: (p) =>
    buildCubenceCatalog(
      parseCubenceModels(p.plaza),
      parseCubenceGroups(p.groups),
    ),
  apione: (p) => buildApioneCatalog(parseSquare(p.catalog)),
  daya: (p) => buildDayaCatalog(p.catalog, base),
  refable: (p) =>
    buildRefableCatalog(
      parseRefableAvailableModels(p.models),
      base,
      parseRefableCnyRate(p.config),
    ),
  pmplan: (p) =>
    buildPmplanCatalog(
      parsePmplanModelSquare(p.square),
      parsePmplanModels(p.eligible),
      base,
    ),
  qulink: (p) =>
    normalizeQulinkModelPricingResponse({ quotes: p.pricing, mode: "points" }),
  grsai: (p) => {
    if (!isGrsaiModelList(p.catalog)) throw new Error("Invalid credit catalog")
    return buildGrsaiPricingResponse(p.catalog.list)
  },
  rightcode: (p) => buildRightCodePricingResponse(p.effective),
  foxcode: (p) =>
    buildFoxCodeCatalog(parseFoxCodeChannels(p.channels), p.pricing),
  relay,
  "relay-error": relay,
  krill: (p, source) =>
    createKrillCatalogSnapshot(
      parseKrillModelPricing(p.pricing),
      base,
      parseKrillPricingContext(
        krillResponses.settings,
        krillResponses.routes,
        source === AUDIT_SOURCES.Dedicated
          ? { data: p.dedicated }
          : krillResponses.dedicated,
      ),
      parseKrillChannels(p.channels),
    ),
  detail: (p) => publicPage(p.public),
  specs: (p) => publicPage(p.public),
  personal: (p) =>
    createOpenRouterCatalogPricingResponse(
      openRouterPersonalizedModelCatalogPageSchema.parse(p.personalized).data,
      scope.PERSONALIZED,
    ),
  "public-retry": async (p) =>
    (
      await loadCatalogWithPublicFallback({
        provider: "openrouter",
        personalized: async () => {
          throw new TypeError("Network unavailable")
        },
        publicCatalog: async () => ({
          pricing: publicPage(p["public-fallback"]),
          cacheHit: false,
        }),
      })
    ).pricing,
  reference: (p, source) =>
    source === AUDIT_SOURCES.Personalized
      ? createMidcodeCatalogResponse(
          parseMidcodeChannelCatalog(
            p.personalized,
            MIDCODE_ENDPOINTS.Channels,
          ),
          scope.PERSONALIZED,
        )
      : createMidcodeCatalogResponse(
          parseMidcodeChannelCatalog(
            p.public,
            MIDCODE_ENDPOINTS.PublicChannels,
          ),
          scope.PROVIDER,
        ),
  "reference-text": (p) =>
    createMidcodeCatalogResponse(
      parseMidcodeChannelCatalog(p.public, MIDCODE_ENDPOINTS.PublicChannels),
      scope.PROVIDER,
    ),
  kimi: (p) =>
    createKimiPublicCatalog(
      parseKimiPricingDoc(p.markdown),
      KIMI_OPEN_PLATFORM_DEPLOYMENTS.cn,
    ),
  global: (p) =>
    createKimiPublicCatalog(
      parseKimiPricingDoc(p.markdown),
      KIMI_OPEN_PLATFORM_DEPLOYMENTS.global,
    ),
  gptgod: (p) => createGptGodCatalog(gptGodCatalogPacket(p.public)),
  nano: (p) => createNanoGptCatalog(parseNanoGptCatalog(p.public)),
  requesty: (p) => createRequestyCatalog(parseRequestyCatalog(p.public)),
  trustedrouter: (p) =>
    createTrustedRouterCatalog(parseTrustedRouterCatalog(p.public)),
  novita: (p) =>
    bindNovitaCatalog(
      createNovitaCatalogPricingResponse(
        parseNovitaPublicModelCatalog(p.public),
        scope.PROVIDER,
      ),
      true,
    ),
  aihubmix: (p, source) =>
    replayAIHubMixCatalog((endpoint) =>
      endpoint === "/api/v1/models"
        ? source === AUDIT_SOURCES.Website
          ? {
              success: true,
              data: [{ model_id: "daily-window" }, { model_id: "fixed-image" }],
            }
          : p.catalog
        : source === AUDIT_SOURCES.Website && endpoint === "/call/mdl_info"
          ? p.website
          : aiHubMixResponses[endpoint],
    ),
  aiml: (p) => {
    const models = parseAimlApiModelCatalog(
      p.public,
      AIMLAPI_CATALOG_PRICING_URL,
    )
    return createAimlApiCatalogSnapshot(
      createAimlApiCatalogRows(models, parseAimlApiPrices(models)),
    )
  },
  vercel: (p) =>
    createVercelCatalogSnapshot(
      p.catalog.data.flatMap((row) => parseVercelCatalogModel(row) ?? []),
    ),
  teamo: (p) =>
    createTeamorouterCatalogSnapshot(parseTeamorouterPriceTable(p.public)),
  emrank: (p) =>
    createEmRankSnapshot(parseEmRankModels(p.catalog), "https://emrank.tech"),
  weiwan: (p) => createWeiwanCatalog(p.pricing, "https://mujian.online/"),
  dahl: (p) => createDahlSnapshot(parseDahlModels(p.catalog)),
  xiaoen: (p) => parseXiaoenPricing(p.pricing, base),
}
