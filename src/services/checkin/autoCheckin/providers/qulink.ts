import {
  CHECK_IN_METHOD_AVAILABILITIES,
  CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_METHOD_TODAY_STATUSES,
} from "~/constants/checkIn"
import {
  AWARD_FULFILLMENT,
  AWARD_TARGETS,
} from "~/services/amounts/financialConstants"
import { isQulinkBaseUrl } from "~/services/apiService/newApiFamily/dialect"
import { QULINK_POINTS_ASSET } from "~/services/apiService/newApiFamily/quotaAsset"
import { newApiFamilyRequests } from "~/services/apiService/newApiFamily/request"
import {
  QULINK_DAY_MS,
  QULINK_DAY_TIME_ZONE,
  QULINK_PREVIEW_HEADER,
  qulinkDay,
  qulinkMutationRequest,
} from "~/services/apiService/newApiFamily/variants/qulinkPoints"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { accountAward } from "~/services/checkin/autoCheckin/awards"
import {
  CHECK_IN_CONFIRMATION_KINDS,
  withCheckInConfirmation,
} from "~/services/checkin/autoCheckin/confirmation"
import type { AutoCheckinProviderContext } from "~/services/checkin/autoCheckin/providers/contracts"
import { createCheckInRequest } from "~/services/checkin/autoCheckin/providers/newApiProtocol"
import type { AutoCheckinProviderOutcome } from "~/services/checkin/autoCheckin/providers/types"
import {
  isCheckInObservationCurrent,
  readDayStableCheckInObservation,
} from "~/services/checkin/statusObservation"
import { type SiteAccount } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { CheckInMethodStatus } from "~/types/checkIn"

const CHECK_IN_ENDPOINT = "/api/points/check-in"
const QULINK_REWARD_POINTS = 10
const MAX_PREVIEW_TOKEN_LENGTH = 4096

interface QulinkCheckInState {
  day?: unknown
  timeZone?: unknown
  rewardPoints?: unknown
  checkedIn?: unknown
  claimedAt?: unknown
  serverTime?: unknown
  nextCheckInAt?: unknown
  token?: unknown
  claimed?: unknown
}

/** Validated page state used to inspect status or submit the matching claim. */
interface QulinkCheckInPreview {
  day: string
  rewardPoints: typeof QULINK_REWARD_POINTS
  checkedIn: boolean
  claimedAt: string | null
  serverTime: string
  token: string
}

/** Reject partial or incompatible Qulink status and claim responses. */
function readQulinkCheckInPreview(
  value: unknown,
  previousToken?: string,
): QulinkCheckInPreview | undefined {
  if (!value || typeof value !== "object") return undefined
  const state = value as QulinkCheckInState
  const serverTime = Date.parse(String(state.serverTime ?? ""))
  const nextCheckInAt = Date.parse(String(state.nextCheckInAt ?? ""))
  const day = state.day
  const token = typeof state.token === "string" ? state.token : previousToken
  if (
    !Number.isFinite(serverTime) ||
    !Number.isFinite(nextCheckInAt) ||
    typeof day !== "string" ||
    !/^20\d{2}-\d{2}-\d{2}$/.test(day) ||
    qulinkDay(serverTime) !== day ||
    state.timeZone !== QULINK_DAY_TIME_ZONE ||
    state.rewardPoints !== QULINK_REWARD_POINTS ||
    typeof state.checkedIn !== "boolean" ||
    nextCheckInAt <= serverTime ||
    nextCheckInAt - serverTime > QULINK_DAY_MS ||
    typeof token !== "string" ||
    token.length === 0 ||
    token.length > MAX_PREVIEW_TOKEN_LENGTH ||
    (state.checkedIn === true &&
      !Number.isFinite(Date.parse(String(state.claimedAt ?? ""))))
  ) {
    return undefined
  }

  return {
    day,
    rewardPoints: QULINK_REWARD_POINTS,
    checkedIn: state.checkedIn,
    claimedAt: state.checkedIn ? String(state.claimedAt) : null,
    serverTime: String(state.serverTime),
    token,
  }
}

/** Identify accounts whose native check-in is implemented by the points API. */
export function isQulinkCheckInAccount(account: SiteAccount): boolean {
  return isQulinkBaseUrl(account.site_url)
}

/** Read and validate Qulink's read-only daily claim preview. */
async function fetchQulinkCheckInPreview(
  request: ApiServiceRequest,
  signal?: AbortSignal,
): Promise<QulinkCheckInPreview | undefined> {
  const response = await newApiFamilyRequests.payload<QulinkCheckInState>(
    request,
    {
      endpoint: CHECK_IN_ENDPOINT,
      ...(signal ? { options: { signal } } : {}),
    },
  )
  return readQulinkCheckInPreview(response)
}

/** Project the preview into the shared automatic check-in status contract. */
export async function getQulinkCheckInStatus(input: {
  account: SiteAccount
  observedAt: number
  signal?: AbortSignal
  request?: ApiServiceRequest
}): Promise<CheckInMethodStatus | undefined> {
  const startedAt = Date.now()
  const request = input.request ?? createCheckInRequest(input.account)
  const stable = await readDayStableCheckInObservation(
    () => fetchQulinkCheckInPreview(request, input.signal),
    QULINK_DAY_TIME_ZONE,
  )
  if (!stable) return undefined
  const observedAt = isCheckInObservationCurrent(
    startedAt,
    QULINK_DAY_TIME_ZONE,
    stable.observedAt,
  )
    ? input.observedAt
    : stable.observedAt
  return toQulinkStatus(stable.observation, observedAt)
}

/** Use the deployment's calendar for both discovery and final readback. */
function toQulinkStatus(
  preview: QulinkCheckInPreview,
  observedAt: number,
): CheckInMethodStatus {
  return {
    outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Known,
    availability: CHECK_IN_METHOD_AVAILABILITIES.Enabled,
    resetTimeZone: QULINK_DAY_TIME_ZONE,
    today: preview.checkedIn
      ? CHECK_IN_METHOD_TODAY_STATUSES.Checked
      : CHECK_IN_METHOD_TODAY_STATUSES.NotChecked,
    evidence: {
      source: CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES.Probe,
      observedAt,
    },
  }
}

/** Keep the grant on the server's day even when the reply arrives after midnight. */
function confirmedClaim(
  account: SiteAccount,
  preview: QulinkCheckInPreview,
  outcome: "claimed" | "readback" | "existing",
) {
  const { day, rewardPoints, checkedIn, claimedAt } = preview
  const data = { day, rewardPoints, checkedIn, claimedAt }
  const confirmation = {
    kind: CHECK_IN_CONFIRMATION_KINDS.Response,
    completedAt: Date.parse(claimedAt ?? preview.serverTime),
    resetTimeZone: QULINK_DAY_TIME_ZONE,
  } as const
  if (outcome === "existing")
    return withCheckInConfirmation(
      account,
      { status: CHECKIN_RESULT_STATUS.ALREADY_CHECKED, data },
      confirmation,
    )
  return withCheckInConfirmation(
    account,
    {
      // A checked readback confirms the day's reward, not which client claimed it.
      status:
        outcome === "claimed"
          ? CHECKIN_RESULT_STATUS.SUCCESS
          : CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
      awards: [
        accountAward(account, {
          id: "daily-checkin",
          operation: CHECK_IN_ENDPOINT,
          field: "rewardPoints",
          value: rewardPoints,
          asset: QULINK_POINTS_ASSET,
          contractVersion: "qulink-points-check-in:1",
          fulfillment: AWARD_FULFILLMENT.Credited,
          target: AWARD_TARGETS.Wallet,
          event: { namespace: "new-api-checkin-day", id: day },
        }),
      ],
      data,
    },
    confirmation,
  )
}

/** Claim only an eligible preview, using its one-time request token. */
export async function performQulinkCheckIn(
  account: SiteAccount,
  context: AutoCheckinProviderContext,
): Promise<AutoCheckinProviderOutcome> {
  const request = createCheckInRequest(
    account,
    context.tempWindowRequestSource,
    context.protectionBypassExecution,
  )
  const preview = await fetchQulinkCheckInPreview(request)
  const failed = {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
  } as const
  if (!preview) return failed
  if (preview.checkedIn) return confirmedClaim(account, preview, "existing")
  if (
    context.beforeRecoveredMutation &&
    !(await context.beforeRecoveredMutation())
  )
    return {
      status: CHECKIN_RESULT_STATUS.SKIPPED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
    }

  let result: QulinkCheckInState | undefined
  try {
    result = await newApiFamilyRequests.payload<QulinkCheckInState>(
      // Qulink rejects Cookie submissions from the extension origin with HTTP 403.
      {
        ...qulinkMutationRequest(request),
        observer: context.mutationLifecycle,
      },
      {
        endpoint: CHECK_IN_ENDPOINT,
        options: {
          method: "POST",
          body: "{}",
          headers: { [QULINK_PREVIEW_HEADER]: preview.token },
        },
      },
    )
  } catch (error) {
    if (context.mutationLifecycle?.dispatched === false) throw error
  }
  // Only the provider can bind a readback to the preview day. A generic second
  // GET could turn tomorrow's status into a verdict on yesterday's claim.
  const response = readQulinkCheckInPreview(result, preview.token)
  const hasReceipt =
    response?.day === preview.day && typeof result?.claimed === "boolean"
  const finalStatus = hasReceipt
    ? response
    : await fetchQulinkCheckInPreview(request).catch(() => undefined)
  if (finalStatus?.day !== preview.day) {
    return withCheckInConfirmation(
      account,
      {
        status: CHECKIN_RESULT_STATUS.UNCERTAIN,
        reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
      },
      {
        kind: CHECK_IN_CONFIRMATION_KINDS.Unavailable,
        attempt: {
          startedAt: Date.parse(preview.serverTime),
          resetTimeZone: QULINK_DAY_TIME_ZONE,
        },
      },
    )
  }
  if (finalStatus.checkedIn)
    return confirmedClaim(
      account,
      finalStatus,
      !hasReceipt ? "readback" : result?.claimed ? "claimed" : "existing",
    )
  return withCheckInConfirmation(account, failed, {
    kind: CHECK_IN_CONFIRMATION_KINDS.Observed,
    status: toQulinkStatus(finalStatus, Date.now()),
    serverTime: Date.parse(finalStatus.serverTime),
  })
}
