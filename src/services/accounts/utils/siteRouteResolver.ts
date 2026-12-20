import {
  getAccountSiteApiRouter,
  SITE_TYPES,
  type AccountSiteType,
} from "~/constants/siteType"
import { getAccountSiteProductProfile } from "~/services/accounts/accountSiteProfile"
import { findAccountSiteProfileForHostname } from "~/services/accounts/accountSiteProfile/urls"
import { getDeploymentCheckInPagePath } from "~/services/accountSiteDefinitions"
import { resolveStaticAccountRoutePath } from "~/services/apiAdapters/accountRoutes"
import {
  ACCOUNT_BOOTSTRAP_ROUTE_KINDS,
  type AccountBootstrapRouteKind,
  type AccountBootstrapRouteTarget,
} from "~/services/apiAdapters/contracts/accountBootstrap"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { normalizeCheckInPagePath } from "~/services/checkin/autoCheckin/configuration/nativePagePath"
import { resolveSelectedCheckInMethod } from "~/services/checkin/autoCheckin/discovery/inspection"
import { getCheckInMethodNativePagePath } from "~/services/checkin/autoCheckin/providers/registry"
import { joinUrl } from "~/utils/core/url"

export const SITE_ROUTE_KINDS = ACCOUNT_BOOTSTRAP_ROUTE_KINDS

type SiteRouteKind = AccountBootstrapRouteKind

/** Resolve the account path first, then the registered deployment default. */
function getConfiguredCheckInPageUrl(
  target: AccountBootstrapRouteTarget,
  route: SiteRouteKind,
): string | null {
  if (route !== SITE_ROUTE_KINDS.CheckIn) return null
  let path =
    normalizeCheckInPagePath(target.checkIn?.nativePagePath) ??
    getDeploymentCheckInPagePath(target.siteType, target.baseUrl)
  if (!path && target.checkIn && "methodKnowledge" in target.checkIn) {
    const methodId = resolveSelectedCheckInMethod({
      config: target.checkIn,
      siteType: target.siteType,
      siteUrl: target.baseUrl,
    })
    if (methodId) path = getCheckInMethodNativePagePath(methodId)
  }
  if (!path) return null
  try {
    return new URL(path, target.baseUrl).href
  } catch {
    return null
  }
}

/**
 * Normalize a configured account site URL so resolved route URLs are stable.
 * @param baseUrl Account site base URL.
 * @returns Base URL without trailing slashes.
 */
function normalizeBaseUrl(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, "")
}

/** Returns the declared destination for presentation without probing deployment facts. Custom URLs take precedence. */
export function getStaticAccountSiteRouteUrl(
  target: AccountBootstrapRouteTarget,
  route: SiteRouteKind,
  customUrl?: string,
): string | null {
  if (customUrl) return customUrl
  const nativePageUrl = getConfiguredCheckInPageUrl(target, route)
  if (nativePageUrl) return nativePageUrl
  const path = resolveStaticAccountRoutePath(target, route)
  return path === null ? null : joinUrl(normalizeBaseUrl(target.baseUrl), path)
}

/**
 * Resolve the best-effort login URL when no site type hint is available.
 * @param siteUrl Site URL provided by the caller.
 * @returns A normalized login page URL or the original URL when parsing fails.
 */
export function getBestEffortLoginUrl(siteUrl: string): string {
  try {
    const url = new URL(siteUrl)
    const inferredProfile = findAccountSiteProfileForHostname(url.hostname)
    if (inferredProfile?.urls.loginOrigin) {
      return joinUrl(
        inferredProfile.urls.loginOrigin,
        getAccountSiteApiRouter(inferredProfile.siteType).loginPath,
      )
    }

    return joinUrl(
      `${url.protocol}//${url.host}`,
      getAccountSiteApiRouter(SITE_TYPES.UNKNOWN).loginPath,
    )
  } catch {
    return siteUrl
  }
}

/**
 * Resolve the web page path for an account site route.
 * @param target Account site route target.
 * @param route Named route kind.
 * @returns The declared page path, or null when page navigation is unsupported.
 */
async function resolveAccountSiteRoutePath(
  target: AccountBootstrapRouteTarget,
  route: SiteRouteKind,
): Promise<string | null> {
  const accountBootstrap = getSiteTypeCapabilities(target.siteType).account
    ?.bootstrap
  return accountBootstrap?.resolveRoutePath
    ? await accountBootstrap.resolveRoutePath(target, route)
    : resolveStaticAccountRoutePath(target, route)
}

/**
 * Resolve the full web page URL for an account site route.
 * @param target Account site route target.
 * @param route Named route kind.
 * @returns The page URL, or null when page navigation is unsupported.
 */
export function resolveAccountSiteRouteUrl(
  target: AccountBootstrapRouteTarget,
  route: typeof SITE_ROUTE_KINDS.Login,
  customUrl?: string,
): Promise<string>
export function resolveAccountSiteRouteUrl(
  target: AccountBootstrapRouteTarget,
  route: SiteRouteKind,
  customUrl?: string,
): Promise<string | null>
export async function resolveAccountSiteRouteUrl(
  target: AccountBootstrapRouteTarget,
  route: SiteRouteKind,
  customUrl?: string,
): Promise<string | null> {
  if (customUrl) return customUrl
  const nativePageUrl = getConfiguredCheckInPageUrl(target, route)
  if (nativePageUrl) return nativePageUrl
  const baseUrl = normalizeBaseUrl(target.baseUrl)
  const path = await resolveAccountSiteRoutePath(target, route)
  if (route === SITE_ROUTE_KINDS.Login && path === null) {
    throw new Error("Account site login route must be declared")
  }
  return path === null ? null : joinUrl(baseUrl, path)
}

/**
 * Resolve the login page URL for a site with optional site type awareness.
 * @param siteUrl Site URL provided by the caller.
 * @param siteTypeHint Already-known site type from the caller.
 * @returns Full URL for the site's login page, or a best-effort fallback.
 */
export async function resolveAccountSiteLoginUrl(
  siteUrl: string,
  siteTypeHint?: AccountSiteType,
): Promise<string> {
  try {
    const parsedUrl = new URL(siteUrl)
    if (siteTypeHint && siteTypeHint !== SITE_TYPES.UNKNOWN) {
      const baseUrl =
        getAccountSiteProductProfile(siteTypeHint).urls.loginOrigin ??
        `${parsedUrl.protocol}//${parsedUrl.host}`
      return resolveAccountSiteRouteUrl(
        {
          baseUrl,
          siteType: siteTypeHint,
        },
        SITE_ROUTE_KINDS.Login,
      )
    }

    return getBestEffortLoginUrl(siteUrl)
  } catch {
    return getBestEffortLoginUrl(siteUrl)
  }
}

/** NofxOne manages key writes exclusively through the website's server actions. */
export function getExternalKeyManagementUrl(
  target: AccountBootstrapRouteTarget,
) {
  return target.siteType === SITE_TYPES.NOFXONE
    ? getStaticAccountSiteRouteUrl(target, SITE_ROUTE_KINDS.AdminCredentials)
    : null
}
