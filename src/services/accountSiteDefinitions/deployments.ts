import { tryParseHttpUrl } from "~/utils/core/urlParsing"

import {
  A6API_ORIGIN,
  AGENT_ROUTER_ORIGIN,
  QULINK_HOSTNAMES,
  SITE_TYPES,
  STELLAISLE_ORIGIN,
} from "./identifiers"

/** Only this New API console has the verified /start calendar and verification flow. */
export function isStellaisleDeployment(siteUrl: string | undefined): boolean {
  return tryParseHttpUrl(siteUrl)?.origin === STELLAISLE_ORIGIN
}

/** Identify accounts using Qulink's points inventory within the New API family. */
export function isQulinkSiteType(siteType: string): boolean {
  return siteType === SITE_TYPES.QULINK
}

/** Identify the Qulink deployment by its registered hostname. */
export function isQulinkBaseUrl(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return QULINK_HOSTNAMES.some((candidate) => candidate === hostname)
  } catch {
    return false
  }
}

/** Match only the verified A6API deployment, without embedded URL credentials. */
export function isA6ApiBaseUrl(value: string | undefined): boolean {
  try {
    const url = new URL(value ?? "")
    return (
      !url.username &&
      !url.password &&
      url.protocol === "https:" &&
      url.origin === A6API_ORIGIN
    )
  } catch {
    return false
  }
}

/** Browser home paths keyed by exact console origin. */
export const DEPLOYMENT_HOME_PATHS: ReadonlyMap<string, string> = new Map([
  // CubeAI links here from https://cubeai.chat. The console root returns 404 (#1786).
  ["https://c.icooku.com", "/dashboard"],
])

/** The hosted console verified against New API rc.52. */
export const ANYROUTER_CONSOLE = {
  origin: "https://anyrouter.top",
  siteType: SITE_TYPES.NEW_API,
  legacySiteType: SITE_TYPES.ANYROUTER,
} as const

/** The hosted console verified against New API rc.52. Other AnyRouter deployments keep their legacy behavior. */
export function isAnyRouterConsole(url: string | null | undefined): boolean {
  if (!url) return false
  try {
    const parsed = new URL(url)
    return (
      parsed.origin === ANYROUTER_CONSOLE.origin &&
      !parsed.username &&
      !parsed.password
    )
  } catch {
    return false
  }
}

/** Returns whether editing this legacy deployment needs in-place migration validation. */
export function isAnyRouterAccountMigration(
  sourceSiteType: string,
  targetSiteType: string,
  url: string,
): boolean {
  return (
    sourceSiteType === ANYROUTER_CONSOLE.legacySiteType &&
    targetSiteType === ANYROUTER_CONSOLE.siteType &&
    isAnyRouterConsole(url)
  )
}

/** Verified account-service aliases: https://agentrouter.org/api/status FAQ. */
export const AGENT_ROUTER_ORIGINS = [
  AGENT_ROUTER_ORIGIN,
  "https://ps.air-outer.com",
] as const

/** Account equivalence only; this grants no cross-origin credential access. */
const LOGIN_IDENTITY_DEPLOYMENTS = [
  { scope: AGENT_ROUTER_ORIGIN, origins: AGENT_ROUTER_ORIGINS },
] as const

/** Unregistered deployments retain their exact HTTP(S) origin. */
export function resolveLoginIdentityScope(siteUrl: string): string | null {
  try {
    const url = new URL(siteUrl)
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password
    )
      return null
    return (
      LOGIN_IDENTITY_DEPLOYMENTS.find((deployment) =>
        deployment.origins.some((origin) => origin === url.origin),
      )?.scope ?? url.origin
    )
  } catch {
    return null
  }
}

/** Canonical deployment policy, verified at https://agentrouter.org on 2026-09-13. */
export const AGENT_ROUTER_ACCOUNT_LOGIN = Object.freeze({
  origin: AGENT_ROUTER_ORIGIN,
  displayName: "AgentRouter",
  systemName: "Agent Router",
  loginPath: "/login",
  userIdHeader: "New-Api-User",
  completionPaths: Object.freeze(["/console/token"] as const),
  methods: Object.freeze(["github", "linuxdo"] as const),
})
