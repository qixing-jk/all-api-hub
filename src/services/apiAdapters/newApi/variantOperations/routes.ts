import { isA6ApiBaseUrl } from "~/services/accountSiteDefinitions/deployments"
import { A6API_FREE_TOKEN_CHECK_IN_PAGE } from "~/services/accountSiteDefinitions/identifiers"
import {
  resolveRixApiMajorVersion,
  RIX_API_V6_MIN_MAJOR_VERSION,
} from "~/services/apiService/newApiFamily/variants/rixApiDialects"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  createDeploymentProbeMemory,
  normalizeDeploymentScope,
} from "~/services/core/deploymentProbeMemory"
import { AuthTypeEnum } from "~/types"

import {
  ACCOUNT_BOOTSTRAP_ROUTE_KINDS as SITE_ROUTE_KINDS,
  type AccountBootstrapCapability,
  type AccountBootstrapRouteTarget,
  type AccountBootstrapRouteKind as SiteRouteKind,
} from "../../contracts/accountBootstrap"
import {
  clearNewApiCredentialPagesForTests,
  resolveNewApiCredentialPage,
} from "./credentialPage"

const NEW_API_FRONTEND_THEMES = {
  Default: "default",
  NewLlma: "newllma",
} as const

type DynamicRouteKind = Exclude<
  SiteRouteKind,
  typeof SITE_ROUTE_KINDS.SiteAnnouncements
>

const NEW_API_DEFAULT_THEME_ROUTE_PATHS: Record<
  Exclude<
    DynamicRouteKind,
    | typeof SITE_ROUTE_KINDS.AdminCredentials
    | typeof SITE_ROUTE_KINDS.AccessToken
  >,
  string
> = {
  [SITE_ROUTE_KINDS.Login]: "/sign-in",
  [SITE_ROUTE_KINDS.Usage]: "/usage-logs",
  [SITE_ROUTE_KINDS.CheckIn]: "/profile",
  [SITE_ROUTE_KINDS.Redeem]: "/wallet",
}

/**
 * A6API's default console is a hash-router SPA. Its legacy non-hash paths either
 * redirect or render the generic landing shell; the verified screens live under
 * these hash routes (observed 2026-12-27, r1039-7fb38a95f).
 */
const A6API_SETTINGS_PATH = "/#/user/settings"
const A6API_ROUTE_PATHS: Partial<Record<DynamicRouteKind, string>> = {
  [SITE_ROUTE_KINDS.Login]: "/#/login",
  [SITE_ROUTE_KINDS.Usage]: "/#/console/logs",
  [SITE_ROUTE_KINDS.CheckIn]: A6API_FREE_TOKEN_CHECK_IN_PAGE,
  [SITE_ROUTE_KINDS.AdminCredentials]: A6API_SETTINGS_PATH,
  [SITE_ROUTE_KINDS.AccessToken]: A6API_SETTINGS_PATH,
  [SITE_ROUTE_KINDS.Redeem]: "/#/user/wallet",
}

const SITE_ROUTE_FACTS_CACHE_TTL_MS = 5 * 60 * 1000

/**
 * Rix API console route paths for its 6.x generation.
 *
 * The 6.x console left the One/New API-style paths the account definition still
 * declares for older deployments (`/log`, `/panel`, `/topup`, `/login`).
 * Verified 2026-09-26 on platform.ephone.ai and the vendor demo
 * platform.rixapi.com, whose shells both route `/dashboard`, `/logs`,
 * `/token/`, `/billing/`, `/profile` and `/sign-in`.
 * https://github.com/RixAPI/Rix-API
 */
const RIX_API_V6_ROUTE_PATHS: Partial<Record<DynamicRouteKind, string>> = {
  [SITE_ROUTE_KINDS.Login]: "/sign-in",
  [SITE_ROUTE_KINDS.Usage]: "/logs",
  [SITE_ROUTE_KINDS.CheckIn]: "/profile",
  [SITE_ROUTE_KINDS.AdminCredentials]: "/profile",
  [SITE_ROUTE_KINDS.Redeem]: "/billing",
}

interface BootstrapRouteFacts {
  theme?: string
}

const bootstrapRouteFactsCache =
  createDeploymentProbeMemory<BootstrapRouteFacts>({
    ttlMs: SITE_ROUTE_FACTS_CACHE_TTL_MS,
  })

/**
 * Fetch the bootstrap facts route selection depends on, cached briefly per base
 * URL: the New API frontend theme.
 * @param baseUrl New API-family deployment base URL.
 * @param accountBootstrap Account bootstrap facts capability.
 * @returns Cached facts, with the fields a deployment did not report absent.
 */
async function fetchCachedBootstrapRouteFacts(
  baseUrl: string,
  accountBootstrap: Pick<AccountBootstrapCapability, "loadBootstrapFacts">,
): Promise<BootstrapRouteFacts> {
  const cached = bootstrapRouteFactsCache.read(baseUrl)
  if (cached) return cached

  try {
    const facts = await accountBootstrap.loadBootstrapFacts({
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      baseUrl: normalizeDeploymentScope(baseUrl),
      auth: { authType: AuthTypeEnum.None },
    })
    const probedFacts: BootstrapRouteFacts = {
      ...(typeof facts?.frontendTheme === "string"
        ? { theme: facts.frontendTheme }
        : {}),
    }
    bootstrapRouteFactsCache.remember(baseUrl, probedFacts)
    return probedFacts
  } catch {
    const failedProbeFacts: BootstrapRouteFacts = {}
    bootstrapRouteFactsCache.remember(baseUrl, failedProbeFacts)
    return failedProbeFacts
  }
}

/** Internal navigation seam; site selection stays in the registration. */
export type DynamicAccountRouteResolver = (
  target: AccountBootstrapRouteTarget,
  route: DynamicRouteKind,
  accountBootstrap: Pick<AccountBootstrapCapability, "loadBootstrapFacts">,
  staticPath: string,
) => Promise<string>

/** Resolves routes from the deployment's actual frontend theme. */
export const resolveNewApiThemeRoute: DynamicAccountRouteResolver = async (
  target,
  route,
  accountBootstrap,
  staticPath,
) => {
  if (isA6ApiBaseUrl(target.baseUrl))
    return A6API_ROUTE_PATHS[route] ?? staticPath
  // Account onboarding and administrator configuration share this credential.
  if (
    route === SITE_ROUTE_KINDS.AdminCredentials ||
    route === SITE_ROUTE_KINDS.AccessToken
  ) {
    return resolveNewApiCredentialPage(
      target.baseUrl,
      staticPath,
      target.pageInspectionExecution,
    )
  }
  const facts = await fetchCachedBootstrapRouteFacts(
    target.baseUrl,
    accountBootstrap,
  )
  // newllma keeps its own theme name but serves check-in at /profile.
  // Verified on novaapi.ai v0.6.6-custom for issue #1853, 2026-11-16.
  if (
    facts.theme === NEW_API_FRONTEND_THEMES.NewLlma &&
    route === SITE_ROUTE_KINDS.CheckIn
  )
    return "/profile"
  return facts.theme === NEW_API_FRONTEND_THEMES.Default
    ? (NEW_API_DEFAULT_THEME_ROUTE_PATHS[route] ?? staticPath)
    : staticPath
}

/** Resolves routes from observed console generation, retaining the legacy fallback. */
export const resolveRixApiConsoleRoute: DynamicAccountRouteResolver = async (
  target,
  route,
  accountBootstrap,
  staticPath,
) => {
  let majorVersion = resolveRixApiMajorVersion(target.baseUrl)
  if (majorVersion === undefined) {
    await fetchCachedBootstrapRouteFacts(target.baseUrl, accountBootstrap)
    majorVersion = resolveRixApiMajorVersion(target.baseUrl)
  }
  return (majorVersion ?? 0) >= RIX_API_V6_MIN_MAJOR_VERSION
    ? (RIX_API_V6_ROUTE_PATHS[route] ?? staticPath)
    : staticPath
}

/** Clear the shared bounded probe cache between tests. */
export function clearSiteRouteFactsCacheForTests() {
  bootstrapRouteFactsCache.clear()
  clearNewApiCredentialPagesForTests()
}
