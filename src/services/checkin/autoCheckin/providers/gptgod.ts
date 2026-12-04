import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
  CHECK_IN_PROVIDER_READINESS_REASONS,
} from "~/constants/checkIn"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import { GPTGOD_CREDIT_ASSET } from "~/services/accountSiteDefinitions/identifiers"
import { ASSET_KINDS } from "~/services/amounts/financialConstants"
import {
  fetchCheckInStatus,
  performCheckIn,
} from "~/services/apiService/gptgod/checkIn"
import { GPTGOD_ENDPOINTS } from "~/services/apiService/gptgod/constants"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import { withCheckInResponseConfirmation } from "~/services/checkin/autoCheckin/confirmation"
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
    const scoped = {
      ...request,
      ...(composed.signal ? { abortSignal: composed.signal } : {}),
    }
    const checked = await fetchCheckInStatus(scoped)
    return {
      outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
      availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
      today: checked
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

export const gptGodProvider: AutoCheckinProvider = {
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
      return withCheckInResponseConfirmation(account as SiteAccount, {
        status: result.alreadyChecked
          ? CHECKIN_RESULT_STATUS.ALREADY_CHECKED
          : CHECKIN_RESULT_STATUS.SUCCESS,
        messageKey: result.alreadyChecked
          ? AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.alreadyCheckedToday
          : AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSuccessful,
        // Credits are a native asset without a cash conversion, so the granted
        // amount stays an atomic credit count rather than monetary quota.
        awards:
          !result.alreadyChecked && typeof result.credits === "number"
            ? [
                accountAward(account as SiteAccount, {
                  id: "credits",
                  operation: GPTGOD_ENDPOINTS.Checkin,
                  field: "data.credits",
                  value: result.credits,
                  asset: { kind: ASSET_KINDS.Quota, ...GPTGOD_CREDIT_ASSET },
                  // The response reports credits, but live balance readback did
                  // not establish which wallet receives them or when they land.
                }),
              ]
            : [],
        rawMessage: result.alreadyChecked ? undefined : result.message,
        data: result.alreadyChecked ? undefined : result.data,
      })
    } catch (error) {
      return resolveProviderErrorResult({
        error,
        mutationDispatched: context.mutationLifecycle?.dispatched,
      })
    }
  },
}
