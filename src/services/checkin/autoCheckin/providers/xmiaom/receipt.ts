import { readXmiaomMonth } from "~/services/apiService/newApiFamily/variants/xmiaomRewardRequests"
import { AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS } from "~/services/checkin/autoCheckin/providers/shared"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { type SiteAccount } from "~/types"
import type { TempWindowRequestSource } from "~/types/tempWindowFetch"

import {
  createCheckInRequest,
  resolveTodayCheckinRecord,
  uncertainNewApiClaim,
  withNewApiStatusConfirmation,
  type DailyStatus,
} from "../newApiProtocol"
import { verifySavedDashboardIdentity } from "./session"

type CheckinResult = AutoCheckinProviderOutcome

/** A possible claim cannot be attributed if the session check failed. */
export function unconfirmedDashboardSession(): CheckinResult {
  return {
    ...uncertainNewApiClaim(),
    messageKey:
      AUTO_CHECKIN_PROVIDER_FALLBACK_MESSAGE_KEYS.checkinSessionUnconfirmed,
  }
}

/**
 * Only a positive, same-day dashboard envelope can settle a missing receipt.
 * Keep the record for reconciliation and never fall back to a second write.
 */
export async function reconcileDashboardReceipt(
  account: SiteAccount,
  dispatchedAt: number | undefined,
  source: TempWindowRequestSource,
  execution: ProtectionBypassExecution,
) {
  const read = async (): Promise<DailyStatus> => {
    if (
      dispatchedAt === undefined ||
      !isCheckInObservationCurrent(dispatchedAt)
    )
      return
    const request = createCheckInRequest(account, source, execution)
    // A lost receipt permits only an uncached read after a fresh identity check.
    await verifySavedDashboardIdentity(account, request)
    const data = await readXmiaomMonth(request, {
      cache: "no-store",
    })
    const observedAt = Date.now()
    const stats = data?.stats
    if (
      typeof stats?.checked_in_today !== "boolean" ||
      !isCheckInObservationCurrent(dispatchedAt, undefined, observedAt)
    )
      return
    return {
      observedAt,
      checkedInToday: stats.checked_in_today,
      ...(typeof data.enabled === "boolean" ? { enabled: data.enabled } : {}),
      todayRecord: resolveTodayCheckinRecord(stats.records),
    }
  }
  return withNewApiStatusConfirmation(
    account,
    uncertainNewApiClaim(),
    await read().catch(() => undefined),
  )
}
