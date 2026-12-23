import { BROWSER_LOGIN_SESSION_MODES } from "~/constants/browserLogin"
import type { AccountLoginRequest } from "~/services/apiAdapters/contracts/accountLogin"

import type { AuthorizationReminder } from "./browserOAuth"

/** Display labels stay out of site messages and credential identity checks. */
export function authorizationReminder(
  request: AccountLoginRequest,
  expectedIdentity: string,
): AuthorizationReminder {
  const { account } = request
  return {
    site: account.site_name?.trim() || new URL(account.site_url).host,
    account: account.account_info.username?.trim() || expectedIdentity,
    checkIn:
      request.checkIn === true ||
      request.sessionMode === BROWSER_LOGIN_SESSION_MODES.Fresh,
  }
}
