import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { CheckInConfig } from "~/types/checkIn"

import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "./shared"
import type { AutoCheckinProviderOutcome } from "./types"

/**
 * Reads the operator's global preference for continuing a check-in whose site
 * requires human verification. Missing or unreadable preferences keep the
 * conservative default (off).
 */
async function readGlobalVerificationContinuation(): Promise<boolean> {
  try {
    const preferences = await userPreferences.getPreferences()
    return (
      (preferences.autoCheckin ?? DEFAULT_PREFERENCES.autoCheckin!)
        .continueWhenVerificationRequired === true
    )
  } catch {
    return false
  }
}

/**
 * Resolves whether one account keeps going after a verification refusal: the
 * account-level override wins; without an override the account follows the
 * operator's global preference.
 */
export async function resolveVerificationContinuation(
  config: Pick<CheckInConfig, "continueWhenVerificationRequired">,
): Promise<boolean> {
  if (typeof config.continueWhenVerificationRequired === "boolean")
    return config.continueWhenVerificationRequired
  return readGlobalVerificationContinuation()
}

/** A disabled preference hands verification to the user without opening a page. */
export async function getVerificationAssistanceBlock(
  account: SiteAccount,
  pageUrl?: string,
): Promise<AutoCheckinProviderOutcome | undefined> {
  if (await resolveVerificationContinuation(account.checkIn ?? {}))
    return undefined
  const checkInUrl =
    pageUrl ??
    (await resolveAccountSiteRouteUrl(
      {
        baseUrl: account.site_url,
        siteType: account.site_type,
        checkIn: account.checkIn,
      },
      SITE_ROUTE_KINDS.CheckIn,
    ))
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.verificationAssistanceDisabled,
    messageParams: { checkInUrl: checkInUrl ?? account.site_url },
  }
}
