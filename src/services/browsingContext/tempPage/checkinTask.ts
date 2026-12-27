import { RuntimeActionIds } from "~/constants/runtimeActions"
import { isAccountSiteType, type AccountSiteType } from "~/constants/siteType"
import { normalizeAccountIdentity } from "~/services/accounts/identity/accountIdentity"
import {
  discoverNativeCheckInPage,
  type NativeCheckInPageProbe,
} from "~/services/checkin/discovery/nativePageDiscovery"
import { scanNativeCheckInPageSources } from "~/services/checkin/discovery/nativePageScan"
import type {
  TriggerCheckinPageActionMessage,
  TriggerCheckinPageActionResponse,
  TriggerCheckinPageActionResult,
} from "~/services/checkin/pageActionMessage"
import { type TEMP_CONTEXT_TASK_KINDS } from "~/services/protectionBypass/contracts"
import {
  TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS,
  type TempWindowCheckinPageAction,
  type TempWindowCheckinPageActionReason,
  type TempWindowPageAccountIdentity,
} from "~/types/tempWindowFetch"
import {
  CHECKIN_PAGE_ACTION_STATUSES,
  PAGE_VERIFICATION_STATUSES,
  TURNSTILE_PRE_TRIGGER_KINDS,
  type CheckinPageActionTriggerStatus,
  type PageVerificationProvider,
} from "~/types/turnstile"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"
import { getErrorMessage } from "~/utils/core/error"
import { safeRandomUUID } from "~/utils/core/identifier"
import { sanitizeUrlForLog } from "~/utils/core/sanitizeUrlForLog"
import { t } from "~/utils/i18n/core"

import {
  type AuthorizeTempContextAtAcquire,
  type TaskParams,
  type TempContextTaskLocalHooks,
} from "./contracts"
import { logger, logTempWindow, normalizeOrigin } from "./diagnostics"
import {
  TEMP_WINDOW_FETCH_NO_RESPONSE_ERROR,
  toTempWindowFailureResponse,
} from "./failures"
import { tempWindowBackgroundRuntime } from "./runtime"

interface TempPageAccountIdentityContentResponse {
  success?: boolean
  error?: string
  data?: {
    userId?: unknown
    user?: unknown
    siteTypeHint?: unknown
    identityVerified?: unknown
    preparedActionId?: unknown
  }
}

/**
 * Resolves the logged-in account identity from a temporary page tab.
 */
async function resolveTempPageAccountIdentity(params: {
  tabId: number
  url: string
  siteType: AccountSiteType
  prepareForAction?: string
}): Promise<TempWindowPageAccountIdentity | null> {
  let userResponse: TempPageAccountIdentityContentResponse
  try {
    userResponse =
      await sendTabMessageWithRetry<TempPageAccountIdentityContentResponse>(
        params.tabId,
        {
          action: RuntimeActionIds.ContentGetUserFromLocalStorage,
          url: params.url,
          siteType: params.siteType,
          verifyIdentity: true,
          requireFreshIdentity: true,
          ...(params.prepareForAction
            ? { prepareForAction: params.prepareForAction }
            : {}),
        },
        // A lost response must not replay a possibly rotating refresh.
        { maxAttempts: 1 },
      )
  } catch (error) {
    logger.warn("Temporary page account identity lookup failed", {
      reason: getErrorMessage(error),
    })
    return null
  }

  if (
    !userResponse?.success ||
    userResponse.data?.identityVerified !== true ||
    (params.prepareForAction &&
      userResponse.data.preparedActionId !== params.prepareForAction)
  ) {
    logger.warn("Temporary page account identity lookup failed", {
      reason: userResponse?.error ?? null,
    })
    return null
  }

  const userId = normalizeAccountIdentity(userResponse.data?.userId)
  if (!userId) return null

  const siteTypeHint = isAccountSiteType(userResponse.data?.siteTypeHint)
    ? userResponse.data.siteTypeHint
    : undefined

  return {
    userId,
    user: userResponse.data?.user ?? null,
    ...(siteTypeHint ? { siteTypeHint } : {}),
  }
}

/** Translate the content action status to the temporary page task's reason. */
function resolvePageActionReason(
  status: CheckinPageActionTriggerStatus,
): TempWindowCheckinPageActionReason {
  switch (status) {
    case CHECKIN_PAGE_ACTION_STATUSES.Clicked:
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Clicked
    case CHECKIN_PAGE_ACTION_STATUSES.TargetNotFound:
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound
    case CHECKIN_PAGE_ACTION_STATUSES.Throttled:
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.Throttled
    default:
      return TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TriggerFailed
  }
}

/**
 * Opens a temporary page context and triggers the native check-in page action after identity verification.
 */
export async function executeTempWindowCheckinPageAction(
  request: TaskParams<typeof TEMP_CONTEXT_TASK_KINDS.NativePageAction>,
  suppressMinimize: boolean,
  sendResponse: (response?: TempWindowCheckinPageAction) => void,
  authorizeAtAcquire?: AuthorizeTempContextAtAcquire,
  localHooks?: TempContextTaskLocalHooks,
) {
  const { originUrl, pageUrl, requestId, siteType, expectedUserId, trigger } =
    request
  if (
    !originUrl ||
    !pageUrl ||
    !expectedUserId ||
    !isAccountSiteType(siteType)
  ) {
    sendResponse({
      success: false,
      reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.InvalidRequest,
      error: t("messages:background.invalidFetchRequest"),
    })
    return
  }

  const tempRequestId =
    requestId || safeRandomUUID(`temp-checkin-page-action-${pageUrl}`)
  let awaitingClickReply = false
  let blockReason: TempWindowCheckinPageActionReason | undefined

  logTempWindow("tempWindowCheckinPageActionStart", {
    requestId: tempRequestId,
    origin: normalizeOrigin(originUrl),
    pageUrl: sanitizeUrlForLog(pageUrl),
    siteType,
  })

  try {
    const context = await tempWindowBackgroundRuntime.acquire(
      pageUrl,
      tempRequestId,
      suppressMinimize,
      { allowInteractive: true },
      authorizeAtAcquire,
    )
    const { tabId } = context

    await context.navigate(pageUrl, {
      requestId: tempRequestId,
      origin: normalizeOrigin(originUrl),
    })

    const identity = await resolveTempPageAccountIdentity({
      tabId,
      url: pageUrl,
      siteType,
    })

    const normalizedExpectedUserId = normalizeAccountIdentity(expectedUserId)
    if (!identity || !normalizedExpectedUserId) {
      sendResponse({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
        identity,
      })
      return
    }

    if (identity.userId !== normalizedExpectedUserId) {
      sendResponse({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch,
        identity,
        expectedUserId: normalizedExpectedUserId,
      })
      return
    }

    let resolvedPageUrl = pageUrl
    const recheckIdentity = async (prepareForAction?: string) => {
      const currentIdentity = await resolveTempPageAccountIdentity({
        tabId,
        url: resolvedPageUrl,
        siteType,
        prepareForAction,
      })
      if (currentIdentity?.userId === normalizedExpectedUserId) return true
      sendResponse({
        success: false,
        reason: currentIdentity
          ? TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch
          : TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing,
        identity: currentIdentity,
        expectedUserId: normalizedExpectedUserId,
        pageUrl: resolvedPageUrl,
      })
      return false
    }
    let discoveryNavigated = false
    const pageTrigger = trigger ?? {
      kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton,
    }
    if (
      request.discoverCheckInPage &&
      trigger?.kind !== TURNSTILE_PRE_TRIGGER_KINDS.None
    ) {
      const discovered = await discoverNativeCheckInPage({
        pageUrl,
        learnedPath: request.learnedPagePath,
        navigate: (url) => {
          discoveryNavigated ||= url !== pageUrl
          return context.navigate(url, {
            requestId: tempRequestId,
            origin: normalizeOrigin(originUrl),
          })
        },
        inspect: () =>
          sendTabMessageWithRetry<NativeCheckInPageProbe>(tabId, {
            action: RuntimeActionIds.ContentInspectCheckinPage,
            trigger: pageTrigger,
          }),
        scan: () =>
          scanNativeCheckInPageSources({
            originUrl: normalizeOrigin(originUrl),
            siteType,
            requestId: tempRequestId,
            send: (action, details) =>
              sendTabMessageWithRetry(tabId, { action, ...details }),
          }),
      })
      if (!discovered) {
        sendResponse({
          success: false,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
          identity,
        })
        return
      }
      resolvedPageUrl = discovered
      if (
        (discoveryNavigated || resolvedPageUrl !== pageUrl) &&
        !(await recheckIdentity())
      )
        return
    }

    let preparedVerificationProviders:
      readonly PageVerificationProvider[] | undefined
    if (request.waitForVerificationBeforeClick) {
      const preparation = await sendTabMessageWithRetry<
        TriggerCheckinPageActionResponse | undefined
      >(tabId, {
        action: RuntimeActionIds.ContentTriggerCheckinPageAction,
        allowManualVerification: request.allowManualVerification,
        requestId: tempRequestId,
        trigger,
        prepareOnly: true,
        waitForVerificationBeforeClick: true,
      } satisfies TriggerCheckinPageActionMessage)
      if (
        !preparation?.success ||
        !("preparedVerificationProviders" in preparation) ||
        !Array.isArray(preparation.preparedVerificationProviders)
      ) {
        sendResponse({
          success: false,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TriggerFailed,
          ...(preparation?.success &&
          "verification" in preparation &&
          preparation.verification?.status ===
            PAGE_VERIFICATION_STATUSES.Required
            ? { trigger: preparation }
            : {}),
          error:
            preparation && "error" in preparation
              ? preparation.error
              : undefined,
          pageUrl: resolvedPageUrl,
        })
        return
      }
      preparedVerificationProviders = preparation.preparedVerificationProviders
    }

    // For a page-only claim, finish SPA hydration before the operator's
    // final authorization. Do not introduce an inline verification prompt.
    const waitForTarget =
      localHooks?.waitForTargetBeforeGuard &&
      pageTrigger.kind === TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector
    if (waitForTarget) {
      const probe = await sendTabMessageWithRetry<NativeCheckInPageProbe>(
        tabId,
        {
          action: RuntimeActionIds.ContentInspectCheckinPage,
          trigger: pageTrigger,
        },
      )
      if (!probe?.success || !probe.hasTarget) {
        sendResponse({
          success: false,
          reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TargetNotFound,
          identity,
        })
        return
      }
    }
    blockReason = await localHooks?.beforeNativePageAction?.()
    if (!blockReason && waitForTarget) {
      // The identity GET can outlive the operator's permission. Bind its
      // session in the page, then re-read admission before sending one click.
      if (!(await recheckIdentity(tempRequestId))) return
      blockReason = await localHooks?.beforeNativePageAction?.()
    }
    if (blockReason) {
      sendResponse({
        success: false,
        reason: blockReason,
      })
      return
    }
    // The dashboard session can change while the button renders, even without
    // navigation. Bind the first delivery and any retries to the same user.
    const verifyClickIdentity =
      request.waitForVerificationBeforeClick ||
      waitForTarget ||
      localHooks?.recheckNativePageActionOnRetry
    const triggerMessage: TriggerCheckinPageActionMessage = {
      action: RuntimeActionIds.ContentTriggerCheckinPageAction,
      allowManualVerification: request.allowManualVerification,
      requestId: tempRequestId,
      trigger: pageTrigger,
      ...(waitForTarget
        ? {
            usePreparedIdentity: true,
            dispatchDeadlineAt: localHooks.dispatchDeadlineAt,
          }
        : {}),
      ...(verifyClickIdentity
        ? {
            expectedUserId: normalizedExpectedUserId,
            siteType,
            url: resolvedPageUrl,
            preparedVerificationProviders,
          }
        : {}),
    }
    // The first send has just been admitted. A missing receiver can delay
    // later attempts long enough for the user to revoke that decision.
    const retryGuard = localHooks?.recheckNativePageActionOnRetry
      ? localHooks.beforeNativePageAction
      : undefined
    let firstSend = true
    const beforeSend = async () => {
      if (!firstSend) {
        blockReason = await retryGuard?.()
        if (blockReason) throw new Error(blockReason)
      }
      firstSend = false
    }
    awaitingClickReply = true
    const triggerResult = await sendTabMessageWithRetry<
      TriggerCheckinPageActionResult | undefined
    >(
      tabId,
      triggerMessage,
      waitForTarget
        ? { maxAttempts: 1 }
        : retryGuard
          ? { beforeSend }
          : undefined,
    )
    awaitingClickReply = false

    if (!triggerResult || triggerResult.success !== true) {
      if (
        triggerResult?.reason ===
        TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.DayExpired
      ) {
        sendResponse({ success: false, reason: triggerResult.reason })
        return
      }
      if (
        triggerResult?.reason ===
          TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMismatch ||
        triggerResult?.reason ===
          TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.IdentityMissing
      ) {
        sendResponse({
          success: false,
          reason: triggerResult.reason,
          identity: triggerResult.identity,
          expectedUserId: normalizedExpectedUserId,
          pageUrl: resolvedPageUrl,
        })
        return
      }
      sendResponse({
        success: false,
        reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TriggerFailed,
        identity,
        error: triggerResult?.error ?? TEMP_WINDOW_FETCH_NO_RESPONSE_ERROR,
        ...(!triggerResult ? { clickUnconfirmed: true } : {}),
        ...(resolvedPageUrl !== pageUrl ? { pageUrl: resolvedPageUrl } : {}),
      })
      return
    }

    sendResponse({
      success: triggerResult.clicked,
      ...(resolvedPageUrl !== pageUrl ? { pageUrl: resolvedPageUrl } : {}),
      reason: resolvePageActionReason(triggerResult.status),
      identity,
      trigger: {
        status: triggerResult.status,
        clicked: triggerResult.clicked,
        reason: triggerResult.reason,
        detection: triggerResult.detection,
        ...(triggerResult.verification
          ? { verification: triggerResult.verification }
          : {}),
        ...(triggerResult.target ? { target: triggerResult.target } : {}),
        ...(triggerResult.error ? { error: triggerResult.error } : {}),
      },
      ...(triggerResult.error ? { error: triggerResult.error } : {}),
    })
  } catch (error) {
    if (blockReason) {
      sendResponse({ success: false, reason: blockReason })
      return
    }
    const failure = toTempWindowFailureResponse(error)
    logTempWindow("tempWindowCheckinPageActionError", {
      requestId: tempRequestId,
      error: failure.error,
    })
    await tempWindowBackgroundRuntime.release(tempRequestId, {
      forceClose: true,
      reason: "tempWindowCheckinPageActionError",
    })
    sendResponse({
      success: false,
      reason: TEMP_WINDOW_CHECKIN_PAGE_ACTION_REASONS.TriggerFailed,
      error: failure.error,
      code: failure.code,
      ...(awaitingClickReply ? { clickUnconfirmed: true } : {}),
    })
  } finally {
    await tempWindowBackgroundRuntime.release(tempRequestId)
  }
}
