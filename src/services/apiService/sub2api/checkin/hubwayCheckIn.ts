import { divideDecimalByInteger } from "~/services/amounts/decimal"
import { createCheckInCodeEnvelopeParser } from "~/services/apiService/sub2api/checkin/codeEnvelope"
import { postSub2ApiCheckIn } from "~/services/apiService/sub2api/checkin/mutationRequest"
import {
  executeSub2ApiCheckInWithRecovery,
  readSub2ApiCheckInAdmission,
  SUB2API_CHECK_IN_RECOVERY_REASONS,
  Sub2ApiCheckInRecoveryBlockedError,
  type Sub2ApiCheckInRecoveryOptions,
} from "~/services/apiService/sub2api/checkin/unauthorizedRecovery"
import { fetchApiResponse } from "~/services/apiTransport/request"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isCheckInObservationCurrent } from "~/services/checkin/statusObservation"
import {
  addDaysToDayKey,
  getDayKeyFromUnixSeconds,
  parseDayKey,
} from "~/utils/core/dayKey"

import {
  HUBWAY_CHECK_IN_ENDPOINT,
  HUBWAY_CHECK_IN_RESET_TIME_ZONE,
  HUBWAY_CHECK_IN_STATUS_ENDPOINT,
} from "./hubwayCheckInProtocol"
import {
  readAuthenticatedCheckInStatus,
  type Sub2ApiCheckInStatusAuth,
} from "./statusAuthentication"

const { parseEnvelopeData, invalidResponse } =
  createCheckInCodeEnvelopeParser("HUBWAY")
const record = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
const isDay = (value: unknown): value is string =>
  typeof value === "string" && parseDayKey(value) !== null
const isCents = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value >= 0

type HubwayCheckInStatus = {
  enabled: boolean
  checkedInToday: boolean
}

type HubwayCheckInStatusReadOptions = {
  allowDayBoundaryRetry?: boolean
}

/** The deployment's /daily-benefits page reads this overview without claiming. */
export function fetchHubwayCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
): Promise<HubwayCheckInStatus>
export function fetchHubwayCheckInStatus(
  request: ApiServiceRequest,
  auth: Sub2ApiCheckInStatusAuth | undefined,
  options: { allowDayBoundaryRetry: true },
): Promise<HubwayCheckInStatus | undefined>
export function fetchHubwayCheckInStatus(
  request: ApiServiceRequest,
  auth?: Sub2ApiCheckInStatusAuth,
  options: HubwayCheckInStatusReadOptions = {},
) {
  return readAuthenticatedCheckInStatus(
    request,
    HUBWAY_CHECK_IN_STATUS_ENDPOINT,
    async (authenticated) => {
      const readStartedAt = Date.now()
      const response = await fetchApiResponse(authenticated, {
        endpoint: HUBWAY_CHECK_IN_STATUS_ENDPOINT,
        options: { method: "GET", cache: "no-store" },
      })
      const data = parseEnvelopeData(response, HUBWAY_CHECK_IN_STATUS_ENDPOINT)
      const rules = record(record(data.portal)?.rules)
      const state = record(data.state)
      const scenario = state?.scenario
      const today = getDayKeyFromUnixSeconds(
        Date.now() / 1000,
        HUBWAY_CHECK_IN_RESET_TIME_ZONE,
      )
      if (!isDay(data.today) || data.today !== today) {
        const startedDay = getDayKeyFromUnixSeconds(
          readStartedAt / 1000,
          HUBWAY_CHECK_IN_RESET_TIME_ZONE,
        )
        if (
          options.allowDayBoundaryRetry &&
          isDay(data.today) &&
          data.today === startedDay &&
          startedDay !== today
        )
          return undefined
        throw invalidResponse(HUBWAY_CHECK_IN_STATUS_ENDPOINT)
      }
      if (
        typeof data.sandbox !== "boolean" ||
        typeof rules?.enabled !== "boolean" ||
        !isCents(rules.daily) ||
        !isCents(rules.visit) ||
        typeof scenario !== "string" ||
        !scenario ||
        scenario.trim() !== scenario ||
        !Array.isArray(state?.checkins) ||
        !Array.isArray(state.grants) ||
        !Array.isArray(rules.milestones)
      ) {
        throw invalidResponse(HUBWAY_CHECK_IN_STATUS_ENDPOINT)
      }
      const dates = state.checkins.map((entry) => {
        const date = record(entry)?.date
        if (!isDay(date) || date > today)
          throw invalidResponse(HUBWAY_CHECK_IN_STATUS_ENDPOINT)
        return date
      })
      const ids = new Set(
        state.grants.map((entry) => {
          const grant = record(entry)
          if (
            typeof grant?.id !== "string" ||
            !grant.id ||
            !isDay(grant.date) ||
            grant.date > today ||
            !isCents(grant.cents)
          )
            throw invalidResponse(HUBWAY_CHECK_IN_STATUS_ENDPOINT)
          return grant.id
        }),
      )
      const milestones = rules.milestones.map((entry) => {
        const milestone = record(entry)
        if (
          typeof milestone?.days !== "number" ||
          !Number.isInteger(milestone.days) ||
          milestone.days < 1 ||
          milestone.days > 31 ||
          !isCents(milestone.cents)
        )
          throw invalidResponse(HUBWAY_CHECK_IN_STATUS_ENDPOINT)
        return milestone.days
      })
      const checkedToday = dates.includes(today)
      const month = today.slice(0, 7)
      const count =
        new Set(dates.filter((date) => date.startsWith(month))).size +
        (checkedToday ? 0 : 1)
      // Native web claims include a visit grant even when its amount is zero,
      // plus any uncollected monthly milestones; a QQ check-in is not completion.
      const pendingMilestone = milestones.some(
        (days) => count >= days && !ids.has(`milestone:${month}:${days}`),
      )
      return {
        enabled: rules.enabled && !data.sandbox && scenario !== "paused",
        checkedInToday:
          checkedToday &&
          ids.has(`daily:${today}`) &&
          ids.has(`visit:${today}`) &&
          !pendingMilestone,
      }
    },
    auth,
  )
}

/** Native /daily-benefits claims send {} and receive amounts in USD cents. */
export function performHubwayCheckIn(
  request: ApiServiceRequest,
  options: Sub2ApiCheckInRecoveryOptions & { statusObservedAt: number },
) {
  return executeSub2ApiCheckInWithRecovery(
    request,
    HUBWAY_CHECK_IN_ENDPOINT,
    async (authenticated) => {
      let observedAt = options.statusObservedAt
      if (
        !isCheckInObservationCurrent(
          observedAt,
          HUBWAY_CHECK_IN_RESET_TIME_ZONE,
        )
      ) {
        observedAt = await readSub2ApiCheckInAdmission(
          authenticated,
          fetchHubwayCheckInStatus,
          undefined,
          HUBWAY_CHECK_IN_RESET_TIME_ZONE,
        )
        if (
          options.beforeRecoveredMutation &&
          !(await options.beforeRecoveredMutation())
        )
          throw new Sub2ApiCheckInRecoveryBlockedError(
            SUB2API_CHECK_IN_RECOVERY_REASONS.PreconditionFailed,
          )
        if (
          !isCheckInObservationCurrent(
            observedAt,
            HUBWAY_CHECK_IN_RESET_TIME_ZONE,
          )
        )
          throw new Sub2ApiCheckInRecoveryBlockedError(
            SUB2API_CHECK_IN_RECOVERY_REASONS.StatusUnavailable,
          )
      }
      const admittedDay = getDayKeyFromUnixSeconds(
        observedAt / 1000,
        HUBWAY_CHECK_IN_RESET_TIME_ZONE,
      )
      const nextDay = addDaysToDayKey(admittedDay, 1)
      const response = await postSub2ApiCheckIn(
        authenticated,
        HUBWAY_CHECK_IN_ENDPOINT,
        {
          body: "{}",
          dispatchDeadlineAt: Date.parse(`${nextDay}T00:00:00+08:00`),
        },
      )
      const data = parseEnvelopeData(response, HUBWAY_CHECK_IN_ENDPOINT)
      if (typeof data.alreadyClaimed !== "boolean" || data.sandbox !== false)
        throw invalidResponse(HUBWAY_CHECK_IN_ENDPOINT)
      return {
        alreadyClaimed: data.alreadyClaimed,
        rewardAmount: isCents(data.awardedCents)
          ? divideDecimalByInteger(String(data.awardedCents), 100)
          : undefined,
        day: isDay(data.today) ? data.today : undefined,
      }
    },
    fetchHubwayCheckInStatus,
    { ...options, allowAuthenticationRecovery: false },
  )
}
