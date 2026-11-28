import { SITE_TYPES } from "~/constants/siteType"
import type { AccountPersistenceCapability } from "~/services/apiAdapters/contracts/accountPersistence"
import {
  isTeamorouterApiKey,
  parseTeamorouterCredentials,
} from "~/services/apiService/teamorouter/credentials"
import { verifyTeamorouterCredentials } from "~/services/apiService/teamorouter/identity"
import { createTeamorouterIdentityMismatchError } from "~/services/apiService/teamorouter/parsing"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { getErrorMessage } from "~/utils/core/error"

/** Verify changed authentication; ordinary edits retain the saved account identity. */
export const teamRouterAccountPersistence: AccountPersistenceCapability = {
  usePreparedIdentityForRequests: true,
  async prepareIdentity({ baseUrl, accessToken, userId, existingAccount }) {
    if (!baseUrl) throw new Error("TeamoRouter account URL is required")
    const expectedId = existingAccount?.account_info.id?.trim() || userId.trim()
    if (
      existingAccount?.site_type === SITE_TYPES.TEAMO_ROUTER &&
      existingAccount.site_url === baseUrl &&
      expectedId &&
      (!userId.trim() || userId.trim() === expectedId) &&
      accessToken.trim() === existingAccount.account_info.access_token?.trim()
    )
      return { id: expectedId, username: existingAccount.account_info.username }
    const identity = await verifyTeamorouterCredentials({
      baseUrl,
      directRequestReason: API_DIRECT_REQUEST_REASONS.ProviderProtocol,
      auth: {
        authType: AuthTypeEnum.AccessToken,
        accessToken: accessToken.trim(),
        userId: expectedId || undefined,
      },
    })
    if (userId.trim() && userId.trim() !== identity.userId)
      throw createTeamorouterIdentityMismatchError()
    // The native username is account identity, not the user's custom site name.
    return { id: identity.userId, username: identity.username }
  },
  getValidationFailureMessage: getErrorMessage,
  getHealthFailureReason: getErrorMessage,
  getOperationLogDetails: (_ordinaryDetails, safeDetails) => safeDetails,
  getKeyAuthenticationSecret: (accessToken) => {
    const { apiKey } = parseTeamorouterCredentials(accessToken)
    return isTeamorouterApiKey(apiKey) ? apiKey : undefined
  },
}
