import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import { GPTGOD_ENDPOINTS } from "./constants"
import { fetchGptGodUserFacts } from "./index"
import { fetchGptGodEnvelope, withGptGodSession } from "./transport"

export type GptGodRedemptionResult = {
  /** Credits reported by the console, or the wallet delta when it stays silent. */
  creditsGranted: number | null
  /** How the amount was established; null when no amount was observed. */
  source: "reported" | "derived" | null
  message?: string
}

const readCredits = (data: unknown): number | null => {
  if (!isRecord(data)) return null
  const value = data.tokens
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null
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
 * Keep the response amount when present, otherwise derive the wallet delta from
 * the surrounding user-info reads. A readback failure must not turn an accepted
 * code into a reported failure.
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
    // Fail closed: the identity read owns both the account check and the
    // before-balance; never post a one-time code after an unverified session.
    const facts = await fetchGptGodUserFacts(scoped)
    const creditsBefore = facts.credits

    const envelope = await fetchGptGodEnvelope(
      scoped,
      GPTGOD_ENDPOINTS.Redeem,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cdkey }),
      },
    )

    const reported = readReportedGrant(envelope.data)
    if (reported !== null)
      return {
        creditsGranted: reported,
        source: "reported",
        message: successMessage(envelope.msg),
      }

    let creditsGranted: number | null = null
    try {
      const after = await fetchGptGodEnvelope(
        scoped,
        `${GPTGOD_ENDPOINTS.Info}?lite=1`,
      )
      const creditsAfter = readCredits(after.data)
      if (
        creditsBefore !== null &&
        creditsAfter !== null &&
        creditsAfter > creditsBefore
      )
        creditsGranted = creditsAfter - creditsBefore
    } catch {
      // The code was accepted; an unavailable readback leaves the grant unknown.
    }

    return {
      creditsGranted,
      source: creditsGranted === null ? null : "derived",
      message: successMessage(envelope.msg),
    }
  })
}

const successMessage = (message: string) => {
  const trimmed = message.trim()
  return trimmed && trimmed.toLowerCase() !== "ok" ? trimmed : undefined
}
