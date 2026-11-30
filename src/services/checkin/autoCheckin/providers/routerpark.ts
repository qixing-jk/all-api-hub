import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  resolveAccountSiteRouteUrl,
  SITE_ROUTE_KINDS,
} from "~/services/accounts/utils/siteRouteResolver"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import {
  claimRouterParkCheckIn,
  fetchRouterParkCheckInChallenge,
  isRouterParkCaptchaRejection,
} from "~/services/apiService/routerpark/checkIn"
import {
  ROUTERPARK_CENTS_PER_USD,
  ROUTERPARK_ENDPOINTS,
} from "~/services/apiService/routerpark/constants"
import { withRouterParkAccountSession } from "~/services/apiService/routerpark/identity"
import { fetchCheckInState } from "~/services/apiService/routerpark/surfaces"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import { AuthTypeEnum } from "~/types"
import type { SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"

import { createAccountCheckInRequest } from "./accountRequest"
import type { AutoCheckinProvider } from "./contracts"
import { detectWithStatusReadback } from "./detection"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  resolveProviderErrorResult,
} from "./shared"
import type { AutoCheckinProviderOutcome } from "./types"

const getStatus: NonNullable<AutoCheckinProvider["getStatus"]> = async (
  context,
) => {
  const request =
    context.request ??
    (context.account
      ? createAccountApiRequestFromStoredAccount(context.account).request
      : undefined)
  if (!request) return undefined
  const composed = composeAbortSignals([request.abortSignal, context.signal])
  try {
    const state = await fetchCheckInState({
      ...request,
      ...(composed.signal ? { abortSignal: composed.signal } : {}),
    })
    // `hasCheckedInToday` is the console's own gate and is authoritative for
    // the day; the deployment has no separate enable/disable switch.
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: state.hasCheckedInToday
        ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
        : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
      evidence: {
        source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
        observedAt: context.observedAt,
      },
    }
  } catch (error) {
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
      reason: getCheckInMethodUnknownReason(error),
      attemptedAt: context.observedAt,
    }
  } finally {
    composed.dispose()
  }
}

/**
 * The console gates the claim behind a per-render page token plus a 4-character
 * image captcha, but both are machine-readable: the token sits in the console
 * page's RSC payload and the captcha digits are literal `<text>` nodes in the
 * delivered SVG. Reading them is what the site's own dialog does, so the claim
 * runs unattended. Verified live 2026-11-03.
 *
 * When either half is unreadable, the attempt stops and the user is sent to the
 * console instead of dispatching a request that cannot succeed.
 */
async function reportManualVerification(
  account: SiteAccount,
): Promise<AutoCheckinProviderOutcome> {
  // The console page is `/user/<uuid>/console`, so the stored identity is part
  // of the destination rather than a fixed path.
  const checkInUrl = await resolveAccountSiteRouteUrl(
    {
      baseUrl: account.site_url,
      siteType: account.site_type,
      userId: account.account_info.id,
    },
    SITE_ROUTE_KINDS.CheckIn,
  )
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.nativePageVerificationRequired,
    messageParams: { checkInUrl: checkInUrl ?? account.site_url },
  }
}

/** A valid challenge response that cannot supply the token or captcha code. */
function isUnreadableChallenge(error: unknown): boolean {
  return (
    error instanceof ApiError && error.code === API_ERROR_CODES.JSON_PARSE_ERROR
  )
}

export const routerParkProvider: AutoCheckinProvider = {
  // The status read is authoritative and never performs the claim.
  requiresAuthoritativeStatusBeforeMutation: true,
  getReadiness(account) {
    return account.authType === AuthTypeEnum.Cookie && !!account.account_info.id
      ? { ready: true }
      : {
          ready: false,
          reason: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
        }
  },
  detect: (context) => detectWithStatusReadback(context, getStatus),
  getStatus,
  async checkIn(account, context) {
    const target = account as SiteAccount
    if (target.authType !== AuthTypeEnum.Cookie || !target.account_info.id)
      return {
        status: CHECKIN_RESULT_STATUS.FAILED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
        messageKey: "autoCheckin:skipReasons.credentials_missing",
      }
    const request = createAccountCheckInRequest(target, context)
    try {
      return await withRouterParkAccountSession(
        request,
        async (scoped, user) => {
          // An unreadable challenge leaves the claim unsubmitted, so the user
          // finishes it on the console. Transport failures remain retryable.
          let challenge
          try {
            challenge = await fetchRouterParkCheckInChallenge(scoped, user.id)
          } catch (error) {
            if (isUnreadableChallenge(error))
              return reportManualVerification(target)
            return resolveProviderErrorResult({ error })
          }
          try {
            if (
              context.beforeRecoveredMutation &&
              !(await context.beforeRecoveredMutation())
            )
              return {
                status: CHECKIN_RESULT_STATUS.SKIPPED,
                reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
                messageKey: "autoCheckin:skipReasons.account_unavailable",
              }
            const claim = await claimRouterParkCheckIn(scoped, challenge)
            return {
              status: CHECKIN_RESULT_STATUS.SUCCESS,
              messageKey:
                AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
              // The console reports its award in integer cents of USD.
              awards: [
                accountAward(target, {
                  id: "reward",
                  operation: ROUTERPARK_ENDPOINTS.CheckIn,
                  field: "reward",
                  asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
                  value: claim.rewardCents,
                  nativeUnitsPerAsset: ROUTERPARK_CENTS_PER_USD,
                  target: AWARD_TARGETS.Wallet,
                  fulfillment: AWARD_FULFILLMENT.Credited,
                }),
              ],
              data: claim,
            }
          } catch (error) {
            // A refused captcha or page token is the deployment's own human gate;
            // Classify other failures with dispatch evidence so a lost response stays uncertain.
            if (isRouterParkCaptchaRejection(error))
              return reportManualVerification(target)
            return resolveProviderErrorResult({
              error,
              mutationDispatched: context.mutationLifecycle?.dispatched,
            })
          }
        },
      )
    } catch (error) {
      return resolveProviderErrorResult({ error })
    }
  },
}
