import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import { CURRENCIES } from "~/constants/money"
import { hasSameCheckInRequestCredentials } from "~/services/accounts/identity/accountIdentity"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  INFISTAR_REWARD_STATES,
  INFISTAR_REWARDS_CHECKIN,
  INFISTAR_REWARDS_ORIGIN,
  INFISTAR_REWARDS_STATUS,
  readInfistarRewardAmount,
  readInfistarRewardState,
  type InfistarRewardsCheckinData,
} from "~/services/apiService/newApiFamily/variants/infistarRewardsProtocol"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types/auth"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { sanitizeOriginUrl } from "~/utils/core/url"

import type {
  AutoCheckinProvider,
  AutoCheckinProviderContext,
  AutoCheckinProviderReadContext,
} from "./contracts"
import { detectWithStatusReadback } from "./detection"
import { createCheckInRequest } from "./newApiProtocol"
import { AUTO_CHECKIN_METHOD_DEFINITIONS } from "./registry"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  createTerminalFailureResult,
  createUpstreamFailureResult,
  getAccountIdentityCheckinReadiness,
  normalizeCheckinMessage,
  resolveProviderErrorResult,
} from "./shared"

const messageKeys = {
  [INFISTAR_REWARD_STATES.PaymentRequired]:
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
  [INFISTAR_REWARD_STATES.Blocked]:
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
  [INFISTAR_REWARD_STATES.Exhausted]:
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
  /** Legacy read-only rows persisted this key with a disabled availability. */
  [INFISTAR_REWARD_STATES.Manual]:
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
  [INFISTAR_REWARD_STATES.Checked]:
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked,
} as const

/** Map one complete Rewards Center observation into the shared status model. */
function toInfistarMethodStatus(
  state: (typeof INFISTAR_REWARD_STATES)[keyof typeof INFISTAR_REWARD_STATES],
  observedAt: number,
) {
  const claimable = state === INFISTAR_REWARD_STATES.Manual
  return {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    // Only the eligible, unclaimed, unrestricted state has the native claim CTA.
    availability: claimable
      ? CHECK_IN_METHOD_AVAILABILITIES.Enabled
      : CHECK_IN_METHOD_AVAILABILITIES.Disabled,
    // Restriction copy explains a blocked state; a claimable status carries none.
    ...(claimable
      ? {}
      : { availabilityMessage: { messageKey: messageKeys[state] } }),
    ...(state !== INFISTAR_REWARD_STATES.PaymentRequired && {
      today:
        state === INFISTAR_REWARD_STATES.Checked
          ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
          : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    }),
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt,
    },
  }
}

const isInfistarRequest = (target: ApiServiceRequest) =>
  sanitizeOriginUrl(target.baseUrl) === INFISTAR_REWARDS_ORIGIN &&
  Boolean(target.auth.userId) &&
  (target.auth.authType === AuthTypeEnum.Cookie ||
    (target.auth.authType === AuthTypeEnum.AccessToken &&
      Boolean(target.auth.accessToken)))

const getStatus = async ({
  account,
  request,
  observedAt,
  signal,
}: AutoCheckinProviderReadContext) => {
  const target = request ?? (account && createCheckInRequest(account))
  if (!target || signal?.aborted || !isInfistarRequest(target)) return undefined
  const { success, data } = await newApiFamilyRequests.envelope<unknown>(
    target,
    {
      endpoint: INFISTAR_REWARDS_STATUS,
      options: { method: "GET", cache: "no-store", signal },
    },
  )
  const state = success === true && readInfistarRewardState(data)
  if (!state || signal?.aborted) return undefined
  return toInfistarMethodStatus(state, observedAt)
}

/** Confirmed claim credit read from the Rewards Center's own response fields. */
function readInfistarRewardsAwards(
  account: SiteAccount,
  data: InfistarRewardsCheckinData | undefined,
) {
  // The Rewards Center reports two independent CNY credits. Preserve each
  // source field without inferring a combined amount or a bonus from streak days.
  const awards = []
  for (const field of ["amount", "streak_bonus"] as const) {
    const value = readInfistarRewardAmount(data?.[field])
    if (value === undefined) continue
    awards.push(
      accountAward(account, {
        id: field === "amount" ? "reward" : field,
        operation: INFISTAR_REWARDS_CHECKIN,
        field: `data.${field}`,
        value,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        target: AWARD_TARGETS.Wallet,
        fulfillment: AWARD_FULFILLMENT.Credited,
      }),
    )
  }
  return awards.length ? awards : undefined
}

const checkInRequestFor = (
  account: SiteAccount,
  context: AutoCheckinProviderContext,
) =>
  createCheckInRequest(
    account,
    context.tempWindowRequestSource,
    context.protectionBypassExecution,
    context.mutationLifecycle,
  )

/** A duplicate verdict persists today's state. "Already" alone also occurs in denials. */
function isInfistarAlreadyChecked(message: string): boolean {
  const text = message.trim()
  return (
    /^(?:您|你)?(?:今天|今日)?已(?:经)?签到(?:过)?(?:了)?(?:[，,。！!]|$)/.test(
      text,
    ) ||
    /^(?:you(?: have|'ve)? )?already checked[ -]in(?: today)?(?:[,.!]|$)/i.test(
      text,
    )
  )
}

/** Only a fresh, claimable status admits the Rewards Center claim request. */
async function checkIn(
  account: Parameters<AutoCheckinProvider["checkIn"]>[0],
  context: AutoCheckinProviderContext,
) {
  const siteAccount = account as SiteAccount
  const proof = context.statusProof
  if (!proof || !("observedAt" in proof.evidence))
    return createTerminalFailureResult({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })
  if (proof.today === CHECK_IN_METHOD_TODAY_STATUSES.Checked)
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
    }
  if (
    proof.availability !== CHECK_IN_METHOD_AVAILABILITIES.Enabled ||
    proof.today !== CHECK_IN_METHOD_TODAY_STATUSES.NotChecked
  )
    return createTerminalFailureResult({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
    })
  const request = checkInRequestFor(siteAccount, context)
  if (!isInfistarRequest(request))
    return createTerminalFailureResult({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
    })
  if (
    context.beforeRecoveredMutation &&
    !(await context.beforeRecoveredMutation())
  )
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
    }

  const resetTimeZone =
    AUTO_CHECKIN_METHOD_DEFINITIONS[
      AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
    ].resetTimeZone
  const siteDay = getDayKeyFromUnixSeconds(
    proof.evidence.observedAt / 1000,
    resetTimeZone,
  )
  const dispatchDeadlineAt = getCheckInDayDispatchDeadline(
    siteDay,
    resetTimeZone,
    Date.now(),
  )
  if (!dispatchDeadlineAt)
    return createTerminalFailureResult({
      reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    })
  const lifecycle = context.mutationLifecycle
  let accountChanged = false
  let response: {
    success?: boolean
    message?: unknown
    data?: InfistarRewardsCheckinData
  }
  try {
    // The Rewards Center sends a JSON null body; the dashboard access token and
    // no step-up proof are required for this route.
    response = await newApiFamilyRequests.envelope<
      InfistarRewardsCheckinData | undefined
    >(request, {
      endpoint: INFISTAR_REWARDS_CHECKIN,
      beforeDispatch: async () => {
        const mutation = { startedAt: Date.now(), resetTimeZone }
        await lifecycle?.reserveClaim?.({ ...mutation, siteDay })
        // The account can change while transport or the claim reservation waits.
        if (context.beforeRecoveredMutation) {
          const admitted = await context.beforeRecoveredMutation((latest) => {
            accountChanged = !hasSameCheckInRequestCredentials(
              siteAccount,
              latest,
            )
          })
          if (!admitted || accountChanged) {
            accountChanged = true
            throw new Error("infistar_account_changed")
          }
        }
        if (lifecycle) lifecycle.admittedMutation = mutation
      },
      options: {
        dispatchDeadlineAt,
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "null",
      },
    })
  } catch (error) {
    if (accountChanged)
      return {
        status: CHECKIN_RESULT_STATUS.SKIPPED,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.ACCOUNT_UNAVAILABLE,
      }
    const result = resolveProviderErrorResult({
      error,
      isAlreadyChecked: isInfistarAlreadyChecked,
      mutationDispatched: context.mutationLifecycle?.dispatched,
    })
    return result.status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
      ? withCheckInResponseConfirmation(siteAccount, result, {})
      : result
  }

  const message = normalizeCheckinMessage(response?.message)
  const data = response?.data ?? undefined
  if (response?.success === true) {
    return withCheckInResponseConfirmation(
      siteAccount,
      {
        status: CHECKIN_RESULT_STATUS.SUCCESS,
        awards: readInfistarRewardsAwards(siteAccount, data),
        rawMessage: message || undefined,
        messageKey: message
          ? undefined
          : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        data,
      },
      {},
    )
  }
  if (message && isInfistarAlreadyChecked(message)) {
    return withCheckInResponseConfirmation(
      siteAccount,
      {
        status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
        rawMessage: message,
        data,
      },
      {},
    )
  }
  return createUpstreamFailureResult({
    rawMessage: message,
    data,
  })
}

export const infistarProvider = {
  requiresPositiveReadback: true,
  requiresAuthoritativeStatusBeforeMutation: true,
  revalidateDisabledStatusOnRun: true,
  getReadiness: getAccountIdentityCheckinReadiness,
  detect: (context) => detectWithStatusReadback(context, getStatus),
  getStatus,
  checkIn,
} satisfies AutoCheckinProvider
