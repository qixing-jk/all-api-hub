import { SITE_TYPES } from "~/constants/siteType"
import { TRUSTED_ROUTER_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import type { AccountPersistenceCapability } from "~/services/apiAdapters/contracts/accountPersistence"
import { fetchTrustedRouterWorkspace } from "~/services/apiService/trustedrouter"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { getErrorMessage } from "~/utils/core/error"

/** The workspace is the account; each management key belongs to exactly one. */
export const trustedRouterAccountPersistence: AccountPersistenceCapability = {
  usePreparedIdentityForRequests: true,
  async prepareIdentity({ accessToken, existingAccount }) {
    const credential = accessToken.trim()
    const existingId = existingAccount?.account_info.id?.trim()
    if (
      existingId &&
      existingAccount?.site_type === SITE_TYPES.TRUSTED_ROUTER &&
      credential !== "" &&
      credential === existingAccount.account_info.access_token?.trim()
    ) {
      return existingId
    }

    const workspace = await fetchTrustedRouterWorkspace({
      directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
      protectionBypassExecution: undefined,
      baseUrl: TRUSTED_ROUTER_WEB_ORIGIN,
      auth: { authType: AuthTypeEnum.AccessToken, accessToken: credential },
    })
    return { id: workspace.id, username: workspace.name }
  },
  getValidationFailureMessage: (error) => getErrorMessage(error),
  getHealthFailureReason: (error) => getErrorMessage(error),
  getOperationLogDetails: (ordinaryDetails) => ordinaryDetails,
  getCredentialKey: (accessToken) => accessToken?.trim() || undefined,
}
