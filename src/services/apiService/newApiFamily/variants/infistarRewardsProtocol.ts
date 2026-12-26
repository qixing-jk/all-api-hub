import { isRecord } from "~/utils/core/object"

export const INFISTAR_REWARDS_ORIGIN = "https://infistar.cc"
export const INFISTAR_REWARDS_STATUS = "/api/user/rewards"
export const INFISTAR_REWARDS_CHECKIN = "/api/user/rewards/checkin"
export const INFISTAR_REWARDS_PAGE = "/console/rewards#rw-checkin"

export const INFISTAR_REWARD_STATES = {
  PaymentRequired: "paymentRequired",
  Checked: "checked",
  Blocked: "blocked",
  Exhausted: "exhausted",
  /** Eligible, unclaimed today and not restricted: the Rewards Center shows the claim button. */
  Manual: "manual",
} as const

/** Match the native CTA order. Missing switches must never imply eligibility. */
export function readInfistarRewardState(data: unknown) {
  if (!isRecord(data) || typeof data.eligible !== "boolean") return
  if (!data.eligible) return INFISTAR_REWARD_STATES.PaymentRequired
  if (typeof data.checked_today !== "boolean") return
  if (data.checked_today) return INFISTAR_REWARD_STATES.Checked
  if (typeof data.reward_blocked !== "boolean") return
  if (data.reward_blocked) return INFISTAR_REWARD_STATES.Blocked
  if (typeof data.budget_used_up !== "boolean") return
  return data.budget_used_up
    ? INFISTAR_REWARD_STATES.Exhausted
    : INFISTAR_REWARD_STATES.Manual
}

/**
 * Claim response data read by the Rewards Center frontend.
 *
 * The native page posts `null` to `INFISTAR_REWARDS_CHECKIN` with the dashboard
 * access token and shows `data.amount` as the credited balance (plus the
 * streak fields). No reward amount is inferred from missing or non-positive
 * values.
 */
export interface InfistarRewardsCheckinData {
  amount?: number
  streak?: number
  streak_bonus?: number
}

/** Native credit amount credited by one confirmed claim (CNY-denominated). */
export function readInfistarRewardAmount(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined
}
