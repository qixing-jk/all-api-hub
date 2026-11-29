import { SITE_TYPES } from "~/constants/siteType"
import { VERCEL_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { fetchSameOriginSession } from "~/services/apiTransport/browserSessionRequest"
import { isRecord } from "~/utils/core/object"

import type { ContentSessionExtractor } from "../contracts"
import { matchesContentSessionOrigin } from "./origin"

const VERCEL_CONSOLE_SESSION_ENDPOINTS = {
  User: "/api/user",
  Teams: "/api/teams",
} as const

/** Only the ID is required to select a team from the console session. */
function hasTeamId(
  candidate: unknown,
): candidate is Record<string, unknown> & { id: string } {
  return (
    isRecord(candidate) &&
    typeof candidate.id === "string" &&
    candidate.id.trim().length > 0
  )
}

/**
 * Reads the logged-in Vercel session. Pages verify with `{user:{uid}}` (same
 * call the console uses); the team the account owns comes from `/api/teams`,
 * so identity resolves only when both sessions are present. Nothing here
 * creates or refreshes a token — a step-up email code may still be required.
 */
export const vercelContentSessionExtractor: ContentSessionExtractor = {
  id: "vercel",
  canExtract: ({ siteTypeHint, url }) =>
    siteTypeHint === SITE_TYPES.VERCEL_AI_GATEWAY &&
    matchesContentSessionOrigin(url, VERCEL_WEB_ORIGIN),
  async extract(context) {
    try {
      const userResponse = await fetchSameOriginSession(
        VERCEL_WEB_ORIGIN,
        VERCEL_CONSOLE_SESSION_ENDPOINTS.User,
      )
      if (!userResponse.ok) return null
      const userBody: unknown = await userResponse.json()
      const user = isRecord(userBody) ? userBody.user : undefined
      if (!isRecord(user)) return null
      // The console session uses `uid`; the public REST identity uses `id`.
      const userId = [user.uid, user.id]
        .find(
          (value): value is string =>
            typeof value === "string" && value.trim().length > 0,
        )
        ?.trim()
      if (!userId) return null

      const teamsResponse = await fetchSameOriginSession(
        VERCEL_WEB_ORIGIN,
        VERCEL_CONSOLE_SESSION_ENDPOINTS.Teams,
      )
      if (!teamsResponse.ok) return null
      const teamsBody: unknown = await teamsResponse.json()
      const teams = isRecord(teamsBody) ? teamsBody.teams : undefined
      const readableTeams = Array.isArray(teams) ? teams.filter(hasTeamId) : []
      const slug = context.url
        ? new URL(context.url).pathname.match(
            /^\/([^/]+)\/~\/ai-gateway(?:\/|$)/,
          )?.[1]
        : undefined
      const team = slug
        ? readableTeams.find((team) => team.slug === decodeURIComponent(slug))
        : readableTeams.length === 1
          ? readableTeams[0]
          : undefined
      if (!team) return null

      const username =
        typeof user.username === "string" ? user.username.trim() : ""
      const teamName = typeof team.name === "string" ? team.name.trim() : ""
      return {
        userId: team.id.trim(),
        siteTypeHint: SITE_TYPES.VERCEL_AI_GATEWAY,
        user: {
          id: userId,
          username,
          ...(teamName ? { team_name: teamName } : {}),
        },
      }
    } catch {
      return null
    }
  },
}
