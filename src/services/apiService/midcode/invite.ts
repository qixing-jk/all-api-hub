import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import { MIDCODE_ENDPOINTS } from "./constants"
import { fetchMidcodeIdentity } from "./identity"
import { fetchMidcodeData, invalidMidcodeResponse } from "./transport"

export type MidcodeInvite = {
  code: string
  /** Shareable register URL on the account's own deployment origin. */
  inviteUrl: string
  invitedCount: number
  /** Frozen referral commission, in native credits (1,000,000 per CNY). */
  frozenBalance: number
  canBind: boolean
  raw: unknown
}

/**
 * The console builds the shareable link as `${origin}/register?ref=<code>`
 * (verified in `UserInvitePage`), so the saved origin decides the host.
 * Commission unfreeze and withdrawal stay separate native flows.
 */
export async function fetchMidcodeInvite(
  request: ApiServiceRequest,
): Promise<MidcodeInvite> {
  const endpoint = MIDCODE_ENDPOINTS.Invite
  await fetchMidcodeIdentity(request)
  const data = await fetchMidcodeData(request, endpoint)
  if (
    !isRecord(data) ||
    typeof data.invite_code !== "string" ||
    !data.invite_code.trim()
  )
    return invalidMidcodeResponse(endpoint)
  const code = data.invite_code.trim()
  const origin = new URL(request.baseUrl).origin
  const number = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0
  return {
    code,
    inviteUrl: `${origin}/register?ref=${encodeURIComponent(code)}`,
    invitedCount: number(data.invite_count),
    frozenBalance: number(data.frozen_balance),
    canBind: data.can_bind === true,
    raw: data,
  }
}
