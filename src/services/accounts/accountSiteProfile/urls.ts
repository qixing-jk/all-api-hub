import { resolveDeploymentApiOrigin } from "~/constants/deploymentApiOrigins"
import { isAccountSiteType, type AccountSiteType } from "~/constants/siteType"
import { getAccountSiteDefinitions } from "~/services/accountSiteDefinitions/registry"
import { getAccountSiteRouteMetadata } from "~/services/accountSiteOnboarding/metadata"
import { sanitizeOriginUrl } from "~/utils/core/url"
import { normalizeUrlForOriginKey } from "~/utils/core/urlParsing"

import type { AccountSiteProductProfile } from "./contracts"
import { getAccountSiteProductProfile } from "./registry"

// CubeAI links to the dashboard from https://cubeai.chat. The console root returns 404 (#1786).
const CUBEAI_CONSOLE = {
  origin: "https://c.icooku.com",
  homePath: "/dashboard",
} as const

/** Resolve the browser entry point without changing the saved API base URL. */
export function resolveAccountSiteHomeUrl(baseUrl: string): string {
  const root = baseUrl.replace(/\/$/, "").toLowerCase()
  return root === CUBEAI_CONSOLE.origin
    ? `${root}${CUBEAI_CONSOLE.homePath}`
    : baseUrl
}

/** Resolves a verified pricing page on the account's deployment, preserving subpaths. */
export function resolveAccountSitePricingUrl({
  siteType,
  baseUrl,
  modelName,
}: {
  siteType: string
  baseUrl: string
  modelName?: string
}): string | undefined {
  const routes = getAccountSiteRouteMetadata(siteType)
  if (!routes.pricingPath) return undefined
  try {
    const url = new URL(baseUrl)
    if (!["https:", "http:"].includes(url.protocol)) return undefined
    url.username = ""
    url.password = ""
    url.search = ""
    url.hash = ""
    url.pathname = `${url.pathname.replace(/\/+$/, "")}${routes.pricingPath}`
    if (modelName && routes.pricingSearchParam)
      url.searchParams.set(routes.pricingSearchParam, modelName)
    return url.toString()
  } catch {
    return undefined
  }
}

const parseHttpUrl = (value: string): URL | null => {
  const trimmed = value.trim()
  if (!trimmed) return null

  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`

  try {
    const parsed = new URL(candidate)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
      ? parsed
      : null
  } catch {
    return null
  }
}

/**
 * Checks whether a URL-like value belongs to the profile's recognized hosts.
 */
export function isAccountSiteProfileUrl(
  siteType: AccountSiteType,
  value: string,
): boolean {
  const parsed = parseHttpUrl(value)
  if (!parsed) return false

  const profile = getAccountSiteProductProfile(siteType)
  return profile.urls.recognizedHostnames.includes(
    parsed.hostname.toLowerCase(),
  )
}

/** Resolves only profiles that explicitly allow hostname-only URL normalization. */
export function findAccountSiteProfileForHostname(
  hostname: string,
): AccountSiteProductProfile | null {
  const normalizedHostname = hostname.toLowerCase()
  const definition = getAccountSiteDefinitions().find(
    (definition) =>
      definition.productProfile?.urls?.inferFromHostname &&
      definition.productProfile.urls.recognizedHostnames?.includes(
        normalizedHostname,
      ),
  )
  return definition && isAccountSiteType(definition.siteType)
    ? getAccountSiteProductProfile(definition.siteType)
    : null
}

const resolveProfileForUrl = ({
  siteType,
  url,
}: {
  siteType?: AccountSiteType | string
  url: string
}): AccountSiteProductProfile | null => {
  if (isAccountSiteType(siteType)) {
    return getAccountSiteProductProfile(siteType)
  }

  const parsed = parseHttpUrl(url)
  return parsed ? findAccountSiteProfileForHostname(parsed.hostname) : null
}

/**
 * Canonicalizes the URL persisted for account UI navigation.
 */
export function normalizeAccountSiteProfileUrlForStorage(params: {
  siteType: AccountSiteType | string
  url: string
}): string {
  const profile = isAccountSiteType(params.siteType)
    ? getAccountSiteProductProfile(params.siteType)
    : null

  return profile?.urls.storageOrigin ?? params.url.trim()
}

/**
 * Resolves the API origin to hand to an external caller — a managed site, a
 * verification profile, or a desktop integration — while the account keeps its
 * own browser origin for session reading and navigation.
 *
 * A site profile pins the origin for integrations that only ever live on one.
 * Deployments that split their dashboard and API origins are registered
 * individually instead, so the deployment table is the fallback; every
 * unregistered URL keeps the value it was given.
 */
export function normalizeAccountSiteProfileUrlForManagedChannel(params: {
  siteType?: AccountSiteType | string
  url: string
}): string {
  const profile = resolveProfileForUrl(params)

  return (
    profile?.urls.managedChannelOrigin ??
    resolveDeploymentApiOrigin(params.url.trim())
  )
}

/**
 * Produces a stable origin key for profile-aware account comparisons.
 */
export function normalizeAccountSiteProfileUrlForOriginKey(params: {
  siteType?: AccountSiteType | string
  url: string
}): string {
  const profile = resolveProfileForUrl(params)

  return (
    profile?.urls.duplicateOrigin?.toLowerCase() ??
    normalizeUrlForOriginKey(params.url, { lowerCase: true })
  )
}

/**
 * Produces the scannable origin key used by duplicate-site detection.
 */
export function normalizeAccountSiteProfileUrlForDuplicateCheck(params: {
  siteType?: AccountSiteType | string
  url: string
}): string | undefined {
  const profile = resolveProfileForUrl(params)
  const duplicateOrigin = profile?.urls.duplicateOrigin?.toLowerCase()

  if (duplicateOrigin) {
    return duplicateOrigin
  }

  return sanitizeOriginUrl(params.url)?.toLowerCase()
}

/**
 * Compares account site URLs using the same canonical origin key used by
 * duplicate-account scans and add-flow warnings.
 */
export function isSameAccountSiteOrigin(
  left: {
    siteType?: AccountSiteType | string
    url: string
  },
  right: {
    siteType?: AccountSiteType | string
    url: string
  },
): boolean {
  const leftKey = normalizeAccountSiteProfileUrlForDuplicateCheck(left)
  const rightKey = normalizeAccountSiteProfileUrlForDuplicateCheck(right)

  return Boolean(leftKey && rightKey && leftKey === rightKey)
}
