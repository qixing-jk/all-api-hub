import type { AccountSiteType } from "~/constants/siteType"
import { createAccountSource } from "~/features/ModelList/catalog/modelManagementSources"
import { projectModelListMetadata } from "~/features/ModelList/catalog/modelMetadataProjection"
import { prepareModelListSource } from "~/features/ModelList/catalog/sourcePreparation"
import { createModelMetadataIndex } from "~/features/ModelList/filtering/modelCapabilityFilters"
import type { ModelListItem } from "~/features/ModelList/presentation/modelListItems"
import { accountPresentation } from "~/services/accounts/accountStorage/accountPresentation"
import {
  BANANAROUTER_WEB_ORIGIN,
  FREEMODEL_OPENAI_BASE_URL,
} from "~/services/accountSiteDefinitions/identifiers"
import { isOpenAICompatibleModelList } from "~/services/aiApi/openaiCompatible"
import { loadAIHubMixPricing } from "~/services/apiAdapters/aihubmix/models/catalog"
import {
  createAimlApiCatalogRows,
  createAimlApiCatalogSnapshot,
} from "~/services/apiAdapters/aimlapi/modelCatalog"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import { buildBananaRouterModelCatalog } from "~/services/apiAdapters/bananarouter/modelPricing"
import type { ProviderModelCatalogCapability } from "~/services/apiAdapters/contracts/providerModelCatalog"
import { buildCubenceCatalog } from "~/services/apiAdapters/cubence/modelCatalog"
import { createDahlSnapshot } from "~/services/apiAdapters/dahl/modelPricing"
import { buildDayaCatalog } from "~/services/apiAdapters/daya/modelCatalog"
import { createEmRankSnapshot } from "~/services/apiAdapters/emrank/modelCatalog"
import { buildFoxCodeCatalog } from "~/services/apiAdapters/foxcode/modelCatalog"
import { loadFreeModelCatalog } from "~/services/apiAdapters/freemodel/modelCatalog"
import {
  createGptGodCatalog,
  gptGodProviderModelCatalog,
} from "~/services/apiAdapters/gptgod/modelCatalog"
import { buildGrsaiPricingResponse } from "~/services/apiAdapters/grsai/catalogMapping"
import {
  createKimiOpenPlatformProviderModelCatalog,
  createKimiPublicCatalog,
} from "~/services/apiAdapters/kimiOpenPlatform/providerModelCatalog"
import { createKrillCatalogSnapshot } from "~/services/apiAdapters/krill/modelCatalog"
import {
  createMidcodeCatalogResponse,
  midcodeProviderModelCatalog,
} from "~/services/apiAdapters/midcode/modelCatalog"
import { parseMidcodeChannelCatalog } from "~/services/apiAdapters/midcode/modelCatalogProjection"
import {
  createNanoGptCatalog,
  nanoGptProviderModelCatalog,
} from "~/services/apiAdapters/nanogpt/providerModelCatalog"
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
import {
  createOpenRouterCatalogPricingResponse,
  openRouterProviderModelCatalog,
} from "~/services/apiAdapters/openrouter/models/providerModelCatalog"
import { loadPmApiCatalog } from "~/services/apiAdapters/pmapi/modelCatalog"
import { buildPmplanCatalog } from "~/services/apiAdapters/pmplan/modelCatalog"
import { buildRefableCatalog } from "~/services/apiAdapters/refable/modelPricing"
import { buildRelayForPricingResponse } from "~/services/apiAdapters/relayfor/modelPricing"
import {
  createRequestyCatalog,
  requestyProviderModelCatalog,
} from "~/services/apiAdapters/requesty/models/providerModelCatalog"
import { buildRightCodePricingResponse } from "~/services/apiAdapters/rightcode/models/catalogMapping"
import { createRouterParkSnapshot } from "~/services/apiAdapters/routerpark/modelCatalog"
import {
  applySub2ApiPriceEstimates,
  buildSub2ApiRuntimePricingResponse,
} from "~/services/apiAdapters/sub2api/models/catalogPricing"
import { resolveSub2ApiKeyGroupForPriceEstimation } from "~/services/apiAdapters/sub2api/models/dashboardEstimates"
import { createTeamorouterCatalogSnapshot } from "~/services/apiAdapters/teamorouter/modelCatalog"
import {
  createTrustedRouterCatalog,
  trustedRouterProviderModelCatalog,
} from "~/services/apiAdapters/trustedrouter/models/providerModelCatalog"
import { createWeiwanCatalog } from "~/services/apiAdapters/weiwan/modelPricing"
import {
  parseXiaoenPricing,
  retainRuntimeModels,
} from "~/services/apiAdapters/xiaoen/modelCatalog"
import {
  aiHubMixUserCatalogRequests,
  fetchAIHubMixModelCatalog,
  fetchAIHubMixWebsiteModels,
} from "~/services/apiService/aihubmix/modelCatalog"
import { extractAIHubMixData } from "~/services/apiService/aihubmix/transport"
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
import { parseSub2ApiRuntimeModelIds } from "~/services/apiService/sub2api/models/runtimeModels"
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
import {
  createAccountModelListSourceIdentity,
  createAccountRuntimeKeyModelListSourceIdentity,
  createPersonalizedCatalogModelListSourceIdentity,
  createProviderCatalogModelListSourceIdentity,
  type ModelListSourceIdentity,
} from "~/services/modelCatalog/sourceIdentity"
import {
  MODEL_CATALOG_SCOPES,
  MODEL_LIST_SOURCE_KINDS,
} from "~/services/modelList/pricingModel"
import { buildModelListCatalogPricingResponse } from "~/services/modelList/pricingResponse"
import { isValidProviderModelCatalogPricing } from "~/services/modelList/providerCatalogAdmission"
import { normalizeModelDescriptors } from "~/services/models/modelDescriptor"
import { API_TYPES } from "~/services/verification/aiApiVerification"

import {
  apione,
  cubence,
  daya,
  grsai,
  pmEligible,
  pmPricing,
  pmSquare,
  refable,
} from "./modelCardAccessResponses"
import * as catalogs from "./modelCardCatalogResponses"
import {
  PRICING_SAMPLES,
  routerPackets,
  stationPackets,
} from "./modelCardPricingPackets"
import * as packets from "./modelCardProtocolResponses"
import {
  emptyModels,
  foxCodeChannels,
  foxCodePricing,
  midcodeChannels,
  newApiPricing,
  openRouterPage,
  relayModels,
  rightCodeUpstreams,
  sharedChatModels,
  sharedPricingResponse,
  sixGroupPricing,
} from "./modelCardResponses"
import { modelCardFixtures, type ModelCardSample } from "./modelCardScenarios"
import { createReportPreviewAccounts } from "./reportPreviewAccounts"

/** Keep account operations disconnected while retaining each source's display policy. */
function prepareSample(
  siteType: AccountSiteType,
  name: string,
  pricing: ModelCatalogSnapshot,
  identify: (
    id: string,
  ) => ModelListSourceIdentity = createAccountModelListSourceIdentity,
) {
  const id = `preview-${siteType}`
  const account = accountPresentation.convertToDisplayData({
    ...createReportPreviewAccounts(false, 0)[0]!.account,
    id,
    site_name: name,
    site_type: siteType,
    site_url: `https://${id}.example.invalid`,
  })
  const { items } = prepareModelListSource({
    source: createAccountSource(account),
    pricing,
    sourceIdentity: identify(id),
  })
  return projectModelListMetadata(items, createModelMetadataIndex([]))
}

/** Join the model and its native route schedules just as the account adapter does. */
function routeSample(id: keyof typeof routerPackets) {
  const { models, groups } = routerPackets[id]
  return prepareSample(
    modelCardFixtures.route.site,
    modelCardFixtures.route.title,
    buildBananaRouterModelCatalog(
      parseBananaRouterModels(models),
      parseBananaRouterGroups(groups),
      `${BANANAROUTER_WEB_ORIGIN}/model-plaza`,
    ),
  )
}

/** Keep public and personalized identities distinct and fix replay timestamps. */
function providerSample(
  { source }: ProviderModelCatalogCapability,
  pricing: ModelCatalogSnapshot,
) {
  if (!isValidProviderModelCatalogPricing(pricing, source.provider))
    throw new Error("Invalid provider catalog")
  for (const row of pricing.data) {
    if (row.pricingPlan?.source.capturedAt)
      row.pricingPlan.source.capturedAt = "2026-12-14T00:00:00.000Z"
  }
  return prepareSample(
    source.provider,
    source.displayName,
    pricing,
    pricing.model_list_source.catalogScope === MODEL_CATALOG_SCOPES.PERSONALIZED
      ? createPersonalizedCatalogModelListSourceIdentity
      : () =>
          createProviderCatalogModelListSourceIdentity({
            sourceId: source.id,
            provider: source.provider,
            providerName: source.displayName,
            catalogUrl: source.catalogUrl,
          }),
  )
}

/** Validate the public wire envelope separately from the authenticated one. */
function openRouterPublic(payload: unknown) {
  const page = openRouterPublicModelCatalogPageSchema.parse(payload)
  return createOpenRouterCatalogPricingResponse(
    page.data,
    MODEL_CATALOG_SCOPES.PROVIDER,
  )
}

/** Replay a credential-scoped request without consulting storage or the public cache. */
function openRouterSample(fail: boolean) {
  return loadCatalogWithPublicFallback({
    provider: openRouterProviderModelCatalog.source.provider,
    personalized: async () => {
      if (fail) throw new TypeError("Network unavailable")
      const page = openRouterPersonalizedModelCatalogPageSchema.parse(
        catalogs.personalizedPage,
      )
      return createOpenRouterCatalogPricingResponse(
        page.data,
        MODEL_CATALOG_SCOPES.PERSONALIZED,
      )
    },
    publicCatalog: async () => ({
      pricing: openRouterPublic(catalogs.fallbackPage),
      cacheHit: false,
    }),
  })
}

/** Replay the deployment's own published table and catalog identity. */
function kimiSample(region: keyof typeof KIMI_OPEN_PLATFORM_DEPLOYMENTS) {
  const deployment = KIMI_OPEN_PLATFORM_DEPLOYMENTS[region]
  const entries = parseKimiPricingDoc(
    region === "cn" ? catalogs.kimi : catalogs.globalDoc,
  )
  return providerSample(
    createKimiOpenPlatformProviderModelCatalog(deployment.siteType),
    createKimiPublicCatalog(entries, deployment),
  )
}

/** Let the New API adapter derive token and cache prices from native ratios. */
function newApiSample(pricing: unknown) {
  return prepareSample(
    modelCardFixtures["new-api"].site,
    modelCardFixtures["new-api"].title,
    normalizeNewApiModelPricingResponse(pricing),
  )
}

/** Replay runtime discovery with the same optional dashboard and table enrichment. */
function sub2ApiSample(id: keyof typeof stationPackets) {
  const packet = stationPackets[id]
  const key = parseSub2ApiNativeKey(packet.key)
  const models = normalizeModelDescriptors(
    parseSub2ApiRuntimeModelIds(packet.runtime).map((id) => ({ id })),
  )
  return prepareSample(
    modelCardFixtures.sub2api.site,
    modelCardFixtures.sub2api.title,
    id === PRICING_SAMPLES.Ids
      ? buildSub2ApiRuntimePricingResponse(models)
      : applySub2ApiPriceEstimates({
          models,
          group: resolveSub2ApiKeyGroupForPriceEstimation({
            resourceId: String(key.id),
            resolvedKey: key.key,
            keys: [key],
            groups: id === PRICING_SAMPLES.Missing ? [] : packet.groups,
          }),
          groupRates: packet.groupRates,
          pricingCatalogs: { plaza: packet.plaza },
          priceTable:
            "priceTable" in packet
              ? packet.priceTable
              : { source: "unavailable", models: {} },
        }),
    (accountId) =>
      createAccountRuntimeKeyModelListSourceIdentity({
        accountId,
        runtimeKeyId: String(key.id),
        runtimeKeyName: key.name,
      }),
  )
}

/** Keep the provider catalog and its read-only VIP offers in separate scopes. */
function referenceSample(channels: unknown = midcodeChannels) {
  const { source } = midcodeProviderModelCatalog
  return prepareSample(
    source.provider,
    source.displayName,
    createMidcodeCatalogResponse(
      parseMidcodeChannelCatalog(channels, MIDCODE_ENDPOINTS.PublicChannels),
      MODEL_CATALOG_SCOPES.PROVIDER,
    ),
    () =>
      createProviderCatalogModelListSourceIdentity({
        sourceId: source.id,
        provider: source.provider,
        providerName: source.displayName,
      }),
  )
}

/** Replay the OpenAI-compatible data envelope before preparing an ID-only catalog. */
function runtimeSample(payload: { data: unknown }) {
  if (!isOpenAICompatibleModelList(payload.data))
    throw new Error("Invalid model list")
  return prepareRuntime(
    "ids",
    normalizeModelDescriptors(payload.data.map(({ id }) => ({ id }))),
  )
}

/** Runtime catalogs have IDs and actions even without any price evidence. */
function prepareRuntime(
  id: "ids" | "freemodel",
  models: ReturnType<typeof normalizeModelDescriptors>,
  inferenceRouteFallback?: true,
) {
  const { site, title } = modelCardFixtures[id]
  return prepareSample(
    site,
    title,
    buildModelListCatalogPricingResponse({
      models,
      source: {
        kind: MODEL_LIST_SOURCE_KINDS.CATALOG_FALLBACK,
        provider: site,
        inferenceRouteFallback,
        supportsRuntimeModelList: true,
        supportsPricing: false,
      },
    }),
    (accountId) =>
      createAccountRuntimeKeyModelListSourceIdentity({
        accountId,
        runtimeKeyId: "mock",
        runtimeKeyName: "Preview",
      }),
  )
}

/** Apply the in-memory preference to the native response before normalizing it. */
function relaySample(selected?: string, includeLocked = true) {
  return prepareSample(
    modelCardFixtures.relay.site,
    modelCardFixtures.relay.title,
    buildRelayForPricingResponse(relayModels(selected, includeLocked)),
  )
}

/** Reuse the family parser with the actual site identity and capability policy. */
function sharedSample(
  id: ModelCardSample,
  key: Parameters<typeof sharedPricingResponse>[0],
) {
  const { site, title } = modelCardFixtures[id]
  return () =>
    prepareSample(
      site,
      title,
      normalizeNewApiModelPricingResponse(sharedPricingResponse(key)),
    )
}

/** Each packet is parsed on demand within its own failure boundary. */
function accountPacket(id: ModelCardSample, parse: () => ModelCatalogSnapshot) {
  const { site, title } = modelCardFixtures[id]
  return () => prepareSample(site, title, parse())
}

/** Shared Shell-family pricing and status responses. */
function contextSample() {
  const catalog = applyFamilyGroupEvidence(
    normalizeApiYiModelPricingResponse(packets.contextPricing, {
      usd_exchange_rate: 7.3,
    }),
  )
  for (const row of catalog.data) {
    if (row.pricingPlan)
      row.pricingPlan.source.capturedAt = "2026-12-14T00:00:00.000Z"
  }
  return catalog
}

/** Replay native responses through the live parsers and fallback chain, bypassing both caches. */
export function replayAIHubMixCatalog(
  response: (endpoint: string) => unknown = (endpoint) =>
    packets.aiHubMixResponses[endpoint],
) {
  const read = async (endpoint: string) =>
    extractAIHubMixData<unknown>(response(endpoint), endpoint)
  return loadAIHubMixPricing({
    ...aiHubMixUserCatalogRequests(read),
    catalog: () => fetchAIHubMixModelCatalog(read),
    website: () => fetchAIHubMixWebsiteModels(read),
  })
}

const PM_API_SAMPLES = {
  CANDIDATES: "pm-candidates",
  EMPTY: "pm-empty",
  UNKNOWN: "pm-unknown",
  UNPRICED: "pm-unpriced",
} as const satisfies Record<string, ModelCardSample>

type PmApiSample = (typeof PM_API_SAMPLES)[keyof typeof PM_API_SAMPLES]

/** Narrow the packet ID before replaying PM-API group access. */
function isPmApiSample(id: ModelCardSample): id is PmApiSample {
  return Object.values(PM_API_SAMPLES).some((sample) => sample === id)
}

/** Replay model pricing and the independent account group lookup. */
function replayPmApiCatalog(id: PmApiSample) {
  const data =
    id === PM_API_SAMPLES.UNKNOWN
      ? { ...pmPricing, groups: [] }
      : id === PM_API_SAMPLES.UNPRICED
        ? {
            ...pmPricing,
            models: pmPricing.models.map((row) => ({
              ...row,
              input_per_m: null,
              output_per_m: null,
            })),
          }
        : pmPricing
  return loadPmApiCatalog(
    data,
    "https://preview-pmapi.example.invalid",
    async () => {
      if (id === PM_API_SAMPLES.CANDIDATES || id === PM_API_SAMPLES.UNKNOWN)
        throw new TypeError("Group lookup failed")
      return parsePmApiTokenGroups(
        id === PM_API_SAMPLES.EMPTY ? [] : ["standard"],
      )
    },
  )
}

export type SyncModelSample = Exclude<
  ModelCardSample,
  PmApiSample | "aihubmix" | "freemodel" | "personal" | "public-retry"
>
const loaders: Record<SyncModelSample, (selected?: string) => ModelListItem[]> =
  {
    [PRICING_SAMPLES.Route]: () => routeSample(PRICING_SAMPLES.Route),
    [PRICING_SAMPLES.Meters]: () => routeSample(PRICING_SAMPLES.Meters),
    ratios: sharedSample("ratios", "ratio"),
    direct: sharedSample("direct", "direct"),
    requests: sharedSample("requests", "request"),
    cache: sharedSample("cache", "cache"),
    vo: sharedSample("vo", "ratio"),
    super: sharedSample("super", "request"),
    neo: sharedSample("neo", "cache"),
    wong: sharedSample("wong", "direct"),
    fallback: sharedSample("fallback", "ratio"),
    timed: sharedSample("timed", "timed"),
    unresolved: sharedSample("unresolved", "expression"),
    rightcode: () =>
      prepareSample(
        modelCardFixtures.rightcode.site,
        modelCardFixtures.rightcode.title,
        buildRightCodePricingResponse(rightCodeUpstreams),
      ),
    foxcode: () =>
      prepareSample(
        modelCardFixtures.foxcode.site,
        modelCardFixtures.foxcode.title,
        buildFoxCodeCatalog(
          parseFoxCodeChannels(foxCodeChannels),
          foxCodePricing,
        ),
      ),
    detail: () =>
      providerSample(
        openRouterProviderModelCatalog,
        openRouterPublic(openRouterPage),
      ),
    specs: () =>
      providerSample(
        openRouterProviderModelCatalog,
        openRouterPublic(catalogs.specs),
      ),
    gptgod: () =>
      providerSample(
        gptGodProviderModelCatalog,
        createGptGodCatalog(catalogs.gptGodCatalogPacket()),
      ),
    nano: () =>
      providerSample(
        nanoGptProviderModelCatalog,
        createNanoGptCatalog(parseNanoGptCatalog(catalogs.nano)),
      ),
    requesty: () =>
      providerSample(
        requestyProviderModelCatalog,
        createRequestyCatalog(parseRequestyCatalog(catalogs.requesty)),
      ),
    trustedrouter: () =>
      providerSample(
        trustedRouterProviderModelCatalog,
        createTrustedRouterCatalog(
          parseTrustedRouterCatalog(catalogs.trustedRouter),
        ),
      ),
    kimi: () => kimiSample("cn"),
    global: () => kimiSample("global"),
    novita: accountPacket("novita", () =>
      bindNovitaCatalog(
        createNovitaCatalogPricingResponse(
          parseNovitaPublicModelCatalog(catalogs.novita),
          MODEL_CATALOG_SCOPES.PROVIDER,
        ),
        true,
      ),
    ),
    "new-api": () => newApiSample(newApiPricing),
    "six-groups": () => newApiSample(sixGroupPricing),
    [PRICING_SAMPLES.Plaza]: () => sub2ApiSample(PRICING_SAMPLES.Plaza),
    [PRICING_SAMPLES.Image]: () => sub2ApiSample(PRICING_SAMPLES.Image),
    [PRICING_SAMPLES.Missing]: () => sub2ApiSample(PRICING_SAMPLES.Missing),
    [PRICING_SAMPLES.Ids]: () => sub2ApiSample(PRICING_SAMPLES.Ids),
    cubence: accountPacket("cubence", () =>
      buildCubenceCatalog(
        parseCubenceModels(cubence.plaza),
        parseCubenceGroups(cubence.groups),
      ),
    ),
    apione: accountPacket("apione", () =>
      buildApioneCatalog(parseSquare(apione)),
    ),
    daya: accountPacket("daya", () =>
      buildDayaCatalog(daya, "https://preview-daya.example.invalid"),
    ),
    refable: accountPacket("refable", () =>
      buildRefableCatalog(
        parseRefableAvailableModels(refable.models),
        "https://preview-refable.example.invalid",
        parseRefableCnyRate(refable.config),
      ),
    ),
    pmplan: accountPacket("pmplan", () =>
      buildPmplanCatalog(
        parsePmplanModelSquare(pmSquare),
        parsePmplanModels(pmEligible),
        "https://preview-pmplan.example.invalid",
      ),
    ),
    qulink: accountPacket("qulink", () =>
      normalizeQulinkModelPricingResponse({
        quotes: catalogs.qulink,
        mode: "points",
      }),
    ),
    grsai: accountPacket("grsai", () => {
      if (!isGrsaiModelList(grsai)) throw new Error("Invalid credit catalog")
      return buildGrsaiPricingResponse(grsai.list)
    }),
    vapi: accountPacket("vapi", () =>
      normalizeVApiModelPricingResponse(packets.vApiPricing),
    ),
    apiyi: accountPacket("apiyi", contextSample),
    laozhang: accountPacket("laozhang", contextSample),
    shell: accountPacket("shell", contextSample),
    rix: accountPacket("rix", () =>
      normalizeRixApiModelPricingResponse(packets.rixPricing),
    ),
    onehub: accountPacket("onehub", () =>
      applyFamilyGroupEvidence(
        transformModelPricing(packets.oneHubModels, packets.hubGroups),
      ),
    ),
    donehub: accountPacket("donehub", () =>
      applyFamilyGroupEvidence(
        transformModelPricing(packets.doneHubModels, packets.hubGroups, true),
      ),
    ),
    krill: accountPacket("krill", () => {
      const { pricing, settings, routes, dedicated, channels } =
        packets.krillResponses
      return createKrillCatalogSnapshot(
        parseKrillModelPricing(pricing),
        "https://preview-krill.example.invalid",
        parseKrillPricingContext(settings, routes, dedicated),
        parseKrillChannels(channels),
      )
    }),
    aiml: accountPacket("aiml", () => {
      const models = parseAimlApiModelCatalog(
        packets.aimlCatalog,
        AIMLAPI_CATALOG_PRICING_URL,
      )
      return createAimlApiCatalogSnapshot(
        createAimlApiCatalogRows(models, parseAimlApiPrices(models)),
      )
    }),
    vercel: accountPacket("vercel", () =>
      createVercelCatalogSnapshot(
        packets.vercelModels.data.flatMap(
          (row) => parseVercelCatalogModel(row) ?? [],
        ),
      ),
    ),
    teamo: accountPacket("teamo", () =>
      createTeamorouterCatalogSnapshot(
        parseTeamorouterPriceTable(packets.teamoPricing),
      ),
    ),
    "reference-text": () => referenceSample(packets.textReferences),
    relay: relaySample,
    "relay-error": () => relaySample(undefined, false),
    reference: () => referenceSample(),
    weiwan: accountPacket("weiwan", () =>
      createWeiwanCatalog(catalogs.weiwan, "https://mujian.online/"),
    ),
    dahl: accountPacket("dahl", () =>
      createDahlSnapshot(parseDahlModels(catalogs.dahl)),
    ),
    emrank: accountPacket("emrank", () =>
      createEmRankSnapshot(
        parseEmRankModels(catalogs.emrank),
        "https://emrank.tech",
      ),
    ),
    xiaoen: accountPacket("xiaoen", () => {
      const { runtime, prices } = catalogs.xiaoen
      if (!isOpenAICompatibleModelList(runtime.data))
        throw new Error("Invalid model list")
      return retainRuntimeModels(
        parseXiaoenPricing(prices, "https://preview-xiaoen.example.invalid"),
        normalizeModelDescriptors(runtime.data),
      )
    }),
    routerpark: accountPacket("routerpark", () =>
      createRouterParkSnapshot(catalogs.routerPark),
    ),
    ids: () => runtimeSample(sharedChatModels),
    empty: () => runtimeSample(emptyModels),
  }

export type LoadedModelCardSample =
  (typeof modelCardFixtures)[ModelCardSample] & {
    id: ModelCardSample
    items: ModelListItem[]
    failed: boolean
  }

/** Replay each response separately so a malformed packet cannot hide other sites. */
export function loadModelCardSample(
  id: SyncModelSample,
  selected?: string,
): LoadedModelCardSample
export function loadModelCardSample(
  id: ModelCardSample,
  selected?: string,
): LoadedModelCardSample | Promise<LoadedModelCardSample>
export function loadModelCardSample(id: ModelCardSample, selected?: string) {
  const fixture = modelCardFixtures[id]
  const result = (
    items: ModelListItem[],
    allowEmpty = id === "empty",
  ): LoadedModelCardSample => ({
    id,
    ...fixture,
    items,
    failed: !items.length && !allowEmpty,
  })
  const failed = () => result([], false)
  if (isPmApiSample(id)) {
    return replayPmApiCatalog(id)
      .then((catalog) =>
        result(prepareSample(fixture.site, fixture.title, catalog)),
      )
      .catch(failed)
  }
  if (id === "personal" || id === "public-retry") {
    return openRouterSample(id === "public-retry")
      .then(({ pricing, personalizedFailure }) => {
        const sample = result(
          providerSample(openRouterProviderModelCatalog, pricing),
        )
        return personalizedFailure
          ? {
              ...sample,
              variant: "Public fallback · " + personalizedFailure.category,
            }
          : sample
      })
      .catch(failed)
  }
  if (id === "freemodel") {
    return loadFreeModelCatalog(
      FREEMODEL_OPENAI_BASE_URL,
      async () => {
        throw new Error("Console unavailable")
      },
      async ({ apiType }) => {
        const { data } =
          apiType === API_TYPES.ANTHROPIC ? catalogs.claude : catalogs.openai
        if (!isOpenAICompatibleModelList(data))
          throw new Error("Invalid model list")
        return data.map(({ id }) => id)
      },
    )
      .then((catalog) => {
        if (Array.isArray(catalog)) return result(prepareRuntime(id, catalog))
        return {
          ...result(
            prepareRuntime(id, catalog.models, catalog.inferenceRouteFallback),
          ),
          variant: "Inference route fallback",
        }
      })
      .catch(failed)
  }
  if (id === "aihubmix") {
    return replayAIHubMixCatalog()
      .then((pricing) =>
        result(
          prepareSample(
            modelCardFixtures.aihubmix.site,
            fixture.title,
            pricing,
          ),
          pricing.model_list_source?.kind ===
            MODEL_LIST_SOURCE_KINDS.USER_SCOPED,
        ),
      )
      .catch(failed)
  }
  try {
    return result(loaders[id](selected))
  } catch {
    return failed()
  }
}
