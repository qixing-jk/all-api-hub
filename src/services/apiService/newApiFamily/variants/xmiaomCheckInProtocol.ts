import { SITE_TYPES } from "~/constants/siteType"
import { XMIAOM_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { tryParseHttpUrl } from "~/utils/core/urlParsing"

// This route lives in the lazy dashboard bundle, outside the public home
// page scan. The fork uses the normal monthly stats and a bodyless POST.
export const XMIAOM_DAILY_REWARD = "/api/user/daily-reward"
export const XMIAOM_RULE_CONFIRMATION = `${XMIAOM_DAILY_REWARD}/rules/confirm`

/** Match the dashboard origin exactly, including HTTPS and the default port. */
function isXmiaomOrigin(siteUrl: string) {
  return tryParseHttpUrl(siteUrl)?.origin === XMIAOM_ORIGIN
}

/** Apply the dashboard contract only to New API accounts at this origin. */
export function isXmiaomCheckIn(siteType: string, siteUrl: string) {
  return siteType === SITE_TYPES.NEW_API && isXmiaomOrigin(siteUrl)
}

export const XMIAOM_REWARD_REFUSALS = {
  SessionRequired: "session_required",
  LoginRequired: "checkin_login_required",
  RuleConfirmationRequired: "checkin_rule_confirmation_required",
} as const

/** Both concern authentication, but only a missing session allows page recovery. */
export function isXmiaomLoginRequired(code: unknown) {
  return (
    code === XMIAOM_REWARD_REFUSALS.SessionRequired ||
    code === XMIAOM_REWARD_REFUSALS.LoginRequired
  )
}

/** Only these dashboard refusals can enter the login or consent flow. */
export function isXmiaomRewardRefusal(code: unknown) {
  return (
    isXmiaomLoginRequired(code) ||
    code === XMIAOM_REWARD_REFUSALS.RuleConfirmationRequired
  )
}
