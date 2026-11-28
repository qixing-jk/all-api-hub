import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import {
  invalidTeamorouterResponse,
  parseNonNegativeInteger,
  parseUsdAmount,
} from "./parsing"
import { fetchTeamorouterPayload } from "./transport"

export type TeamorouterInvite = {
  /** Short invitation code; `^[A-Za-z0-9]+$` on this deployment. */
  code: string
  /** Native share URL supplied by the provider, kept verbatim. */
  inviteUrl: string
  invitedCount: number
  /** Cashback already earned from referrals, in USD. */
  totalRewardUsd: number
}

/**
 * Reads the referral summary. The payload is raw (no envelope) and already
 * carries the canonical share URL, so the extension never rebuilds the link.
 * Retrieving the link does not enrol referrals, move balances or withdraw.
 */
export async function fetchTeamorouterInvite(
  request: ApiServiceRequest,
): Promise<TeamorouterInvite> {
  const endpoint = TEAMO_ROUTER_ENDPOINTS.Referrals
  const data = await fetchTeamorouterPayload(request, endpoint)
  if (!isRecord(data)) return invalidTeamorouterResponse(endpoint)
  const code =
    typeof data.invite_code === "string" ? data.invite_code.trim() : ""
  const inviteUrl =
    typeof data.invite_url === "string" ? data.invite_url.trim() : ""
  if (!code || !inviteUrl) return invalidTeamorouterResponse(endpoint)
  let parsedUrl: URL
  try {
    parsedUrl = new URL(inviteUrl)
  } catch {
    return invalidTeamorouterResponse(endpoint)
  }
  if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:")
    return invalidTeamorouterResponse(endpoint)
  return {
    code,
    inviteUrl: parsedUrl.toString(),
    invitedCount: parseNonNegativeInteger(data.total_invited_users) ?? 0,
    totalRewardUsd: parseUsdAmount(data.total_reward_amount_usd) ?? 0,
  }
}
