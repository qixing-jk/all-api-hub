import type { AccountSiteType } from "~/constants/siteType"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  getAutoCheckinCandidateMethodIds,
} from "./registry"
import type {
  AutoCheckinMethodDefinition,
  CheckInFeedbackStatusRoute,
} from "./registry"

/** Derives read-only clues from the same registry that declares method support. */
export function getCheckInFeedbackStatusRoutes(
  siteType: AccountSiteType,
  siteUrl: string,
  /**
   * The account's own route paths. A deployment that renamed a method's route
   * needs its real path read first; the declared routes stay as the baseline so
   * a report still shows what the default contract answered.
   */
  accountRoutePaths: readonly string[] = [],
): CheckInFeedbackStatusRoute[] {
  const routes = new Map<string, CheckInFeedbackStatusRoute>()
  for (const path of accountRoutePaths) {
    routes.set(path, { path })
  }
  const now = new Date()
  const definitions = getAutoCheckinCandidateMethodIds(siteType, siteUrl).map(
    (method): AutoCheckinMethodDefinition =>
      AUTO_CHECKIN_METHOD_DEFINITIONS[method],
  )
  // Origin restrictions take precedence. Discovery hints only rank the
  // remaining probes within the scan budget, never authorize a new route.
  const origin = tryParseHttpUrl(siteUrl)?.origin
  const priority = (definition: AutoCheckinMethodDefinition) => {
    if (definition.origins?.length) return 2
    return origin && definition.discoveryOrigins?.includes(origin) ? 1 : 0
  }
  definitions.sort((a, b) => priority(b) - priority(a))
  for (const definition of definitions) {
    const declared = definition.feedbackStatusRoutes
    const methodRoutes =
      typeof declared === "function" ? declared(now) : declared
    for (const route of methodRoutes) {
      routes.set(route.path, route)
      // Saved overrides omit the month query, but require the same authentication.
      if (route.requiresSession) {
        const [path] = route.path.split("?")
        if (path && routes.has(path))
          routes.set(path, { path, requiresSession: true })
      }
    }
  }
  // The scan reader owns request, byte and time budgets; never silently discard
  // a registered candidate here as new methods are introduced.
  return [...routes.values()]
}
