import {
  ACCOUNT_LOGIN_METHODS,
  ACCOUNT_PASSWORD_IDENTITIES,
} from "~/constants/accountLogin"
import {
  AXON_HUB_DETAIL_FIELD_IDS,
  AXON_HUB_TABLE_FIELD_IDS,
} from "~/constants/axonHub"
import {
  CLAUDE_CODE_HUB_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  CLAUDE_CODE_HUB_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/claudeCodeHubManagedResource"
import {
  CLI_PROXY_API_DETAIL_FIELDS,
  CLI_PROXY_API_TABLE_FIELDS,
} from "~/constants/cliProxyApi"
import { AI_ROUTER_HOSTNAMES } from "~/constants/deploymentApiOrigins"
import {
  DONE_HUB_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  DONE_HUB_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/doneHub"
import {
  GPT_LOAD_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  GPT_LOAD_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/gptLoad"
import { MAGPIE_DETAIL_FIELDS, MAGPIE_TABLE_FIELDS } from "~/constants/magpie"
import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import {
  NEW_API_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  NEW_API_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/newApi"
import {
  OCTOPUS_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  OCTOPUS_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/octopus"
import {
  OMNIROUTE_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  OMNIROUTE_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/omniroute"
import { SETTINGS_ANCHORS } from "~/constants/settingsAnchors"
import {
  SUB2API_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  SUB2API_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/sub2api"
import {
  VELOERA_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
  VELOERA_MANAGED_RESOURCE_TABLE_FIELD_IDS,
} from "~/constants/veloera"
import {
  ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING,
  ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES,
  ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS,
  ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS,
  ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES,
  ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS,
  ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES,
  MODEL_LIST_ROUTE_DETAILS,
} from "~/services/accounts/accountSiteProfile/contracts"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { REDEMPTION_CODE_KINDS } from "~/services/redemption/utils/redemptionCode"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { AuthTypeEnum } from "~/types/auth"

import {
  ACCOUNT_SITE_ACCESS_TOKEN_GUIDES,
  ACCOUNT_SITE_ADAPTER_FAMILIES,
  ACCOUNT_SITE_DEFINITION_SCOPES,
  ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS,
  MANAGED_RESOURCE_KINDS,
  type AccountSiteBackendFamily,
  type AccountSiteDefinition,
  type AccountSiteLoginConfig,
  type ManagedResourceProductPolicy,
  type RegisteredAccountSiteDefinition,
} from "./contracts"
import {
  A6API_FREE_TOKEN_CHECK_IN_PAGE,
  A6API_ORIGIN,
  AIHUBMIX_API_ORIGIN,
  AIHUBMIX_HOSTNAMES,
  AIHUBMIX_LOGIN_PATH,
  AIHUBMIX_WEB_ORIGIN,
  AIMLAPI_API_BASE_URL,
  AIMLAPI_BILLING_PATH,
  AIMLAPI_DISPLAY_NAME,
  AIMLAPI_HOSTNAMES,
  AIMLAPI_KEYS_PATH,
  AIMLAPI_LOGIN_PATH,
  AIMLAPI_MODELS_PATH,
  AIMLAPI_USAGE_PATH,
  AIMLAPI_WEB_ORIGIN,
  APIONE_API_BASE_URL,
  APIONE_BILLING_PATH,
  APIONE_DISPLAY_NAME,
  APIONE_HOSTNAMES,
  APIONE_MODELS_PATH,
  APIONE_ORIGIN,
  APIYI_HOSTNAME,
  BANANAROUTER_API_BASE_URL,
  BANANAROUTER_API_ORIGIN,
  BANANAROUTER_DISPLAY_NAME,
  BANANAROUTER_HOSTNAMES,
  BANANAROUTER_WEB_ORIGIN,
  BROWSER_USER_STORES,
  CUBENCE_API_ORIGIN,
  CUBENCE_HOSTNAMES,
  CUBENCE_WEB_ORIGIN,
  DAHL_HOSTNAMES,
  DAHL_WEB_ORIGIN,
  DAYA_API_BASE_URL,
  DAYA_HOSTNAMES,
  DAYA_WEB_ORIGIN,
  EMRANK_API_BASE_URL,
  EMRANK_DISPLAY_NAME,
  EMRANK_HOSTNAMES,
  EMRANK_WEB_ORIGIN,
  FOXCODE_HOSTNAMES,
  FOXCODE_INFERENCE_ORIGIN,
  FOXCODE_WEB_ORIGIN,
  FREEMODEL_ANTHROPIC_BASE_URL,
  FREEMODEL_HOSTNAMES,
  FREEMODEL_OPENAI_BASE_URL,
  FREEMODEL_WEB_ORIGIN,
  GPTGOD_API_BASE_URL,
  GPTGOD_DISPLAY_NAME,
  GPTGOD_HOSTNAMES,
  GPTGOD_INFERENCE_ORIGIN,
  GPTGOD_WEB_ORIGIN,
  GRSAI_ACCOUNT_PATH,
  GRSAI_API_BASE_URL,
  GRSAI_DISPLAY_NAME,
  GRSAI_HOSTNAMES,
  HANHEGUFEI_CHECK_IN_PAGE_PATH,
  HANHEGUFEI_ORIGIN,
  HUBWAY_ORIGIN,
  KAKOU_AI_CHECK_IN_PAGE,
  KAKOU_AI_ORIGINS,
  KIMI_API_BASE_URL,
  KIMI_CONSOLE_ORIGIN,
  KIMI_DISPLAY_NAME,
  KIMI_GLOBAL_API_BASE_URL,
  KIMI_GLOBAL_CONSOLE_ORIGIN,
  KIMI_GLOBAL_DISPLAY_NAME,
  KIMI_GLOBAL_HOSTNAMES,
  KIMI_HOSTNAMES,
  KRILL_HOSTNAMES,
  KRILL_WEB_ORIGIN,
  LAOZHANG_HOSTNAMES,
  LOXO_ORIGIN,
  LUNA_AI_HOSTNAMES,
  MIDCODE_DISPLAY_NAME,
  MIDCODE_HOSTNAMES,
  MIDCODE_WEB_ORIGIN,
  MODELFLARE_HOSTNAME,
  MODELFLARE_USER_ID_HEADER_NAME,
  NANOGPT_DISPLAY_NAME,
  NANOGPT_HOSTNAMES,
  NANOGPT_INFERENCE_BASE_URL,
  NANOGPT_WEB_ORIGIN,
  NOFXONE_DISPLAY_NAME,
  NOFXONE_HOSTNAMES,
  NOFXONE_INFERENCE_ORIGIN,
  NOFXONE_WEB_ORIGIN,
  NOVITA_DISPLAY_NAME,
  NOVITA_HOSTNAMES,
  NOVITA_WEB_ORIGIN,
  OPENROUTER_API_BASE_URL,
  OPENROUTER_DISPLAY_NAME,
  OPENROUTER_HOSTNAMES,
  OPENROUTER_WEB_ORIGIN,
  PMAPI_DISPLAY_NAME,
  PMAPI_HOSTNAMES,
  PMPLAN_DISPLAY_NAME,
  PMPLAN_HOSTNAMES,
  QULINK_HOSTNAMES,
  REFABLE_API_BASE_URL,
  REFABLE_DISPLAY_NAME,
  REFABLE_HOSTNAMES,
  REFABLE_WEB_ORIGIN,
  RELAYFOR_DISPLAY_NAME,
  RELAYFOR_HOSTNAMES,
  RELAYFOR_LOGIN_PATH,
  REQUESTY_API_BASE_URL,
  REQUESTY_DISPLAY_NAME,
  REQUESTY_HOSTNAMES,
  REQUESTY_WEB_ORIGIN,
  RIGHTCODE_DISPLAY_NAME,
  RIGHTCODE_HOSTNAMES,
  RIGHTCODE_LOGIN_PATH,
  ROUTERPARK_ANNOUNCEMENTS_PATH,
  ROUTERPARK_DISPLAY_NAME,
  ROUTERPARK_HOSTNAMES,
  ROUTERPARK_LOGIN_PATH,
  ROUTERPARK_OPENAI_BASE_URL,
  ROUTERPARK_WEB_ORIGIN,
  SHAREDCHAT_HOSTNAMES,
  SHAREDCHAT_WEB_ORIGIN,
  SITE_TYPES,
  STELLAISLE_ORIGIN,
  SUIXIANG_CHECK_IN_PAGE,
  SUIXIANG_ORIGINS,
  TEAMO_ROUTER_API_KEYS_PATH,
  TEAMO_ROUTER_DISPLAY_NAME,
  TEAMO_ROUTER_HOSTNAMES,
  TEAMO_ROUTER_INFERENCE_BASE_URL,
  TEAMO_ROUTER_LOGIN_PATH,
  TRUSTED_ROUTER_API_BASE_URL,
  TRUSTED_ROUTER_DISPLAY_NAME,
  TRUSTED_ROUTER_HOSTNAMES,
  TRUSTED_ROUTER_WEB_ORIGIN,
  VC_CHECK_IN_PAGE_PATH,
  VC_ORIGIN,
  VERCEL_ACCESS_TOKENS_PATH,
  VERCEL_AI_GATEWAY_API_BASE_URL,
  VERCEL_AI_GATEWAY_DISPLAY_NAME,
  VERCEL_AI_GATEWAY_HOSTNAMES,
  VERCEL_WEB_ORIGIN,
  WEIWAN_DISPLAY_NAME,
  WEIWAN_HOSTNAMES,
  WORKBUDDY_DISPLAY_NAME,
  WORKBUDDY_HOSTNAMES,
  WORKBUDDY_USAGE_PATH,
  WORKBUDDY_WEB_ORIGIN,
  XIAOEN_HOSTNAMES,
  XMIAOM_ORIGIN,
} from "./identifiers"

/**
 * Builds the legacy account-site title matcher for one registered site type.
 */
function makeTitleRegex(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const pattern = escaped.replace(/-/g, "[-_ ]?")
  return new RegExp(`\\b${pattern}\\b`, "i")
}

const NEW_API_USAGE_PATH = "/console/log"
const NEW_API_CHECKIN_PATH = "/console/personal"
// https://github.com/QuantumNous/new-api/blob/387a40914853310d69adc2f52474134ced5f4811/web/src/features/security/index.tsx
const NEW_API_CREDENTIALS_PATH = "/security#security-access"

// Preserve the existing compatibility allowlist for forks without a recorded
// callback source. Verified upstreams below declare their own completion paths.
const NEW_API_COMPATIBLE_LOGIN = {
  methods: ["github", "linuxdo"],
  protocols: {
    newApi: {
      userIdHeader: "New-Api-User",
      completionPaths: [
        "/console",
        "/console/token",
        "/dashboard",
        "/app/tokens",
      ],
    },
  },
} as const satisfies AccountSiteLoginConfig

const SHAREDCHAT_CODEX_DASHBOARD_PATH =
  "/list/#/vibe-code/dashboard?activeMenu=dashboard&service=codex"

const ACCOUNT_SITE_AUTH_TYPES = {
  AccessToken: AuthTypeEnum.AccessToken,
  Cookie: AuthTypeEnum.Cookie,
} as const

const ACCOUNT_SCOPE = [ACCOUNT_SITE_DEFINITION_SCOPES.Account] as const
const MANAGED_SCOPE = [ACCOUNT_SITE_DEFINITION_SCOPES.Managed] as const
const ACCOUNT_AND_MANAGED_SCOPES = [
  ACCOUNT_SITE_DEFINITION_SCOPES.Account,
  ACCOUNT_SITE_DEFINITION_SCOPES.Managed,
] as const

// Console routes below preserve the verified provider navigation contracts:
// New API/Veloera/DoneHub upstream route definitions;
// Wheel: github.com/kunish/wheel/blob/HEAD/apps/web/src/routes.tsx
// AxonHub: github.com/looplj/axonhub/blob/HEAD/frontend/src/routeTree.gen.ts
// Claude Code Hub: github.com/ding113/claude-code-hub/tree/HEAD/src/app
const LEGACY_MANAGED_CHANNEL_POLICY = {
  labelKey: "settings:managedSite.newApi",
  getStartedUrl: "https://docs.newapi.ai/en/docs/installation",
  messagesKey: "newapi",
  primaryKind: MANAGED_RESOURCE_KINDS.Channel,
  itemLabelKey: "managedSiteChannels:table.columns.name",
  tableFieldIds: [],
  detailFieldIds: [],
  settingsTarget: { tabId: "managedSite" },
} as const satisfies Omit<
  ManagedResourceProductPolicy,
  "consoleRoutes" | "legacyNumericChannelConfig"
>

export const ACCOUNT_SITE_TYPE_ORDER = [
  SITE_TYPES.ONE_API,
  SITE_TYPES.NEW_API,
  SITE_TYPES.APIYI,
  SITE_TYPES.LAOZHANG,
  SITE_TYPES.SHELL_API,
  SITE_TYPES.MODELFLARE,
  SITE_TYPES.QULINK,
  SITE_TYPES.ANYROUTER,
  SITE_TYPES.VELOERA,
  SITE_TYPES.ONE_HUB,
  SITE_TYPES.DONE_HUB,
  SITE_TYPES.V_API,
  SITE_TYPES.VO_API_V2,
  SITE_TYPES.VO_API,
  SITE_TYPES.SUPER_API,
  SITE_TYPES.RIX_API,
  SITE_TYPES.NEO_API,
  SITE_TYPES.WONG_GONGYI,
  SITE_TYPES.SUB2API,
  SITE_TYPES.AIHUBMIX,
  SITE_TYPES.SHAREDCHAT,
  SITE_TYPES.FREEMODEL,
  SITE_TYPES.DAHL,
  SITE_TYPES.FOXCODE,
  SITE_TYPES.XIAOEN,
  SITE_TYPES.WEIWAN,
  SITE_TYPES.EMRANK,
  SITE_TYPES.KRILL,
  SITE_TYPES.APIONE,
  SITE_TYPES.DAYA,
  SITE_TYPES.PMAPI,
  SITE_TYPES.PMPLAN,
  SITE_TYPES.CUBENCE,
  SITE_TYPES.RIGHT_CODE,
  SITE_TYPES.RELAYFOR,
  SITE_TYPES.REQUESTY,
  SITE_TYPES.OPENROUTER,
  SITE_TYPES.KIMI,
  SITE_TYPES.KIMI_GLOBAL,
  SITE_TYPES.GRSAI,
  SITE_TYPES.VERCEL_AI_GATEWAY,
  SITE_TYPES.NOVITA,
  SITE_TYPES.AIMLAPI,
  SITE_TYPES.NANOGPT,
  SITE_TYPES.BANANAROUTER,
  SITE_TYPES.TEAMO_ROUTER,
  SITE_TYPES.REFABLE,
  SITE_TYPES.MIDCODE,
  SITE_TYPES.NOFXONE,
  SITE_TYPES.WORKBUDDY,
  SITE_TYPES.ROUTERPARK,
  SITE_TYPES.GPTGOD,
  SITE_TYPES.TRUSTED_ROUTER,
  SITE_TYPES.UNKNOWN,
] as const

export type AccountSiteDefinitionType = (typeof ACCOUNT_SITE_TYPE_ORDER)[number]

// GitHub stars (2026-12-23), in descending order. See docs/agents/site-integrations.md.
// cheaper-inference/OmniRoute 95812, router-for-me/CLIProxyAPI 61182,
// QuantumNous/new-api 54076, yetone/magpie 51551, Wei-Shaw/sub2api 48000,
// tbphp/gpt-load 7273, looplj/axonhub 5568, ding113/claude-code-hub 3395,
// bestruirui/octopus 2766, Veloera/Veloera 1630 (2026-10-15, provisional),
// deanxv/done-hub 818.
export const MANAGED_SITE_TYPE_ORDER = [
  SITE_TYPES.OMNIROUTE,
  SITE_TYPES.CLI_PROXY_API,
  SITE_TYPES.NEW_API,
  SITE_TYPES.MAGPIE,
  SITE_TYPES.SUB2API,
  SITE_TYPES.GPT_LOAD,
  SITE_TYPES.AXON_HUB,
  SITE_TYPES.CLAUDE_CODE_HUB,
  SITE_TYPES.OCTOPUS,
  SITE_TYPES.VELOERA,
  SITE_TYPES.DONE_HUB,
] as const

export type ManagedSiteDefinitionType = (typeof MANAGED_SITE_TYPE_ORDER)[number]

const ACCOUNT_SITE_DEFINITIONS = [
  {
    siteType: SITE_TYPES.PMPLAN,
    redemptionCodeKinds: [REDEMPTION_CODE_KINDS.PmplanResetCard],
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Pmplan,
    onboarding: {
      displayName: PMPLAN_DISPLAY_NAME,
      detection: { hostnames: PMPLAN_HOSTNAMES },
      routes: {
        loginPath: "/v1/oauth/login",
        usagePath: "/#/usage",
        adminCredentialsPath: "/#/keys",
        pricingPath: "/#/models",
        checkInPath: "/#/",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: "/#/",
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: PMPLAN_HOSTNAMES,
        inferFromHostname: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.XIAOEN,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Xiaoen,
    onboarding: {
      displayName: "肖恩 AI",
      detection: { hostnames: XIAOEN_HOSTNAMES },
      routes: {
        loginPath: "/login",
        usagePath: "/dashboard/models",
        adminCredentialsPath: "/dashboard/keys",
        pricingPath: "/dashboard/models",
        checkInPath: "/dashboard",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: "/dashboard/messages",
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: XIAOEN_HOSTNAMES,
        inferFromHostname: true,
        storeOriginOnly: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.WEIWAN,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Weiwan,
    onboarding: {
      displayName: WEIWAN_DISPLAY_NAME,
      detection: { hostnames: WEIWAN_HOSTNAMES },
      routes: {
        loginPath: "/",
        usagePath: null,
        adminCredentialsPath: null,
        checkInPath: "/",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: WEIWAN_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: WEIWAN_HOSTNAMES,
        inferFromHostname: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.EMRANK,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Emrank,
    onboarding: {
      displayName: EMRANK_DISPLAY_NAME,
      detection: { hostnames: EMRANK_HOSTNAMES },
      routes: {
        loginPath: "/login",
        usagePath: "/requests",
        adminCredentialsPath: "/api-keys",
        pricingPath: "/models",
        checkInPath: "/account",
        accessTokenPath: null,
        redeemPath: "/account",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // https://emrank.tech: only the HttpOnly `__Host-gateway_session`
        // console session is verified; PAT/system-token auth stays out of scope.
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: EMRANK_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      createdToken: {
        secretHandling:
          ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog,
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: EMRANK_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: EMRANK_WEB_ORIGIN,
        duplicateOrigin: EMRANK_WEB_ORIGIN,
        inferenceApiBaseUrls: { openAiCompatible: EMRANK_API_BASE_URL },
      },
    },
  },
  {
    siteType: SITE_TYPES.KRILL,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Krill,
    onboarding: {
      displayName: "Krill AI",
      detection: { hostnames: KRILL_HOSTNAMES },
      routes: {
        loginPath: "/login",
        usagePath: "/app/logs",
        adminCredentialsPath: "/app/keys",
        pricingPath: "/app/pricing",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: "/app",
        siteAnnouncementsPath: "/app/announcements",
      },
    },
    productProfile: {
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: KRILL_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "email"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // Channels gate billing routes, so the catalogue carries no model groups.
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: KRILL_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: KRILL_WEB_ORIGIN,
        duplicateOrigin: KRILL_WEB_ORIGIN,
      },
    },
  },
  {
    siteType: SITE_TYPES.APIONE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Apione,
    onboarding: {
      displayName: APIONE_DISPLAY_NAME,
      detection: { hostnames: APIONE_HOSTNAMES },
      routes: {
        loginPath: APIONE_BILLING_PATH,
        usagePath: "/zh/app/usage",
        adminCredentialsPath: "/zh/app/api-keys",
        pricingPath: APIONE_MODELS_PATH,
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      auth: {
        // Browser-managed login only. No cookie is copied or supplied.
        supportsStoredCookie: false,
        usesBrowserCookieSession: true,
        readsWalletFromConsole: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: APIONE_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.PUBLIC_CANDIDATES,
      },
      createdToken: {
        secretHandling:
          ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog,
      },
      urls: {
        recognizedHostnames: APIONE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: APIONE_ORIGIN,
        duplicateOrigin: APIONE_ORIGIN,
        managedChannelOrigin: APIONE_API_BASE_URL,
        inferenceApiBaseUrls: { openAiCompatible: APIONE_API_BASE_URL },
      },
    },
  },
  {
    siteType: SITE_TYPES.DAYA,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Daya,
    onboarding: {
      displayName: "Daya API",
      detection: { hostnames: DAYA_HOSTNAMES },
      routes: {
        loginPath: "/login",
        usagePath: "/console/usage",
        adminCredentialsPath: "/keys",
        pricingPath: "/catalog/models",
        checkInPath: "/rewards",
        accessTokenPath: null,
        // The purchase page hosts the current unified code application form.
        redeemPath: "/purchase",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      auth: {
        // Only the `daya_sid` console Cookie session is verified; the frontend
        // client exposes no personal-access-token or refresh contract.
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: DAYA_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // Group selection changes billing multipliers, not the model list.
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: DAYA_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: DAYA_WEB_ORIGIN,
        duplicateOrigin: DAYA_WEB_ORIGIN,
        managedChannelOrigin: DAYA_API_BASE_URL,
        inferenceApiBaseUrls: { openAiCompatible: DAYA_API_BASE_URL },
      },
    },
  },
  {
    siteType: SITE_TYPES.PMAPI,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Pmapi,
    onboarding: {
      displayName: PMAPI_DISPLAY_NAME,
      detection: { hostnames: PMAPI_HOSTNAMES },
      routes: {
        // PM-API (pmcat.top, pap.pmcat.top) is one program with independent
        // deployments. Its SPA routes on the hash (verified live: the plain
        // `/console` paths render the public landing page), so every page
        // route keeps the `/#/` prefix.
        loginPath: "/#/login",
        usagePath: "/#/console",
        checkInPath: "/#/console/wallet",
        adminCredentialsPath: "/#/console/tokens",
        pricingPath: "/#/pricing",
        accessTokenPath: null,
        redeemPath: "/#/console/wallet",
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // Groups are a real billing/routing dimension for PM-API (a token
        // group selects routing, the group ratio multiplies prices), like
        // the New API family.
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      urls: {
        // Both deployments are enumerated; each install keeps its own saved
        // URL, so no storage origin is pinned.
        recognizedHostnames: PMAPI_HOSTNAMES,
        inferFromHostname: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.CUBENCE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Cubence,
    onboarding: {
      displayName: "Cubence",
      detection: { hostnames: CUBENCE_HOSTNAMES },
      routes: {
        pricingPath: "/dashboard/model-plaza",
        loginPath: "/auth/login",
        usagePath: "/dashboard/analytics",
        adminCredentialsPath: "/dashboard/keys",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: "/dashboard/subscription",
        siteAnnouncementsPath: "/dashboard",
      },
    },
    productProfile: {
      auth: {
        // https://cubence.com/dashboard: only a console cookie session is verified.
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: CUBENCE_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      urls: {
        recognizedHostnames: CUBENCE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: CUBENCE_WEB_ORIGIN,
        managedChannelOrigin: CUBENCE_API_ORIGIN,
        duplicateOrigin: CUBENCE_WEB_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: `${CUBENCE_API_ORIGIN}/v1`,
          anthropic: CUBENCE_API_ORIGIN,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.FREEMODEL,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.FreeModel,
    onboarding: {
      displayName: "FreeModel",
      detection: { hostnames: FREEMODEL_HOSTNAMES },
      routes: {
        loginPath: "/",
        usagePath: "/dashboard/usage",
        adminCredentialsPath: "/dashboard/keys",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // freemodel.dev console APIs validate the live browser cookie session.
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: FREEMODEL_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: FREEMODEL_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: FREEMODEL_WEB_ORIGIN,
        managedChannelOrigin: FREEMODEL_OPENAI_BASE_URL,
        duplicateOrigin: FREEMODEL_WEB_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: FREEMODEL_OPENAI_BASE_URL,
          anthropic: FREEMODEL_ANTHROPIC_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.FOXCODE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.FoxCode,
    onboarding: {
      displayName: "FoxCode",
      detection: { hostnames: FOXCODE_HOSTNAMES },
      routes: {
        loginPath: "/auth/login",
        usagePath: "/usage",
        adminCredentialsPath: "/api-keys",
        pricingPath: "/model-square",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: "/redeem",
        siteAnnouncementsPath: "/dashboard",
      },
    },
    productProfile: {
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: FOXCODE_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      urls: {
        recognizedHostnames: FOXCODE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: FOXCODE_WEB_ORIGIN,
        duplicateOrigin: FOXCODE_WEB_ORIGIN,
        managedChannelOrigin: FOXCODE_INFERENCE_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: `${FOXCODE_INFERENCE_ORIGIN}/v1`,
          anthropic: FOXCODE_INFERENCE_ORIGIN,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.DAHL,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Dahl,
    onboarding: {
      displayName: "Dahl",
      detection: { hostnames: DAHL_HOSTNAMES },
      routes: {
        loginPath: "/account",
        usagePath: "/account#profile",
        adminCredentialsPath: "/account",
        pricingPath: "/pricing/",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: DAHL_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: DAHL_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: DAHL_WEB_ORIGIN,
        duplicateOrigin: DAHL_WEB_ORIGIN,
        managedChannelOrigin: `${DAHL_WEB_ORIGIN}/v1`,
        inferenceApiBaseUrls: { openAiCompatible: `${DAHL_WEB_ORIGIN}/v1` },
      },
    },
  },
  {
    siteType: SITE_TYPES.ONE_API,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: { titlePatterns: [makeTitleRegex(SITE_TYPES.ONE_API)] },
      routes: {
        // One API default/air themes: https://github.com/songquanpeng/one-api/blob/main/web/default/src/App.js
        // These pages do not use New API's /console prefix.
        usagePath: "/log",
        redeemPath: "/topup",
        adminCredentialsPath: "/user/edit",
        loginPath: "/login",
        checkInPath: null,
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.NEW_API,
    tokenKey: { optionalSkPrefix: true },
    accountLogin: {
      ...NEW_API_COMPATIBLE_LOGIN,
      passwordIdentity: ACCOUNT_PASSWORD_IDENTITIES.UsernameOrEmail,
      methods: [
        "github",
        "linuxdo",
        "discord",
        "oidc",
        ACCOUNT_LOGIN_METHODS.Password,
      ],
      // QuantumNous/new-api: v1.0.0-rc.37 web/src/routes/oauth/$provider.tsx;
      // earlier web/src/components/OAuth2Callback.js completes under /console.
      protocols: {
        newApi: {
          ...NEW_API_COMPATIBLE_LOGIN.protocols.newApi,
          completionPaths: ["/console", "/console/token", "/dashboard"],
        },
      },
    },
    scopes: ACCOUNT_AND_MANAGED_SCOPES,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: { channels: "/channels", tokens: "/keys" },
      tableFieldIds: NEW_API_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: NEW_API_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
    },
    onboarding: {
      displayName: "New API",
      manualAddGuideAnchor: ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS.NewApi,
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Security,
        showRotationWarning: true,
      },
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.NEW_API)],
        compatUserIdHeaderNames: ["New-API-User"],
      },
      routes: {
        // https://github.com/QuantumNous/new-api/blob/bdef117505247769268b209665fb3ad7554c3da7/web/src/routes/pricing/index.tsx
        pricingPath: "/pricing",
        pricingSearchParam: "search",
        usagePath: NEW_API_USAGE_PATH,
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CREDENTIALS_PATH,
        loginPath: "/login",
        accessTokenPath: NEW_API_CREDENTIALS_PATH,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
    },
    checkInPathsByOrigin: {
      // The custom console serves its native check-in on /dashboard (#1785).
      "https://ai.facai.cloudns.org": "/dashboard",
      // A6API serves its separate Free Tokens daily check-in on this hash route.
      [A6API_ORIGIN]: A6API_FREE_TOKEN_CHECK_IN_PAGE,
      [STELLAISLE_ORIGIN]: "/start",
      [XMIAOM_ORIGIN]: "/dashboard/overview",
    },
  },
  {
    siteType: SITE_TYPES.APIYI,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: { hostnames: [APIYI_HOSTNAME] },
      browserUserStorage: BROWSER_USER_STORES.ApiYi,
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.ApiYi,
        showRotationWarning: false,
      },
      routes: {
        // https://api.apiyi.com/account/pricing (v29.8.9)
        pricingPath: "/account/pricing",
        // https://api.apiyi.com/ (v29.8.9) dashboard routes.
        usagePath: "/log",
        redeemPath: "/account/topup/recharge",
        adminCredentialsPath: "/account/profile",
        accessTokenPath: "/account/profile",
        loginPath: "/login",
        checkInPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.LAOZHANG,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      displayName: "LaoZhang API",
      browserUserStorage: BROWSER_USER_STORES.ApiYi,
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.LaoZhang,
        showRotationWarning: false,
      },
      detection: {
        hostnames: LAOZHANG_HOSTNAMES,
        titlePatterns: [/\blaozhang\s*api\b/i],
      },
      // https://api2.laozhang.ai/account/profile, observed v31.1.5.
      routes: {
        pricingPath: "/account/pricing",
        usagePath: "/log",
        redeemPath: "/account/topup/recharge",
        adminCredentialsPath: "/account/profile",
        accessTokenPath: "/account/profile",
        loginPath: "/login",
        checkInPath: null,
        siteAnnouncementsPath: "/account",
      },
    },
    productProfile: {
      auth: {
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: LAOZHANG_HOSTNAMES,
      },
      urls: {
        recognizedHostnames: LAOZHANG_HOSTNAMES,
        inferFromHostname: true,
        duplicateOrigin: "https://api.laozhang.ai",
      },
    },
  },
  {
    siteType: SITE_TYPES.SHELL_API,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      displayName: "Shell API",
      browserUserStorage: BROWSER_USER_STORES.ApiYi,
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.ShellApi,
        showRotationWarning: true,
      },
      routes: {
        loginPath: "/login",
        pricingPath: "/account/pricing",
        usagePath: "/log",
        checkInPath: null,
        adminCredentialsPath: "/account/profile",
        accessTokenPath: "/account/profile",
        redeemPath: "/account/topup/recharge",
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      auth: {
        usesBrowserCookieSession: true,
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
      },
    },
  },
  {
    siteType: SITE_TYPES.QULINK,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    onboarding: {
      displayName: "Qulink",
      browserUserStorage: BROWSER_USER_STORES.Qulink,
      detection: { hostnames: QULINK_HOSTNAMES },
      routes: {
        pricingPath: "/points/models",
        usagePath: "/points/account?tab=usage",
        checkInPath: "/points/check-in",
        loginPath: "/login",
        adminCredentialsPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      auth: {
        usesBrowserCookieSession: true,
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: QULINK_HOSTNAMES,
      },
      urls: { recognizedHostnames: QULINK_HOSTNAMES, inferFromHostname: true },
    },
  },
  {
    siteType: SITE_TYPES.MODELFLARE,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        hostnames: [MODELFLARE_HOSTNAME],
        titlePatterns: [/\bmodel\s*flare\b/i],
        compatUserIdHeaderNames: [MODELFLARE_USER_ID_HEADER_NAME],
      },
      routes: {
        usagePath: NEW_API_USAGE_PATH,
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        loginPath: "/login",
        accessTokenPath: NEW_API_CREDENTIALS_PATH,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      // The canonical deployment authenticates account APIs with its browser
      // session plus X-ModelFlare-User: https://modelflare.dev/
      auth: {
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: [MODELFLARE_HOSTNAME],
      },
    },
  },
  {
    siteType: SITE_TYPES.ANYROUTER,
    // anyrouter.top public status and native login bundle verified 2026-11-04.
    accountLogin: {
      methods: ["github", "linuxdo", ACCOUNT_LOGIN_METHODS.Password],
      supportsCredentialRecovery: true,
      protocols: {
        newApi: {
          userIdHeader: "New-Api-User",
          completionPaths: ["/console", "/console/token"],
        },
      },
    },
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      displayName: "AnyRouter",
      detection: { titlePatterns: [/\bany\s*router\b/i] },
      routes: {
        checkInPath: "/console/topup",
        loginPath: "/login",
        usagePath: NEW_API_USAGE_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: null,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      auth: {
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: ["anyrouter.top"],
      },
    },
  },
  {
    siteType: SITE_TYPES.SUB2API,
    checkInPathsByOrigin: {
      ...Object.fromEntries(
        KAKOU_AI_ORIGINS.map((origin) => [origin, KAKOU_AI_CHECK_IN_PAGE]),
      ),
      [HANHEGUFEI_ORIGIN]: HANHEGUFEI_CHECK_IN_PAGE_PATH,
      [HUBWAY_ORIGIN]: "/daily-benefits",
      "https://api.huihuiyun.top": "/affiliate",
      [LOXO_ORIGIN]: "/check-in",
      ...Object.fromEntries(
        SUIXIANG_ORIGINS.map((origin) => [origin, SUIXIANG_CHECK_IN_PAGE]),
      ),
      [VC_ORIGIN]: VC_CHECK_IN_PAGE_PATH,
      "https://nbapi.moyuhut.top": "/checkin",
      "https://ybo50.cloud": "/checkin",
      "https://tokenfuture.si": "/custom/public-benefits",
    },
    scopes: ACCOUNT_AND_MANAGED_SCOPES,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Sub2Api,
    legacyAccountTokenScope: "account",
    accountLogin: {
      passwordIdentity: ACCOUNT_PASSWORD_IDENTITIES.Email,
      supportsCredentialRecovery: true,
      // Wei-Shaw/sub2api@881f320: public settings and native OAuth start routes.
      methods: [
        "github",
        "google",
        "linuxdo",
        "oidc",
        "dingtalk",
        "wechat",
        ACCOUNT_LOGIN_METHODS.Password,
      ],
    },
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: { channels: "/admin/accounts", tokens: "/keys" },
      labelKey: "settings:managedSite.sub2api",
      getStartedUrl: "https://github.com/Wei-Shaw/sub2api#deployment",
      messagesKey: "sub2api",
      tableFieldIds: SUB2API_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: SUB2API_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
      settingsTarget: {
        ...LEGACY_MANAGED_CHANNEL_POLICY.settingsTarget,
        anchor: SETTINGS_ANCHORS.SUB2API,
      },
    },
    onboarding: {
      displayName: "Sub2API",
      manualAddGuideAnchor: ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS.Sub2Api,
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.SUB2API)],
        // AI-ROUTER is a split-origin fork: its browser origin answers neither
        // the title match nor the `/api/v1/auth/me` shape probe, so the hostname
        // has to be registered explicitly.
        hostnames: [...AI_ROUTER_HOSTNAMES, ...LUNA_AI_HOSTNAMES],
      },
      routes: {
        // https://github.com/Wei-Shaw/sub2api/blob/main/frontend/src/router/index.ts
        pricingPath: "/model-plaza",
        usagePath: "/usage",
        redeemPath: "/redeem",
        // Admin API Key lives in Settings > Security; the tab has no URL route.
        // github.com/Wei-Shaw/sub2api/blob/b7dba62678a834080564966c002fd0ca2b328b7a/frontend/src/views/admin/SettingsView.vue
        adminCredentialsPath: "/admin/settings",
        siteAnnouncementsPath: "/dashboard",
        loginPath: "/login",
        checkInPath: null,
        accessTokenPath: null,
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      authSession: {
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        presentation:
          ACCOUNT_SITE_MODEL_LIST_PRESENTATIONS.ACCOUNT_VISIBLE_PLAZA,
      },
      urls: {
        // Only enumerated deployments are recognized by hostname; other Sub2API
        // forks stay title/probe detected so a self-hosted install is never
        // mistaken for a registered one.
        recognizedHostnames: [...AI_ROUTER_HOSTNAMES, ...LUNA_AI_HOSTNAMES],
      },
    },
  },
  {
    siteType: SITE_TYPES.AIHUBMIX,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Aihubmix,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.AIHUBMIX)],
        hostnames: AIHUBMIX_HOSTNAMES,
      },
      routes: {
        loginPath: AIHUBMIX_LOGIN_PATH,
        usagePath: "/statistics",
        redeemPath: "/topup",
        checkInPath: null,
        adminCredentialsPath: "/",
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      metrics: {
        legacyTodayStatsAvailability: {
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
          },
          requests: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
          },
          tokens: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
          income: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
        },
      },
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      createdToken: {
        secretHandling:
          ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog,
      },
      identity: {
        usernameRequired: true,
        storedUserIdentityFields: ["username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      tokenForm: {
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.SubnetLimit,
      },
      urls: {
        recognizedHostnames: AIHUBMIX_HOSTNAMES,
        inferFromHostname: true,
        loginOrigin: AIHUBMIX_WEB_ORIGIN,
        storageOrigin: AIHUBMIX_WEB_ORIGIN,
        duplicateOrigin: AIHUBMIX_WEB_ORIGIN,
        autoDetectOrigin: AIHUBMIX_API_ORIGIN,
        managedChannelOrigin: AIHUBMIX_API_ORIGIN,
      },
    },
  },
  {
    siteType: SITE_TYPES.SHAREDCHAT,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.SharedChat,
    onboarding: {
      detection: {
        hostnames: SHAREDCHAT_HOSTNAMES,
      },
      routes: {
        loginPath: "/list/#/login",
        usagePath: SHAREDCHAT_CODEX_DASHBOARD_PATH,
        adminCredentialsPath: SHAREDCHAT_CODEX_DASHBOARD_PATH,
        siteAnnouncementsPath: SHAREDCHAT_CODEX_DASHBOARD_PATH,
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: SHAREDCHAT_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: SHAREDCHAT_HOSTNAMES,
        storageOrigin: SHAREDCHAT_WEB_ORIGIN,
        duplicateOrigin: SHAREDCHAT_WEB_ORIGIN,
      },
    },
  },
  {
    siteType: SITE_TYPES.RIGHT_CODE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.RightCode,
    onboarding: {
      displayName: RIGHTCODE_DISPLAY_NAME,
      detection: {
        hostnames: RIGHTCODE_HOSTNAMES,
      },
      // Console routes verified against the deployment's own router table; the
      // deployment serves the same console on right.codes, www.right.codes and
      // rightapi.ai. https://docs.rightapi.ai/docs/rc_quick_start/models.html
      routes: {
        loginPath: RIGHTCODE_LOGIN_PATH,
        usagePath: "/use-logs",
        adminCredentialsPath: "/api-keys",
        siteAnnouncementsPath: "/dashboard",
        pricingPath: "/models",
        // Right Code has no check-in flow, and its activation-code redemption
        // contract is not verified yet, so neither page is offered.
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: true,
        // The console never shows the numeric account id, and the token alone
        // authenticates every call, so manual adds must not demand it.
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      tokenForm: {
        // Keys carry no network restrictions; only channel, models and quota.
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
      },
      // The three delivery domains are equivalent; accounts keep whichever host
      // they were detected on instead of being rewritten to a canonical origin.
      urls: {
        recognizedHostnames: RIGHTCODE_HOSTNAMES,
        inferFromHostname: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.RELAYFOR,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.RelayFor,
    onboarding: {
      displayName: RELAYFOR_DISPLAY_NAME,
      detection: {
        hostnames: RELAYFOR_HOSTNAMES,
        titlePatterns: [makeTitleRegex("RelayFor")],
      },
      routes: {
        loginPath: RELAYFOR_LOGIN_PATH,
        usagePath: "/console/#usage",
        adminCredentialsPath: "/console/#tokens",
        siteAnnouncementsPath: "/console/#overview",
        pricingPath: "/console/#models",
        checkInPath: "/console/#overview",
        accessTokenPath: null,
        redeemPath: "/console/#redeem",
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: true,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      tokenForm: {
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
      },
      urls: {
        recognizedHostnames: RELAYFOR_HOSTNAMES,
        inferFromHostname: true,
      },
    },
  },
  {
    siteType: SITE_TYPES.REQUESTY,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Requesty,
    onboarding: {
      displayName: REQUESTY_DISPLAY_NAME,
      // The manage key is the only credential; the Clerk console session is
      // not API-accessible, so the form guides manual key creation.
      accountForm: {
        defaultSiteName: REQUESTY_DISPLAY_NAME,
        accessTokenLabelKey: "form.credentials.requesty.managementKey.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.requesty.managementKey.guidanceTitle",
        accessTokenGuidanceKey:
          "form.credentials.requesty.managementKey.guidance",
        // The console's Clerk session can mint a manage key from a temp
        // window; failures fall back to the guidance above.
        autoCreateAccessToken: true,
      },
      detection: { hostnames: REQUESTY_HOSTNAMES },
      // Console routes observed on app.requesty.ai, 2026-10-21. The management
      // API lives on api-v2.requesty.ai, not the console origin.
      routes: {
        loginPath: "/sign-in",
        usagePath: "/analytics",
        adminCredentialsPath: "/api-keys",
        pricingPath: "/model-library",
        checkInPath: null,
        accessTokenPath: "/api-keys",
        redeemPath: "/billing",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      auth: {
        // Only the manage API key is a verified background credential; the
        // console's Clerk session is not documented for API use.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: [],
      },
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: REQUESTY_HOSTNAMES,
        storageOrigin: REQUESTY_WEB_ORIGIN,
        duplicateOrigin: REQUESTY_WEB_ORIGIN,
        managedChannelOrigin: REQUESTY_API_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: REQUESTY_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.VO_API_V2,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.VoApiV2,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        titlePatterns: [/^(?:.* - )?VoAPI公益站$/i],
      },
      routes: {
        usagePath: "/dash?_userMenuKey=dash",
        checkInPath: "/checkIn?_userMenuKey=checkIn",
        adminCredentialsPath: "/keys?_userMenuKey=keys",
        loginPath: "/login",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
      },
    },
  },
  {
    siteType: SITE_TYPES.OPENROUTER,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.OpenRouter,
    onboarding: {
      displayName: OPENROUTER_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: OPENROUTER_WEB_ORIGIN,
        defaultSiteName: OPENROUTER_DISPLAY_NAME,
        accessTokenLabelKey: "form.credentials.openrouter.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.openrouter.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.openrouter.guidance",
      },
      manualAddGuideAnchor: ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS.OpenRouter,
      detection: { hostnames: OPENROUTER_HOSTNAMES },
      routes: {
        // Hosted dashboard: https://openrouter.ai/activity and /settings/credits.
        // Both pages redirect signed-out users to /sign-in.
        loginPath: "/sign-in",
        usagePath: "/activity",
        redeemPath: "/settings/credits",
        adminCredentialsPath: "/settings/management-keys",
        checkInPath: null,
        accessTokenPath: "/settings/management-keys",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: [],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: OPENROUTER_HOSTNAMES,
        storageOrigin: OPENROUTER_WEB_ORIGIN,
        duplicateOrigin: OPENROUTER_WEB_ORIGIN,
        managedChannelOrigin: OPENROUTER_API_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: OPENROUTER_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.TRUSTED_ROUTER,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.TrustedRouter,
    onboarding: {
      displayName: TRUSTED_ROUTER_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: TRUSTED_ROUTER_WEB_ORIGIN,
        defaultSiteName: TRUSTED_ROUTER_DISPLAY_NAME,
        defaultExchangeRate: DEFAULT_USD_TO_CNY_RATE,
        preserveUserExchangeRateOnDetection: true,
        accessTokenLabelKey: "form.credentials.trustedrouter.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.trustedrouter.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.trustedrouter.guidance",
      },
      detection: { hostnames: TRUSTED_ROUTER_HOSTNAMES },
      routes: {
        pricingPath: "/models",
        // The console sends signed-out users to /?reason=signin.
        loginPath: "/?reason=signin",
        usagePath: "/console/activity",
        redeemPath: "/console/credits",
        adminCredentialsPath: "/console/api-keys",
        checkInPath: null,
        accessTokenPath: "/console/api-keys",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: TRUSTED_ROUTER_HOSTNAMES,
        storageOrigin: TRUSTED_ROUTER_WEB_ORIGIN,
        duplicateOrigin: TRUSTED_ROUTER_WEB_ORIGIN,
        managedChannelOrigin: TRUSTED_ROUTER_API_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: TRUSTED_ROUTER_API_BASE_URL,
        },
      },
    },
  },

  {
    siteType: SITE_TYPES.KIMI,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform,
    onboarding: {
      displayName: KIMI_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: KIMI_CONSOLE_ORIGIN,
        defaultSiteName: KIMI_DISPLAY_NAME,
      },
      detection: { hostnames: KIMI_HOSTNAMES },
      routes: {
        loginPath: "/console/account",
        usagePath: "/console/account",
        adminCredentialsPath: "/console/api-keys",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      authSession: {
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.KimiRefreshToken,
      },
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: true,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: KIMI_HOSTNAMES,
        storageOrigin: KIMI_CONSOLE_ORIGIN,
        duplicateOrigin: KIMI_CONSOLE_ORIGIN,
        managedChannelOrigin: KIMI_API_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: KIMI_API_BASE_URL,
          anthropic: "https://api.moonshot.cn/anthropic",
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.KIMI_GLOBAL,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform,
    onboarding: {
      displayName: KIMI_GLOBAL_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: KIMI_GLOBAL_CONSOLE_ORIGIN,
        defaultSiteName: KIMI_GLOBAL_DISPLAY_NAME,
      },
      detection: { hostnames: KIMI_GLOBAL_HOSTNAMES },
      routes: {
        loginPath: "/console/account",
        usagePath: "/console/account",
        adminCredentialsPath: "/console/api-keys",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      authSession: {
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.KimiRefreshToken,
      },
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: true,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: KIMI_GLOBAL_HOSTNAMES,
        storageOrigin: KIMI_GLOBAL_CONSOLE_ORIGIN,
        duplicateOrigin: KIMI_GLOBAL_CONSOLE_ORIGIN,
        managedChannelOrigin: KIMI_GLOBAL_API_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: KIMI_GLOBAL_API_BASE_URL,
          anthropic: "https://api.moonshot.ai/anthropic",
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.GRSAI,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Grsai,
    onboarding: {
      displayName: GRSAI_DISPLAY_NAME,
      detection: { hostnames: GRSAI_HOSTNAMES },
      // Console routes verified against the deployment's own router table. The
      // console is served on grsai.com and grsai.ai; it has no separate sign-in
      // route (/login, /sign-in and /register all answer 404), so /dashboard
      // owns the signed-out state and is what "open the console" means.
      routes: {
        loginPath: GRSAI_ACCOUNT_PATH,
        usagePath: "/dashboard/consumption-log",
        adminCredentialsPath: "/dashboard/api-keys",
        siteAnnouncementsPath: null,
        pricingPath: "/dashboard/models",
        // No check-in flow, no separate access-token page, no activation codes.
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
      },
    },
    productProfile: {
      auth: {
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        // The console identifies an account by its sign-in email and never
        // exposes a separate display name; the saved session token alone
        // authenticates every call, so manual adds must not demand an id.
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      tokenForm: {
        // Keys carry no network restrictions; only quota and expiry.
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
      },
      // The two console domains are equivalent; accounts keep whichever host
      // they were detected on instead of being rewritten to a canonical origin.
      urls: {
        recognizedHostnames: GRSAI_HOSTNAMES,
        inferFromHostname: true,
        inferenceApiBaseUrls: {
          openAiCompatible: GRSAI_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.AIMLAPI,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.AiMlApi,
    onboarding: {
      displayName: AIMLAPI_DISPLAY_NAME,
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.AiMlApi,
        showRotationWarning: false,
      },
      accountForm: {
        fixedSiteUrl: AIMLAPI_WEB_ORIGIN,
        defaultSiteName: AIMLAPI_DISPLAY_NAME,
        accessTokenLabelKey: "form.credentials.aimlApi.managementKey.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.aimlApi.managementKey.guidanceTitle",
        accessTokenGuidanceKey:
          "form.credentials.aimlApi.managementKey.guidance",
      },
      detection: { hostnames: AIMLAPI_HOSTNAMES },
      // Console routes verified 2026-10-24 against the Nuxt router table: the
      // signed-out entry is /app/auth, keys live at /app/keys, usage at
      // /app/usage and the promo-code form at /app/billing. Pricing is only
      // published on the marketing catalogue, not in the console.
      routes: {
        loginPath: AIMLAPI_LOGIN_PATH,
        usagePath: AIMLAPI_USAGE_PATH,
        adminCredentialsPath: AIMLAPI_KEYS_PATH,
        accessTokenPath: AIMLAPI_KEYS_PATH,
        pricingPath: AIMLAPI_MODELS_PATH,
        redeemPath: AIMLAPI_BILLING_PATH,
        // No check-in programme and no site announcement feed were observed.
        checkInPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      // Balance and usage come from the account's regular API key, so today's
      // statistics are only available on the deferred path that has the account.
      metrics: {
        deferredTodayStatsAvailability: {
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Complete,
          },
          requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
          tokens: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
          income: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
        },
        legacyTodayStatsAvailability: {
          consumption: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
          requests: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
          tokens: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
          income: {
            status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
            reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
          },
        },
      },
      authSession: {
        // Key management and billing reject each other's credential class, so
        // the account stores a regular API key beside its management key.
        kind: ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.SecondaryApiKey,
        secondaryCredential: "api-key",
      },
      auth: {
        // Only the management key is a console credential: the console has no
        // personal-access-token route, and its session JWT lives ~10 hours and
        // rotates single-use, so it is not saved as an account credential.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        // The numeric user id comes from `/v2/billing/detail`, which needs the
        // regular API key; accounts without one fall back to the key prefix.
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      createdToken: {
        // `POST /v1/keys` returns the only copy of the plaintext secret.
        secretHandling: ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.ResponseKey,
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      tokenForm: {
        // Keys expose model scopes, an expiry and a spend limit, but no
        // network restrictions.
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
      },
      urls: {
        recognizedHostnames: AIMLAPI_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: AIMLAPI_WEB_ORIGIN,
        duplicateOrigin: AIMLAPI_WEB_ORIGIN,
        managedChannelOrigin: `${AIMLAPI_API_BASE_URL}/v1`,
        inferenceApiBaseUrls: {
          openAiCompatible: `${AIMLAPI_API_BASE_URL}/v1`,
          anthropic: AIMLAPI_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.VERCEL_AI_GATEWAY,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.VercelAiGateway,
    onboarding: {
      displayName: VERCEL_AI_GATEWAY_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: VERCEL_WEB_ORIGIN,
        defaultSiteName: VERCEL_AI_GATEWAY_DISPLAY_NAME,
        accessTokenLabelKey: "form.credentials.vercel.accessToken.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.vercel.accessToken.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.vercel.accessToken.guidance",
      },
      // `vercel.com` serves every Vercel product; only the AI Gateway account
      // surface is adapted, so detection stays hostname-scoped and the account
      // form pins the AI Gateway dashboard.
      manualAddGuideAnchor:
        ACCOUNT_SITE_MANUAL_ADD_GUIDE_ANCHORS.VercelAiGateway,
      // The token page issues a fresh token; it never rotates an existing one.
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Vercel,
        showRotationWarning: false,
      },
      detection: { hostnames: VERCEL_AI_GATEWAY_HOSTNAMES },
      routes: {
        // `/ai-gateway` console routes are team-scoped (`/<team>/~/ai-gateway`);
        // the saved account URL cannot carry a slug. The adapter resolves usage
        // and key-management routes from the saved team identity.
        loginPath: "/login",
        usagePath: null,
        adminCredentialsPath: null,
        pricingPath: "/ai-gateway/models",
        checkInPath: null,
        accessTokenPath: VERCEL_ACCESS_TOKENS_PATH,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // A Vercel access token is the only credential that can manage AI
        // Gateway keys; credits also accept it when the request names the team.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: true,
        storedUserIdentityFields: ["id", "username"],
      },
      createdToken: {
        secretHandling:
          ACCOUNT_SITE_CREATED_TOKEN_SECRET_HANDLING.OneTimeSecretDialog,
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: VERCEL_AI_GATEWAY_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: VERCEL_WEB_ORIGIN,
        duplicateOrigin: VERCEL_WEB_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: VERCEL_AI_GATEWAY_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.GPTGOD,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.GptGod,
    onboarding: {
      displayName: GPTGOD_DISPLAY_NAME,
      detection: { hostnames: GPTGOD_HOSTNAMES },
      routes: {
        // The credits center hosts the check-in, redeem and model-price tabs;
        // top-ups, invite rebates and usage analytics live on the same page.
        loginPath: "/login",
        usagePath: "/token/welfare",
        adminCredentialsPath: "/keys/create",
        pricingPath: "/token/welfare",
        checkInPath: "/token/welfare",
        accessTokenPath: null,
        redeemPath: "/token/welfare",
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: GPTGOD_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.PUBLISHED_CATALOG,
      },
      urls: {
        recognizedHostnames: GPTGOD_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: GPTGOD_WEB_ORIGIN,
        duplicateOrigin: GPTGOD_WEB_ORIGIN,
        managedChannelOrigin: GPTGOD_INFERENCE_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: GPTGOD_API_BASE_URL,
          anthropic: GPTGOD_INFERENCE_ORIGIN,
        },
      },
    },
  },
] as const satisfies readonly RegisteredAccountSiteDefinition[]

const MANAGED_ONLY_SITE_DEFINITIONS = [
  {
    siteType: SITE_TYPES.CLI_PROXY_API,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: {
        channels: "/management.html",
        tokens: "/management.html",
      },
      labelKey: "settings:managedSite.cliProxyApi",
      getStartedUrl: "https://help.router-for.me/introduction/quick-start.html",
      messagesKey: "cliProxyApi",
      tableFieldIds: CLI_PROXY_API_TABLE_FIELDS,
      detailFieldIds: CLI_PROXY_API_DETAIL_FIELDS,
    },
  },
  {
    siteType: SITE_TYPES.OCTOPUS,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: { channels: "/model", tokens: "/keys" },
      labelKey: "settings:managedSite.octopus",
      getStartedUrl: "https://github.com/bestruirui/octopus#-quick-start",
      messagesKey: "octopus",
      tableFieldIds: OCTOPUS_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: OCTOPUS_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
    },
  },
  {
    siteType: SITE_TYPES.AXON_HUB,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: false,
      consoleRoutes: { channels: "/channels", tokens: "/api-keys" },
      labelKey: "settings:managedSite.axonHub",
      getStartedUrl:
        "https://github.com/looplj/axonhub#-部署指南--deployment-guide",
      messagesKey: "axonhub",
      tableFieldIds: AXON_HUB_TABLE_FIELD_IDS,
      detailFieldIds: AXON_HUB_DETAIL_FIELD_IDS,
      settingsTarget: {
        ...LEGACY_MANAGED_CHANNEL_POLICY.settingsTarget,
        anchor: SETTINGS_ANCHORS.AXON_HUB,
      },
    },
  },
  {
    siteType: SITE_TYPES.CLAUDE_CODE_HUB,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: {
        channels: "/settings/providers",
        tokens: "/dashboard/users",
      },
      labelKey: "settings:managedSite.claudeCodeHub",
      getStartedUrl:
        "https://github.com/ding113/claude-code-hub#-快速开始-quick-start",
      messagesKey: "claudecodehub",
      tableFieldIds: CLAUDE_CODE_HUB_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: CLAUDE_CODE_HUB_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
    },
  },
  {
    // OmniRoute is a self-hosted TypeScript fork of 9router, but it has diverged
    // far enough that the two share no usable contract: scoped bearer tokens
    // (no cookie session), connection-level base-URL overrides, and masked
    // channel reads all exist only here. Not a CLIProxyAPI alias either — that
    // integration is `/v0/management` + `X-Management-Key`.
    siteType: SITE_TYPES.OMNIROUTE,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: {
        channels: "/dashboard/providers",
        tokens: "/dashboard/api-manager",
      },
      labelKey: "settings:managedSite.omniroute",
      getStartedUrl: "https://github.com/diegosouzapw/OmniRoute#-quick-start",
      messagesKey: "omniroute",
      tableFieldIds: OMNIROUTE_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: OMNIROUTE_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
      settingsTarget: {
        ...LEGACY_MANAGED_CHANNEL_POLICY.settingsTarget,
        anchor: SETTINGS_ANCHORS.OMNIROUTE,
      },
    },
  },
  {
    // gpt-load is a self-hosted Go AI gateway. It owns no upstream account of
    // its own (no balance, plan, or check-in) and exposes no enumerable official
    // hostname, so it is managed-only with no account scope and no detection.
    // Its management object is a group: one channel driver, a credential pool,
    // and a model list. Not a New API-family alias: its control plane is
    // `/api/*` behind the root AUTH_KEY bearer, with a `{code,message,data}`
    // envelope whose error `code` is a string.
    siteType: SITE_TYPES.GPT_LOAD,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: {
        channels: "/groups",
        tokens: "/access-keys",
      },
      labelKey: "settings:managedSite.gptLoad",
      getStartedUrl: "https://github.com/tbphp/gpt-load#-quick-start",
      messagesKey: "gptLoad",
      tableFieldIds: GPT_LOAD_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: GPT_LOAD_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
      settingsTarget: {
        ...LEGACY_MANAGED_CHANNEL_POLICY.settingsTarget,
        anchor: SETTINGS_ANCHORS.GPT_LOAD,
      },
    },
  },
  {
    // Magpie Web owns native providers; desktop sign-ins do not give this
    // managed-only integration a saved-account capability.
    siteType: SITE_TYPES.MAGPIE,
    scopes: MANAGED_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported,
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: false,
      consoleRoutes: { channels: "/?view=providers", tokens: "/?view=gateway" },
      labelKey: "settings:managedSite.magpie",
      getStartedUrl: "https://usemagpie.ai/docs/start",
      messagesKey: "magpie",
      tableFieldIds: MAGPIE_TABLE_FIELDS,
      detailFieldIds: MAGPIE_DETAIL_FIELDS,
      settingsTarget: {
        ...LEGACY_MANAGED_CHANNEL_POLICY.settingsTarget,
        anchor: SETTINGS_ANCHORS.MAGPIE,
      },
    },
  },
] as const satisfies readonly AccountSiteDefinition[]

const ACCOUNT_SITE_DEFINITION_OVERRIDES = [
  {
    siteType: SITE_TYPES.VELOERA,
    tokenKey: { optionalSkPrefix: true },
    accountLogin: {
      ...NEW_API_COMPATIBLE_LOGIN,
      methods: ["github", "linuxdo", "oidc"],
      // github.com/Veloera/Veloera: middleware/auth.go and
      // web/src/components/OAuth2Callback.js own this session/header contract.
      protocols: {
        newApi: {
          userIdHeader: "Veloera-User",
          completionPaths: ["/app/tokens"],
        },
      },
    },
    scopes: ACCOUNT_AND_MANAGED_SCOPES,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: { channels: "/admin/channels", tokens: "/app/tokens" },
      labelKey: "settings:managedSite.veloera",
      getStartedUrl: "https://github.com/Veloera/Veloera#部署",
      messagesKey: "veloera",
      tableFieldIds: VELOERA_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: VELOERA_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
    },
    onboarding: {
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.VELOERA)],
        compatUserIdHeaderNames: ["Veloera-User"],
      },
      routes: {
        usagePath: "/app/logs/api-usage",
        checkInPath: "/app/me",
        redeemPath: "/app/wallet",
        adminCredentialsPath: "/app/me",
        loginPath: "/login",
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.DONE_HUB,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_AND_MANAGED_SCOPES,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    managedResource: {
      ...LEGACY_MANAGED_CHANNEL_POLICY,
      legacyNumericChannelConfig: true,
      consoleRoutes: { channels: "/panel/channel", tokens: "/panel/token" },
      labelKey: "settings:managedSite.doneHub",
      getStartedUrl: "https://github.com/deanxv/done-hub#部署",
      messagesKey: "donehub",
      tableFieldIds: DONE_HUB_MANAGED_RESOURCE_TABLE_FIELD_IDS,
      detailFieldIds: DONE_HUB_MANAGED_RESOURCE_DETAIL_FIELD_IDS,
    },
    onboarding: {
      detection: { titlePatterns: [makeTitleRegex(SITE_TYPES.DONE_HUB)] },
      routes: {
        // https://github.com/deanxv/done-hub/blob/main/web/src/routes/MainRoutes.jsx
        pricingPath: "/panel/model_price",
        usagePath: "/panel/log",
        redeemPath: "/panel/topup",
        adminCredentialsPath: "/panel/profile",
        loginPath: "/login",
        checkInPath: null,
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.NOVITA,
    balanceDetailsCopy: "novita",
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Novita,
    onboarding: {
      displayName: NOVITA_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: NOVITA_WEB_ORIGIN,
        defaultSiteName: NOVITA_DISPLAY_NAME,
        preserveUserExchangeRateOnDetection: true,
        accessTokenLabelKey: "form.credentials.novita.label",
        accessTokenGuidanceTitleKey: "form.credentials.novita.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.novita.guidance",
      },
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Novita,
        showRotationWarning: false,
      },
      detection: { hostnames: NOVITA_HOSTNAMES },
      routes: {
        // Novita has no standalone login page; the console shows the
        // sign-in modal, so it doubles as the login destination.
        loginPath: "/console",
        usagePath: "/console",
        adminCredentialsPath: "/settings/key-management",
        pricingPath: "/pricing",
        checkInPath: null,
        accessTokenPath: "/settings/key-management",
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // Automatic onboarding saves the verified console bearer for account
        // management. A manually supplied sk_ key retains OpenAPI reads; it
        // cannot create, rename or delete keys. Never export a console bearer.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: NOVITA_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: NOVITA_WEB_ORIGIN,
        duplicateOrigin: NOVITA_WEB_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: "https://api.novita.ai/openai/v1",
          anthropic: "https://api.novita.ai/anthropic",
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.BANANAROUTER,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Bananarouter,
    onboarding: {
      displayName: BANANAROUTER_DISPLAY_NAME,
      offerLoginOnMissingIdentity: true,
      detection: {
        // The console tab is titled exactly "BananaRouter"; marketing pages
        // append the brand to a longer title. Both are covered.
        titlePatterns: [/\bBananaRouter\b/i],
        hostnames: BANANAROUTER_HOSTNAMES,
      },
      routes: {
        loginPath: "/sign-in",
        usagePath: "/console/dashboard",
        adminCredentialsPath: "/console/tokens",
        pricingPath: "/model-plaza",
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: "/console/recharge",
        // `/announcements` answers 404; the account feed still comes from
        // `/api/user/announcements`, which has no page to link to.
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // The console stores a 30-day JWT in the JS-readable `nbp_access_token`
        // cookie but every `/api/*` route requires it as `Authorization:
        // Bearer`; the cookie alone answers 401. There is no refresh endpoint.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // A key binds one or more groups, and each group carries its own
        // routing and price schedule, so groups are a real billing dimension.
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
        routeDetails: MODEL_LIST_ROUTE_DETAILS.SELECTED,
      },
      urls: {
        recognizedHostnames: BANANAROUTER_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: BANANAROUTER_WEB_ORIGIN,
        duplicateOrigin: BANANAROUTER_WEB_ORIGIN,
        managedChannelOrigin: BANANAROUTER_API_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: BANANAROUTER_API_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.TEAMO_ROUTER,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.TeamRouter,
    onboarding: {
      displayName: TEAMO_ROUTER_DISPLAY_NAME,
      accountForm: {
        defaultSiteName: TEAMO_ROUTER_DISPLAY_NAME,
        clearAccessTokenOnSiteChange: true,
        // The deployment publishes no provider exchange rate; detection only
        // supplies the shared default and never overwrites a user choice.
        preserveUserExchangeRateOnDetection: true,
        accessTokenLabelKey: "form.credentials.teamoRouter.label",
        accessTokenGuidanceTitleKey:
          "form.credentials.teamoRouter.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.teamoRouter.guidance",
      },
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.TeamRouter,
        // The user creates the API key; the extension never rotates it.
        showRotationWarning: false,
      },
      detection: { hostnames: TEAMO_ROUTER_HOSTNAMES },
      // Console routes verified 2026-10-28: `/login` renders the sign-in modal,
      // the account tabs live behind `/dashboard?tab=…`, and `/pricing`
      // redirects to the home page pricing anchor. Beyond the API-key tab there
      // is no check-in, access-token or redemption page.
      routes: {
        loginPath: TEAMO_ROUTER_LOGIN_PATH,
        usagePath: "/dashboard?tab=usage",
        adminCredentialsPath: TEAMO_ROUTER_API_KEYS_PATH,
        accessTokenPath: TEAMO_ROUTER_API_KEYS_PATH,
        pricingPath: "/#pricing",
        siteAnnouncementsPath: "/dashboard",
        checkInPath: null,
        redeemPath: null,
      },
    },
    productProfile: {
      auth: {
        // One Bearer field carries either the console session token or an
        // `sk-teamo-*` API key; the gateway accepts both on that header.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        // The console signs in by email and never asks for a separate id, so a
        // manual add must not demand one.
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      tokenForm: {
        // The native key editor currently adapts only the name field.
        networkLimitPolicy:
          ACCOUNT_SITE_TOKEN_FORM_NETWORK_LIMIT_POLICIES.IpList,
      },
      // `.com` and `.cn` are aliases of one account service, so a saved account
      // keeps the host it was detected on instead of being rewritten.
      urls: {
        recognizedHostnames: TEAMO_ROUTER_HOSTNAMES,
        inferFromHostname: true,
        inferenceApiBaseUrls: {
          openAiCompatible: TEAMO_ROUTER_INFERENCE_BASE_URL,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.ROUTERPARK,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.RouterPark,
    onboarding: {
      displayName: ROUTERPARK_DISPLAY_NAME,
      // Google/GitHub OAuth only: the console has no password or email form,
      // so the browser session is the whole authentication story.
      detection: { hostnames: ROUTERPARK_HOSTNAMES },
      routes: {
        loginPath: ROUTERPARK_LOGIN_PATH,
        // `/user/<uuid>/console` is one page holding the balance, the key
        // manager and the check-in calendar; the adapter resolves the uuid.
        usagePath: null,
        adminCredentialsPath: null,
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: ROUTERPARK_ANNOUNCEMENTS_PATH,
      },
    },
    productProfile: {
      metrics: {
        // The console's `daily_*` counters have no verified reset timezone;
        // they are not relabelled as the extension's "today".
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        // Console-issued `sk-…` keys authenticate `/api/user/balance` only;
        // every other account route answers 401, so Cookie is the sole
        // credential that serves the promised operations.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: ROUTERPARK_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: ROUTERPARK_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: ROUTERPARK_WEB_ORIGIN,
        duplicateOrigin: ROUTERPARK_WEB_ORIGIN,
        inferenceApiBaseUrls: {
          openAiCompatible: ROUTERPARK_OPENAI_BASE_URL,
          anthropic: ROUTERPARK_WEB_ORIGIN,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.REFABLE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Refable,
    onboarding: {
      displayName: REFABLE_DISPLAY_NAME,
      detection: { hostnames: REFABLE_HOSTNAMES },
      routes: {
        pricingPath: "/models",
        loginPath: "/signin",
        usagePath: "/user",
        checkInPath: null,
        adminCredentialsPath: "/user/keys",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: "/user/announcements",
      },
    },
    productProfile: {
      auth: {
        // The single-use refresh token lives in the HttpOnly
        // `tg_refable_refresh` cookie, so the console verifies the browser
        // session. Refresh must update the ambient browser jar; a stored
        // Cookie override would consume the token without retaining rotation.
        usesBrowserCookieSession: true,
        supportsStoredCookie: false,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: REFABLE_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // The key model group changes billing (token vs per-request pricing),
        // not the account model list.
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: REFABLE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: REFABLE_WEB_ORIGIN,
        duplicateOrigin: REFABLE_WEB_ORIGIN,
        inferenceApiBaseUrls: { openAiCompatible: REFABLE_API_BASE_URL },
      },
    },
  },
] as const satisfies readonly RegisteredAccountSiteDefinition[]

const COMPATIBLE_ACCOUNT_SITE_DEFINITIONS = [
  {
    siteType: SITE_TYPES.ONE_HUB,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: { titlePatterns: [makeTitleRegex(SITE_TYPES.ONE_HUB)] },
      routes: {
        // https://github.com/MartialBE/one-hub/blob/main/web/src/routes/MainRoutes.jsx
        pricingPath: "/panel/model_price",
        usagePath: "/panel/log",
        redeemPath: "/panel/topup",
        adminCredentialsPath: "/panel/profile",
        loginPath: "/login",
        checkInPath: null,
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.V_API,
    tokenKey: { optionalSkPrefix: true },
    accountLogin: {
      ...NEW_API_COMPATIBLE_LOGIN,
      protocols: {
        newApi: {
          ...NEW_API_COMPATIBLE_LOGIN.protocols.newApi,
          userIdHeader: "X-Api-User",
        },
      },
    },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.V_API)],
        compatUserIdHeaderNames: ["X-Api-User"],
      },
      browserUserStorage: BROWSER_USER_STORES.VApi,
      routes: {
        usagePath: "/panel/log",
        checkInPath: "/panel/profile",
        redeemPath: "/panel/topup",
        adminCredentialsPath: "/panel/profile",
        loginPath: "/login",
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.VO_API,
    tokenKey: { optionalSkPrefix: true },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.VO_API)],
        compatUserIdHeaderNames: ["voapi-user"],
      },
      routes: {
        usagePath: NEW_API_USAGE_PATH,
        redeemPath: "/wallet",
        loginPath: "/login",
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: null,
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.SUPER_API,
    tokenKey: { optionalSkPrefix: true },
    accountLogin: NEW_API_COMPATIBLE_LOGIN,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      routes: {
        loginPath: "/login",
        usagePath: NEW_API_USAGE_PATH,
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: null,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
      detection: { titlePatterns: [makeTitleRegex(SITE_TYPES.SUPER_API)] },
    },
  },
  {
    siteType: SITE_TYPES.RIX_API,
    tokenKey: { optionalSkPrefix: true },
    // Retains the existing Rix session contract; no canonical source is recorded.
    accountLogin: {
      ...NEW_API_COMPATIBLE_LOGIN,
      protocols: {
        newApi: {
          ...NEW_API_COMPATIBLE_LOGIN.protocols.newApi,
          userIdHeader: "Rix-Api-User",
        },
      },
    },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.RIX_API)],
        compatUserIdHeaderNames: ["Rix-Api-User"],
      },
      routes: {
        usagePath: "/log",
        checkInPath: "/panel",
        redeemPath: "/topup",
        loginPath: "/login",
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        // Rix API 6.x issues its account credential from the console's admin-keys
        // page, which is also where the site states its two-factor / passkey /
        // phone requirement for that action.
        accessTokenPath: "/admin-keys",
        siteAnnouncementsPath: "/",
      },
    },
    productProfile: {
      identity: {
        usernameRequired: true,
        // Rix API 6.x omits `id` from its self DTO (observed 2026-09-26 on
        // platform.ephone.ai and the vendor demo platform.rixapi.com), so a
        // manually added account has no numeric id to supply. `id` stays first
        // because older deployments still expose it.
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
    },
  },
  {
    siteType: SITE_TYPES.NEO_API,
    tokenKey: { optionalSkPrefix: true },
    // Retains the existing Neo session contract; no canonical source is recorded.
    accountLogin: {
      ...NEW_API_COMPATIBLE_LOGIN,
      protocols: {
        newApi: {
          ...NEW_API_COMPATIBLE_LOGIN.protocols.newApi,
          userIdHeader: "neo-api-user",
        },
      },
    },
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      routes: {
        loginPath: "/login",
        usagePath: NEW_API_USAGE_PATH,
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: null,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
      detection: {
        titlePatterns: [makeTitleRegex(SITE_TYPES.NEO_API)],
        compatUserIdHeaderNames: ["neo-api-user"],
      },
    },
  },
  {
    siteType: SITE_TYPES.WONG_GONGYI,
    tokenKey: { optionalSkPrefix: true },
    accountLogin: NEW_API_COMPATIBLE_LOGIN,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      detection: { titlePatterns: [/wong\s*公益站/i] },
      routes: {
        checkInPath: "/console/topup",
        loginPath: "/login",
        usagePath: NEW_API_USAGE_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: null,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
    },
  },
  {
    siteType: SITE_TYPES.NANOGPT,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NanoGPT,
    onboarding: {
      displayName: NANOGPT_DISPLAY_NAME,
      accountForm: {
        fixedSiteUrl: NANOGPT_WEB_ORIGIN,
        defaultSiteName: NANOGPT_DISPLAY_NAME,
        accessTokenLabelKey: "form.credentials.nanoGpt.label",
        clearAccessTokenOnSiteChange: true,
        accessTokenGuidanceTitleKey: "form.credentials.nanoGpt.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.nanoGpt.guidance",
      },
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.NanoGpt,
        showRotationWarning: false,
      },
      detection: { hostnames: NANOGPT_HOSTNAMES },
      // Verified 2026-10-25 on the deployment: /join owns the signed-out state
      // (/usage and /invitations 307 there), /api is the API-key page, and
      // /pricing is the public list-price table. NanoGPT has no check-in,
      // redemption or account-wide announcement surface.
      routes: {
        loginPath: "/join",
        usagePath: "/usage",
        adminCredentialsPath: "/api",
        pricingPath: "/pricing",
        checkInPath: null,
        accessTokenPath: "/api",
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        // The only usage contract is a key-scoped, UTC-day aggregate with no
        // "today" series, so per-day statistics stay explicitly unsupported.
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        // Inference API keys are the only durable credential: console sessions
        // are HttpOnly cookies and management tokens cannot read cash balance.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        // A key cannot reveal the console display name, so manual adds may leave
        // it empty. The account id saved for this credential is the Nano deposit
        // address that `check-balance` returns; detection fills it in, and a
        // manual add without it still stores a usable key-only account.
        usernameRequired: false,
        userIdRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Response,
        // The provider-wide catalog has no selectable billing groups.
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: NANOGPT_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: NANOGPT_WEB_ORIGIN,
        duplicateOrigin: NANOGPT_WEB_ORIGIN,
        managedChannelOrigin: NANOGPT_INFERENCE_BASE_URL,
        inferenceApiBaseUrls: {
          openAiCompatible: NANOGPT_INFERENCE_BASE_URL,
        },
      },
    },
  },

  {
    siteType: SITE_TYPES.MIDCODE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Midcode,
    onboarding: {
      displayName: MIDCODE_DISPLAY_NAME,
      accountForm: {
        defaultSiteName: MIDCODE_DISPLAY_NAME,
        preserveUserExchangeRateOnDetection: true,
        accessTokenLabelKey: "form.credentials.midcode.label",
        accessTokenGuidanceTitleKey: "form.credentials.midcode.guidanceTitle",
        accessTokenGuidanceKey: "form.credentials.midcode.guidance",
        clearAccessTokenOnSiteChange: true,
      },
      accessTokenVerificationGuide: {
        copy: ACCOUNT_SITE_ACCESS_TOKEN_GUIDES.Midcode,
        showRotationWarning: false,
      },
      detection: { hostnames: MIDCODE_HOSTNAMES },
      routes: {
        // FanAPI console routes (`web/app/src/pages/user/*`): the SPA renders
        // `/login`, the dashboard, key management and billing on the saved
        // origin. No check-in page exists on this deployment.
        loginPath: "/login",
        usagePath: "/dashboard",
        adminCredentialsPath: "/keys",
        pricingPath: "/models",
        checkInPath: null,
        accessTokenPath: "/keys",
        redeemPath: "/billing",
        siteAnnouncementsPath: "/dashboard",
      },
    },
    productProfile: {
      auth: {
        // Onboarding saves a credential bundle: the inference API key (durable,
        // and verified to authenticate the whole `/api/user/*` surface) plus the
        // short-lived console JWT captured from the logged-in tab when present.
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.AccessToken],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.AccessToken,
        defaultAuthHostnames: [],
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        // A key's ordered model groups decide routing and therefore price.
        groupSemantics:
          ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.ACCOUNT_OR_RUNTIME_KEY,
      },
      urls: {
        recognizedHostnames: MIDCODE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: MIDCODE_WEB_ORIGIN,
        duplicateOrigin: MIDCODE_WEB_ORIGIN,
      },
    },
  },
  {
    siteType: SITE_TYPES.NOFXONE,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone,
    onboarding: {
      displayName: NOFXONE_DISPLAY_NAME,
      // Daily check-in is a Discord command linked from the task center.
      manualCheckInOnly: true,
      detection: { hostnames: NOFXONE_HOSTNAMES },
      routes: {
        loginPath: "/en/sign-in",
        usagePath: "/en/usage",
        adminCredentialsPath: "/en/api-keys",
        checkInPath: "/en/tasks",
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: NOFXONE_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: NOFXONE_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: NOFXONE_WEB_ORIGIN,
        duplicateOrigin: NOFXONE_WEB_ORIGIN,
        managedChannelOrigin: NOFXONE_INFERENCE_ORIGIN,
        useGatewayForAccountRowActions: true,
        inferenceApiBaseUrls: {
          openAiCompatible: `${NOFXONE_INFERENCE_ORIGIN}/v1`,
        },
      },
    },
  },
  {
    siteType: SITE_TYPES.WORKBUDDY,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.WorkBuddy,
    onboarding: {
      displayName: WORKBUDDY_DISPLAY_NAME,
      balanceOnly: true,
      accountForm: {
        fixedSiteUrl: WORKBUDDY_WEB_ORIGIN,
        defaultSiteName: WORKBUDDY_DISPLAY_NAME,
        clearAccessTokenOnSiteChange: true,
      },
      offerLoginOnMissingIdentity: true,
      detection: { hostnames: WORKBUDDY_HOSTNAMES },
      routes: {
        loginPath: WORKBUDDY_USAGE_PATH,
        usagePath: WORKBUDDY_USAGE_PATH,
        adminCredentialsPath: null,
        checkInPath: null,
        accessTokenPath: null,
        redeemPath: null,
        siteAnnouncementsPath: null,
      },
    },
    productProfile: {
      metrics: {
        deferredTodayStatsAvailability:
          createUnsupportedTodayStatsAvailability(),
        legacyTodayStatsAvailability: createUnsupportedTodayStatsAvailability(),
      },
      auth: {
        usesBrowserCookieSession: true,
        allowedAuthTypes: [ACCOUNT_SITE_AUTH_TYPES.Cookie],
        defaultAuthType: ACCOUNT_SITE_AUTH_TYPES.Cookie,
        defaultAuthHostnames: WORKBUDDY_HOSTNAMES,
      },
      identity: {
        usernameRequired: false,
        storedUserIdentityFields: ["id", "username"],
      },
      modelList: {
        statusScope: ACCOUNT_SITE_MODEL_LIST_STATUS_SCOPES.Account,
        displayCapabilitiesSource:
          ACCOUNT_SITE_MODEL_LIST_DISPLAY_CAPABILITY_SOURCES.Profile,
        groupSemantics: ACCOUNT_SITE_MODEL_LIST_GROUP_SEMANTICS.NOT_APPLICABLE,
      },
      urls: {
        recognizedHostnames: WORKBUDDY_HOSTNAMES,
        inferFromHostname: true,
        storageOrigin: WORKBUDDY_WEB_ORIGIN,
        duplicateOrigin: WORKBUDDY_WEB_ORIGIN,
      },
    },
  },
  {
    siteType: SITE_TYPES.UNKNOWN,
    scopes: ACCOUNT_SCOPE,
    adapterFamily: ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily,
    legacyAccountTokenScope: "account",
    onboarding: {
      routes: {
        loginPath: "/login",
        usagePath: NEW_API_USAGE_PATH,
        checkInPath: NEW_API_CHECKIN_PATH,
        adminCredentialsPath: NEW_API_CHECKIN_PATH,
        accessTokenPath: NEW_API_CREDENTIALS_PATH,
        redeemPath: "/console/topup",
        siteAnnouncementsPath: "/",
      },
      detection: { titlePatterns: [makeTitleRegex(SITE_TYPES.UNKNOWN)] },
    },
  },
] as const satisfies readonly RegisteredAccountSiteDefinition[]

export const SITE_TYPE_DEFINITIONS: readonly AccountSiteDefinition[] = [
  ...ACCOUNT_SITE_DEFINITIONS,
  ...ACCOUNT_SITE_DEFINITION_OVERRIDES,
  ...COMPATIBLE_ACCOUNT_SITE_DEFINITIONS,
  ...MANAGED_ONLY_SITE_DEFINITIONS,
]

/** Derives family membership from account registrations without a second site list. */
export type AccountSiteTypeForAdapterFamily<
  Family extends AccountSiteBackendFamily,
> = Extract<
  | (typeof ACCOUNT_SITE_DEFINITIONS)[number]
  | (typeof ACCOUNT_SITE_DEFINITION_OVERRIDES)[number]
  | (typeof COMPATIBLE_ACCOUNT_SITE_DEFINITIONS)[number],
  { adapterFamily: Family }
>["siteType"]
