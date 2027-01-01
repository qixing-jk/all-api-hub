import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  composeAbortSignals,
  isTimeoutError,
  runAbortableTask,
} from "~/services/apiTransport/abortableTask"
import { API_OPERATION_SEMANTICS } from "~/services/apiTransport/type"
import {
  assertSiteTabOrigin,
  waitForSiteTabReady,
} from "~/services/browsingContext/siteTabRecovery"
import {
  checkTempContextProtectionGuards,
  ProtectionPageTimeoutError,
} from "~/services/browsingContext/tempPage/tempContextProtectionGuards"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"
import { focusTab } from "~/utils/browser/tabs"

import type { NewApiTokenInteraction, NewApiTokenProof } from "./creation"
import {
  NEW_API_TOKEN_ENDPOINTS as ENDPOINTS,
  NEW_API_TOKEN_VERIFICATION_METHODS as METHODS,
  NEW_API_TOKEN_VERIFICATION_ERRORS as VERIFICATION_ERRORS,
} from "./protocol"
import {
  isTokenSessionReadInterruption,
  NewApiTokenSessionError,
  NEW_API_TOKEN_SESSION_ERRORS as SESSION_ERRORS,
} from "./sessionError"
import { tokenSessionRequest } from "./sessionRequest"
import { siteChallengeError } from "./siteChallenge"

/** Promote a verified guard on the selected tab ahead of generic read feedback. */
async function confirmSiteProtection(
  tabId: number,
  origin: string,
  callerSignal?: AbortSignal,
) {
  const cleanup = new AbortController()
  let dispose = () => {}
  try {
    return await runAbortableTask(
      async (deadlineSignal) => {
        const composed = composeAbortSignals([deadlineSignal, cleanup.signal])
        dispose = composed.dispose
        const signal = composed.signal
        const check = async () => {
          signal?.throwIfAborted()
          const tab = await assertSiteTabOrigin(tabId, origin)
          const guards = await checkTempContextProtectionGuards({
            tabId,
            expectedOrigin: origin,
            abortSignal: signal,
          })
          signal?.throwIfAborted()
          if (guards.verificationRequired)
            throw await siteChallengeError(
              tabId,
              origin,
              guards.verificationMatchesOrigin === true,
            )
          const current = await assertSiteTabOrigin(tabId, origin)
          // A load observed on either side of the guard still needs readiness.
          return {
            ...current,
            status: tab.status === "loading" ? "loading" : current.status,
          }
        }
        const tab = await check()
        if (tab.status !== "loading") return true
        const ready = waitForSiteTabReady(tabId, origin, signal).then(
          async () => {
            await check()
            return true
          },
          async (error: unknown) => {
            if (error instanceof ProtectionPageTimeoutError)
              throw await siteChallengeError(
                tabId,
                origin,
                error.verificationMatchesOrigin,
              )
            throw error
          },
        )
        const protection = (async (): Promise<never> => {
          while (true) {
            let timer: ReturnType<typeof setTimeout> | undefined
            try {
              await runAbortableTask(
                () =>
                  new Promise<void>((resolve) => {
                    timer = setTimeout(resolve, 100)
                  }),
                { signals: [signal] },
              )
            } finally {
              clearTimeout(timer)
            }
            await check()
          }
        })()
        return Promise.race([ready, protection])
      },
      { timeoutMs: 3000, signals: [callerSignal] },
    )
  } catch (error) {
    callerSignal?.throwIfAborted()
    if (isTimeoutError(error)) return false
    throw error
  } finally {
    cleanup.abort()
    dispose()
  }
}

/** Runs site-bound security verification while the extension retains the token draft. */
export function createNewApiTokenInteraction(
  tabId: number,
  origin: string,
): NewApiTokenInteraction {
  return {
    confirmProtectionAfterReadInterruption(signal) {
      return confirmSiteProtection(tabId, origin, signal)
    },
    async prepareOAuth(request) {
      await assertSiteTabOrigin(tabId, origin)
      try {
        return await tokenSessionRequest<Record<string, unknown>>(request, {
          endpoint: ENDPOINTS.STATUS,
          operationSemantics: API_OPERATION_SEMANTICS.Read,
        })
      } catch (error) {
        if (isTokenSessionReadInterruption(error)) {
          await confirmSiteProtection(tabId, origin, request.abortSignal)
          throw new NewApiTokenSessionError(SESSION_ERRORS.UNAVAILABLE, tabId)
        }
        throw error
      }
    },
    async verify(input, operation, request, oauth) {
      await assertSiteTabOrigin(tabId, origin)
      if (input.method === METHODS.OAUTH) {
        const { verifyNewApiTokenOAuth } = await import("./oauthBrowser")
        return verifyNewApiTokenOAuth(
          tabId,
          origin,
          input.provider,
          operation,
          request,
          oauth,
        )
      }
      const challenge = await tokenSessionRequest<{
        flow_token: string
        options: unknown
      }>(request, {
        endpoint: ENDPOINTS.PASSKEY_BEGIN,
        operationSemantics: API_OPERATION_SEMANTICS.Mutation,
        options: {
          method: "POST",
          body: JSON.stringify({
            ...operation,
            ...(input.rpId ? { rp_id: input.rpId } : {}),
          }),
        },
      })
      if (!challenge.flow_token || !challenge.options)
        throw new Error("PASSKEY_CHALLENGE_INVALID")
      const tab = await assertSiteTabOrigin(tabId, origin)
      await focusTab(tab)
      const requestId = crypto.randomUUID()
      const assertion = await sendTabMessageWithRetry<{
        success: boolean
        data: unknown
      }>(
        tabId,
        {
          action: RuntimeActionIds.ContentNewApiTokenPasskey,
          expectedOrigin: origin,
          requestId,
          options: challenge.options,
        },
        { maxAttempts: 1, frameId: 0, abortSignal: request.abortSignal },
      ).finally(async () => {
        await sendTabMessageWithRetry(
          tabId,
          {
            action: RuntimeActionIds.ContentCancelNewApiTokenPasskey,
            expectedOrigin: origin,
            requestId,
          },
          { maxAttempts: 1, frameId: 0 },
        ).catch(() => undefined)
      })
      if (!assertion?.success) throw new Error("PASSKEY_VERIFICATION_FAILED")
      if (assertion.data === null)
        throw new Error(VERIFICATION_ERRORS.PASSKEY_CANCELLED)
      await assertSiteTabOrigin(tabId, origin)
      return tokenSessionRequest<NewApiTokenProof>(request, {
        endpoint: ENDPOINTS.PASSKEY_FINISH,
        operationSemantics: API_OPERATION_SEMANTICS.Mutation,
        options: {
          method: "POST",
          body: JSON.stringify({
            flow_token: challenge.flow_token,
            credential: assertion.data,
          }),
        },
      })
    },
  }
}
