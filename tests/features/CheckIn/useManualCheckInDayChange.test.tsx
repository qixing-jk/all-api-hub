import { act, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { useManualCheckInDayChange } from "~/features/CheckIn/useManualCheckInDayChange"

const method = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
const midnight = Date.parse("2027-01-01T00:00:00+08:00")
afterEach(() => vi.useRealTimers())

it("advances matching rows once per site day including after browser suspension", () => {
  vi.useFakeTimers()
  vi.setSystemTime(midnight - 1000)
  const changed = vi.fn()
  const { rerender, unmount } = renderHook(
    (methods: string[]) => useManualCheckInDayChange(methods, changed),
    { initialProps: [method, method] as string[] },
  )
  act(() => vi.advanceTimersByTime(999))
  expect(changed).not.toHaveBeenCalled()
  act(() => vi.advanceTimersByTime(1))
  act(() => window.dispatchEvent(new Event("focus")))
  expect(changed).toHaveBeenCalledOnce()
  vi.setSystemTime(midnight + 2 * 86400000)
  act(() => document.dispatchEvent(new Event("visibilitychange")))
  act(() => window.dispatchEvent(new Event("focus")))
  expect(changed).toHaveBeenCalledTimes(2)
  rerender([AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn, "old:unknown"])
  act(() => vi.advanceTimersByTime(86400000))
  expect(changed).toHaveBeenCalledTimes(2)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})
