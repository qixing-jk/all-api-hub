import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies } from "~/services/apiAdapters/contracts/accountKeyResource"
import { createNewApiAccountKeyResources } from "~/services/apiAdapters/newApi/keys/accountKeyResource"
import { createNewApiKeyVariant } from "~/services/apiAdapters/newApi/variantOperations/key"
import * as defaultKeyManagement from "~/services/apiService/newApiFamily/default/keyManagement"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"

/** Runs storefront writes through the authenticated site's page-origin fetch. */
const withWeiwanPageOrigin = (request: ApiServiceRequest) => ({
  ...request,
  forceTempWindow: true,
})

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
      defaultKeyManagement.createApiToken(withWeiwanPageOrigin(request), {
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
    deleteApiToken: (request, tokenId) =>
      defaultKeyManagement.deleteApiToken(
        withWeiwanPageOrigin(request),
        tokenId,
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
