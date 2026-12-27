import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"

import type { AutoCheckinProviderContext } from "./contracts"

/** Reserve once and check the current account and intent again before the bodyless POST. */
export function reserveStandaloneClaim(
  context: AutoCheckinProviderContext,
  siteDay: string,
  resetTimeZone: string,
) {
  return async () => {
    const lifecycle = context.mutationLifecycle
    const mutation = { startedAt: Date.now(), resetTimeZone }
    await lifecycle?.reserveClaim?.({ ...mutation, siteDay })
    if (
      context.beforeRecoveredMutation &&
      !(await context.beforeRecoveredMutation())
    ) {
      throw new Sub2ApiCheckInRecoveryBlockedError(
        SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
      )
    }
    if (lifecycle) lifecycle.admittedMutation = mutation
  }
}
