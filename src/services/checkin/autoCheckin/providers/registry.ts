import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_ACCOUNT_LOGIN_MODES,
  CHECK_IN_DISCOVERY_PRIORITIES,
  type CheckInAccountLoginMode,
} from "~/constants/checkIn"
import {
  AI_ROUTER_API_ORIGIN,
  AI_ROUTER_ORIGINS,
  GENIUS_PROGRAMMER_CONSOLE_ORIGIN,
} from "~/constants/deploymentApiOrigins"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  AGENT_ROUTER_ORIGINS,
  ANYROUTER_CONSOLE,
  isQulinkBaseUrl,
  isStellaisleDeployment,
} from "~/services/accountSiteDefinitions/deployments"
import {
  A6API_FREE_TOKEN_CHECK_IN_PAGE,
  A6API_ORIGIN,
  HANHEGUFEI_CHECK_IN_PAGE_PATH,
  HANHEGUFEI_ORIGIN,
  HUBWAY_ORIGIN,
  KAKOU_AI_CHECK_IN_PAGE,
  KAKOU_AI_ORIGINS,
  LOXO_ORIGIN,
  SUIXIANG_CHECK_IN_PAGE,
  SUIXIANG_ORIGINS,
  VC_CHECK_IN_PAGE_PATH,
  VC_ORIGIN,
  WORKBUDDY_WEB_ORIGIN,
  XMIAOM_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { getSub2ApiBrowserSessionPolicy } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { EMRANK_ENDPOINTS } from "~/services/apiService/emrank/constants"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import {
  A6API_FREE_TOKEN_CHECKIN_ENDPOINT,
  A6API_FREE_TOKEN_RESET_TIME_ZONE,
} from "~/services/apiService/newApiFamily/variants/a6apiFreeTokenConfig"
import {
  FREEGG_ALLOWANCE_RESET_TIME_ZONE,
  FREEGG_DAILY_ALLOWANCE_ORIGINS,
} from "~/services/apiService/newApiFamily/variants/freeggDailyAllowanceConfig"
import {
  INFISTAR_REWARDS_ORIGIN,
  INFISTAR_REWARDS_PAGE,
  INFISTAR_REWARDS_STATUS,
} from "~/services/apiService/newApiFamily/variants/infistarRewardsProtocol"
import {
  XINGYA_CHECK_IN_ORIGINS,
  XINGYA_CHECK_IN_STATUS_ENDPOINT,
} from "~/services/apiService/newApiFamily/variants/xingyaCheckInProtocol"
import { XMIAOM_DAILY_REWARD } from "~/services/apiService/newApiFamily/variants/xmiaomCheckInProtocol"
import { PMAPI_ENDPOINTS } from "~/services/apiService/pmapi/constants"
import { ROUTERPARK_ENDPOINTS } from "~/services/apiService/routerpark/constants"
import {
  API_KEY_CASA_CHECK_IN_RESET_TIME_ZONE,
  createApiKeyCasaDailyCheckInStatusEndpoint,
} from "~/services/apiService/sub2api/checkin/apiKeyCasaCheckInProtocol"
import {
  createBaiApiCheckInStatusEndpoint,
  resolveBaiApiCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/baiApiCheckInProtocol"
import { getChatflowsCheckInPeriod } from "~/services/apiService/sub2api/checkin/chatflowsCheckInProtocol"
import {
  createDaiguaCheckInStatusEndpoint,
  DAIGUA_CHECK_IN_PAGE_PATH,
  resolveDaiguaCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/daiguaCheckInProtocol"
import {
  createFreeApiDailyCheckInStatusEndpoint,
  resolveFreeApiCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/freeApiCheckInProtocol"
import {
  GOGOGO_CHECK_IN_SOURCE,
  GOGOGO_CHECK_IN_STATUS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/gogogoCheckInProtocol"
import {
  createGugugaCheckInStatusEndpoint,
  GUGUGA_CHECK_IN_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/gugugaCheckInProtocol"
import {
  HUBWAY_CHECK_IN_RESET_TIME_ZONE,
  HUBWAY_CHECK_IN_STATUS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/hubwayCheckInProtocol"
import { JARVIS_AI_STATUS_PATH } from "~/services/apiService/sub2api/checkin/jarvisAiCheckInProtocol"
import { KAKOU_AI_CHECK_IN_STATUS } from "~/services/apiService/sub2api/checkin/kakouAiCheckInProtocol"
import {
  LINXI_DEFAULT_RESET_TIME_ZONE,
  linxiStatusRoute,
} from "~/services/apiService/sub2api/checkin/linxiCheckInProtocol"
import { createLoxoCheckInStatusEndpoint } from "~/services/apiService/sub2api/checkin/loxoCheckInProtocol"
import {
  LUNA_AI_CHECK_IN_PAGE_PATH,
  LUNA_AI_POINTS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/lunaAiCheckInProtocol"
import {
  createNexaVlinksCheckInStatusEndpoint,
  NEXAVLINKS_CHECK_IN_PAGE_PATH,
  resolveNexaVlinksCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/nexavlinksCheckInProtocol"
import {
  OPEN_MINDS_ORIGIN,
  OPEN_MINDS_PAGE_PATH,
  OPEN_MINDS_RESET_TIME_ZONE,
  OPEN_MINDS_STATUS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/openMindsCheckInProtocol"
import {
  rootCheckInStatusRoute,
  YBO_CHECK_IN_RESET_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/rootCheckInProtocol"
import {
  OMNIAI_RESET_TIME_ZONE,
  STANDALONE_CHECK_IN_STATUS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/standaloneCheckInProtocol"
import {
  SUIXIANG_CHECK_IN_RESET_TIME_ZONE,
  SUIXIANG_CHECK_IN_STATUS,
} from "~/services/apiService/sub2api/checkin/suixiangCheckInProtocol"
import {
  TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
  tokenFutureStatusRoute,
} from "~/services/apiService/sub2api/checkin/tokenFutureCheckInProtocol"
import {
  createToolcodeCheckInStatusEndpoint,
  resolveToolcodeCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/toolcodeCheckInProtocol"
import {
  createUserCheckInEndpoint,
  createUserCheckInStatusEndpoint,
  createUserDailyCheckInStatusEndpoint,
  resolveUserCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/userCheckInProtocol"
import {
  createVcCheckInStatusEndpoint,
  VC_CHECK_IN_RESET_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/vcCheckInProtocol"
import {
  createXingchiDailyCheckInStatusEndpoint,
  resolveXingchiCheckInTimezone,
} from "~/services/apiService/sub2api/checkin/xingchiCheckInProtocol"
import {
  createXishuApiStatusEndpoint,
  XISHU_SOURCE_NAME,
} from "~/services/apiService/sub2api/checkin/xishuApiCheckInProtocol"
import { zdxjlStatusRoute } from "~/services/apiService/sub2api/checkin/zdxjlCheckInProtocol"
import { HTTP_METHODS } from "~/services/apiTransport/httpMethods"
import type { AuthTypeEnum } from "~/types/auth"
import type { CheckInMethodId, PersistedCheckInMethodId } from "~/types/checkIn"
import { formatLocalMonthKey } from "~/utils/core/dayKey"

import type { AutoCheckinProvider } from "./contracts"

/** Frozen migration boundary; future method IDs must not be added here. */
const PRE_REGISTRY_AUTO_CHECKIN_METHOD_IDS = [
  AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
  AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
  AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn,
  AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
  AUTO_CHECKIN_METHOD_IDS.VoApiV2DailyCheckIn,
] as const satisfies readonly CheckInMethodId[]

const CHECK_IN_METHOD_ID_SET = new Set<string>(
  Object.values(AUTO_CHECKIN_METHOD_IDS),
)

export const AUTO_CHECKIN_METHOD_SOURCE_KINDS = {
  Official: "official",
  ThirdParty: "third-party",
} as const

type AutoCheckinMethodSource =
  | {
      readonly kind: typeof AUTO_CHECKIN_METHOD_SOURCE_KINDS.Official
    }
  | {
      readonly kind: typeof AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty
      readonly sourceName: string
    }

const OFFICIAL_CHECK_IN_METHOD_SOURCE = {
  kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.Official,
} as const satisfies AutoCheckinMethodSource

/** Returns whether a persisted value names a registered check-in method. */
export function isCheckInMethodId(value: unknown): value is CheckInMethodId {
  return typeof value === "string" && CHECK_IN_METHOD_ID_SET.has(value)
}

/** Verified, read-only protocol clues; never execution endpoints. */
export interface CheckInFeedbackStatusRoute {
  readonly path: string
  readonly public?: boolean
  readonly rawToken?: boolean
  /** A passive scan cannot establish an account-bound dashboard session. */
  readonly requiresSession?: boolean
}

type FeedbackStatusRoutes = readonly [
  CheckInFeedbackStatusRoute,
  ...CheckInFeedbackStatusRoute[],
]

type CheckInMethodLabelKey =
  | "methods.generic.name"
  | "methods.daily.name"
  | "methods.login.name"
  | "methods.bizDecipherFreeGift.name"
  | "methods.freeGgAllowance.name"
  | "methods.a6ApiFreeToken.name"
type CheckInMethodDisclosureKey =
  | "methods.daily.description"
  | "methods.login.description"
  | "methods.bizDecipherFreeGift.description"
  | "methods.freeGgAllowance.description"
  | "methods.a6ApiFreeToken.description"
  | "methods.kakouAi.description"
  | "methods.websiteCheckIn.description"
  | "methods.wuxiankeneng.description"
  | "methods.infistar.description"
  | "methods.vcGift.description"
type CheckInMethodSourceNameKey = `methods.sources.${
  | "geniusProgrammer"
  | "denxio"
  | "xiaobaiCode"
  | "nbapi"
  | "clawhud"
  | "huihui"
  | "freeApi"
  | "xingchi"
  | "vc"
  | "hanhegufei"
  | "tokenFuture"
  | "freeGg"
  | "guguga"
  | "openMinds"
  | "baiApi"
  | "zdxjl"
  | "xishuApi"
  | "sub2apiPro"
  | "toolcode"
  | "hiyo"
  | "ybo"
  | "bizDecipher"
  | "wuxiankeneng"
  | "aiRouter"
  | "daigua"
  | "kakouAi"
  | "suixiang"
  | "loxo"
  | "jarvisAi"
  | "sidrune"
  | "nexavlinks"
  | "infistar"
  | "xingya"
  | "xmiaom"
  | "linxi"
  | "gogogo"
  | "apiKeyCasa"
  | "chatflows"
  | "omniAi"
  | "hqb"
  | "hubway"
  | "agentRouter"
  | "a6Api"}`

export type CheckInMethodPresentationMetadata = {
  /** Account balance reads can also claim this method on the deployment. */
  readonly accountRefreshMayGrant?: boolean
  /** A finished campaign cannot resume when the site re-enables check-in. */
  readonly oneTimeCampaign?: boolean
  /** The extension reads status and opens the native page for manual claims. */
  readonly manualOnly?: boolean
  /**
   * Disabled statuses carry this account's reward restriction (payment,
   * restriction, exhausted pool) instead of a site-wide method switch. The
   * method can still claim when its status reports `enabled`.
   */
  readonly rewardStates?: boolean
  readonly kind: "daily" | "login"
  readonly labelKey: CheckInMethodLabelKey
  readonly disclosureKey?: CheckInMethodDisclosureKey
  readonly sourceName?: string
  readonly sourceNameKey?: CheckInMethodSourceNameKey
}

interface AutoCheckinMethodDefinitionBase {
  /** Whether the method consults the web assistance preference. */
  readonly supportsWebAssist?: boolean
  readonly nativePagePath?: string
  /** Calendar used by the site to reset its daily check-in. Defaults to the device calendar. */
  readonly resetTimeZone?: string
  /** The method can verify a deployment-specific reset timezone in its protocol. */
  readonly reportsResetTimeZone?: boolean
  readonly presentation?: Partial<
    Omit<CheckInMethodPresentationMetadata, "sourceName">
  >
  /** Probe this new candidate once for accounts that automatically chose the older method. */
  readonly discoverFromAutomaticSelection?: CheckInMethodId
  readonly discoveryPriority?: number
  /** Lower the rank of an inconclusive probe while keeping positive protocol matches as peers. */
  readonly unknownDiscoveryPriority?: number
  /** Public-domain hints for the last tie-break; never an origin authorization. */
  readonly discoveryOrigins?: readonly string[]
  /** How account login participates in execution, independent of API credentials. */
  readonly accountLogin?: CheckInAccountLoginMode
  readonly id: CheckInMethodId
  readonly siteTypes: readonly AccountSiteType[]
  readonly origins?: readonly string[]
  readonly excludedOrigins?: readonly string[]
  readonly source: AutoCheckinMethodSource
  /**
   * The deployment may serve this method's otherwise identical operations under
   * its own route. Declared here so presentation and discovery agree without
   * loading executable providers.
   */
  readonly supportsRouteOverride?: boolean
  /** A verified non-calendar reset; omitted methods retain local-day cache rules. */
  readonly statusPeriodKey?: (timestamp: number) => string | number
}

/** These methods can award again or lack a verified duplicate guarantee. Never queue replays. */
export const NON_REPEAT_SAFE_CHECKIN_METHOD_IDS: ReadonlySet<CheckInMethodId> =
  new Set([
    AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
    AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
    // Linxi deployments may require a manual security step; never queue a retry.
    AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn,
    // Hosted Huihui fork: duplicate guarantees have not been verified.
    AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn,
    // The slider verification is solved before a single daily claim; replay is unsafe.
    AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn,
  ])

/**
 * Candidate support and pre-registry compatibility are separate decisions.
 * New methods participate in discovery without inheriting migration behavior.
 */
export type AutoCheckinMethodDefinition = AutoCheckinMethodDefinitionBase &
  (
    | {
        /** True only when the executable provider implements getStatus. */
        readonly supportsStatusReadback: true
        readonly feedbackStatusRoutes:
          FeedbackStatusRoutes | ((now: Date) => FeedbackStatusRoutes)
      }
    | {
        /** A read-only POST belongs to the provider, never to the GET-only feedback scan. */
        readonly supportsStatusReadback: true
        readonly statusReadMethod: typeof HTTP_METHODS.Post
        readonly feedbackStatusRoutes: readonly []
      }
    | {
        readonly supportsStatusReadback?: false
        readonly feedbackStatusRoutes: readonly CheckInFeedbackStatusRoute[]
      }
  ) &
  (
    | {
        readonly legacy: true
        readonly newAccountCompatibility: boolean
      }
    | {
        readonly legacy: false
        readonly newAccountCompatibility: false
      }
  )

interface AutoCheckinMethodMetadata {
  readonly candidateSiteTypes: Partial<
    Record<CheckInMethodId, readonly AccountSiteType[]>
  >
  readonly legacySiteTypes: Partial<
    Record<CheckInMethodId, readonly AccountSiteType[]>
  >
  readonly newAccountCompatibilitySiteTypes: Partial<
    Record<CheckInMethodId, readonly AccountSiteType[]>
  >
}

/** Builds pure method projections without importing executable providers. */
export function createAutoCheckinMethodMetadata(
  definitions: readonly AutoCheckinMethodDefinition[],
  options: {
    readonly preRegistryMethodIds?: readonly CheckInMethodId[]
  } = {},
): AutoCheckinMethodMetadata {
  const candidateSiteTypes: AutoCheckinMethodMetadata["candidateSiteTypes"] = {}
  const legacySiteTypes: AutoCheckinMethodMetadata["legacySiteTypes"] = {}
  const newAccountCompatibilitySiteTypes: AutoCheckinMethodMetadata["newAccountCompatibilitySiteTypes"] =
    {}
  const methodIds = new Set<CheckInMethodId>()
  const legacyCounts = new Map<AccountSiteType, number>()
  const preRegistryMethodIds = options.preRegistryMethodIds
    ? new Set(options.preRegistryMethodIds)
    : null

  for (const definition of definitions) {
    const methodId = definition.id
    const legacy = definition.legacy
    const newAccountCompatibility = definition.newAccountCompatibility
    if (!isCheckInMethodId(definition.id)) {
      throw new Error(
        `Auto check-in method ID is not declared in AUTO_CHECKIN_METHOD_IDS: ${definition.id}`,
      )
    }
    if (methodIds.has(definition.id)) {
      throw new Error(`Duplicate auto check-in method ID: ${definition.id}`)
    }
    if (definition.siteTypes.length === 0) {
      throw new Error(
        `Auto check-in method has no candidate site types: ${definition.id}`,
      )
    }
    if (newAccountCompatibility && !legacy) {
      throw new Error(
        `New-account compatibility requires legacy method metadata: ${methodId}`,
      )
    }
    if (
      legacy &&
      preRegistryMethodIds &&
      !preRegistryMethodIds.has(definition.id)
    ) {
      throw new Error(
        `Legacy method metadata is reserved for pre-registry methods: ${definition.id}`,
      )
    }

    methodIds.add(definition.id)
    candidateSiteTypes[definition.id] = definition.siteTypes
    if (!legacy) continue

    legacySiteTypes[definition.id] = definition.siteTypes
    for (const siteType of definition.siteTypes) {
      legacyCounts.set(siteType, (legacyCounts.get(siteType) ?? 0) + 1)
    }
    if (newAccountCompatibility) {
      newAccountCompatibilitySiteTypes[definition.id] = definition.siteTypes
    }
  }

  for (const methodId of preRegistryMethodIds ?? []) {
    if (!legacySiteTypes[methodId]) {
      throw new Error(
        `Pre-registry auto check-in method is missing legacy metadata: ${methodId}`,
      )
    }
  }

  for (const [siteType, count] of legacyCounts) {
    if (count !== 1) {
      throw new Error(
        `Expected exactly one legacy auto check-in method for site type: ${siteType}; found ${count}`,
      )
    }
  }

  return {
    candidateSiteTypes,
    legacySiteTypes,
    newAccountCompatibilitySiteTypes,
  }
}

/** New API and Veloera share these verified GET status contracts. */
const newApiFeedbackStatusRoutes = (now: Date): FeedbackStatusRoutes => [
  { path: "/api/status", public: true },
  { path: `/api/user/checkin?month=${formatLocalMonthKey(now)}` },
  { path: "/api/user/check_in_status" },
]

const rootCheckInFeedbackStatusRoutes = (): FeedbackStatusRoutes => [
  { path: rootCheckInStatusRoute() },
]

/** All method definitions, including post-registry discovery candidates. */
export const AUTO_CHECKIN_METHOD_DEFINITIONS = {
  [AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn,
    siteTypes: [SITE_TYPES.XIAOEN],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/auth/me" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.WeiwanDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.WeiwanDailyCheckIn,
    siteTypes: [SITE_TYPES.WEIWAN],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/storefront/checkin" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.DayaDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.DayaDailyCheckIn,
    siteTypes: [SITE_TYPES.DAYA],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/v1/rewards/overview" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn]: {
    supportsWebAssist: true,
    id: AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn,
    siteTypes: [SITE_TYPES.PMPLAN],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/me" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn]: {
    supportsWebAssist: true,
    id: AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn,
    siteTypes: [SITE_TYPES.PMAPI],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [
      { path: PMAPI_ENDPOINTS.Identity },
      { path: PMAPI_ENDPOINTS.CheckIn },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.GptGodDailyCheckIn]: {
    resetTimeZone: "Asia/Shanghai",
    id: AUTO_CHECKIN_METHOD_IDS.GptGodDailyCheckIn,
    siteTypes: [SITE_TYPES.GPTGOD],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    // `/api/user/info` carries both the identity and today's `checkin` flag,
    // which is what the provider's status readback parses.
    feedbackStatusRoutes: [{ path: GPTGOD_ENDPOINTS.Info }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.RouterParkDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.RouterParkDailyCheckIn,
    siteTypes: [SITE_TYPES.ROUTERPARK],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    // Session-scoped status; the anonymous read answers `unauthorized`.
    feedbackStatusRoutes: [{ path: ROUTERPARK_ENDPOINTS.CheckIn }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: {
    presentation: {
      kind: "login",
      sourceNameKey: "methods.sources.agentRouter",
    },
    accountLogin: CHECK_IN_ACCOUNT_LOGIN_MODES.Login,
    id: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
    siteTypes: [SITE_TYPES.NEW_API, SITE_TYPES.ONE_API, SITE_TYPES.UNKNOWN],
    origins: AGENT_ROUTER_ORIGINS,
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Agent Router",
    },
    supportsStatusReadback: false,
    feedbackStatusRoutes: [{ path: "/api/status", public: true }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn,
    siteTypes: [SITE_TYPES.ANYROUTER],
    excludedOrigins: [ANYROUTER_CONSOLE.origin],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: false,
    feedbackStatusRoutes: [],
    legacy: true,
    newAccountCompatibility: true,
  },
  [AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance]: {
    id: AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance,
    discoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Specific,
    siteTypes: [SITE_TYPES.NEW_API, SITE_TYPES.UNKNOWN],
    origins: FREEGG_DAILY_ALLOWANCE_ORIGINS,
    presentation: {
      sourceNameKey: "methods.sources.freeGg",
      labelKey: "methods.freeGgAllowance.name",
      accountRefreshMayGrant: true,
      disclosureKey: "methods.freeGgAllowance.description",
    },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "FreeGG",
    },
    supportsStatusReadback: true,
    resetTimeZone: FREEGG_ALLOWANCE_RESET_TIME_ZONE,
    feedbackStatusRoutes: [{ path: "/api/status", public: true }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn,
    siteTypes: [SITE_TYPES.VELOERA],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: newApiFeedbackStatusRoutes,
    legacy: true,
    newAccountCompatibility: true,
  },
  [AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn,
    siteTypes: [SITE_TYPES.WONG_GONGYI],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/user/checkin" }],
    legacy: true,
    newAccountCompatibility: true,
  },
  [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: {
    supportsWebAssist: true,
    discoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    accountLogin: CHECK_IN_ACCOUNT_LOGIN_MODES.NativePage,
    id: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    // Qulink reports its calendar. Other New API deployments retain the device default.
    reportsResetTimeZone: true,
    siteTypes: [SITE_TYPES.NEW_API, SITE_TYPES.MODELFLARE, SITE_TYPES.QULINK],
    // Agent Router uses login check-in instead of this deployment's protocol.
    // A confirmed specific fork protocol outranks this generic candidate,
    // including when the retained upstream check-in route is disabled.
    excludedOrigins: AGENT_ROUTER_ORIGINS,
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    // Forks keep the operations but rename the route (ultrarouter.org serves
    // `/api/user/daily-9f3k`), so the account may store its own path.
    supportsRouteOverride: true,
    feedbackStatusRoutes: newApiFeedbackStatusRoutes,
    legacy: true,
    newAccountCompatibility: true,
  },
  [AUTO_CHECKIN_METHOD_IDS.VoApiV2DailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.VoApiV2DailyCheckIn,
    siteTypes: [SITE_TYPES.VO_API_V2],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/check_in/stats", rawToken: true }],
    legacy: true,
    newAccountCompatibility: true,
  },
  [AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn]: {
    // The pinned fork README advertises this demo; this hint does not prove support.
    // jiangmuran/sub2api_pro@3f8585707632c959ca36be84e13c5a738c005a83.
    discoveryOrigins: ["https://demo.sub2api.org"],
    presentation: { sourceNameKey: "methods.sources.sub2apiPro" },
    id: AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Sub2API Pro",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/v1/redeem/checkin/status" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn]: {
    resetTimeZone: LINXI_DEFAULT_RESET_TIME_ZONE,
    reportsResetTimeZone: true,
    // Public frontends for the K40 hosts and 100xLabs use this protocol.
    discoveryOrigins: [
      "https://sub.100xlabs.space",
      "https://k40.shengqainbang.cn",
    ],
    // An inconclusive probe on a different deployment must not block a verified method.
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    presentation: { sourceNameKey: "methods.sources.linxi" },
    id: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Linxi / 100xLabs",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: linxiStatusRoute() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn]: {
    discoveryOrigins: ["https://gogogo.aiqingxiang.xyz"],
    // Linxi serves a different response at the same path.
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    presentation: { sourceNameKey: "methods.sources.gogogo" },
    id: AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: GOGOGO_CHECK_IN_SOURCE,
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: GOGOGO_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn]: {
    presentation: {
      sourceNameKey: "methods.sources.geniusProgrammer",
    },
    // Deployment observation: apiService/sub2api/checkin/geniusProgrammerCheckIn.ts.
    // Public settings advertised api.codexcli.club on 2026-11-15; both are hints only.
    discoveryOrigins: [
      GENIUS_PROGRAMMER_CONSOLE_ORIGIN,
      "https://api.codexcli.club",
    ],
    id: AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "天才程序员中转站",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserCheckInStatusEndpoint(resolveUserCheckInTimezone()) },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.ToolcodeDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.toolcode" },
    // Console and advertised API addresses, public settings observed 2026-11-15.
    discoveryOrigins: [
      "https://toolcode.top",
      "https://toolcode.cc",
      "https://api.fasttoken.top",
    ],
    id: AUTO_CHECKIN_METHOD_IDS.ToolcodeDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "ToolCode",
    },
    supportsStatusReadback: true,
    // Logged-in GET verified at https://toolcode.top/engagement, 2026-10-04.
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createToolcodeCheckInStatusEndpoint(
          resolveToolcodeCheckInTimezone(),
        ),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.denxio" },
    // Deployment observation: apiService/sub2api/checkin/denxioCheckIn.ts.
    discoveryOrigins: ["https://api.denxio.top"],
    id: AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "登仙公益站",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/v1/tbe-sponsor-checkin/status" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.ybo" },
    discoveryOrigins: ["https://ybo50.cloud"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    id: AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "YBO",
    },
    resetTimeZone: YBO_CHECK_IN_RESET_TIME_ZONE,
    reportsResetTimeZone: true,
    supportsStatusReadback: true,
    feedbackStatusRoutes: rootCheckInFeedbackStatusRoutes,
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.hiyo" },
    // Deployment observation: apiService/sub2api/checkin/hiyoCheckIn.ts.
    // Public settings also advertise the CDN API address (2026-11-15).
    discoveryOrigins: [
      "https://free.hiyo.top",
      "https://codexfree.xiaotuxp.com",
    ],
    id: AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Hiyo Free",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: rootCheckInFeedbackStatusRoutes,
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn]: {
    presentation: {
      labelKey: "methods.bizDecipherFreeGift.name",
      disclosureKey: "methods.bizDecipherFreeGift.description",
      sourceNameKey: "methods.sources.bizDecipher",
    },
    discoveryOrigins: ["https://bizdecipher.com"],
    id: AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "BizDecipher",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserCheckInStatusEndpoint(resolveUserCheckInTimezone()) },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn]: {
    // #1575/#1581 and public settings, including the image API (2026-11-15).
    discoveryOrigins: [
      "https://token.dialoguedui.com",
      "https://img-api.dialoguedui.com",
    ],
    presentation: { sourceNameKey: "methods.sources.xiaobaiCode" },
    id: AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "小白Code",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/checkin/api/status" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    origins: ["https://nbapi.moyuhut.top"],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "NBAPI",
    },
    presentation: {
      sourceNameKey: "methods.sources.nbapi",
    },
    resetTimeZone: "Asia/Shanghai",
    nativePagePath: "/checkin",
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserDailyCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // AI-ROUTER serves a different claim contract at the same path.
    origins: ["https://api.wuxiankeneng.top"],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "无限可能",
    },
    presentation: {
      oneTimeCampaign: true,
      sourceNameKey: "methods.sources.wuxiankeneng",
      disclosureKey: "methods.wuxiankeneng.description",
    },
    resetTimeZone: "Asia/Shanghai",
    nativePagePath: "/daily-checkin",
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserDailyCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.aiRouter" },
    id: AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The protocol is served by one enumerated deployment on a different origin
    // than the dashboard, so it is gated by origin instead of probed on every
    // other Sub2API site.
    origins: AI_ROUTER_ORIGINS,
    // API evidence may break a tie but cannot broaden the console eligibility gate.
    discoveryOrigins: [...AI_ROUTER_ORIGINS, AI_ROUTER_API_ORIGIN],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "AI-ROUTER",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserDailyCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.clawhud" },
    discoveryOrigins: ["https://api.clawhud.com"],
    id: AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "詞元公益站",
    },
    supportsStatusReadback: true,
    // Shares the status path with Genius Programmer but a distinct response
    // DTO; verified at https://api.clawhud.com, 2026-10-11.
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserCheckInStatusEndpoint(resolveUserCheckInTimezone()) },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.huihui" },
    discoveryOrigins: ["https://api.huihuiyun.top"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    id: AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "慧慧云",
    },
    supportsStatusReadback: true,
    reportsResetTimeZone: true,
    resetTimeZone: "Asia/Shanghai",
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserCheckInStatusEndpoint(resolveUserCheckInTimezone()) },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn]: {
    supportsWebAssist: true,
    // #1622 and .scratch/daigua-checkin/spec.md identify this deployment.
    discoveryOrigins: ["https://api.daigua.icu"],
    presentation: { sourceNameKey: "methods.sources.daigua" },
    id: AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn,
    nativePagePath: DAIGUA_CHECK_IN_PAGE_PATH,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "DaiGua",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createDaiguaCheckInStatusEndpoint(resolveDaiguaCheckInTimezone()),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn]: {
    supportsWebAssist: true,
    presentation: { sourceNameKey: "methods.sources.loxo" },
    discoveryOrigins: [LOXO_ORIGIN],
    id: AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Loxo",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createLoxoCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The separate perks app accepts the console bearer outside /api/v1.
    // Only this deployment advertises that credential handoff.
    origins: ["https://jarvisai.to"],
    nativePagePath: "/perks/",
    presentation: { sourceNameKey: "methods.sources.jarvisAi" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "JarvisAI",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: JARVIS_AI_STATUS_PATH }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn]: {
    // #1688's selector links both consoles; public settings verified 2026-11-15.
    // These hints do not assert shared accounts or credentials across currencies.
    discoveryOrigins: ["https://global.sidrune.ai", "https://cn.sidrune.ai"],
    presentation: { sourceNameKey: "methods.sources.sidrune" },
    id: AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Sidrune",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/v1/welfare/profile" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.xingchi" },
    discoveryOrigins: ["https://xingchiapi.com"],
    id: AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "星驰",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createXingchiDailyCheckInStatusEndpoint(
          resolveXingchiCheckInTimezone(),
        ),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn]: {
    presentation: {
      sourceNameKey: "methods.sources.vc",
      disclosureKey: "methods.vcGift.description",
    },
    id: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "VC",
    },
    discoveryOrigins: [VC_ORIGIN],
    nativePagePath: VC_CHECK_IN_PAGE_PATH,
    resetTimeZone: VC_CHECK_IN_RESET_TIME_ZONE,
    reportsResetTimeZone: true,
    // Defer to verified methods when the VC probe is inconclusive.
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    supportsStatusReadback: true,
    feedbackStatusRoutes: () => [{ path: createVcCheckInStatusEndpoint() }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.hanhegufei" },
    discoveryOrigins: [HANHEGUFEI_ORIGIN],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    id: AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "寒鹤的小破站",
    },
    nativePagePath: HANHEGUFEI_CHECK_IN_PAGE_PATH,
    resetTimeZone: "Asia/Shanghai",
    reportsResetTimeZone: true,
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createUserCheckInEndpoint(resolveUserCheckInTimezone()) },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.tokenFuture" },
    discoveryOrigins: ["https://tokenfuture.si"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    id: AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "TokenFuture",
    },
    resetTimeZone: TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
    reportsResetTimeZone: true,
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: tokenFutureStatusRoute() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.freeApi" },
    discoveryOrigins: ["https://freeapi.site"],
    id: AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The dashboard reads and writes `/api/v1/user/checkin` itself, so the
    // method is probed on every Sub2API candidate like its siblings; no origin
    // gate is needed for a protocol served from the account's own origin.
    // Verified at https://freeapi.site/checkin, 2026-10-16.
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "露娜",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createFreeApiDailyCheckInStatusEndpoint(
          resolveFreeApiCheckInTimezone(),
        ),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn]: {
    supportsWebAssist: true,
    presentation: { sourceNameKey: "methods.sources.nexavlinks" },
    // Public settings advertised these API addresses on 2026-11-15; the latter
    // addresses are not declarations of console aliases or shared accounts.
    discoveryOrigins: [
      "https://asia.nexavlinks.com",
      "https://ai.man8out.com",
      "https://www.nexavlinks.com",
    ],
    id: AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn,
    nativePagePath: NEXAVLINKS_CHECK_IN_PAGE_PATH,
    siteTypes: [SITE_TYPES.SUB2API],
    // The dashboard reads and writes `/api/v1/check-in` itself, so the method
    // is probed on every Sub2API candidate like its siblings; no origin gate is
    // needed for a protocol served from the account's own origin.
    // Verified at https://asia.nexavlinks.com/check-in, 2026-10-17.
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "NexaVlinks",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createNexaVlinksCheckInStatusEndpoint(
          resolveNexaVlinksCheckInTimezone(),
        ),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The operator embeds this separate application as a custom menu item.
    origins: [OPEN_MINDS_ORIGIN],
    discoveryOrigins: [OPEN_MINDS_ORIGIN],
    nativePagePath: OPEN_MINDS_PAGE_PATH,
    resetTimeZone: OPEN_MINDS_RESET_TIME_ZONE,
    presentation: { sourceNameKey: "methods.sources.openMinds" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "OpenMinds",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: OPEN_MINDS_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.BaiApiDailyCheckIn]: {
    // #1746 plus api_base_url in the deployment's public settings (2026-11-15).
    discoveryOrigins: ["https://byeapi.top", "https://api.byeapi.top"],
    presentation: { sourceNameKey: "methods.sources.baiApi" },
    id: AUTO_CHECKIN_METHOD_IDS.BaiApiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The daily rewards module is a deployment addition; upstream Sub2API has
    // no such route and other installations answer the Go default 404.
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "柏API",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      {
        path: createBaiApiCheckInStatusEndpoint(resolveBaiApiCheckInTimezone()),
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // Other deployments also return checked_in_today for unrelated protocols.
    origins: ["https://zdxjl.com"],
    // Activity reports no server day. Use the status GET's device calendar
    // for reservations, response checks and later verification.
    get resetTimeZone() {
      return resolveUserCheckInTimezone()
    },
    nativePagePath: "/activity",
    presentation: { sourceNameKey: "methods.sources.zdxjl" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "绿萝中转站",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: zdxjlStatusRoute() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    discoveryOrigins: ["https://v2.aicode2api.cc"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    nativePagePath: "/activities",
    resetTimeZone: GUGUGA_CHECK_IN_TIME_ZONE,
    presentation: { sourceNameKey: "methods.sources.guguga" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "咕咕嘎 API",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createGugugaCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    discoveryOrigins: ["https://www.xishuapi.com"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    nativePagePath: "/activities",
    presentation: { sourceNameKey: "methods.sources.xishuApi" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: XISHU_SOURCE_NAME,
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createXishuApiStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.chatflows" },
    id: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    statusPeriodKey: getChatflowsCheckInPeriod,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "ChatflowsAI",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: STANDALONE_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
    presentation: { sourceNameKey: "methods.sources.omniAi" },
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "OmniAi",
    },
    resetTimeZone: OMNIAI_RESET_TIME_ZONE,
    nativePagePath: "/checkin/",
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: STANDALONE_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn,
    presentation: { sourceNameKey: "methods.sources.hqb" },
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "华强北AI",
    },
    // The widget supplies no server day. Bind claims and later observations
    // to the same device calendar without assuming a site reset time.
    get resetTimeZone() {
      return Intl.DateTimeFormat().resolvedOptions().timeZone
    },
    nativePagePath: "/profile",
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: STANDALONE_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn]: {
    resetTimeZone: API_KEY_CASA_CHECK_IN_RESET_TIME_ZONE,
    // Public dashboard contract observed at https://apikey.casa/redeem.
    discoveryOrigins: ["https://apikey.casa"],
    // Also probe other Sub2API installations, where this deployment's route
    // may respond inconclusively while an existing protocol is fully verified.
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    presentation: { sourceNameKey: "methods.sources.apiKeyCasa" },
    id: AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "ApiKey Casa",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: (): FeedbackStatusRoutes => [
      { path: createApiKeyCasaDailyCheckInStatusEndpoint() },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn,
    resetTimeZone: HUBWAY_CHECK_IN_RESET_TIME_ZONE,
    discoveryOrigins: [HUBWAY_ORIGIN],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    presentation: { sourceNameKey: "methods.sources.hubway" },
    siteTypes: [SITE_TYPES.SUB2API],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "HUBWAY",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: HUBWAY_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn,
    // No server reset zone is known. Give reservations and later readbacks
    // the scheduler's device calendar, including after a timezone change.
    get resetTimeZone() {
      return Intl.DateTimeFormat().resolvedOptions().timeZone
    },
    siteTypes: [SITE_TYPES.WORKBUDDY],
    origins: [WORKBUDDY_WEB_ORIGIN],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    statusReadMethod: HTTP_METHODS.Post,
    feedbackStatusRoutes: [],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn,
    siteTypes: [SITE_TYPES.EMRANK],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    // GET /api/account/check-ins is the console's own status read, verified
    // 2026-10-16 on https://emrank.tech.
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: EMRANK_ENDPOINTS.CheckIn }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.RelayForDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.RelayForDailyCheckIn,
    siteTypes: [SITE_TYPES.RELAYFOR],
    source: OFFICIAL_CHECK_IN_METHOD_SOURCE,
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: "/api/user/checkin-campaigns" }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn,
    siteTypes: [SITE_TYPES.NEW_API],
    origins: [A6API_ORIGIN],
    discoveryOrigins: [A6API_ORIGIN],
    nativePagePath: A6API_FREE_TOKEN_CHECK_IN_PAGE,
    resetTimeZone: A6API_FREE_TOKEN_RESET_TIME_ZONE,
    presentation: {
      sourceNameKey: "methods.sources.a6Api",
      labelKey: "methods.a6ApiFreeToken.name",
      disclosureKey: "methods.a6ApiFreeToken.description",
    },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "A6API",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: A6API_FREE_TOKEN_CHECKIN_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn,
    siteTypes: [SITE_TYPES.NEW_API],
    origins: [INFISTAR_REWARDS_ORIGIN],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Infistar",
    },
    presentation: {
      sourceNameKey: "methods.sources.infistar",
      rewardStates: true,
      disclosureKey: "methods.infistar.description",
    },
    nativePagePath: INFISTAR_REWARDS_PAGE,
    resetTimeZone: "Asia/Shanghai",
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: INFISTAR_REWARDS_STATUS }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn,
    siteTypes: [SITE_TYPES.NEW_API],
    origins: [XMIAOM_ORIGIN],
    discoverFromAutomaticSelection: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    presentation: { sourceNameKey: "methods.sources.xmiaom" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Xmiaom",
    },
    accountLogin: CHECK_IN_ACCOUNT_LOGIN_MODES.NativePage,
    supportsWebAssist: true,
    supportsStatusReadback: true,
    feedbackStatusRoutes: (now: Date) => [
      {
        path: `${XMIAOM_DAILY_REWARD}?month=${formatLocalMonthKey(now)}`,
        requiresSession: true,
      },
    ],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn]: {
    presentation: { sourceNameKey: "methods.sources.xingya" },
    accountLogin: CHECK_IN_ACCOUNT_LOGIN_MODES.Session,
    id: AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
    siteTypes: [SITE_TYPES.NEW_API],
    // These verified console domains are tie-break hints. The public protocol
    // marker, rather than the hostname, establishes a match on other mirrors.
    discoveryOrigins: XINGYA_CHECK_IN_ORIGINS,
    excludedOrigins: [...AGENT_ROUTER_ORIGINS, ANYROUTER_CONSOLE.origin],
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Xingya",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: XINGYA_CHECK_IN_STATUS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    // The deployed welfare button and device verification belong to this console.
    origins: KAKOU_AI_ORIGINS,
    discoveryOrigins: KAKOU_AI_ORIGINS,
    resetTimeZone: "Asia/Shanghai",
    supportsWebAssist: true,
    nativePagePath: KAKOU_AI_CHECK_IN_PAGE,
    presentation: {
      sourceNameKey: "methods.sources.kakouAi",
      disclosureKey: "methods.kakouAi.description",
    },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Kakou AI",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: KAKOU_AI_CHECK_IN_STATUS }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn]: {
    id: AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn,
    siteTypes: [SITE_TYPES.SUB2API],
    origins: SUIXIANG_ORIGINS,
    discoveryOrigins: SUIXIANG_ORIGINS,
    resetTimeZone: SUIXIANG_CHECK_IN_RESET_TIME_ZONE,
    supportsWebAssist: true,
    nativePagePath: SUIXIANG_CHECK_IN_PAGE,
    presentation: { sourceNameKey: "methods.sources.suixiang" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Suixiang",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: SUIXIANG_CHECK_IN_STATUS }],
    legacy: false,
    newAccountCompatibility: false,
  },
  [AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn]: {
    supportsWebAssist: true,
    id: AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
    nativePagePath: LUNA_AI_CHECK_IN_PAGE_PATH,
    siteTypes: [SITE_TYPES.SUB2API],
    discoveryOrigins: ["https://luna-ai.shop"],
    unknownDiscoveryPriority: CHECK_IN_DISCOVERY_PRIORITIES.Generic,
    presentation: { sourceNameKey: "methods.sources.freeApi" },
    source: {
      kind: AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty,
      sourceName: "Luna AI",
    },
    supportsStatusReadback: true,
    feedbackStatusRoutes: [{ path: LUNA_AI_POINTS_ENDPOINT }],
    legacy: false,
    newAccountCompatibility: false,
  },
} as const satisfies Record<CheckInMethodId, AutoCheckinMethodDefinition>

/** Returns an explicit protocol period, or leaves existing caller cache rules intact. */
export function getCheckInMethodStatusPeriodKey(
  methodId: CheckInMethodId,
  timestamp: number,
): string | number | undefined {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.statusPeriodKey?.(timestamp)
}

/** Unranked protocols remain peers; generic protocols are automatic-selection fallbacks. */
export function getCheckInDiscoveryPriority(methodId: CheckInMethodId): number {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.discoveryPriority ?? CHECK_IN_DISCOVERY_PRIORITIES.Specific
}

/** Inconclusive probes normally retain their protocol's rank. */
export function getUnknownCheckInDiscoveryPriority(
  methodId: CheckInMethodId,
): number {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return (
    definition.unknownDiscoveryPriority ?? getCheckInDiscoveryPriority(methodId)
  )
}

/** These deployments have no server day. A pending claim keeps the device calendar used at admission. */
export function usesDeviceCheckInCalendar(methodId: string | undefined) {
  return (
    methodId === AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn
  )
}

/** Only methods with a timezone-bearing protocol can override their default calendar. */
export function getCheckInResetTimeZone(
  methodId: CheckInMethodId,
  observedTimeZone?: string,
): string | undefined {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  if (usesDeviceCheckInCalendar(methodId) && observedTimeZone)
    return observedTimeZone
  return (
    (definition.reportsResetTimeZone ? observedTimeZone : undefined) ??
    definition.resetTimeZone
  )
}

/** Return the recovery page declared for a verified selected method. */
export function getCheckInMethodNativePagePath(
  methodId: CheckInMethodId,
): string | undefined {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.nativePagePath
}

/** These methods report the server's calendar day without a known reset zone. */
export function reportsCheckInServerDay(
  methodId: string | null | undefined,
): boolean {
  return (
    methodId === AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn ||
    methodId === AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn
  )
}

/** Whether persisted observations of this method may carry a site-reported zone. */
export function reportsCheckInResetTimeZone(
  methodId: CheckInMethodId,
  siteUrl?: string,
): boolean {
  // Generic New API imports cannot establish a deployment calendar on their own.
  if (methodId === AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn)
    return Boolean(siteUrl && isQulinkBaseUrl(siteUrl))
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.reportsResetTimeZone === true
}

/** Read-only methods expose eligibility even though automatic execution is disabled. */
export function isManualOnlyCheckInMethod(
  methodId: string | undefined,
): boolean {
  if (!isCheckInMethodId(methodId)) return false
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.presentation?.manualOnly === true
}

/** Reads a per-account reward state whose disabled status is not a site switch. */
export function isRewardStateCheckInMethod(
  methodId: string | undefined,
): boolean {
  if (!isCheckInMethodId(methodId)) return false
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.presentation?.rewardStates === true
}

/** Returns whether the selected method can verify today without posting. */
export function supportsCheckInStatusReadback(
  methodId: string | undefined,
): boolean {
  if (!isCheckInMethodId(methodId)) return false
  return (
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId].supportsStatusReadback === true
  )
}

/** This console uses its saved credential; browser login is not part of its check-in path. */
function disablesConfiguredCheckInLogin(
  methodId: string | null | undefined,
  siteUrl?: string,
) {
  return (
    methodId === AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn &&
    isStellaisleDeployment(siteUrl)
  )
}

/** A user can complete verification in the extension's assisted check-in window. */
export function supportsCheckInWebAssist(
  methodId: string | null | undefined,
  siteUrl?: string,
): boolean {
  return supportsManualCheckInRecovery(methodId, siteUrl)
}

/** Qulink uses a points API even though it shares the New API method ID. */
export function supportsManualCheckInRecovery(
  methodId: string | null | undefined,
  siteUrl?: string,
): boolean {
  if (!isCheckInMethodId(methodId)) return false
  if (
    methodId === AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn &&
    siteUrl &&
    isQulinkBaseUrl(siteUrl)
  )
    return false
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.supportsWebAssist === true
}

/**
 * Returns whether this method's route may be replaced by the deployment's own
 * path. Uses the declarative definition so presentation code never loads a
 * provider module.
 */
export function supportsCheckInRouteOverride(
  methodId: string | undefined,
): boolean {
  if (!isCheckInMethodId(methodId)) return false
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.supportsRouteOverride === true
}

/** Returns how a selected check-in method uses the account's login configuration. */
export function getCheckInAccountLoginMode(
  methodId: string | null | undefined,
  siteUrl?: string,
) {
  if (disablesConfiguredCheckInLogin(methodId, siteUrl)) return undefined
  if (!isCheckInMethodId(methodId)) return undefined
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  return definition.accountLogin
}

/** Returns the product source used to present a registered method. */
export function getAutoCheckinMethodSource(
  methodId: CheckInMethodId,
): AutoCheckinMethodSource {
  return AUTO_CHECKIN_METHOD_DEFINITIONS[methodId].source
}

/** All method UI consumes this projection; executable providers remain unloaded. */
export function getCheckInMethodPresentationMetadata(
  methodId: CheckInMethodId,
): CheckInMethodPresentationMetadata {
  const definition: AutoCheckinMethodDefinition =
    AUTO_CHECKIN_METHOD_DEFINITIONS[methodId]
  const kind = definition.presentation?.kind ?? "daily"
  const defaults: CheckInMethodPresentationMetadata =
    definition.source.kind === AUTO_CHECKIN_METHOD_SOURCE_KINDS.ThirdParty
      ? {
          kind,
          labelKey:
            kind === "login" ? "methods.login.name" : "methods.daily.name",
          disclosureKey:
            kind === "login"
              ? "methods.login.description"
              : "methods.daily.description",
          sourceName: definition.source.sourceName,
        }
      : { kind, labelKey: "methods.generic.name" }
  return { ...defaults, ...definition.presentation }
}

const AUTO_CHECKIN_METHOD_METADATA = createAutoCheckinMethodMetadata(
  Object.values(AUTO_CHECKIN_METHOD_DEFINITIONS),
  { preRegistryMethodIds: PRE_REGISTRY_AUTO_CHECKIN_METHOD_IDS },
)

/** Pure candidate metadata; safe for projections and migrations to import. */
const CHECK_IN_METHOD_SITE_TYPES =
  AUTO_CHECKIN_METHOD_METADATA.candidateSiteTypes

/** Methods whose V6 accounts may be migrated without running discovery. */
export const LEGACY_AUTO_CHECKIN_METHOD_SITE_TYPES =
  AUTO_CHECKIN_METHOD_METADATA.legacySiteTypes

/** Methods allowed to bridge an existing support result for a new account. */
const NEW_ACCOUNT_COMPATIBILITY_METHOD_SITE_TYPES =
  AUTO_CHECKIN_METHOD_METADATA.newAccountCompatibilitySiteTypes

const getMethodIdsForSiteType = (
  methodSiteTypes: Partial<Record<CheckInMethodId, readonly AccountSiteType[]>>,
  siteType: AccountSiteType,
): CheckInMethodId[] =>
  (
    Object.entries(methodSiteTypes) as Array<
      [CheckInMethodId, readonly AccountSiteType[]]
    >
  )
    .filter(([, siteTypes]) => siteTypes.includes(siteType))
    .map(([methodId]) => methodId)

/** Resolves candidate method IDs without importing executable provider modules. */
export function getAutoCheckinCandidateMethodIds(
  siteType: AccountSiteType,
  siteUrl?: string,
  authType?: AuthTypeEnum,
): CheckInMethodId[] {
  const matches = createCandidateFilter(siteType, siteUrl, authType)
  return getMethodIdsForSiteType(CHECK_IN_METHOD_SITE_TYPES, siteType).filter(
    (id) => matches(AUTO_CHECKIN_METHOD_DEFINITIONS[id]),
  )
}

/** Keep executable probes and the saved-account projection on the same credential scope. */
function createCandidateFilter(
  siteType: AccountSiteType,
  url?: string,
  authType?: AuthTypeEnum,
) {
  const allowed = getSub2ApiBrowserSessionPolicy({
    siteType,
    url,
    authType,
  })?.checkInMethodIds
  return (
    method: Pick<
      AutoCheckinMethodRegistration,
      "id" | "origins" | "excludedOrigins"
    >,
  ) =>
    (!allowed || allowed.includes(method.id)) &&
    matchesMethodOrigin(method, url)
}

/** Deployment-specific protocols require a known matching origin. */
function matchesMethodOrigin(
  {
    origins,
    excludedOrigins,
  }: Pick<AutoCheckinMethodDefinitionBase, "origins" | "excludedOrigins">,
  siteUrl?: string,
): boolean {
  if (!siteUrl) return !origins
  try {
    const origin = new URL(siteUrl).origin
    return (
      (!origins || origins.includes(origin)) &&
      !excludedOrigins?.includes(origin)
    )
  } catch {
    return !origins
  }
}

/** Resolves the pre-registry method IDs used by the V6 migration. */
export function getLegacyAutoCheckinMethodIds(
  siteType: AccountSiteType,
): CheckInMethodId[] {
  return getMethodIdsForSiteType(
    LEGACY_AUTO_CHECKIN_METHOD_SITE_TYPES,
    siteType,
  )
}

/** Resolves methods eligible for the temporary new-account support bridge. */
export function getNewAccountCompatibilityMethodIds(
  siteType: AccountSiteType,
): CheckInMethodId[] {
  return getMethodIdsForSiteType(
    NEW_ACCOUNT_COMPATIBILITY_METHOD_SITE_TYPES,
    siteType,
  )
}

const MAX_PERSISTED_CHECK_IN_METHOD_ID_LENGTH = 128
const PERSISTED_CHECK_IN_METHOD_ID_PATTERN =
  /^[a-z0-9]+(?:-[a-z0-9]+)*:[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Decode a storage-safe namespaced method ID without requiring it to be
 * registered by the current build.
 */
export function decodePersistedCheckInMethodId(
  value: unknown,
): PersistedCheckInMethodId | null {
  if (
    typeof value !== "string" ||
    value.length > MAX_PERSISTED_CHECK_IN_METHOD_ID_LENGTH ||
    !PERSISTED_CHECK_IN_METHOD_ID_PATTERN.test(value)
  ) {
    return null
  }

  return value as PersistedCheckInMethodId
}

export interface AutoCheckinMethodRegistration {
  readonly discoveryOrigins?: readonly string[]
  readonly id: CheckInMethodId
  /** Static candidate filter only; never proof that a deployment supports the method. */
  readonly siteTypes: readonly AccountSiteType[]
  readonly origins?: readonly string[]
  readonly excludedOrigins?: readonly string[]
  readonly provider: AutoCheckinProvider
  /** Existing-provider bridge used until a strict read-only probe is ready. */
  readonly compatibilityRegistration?: boolean
}

export interface AutoCheckinMethodRegistry {
  readonly registrations: readonly AutoCheckinMethodRegistration[]
  getCandidates(
    siteType: AccountSiteType,
    siteUrl?: string,
    authType?: AuthTypeEnum,
  ): readonly AutoCheckinMethodRegistration[]
  /** Resolve executable code only when the ID is registered by this build. */
  resolveById(
    id: PersistedCheckInMethodId,
  ): AutoCheckinMethodRegistration | null
}

/**
 * Build and validate an ordered auto check-in method registry.
 */
export function createAutoCheckinMethodRegistry(
  registrations: readonly AutoCheckinMethodRegistration[],
): AutoCheckinMethodRegistry {
  const methodIds = new Set<CheckInMethodId>()
  for (const registration of registrations) {
    const registrationId = registration.id
    if (registration.siteTypes.length === 0) {
      throw new Error(
        `Auto check-in method has no candidate site types: ${registrationId}`,
      )
    }
    if (!isCheckInMethodId(registrationId)) {
      throw new Error(
        `Auto check-in method ID is not declared in AUTO_CHECKIN_METHOD_IDS: ${registrationId}`,
      )
    }
    if (methodIds.has(registrationId)) {
      throw new Error(`Duplicate auto check-in method ID: ${registrationId}`)
    }
    methodIds.add(registrationId)
  }

  return {
    registrations,
    getCandidates: (siteType, siteUrl, authType) => {
      const matches = createCandidateFilter(siteType, siteUrl, authType)
      return registrations.filter(
        (registration) =>
          registration.siteTypes.includes(siteType) && matches(registration),
      )
    },
    resolveById: (id) =>
      registrations.find((registration) => registration.id === id) ?? null,
  }
}
