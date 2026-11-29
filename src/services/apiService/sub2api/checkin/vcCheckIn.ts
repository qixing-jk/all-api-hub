import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { compareDecimal, parseDecimal } from "~/services/amounts/decimal"
import { fetchSub2ApiPublicSettings } from "~/services/apiService/sub2api/account/publicSettings"
import { executeAuthenticatedSub2ApiRequest } from "~/services/apiService/sub2api/auth/authLifecycle"
import { createCheckInCodeEnvelopeParser } from "~/services/apiService/sub2api/checkin/codeEnvelope"
import { ForeignCheckInContractError } from "~/services/apiService/sub2api/checkin/foreignCheckInContract"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import {
  classifySiblingStatusDto,
  isVcStatusDto,
  SIBLING_DTO_VERDICTS,
} from "~/services/apiService/sub2api/checkin/siblingStatusContracts"
import {
  PASSIVE_CHECK_IN_AUTH,
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "~/services/apiService/sub2api/checkin/statusAuthentication"
import {
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import {
  createVcCheckInStatusEndpoint,
  VC_CHECK_IN_ENDPOINT,
  VC_CHECK_IN_RESULT_KINDS,
} from "~/services/apiService/sub2api/checkin/vcCheckInProtocol"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { isRecord } from "~/utils/core/object"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("VC")

/** VC dashboard contract, observed at sub.vcnovb.cn on 2026-11-29. Discovery never renews authentication. */
export function fetchVcCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
) {
  return readAuthenticatedCheckInStatus(
    request,
    VC_CHECK_IN_ENDPOINT,
    readVcStatus,
    auth,
  )
}

/** Read only with the transport already bound to this account. */
async function readVcStatus(authenticated: ApiServiceRequest) {
  const observedAt = Date.now()
  const data = parseEnvelopeData(
    await fetchApiResponse(authenticated, {
      endpoint: createVcCheckInStatusEndpoint(),
      options: { method: "GET", cache: "no-store" },
    }),
    VC_CHECK_IN_ENDPOINT,
  )
  if (!isVcStatusDto(data)) {
    if (
      classifySiblingStatusDto(AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn, data) ===
        SIBLING_DTO_VERDICTS.Foreign &&
      !Object.hasOwn(data, "checked_in")
    )
      throw new ForeignCheckInContractError(VC_CHECK_IN_ENDPOINT, data)
    throw invalidResponse(VC_CHECK_IN_ENDPOINT)
  }
  const resetTimeZone = data.timezone
  try {
    if (
      [observedAt, Date.now()].some(
        (instant) =>
          getDayKeyFromUnixSeconds(instant / 1000, resetTimeZone) !== data.date,
      )
    )
      throw invalidResponse(VC_CHECK_IN_ENDPOINT)
  } catch {
    throw invalidResponse(VC_CHECK_IN_ENDPOINT)
  }
  return {
    enabled: data.enabled,
    checkedInToday: data.checked_in,
    observedAt,
    resetTimeZone,
    day: data.date,
    resetsAt: Date.parse(data.resets_at),
  }
}

/** Public settings only gate the claim. A failure cannot disprove the native status contract. */
async function requiresVcManualVerification(request: ApiServiceRequest) {
  try {
    const settings = await fetchSub2ApiPublicSettings(request)
    const flags = [
      settings?.turnstile_enabled,
      settings?.tencent_captcha_enabled,
      settings?.aliyun_captcha_enabled,
    ]
    if (flags.includes(true)) return true
    if (flags.every((flag) => flag === false)) return false
  } catch {
    // Keep public configuration errors outside the authenticated status contract.
  }
  throw new Sub2ApiCheckInRecoveryBlockedError(
    SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
  )
}

/** Recheck eligibility and the native day immediately before a single, non-replayed gift claim. */
export function performVcCheckIn(
  request: ApiServiceRequest,
  options: {
    revalidateAccount?: () => Promise<boolean>
    onAdmitted?: (mutation: {
      startedAt: number
      resetTimeZone: string
    }) => void
  } = {},
) {
  return executeAuthenticatedSub2ApiRequest(
    request,
    VC_CHECK_IN_ENDPOINT,
    async (authenticated) => {
      const readRequest = {
        ...authenticated,
        observer: undefined,
      }
      const status = await readVcStatus(readRequest)
      const requiresManualVerification =
        status.enabled &&
        !status.checkedInToday &&
        (await requiresVcManualVerification(readRequest))
      if (
        !status.enabled ||
        status.checkedInToday ||
        requiresManualVerification
      )
        return {
          kind: VC_CHECK_IN_RESULT_KINDS.Observed,
          status,
          requiresManualVerification,
        }
      if (options.revalidateAccount && !(await options.revalidateAccount()))
        throw new Sub2ApiCheckInRecoveryBlockedError(
          SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
        )
      const startedAt = Date.now()
      if (
        getDayKeyFromUnixSeconds(startedAt / 1000, status.resetTimeZone) !==
          status.day ||
        status.resetsAt <= startedAt ||
        getDayKeyFromUnixSeconds(
          (status.resetsAt - 1) / 1000,
          status.resetTimeZone,
        ) !== status.day ||
        getDayKeyFromUnixSeconds(
          status.resetsAt / 1000,
          status.resetTimeZone,
        ) === status.day
      )
        throw invalidResponse(VC_CHECK_IN_ENDPOINT)
      options.onAdmitted?.({ startedAt, resetTimeZone: status.resetTimeZone })
      const data = parseEnvelopeData(
        await postSub2ApiCheckIn(authenticated, VC_CHECK_IN_ENDPOINT, {
          body: "{}",
          dispatchDeadlineAt: status.resetsAt,
        }),
        VC_CHECK_IN_ENDPOINT,
      )
      const record = data.record
      if (
        data.awarded !== true ||
        !isRecord(record) ||
        record.date !== status.day
      )
        throw invalidResponse(VC_CHECK_IN_ENDPOINT)
      const amount = parseDecimal(record.amount)
      if (
        Object.hasOwn(record, "amount") &&
        (amount === undefined || compareDecimal(amount, "0") < 0)
      )
        throw invalidResponse(VC_CHECK_IN_ENDPOINT)
      const id = record.id
      if (
        Object.hasOwn(record, "id") &&
        (typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0)
      )
        throw invalidResponse(VC_CHECK_IN_ENDPOINT)
      return {
        kind: VC_CHECK_IN_RESULT_KINDS.Applied,
        completedAt: startedAt,
        resetTimeZone: status.resetTimeZone,
        amount,
        recordId: typeof id === "number" ? String(id) : undefined,
      }
    },
    PASSIVE_CHECK_IN_AUTH,
  )
}
