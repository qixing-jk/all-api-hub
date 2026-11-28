import { isAccountSiteType, type AccountSiteType } from "~/constants/siteType"
import { verifyAccountBrowserIdentity } from "~/services/accountBrowserSession/identityVerification"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import type { NativeCheckInPageProbe } from "~/services/checkin/discovery/nativePageDiscovery"
import {
  inspectCheckinPage,
  resolveCheckinPageActionTarget,
  triggerCheckinPageAction,
  waitForCheckinPageActionTarget,
} from "~/services/checkin/pageAction"
import {
  capturePageVerificationWidgets,
  getPendingPageVerification,
  waitForPageVerification,
} from "~/services/checkin/pageVerification"
import { detectTurnstileWidget } from "~/services/checkin/turnstile/dom"
import { TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS } from "~/types/tempWindowFetch"
import {
  CHECKIN_PAGE_ACTION_REASONS,
  CHECKIN_PAGE_ACTION_STATUSES,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
  type CheckinPageActionTriggerResult,
  type TurnstilePreTrigger,
} from "~/types/turnstile"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import { createTurnstileUserAssist } from "../utils/turnstileUserAssist"

const HYDRATION_WAIT_MS = 1_500
const HYDRATION_POLL_INTERVAL_MS = 100

const logger = createLogger("CheckinPageHandler")

interface TriggerCheckinPageActionRequest {
  requestId?: string
  trigger?: TurnstilePreTrigger
  prepareOnly?: boolean
  waitForVerificationBeforeClick?: boolean
  requireVerificationComplete?: boolean
  expectedUserId?: string
  siteType?: AccountSiteType
  url?: string
}

interface TriggerCheckinPageActionSuccessResponse extends CheckinPageActionTriggerResult {
  success: true
}

interface TriggerCheckinPageActionErrorResponse {
  success: false
  error: string
}

interface TriggerCheckinPageActionPreparedResponse {
  success: true
  clicked: false
}

interface TriggerCheckinPageActionIdentityErrorResponse {
  success: false
  reason:
    | typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing
    | typeof TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
  identity: { userId: string } | null
  expectedUserId: string | null
}

type TriggerCheckinPageActionResponse =
  | TriggerCheckinPageActionSuccessResponse
  | TriggerCheckinPageActionErrorResponse
  | TriggerCheckinPageActionPreparedResponse
  | TriggerCheckinPageActionIdentityErrorResponse

/**
 * Handle native page check-in action trigger requests.
 *
 * Clicks the page action and observes any verification it opens. Server-side
 * status readback remains the caller's responsibility.
 */
export function handleTriggerCheckinPageAction(
  request: TriggerCheckinPageActionRequest,
  sendResponse: (res: TriggerCheckinPageActionResponse) => void,
) {
  const perform = async () => {
    try {
      if (request.trigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector) {
        await waitForCheckinPageActionTarget(request.trigger)
      }
      const assist = createTurnstileUserAssist(request.requestId)
      const resolveInlineScope = () =>
        resolveCheckinPageActionTarget(
          request.trigger ?? {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          },
        )?.closest("section, form, main") ?? undefined
      if (request.waitForVerificationBeforeClick) {
        const verification = await waitForPageVerification({
          requestId: request.requestId,
          requestAssist: assist.requestAssist,
          resolveInlineScope,
        })
        if (verification.status === PAGE_VERIFICATION_STATUSES.Required) {
          sendResponse({
            success: true,
            clicked: false,
            status: CHECKIN_PAGE_ACTION_STATUSES.Error,
            reason: CHECKIN_PAGE_ACTION_REASONS.VerificationRequired,
            detection: detectTurnstileWidget(),
            verification,
          })
          return
        }
      }
      if (request.prepareOnly === true) {
        sendResponse({ success: true, clicked: false })
        return
      }
      if (
        request.expectedUserId !== undefined ||
        request.siteType !== undefined
      ) {
        const expectedUserId = normalizeAccountIdentity(request.expectedUserId)
        const userId =
          expectedUserId && isAccountSiteType(request.siteType)
            ? await verifyAccountBrowserIdentity({
                siteType: request.siteType,
                url: request.url,
                fresh: true,
              })
            : null
        if (!userId || userId !== expectedUserId) {
          sendResponse({
            success: false,
            reason: userId
              ? TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
              : TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
            identity: userId ? { userId } : null,
            expectedUserId,
          })
          return
        }
      }
      // Do not await again after this point: identity and verification must both
      // remain current when the native mutation is dispatched.
      if (
        request.waitForVerificationBeforeClick ||
        request.requireVerificationComplete
      ) {
        const verification = getPendingPageVerification(resolveInlineScope)
        if (verification) {
          sendResponse({
            success: true,
            clicked: false,
            status: CHECKIN_PAGE_ACTION_STATUSES.Error,
            reason: CHECKIN_PAGE_ACTION_REASONS.VerificationRequired,
            detection: detectTurnstileWidget(),
            verification,
          })
          return
        }
      }
      const existingWidgets = capturePageVerificationWidgets()
      const result = triggerCheckinPageAction({
        requestId: request.requestId,
        trigger: request.trigger,
      })

      logger.debug("Check-in page action trigger completed", {
        requestId: request.requestId ?? null,
        status: result.status,
        reason: result.reason,
        clicked: result.clicked,
      })

      const verification = result.clicked
        ? await waitForPageVerification({
            requestId: request.requestId,
            existingWidgets,
            requestAssist: assist.requestAssist,
          })
        : undefined
      sendResponse({
        success: true,
        ...result,
        ...(verification ? { verification } : {}),
      })
    } catch (error) {
      logger.warn("Check-in page action trigger failed", {
        requestId: request.requestId ?? null,
        error: getErrorMessage(error),
      })
      sendResponse({ success: false, error: getErrorMessage(error) })
    }
  }
  void perform()

  return true
}

/** Dedicated read-only action: older content scripts must not interpret it as a click. */
export function handleInspectCheckinPage(
  request: {
    trigger?: TurnstilePreTrigger
    acceptVerificationWidget?: boolean
  },
  sendResponse: (response: NativeCheckInPageProbe) => void,
) {
  void (async () => {
    try {
      if (request.trigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector)
        await waitForCheckinPageActionTarget(request.trigger)
      const observe = () =>
        inspectCheckinPage(
          request.trigger ?? {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          },
          request.acceptVerificationWidget === true,
        )
      // Document readiness precedes SPA hydration. Give the default action a
      // short bounded chance to render before considering alternative pages.
      const deadline = Date.now() + HYDRATION_WAIT_MS
      let probe = observe()
      while (
        !probe.hasTarget &&
        !probe.hasAmbiguousTarget &&
        Date.now() < deadline
      ) {
        await new Promise((resolve) =>
          setTimeout(
            resolve,
            Math.min(HYDRATION_POLL_INTERVAL_MS, deadline - Date.now()),
          ),
        )
        probe = observe()
      }
      sendResponse(probe)
    } catch {
      sendResponse({ success: false, hasTarget: false, candidates: [] })
    }
  })()
  return true
}
