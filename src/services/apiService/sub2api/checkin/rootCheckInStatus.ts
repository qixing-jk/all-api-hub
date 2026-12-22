import { parseDayKey } from "~/utils/core/dayKey"

/** A shared route is insufficient to authorize either claim. Reject mixed completion flags. */
export function isHiyoStatus(data: Record<string, unknown>): data is Record<
  string,
  unknown
> & {
  enabled: boolean
  daily_claimed: boolean
  daily_available: boolean
  can_claim: boolean
  tokens_met: boolean
} {
  return (
    !Object.hasOwn(data, "claimed_today") &&
    typeof data.enabled === "boolean" &&
    typeof data.daily_claimed === "boolean" &&
    typeof data.daily_available === "boolean" &&
    typeof data.can_claim === "boolean" &&
    typeof data.tokens_met === "boolean"
  )
}

/** YBO reports eligibility and completion separately, on its server's business day. */
export function isYboStatus(data: Record<string, unknown>): data is Record<
  string,
  unknown
> & {
  enabled: boolean
  eligible: boolean
  claimed_today: boolean
  server_date: string
} {
  return (
    !Object.hasOwn(data, "daily_claimed") &&
    typeof data.enabled === "boolean" &&
    typeof data.eligible === "boolean" &&
    typeof data.claimed_today === "boolean" &&
    typeof data.server_date === "string" &&
    Boolean(parseDayKey(data.server_date))
  )
}
