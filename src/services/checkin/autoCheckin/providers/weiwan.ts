import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import {
  ASSET_KINDS,
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import {
  fetchCheckInStatus,
  performCheckIn,
} from "~/services/apiService/weiwan"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import { AuthTypeEnum } from "~/types"
import type { SiteAccount } from "~/types"
import { CHECKIN_RESULT_STATUS } from "~/types/autoCheckin"

import { createAccountCheckInRequest } from "./accountRequest"
import type { AutoCheckinProvider } from "./contracts"
import { detectWithStatusReadback } from "./detection"
import {
  AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS,
  resolveProviderErrorResult,
} from "./shared"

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
    const status = await fetchCheckInStatus({
      ...request,
      ...(composed.signal ? { abortSignal: composed.signal } : {}),
    })
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today:
        status.already || status.checkedIn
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

export const weiwanProvider: AutoCheckinProvider = {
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
    try {
      const result = await performCheckIn(
        createAccountCheckInRequest(account as SiteAccount, context),
      )
      const siteAccount = account as SiteAccount
      const outcome = {
        status: result.alreadyChecked
          ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
          : CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey: result.alreadyChecked
          ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday
          : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        ...(!result.alreadyChecked
          ? {
              awards: [
                accountAward(siteAccount, {
                  id: "reward",
                  operation: "/api/storefront/checkin",
                  field: "data.reward",
                  value: result.status.reward,
                  asset: {
                    kind: ASSET_KINDS.Quota,
                    id: `weiwan:${new URL(siteAccount.site_url).hostname}:${result.status.unit}`,
                    label: result.status.unit,
                    displayLabel: result.status.unit,
                    displayScale: 1,
                  },
                  target: AWARD_TARGETS.Wallet,
                  fulfillment: AWARD_FULFILLMENT.Credited,
                }),
              ],
              data: result.status,
            }
          : {}),
      }
      return withCheckInConfirmation(
        siteAccount,
        outcome,
        result.alreadyChecked
          ? {
              kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
              status: {
                outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
                availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
                today: CHECK_IN_METHOD_TODAY_STATUSES.Checked,
                evidence: {
                  source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Execution,
                  observedAt: Date.now(),
                },
              },
            }
          : { kind: CHECK_IN_CONFIRMATION_KINDS.Response },
      )
    } catch (error) {
      return resolveProviderErrorResult({
        error,
        mutationDispatched: context.mutationLifecycle?.dispatched,
      })
    }
  },
}
