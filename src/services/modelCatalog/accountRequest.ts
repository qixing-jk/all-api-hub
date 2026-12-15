import { bindSavedAccountRequest } from "~/services/accounts/accountSiteProfile/authSession"
import type { ModelPricingRequest } from "~/services/apiAdapters/contracts/modelPricing"
import {
  createAutomaticProtectionBypassExecution,
  PROTECTION_BYPASS_AUTOMATIC_FEATURES,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_SURFACES,
} from "~/services/protectionBypass/contracts"
import type { DisplaySiteData } from "~/types"

export const modelListReadExecution = createAutomaticProtectionBypassExecution(
  PROTECTION_BYPASS_AUTOMATIC_FEATURES.ModelList,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
  PROTECTION_BYPASS_SURFACES.Options,
)

export type AccountModelPricingSource = Pick<
  DisplaySiteData,
  | "id"
  | "siteType"
  | "baseUrl"
  | "authType"
  | "userId"
  | "token"
  | "cookieAuthSessionCookie"
>

/** Preserves account authentication when requesting catalog facts or enrichment. */
export function createAccountModelPricingRequest(
  account: AccountModelPricingSource,
  abortSignal?: AbortSignal,
): ModelPricingRequest {
  return bindSavedAccountRequest(
    {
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
    modelListReadExecution,
  )
}
