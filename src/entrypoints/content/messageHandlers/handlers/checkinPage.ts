import { isAccountSiteType } from "~/constants/siteType"
import { TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS } from "~/constants/turnstile"
import {
  consumePreparedBrowserIdentity,
  verifyAccountBrowserIdentity,
} from "~/services/accountBrowserSession/identityVerification"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import type { NativeCheckInPageProbe } from "~/services/checkin/discovery/nativePageDiscovery"
import {
  CHECKIN_ACTION_TARGET_READINESS,
  inspectCheckinPage,
  resolveCheckinPageActionTarget,
  triggerCheckinPageAction,
  waitForCheckinPageActionTarget,
} from "~/services/checkin/pageAction"
import type {
  TriggerCheckinPageActionRequest,
  TriggerCheckinPageActionResponse,
} from "~/services/checkin/pageActionMessage"
import {
  capturePageVerificationBaseline,
  inspectPageVerification,
  waitForPageVerification,
} from "~/services/checkin/pageVerification"
import { detectTurnstileWidget } from "~/services/checkin/turnstile/dom"
import { TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS } from "~/types/tempWindowFetch"
import {
  CHECKIN_PAGE_ACTION_REASONS,
  CHECKIN_PAGE_ACTION_STATUSES,
  PAGE_VERIFICATION_PROVIDERS,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
  TURNSTILE_TOKEN_WAIT_STATUSES,
  type PageVerificationResult,
  type TurnstilePreTrigger,
} from "~/types/turnstile"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import { waitForTurnstileToken } from "../utils/turnstileGuard"
import { createTurnstileUserAssist } from "../utils/turnstileUserAssist"

const HYDRATION_WAIT_MS = 1_500
const HYDRATION_POLL_INTERVAL_MS = 100

const logger = createLogger("CheckinPageHandler")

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
      if (
        !request.usePreparedIdentity &&
        request.trigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector
      ) {
        await waitForCheckinPageActionTarget(
          request.trigger,
          request.waitForVerificationBeforeClick
            ? CHECKIN_ACTION_TARGET_READINESS.Verification
            : CHECKIN_ACTION_TARGET_READINESS.Actionable,
        )
      }
      const assist = createTurnstileUserAssist(request.requestId, undefined, {
        statusOnly: true,
      })
      const verificationRequired = (verification: PageVerificationResult) =>
        sendResponse({
          success: true,
          clicked: false,
          status: CHECKIN_PAGE_ACTION_STATUSES.Error,
          reason: CHECKIN_PAGE_ACTION_REASONS.VerificationRequired,
          detection: detectTurnstileWidget(),
          verification,
        })
      const resolveVerificationScope = () => {
        const target = resolveCheckinPageActionTarget(
          request.trigger ?? {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
          },
          CHECKIN_ACTION_TARGET_READINESS.Verification,
        )
        return (
          target?.closest("form, section, main, dialog, [role=dialog]") ??
          target?.parentElement ??
          undefined
        )
      }
      let preparedVerificationProviders = request.preparedVerificationProviders
      if (request.waitForVerificationBeforeClick) {
        const verification = await waitForPageVerification({
          requestId: request.requestId,
          allowManualVerification: request.allowManualVerification,
          requestAssist: assist.requestAssist,
          resolveScope: resolveVerificationScope,
        })
        if (verification.status === PAGE_VERIFICATION_STATUSES.Required) {
          verificationRequired(verification)
          return
        }
        const inspection = inspectPageVerification(resolveVerificationScope)
        if ("pending" in inspection) {
          verificationRequired(inspection.pending)
          return
        }
        preparedVerificationProviders = inspection.completedProviders
        // A Turnstile widget rendered in a closed shadow root exposes only its
        // API script to the DOM. Wait for the page's own widget token through
        // the official page API; the page keeps the token and submits itself.
        const detection = detectTurnstileWidget()
        if (
          verification.status === PAGE_VERIFICATION_STATUSES.NotPresent &&
          detection.hasTurnstile &&
          detection.reasons.every((reason) => reason === "turnstile-script")
        ) {
          const turnstile = await waitForTurnstileToken({
            requestId: request.requestId,
            timeoutMs: TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
            preTrigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.None },
            allowManualVerification: request.allowManualVerification,
            expectTurnstile: true,
            userAssist: assist,
          })
          if (
            turnstile.status !== TURNSTILE_TOKEN_WAIT_STATUSES.TokenObtained
          ) {
            verificationRequired({
              status: PAGE_VERIFICATION_STATUSES.Required,
              provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
            })
            return
          }
          // The site enables its native control only after its widget callback.
          if (
            request.trigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector
          ) {
            await waitForCheckinPageActionTarget(
              request.trigger,
              CHECKIN_ACTION_TARGET_READINESS.Actionable,
            )
          }
        }
      }
      if (request.prepareOnly === true) {
        sendResponse({
          success: true,
          clicked: false,
          ...(preparedVerificationProviders
            ? { preparedVerificationProviders }
            : {}),
        })
        return
      }
      if (
        request.usePreparedIdentity ||
        request.expectedUserId !== undefined ||
        request.siteType !== undefined
      ) {
        const expectedUserId = normalizeAccountIdentity(request.expectedUserId)
        let userId: string | null = null
        if (expectedUserId && isAccountSiteType(request.siteType)) {
          userId = request.usePreparedIdentity
            ? consumePreparedBrowserIdentity(
                request.siteType,
                request.requestId,
              )
            : await verifyAccountBrowserIdentity({
                siteType: request.siteType,
                url: request.url,
                fresh: true,
              })
        }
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
      if (preparedVerificationProviders) {
        const inspection = inspectPageVerification(
          resolveVerificationScope,
          preparedVerificationProviders,
        )
        if ("pending" in inspection) {
          verificationRequired(inspection.pending)
          return
        }
      }
      const baseline = capturePageVerificationBaseline()
      // A queued message can reach the page after the admitted site day ends.
      if (
        request.dispatchDeadlineAt !== undefined &&
        Date.now() >= request.dispatchDeadlineAt
      ) {
        sendResponse({
          success: false,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.DayExpired,
        })
        return
      }
      const result = triggerCheckinPageAction({
        requestId: request.requestId,
        trigger: request.trigger,
      })

      // A closed-shadow widget has no DOM response to inspect. Its native
      // button can become disabled again during the final identity read.
      if (
        result.reason === CHECKIN_PAGE_ACTION_REASONS.NoTarget &&
        preparedVerificationProviders?.length === 0 &&
        result.detection.hasTurnstile &&
        result.detection.reasons.every(
          (reason) => reason === "turnstile-script",
        ) &&
        request.trigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector &&
        resolveCheckinPageActionTarget(
          request.trigger,
          CHECKIN_ACTION_TARGET_READINESS.Verification,
        )?.matches(":disabled, [aria-disabled=true]")
      ) {
        verificationRequired({
          status: PAGE_VERIFICATION_STATUSES.Required,
          provider: PAGE_VERIFICATION_PROVIDERS.Turnstile,
        })
        return
      }

      logger.debug("Check-in page action trigger completed", {
        requestId: request.requestId ?? null,
        status: result.status,
        reason: result.reason,
        clicked: result.clicked,
      })

      const verification = result.clicked
        ? await waitForPageVerification({
            requestId: request.requestId,
            baseline,
            allowManualVerification: request.allowManualVerification,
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
