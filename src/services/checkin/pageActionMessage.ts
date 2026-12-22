import type { RuntimeActionIds } from "~/constants/runtimeActions"
import type { AccountSiteType } from "~/constants/siteType"
import type { TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS } from "~/types/tempWindowFetch"
import type {
  CheckinPageActionTriggerResult,
  PageVerificationProvider,
  TurnstilePreTrigger,
} from "~/types/turnstile"

/** Request sent to the content script to prepare or trigger a native action. */
export interface TriggerCheckinPageActionRequest {
  requestId?: string
  trigger?: TurnstilePreTrigger
  allowManualVerification?: boolean
  prepareOnly?: boolean
  waitForVerificationBeforeClick?: boolean
  preparedVerificationProviders?: readonly PageVerificationProvider[]
  expectedUserId?: string
  /** Only consume the session verified for this request before final admission. */
  usePreparedIdentity?: boolean
  dispatchDeadlineAt?: number
  siteType?: AccountSiteType
  url?: string
}

export type TriggerCheckinPageActionMessage =
  TriggerCheckinPageActionRequest & {
    action: typeof RuntimeActionIds.ContentTriggerCheckinPageAction
  }

interface TriggerCheckinPageActionPreparedResponse {
  success: true
  clicked: false
  preparedVerificationProviders?: readonly PageVerificationProvider[]
}

/** Response to a final trigger, including an action that was withheld. */
export type TriggerCheckinPageActionResult =
  | (CheckinPageActionTriggerResult & { success: true })
  | { success: false; error: string; reason?: never }
  | {
      success: false
      reason: typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.DayExpired
      error?: never
    }
  | {
      success: false
      reason:
        | typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing
        | typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
      identity: { userId: string } | null
      expectedUserId: string | null
      error?: never
    }

/** Preparation can return a native action result when verification is still required. */
export type TriggerCheckinPageActionResponse =
  TriggerCheckinPageActionPreparedResponse | TriggerCheckinPageActionResult
