/**
 * Registered site-type names and the addresses the site definitions need.
 *
 * IMPORTANT: `wxt.config.ts` imports this module by relative path, so it is
 * evaluated by jiti before the bundler resolves aliases. This module must stay
 * free of `~/` imports — adding one breaks `pnpm dev` and `pnpm build` while
 * unit tests and `tsc` stay green. Per-deployment addresses live in
 * `~/constants/deploymentApiOrigins`, which consumers import directly.
 */
export const SITE_TYPES = {
  ONE_API: "one-api",
  NEW_API: "new-api",
  APIYI: "apiyi",
  LAOZHANG: "laozhang",
  SHELL_API: "shell-api",
  QULINK: "qulink",
  MODELFLARE: "ModelFlare",
  ANYROUTER: "anyrouter",
  VELOERA: "Veloera",
  ONE_HUB: "one-hub",
  DONE_HUB: "done-hub",
  V_API: "v-api",
  VO_API_V2: "voapi-v2",
  VO_API: "VoAPI",
  SUPER_API: "Super-API",
  RIX_API: "Rix-Api",
  NEO_API: "neo-Api",
  WONG_GONGYI: "wong-gongyi",
  SUB2API: "sub2api",
  OCTOPUS: "octopus",
  AXON_HUB: "axonhub",
  CLAUDE_CODE_HUB: "claude-code-hub",
  CLI_PROXY_API: "cli-proxy-api",
  AIHUBMIX: "AIHubMix",
  SHAREDCHAT: "sharedchat",
  FREEMODEL: "freemodel",
  DAHL: "dahl",
  FOXCODE: "foxcode",
  XIAOEN: "xiaoen",
  WEIWAN: "weiwan",
  EMRANK: "emrank",
  KRILL: "krill",
  CUBENCE: "cubence",
  RIGHT_CODE: "RightCode",
  RELAYFOR: "relayfor",
  REQUESTY: "requesty",
  OPENROUTER: "openrouter",
  OMNIROUTE: "omniroute",
  GPT_LOAD: "gpt-load",
  MAGPIE: "magpie",
  KIMI: "kimi",
  KIMI_GLOBAL: "kimi-global",
  APIONE: "apione",
  DAYA: "daya",
  PMAPI: "pmapi",
  PMPLAN: "pmplan",
  AIMLAPI: "aimlapi",
  GRSAI: "grsai",
  VERCEL_AI_GATEWAY: "vercel-ai-gateway",
  NOVITA: "novita",
  NANOGPT: "nanogpt",
  BANANAROUTER: "bananarouter",
  GPTGOD: "gptgod",
  TRUSTED_ROUTER: "trustedrouter",
  TEAMO_ROUTER: "teamorouter",
  REFABLE: "refable",
  MIDCODE: "midcode",
  NOFXONE: "nofxone",
  WORKBUDDY: "workbuddy",
  ROUTERPARK: "routerpark",
  UNKNOWN: "unknown",
} as const

export type SiteType = (typeof SITE_TYPES)[keyof typeof SITE_TYPES]

export const APIYI_HOSTNAME = "api.apiyi.com"

// Official console/API routes: docs.laozhang.ai/api-manual and the console's
// /api/status CustomAppList. Same account/System token verified 2026-10-05.
export const LAOZHANG_HOSTNAMES = [
  "api.laozhang.ai",
  "api2.laozhang.ai",
  "api-vip.laozhang.ai",
  "api-cf.laozhang.ai",
] as const

export const STELLAISLE_ORIGIN = "https://token.stellaisle.com"

export const AGENT_ROUTER_ORIGIN = "https://agentrouter.org"

export const HANHEGUFEI_ORIGIN = "https://panel.hanhegufei.online"
export const HANHEGUFEI_CHECK_IN_PAGE_PATH = "/check-in"
export const HUBWAY_ORIGIN = "https://hubway.cc"
// OAuth can land on .top. Keep both check-in flows on the signed-in origin.
export const KAKOU_AI_ORIGINS = [
  "https://kakouai.com",
  "https://kakouai.top",
] as const
export const KAKOU_AI_CHECK_IN_PAGE = "/welfare?tab=checkin"
export const LOXO_ORIGIN = "https://loxo.cc"
export const SUIXIANG_ORIGINS = [
  "https://sui-xiang.com",
  "https://www.sui-xiang.net",
  "https://www.sui-xiang.vip",
] as const
export const SUIXIANG_CHECK_IN_PAGE = "/dashboard"
export const VC_ORIGIN = "https://sub.vcnovb.cn"
export const VC_CHECK_IN_PAGE_PATH = "/dashboard"

export const MODELFLARE_HOSTNAME = "modelflare.dev"

/** Luna's Sub2API-derived console and same-origin account API. */
export const LUNA_AI_HOSTNAMES = ["luna-ai.shop"] as const
export const LUNA_AI_WEB_ORIGIN = "https://luna-ai.shop"

/**
 * ModelFlare's New API-derived account endpoints expect the user id in this
 * deployment-specific header: https://modelflare.dev/
 */
export const MODELFLARE_USER_ID_HEADER_NAME = "X-ModelFlare-User"

/**
 * Qulink is a branded New API fork whose console keeps the shared account
 * origin but serves account routes under `/api/dist`.
 */
export const QULINK_HOSTNAMES = ["qulink.cyou"] as const
export const QULINK_USER_ID_KEY = "dist_user_id"

export const A6API_ORIGIN = "https://a6api.cc"
export const A6API_USER_ID_KEY = "a6api_session_user_id"
export const A6API_FREE_TOKEN_CHECK_IN_PAGE = "/#/free-token"

export const AIHUBMIX_API_ORIGIN = "https://aihubmix.com"
export const AIHUBMIX_WEB_ORIGIN = "https://console.aihubmix.com"
export const AIHUBMIX_LOGIN_PATH = "/sign-in"
export const AIHUBMIX_HOSTNAMES = [
  "aihubmix.com",
  "www.aihubmix.com",
  "console.aihubmix.com",
] as const

export const SHAREDCHAT_HOSTNAMES = ["new.sharedchat.cc"] as const
export const SHAREDCHAT_WEB_ORIGIN = "https://new.sharedchat.cc"

export const FREEMODEL_HOSTNAMES = ["freemodel.dev"] as const
export const DAHL_HOSTNAMES = ["inference.dahl.global"] as const
export const DAHL_WEB_ORIGIN = "https://inference.dahl.global"
/** FoxCode's logged-in console; its official inference routes are separate origins. */
export const FOXCODE_HOSTNAMES = ["foxcode.rjj.cc"] as const
export const FOXCODE_WEB_ORIGIN = "https://foxcode.rjj.cc"
/** Hostname hints for detection. Each deployment has its own accounts. */
export const XIAOEN_HOSTNAMES = ["free.supxh.xin", "go.toter.me"] as const

/** Weiwan's storefront deployments share one account contract and cookie scope per origin. */
export const WEIWAN_HOSTNAMES = [
  "weiwan.me",
  "mujian.online",
  "manliao.cyou",
] as const
export const WEIWAN_ORIGINS = [
  "https://weiwan.me",
  "https://mujian.online",
  "https://manliao.cyou",
] as const
export const WEIWAN_DISPLAY_NAME = "Weiwan storefront"
/**
 * EMRank serves the console, its `/api/*` account routes and the `/v1`
 * inference gateway from one origin; `docs.emrank.tech` and
 * `status.emrank.tech` are documentation/status only and never console
 * aliases. Verified 2026-10-16 on https://emrank.tech.
 */
export const EMRANK_HOSTNAMES = ["emrank.tech"] as const
export const EMRANK_WEB_ORIGIN = "https://emrank.tech"
export const EMRANK_DISPLAY_NAME = "EMRank"
/** OpenAI-compatible mount used by native SDK examples in the docs. */
export const EMRANK_API_BASE_URL = `${EMRANK_WEB_ORIGIN}/v1`
export const FOXCODE_INFERENCE_ORIGIN = "https://code1.newcli.com"
export const CUBENCE_HOSTNAMES = ["cubence.com"] as const
export const CUBENCE_WEB_ORIGIN = "https://cubence.com"
export const CUBENCE_API_ORIGIN = "https://api.cubence.com"
export const FREEMODEL_WEB_ORIGIN = "https://freemodel.dev"
export const FREEMODEL_OPENAI_BASE_URL = "https://api.freemodel.dev/v1"
export const FREEMODEL_ANTHROPIC_BASE_URL = "https://cc.freemodel.dev"

/**
 * Right Code is served on three equivalent domains that share one account
 * database; the account is stored against whichever host it was detected on.
 * https://www.right.codes, https://right.codes and https://rightapi.ai
 */
export const RIGHTCODE_HOSTNAMES = [
  "right.codes",
  "www.right.codes",
  "rightapi.ai",
] as const
export const RIGHTCODE_DISPLAY_NAME = "RightCode"
export const RIGHTCODE_LOGIN_PATH = "/login"

export const RELAYFOR_HOSTNAMES = ["relayfor.xyz"] as const
export const RELAYFOR_DISPLAY_NAME = "RelayFor"
export const RELAYFOR_LOGIN_PATH = "/auth/?mode=login"

/**
 * Requesty is a closed-source hosted LLM gateway. `app.requesty.ai` is the only
 * console (Clerk login); `api-v2.requesty.ai` serves the documented management
 * API under `/v1/manage/*` (Bearer manage key) and undocumented Clerk-session
 * console routes under `/v1/*`; `router.requesty.ai` is the OpenAI-compatible
 * inference gateway. `router.eu.requesty.ai` is a data-residency inference
 * variant, not an account alias. Domain roles: docs.requesty.ai/llms.txt,
 * verified 2026-10-21.
 */
export const REQUESTY_HOSTNAMES = ["app.requesty.ai"] as const
export const REQUESTY_DISPLAY_NAME = "Requesty"
export const REQUESTY_WEB_ORIGIN = "https://app.requesty.ai"
/** Management API host; requests must use absolute URLs against this origin. */
export const REQUESTY_MANAGE_API_ORIGIN = "https://api-v2.requesty.ai"
/** Public OpenAI-compatible inference gateway and model catalog origin. */
export const REQUESTY_API_BASE_URL = "https://router.requesty.ai/v1"

export const OPENROUTER_HOSTNAMES = ["openrouter.ai"] as const

/**
 * TrustedRouter's apex hosts the console and serves the management API under
 * `/v1`. `api.trustedrouter.com` is the inference gateway and the public model
 * catalog; management keys are never sent there.
 */
export const TRUSTED_ROUTER_HOSTNAMES = ["trustedrouter.com"] as const
export const TRUSTED_ROUTER_DISPLAY_NAME = "TrustedRouter"
export const TRUSTED_ROUTER_WEB_ORIGIN = "https://trustedrouter.com"
export const TRUSTED_ROUTER_MANAGEMENT_API_BASE_URL = `${TRUSTED_ROUTER_WEB_ORIGIN}/v1`
export const TRUSTED_ROUTER_API_BASE_URL = "https://api.trustedrouter.com/v1"

/**
 * Router Park's apex is the only console and gateway origin. `www` redirects
 * to the apex, while `i.routerpark.com` is an image CDN only. NextAuth owns
 * the HttpOnly console session cookie. Verified 2026-10-28.
 */
export const ROUTERPARK_HOSTNAMES = ["routerpark.com"] as const
export const ROUTERPARK_DISPLAY_NAME = "Router Park"
export const ROUTERPARK_WEB_ORIGIN = "https://routerpark.com"
export const ROUTERPARK_LOGIN_PATH = "/login"
export const ROUTERPARK_ANNOUNCEMENTS_PATH = "/bbs?type=announcement"
export const ROUTERPARK_SESSION_COOKIE_NAME = "__Secure-authjs.session-token"
/** OpenAI-compatible inference mount and public model-list base URL. */
export const ROUTERPARK_OPENAI_BASE_URL = `${ROUTERPARK_WEB_ORIGIN}/v1`

/**
 * Novita AI serves its console and session on `novita.ai` (`www` redirects to
 * the apex, so it needs no entry). The key-authenticated OpenAPI and the
 * OpenAI/Anthropic-compatible inference mounts live on `api.novita.ai`, and
 * `api-server.novita.ai` hosts the console-session-only account API; neither
 * of those accepts the other's credential, so they stay out of console
 * detection. Verified 2026-10-25 on https://novita.ai.
 */
export const NOVITA_HOSTNAMES = ["novita.ai"] as const
export const NOVITA_DISPLAY_NAME = "Novita AI"
export const NOVITA_WEB_ORIGIN = "https://novita.ai"
/** Key-authenticated OpenAPI mount used by the extension's account reads. */
export const NOVITA_OPENAPI_BASE_URL = "https://api.novita.ai/openapi"

/** Returns whether the supplied URL belongs to the canonical Novita console origin. */
export function isCanonicalNovitaUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === "https:" && parsed.origin === NOVITA_WEB_ORIGIN
  } catch {
    return false
  }
}

/**
 * GPT-GOD serves the UmiJS console and its `/api/*` account routes from
 * `gptgod.online`. `api.gptgod.online` is the OpenAI/Anthropic-compatible
 * inference gateway documented on the console's Coding Tools tab, and it never
 * accepts the console session. Verified 2026-10-28 on https://gptgod.online.
 */
export const GPTGOD_HOSTNAMES = ["gptgod.online"] as const
export const GPTGOD_DISPLAY_NAME = "GPT-GOD"
export const GPTGOD_WEB_ORIGIN = "https://gptgod.online"
export const GPTGOD_INFERENCE_ORIGIN = "https://api.gptgod.online"
export const GPTGOD_API_BASE_URL = `${GPTGOD_INFERENCE_ORIGIN}/v1`

/**
 * GPT-GOD prices every model in its own credits; the recharge ladder has
 * bonus tiers (10 CNY buys between 100,000 and 200,000 credits), so no fixed
 * cash rate exists. Credits stay a provider-scoped native asset.
 */
export const GPTGOD_CREDIT_ASSET = {
  // Stable asset identity, independent of a request URL or a display label.
  id: "https://gptgod.online/credits",
  label: "Credit",
  displayScale: 1,
  displayLabel: "credits",
} as const

export const KIMI_HOSTNAMES = ["platform.kimi.com"] as const
export const KIMI_GLOBAL_HOSTNAMES = ["platform.kimi.ai"] as const
export const KIMI_DISPLAY_NAME = "Kimi"
export const KIMI_GLOBAL_DISPLAY_NAME = "Kimi Global"
export const KIMI_CONSOLE_ORIGIN = "https://platform.kimi.com"
export const KIMI_GLOBAL_CONSOLE_ORIGIN = "https://platform.kimi.ai"
export const KIMI_API_BASE_URL = "https://api.moonshot.cn/v1"
export const KIMI_GLOBAL_API_BASE_URL = "https://api.moonshot.ai/v1"
export const OPENROUTER_DISPLAY_NAME = "OpenRouter"
export const OPENROUTER_WEB_ORIGIN = "https://openrouter.ai"
export const OPENROUTER_API_BASE_URL = `${OPENROUTER_WEB_ORIGIN}/api/v1`

/** Returns whether the supplied URL belongs to the canonical OpenRouter origin. */
export function isCanonicalOpenRouterUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return (
      parsed.protocol === "https:" && parsed.origin === OPENROUTER_WEB_ORIGIN
    )
  } catch {
    return false
  }
}

/**
 * Grsai serves one account database from two equivalent console domains:
 * https://grsai.com and https://grsai.ai (the domain its own document links
 * use). `www.grsai.com` redirects to the canonical origin and `www.grsai.ai`
 * does not resolve, so neither needs its own entry.
 */
export const GRSAI_HOSTNAMES = ["grsai.com", "grsai.ai"] as const
export const GRSAI_DISPLAY_NAME = "Grsai"
/**
 * Console (account, key and model) API. The console origin itself only serves
 * the Next.js frontend; every data call goes to this host.
 */
export const GRSAI_CONSOLE_API_ORIGIN = "https://eb.grsaiapi.com"
/**
 * OpenAI-compatible endpoint the account's `sk-` keys are used against, taken
 * from the console's own node information (overseas host). The deployment has no
 * `GET /v1/models`, so the model catalog comes from the console API instead.
 */
export const GRSAI_API_BASE_URL = "https://grsaiapi.com/v1"
/** Settings entry of the account whose keys carry the credits. */
export const GRSAI_ACCOUNT_PATH = "/dashboard"

/**
 * Krill AI serves one console origin. `www.krill-ai.net` is the public entry
 * address and redirects to `www.krill-code.com/app`; the console session,
 * account API and saved account all live on the redirect target, so that is
 * the storage/duplicate origin. The `api*.krill-ai.net` and
 * `api.cdn-krill-ai.com` hosts are inference-only routes (advertised by
 * `GET /api/endpoint-settings/me`) and stay out of console detection.
 * Verified 2026-10-14.
 */
export const KRILL_HOSTNAMES = [
  "www.krill-code.com",
  "www.krill-ai.net",
] as const
export const KRILL_DISPLAY_NAME = "Krill AI"
/** Console origin owning the Cookie session and every `/api/*` account route. */
export const KRILL_WEB_ORIGIN = "https://www.krill-code.com"
/**
 * Default OpenAI-compatible export base URL: the provider's own `直连`
 * (overseas) route. The `均衡`/`cdn` routes are equivalent alternatives the
 * user can pick in the native console; the extension never falls back across
 * them automatically.
 */
export const KRILL_API_BASE_URL = "https://api.krill-ai.net/v1"

export const APIONE_DISPLAY_NAME = "APIONE"
export const APIONE_API_BASE_URL = "https://api.apione.ai/v1"
export const APIONE_SQUARE_PATH = "/maxx-api/square/models"
export const APIONE_MODELS_PATH = "/zh/models"
export const APIONE_BILLING_PATH = "/zh/app/billing"
export const APIONE_ORIGIN = "https://apione.ai"
export const APIONE_HOSTNAMES = ["apione.ai"] as const

/**
 * Daya API (答鸭API) serves the console, account API and session on one origin.
 * The `.dayaai.com` Cookie domain also reaches the apex `dayaai.com` site ("去
 * AI 站"), but that is a separate AI chat product with unverified account
 * equivalence, so it stays out of console detection. `daya.to` and
 * `api-us.dayaai.com` are inference-only endpoints from `/api/v1/settings/public`.
 * Verified 2026-10-20.
 */
export const DAYA_HOSTNAMES = ["api.dayaai.com"] as const
export const DAYA_DISPLAY_NAME = "Daya API"
/** Console origin owning the `daya_sid` Cookie session and every `/api/v1/*` account route. */
export const DAYA_WEB_ORIGIN = "https://api.dayaai.com"
/**
 * Default OpenAI-compatible export base URL: the site's own 默认端点. The
 * 备用/回国 endpoints are equivalent alternatives the user picks in the native
 * console; the extension never falls back across them automatically.
 */
export const DAYA_API_BASE_URL = "https://daya.to/v1"

/**
 * PM-API is one program with two deployments run by the same operator:
 * https://pmcat.top/ (开放注册) and https://pap.pmcat.top/ (注册码内测版).
 * Both hostnames serve the identical contract (`/api/status`, `/api/me`,
 * `/api/tokens`) but keep independent account stores, so each deployment is
 * its own login origin and the saved account URL identifies the install.
 * Verified 2026-10-22.
 */
export const PMAPI_HOSTNAMES = ["pmcat.top", "pap.pmcat.top"] as const
export const PMAPI_DISPLAY_NAME = "PM-API"

/**
 * Vercel AI Gateway splits three roles across hosts, verified 2026-10-24:
 * the console and its session live on `vercel.com`, AI Gateway key management
 * and account identity answer on `api.vercel.com` with a Vercel access token,
 * and inference plus credits answer on `ai-gateway.vercel.sh/v1`. Credits also
 * accept the Vercel access token when the request names the team; inference
 * credentials remain distinct from the console credential.
 *
 * `vercel.com` also serves every other Vercel product, so detection stays
 * hostname-scoped while the account form pins the AI Gateway dashboard.
 */
export const VERCEL_AI_GATEWAY_HOSTNAMES = ["vercel.com"] as const
export const VERCEL_AI_GATEWAY_DISPLAY_NAME = "Vercel AI Gateway"
/** Console origin owning the login session and `/account/settings/tokens`. */
export const VERCEL_WEB_ORIGIN = "https://vercel.com"
/** Account API (identity, teams, AI Gateway key management). */
export const VERCEL_API_ORIGIN = "https://api.vercel.com"
/** Inference API; `/v1/models` is public, `/v1/credits` also accepts a token plus team. */
export const VERCEL_AI_GATEWAY_API_ORIGIN = "https://ai-gateway.vercel.sh"
export const VERCEL_AI_GATEWAY_API_BASE_URL = `${VERCEL_AI_GATEWAY_API_ORIGIN}/v1`
/** Console page that issues Vercel access tokens (email re-auth is expected). */
export const VERCEL_ACCESS_TOKENS_PATH = "/account/settings/tokens"

/** Returns whether the supplied URL belongs to the Vercel console origin. */
export function isCanonicalVercelUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return parsed.protocol === "https:" && parsed.origin === VERCEL_WEB_ORIGIN
  } catch {
    return false
  }
}

/**
 * AI/ML API (aimlapi.com) is a hosted multi-model gateway whose marketing site
 * and console share one browser origin, while its account/inference API answers
 * on a separate host. Verified 2026-10-24:
 * - `aimlapi.com` serves the Nuxt console under `/app/*` and is the address a
 *   user adds; it is the browser/session and storage origin.
 * - `app.aimlapi.com` serves the console's `/v1` and `/v3` account routes, which
 *   require a console session token rather than a saved API key.
 * - `api.aimlapi.com` serves inference (`/v1/chat/completions`,
 *   `/v1/messages`, ...) plus the key, billing, usage and log routes that saved
 *   keys authenticate. `docs.aimlapi.com` and `help.aimlapi.com` are
 *   documentation/support sites, not console aliases.
 */
export const AIMLAPI_HOSTNAMES = ["aimlapi.com", "www.aimlapi.com"] as const
export const AIMLAPI_DISPLAY_NAME = "AI/ML API"
/** Browser/console origin: the saved account URL and every console navigation. */
export const AIMLAPI_WEB_ORIGIN = "https://aimlapi.com"
/** Recognized account hostnames, including the existing www entrypoint. */
export function isRecognizedAimlApiUrl(value: string): boolean {
  try {
    const hostname = new URL(value).hostname.toLowerCase()
    return AIMLAPI_HOSTNAMES.some((candidate) => candidate === hostname)
  } catch {
    return false
  }
}
/**
 * TeamoRouter is a provider-owned hosted gateway (Next.js console plus its own
 * JSON gateway), not a New API/One API derivative.
 *
 * `teamorouter.com` and `teamorouter.cn` serve the same Next.js build and the
 * same account service: a key minted on `.com` reads the same organisation
 * balance on `.cn`. They are hostname aliases of one account service, not
 * regional account stores. `api.teamorouter.com` is the same gateway origin
 * (its `/` redirects to the `.cn` console) and is the documented
 * OpenAI-compatible inference base. Verified 2026-10-28.
 */
export const TEAMO_ROUTER_HOSTNAMES = [
  "teamorouter.com",
  "teamorouter.cn",
] as const
export const TEAMO_ROUTER_DISPLAY_NAME = "TeamoRouter"
/** Documented OpenAI-compatible inference mount. */
export const TEAMO_ROUTER_INFERENCE_BASE_URL = "https://api.teamorouter.com/v1"
/** Console page that issues `sk-teamo-*` API keys. */
export const TEAMO_ROUTER_API_KEYS_PATH = "/dashboard?tab=api-keys"
/** Login page used by the sign-in guidance. */
export const TEAMO_ROUTER_LOGIN_PATH = "/login"

/** Returns whether the supplied URL belongs to a TeamoRouter console host. */
export function isCanonicalTeamorouterUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    if (parsed.protocol !== "https:") return false
    return TEAMO_ROUTER_HOSTNAMES.some(
      (hostname) => hostname === parsed.hostname.toLowerCase(),
    )
  } catch {
    return false
  }
}
/** Matches the browser origin authorized for AI/ML API console onboarding. */
export function isCanonicalAimlApiUrl(value: string): boolean {
  try {
    return new URL(value).origin === AIMLAPI_WEB_ORIGIN
  } catch {
    return false
  }
}
/**
 * Inference and saved-key API origin. OpenAI-compatible consumers use the `/v1`
 * mount; the Anthropic-compatible `/v1/messages` route lives on the same host,
 * so both protocols declare this root.
 */
export const AIMLAPI_API_BASE_URL = "https://api.aimlapi.com"
/** Console JWT routes must not be sent to the saved-key API host. */
export const AIMLAPI_CONSOLE_ORIGIN = "https://app.aimlapi.com"
export const AIMLAPI_CONSOLE_ENDPOINTS = {
  Identity: "/v1/users/me",
  Keys: "/v1/keys",
} as const
/** Console routes under the browser origin. */
export const AIMLAPI_KEYS_PATH = "/app/keys"
export const AIMLAPI_USAGE_PATH = "/app/usage"
export const AIMLAPI_BILLING_PATH = "/app/billing"
export const AIMLAPI_LOGIN_PATH = "/app/auth"
/** Public marketing catalogue carrying per-model pricing cards. */
export const AIMLAPI_MODELS_PATH = "/models"

/**
 * NanoGPT serves one account store from one console origin. The console, the
 * session routes (`/api/auth/*`), the inference-key account routes
 * (`/api/check-balance`) and the management API (`/api/management/v1`) all live
 * on `nano-gpt.com`; `api.nano-gpt.com` is the documented direct inference host
 * for `/api/v1/*` where the public detailed model catalog is published.
 * `docs.nano-gpt.com` is documentation only and `www.nano-gpt.com` is not
 * referenced by the site (verified 2026-10-25; see
 * .scratch/nanogpt-adaptation/evidence/probe-01/10/11).
 */
export const NANOGPT_HOSTNAMES = ["nano-gpt.com"] as const
export const NANOGPT_DISPLAY_NAME = "NanoGPT"
/** Console origin owning the NextAuth Cookie session and every console account route. */
export const NANOGPT_WEB_ORIGIN = "https://nano-gpt.com"
/** Direct inference host; the same `/api/v1` mount also answers on the console origin. */
export const NANOGPT_API_ORIGIN = "https://api.nano-gpt.com"
/** OpenAI-compatible export base URL recommended by the official API host guide. */
export const NANOGPT_INFERENCE_BASE_URL = `${NANOGPT_API_ORIGIN}/api/v1`
export const PMPLAN_HOSTNAMES = ["plan.pmcat.top"] as const
export const PMPLAN_DISPLAY_NAME = "PM-Plan"
export const PMPLAN_WEB_ORIGIN = `https://${PMPLAN_HOSTNAMES[0]}`

/**
 * BananaRouter is a closed-source Next.js console backed by its own API, not a
 * One API/New API derivative (`/api/status`, `/api/user/self` and
 * `/api/user/token` answer 404). `bananarouter.com` serves the console, every
 * `/api/*` account route and the docs; the console rewrites `/v1` and `/v1beta`
 * calls to `api.bananarouter.com`, which is inference-only and never an account
 * origin. Verified 2026-10-29.
 */
export const BANANAROUTER_HOSTNAMES = ["bananarouter.com"] as const
export const BANANAROUTER_DISPLAY_NAME = "BananaRouter"
export const BANANAROUTER_WEB_ORIGIN = "https://bananarouter.com"
export const BANANAROUTER_API_ORIGIN = "https://api.bananarouter.com"
export const BANANAROUTER_API_BASE_URL = `${BANANAROUTER_API_ORIGIN}/v1`

/**
 * Refable (https://refable.ai) is a hosted closed-source gateway with its own
 * Fastify/JWT console: `/api/auth/refresh` rotates a single-use refresh token
 * that lives only in the HttpOnly `tg_refable_refresh` cookie, so the console
 * origin owns every `/api/*` account route and the browser cookie jar must
 * store each rotation. `api.refable.ai/v1` is inference-only (`sk-` keys fail
 * console auth) and stays out of console detection. docs.refable.ai was not
 * resolvable during investigation; no alternate console alias was observed in
 * the console, its integrations page or `/api/public/config`.
 * Verified 2026-10-28/29 on https://refable.ai.
 */
export const REFABLE_HOSTNAMES = ["refable.ai"] as const
export const REFABLE_DISPLAY_NAME = "Refable AI"
/** Console origin owning the refresh Cookie session and every `/api/*` account route. */
export const REFABLE_WEB_ORIGIN = "https://refable.ai"
/** OpenAI-compatible inference export target served from a separate origin. */
export const REFABLE_API_BASE_URL = "https://api.refable.ai/v1"

/**
 * MidCode (FanAPI backend) is one hosted deployment reachable through three
 * equivalent console origins. Live check 2026-10-28: `midcode.cc`,
 * `www.midcode.cc` and `ai.midcode.cc` serve identical `/api/public/settings`
 * and accept the same console JWT and the same inference API key for the same
 * numeric account id, so they are aliases of one account service. The in-site
 * notice also lists `ai.midaccs.com` / `www.midaccs.com` as backups; both were
 * unreachable from the test network and stay unregistered until verified.
 * `midaccs.com` is the external card shop, not a console origin.
 */
export const MIDCODE_HOSTNAMES = [
  "midcode.cc",
  "www.midcode.cc",
  "ai.midcode.cc",
] as const
export const MIDCODE_DISPLAY_NAME = "MidCode"
/** Saved console origin used by account requests and the invite link. */
export const MIDCODE_WEB_ORIGIN = `https://${MIDCODE_HOSTNAMES[0]}`

/** NofxOne account reads use its standalone Better Auth console session. */
export const NOFXONE_HOSTNAMES = ["nofxone.com"] as const
export const NOFXONE_DISPLAY_NAME = "NofxOne"
export const NOFXONE_INFERENCE_ORIGIN = "https://global.nofx.one"
export const NOFXONE_WEB_ORIGIN = `https://${NOFXONE_HOSTNAMES[0]}`

/** New API fork serving daily rewards from the dashboard (#1854, #2005). */
export const XMIAOM_ORIGIN = "https://ai.xmiaom.com"

/** Personal accounts on Tencent's domestic WorkBuddy console. */
export const WORKBUDDY_USAGE_PATH = "/profile/plans-usage"
export const WORKBUDDY_HOSTNAMES = ["www.workbuddy.cn"] as const
export const WORKBUDDY_DISPLAY_NAME = "WorkBuddy"
export const WORKBUDDY_WEB_ORIGIN = `https://${WORKBUDDY_HOSTNAMES[0]}`

/** Returns whether the supplied URL belongs to a verified MidCode console host. */
export function isCanonicalMidcodeUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim())
    return (
      parsed.protocol === "https:" &&
      (MIDCODE_HOSTNAMES as readonly string[]).includes(
        parsed.hostname.toLowerCase(),
      )
    )
  } catch {
    return false
  }
}

/** Storage formats can be shared by several deployments. */
export const BROWSER_USER_STORES = {
  ApiYi: "apiyi",
  VApi: "v-api",
  Qulink: "qulink",
} as const
