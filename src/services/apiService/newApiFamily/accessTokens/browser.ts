import { RuntimeActionIds } from "~/constants/runtimeActions"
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

/** Promote a verified guard on the selected tab ahead of generic read feedback. */
async function confirmSiteProtection(tabId: number, origin: string) {
  const tab = await assertSiteTabOrigin(tabId, origin)
  const guards = await checkTempContextProtectionGuards({
    tabId,
    expectedOrigin: origin,
  })
  if (guards.verificationRequired)
    throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
  if (tab.status !== "loading") return true

  const abort = new AbortController()
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      waitForSiteTabReady(tabId, origin, abort.signal).then(() => true),
      new Promise<boolean>((resolve) => {
        timeout = setTimeout(() => resolve(false), 3000)
      }),
    ])
  } catch (error) {
    if (error instanceof ProtectionPageTimeoutError)
      throw new NewApiTokenSessionError(SESSION_ERRORS.CHALLENGE, tabId)
    return false
  } finally {
    if (timeout) clearTimeout(timeout)
    abort.abort()
  }
}

/** Runs site-bound security verification while the extension retains the token draft. */
export function createNewApiTokenInteraction(
  tabId: number,
  origin: string,
): NewApiTokenInteraction {
  return {
    confirmProtectionAfterReadInterruption() {
      return confirmSiteProtection(tabId, origin)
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
          await confirmSiteProtection(tabId, origin)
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
