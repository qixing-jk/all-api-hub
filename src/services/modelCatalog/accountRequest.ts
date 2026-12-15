import {
  shouldDecorateAccountApiRequestWithAuthSession,
  withAccountAuthSession,
} from "~/services/accounts/accountSiteProfile/authSession"
import type { ModelPricingRequest } from "~/services/apiAdapters/contracts/modelPricing"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  createAutomaticProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_SURFACES,
} from "~/services/protectionBypass/contracts"
import type { DisplaySiteData } from "~/types"

export const MODEL_CATALOG_REQUEST_PURPOSES = {
  AccountPricing: "account-pricing",
  RuntimeCatalog: "runtime-catalog",
} as const

type ModelCatalogRequestPurpose =
  (typeof MODEL_CATALOG_REQUEST_PURPOSES)[keyof typeof MODEL_CATALOG_REQUEST_PURPOSES]

const accountPricingExecution = createAutomaticProtectionBypassExecution(
  PROTECTION_BYPASS_AUTOMATIC_FEATURES.ModelList,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
  PROTECTION_BYPASS_SURFACES.Options,
)

/** Keep key management reads under Model List policy for accounts with renewable sessions. */
export const getModelListKeyRequestOptions = (
  siteType: DisplaySiteData["siteType"],
) =>
  shouldDecorateAccountApiRequestWithAuthSession(siteType)
    ? { protectionBypassExecution: accountPricingExecution }
    : undefined

/** Preserves account authentication when requesting catalog facts or enrichment. */
export function createAccountModelPricingRequest(
  account: Pick<
    DisplaySiteData,
    | "id"
    | "siteType"
    | "baseUrl"
    | "authType"
    | "userId"
    | "token"
    | "cookieAuthSessionCookie"
  >,
  abortSignal?: AbortSignal,
  purpose: ModelCatalogRequestPurpose = MODEL_CATALOG_REQUEST_PURPOSES.AccountPricing,
): ModelPricingRequest {
  const request = bindApiTransportRequest(
    {
      protectionBypassExecution:
        purpose === MODEL_CATALOG_REQUEST_PURPOSES.AccountPricing
          ? accountPricingExecution
          : getModelListKeyRequestOptions(account.siteType)
              ?.protectionBypassExecution,
      siteType: account.siteType,
      baseUrl: account.baseUrl,
      accountId: account.id,
      abortSignal,
      auth: {
        authType: account.authType,
        userId: account.userId,
        accessToken: account.token,
        cookie: account.cookieAuthSessionCookie,
      },
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
  const sessionRequest = withAccountAuthSession(account.siteType, request)
  return sessionRequest.sub2apiAuthSession
    ? { ...sessionRequest, allowAccountCredentialRecovery: true }
    : request
}
