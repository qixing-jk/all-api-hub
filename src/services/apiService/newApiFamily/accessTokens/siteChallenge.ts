import { assertSiteTabOrigin } from "~/services/browsingContext/siteTabRecovery"

import {
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "./sessionError"

/** A tab can leave the site while a guard runs or before its wait expires. */
export async function siteChallengeError(
  tabId: number,
  origin: string,
  verificationMatchesOrigin: boolean,
  fallback:
    | typeof SESSION_ERRORS.UNAVAILABLE
    | typeof SESSION_ERRORS.RELOAD_REQUIRED = SESSION_ERRORS.UNAVAILABLE,
) {
  if (!verificationMatchesOrigin)
    return new NewApiTokenSessionError(fallback, tabId)
  try {
    await assertSiteTabOrigin(tabId, origin)
  } catch {
    return new NewApiTokenSessionError(fallback, tabId)
  }
  return new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
}
