import { AGENT_ROUTER_ORIGIN } from "./identifiers"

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
