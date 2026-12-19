import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies } from "~/services/apiAdapters/contracts/accountKeyResource"
import { createNewApiAccountKeyResources } from "~/services/apiAdapters/newApi/keys/accountKeyResource"
import { createNewApiKeyVariant } from "~/services/apiAdapters/newApi/variantOperations/key"
import * as defaultKeyManagement from "~/services/apiService/newApiFamily/default/keyManagement"
import { fetchUserInfo } from "~/services/apiService/weiwan"
import {
  prepareWeiwanPageRequest,
  withWeiwanSession,
} from "~/services/apiService/weiwan/transport"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

/** Verify the saved account and carry that same session into the page-origin write. */
function withWeiwanKeyWrite<T>(
  request: ApiServiceRequest,
  endpoint: string,
  write: (page: ApiServiceRequest) => Promise<T>,
) {
  return withWeiwanSession(request, async (scoped) => {
    if (!scoped.auth.userId)
      throw new ApiError(
        "Missing Weiwan account identity",
        undefined,
        endpoint,
        API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
      )
    await fetchUserInfo(scoped)
    return write(prepareWeiwanPageRequest(scoped, endpoint))
  })
}

const weiwanKeyVariant = createNewApiKeyVariant({
  defaultCreation: creationPolicies.RequiresInput,
  operations: ({ authType }) => {
    const cookieAuthenticated = authType === AuthTypeEnum.Cookie
    return {
      create: cookieAuthenticated,
      update: false,
      delete: cookieAuthenticated,
    }
  },
  transport: {
    createApiToken: (request, token) =>
      withWeiwanKeyWrite(request, "/api/token/", (page) =>
        defaultKeyManagement.createApiToken(page, {
          name: token.name,
          expired_time: -1,
          remain_quota: 0,
          unlimited_quota: true,
          model_limits_enabled: false,
          model_limits: "",
          allow_ips: "",
          group: "",
          cross_group_retry: false,
        }),
      ),
    deleteApiToken: (request, tokenId) =>
      withWeiwanKeyWrite(request, `/api/token/${tokenId}`, (page) =>
        defaultKeyManagement.deleteApiToken(page, tokenId),
      ),
  },
  extendEditor: (editor) => ({
    ...editor,
    fields: editor.fields.filter((field) => field.fieldId === "name"),
  }),
})

const nativeKeyResources = createNewApiAccountKeyResources(
  SITE_TYPES.WEIWAN,
  weiwanKeyVariant,
)

/** Weiwan's storefront supports listing, creating, and deleting account keys. */
export const weiwanKeyResources = nativeKeyResources
