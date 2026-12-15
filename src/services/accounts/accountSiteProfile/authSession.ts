import type { AccountSiteType } from "~/constants/siteType"
import type { Sub2ApiAuthSessionRequest } from "~/services/apiService/sub2api/auth/authSession"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
  type ApiTransportRequestFields,
} from "~/services/apiTransport/type"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"

import { ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS } from "./contracts"
import { getAccountSiteProductProfile } from "./registry"
import { accountSub2ApiAuthSession } from "./sub2apiAuthSession"

/**
 * Resolves whether account-scoped API requests should carry auth-session hooks.
 */
export function shouldDecorateAccountApiRequestWithAuthSession(
  siteType: AccountSiteType,
): boolean {
  return (
    getAccountSiteProductProfile(siteType).authSession.kind ===
    ACCOUNT_SITE_SUPPLEMENTAL_AUTH_KINDS.Sub2ApiRefreshToken
  )
}

/** Attach the saved account's credential lifecycle to each account request. */
function withAccountAuthSession<TRequest extends ApiServiceRequest>(
  siteType: AccountSiteType,
  request: TRequest,
): Sub2ApiAuthSessionRequest<TRequest> {
  return shouldDecorateAccountApiRequestWithAuthSession(siteType)
    ? { ...request, sub2apiAuthSession: accountSub2ApiAuthSession }
    : request
}

export type SavedAccountRequestIntent =
  ProtectionBypassExecution | typeof API_DIRECT_REQUEST_REASONS.CallerManaged

/**
 * Bind the saved identity and invocation together. Mixed-operation callers
 * own their execution context. Only admitted reads can use recovery, and
 * the recovery service checks the latest per-account login preference.
 */
export function bindSavedAccountRequest<
  T extends ApiTransportRequestFields & {
    accountId: string
    siteType: AccountSiteType
  },
>(fields: T, intent: SavedAccountRequestIntent) {
  return withAccountAuthSession(
    fields.siteType,
    bindApiTransportRequest(
      {
        ...fields,
        allowAccountCredentialRecovery: true,
        protectionBypassExecution:
          intent === API_DIRECT_REQUEST_REASONS.CallerManaged
            ? undefined
            : intent,
      },
      API_DIRECT_REQUEST_REASONS.CallerManaged,
    ),
  )
}
