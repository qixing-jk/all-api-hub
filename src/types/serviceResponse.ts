import type { AccountAutoDetectRecoveryData } from "~/services/accounts/autoDetect/recovery"
import type {
  AutoDetectAnalyticsContext,
  AutoDetectError,
  AutoDetectFailureReason,
} from "~/services/accounts/utils/autoDetectUtils"
import type { ApiServiceFetchContext } from "~/services/apiTransport/type"

import type {
  AuthTypeEnum,
  CheckInConfig,
  KimiOpenPlatformAuthConfig,
  SiteAccount,
  Sub2ApiAuthConfig,
} from "./index"

/**
 * Unified service response structure
 * @template T - Type of data returned on success (optional)
 */
export interface ServiceResponse<T = void> {
  success: boolean
  message: string
  data?: T
}

/**
 * Response for account validation operations
 */
export interface AccountValidationResponse extends ServiceResponse<{
  username: string
  accessToken: string
  aimlApiAuth?: import("~/types").AimlApiAuthConfig
  userId: string
  exchangeRate: number | null
  login?: import("~/types/accountLogin").AccountLoginConfiguration
  checkIn: CheckInConfig
  siteName: string
  siteType?: string
  authType?: AuthTypeEnum
  sub2apiWebsiteSessionBound?: true
  sub2apiAuth?: Sub2ApiAuthConfig
  kimiOpenPlatformAuth?: KimiOpenPlatformAuthConfig
  fetchContext?: ApiServiceFetchContext
  autoDetectContext?: AutoDetectAnalyticsContext
}> {
  detailedError?: AutoDetectError // Keep for backwards compatibility
  autoDetectFailureReason?: AutoDetectFailureReason
  autoDetectContext?: AutoDetectAnalyticsContext
}

export type AccountAutoDetectDetectedResponse = AccountValidationResponse & {
  kind: "detected"
  recoveryData?: AccountAutoDetectRecoveryData
}

export type AccountAutoDetectResponse = AccountAutoDetectDetectedResponse

export const ACCOUNT_SAVE_CONFIRMATIONS = {
  UnverifiedMigration: "unverified-account-migration",
} as const

/** Kept in the dialog's retry action so the response exposes no stored secrets. */
export type AccountMigrationConfirmation = {
  readonly kind: typeof ACCOUNT_SAVE_CONFIRMATIONS.UnverifiedMigration
  readonly matchesSource: (current: SiteAccount) => boolean
}

/**
 * Response for account save/update operations
 */
export interface AccountSaveResponse extends ServiceResponse<void> {
  accountId?: string // Present on success
  provisioningQueued?: boolean
  feedbackLevel?: "success" | "warning"
  confirmationRequired?: AccountMigrationConfirmation
}

export type { AccountAutoDetectRecoveryData } from "~/services/accounts/autoDetect/recovery"
