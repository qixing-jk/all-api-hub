import type {
  ApiServiceAccountRequest,
  RefreshAccountResult,
} from "~/services/accounts/accountDataModel"
import type {
  ApiServiceRequest,
  ApiTransportRecovery,
} from "~/services/apiTransport/type"

export type AccountRefreshSupportRequest = Pick<
  ApiServiceRequest,
  | "baseUrl"
  | "auth"
  | "accountId"
  | "cookieAuthSessionCookie"
  | "tempWindowRequestSource"
> &
  ApiTransportRecovery

export type AccountRefreshRequest = ApiServiceAccountRequest

/** The same plans drive the offline inventory and the refresh factories. */
const browserRead = { source: "browser", followUp: "checkInStatus" } as const

export const SAVED_READ_PLANS = {
  // The adapter owns session acquisition and rotation. A failed read has no alternate source.
  CurrentCookie: {
    authType: "cookie",
    source: "current",
    followUp: "checkInStatus",
    lifetime: "operation",
  },
  Cookie: { authType: "cookie", ...browserRead, lifetime: "operation" },
  AccessToken: {
    authType: "access_token",
    ...browserRead,
    lifetime: "onRefreshSuccess",
  },
} as const

export type SavedReadPlan =
  (typeof SAVED_READ_PLANS)[keyof typeof SAVED_READ_PLANS]

export type AccountRefreshCapability = {
  fetchCheckInSupport?(
    request: AccountRefreshSupportRequest,
  ): Promise<boolean | undefined>
  refreshAccount: {
    (
      request: AccountRefreshRequest,
      isCurrent?: () => Promise<boolean>,
    ): Promise<RefreshAccountResult>
    readonly savedRead?: SavedReadPlan
  }
}
