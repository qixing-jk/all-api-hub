import { CHECK_IN_METHOD_STATUS_OUTCOMES } from "~/constants/checkIn"
import { createAccountApiRequestFromStoredAccount } from "~/services/accounts/utils/apiServiceRequest"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import { bindApiTransportRequest } from "~/services/apiTransport/recovery"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { getCheckInMethodUnknownReason } from "~/services/checkin/autoCheckin/errors"
import type { SiteAccount } from "~/types"
import type { CheckInMethodStatus } from "~/types/checkIn"

import type {
  AutoCheckinProvider,
  AutoCheckinProviderContext,
} from "./contracts"

/** Preserves stored account auth while binding this check-in's recovery and mutation evidence. */
export function createAccountCheckInRequest(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
) {
  return bindApiTransportRequest(
    {
      ...createAccountApiRequestFromStoredAccount(account).request,
      tempWindowRequestSource: context.tempWindowRequestSource,
      protectionBypassExecution: context.protectionBypassExecution,
      observer: context.mutationLifecycle,
    },
    API_DIRECT_REQUEST_REASONS.CallerManaged,
  )
}

/** Bind a passive provider read to the account and both cancellation signals. */
export function createAccountStatusReader<T>(
  read: (request: ApiServiceRequest) => Promise<T>,
  normalize: (state: T, observedAt: number) => CheckInMethodStatus,
  classifyError = getCheckInMethodUnknownReason,
): NonNullable<AutoCheckinProvider["getStatus"]> {
  return async (context) => {
    const request =
      context.request ??
      (context.account
        ? createAccountApiRequestFromStoredAccount(context.account).request
        : undefined)
    if (!request) return undefined
    const composed = composeAbortSignals([request.abortSignal, context.signal])
    try {
      const state = await read({
        ...request,
        ...(composed.signal ? { abortSignal: composed.signal } : {}),
      })
      return normalize(state, context.observedAt)
    } catch (error) {
      return {
        outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown,
        reason: classifyError(error),
        attemptedAt: context.observedAt,
      }
    } finally {
      composed.dispose()
    }
  }
}
