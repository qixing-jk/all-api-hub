import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { ForeignCheckInContractError } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import { FREE_API_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/freeApiCheckInProtocol"
import {
  TOKEN_FUTURE_CHECK_IN_ENDPOINT,
  TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE,
} from "~/services/apiService/sub2api/checkin/tokenFutureCheckInProtocol"
import {
  USER_CHECK_IN_ENDPOINT,
  USER_CHECK_IN_STATUS_ENDPOINT,
} from "~/services/apiService/sub2api/checkin/userCheckInProtocol"
import { VC_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/vcCheckInProtocol"
import { XINGCHI_CHECK_IN_ENDPOINT } from "~/services/apiService/sub2api/checkin/xingchiCheckInProtocol"
import type { CheckInMethodId } from "~/types/checkIn"
import { parseDayKey } from "~/utils/core/dayKey"

/**
 * Shared verdicts for a structurally valid success DTO read on a status path.
 * `own` confirms the method's own contract; `foreign` is a recognized sibling
 * contract served on the same path (discovery reads it as "not served here",
 * never as an unknown probe); `unknown` covers everything else — payloads that
 * match no registered discriminator, including unregistered methods. Such a
 * payload keeps its parser's current behavior (usually an inconclusive
 * invalid response), because only a recognized contract may claim "this
 * method is not served here".
 */
export const SIBLING_DTO_VERDICTS = {
  Own: "own",
  Foreign: "foreign",
  Mixed: "mixed",
  Unknown: "unknown",
} as const

export type SiblingDtoVerdict =
  (typeof SIBLING_DTO_VERDICTS)[keyof typeof SIBLING_DTO_VERDICTS]

/**
 * Structural fingerprints that distinguish sibling status DTOs served on the
 * same status-path family. Each entry names one registered method's own
 * contract by fields its DTO is observed to carry and the named sibling never
 * does, plus one observed sibling sample the entry must not claim as its own
 * (the bidirectional self-check in the table's tests).
 *
 * Adapters consult these entries instead of hand-writing per-sibling
 * branches, so a new deployment sharing a status path registers one entry
 * here and existing parsers pick up its foreign classification without
 * edits.
 */
export interface SiblingStatusDtoDiscriminator {
  readonly methodId: CheckInMethodId
  /** The status path whose DTO family this entry distinguishes. */
  readonly endpoint: string
  readonly completionField: string
  /** Fields that belong to this method's own status contract alone. */
  readonly ownDtoMatches: (data: Record<string, unknown>) => boolean
  /** An observed sibling sample the entry must not claim as its own. */
  readonly siblingDtoSample: Record<string, unknown>
}

/** Identifies the free-gift status without assuming this is the current day. */
export function isBizDecipherStatusDto(
  data: Record<string, unknown>,
): data is Record<string, unknown> & { date: string; free_claimed: boolean } {
  return (
    typeof data.free_claimed === "boolean" &&
    typeof data.date === "string" &&
    Boolean(parseDayKey(data.date)) &&
    typeof data.balance === "number" &&
    Number.isFinite(data.balance) &&
    typeof data.credit_balance === "number" &&
    Number.isFinite(data.credit_balance)
  )
}

const HANHEGUFEI_ELIGIBILITY_FIELD = "eligible"

/** MemberCheckinView pairs eligibility with a reason and a dated refresh boundary. */
export function isHanhegufeiStatusDto(
  data: Record<string, unknown>,
): data is Record<string, unknown> & {
  eligible: boolean
  reason: string
  day: string
  timezone: string
  next_refresh_at: string
} {
  return (
    typeof data.eligible === "boolean" &&
    typeof data.reason === "string" &&
    typeof data.day === "string" &&
    Boolean(parseDayKey(data.day)) &&
    typeof data.timezone === "string" &&
    data.timezone.length > 0 &&
    typeof data.next_refresh_at === "string" &&
    Number.isFinite(Date.parse(data.next_refresh_at))
  )
}

/** Narrow the VC fingerprint for both sibling classification and its native parser. */
export function isVcStatusDto(data: Record<string, unknown>): data is Record<
  string,
  unknown
> & {
  enabled: boolean
  checked_in: boolean
  date: string
  timezone: string
  resets_at: string
} {
  return (
    typeof data.enabled === "boolean" &&
    typeof data.checked_in === "boolean" &&
    typeof data.date === "string" &&
    Boolean(parseDayKey(data.date)) &&
    typeof data.timezone === "string" &&
    typeof data.resets_at === "string" &&
    Number.isFinite(Date.parse(data.resets_at)) &&
    !Object.hasOwn(data, "checked_in_today") &&
    !Object.hasOwn(data, "today_checked_in") &&
    !Object.hasOwn(data, "claimed_today")
  )
}

/** A foreign TokenFuture status needs the verified calendar, even for a past day. */
function isTokenFutureStatusDto(data: Record<string, unknown>) {
  return (
    typeof data.enabled === "boolean" &&
    typeof data.checked_in === "boolean" &&
    typeof data.server_date === "string" &&
    Boolean(parseDayKey(data.server_date)) &&
    data.timezone === TOKEN_FUTURE_CHECK_IN_RESET_TIME_ZONE
  )
}

const hasFreeApiHistory = (data: Record<string, unknown>) =>
  Array.isArray(data.recent)

const hasRewardBounds = (data: Record<string, unknown>) =>
  typeof data.min_amount === "number" && typeof data.max_amount === "number"

const hasClawhudCalendar = (data: Record<string, unknown>) =>
  typeof data.today === "string" &&
  Boolean(parseDayKey(data.today)) &&
  typeof data.timezone === "string" &&
  data.timezone.length > 0

/**
 * Several deployments serve the `/api/v1/user/checkin(/status)` family with
 * distinct DTOs: FreeAPI and Clawhud read `checked_in_today`, the Genius
 * Programmer fork reads `today_checked_in`. Native FreeAPI and Clawhud
 * responses both carry reward bounds and totals. FreeAPI identifies its
 * history with `recent`; Clawhud identifies its calendar with `today`
 * and `timezone`. Without those fields, a response matches both reduced
 * fingerprints only when it has both bounds and totals. A response with
 * just `{enabled, checked_in_today}` stays unknown.
 * Xingchi reads `claimed_today` on the shared path.
 * BizDecipher distinguishes its free gift with `free_claimed` and separate wallets.
 */
export const SIBLING_STATUS_DTO_DISCRIMINATORS = [
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
    endpoint: USER_CHECK_IN_ENDPOINT,
    completionField: HANHEGUFEI_ELIGIBILITY_FIELD,
    ownDtoMatches: isHanhegufeiStatusDto,
    siblingDtoSample: {
      enabled: true,
      checked_in: false,
      date: "2026-12-22",
      timezone: "Asia/Shanghai",
    },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
    endpoint: VC_CHECK_IN_ENDPOINT,
    completionField: "checked_in",
    ownDtoMatches: isVcStatusDto,
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
    endpoint: TOKEN_FUTURE_CHECK_IN_ENDPOINT,
    completionField: "checked_in",
    ownDtoMatches: isTokenFutureStatusDto,
    siblingDtoSample: { enabled: true, claimed_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    endpoint: USER_CHECK_IN_STATUS_ENDPOINT,
    completionField: "checked_in_today",
    ownDtoMatches: (data) =>
      !Object.hasOwn(data, "enabled") &&
      typeof data.unlocked === "boolean" &&
      typeof data.checked_in_today === "boolean" &&
      typeof data.invite_required === "number" &&
      Number.isFinite(data.invite_required) &&
      data.invite_required >= 0 &&
      typeof data.redeem_required === "number" &&
      Number.isFinite(data.redeem_required) &&
      data.redeem_required >= 0 &&
      typeof data.today === "string" &&
      Boolean(parseDayKey(data.today)) &&
      typeof data.timezone === "string" &&
      !Object.hasOwn(data, "today_checked_in") &&
      !Object.hasOwn(data, "claimed_today"),
    siblingDtoSample: {
      enabled: true,
      checked_in_today: false,
      total_count: 1,
      total_amount: 0.1,
    },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn,
    endpoint: XINGCHI_CHECK_IN_ENDPOINT,
    completionField: "claimed_today",
    ownDtoMatches: (data) =>
      typeof data.enabled === "boolean" &&
      typeof data.claimed_today === "boolean",
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
    endpoint: USER_CHECK_IN_STATUS_ENDPOINT,
    completionField: "free_claimed",
    ownDtoMatches: isBizDecipherStatusDto,
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
    endpoint: FREE_API_CHECK_IN_ENDPOINT,
    completionField: "checked_in_today",
    ownDtoMatches: (data) =>
      typeof data.enabled === "boolean" &&
      typeof data.checked_in_today === "boolean" &&
      hasRewardBounds(data) &&
      (hasFreeApiHistory(data) || !hasClawhudCalendar(data)),
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
    endpoint: USER_CHECK_IN_STATUS_ENDPOINT,
    completionField: "checked_in_today",
    ownDtoMatches: (data) => {
      if (
        typeof data.enabled !== "boolean" ||
        typeof data.checked_in_today !== "boolean"
      )
        return false
      const hasTotals =
        typeof data.total_count === "number" &&
        typeof data.total_amount === "number"
      return hasClawhudCalendar(data)
        ? hasTotals || hasRewardBounds(data)
        : hasTotals && !hasFreeApiHistory(data)
    },
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
  {
    methodId: AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
    endpoint: USER_CHECK_IN_STATUS_ENDPOINT,
    completionField: "today_checked_in",
    ownDtoMatches: (data) =>
      typeof data.enabled === "boolean" &&
      typeof data.today_checked_in === "boolean" &&
      Array.isArray(data.recent_records),
    siblingDtoSample: { enabled: true, checked_in_today: false },
  },
] as const satisfies readonly SiblingStatusDtoDiscriminator[]

const completionFields = [
  ...new Set(
    SIBLING_STATUS_DTO_DISCRIMINATORS.map((entry) => entry.completionField),
  ),
]
const hasMixedCompletionFields = (data: Record<string, unknown>) =>
  completionFields.filter((field) =>
    // Eligibility alone is not a completion flag on other forks.
    field === HANHEGUFEI_ELIGIBILITY_FIELD
      ? isHanhegufeiStatusDto(data)
      : Object.hasOwn(data, field),
  ).length > 1

const partialStatusSiblings = new Set<CheckInMethodId>([
  AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
  AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
])

/** Classify one response while preserving the owning parser's partial DTO rules. */
function classifyStatusFor(
  entry: SiblingStatusDtoDiscriminator,
  data: Record<string, unknown>,
): SiblingDtoVerdict {
  if (hasMixedCompletionFields(data)) return SIBLING_DTO_VERDICTS.Mixed
  const [match, conflictingMatch] = SIBLING_STATUS_DTO_DISCRIMINATORS.filter(
    (candidate) => candidate.ownDtoMatches(data),
  )
  if (conflictingMatch) return SIBLING_DTO_VERDICTS.Mixed
  if (match === entry) return SIBLING_DTO_VERDICTS.Own
  // FreeAPI and Clawhud can share partial enabled-status DTOs. Huihui also
  // uses checked_in_today, but its unlocked status is a distinct contract.
  if (
    match &&
    partialStatusSiblings.has(entry.methodId) &&
    partialStatusSiblings.has(match.methodId)
  )
    return SIBLING_DTO_VERDICTS.Unknown
  return match ? SIBLING_DTO_VERDICTS.Foreign : SIBLING_DTO_VERDICTS.Unknown
}

/** Reject mixed status fields and recognize foreign DTOs before native parsing. */
export function assertCompatibleSiblingStatusDto(
  methodId: (typeof SIBLING_STATUS_DTO_DISCRIMINATORS)[number]["methodId"],
  data: Record<string, unknown>,
  invalidResponse: (endpoint: string) => Error,
) {
  const entry = SIBLING_STATUS_DTO_DISCRIMINATORS.find(
    (entry) => entry.methodId === methodId,
  )!
  const verdict = classifyStatusFor(entry, data)
  if (verdict === SIBLING_DTO_VERDICTS.Mixed)
    throw invalidResponse(entry.endpoint)
  if (verdict === SIBLING_DTO_VERDICTS.Foreign)
    throw new ForeignCheckInContractError(entry.endpoint, data)
}

/** Returns discriminator entries, optionally narrowed to one method's own. */
export function getCheckInFamilyDiscriminators(
  methodId?: CheckInMethodId,
): readonly SiblingStatusDtoDiscriminator[] {
  if (methodId === undefined) return SIBLING_STATUS_DTO_DISCRIMINATORS
  return SIBLING_STATUS_DTO_DISCRIMINATORS.filter(
    (entry) => entry.methodId === methodId,
  )
}

/**
 * Classifies one success-envelope `data` against `methodId`'s registered
 * sibling table. Parsers keep authority over the `own` case; this helper's
 * `foreign` answer is what feeds `ForeignCheckInContractError`.
 */
export function classifySiblingStatusDto(
  methodId: CheckInMethodId | undefined,
  data: Record<string, unknown>,
): SiblingDtoVerdict {
  if (methodId === undefined) return SIBLING_DTO_VERDICTS.Unknown
  const ownEntry = SIBLING_STATUS_DTO_DISCRIMINATORS.find(
    (entry) => entry.methodId === methodId,
  )
  return ownEntry
    ? classifyStatusFor(ownEntry, data)
    : SIBLING_DTO_VERDICTS.Unknown
}
