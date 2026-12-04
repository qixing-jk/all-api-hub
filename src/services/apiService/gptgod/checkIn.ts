import { ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { GPTGOD_ENDPOINTS, GPTGOD_RESPONSE_CODES } from "./constants"
import { fetchGptGodUserFacts } from "./index"
import {
  fetchGptGodEnvelope,
  invalidGptGodResponse,
  withGptGodSession,
} from "./transport"

/** Read today's authoritative check-in flag from the authenticated console. */
export async function fetchCheckInStatus(request: ApiServiceRequest) {
  const facts = await fetchGptGodUserFacts(request)
  return facts.checkedInToday
}

/**
 * The deployment answers a repeated check-in with HTTP 429 and
 * `{code:-29,msg:"今天已经签到过了"}`. A bare 429 is also the site's rate-limit
 * status, so both the status and the site's own duplicate wording are required.
 */
const isAlreadyCheckedIn = (error: unknown) =>
  error instanceof ApiError &&
  (error.statusCode === 429 ||
    error.upstreamCode === String(GPTGOD_RESPONSE_CODES.AlreadyCheckedIn)) &&
  /今天已经签到|已经签到|already/i.test(error.message)

/**
 * Check once, send once. The console also builds a client-side `_px` proof from
 * an obfuscated function returned by `/api/user/register-config`, but the
 * deployment accepted an empty body on 2026-10-28, so the extension never
 * evaluates provider-supplied code.
 */
export async function performCheckIn(request: ApiServiceRequest) {
  return withGptGodSession(request, async (request) => {
    if (await fetchCheckInStatus(request))
      return { alreadyChecked: true as const }

    let envelope: { data: unknown; msg: string }
    try {
      envelope = await fetchGptGodEnvelope(request, GPTGOD_ENDPOINTS.Checkin, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
      })
    } catch (error) {
      if (isAlreadyCheckedIn(error)) return { alreadyChecked: true as const }
      throw error
    }

    const data = envelope.data
    const credits =
      data && typeof data === "object" && "credits" in data
        ? (data as { credits?: unknown }).credits
        : undefined
    if (
      credits !== undefined &&
      (typeof credits !== "number" || !Number.isFinite(credits) || credits <= 0)
    )
      throw invalidGptGodResponse(GPTGOD_ENDPOINTS.Checkin)

    // Credits are a native asset with no cash conversion, so the granted amount
    // is preserved as an atomic credit count instead of monetary quota.
    return {
      alreadyChecked: false as const,
      data,
      message: envelope.msg || undefined,
      credits: typeof credits === "number" ? credits : undefined,
    }
  })
}
