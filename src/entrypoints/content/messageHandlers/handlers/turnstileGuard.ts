import {
  readAssistedPageToken,
  waitForTurnstileToken,
} from "~/entrypoints/content/messageHandlers/utils/turnstileGuard"
import { waitForSignInCap } from "~/services/checkin/signInCap"
import { TURNSTILE_PRE_TRIGGER_KINDS } from "~/types/turnstile"
import type {
  TurnstilePreTrigger,
  TurnstileTokenWaitResult,
} from "~/types/turnstile"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

import { createTurnstileUserAssist } from "../utils/turnstileUserAssist"

interface WaitForTurnstileTokenRequest {
  signInCapOrigin?: string
  allowManualVerification?: boolean
  expectTurnstile?: boolean
  requestId?: string
  timeoutMs?: number
  preTrigger?: TurnstilePreTrigger
}

interface WaitForTurnstileTokenSuccessResponse extends TurnstileTokenWaitResult {
  success: true
}

interface WaitForTurnstileTokenErrorResponse {
  success: false
  error: string
}

type WaitForTurnstileTokenResponse =
  WaitForTurnstileTokenSuccessResponse | WaitForTurnstileTokenErrorResponse

/**
 * Unified logger scoped to Turnstile token waits in the content script.
 */
const logger = createLogger("TurnstileGuardHandler")

/**
 * Handle Turnstile token wait requests.
 *
 * New API can opt into its same-origin sign-in widget. timeoutMs bounds the
 * initial Turnstile wait only. Cap, automatic progress and user assistance
 * have their own budgets, so it is not an end-to-end deadline.
 */
export function handleWaitForTurnstileToken(
  request: WaitForTurnstileTokenRequest,
  sendResponse: (res: WaitForTurnstileTokenResponse) => void,
) {
  const perform = async () => {
    try {
      let assistActive = false
      const userAssist = createTurnstileUserAssist(
        request.requestId,
        (active) => {
          assistActive = active
        },
      )
      const cap =
        request.signInCapOrigin &&
        request.preTrigger?.kind === TURNSTILE_PRE_TRIGGER_KINDS.None
          ? await waitForSignInCap({
              origin: request.signInCapOrigin,
              requestId: request.requestId,
              allowManualVerification: request.allowManualVerification,
              requestAssist: userAssist.requestAssist,
              readTurnstilePageToken: () =>
                readAssistedPageToken(userAssist, false),
            })
          : undefined
      // A tokenless Cap has not sent a claim. Allow the normal Turnstile API
      // to run, without a second reminder or losing the Cap failure reason.
      const proof = cap?.token
        ? cap
        : await waitForTurnstileToken({
            requestId: request.requestId,
            timeoutMs: request.timeoutMs,
            preTrigger: request.preTrigger,
            ...(request.expectTurnstile === true
              ? { expectTurnstile: true }
              : {}),
            allowManualVerification: request.allowManualVerification,
            // The Cap widget can disappear before its reminder receives a reply.
            // Check at presentation time so a rejected reminder remains retryable.
            userAssist: cap
              ? {
                  ...userAssist,
                  requestAssist: () =>
                    assistActive ? false : userAssist.requestAssist(),
                }
              : userAssist,
          })
      const result =
        cap && !cap.token
          ? proof.token
            ? { ...proof, afterSignInCap: true }
            : cap
          : proof

      logger.debug("Turnstile token wait completed", {
        requestId: request.requestId ?? null,
        status: result.status,
        hasTurnstile: result.detection.hasTurnstile,
        score: result.detection.score,
        reasons: result.detection.reasons,
      })

      sendResponse({ success: true, ...result })
    } catch (error) {
      logger.warn("Turnstile token wait failed", {
        requestId: request.requestId ?? null,
        error: getErrorMessage(error),
      })
      sendResponse({ success: false, error: getErrorMessage(error) })
    }
  }

  void perform()
  return true
}
