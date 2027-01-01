import {
  isRemoteRateLimit,
  reportRemoteRateLimit,
} from "~/services/apiTransport/remoteRateLimit"
import {
  REQUEST_SCHEDULING_PRIORITIES,
  SITE_REQUEST_SOURCES,
  type RequestScheduling,
} from "~/services/apiTransport/requestScheduling"
import {
  getSiteCooldown,
  SiteRequestDeferred,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import type { TempContextFetchDelivery } from "~/services/browsingContext/tempPage/contracts"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECK_IN_RESULT_MESSAGE_KEYS,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { TempWindowTurnstileFetch } from "~/types/tempWindowFetch"

import type { AutoCheckinProviderOutcome } from "./types"

// Real-site pre-replay status reads can spike above 11s; keep a bounded 30s
// cap well below typical verification proof lifetimes (e.g. Turnstile ~300s).
const VERIFICATION_ADMISSION_TIMEOUT_MS = 30_000

/** Bound the useful wait after token receipt, independently of the time spent solving. */
export function verificationScheduling(receivedAt: number): RequestScheduling {
  return {
    priority: REQUEST_SCHEDULING_PRIORITIES.Foreground,
    source: SITE_REQUEST_SOURCES.VerifiedCheckin,
    deadlineAt: receivedAt + VERIFICATION_ADMISSION_TIMEOUT_MS,
    deferOnCooldown: true,
  }
}

/** Check the origin and the lifetime of this submission before spending a token. */
export function assertVerificationFresh(
  url: string,
  scheduling?: RequestScheduling,
) {
  const retryAt = getSiteCooldown(url)
  if (
    retryAt ||
    (scheduling?.deadlineAt !== undefined &&
      Date.now() >= scheduling.deadlineAt)
  )
    throw new SiteRequestDeferred(retryAt)
}

/** A fresh status observation may settle the operation without sending the token. */
export class VerificationStopped extends Error {
  constructor(readonly result: AutoCheckinProviderOutcome) {
    super("Check-in no longer admitted")
  }
}

/** Keep an unsent attempt separate from an uncertain submission. */
export function verificationFailure(
  error: unknown,
): AutoCheckinProviderOutcome | undefined {
  if (error instanceof VerificationStopped) return error.result
  if (!(error instanceof SiteRequestDeferred)) return
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE,
    messageKey: error.retryAt
      ? CHECK_IN_RESULT_MESSAGE_KEYS.VerifyLater
      : CHECK_IN_RESULT_MESSAGE_KEYS.VerifyAgain,
    messageParams: { siteRetryAt: error.retryAt },
  }
}

/** A verified HTTP refusal is distinct from a lost reply. */
export function verifiedRefusal(
  url: string,
  reply: unknown,
): AutoCheckinProviderOutcome | undefined {
  if (!isRemoteRateLimit(reply)) return
  return {
    status: CHECKIN_RESULT_STATUS.FAILED,
    reasonCode: AUTO_CHECKIN_SKIP_REASON.UPSTREAM_REJECTED,
    messageKey: CHECK_IN_RESULT_MESSAGE_KEYS.RateLimited,
    messageParams: { siteRetryAt: getSiteCooldown(url) },
  }
}

/** Sub2API verification must distinguish a lost submission from a confirmed refusal. */
export function sub2ApiVerificationFailure(
  url: string,
  reply: TempWindowTurnstileFetch,
): AutoCheckinProviderOutcome | undefined {
  const refused = verifiedRefusal(url, reply)
  if (refused) return refused
  if (
    !reply.success &&
    !reply.status &&
    reply.turnstile?.replayDispatchedAt !== undefined &&
    reply.transportLifecycle?.upstreamRequestDispatched !== false
  )
    return {
      status: CHECKIN_RESULT_STATUS.UNCERTAIN,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.MUTATION_OUTCOME_UNKNOWN,
    }
}

/** Check the original receipt time again after admission and cookie setup. */
export function createVerificationGuard(url: string, receivedAt: number) {
  const scheduling = verificationScheduling(receivedAt)
  const check = () => {
    assertVerificationFresh(url, scheduling)
    if (!isCheckInObservationCurrent(receivedAt))
      throw new SiteRequestDeferred()
  }
  check()
  return { scheduling, check }
}

/** Preflight reads own their normal slots. Recheck the proof after queueing and cookie setup. */
export function verifiedDelivery(
  url: string,
  prepare: (scheduling: RequestScheduling) => Promise<() => Promise<void>>,
  siteType?: string,
) {
  return async <T>(
    send: TempContextFetchDelivery<T>,
    receivedAt = Date.now(),
  ) => {
    const { scheduling, check } = createVerificationGuard(url, receivedAt)
    const guard = await prepare(scheduling).catch((error) => {
      if (!(error instanceof VerificationStopped))
        assertVerificationFresh(url, scheduling)
      throw error
    })
    const recheck = async () => {
      await guard()
      check()
    }
    return withSiteApiRequestTask(
      url,
      async () => {
        await recheck()
        return send(recheck, (reply) => {
          reportRemoteRateLimit(url, reply)
        })
      },
      undefined,
      scheduling,
      siteType,
    )
  }
}
