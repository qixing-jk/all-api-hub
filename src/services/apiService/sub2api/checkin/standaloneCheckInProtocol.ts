import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { getCheckInDayDispatchDeadline } from "~/services/checkin/statusObservation"
import { isRecord } from "~/utils/core/object"

import { getChatflowsCheckInPeriodBounds } from "./chatflowsCheckInProtocol"

export const STANDALONE_CHECK_IN_STATUS_ENDPOINT = "/api/checkin/status"
export const STANDALONE_CHECK_IN_ENDPOINT = "/api/checkin"
export const OMNIAI_RESET_TIME_ZONE = "Asia/Shanghai"

export const STANDALONE_CALENDARS = {
  Chatflows: "chatflows",
  OmniAi: "omniai",
  Hqb: "hqb",
} as const

export const STANDALONE_CHECK_IN_CODES = {
  Success: 0,
  Unauthorized: 401,
  Forbidden: 403,
  Conflict: 409,
} as const

export const STANDALONE_CLAIM_KINDS = {
  Applied: "applied",
  AlreadyChecked: "already_checked",
  Duplicate: "duplicate",
  Paused: "paused",
  Denied: "denied",
} as const

/** A timezone-less timestamp would be interpreted in the browser's local zone. */
export function hasStandaloneTimestampZone(value: unknown): value is string {
  return typeof value === "string" && /(?:Z|[+-]\d{2}:\d{2})$/i.test(value)
}

/** ChatflowsAI keeps the original receipt. OmniAi compares canonical decimals. */
export function readStandaloneClaimAmount(raw: unknown) {
  if (typeof raw !== "number" && typeof raw !== "string") return
  const amount = parseDecimal(raw)
  if (amount !== undefined && compareDecimal(amount, "0") >= 0)
    return { raw, normalized: amount }
}

/** All readers must accept the same absent or null message on a shared status GET. */
export function withStandaloneCheckInMessage(
  envelope: Record<string, unknown>,
) {
  return { ...envelope, message: envelope.message ?? "" }
}

/** The profile widget exposes a preview before submission and the amount received afterward. */
function readHqbWidget(data: Record<string, unknown>, observedAt: number) {
  const { config, enabled, checked, today_amount: todayAmount } = data
  if (
    "period_key" in data ||
    "next_reset_at" in data ||
    "can_checkin" in data ||
    "checked_in" in data ||
    typeof enabled !== "boolean" ||
    typeof checked !== "boolean" ||
    !isRecord(config) ||
    typeof config.enabled !== "boolean" ||
    typeof config.mode !== "string" ||
    typeof todayAmount !== "number" ||
    !Number.isFinite(todayAmount) ||
    ![data.streak, data.balance, data.month_count, data.total_days].every(
      Number.isFinite,
    )
  )
    return
  return {
    kind: STANDALONE_CALENDARS.Hqb,
    observedAt,
    enabled: enabled && config.enabled,
    checkedInToday: checked,
    todayAmount,
  }
}

/**
 * The widget has no calendar. Reject mixed widget data before testing the
 * two dated calendars, whose period keys can coincide after Beijing noon.
 */
export function readStandaloneCheckInPeriod(data: Record<string, unknown>) {
  const observedAt = Date.now()
  if ("checked" in data && "config" in data)
    return readHqbWidget(data, observedAt)

  const { period_key: periodKey, next_reset_at, can_checkin } = data
  if (
    typeof periodKey !== "string" ||
    typeof next_reset_at !== "string" ||
    typeof can_checkin !== "boolean"
  )
    return
  const nextResetAt = Date.parse(next_reset_at)
  const noon = getChatflowsCheckInPeriodBounds(observedAt)
  if (periodKey === noon.periodKey && nextResetAt === noon.nextResetAt) {
    if ("enabled" in data && "checked_in" in data) return
    return {
      kind: STANDALONE_CALENDARS.Chatflows,
      observedAt,
      periodKey,
      nextResetAt,
      enabled: true,
      checkedInToday: !can_checkin,
    }
  }

  // sub.omniai.cc/checkin/calendar.js renders these three flags independently.
  const { enabled, checked_in, history } = data
  if (
    typeof enabled !== "boolean" ||
    typeof checked_in !== "boolean" ||
    can_checkin !== (enabled && !checked_in) ||
    data.month !== periodKey.slice(0, 7) ||
    !Array.isArray(history) ||
    !hasStandaloneTimestampZone(next_reset_at) ||
    !(nextResetAt > observedAt) ||
    nextResetAt !==
      getCheckInDayDispatchDeadline(
        periodKey,
        OMNIAI_RESET_TIME_ZONE,
        observedAt,
      )
  )
    return
  const record = history.find(
    (entry: unknown): entry is Record<string, unknown> =>
      isRecord(entry) && entry.date === periodKey,
  )
  if (!checked_in && record) return
  return {
    kind: STANDALONE_CALENDARS.OmniAi,
    observedAt,
    periodKey,
    nextResetAt,
    enabled,
    checkedInToday: checked_in,
    record,
  }
}
