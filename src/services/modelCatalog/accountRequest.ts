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

const accountPricingExecution = createAutomaticProtectionBypassExecution(
  PROTECTION_BYPASS_AUTOMATIC_FEATURES.ModelList,
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.UiLifecycle,
  PROTECTION_BYPASS_SURFACES.Options,
)

/** Preserves account authentication when requesting catalog facts or enrichment. */
export function createAccountModelPricingRequest(
  account: Pick<
    DisplaySiteData,
    | "id"
    | "baseUrl"
    | "authType"
    | "userId"
    | "token"
    | "cookieAuthSessionCookie"
  >,
  abortSignal?: AbortSignal,
  purpose: "account-pricing" | "runtime-catalog" = "account-pricing",
): ModelPricingRequest {
  return bindApiTransportRequest(
    {
      protectionBypassExecution:
        purpose === "account-pricing" ? accountPricingExecution : undefined,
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
}
