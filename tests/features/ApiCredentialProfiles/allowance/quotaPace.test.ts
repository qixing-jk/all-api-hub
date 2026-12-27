import { describe, expect, it } from "vitest"

import {
  QUOTA_PACE,
  quotaPace,
} from "~/features/ApiCredentialProfiles/allowance/quotaPace"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import { API_CREDENTIAL_TELEMETRY_QUOTA_WINDOW_TYPES as WINDOWS } from "~/types/apiCredentialProfiles"

const minute = 60000
const observedAt = Date.UTC(2026, 11, 12)
const window = {
  type: WINDOWS.FiveHour,
  observedAt,
  unit: { kind: "percent" },
  resetTime: observedAt + 150 * minute,
  remainingPercent: 10,
} as const
describe("quota pace", () => {
  it.each([
    [47, QUOTA_PACE.Roomy],
    [48, QUOTA_PACE.Normal],
    [52, QUOTA_PACE.Normal],
    [53, QUOTA_PACE.Ahead],
    [69, QUOTA_PACE.Ahead],
    [70, QUOTA_PACE.Fast],
  ] as const)("classifies %s percent used at halfway", (used, status) => {
    expect(
      quotaPace({ ...window, remainingPercent: 100 - used }, observedAt)
        ?.status,
    ).toBe(status)
  })
  it("uses the previous calendar month only for unambiguous reset dates", () => {
    const monthly = {
      ...window,
      type: WINDOWS.Monthly,
      observedAt: Date.UTC(2026, 1, 15),
    }
    expect(
      quotaPace(
        { ...monthly, resetTime: Date.UTC(2026, 2, 1) },
        monthly.observedAt,
      )?.elapsedPercent,
    ).toBe(50)
    for (const resetTime of [
      undefined,
      Date.UTC(2026, 1, 28),
      Date.UTC(2026, 2, 30),
    ]) {
      expect(
        quotaPace({ ...monthly, resetTime }, monthly.observedAt),
      ).toBeUndefined()
    }
    expect(
      quotaPace(
        { ...window, resetTime: observedAt + 300 * minute },
        observedAt,
      ),
    ).toBeUndefined()
  })

  it("freezes speed while the estimate runs down and expires", () => {
    const sample = { ...window, resetTime: observedAt + 90 * minute }
    const result = quotaPace(sample, observedAt)
    expect(result?.elapsedPercent).toBe(70)
    expect(result?.exhaustAt).toBe(observedAt + 1400000)
    expect(quotaPace(sample, observedAt + 23 * minute)).toMatchObject({
      status: QUOTA_PACE.Fast,
      exhaustAt: undefined,
    })
    expect(quotaPace(sample, sample.resetTime)).toBeUndefined()
  })
  it("does not invent a pace for totals, stale or incomplete observations", () => {
    for (const patch of [
      { type: WINDOWS.Total },
      { remainingPercent: 0 },
      { observedAt: undefined },
      { resetTime: undefined },
      { status: OBSERVATION_STATUSES.Stale },
    ]) {
      expect(quotaPace({ ...window, ...patch }, observedAt)).toBeUndefined()
    }
    expect(
      quotaPace(
        { ...window, resetTime: undefined, remainingPercent: 100 },
        observedAt,
      ),
    ).toEqual({ status: QUOTA_PACE.Idle })
  })
})
