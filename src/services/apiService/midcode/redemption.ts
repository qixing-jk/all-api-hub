import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { MIDCODE_ENDPOINTS } from "./constants"
import { fetchMidcodeIdentity } from "./identity"
import { fetchMidcodeObject, invalidMidcodeResponse } from "./transport"

/** The console answers a redeemed card with the granted native credit. */
export type MidcodeRedemption = { creditsGranted: number }

/**
 * Applies one card code exactly once. The console's `POST /api/user/cards/redeem`
 * (FanAPI `handler.RedeemCard`) answers `{credits}` and credits the account
 * balance immediately; a rejected code answers an `{error}` body with a 4xx
 * status. Verify the credential belongs to the selected saved account before
 * consuming the card. A lost response is never replayed; the caller surfaces
 * the uncertain outcome and the user re-checks the balance.
 */
export async function redeemMidcodeCode(
  request: ApiServiceRequest,
  code: string,
): Promise<MidcodeRedemption> {
  const trimmed = code.trim()
  if (!trimmed) return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Redeem)
  await fetchMidcodeIdentity(request)
  const body = await fetchMidcodeObject(request, MIDCODE_ENDPOINTS.Redeem, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: trimmed }),
  })
  const credits = body.credits
  if (typeof credits !== "number" || !Number.isFinite(credits) || credits < 0)
    return invalidMidcodeResponse(MIDCODE_ENDPOINTS.Redeem)
  return { creditsGranted: credits }
}
