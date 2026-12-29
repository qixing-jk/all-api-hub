import { RuntimeActionIds } from "~/constants/runtimeActions"
import { isAccountSiteType } from "~/constants/siteType"
import { createRepairAdmission } from "~/services/accounts/accountKeyAutoProvisioning/repairGuard"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { savedReadFingerprint } from "~/services/accounts/identity/accountIdentity"
import { dispatchFirefoxCookieRequest } from "~/services/apiTransport/firefoxCookieSession"
import {
  applyLocalRemoteFetchResultEvidence,
  inspectRemoteFetchLifecycleEvidence,
} from "~/services/apiTransport/remoteLifecycle"
import {
  discoverNativeCheckInPage,
  type NativeCheckInPageProbe,
} from "~/services/checkin/discovery/nativePageDiscovery"
import { scanNativeCheckInPageSources } from "~/services/checkin/discovery/nativePageScan"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_RESULTS,
} from "~/services/productAnalytics/contracts"
import { TEMP_CONTEXT_TASK_KINDS } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import {
  TEMP_WINDOW_RESPONSE_TYPES,
  TEMP_WINDOW_TURNSTILE_STATUSES,
  type TempWindowFetch,
  type TempWindowFetchParams,
  type TempWindowTurnstileFetch,
  type TempWindowTurnstileMeta,
} from "~/types/tempWindowFetch"
import {
  isSignInProofProvider,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import { removeTempWindowCookieRule } from "~/utils/browser/dnrCookieInjector"
import { normalizeRequestInitForMessage } from "~/utils/browser/requestInitMessage"
import { isAllowedIncognitoAccess } from "~/utils/browser/runtime"
import {
  isMessageReceiverUnavailableError,
  sendTabMessageWithRetry,
  type SendTabMessageRetryOptions,
} from "~/utils/browser/runtimeMessages"
import { resolveAuthTypeEnum } from "~/utils/core/authType"
import { safeRandomUUID } from "~/utils/core/identifier"
import { sanitizeUrlForLog } from "~/utils/core/sanitizeUrlForLog"
import { t } from "~/utils/i18n/core"

import { dispatchBoundCheckIn } from "./boundCheckIn"
import {
  type AuthorizeTempContextAtAcquire,
  type TaskParams,
  type TempContextTaskLocalHooks,
} from "./contracts"
import { logTempWindow, normalizeOrigin } from "./diagnostics"
import {
  getTempWindowAnalyticsResult,
  getTempWindowErrorCategory,
  reportAuthorizedTempContextOutcome,
  TEMP_WINDOW_ANALYTICS_FAILURE_REASONS,
  TEMP_WINDOW_FETCH_NO_RESPONSE_ERROR,
  toTempWindowFailureResponse,
  trackTempWindowFetchCompleted,
  TURNSTILE_TOKEN_UNAVAILABLE_ERROR,
} from "./failures"
import { releaseFetchContext } from "./releaseFetchContext"
import { tempWindowBackgroundRuntime } from "./runtime"
import { applyTurnstileTokenToRequest } from "./turnstileReplay"

const undispatchedLifecycle = () => ({
  upstreamRequestDispatched: false,
  upstreamResponseReceived: false,
})

/** Observe the tab result before Firefox cookie checks or a closed caller can discard it. */
async function observeRepairDelivery(
  delivery: Promise<TempWindowFetch | undefined>,
  onNotSent: () => Promise<void>,
) {
  let response: TempWindowFetch | undefined
  try {
    response = await delivery
  } catch (error) {
    // Only an absent receiver proves that none of the attempts reached a tab.
    if (isMessageReceiverUnavailableError(error)) await onNotSent()
    throw error
  }
  if (
    response?.success === false &&
    inspectRemoteFetchLifecycleEvidence(response).affirmativePreDispatch
  )
    await onNotSent()
  return response
}

/** Keep a Firefox override private to the exact tab request, including verification replays. */
function dispatchPreparedFetch(
  prepared: Awaited<
    ReturnType<typeof tempWindowBackgroundRuntime.prepareFetchOptions>
  >,
  tabId: number,
  message: Pick<
    TempWindowFetchParams,
    | "fetchUrl"
    | "originUrl"
    | "requestId"
    | "responseType"
    | "siteType"
    | "scriptChallengeRead"
  >,
  deliveryOptions?: Pick<SendTabMessageRetryOptions, "beforeSend" | "withSend">,
  onRepairNotSent?: () => Promise<void>,
) {
  const { effectiveFetchOptions, firefoxCookie } = prepared
  const { originUrl, fetchUrl, requestId, responseType } = message
  const dispatch = (options: RequestInit) => {
    const delivery = sendTabMessageWithRetry<TempWindowFetch | undefined>(
      tabId,
      {
        action: RuntimeActionIds.ContentPerformTempWindowFetch,
        ...(firefoxCookie ? { privateFirefoxCookie: true } : {}),
        ...("siteType" in message ? { siteType: message.siteType } : {}),
        ...(message.scriptChallengeRead ? { scriptChallengeRead: true } : {}),
        requestId,
        expectedOrigin: normalizeOrigin(originUrl),
        fetchUrl,
        fetchOptions: normalizeRequestInitForMessage(options),
        responseType,
      },
      ...(deliveryOptions ? ([deliveryOptions] as const) : []),
    )
    return onRepairNotSent
      ? observeRepairDelivery(delivery, onRepairNotSent)
      : delivery
  }
  if (!firefoxCookie) return dispatch(effectiveFetchOptions)
  return dispatchFirefoxCookieRequest(
    new URL(fetchUrl),
    new Headers(effectiveFetchOptions.headers),
    firefoxCookie.cookie,
    (headers) => dispatch({ ...effectiveFetchOptions, headers }),
    { tabId, method: firefoxCookie.method },
  )
}

/**
 * 在临时上下文中执行跨域 fetch 请求，用于绕过需要真实浏览器环境的接口访问。
 */
export async function executeTempWindowFetch(
  request: TaskParams<
    | typeof TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch
    | typeof TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch
    | typeof TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch
    | typeof TEMP_CONTEXT_TASK_KINDS.OctopusApiFetch
  >,
  suppressMinimize: boolean,
  sendResponse: (response?: any) => void,
  authorizeAtAcquire?: AuthorizeTempContextAtAcquire,
  executionOptions: {
    contextPageUrl?: string
    beforeDispatch?: () => Promise<void>
  } = {},
) {
  const {
    originUrl,
    fetchUrl,
    fetchOptions,
    responseType = TEMP_WINDOW_RESPONSE_TYPES.Json,
    requestId,
  } = request
  const accountId = "accountId" in request ? request.accountId : undefined
  const authType = "authType" in request ? request.authType : undefined
  const cookieAuthSessionCookie =
    "cookieAuthSessionCookie" in request
      ? request.cookieAuthSessionCookie
      : undefined
  const useIncognito =
    "useIncognito" in request ? request.useIncognito : undefined
  const cookieStoreId =
    "cookieStoreId" in request ? request.cookieStoreId : undefined
  if (!originUrl || !fetchUrl) {
    const error = t("messages:background.invalidFetchRequest")
    sendResponse({
      success: false,
      error,
    })
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowFetch,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: getTempWindowErrorCategory({
        reason: TEMP_WINDOW_ANALYTICS_FAILURE_REASONS.InvalidFetchRequest,
      }),
    })
    return
  }

  const tempRequestId = requestId || safeRandomUUID(`temp-fetch-${fetchUrl}`)

  logTempWindow("tempWindowFetchStart", {
    requestId: tempRequestId,
    origin: originUrl ? normalizeOrigin(originUrl) : null,
    fetchUrl: fetchUrl ? sanitizeUrlForLog(fetchUrl) : null,
    responseType,
  })

  const ruleIds = new Set<number>()

  const rawOptions = (fetchOptions ?? {}) as RequestInit

  const resolvedAuthType = resolveAuthTypeEnum(authType)
  const fingerprint =
    "savedReadFingerprint" in request ? request.savedReadFingerprint : undefined
  const repair =
    "repairFingerprint" in request && request.repairFingerprint !== undefined
      ? createRepairAdmission(
          accountId,
          requestId,
          request.repairFingerprint,
          request.repairRequirementKey,
        )
      : undefined
  let superseded = false
  let repairNotSent = false
  const beforeSend =
    fingerprint === undefined && repair === undefined
      ? executionOptions.beforeDispatch
      : async () => {
          await executionOptions.beforeDispatch?.()
          if (repair !== undefined) {
            if (await repair.admit()) return
            superseded = true
            throw new Error("Account key repair superseded")
          }
          const current =
            accountId && (await accountQueries.getAccountById(accountId))
          if (
            !current ||
            !requestId ||
            (await savedReadFingerprint(current, requestId)) !== fingerprint
          ) {
            superseded = true
            throw new Error("Saved read superseded")
          }
        }

  try {
    if (useIncognito) {
      const allowed = await isAllowedIncognitoAccess()
      if (allowed === false) {
        const error = t("messages:background.incognitoAccessRequired")
        reportAuthorizedTempContextOutcome(authorizeAtAcquire, {
          kind: "unavailable",
          reason: "incognito_access_required",
        })
        sendResponse({
          success: false,
          error,
        })
        trackTempWindowFetchCompleted({
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowFetch,
          result: PRODUCT_ANALYTICS_RESULTS.Failure,
          errorCategory: getTempWindowErrorCategory({
            reason:
              TEMP_WINDOW_ANALYTICS_FAILURE_REASONS.IncognitoAccessRequired,
          }),
        })
        return
      }
    }

    const contextPageUrl = executionOptions.contextPageUrl ?? originUrl
    const scopedCookieFetch =
      resolvedAuthType === AuthTypeEnum.Cookie &&
      "tempContextTaskKind" in request &&
      (request.tempContextTaskKind ===
        TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch ||
        request.tempContextTaskKind ===
          TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch)
    const context = await tempWindowBackgroundRuntime.acquire(
      contextPageUrl,
      tempRequestId,
      suppressMinimize,
      {
        incognito: Boolean(useIncognito),
        // The challenge document itself must load in the original store.
        ...((resolvedAuthType === AuthTypeEnum.AccessToken ||
          scopedCookieFetch) &&
        cookieStoreId
          ? { cookieStoreId }
          : {}),
      },
      authorizeAtAcquire,
    )
    const { tabId } = context

    if (executionOptions.contextPageUrl) {
      await context.navigate(contextPageUrl, {
        requestId: tempRequestId,
        origin: normalizeOrigin(originUrl),
      })
      const contextTab = await context.inspect()
      if (
        !contextTab?.url ||
        normalizeOrigin(contextTab.url) !== normalizeOrigin(originUrl)
      ) {
        throw new Error(
          "Temporary context redirected outside the requested origin",
        )
      }
    }

    const scriptChallengeRead =
      "scriptChallengeRead" in request &&
      request.scriptChallengeRead === true &&
      resolvedAuthType === AuthTypeEnum.AccessToken &&
      rawOptions.credentials === "omit" &&
      !cookieStoreId &&
      !useIncognito &&
      normalizeOrigin(originUrl) === normalizeOrigin(fetchUrl)
    const prepared = await tempWindowBackgroundRuntime.prepareFetchOptions({
      tabId,
      originUrl,
      useIncognito,
      siteType: "siteType" in request ? request.siteType : undefined,
      url: fetchUrl,
      rawOptions,
      resolvedAuthType,
      accountId,
      cookieAuthSessionCookie,
      cookieStoreId,
      scriptChallengeRead,
    })
    for (const ruleId of prepared.ruleIds) {
      ruleIds.add(ruleId)
    }
    const response = await dispatchPreparedFetch(
      prepared,
      tabId,
      {
        ...("siteType" in request ? { siteType: request.siteType } : {}),
        scriptChallengeRead,
        requestId: tempRequestId,
        originUrl,
        fetchUrl,
        responseType,
      },
      beforeSend ? { beforeSend } : undefined,
      repair
        ? async () => {
            repairNotSent = true
            await repair.release()
          }
        : undefined,
    )

    if (!response) {
      throw new Error(TEMP_WINDOW_FETCH_NO_RESPONSE_ERROR)
    }

    applyLocalRemoteFetchResultEvidence(tempRequestId, response)
    sendResponse(response)
    const result = getTempWindowAnalyticsResult(response)
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowFetch,
      result,
      ...(result === PRODUCT_ANALYTICS_RESULTS.Failure
        ? {
            errorCategory: getTempWindowErrorCategory({
              code: response.code,
              status: response.status,
            }),
          }
        : {}),
    })
  } catch (error) {
    if (superseded) {
      sendResponse(
        repair === undefined
          ? { success: false, savedReadSuperseded: true }
          : {
              success: false,
              transportLifecycle: undispatchedLifecycle(),
            },
      )
      return
    }
    const failure = toTempWindowFailureResponse(error)

    logTempWindow("tempWindowFetchError", {
      requestId: tempRequestId,
      error: failure.error,
      code: failure.code ?? null,
    })
    await tempWindowBackgroundRuntime.release(tempRequestId, {
      forceClose: true,
      reason: "tempWindowFetchError",
    })
    sendResponse({
      success: false,
      error: failure.error,
      code: failure.code,
      ...(repairNotSent ? { transportLifecycle: undispatchedLifecycle() } : {}),
    })
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowFetch,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: getTempWindowErrorCategory(failure),
    })
  } finally {
    await releaseFetchContext(ruleIds, (options) =>
      tempWindowBackgroundRuntime.release(tempRequestId, options),
    )
  }
}

/**
 * Executes a Turnstile-assisted temp-context fetch.
 *
 * This flow navigates the temporary tab to a page that can render Turnstile,
 * waits for protection guards to clear, waits for a Turnstile token in the
 * content script, then submits in that tab or through the bound transport.
 */
export async function executeTempWindowTurnstileFetch(
  request: TaskParams<typeof TEMP_CONTEXT_TASK_KINDS.TurnstileFetch>,
  suppressMinimize: boolean,
  sendResponse: (response?: any) => void,
  authorizeAtAcquire?: AuthorizeTempContextAtAcquire,
  {
    boundCheckIn,
    beforeFetchDispatch,
    withFetchDispatch,
  }: TempContextTaskLocalHooks = {},
) {
  const {
    originUrl,
    pageUrl,
    useIncognito,
    fetchUrl,
    fetchOptions,
    responseType = TEMP_WINDOW_RESPONSE_TYPES.Json,
    requestId,
    accountId,
    authType,
    cookieAuthSessionCookie,
    cookieStoreId,
    turnstileTimeoutMs,
    turnstileParamName,
    turnstileTokenPlacement,
    turnstilePreTrigger,
  } = request
  const turnstile: TempWindowTurnstileMeta = {
    status: TEMP_WINDOW_TURNSTILE_STATUSES.Error,
    hasTurnstile: false,
  }

  if (!originUrl || !pageUrl || !fetchUrl) {
    const error = t("messages:background.invalidFetchRequest")
    sendResponse({
      success: false,
      error,
      turnstile,
    })
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: getTempWindowErrorCategory({
        reason: TEMP_WINDOW_ANALYTICS_FAILURE_REASONS.InvalidFetchRequest,
      }),
    })
    return
  }

  const tempRequestId =
    requestId || safeRandomUUID(`temp-turnstile-fetch-${fetchUrl}`)

  logTempWindow("tempWindowTurnstileFetchStart", {
    requestId: tempRequestId,
    origin: originUrl ? normalizeOrigin(originUrl) : null,
    pageUrl: pageUrl ? sanitizeUrlForLog(pageUrl) : null,
    fetchUrl: fetchUrl ? sanitizeUrlForLog(fetchUrl) : null,
    responseType,
  })

  let resolvedPageUrl = pageUrl
  const ruleIds = new Set<number>()

  const rawOptions = (fetchOptions ?? {}) as RequestInit

  const resolvedAuthType = resolveAuthTypeEnum(authType)

  try {
    if (useIncognito) {
      const allowed = await isAllowedIncognitoAccess()
      if (allowed === false) {
        const error = t("messages:background.incognitoAccessRequired")
        reportAuthorizedTempContextOutcome(authorizeAtAcquire, {
          kind: "unavailable",
          reason: "incognito_access_required",
        })
        sendResponse({
          success: false,
          error,
          turnstile,
        })
        trackTempWindowFetchCompleted({
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
          result: PRODUCT_ANALYTICS_RESULTS.Failure,
          errorCategory: getTempWindowErrorCategory({
            reason:
              TEMP_WINDOW_ANALYTICS_FAILURE_REASONS.IncognitoAccessRequired,
          }),
        })
        return
      }
    }

    const context = await tempWindowBackgroundRuntime.acquire(
      pageUrl,
      tempRequestId,
      suppressMinimize,
      { incognito: Boolean(useIncognito) },
      authorizeAtAcquire,
    )
    const { tabId } = context

    await context.navigate(pageUrl, {
      requestId: tempRequestId,
      origin: normalizeOrigin(originUrl),
    })

    if (
      request.discoverCheckInPage &&
      turnstilePreTrigger?.kind !== TURNSTILE_PRE_TRIGGER_KINDS.None
    ) {
      const accountSiteType = isAccountSiteType(request.siteType)
        ? request.siteType
        : undefined
      const discovered = await discoverNativeCheckInPage({
        pageUrl,
        learnedPath: request.learnedPagePath,
        navigate: (url) =>
          context.navigate(url, {
            requestId: tempRequestId,
            origin: normalizeOrigin(originUrl),
          }),
        inspect: () =>
          sendTabMessageWithRetry<NativeCheckInPageProbe>(tabId, {
            action: RuntimeActionIds.ContentInspectCheckinPage,
            trigger: turnstilePreTrigger,
            acceptVerificationWidget: true,
          }),
        ...(accountSiteType
          ? {
              scan: () =>
                scanNativeCheckInPageSources({
                  originUrl: normalizeOrigin(originUrl),
                  siteType: accountSiteType,
                  requestId: tempRequestId,
                  send: (action, details) =>
                    sendTabMessageWithRetry(tabId, { action, ...details }),
                }),
            }
          : {}),
      })
      if (!discovered) {
        turnstile.status = TEMP_WINDOW_TURNSTILE_STATUSES.NotPresent
        sendResponse({
          success: false,
          error: TURNSTILE_TOKEN_UNAVAILABLE_ERROR,
          turnstile,
        })
        return
      }
      resolvedPageUrl = discovered
    }

    const origin = normalizeOrigin(originUrl)
    const allowSignInCap =
      request.allowSignInCap &&
      resolvedAuthType === AuthTypeEnum.AccessToken &&
      normalizeOrigin(pageUrl) === origin &&
      normalizeOrigin(fetchUrl) === origin
    const allowDialogAltcha =
      allowSignInCap && request.allowDialogAltcha === true && !useIncognito
    // In incognito, dialog capture is disabled; keep sign-in borrowing eligible
    // by clearing preTrigger instead of falling through to a button click.
    const contentPreTrigger =
      allowSignInCap && request.allowDialogAltcha === true && !allowDialogAltcha
        ? { kind: TURNSTILE_PRE_TRIGGER_KINDS.None }
        : turnstilePreTrigger
    const turnstileResponse = await sendTabMessageWithRetry(tabId, {
      action: RuntimeActionIds.ContentWaitForTurnstileToken,
      requestId: tempRequestId,
      timeoutMs: turnstileTimeoutMs,
      preTrigger: contentPreTrigger,
      ...(allowSignInCap ? { signInCapOrigin: origin } : {}),
      ...(allowDialogAltcha
        ? {
            allowDialogAltcha: true,
            ...(request.expectedUserId
              ? { expectedUserId: request.expectedUserId }
              : {}),
            ...(isAccountSiteType(request.siteType)
              ? { siteType: request.siteType }
              : {}),
            url: resolvedPageUrl,
          }
        : {}),
      allowManualVerification: request.allowManualVerification,
    })

    const token =
      turnstileResponse?.success &&
      typeof turnstileResponse?.token === "string" &&
      turnstileResponse.token.trim()
        ? turnstileResponse.token.trim()
        : null

    const status =
      turnstileResponse?.success &&
      typeof turnstileResponse?.status === "string"
        ? String(turnstileResponse.status)
        : TEMP_WINDOW_TURNSTILE_STATUSES.Error

    turnstile.status =
      status === TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired ||
      status === TEMP_WINDOW_TURNSTILE_STATUSES.NotPresent ||
      status === TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained ||
      status === TEMP_WINDOW_TURNSTILE_STATUSES.Timeout
        ? status
        : TEMP_WINDOW_TURNSTILE_STATUSES.Error
    if (isSignInProofProvider(turnstileResponse?.provider))
      turnstile.provider = turnstileResponse.provider
    if (turnstileResponse?.nativeSubmitted === true)
      turnstile.nativeSubmitted = true
    turnstile.hasTurnstile = Boolean(turnstileResponse?.detection?.hasTurnstile)

    if (!token) {
      sendResponse({
        success: false,
        error: TURNSTILE_TOKEN_UNAVAILABLE_ERROR,
        turnstile,
        ...(isSignInProofProvider(turnstile.provider) &&
        !turnstile.nativeSubmitted
          ? {
              transportLifecycle: undispatchedLifecycle(),
            }
          : {}),
        ...(resolvedPageUrl !== pageUrl ? { pageUrl: resolvedPageUrl } : {}),
      })
      trackTempWindowFetchCompleted({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
        errorCategory:
          turnstile.status === TEMP_WINDOW_TURNSTILE_STATUSES.ManualRequired
            ? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth
            : getTempWindowErrorCategory({
                reason:
                  TEMP_WINDOW_ANALYTICS_FAILURE_REASONS.TurnstileTokenUnavailable,
              }),
      })
      return
    }

    const receivedAt = Date.now()
    if (boundCheckIn) {
      // Do not prepare Cookie overrides or send the mutation to the challenge tab.
      const response = await dispatchBoundCheckIn(
        request,
        resolvedPageUrl,
        tabId,
        boundCheckIn,
        token,
      )
      sendResponse({ ...response, turnstile })
      trackTempWindowFetchCompleted({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
        result: getTempWindowAnalyticsResult(response),
      })
      return
    }

    // Never log the token value. `sanitizeUrlForLog` strips the query string.
    const { fetchUrl: fetchUrlWithToken, fetchOptions: tokenFetchOptions } =
      applyTurnstileTokenToRequest({
        fetchUrl,
        fetchOptions: rawOptions,
        token,
        placement: turnstileTokenPlacement,
        paramName: turnstileParamName,
      })

    const prepared = await tempWindowBackgroundRuntime.prepareFetchOptions({
      tabId,
      originUrl,
      useIncognito,
      siteType: "siteType" in request ? request.siteType : undefined,
      url: fetchUrlWithToken,
      rawOptions: tokenFetchOptions,
      resolvedAuthType,
      accountId,
      cookieAuthSessionCookie,
      cookieStoreId,
      addFirefoxAuthModeHeader: true,
      deferCookiePost: Boolean(withFetchDispatch),
    })
    for (const ruleId of prepared.ruleIds) {
      ruleIds.add(ruleId)
    }

    // Only a missing receiver permits another send. Its previous timestamp
    // cannot date the replay or turn a new admission error into a lost reply.
    const trackDelivery =
      withFetchDispatch ||
      isSignInProofProvider(turnstile.provider) ||
      (allowSignInCap && turnstileResponse?.afterSignInCap === true) ||
      request.afterSignInCap
    const withSend = async <T>(send: () => Promise<T>) => {
      delete turnstile.replayDispatchedAt
      const deliver = async (onReply?: (reply: T) => void) => {
        if (beforeFetchDispatch) await beforeFetchDispatch()
        turnstile.replayDispatchedAt = Date.now()
        const reply = await send()
        // Another origin slot can open while the Cookie rule is being removed.
        onReply?.(reply)
        return reply
      }
      if (!withFetchDispatch) return deliver()
      return withFetchDispatch<T>(async (recheckAdmission, onReply) => {
        if (!prepared.installCookiePostRule) return deliver(onReply)
        // Only this delivery may override the tab's Cookie. A receiver retry
        // or a new cooldown must start with no active override.
        const id = await prepared.installCookiePostRule()
        ruleIds.add(id)
        const revoke = async () => {
          if (await removeTempWindowCookieRule(id)) ruleIds.delete(id)
        }
        let reply: T
        try {
          await recheckAdmission()
          reply = await deliver(onReply)
        } catch (error) {
          await revoke()
          // Neither the admission loop nor the receiver retry may run with
          // a live override. Preserve uncertain delivery for a lost reply.
          if (isMessageReceiverUnavailableError(error))
            delete turnstile.replayDispatchedAt
          if (ruleIds.has(id) && turnstile.replayDispatchedAt === undefined)
            throw new Error("Could not revoke the temporary Cookie rule", {
              cause: error,
            })
          throw error
        }
        // Preserve a received result. Final cleanup retires an unsafe tab.
        await revoke()
        return reply
      }, receivedAt)
    }
    const delivery = trackDelivery
      ? { withSend }
      : beforeFetchDispatch
        ? { beforeSend: beforeFetchDispatch }
        : undefined
    const response = await dispatchPreparedFetch(
      prepared,
      tabId,
      {
        requestId: tempRequestId,
        originUrl,
        fetchUrl: fetchUrlWithToken,
        responseType,
      },
      delivery,
    )

    if (!response) {
      throw new Error(TEMP_WINDOW_FETCH_NO_RESPONSE_ERROR)
    }

    const responseWithTurnstile = {
      ...response,
      turnstile,
      ...(resolvedPageUrl !== pageUrl ? { pageUrl: resolvedPageUrl } : {}),
    } satisfies TempWindowTurnstileFetch
    sendResponse(responseWithTurnstile)
    const result = getTempWindowAnalyticsResult(response)
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
      result,
      ...(result === PRODUCT_ANALYTICS_RESULTS.Failure
        ? {
            errorCategory: getTempWindowErrorCategory({
              code: response?.code,
              status: response?.status,
            }),
          }
        : {}),
    })
  } catch (error) {
    // Preserve admission errors. After Cap handoff the caller needs the
    // provider and replay time even if the tab fails to return a response.
    if (isMessageReceiverUnavailableError(error))
      delete turnstile.replayDispatchedAt
    if (
      (boundCheckIn || beforeFetchDispatch || withFetchDispatch) &&
      turnstile.replayDispatchedAt === undefined &&
      turnstile.status === TEMP_WINDOW_TURNSTILE_STATUSES.TokenObtained
    )
      throw error
    const failure = toTempWindowFailureResponse(error)

    logTempWindow("tempWindowTurnstileFetchError", {
      requestId: tempRequestId,
      error: failure.error,
      code: failure.code ?? null,
    })
    await tempWindowBackgroundRuntime.release(tempRequestId, {
      forceClose: true,
      reason: "tempWindowTurnstileFetchError",
    })
    sendResponse({
      success: false,
      error: failure.error,
      code: failure.code,
      turnstile,
    })
    trackTempWindowFetchCompleted({
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunTempWindowTurnstileFetch,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: getTempWindowErrorCategory(failure),
    })
  } finally {
    await releaseFetchContext(ruleIds, (options) =>
      tempWindowBackgroundRuntime.release(tempRequestId, options),
    )
  }
}
