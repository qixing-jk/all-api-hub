import { describe, expect, it } from "vitest"

import "dayjs/locale/zh-cn"
import "dayjs/locale/ja"
import "dayjs/locale/de"

import { getTimeDisplay, TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

describe("timestamp presentation", () => {
  const now = new Date(2026, 10, 28, 14, 30).getTime()

  it("uses the active interface language for relative time", () => {
    expect(getTimeDisplay(now - 300_000, { now, locale: "zh-CN" })?.text).toBe(
      "5 分钟前",
    )
    expect(getTimeDisplay(now - 300_000, { now, locale: "ja" })?.text).toBe(
      "5分前",
    )
    expect(getTimeDisplay(now - 300_000, { now, locale: "en" })?.text).toBe(
      "5 minutes ago",
    )
    expect(getTimeDisplay(now - 300_000, { now, locale: "de" })?.text).toBe(
      "vor 5 Minuten",
    )
  })

  it("retains exact-time disclosure when i18next uses translation keys as text", () => {
    const value = now - 300_000
    expect(getTimeDisplay(value, { now, locale: "cimode" })?.absolute).toBe(
      getTimeDisplay(value, { now, locale: "en" })?.absolute,
    )
  })

  it("uses age for recent events and a compact date at the seven-day boundary", () => {
    expect(getTimeDisplay(now - 5 * 60_000, { now, locale: "en" })?.text).toBe(
      "5 minutes ago",
    )
    expect(getTimeDisplay(now - 7 * 86_400_000 + 1, { now })?.text).toBe(
      "7 days ago",
    )
    expect(getTimeDisplay(now - 7 * 86_400_000, { now })?.text).toBe(
      "11/21 14:30",
    )
  })

  it("keeps freshness relative but deadlines precise", () => {
    expect(
      getTimeDisplay(now - 14 * 86_400_000, {
        now,
        mode: TIME_DISPLAY_MODES.Relative,
      })?.text,
    ).toBe("14 days ago")
    expect(
      getTimeDisplay(now - 300_000, { now, mode: TIME_DISPLAY_MODES.Absolute })
        ?.text,
    ).toBe("2026/11/28 14:25:00")
    expect(getTimeDisplay(now + 300_000, { now })?.text).toBe("11/28 14:35")
    expect(getTimeDisplay(new Date(2025, 10, 20, 10, 15), { now })?.text).toBe(
      "2025/11/20 10:15",
    )
  })

  it.each([
    undefined,
    null,
    "",
    "not a date",
    NaN,
    Infinity,
    0,
    -1,
    1e20,
    new Date(NaN),
  ])("rejects missing or invalid timestamps: %s", (value) => {
    expect(getTimeDisplay(value, { now })).toBeNull()
  })

  it("accepts seconds, milliseconds, dates and ISO strings without losing exact time", () => {
    const date = new Date(now - 300_000)
    for (const value of [
      date,
      date.getTime(),
      date.getTime() / 1000,
      date.toISOString(),
    ]) {
      expect(getTimeDisplay(value, { now, locale: "en-GB" })).toEqual({
        text: "5 minutes ago",
        dateTime: date.toISOString(),
        absolute: "28/11/2026, 14:25:00",
      })
    }
  })
})
