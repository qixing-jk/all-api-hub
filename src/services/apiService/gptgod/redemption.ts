import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import { GPTGOD_ENDPOINTS } from "./constants"
import { fetchGptGodUserFacts } from "./index"
import { fetchGptGodEnvelope, withGptGodSession } from "./transport"

export type GptGodRedemptionResult = {
  /** Credits explicitly reported by the redemption response. */
  creditsGranted: number | null
  /** How the amount was established; null when no amount was observed. */
  source: "reported" | null
  message?: string
}

/** The check-in and CDKey responses use `credits`; never read a wallet total as a grant. */
const readReportedGrant = (data: unknown): number | null => {
  if (typeof data === "number" && Number.isFinite(data) && data > 0) return data
  if (!isRecord(data)) return null
  for (const key of ["credits", "amount"] as const) {
    const value = data[key]
    if (typeof value === "number" && Number.isFinite(value) && value > 0)
      return value
  }
  return null
}

/**
 * Redeems one CDKey on the authenticated console.
 *
 * The saved Cookie is first checked against the live console identity through
 * the same facts read used by native key operations. A mismatch or an
 * unreadable identity stops before the one-time code can reach another account.
 *
 * The console posts `{cdkey}` to `/api/user/cdkey/use` and only refreshes the
 * account afterwards; a success envelope is not guaranteed to report the grant.
 * Other wallet activity can change the balance during the request, so a
 * wallet delta cannot establish the grant.
 */
export async function redeemGptGodCode(
  request: ApiServiceRequest,
  code: string,
): Promise<GptGodRedemptionResult> {
  const cdkey = code.trim()
  if (!cdkey)
    throw new ApiError(
      t("redemptionAssist:messages.redeemFailed"),
      undefined,
      GPTGOD_ENDPOINTS.Redeem,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  if (!String(request.auth.userId ?? "").trim())
    throw new ApiError(
      "GPT-GOD account identity unavailable",
      undefined,
      GPTGOD_ENDPOINTS.Redeem,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )

  return withGptGodSession(request, async (scoped) => {
    await fetchGptGodUserFacts(scoped)

    const envelope = await fetchGptGodEnvelope(
      scoped,
      GPTGOD_ENDPOINTS.Redeem,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cdkey }),
      },
    )

    const creditsGranted = readReportedGrant(envelope.data)
    return {
      creditsGranted,
      source: creditsGranted === null ? null : "reported",
      message: successMessage(envelope.msg),
    }
  })
}

const successMessage = (message: string) => {
  const trimmed = message.trim()
  return trimmed && trimmed.toLowerCase() !== "ok" ? trimmed : undefined
}
