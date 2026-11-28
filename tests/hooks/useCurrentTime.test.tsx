import { act, fireEvent, renderHook } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"

import { useCurrentTime } from "~/hooks/useCurrentTime"

afterEach(() => vi.useRealTimers())

it("shares one clock, keeps remaining subscribers fresh and releases the last subscription", () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
  const first = renderHook(useCurrentTime)
  const second = renderHook(useCurrentTime)
  expect(vi.getTimerCount()).toBe(1)

  act(() => vi.advanceTimersByTime(60_000))
  expect(first.result.current).toBe(Date.now())
  expect(second.result.current).toBe(Date.now())

  first.unmount()
  expect(vi.getTimerCount()).toBe(1)
  vi.setSystemTime(new Date(2026, 10, 28, 15, 30))
  fireEvent.focus(window)
  expect(second.result.current).toBe(Date.now())

  vi.setSystemTime(new Date(2026, 10, 28, 16, 30))
  fireEvent(document, new Event("visibilitychange"))
  expect(second.result.current).toBe(Date.now())
  second.unmount()
  expect(vi.getTimerCount()).toBe(0)

  vi.setSystemTime(new Date(2026, 10, 28, 17, 30))
  const remounted = renderHook(useCurrentTime)
  expect(remounted.result.current).toBe(Date.now())
  expect(vi.getTimerCount()).toBe(1)
  act(() => vi.advanceTimersByTime(60_000))
  expect(remounted.result.current).toBe(Date.now())
  remounted.unmount()
  expect(vi.getTimerCount()).toBe(0)
})
