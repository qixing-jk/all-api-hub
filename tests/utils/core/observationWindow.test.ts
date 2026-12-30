import { describe, expect, it } from "vitest"

import accountLocale from "~/locales/en/account.json"
import {
  describeObservationWindow,
  formatObservationReset,
  formatObservationWindow,
} from "~/utils/core/observationWindow"
import { expectedPeriodZone } from "~~/tests/test-utils/financialPeriod"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

describe("observation window presentation", () => {
  it.each([
    [
      "America/New_York",
      "2026-11-01T05:30:00Z",
      "2026-11-01T06:30:00Z",
      "01:30",
      "GMT-4",
      "GMT-5",
    ],
    [
      "Australia/Lord_Howe",
      "2026-04-04T14:30:00Z",
      "2026-04-04T15:00:00Z",
      "01:30",
      "GMT+11",
      "GMT+10:30",
    ],
    [
      "Antarctica/Troll",
      "2026-10-25T00:30:00Z",
      "2026-10-25T02:30:00Z",
      "02:30",
      "GMT+2",
      "GMT",
    ],
  ])(
    "distinguishes repeated resets in %s on their own and in a reporting period",
    async (timeZone, first, second, clock, earlierOffset, laterOffset) => {
      const i18n = await createResourceTestI18n({
        en: { account: accountLocale },
      })
      const t = i18n.t.bind(i18n)
      const start = Date.parse(first)
      const end = Date.parse(second)
      const resets = new Set<string | undefined>()
      for (const [resetsAt, suffix] of [
        [start, earlierOffset],
        [end, laterOffset],
      ] as const) {
        const reset = formatObservationReset(resetsAt, timeZone, "en-US", t)
        expect(reset).toContain(clock)
        expect(reset).toContain(`, ${suffix}`)
        resets.add(reset)
        expect(
          describeObservationWindow(
            { start, end, timeZone, resetsAt },
            t,
            "en-US",
          ).reset,
        ).toBe(reset)
      }
      expect(resets.size).toBe(2)
      expect(
        formatObservationReset(end + 3600000, timeZone, "en-US", t),
      ).not.toContain("GMT")
    },
  )

  it.each([-8640000000000000, 8640000000000000])(
    "keeps a reset at the Date limit %s readable",
    async (at) => {
      const i18n = await createResourceTestI18n({
        en: { account: accountLocale },
      })
      expect(
        formatObservationReset(at, "UTC", "en-US", i18n.t.bind(i18n)),
      ).toContain("00:00")
    },
  )

  it("keeps the range readable when the instant before its start is outside Date", async () => {
    const i18n = await createResourceTestI18n({
      en: { account: accountLocale },
    })
    const start = -8640000000000000
    const lines = formatObservationWindow(
      { start, end: start + 3600000, timeZone: "UTC" },
      i18n.t.bind(i18n),
      "en-US",
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^Reporting period: .*00:00 – 01:00 /)
  })

  it("falls back to the legacy formatter when a window endpoint is outside Date", async () => {
    const i18n = await createResourceTestI18n({
      en: { account: accountLocale },
    })
    const lines = formatObservationWindow(
      {
        start: 1e18,
        end: Date.parse("2026-12-31T00:00:00Z"),
        timeZone: "UTC",
        resetsAt: Date.parse("2027-01-01T00:00:00Z"),
      },
      i18n.t.bind(i18n),
      "en-US",
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^Resets at: .*1\/1\/2027/)
  })

  it("skips an out-of-range reset while preserving the valid reporting period", async () => {
    const i18n = await createResourceTestI18n({
      en: { account: accountLocale },
    })
    const lines = formatObservationWindow(
      {
        start: Date.parse("2026-12-30T00:00:00Z"),
        end: Date.parse("2026-12-31T00:00:00Z"),
        timeZone: "UTC",
        resetsAt: 1793511000000000000,
      },
      i18n.t.bind(i18n),
      "en-US",
    )
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^Reporting period: Dec 30, 2026, all day /)
    expect(lines[0]).not.toContain("GMT")
  })

  it.each([
    ["05:15", "05:45", "01:15 – 01:45", ", GMT-4"],
    ["06:15", "06:45", "01:15 – 01:45", ", GMT-5"],
    ["04:30", "05:15", "00:30 – 01:15", ", GMT-4"],
    ["06:45", "07:15", "01:45 – 02:15", ", GMT-5"],
    ["07:15", "07:45", "02:15 – 02:45", ""],
  ])(
    "clarifies only ambiguous times in the details for %s–%s UTC on rollback day",
    async (start, end, summary, suffix) => {
      const i18n = await createResourceTestI18n({
        en: { account: accountLocale },
      })
      const timeZone = "America/New_York"
      const result = describeObservationWindow(
        {
          start: Date.parse(`2026-11-01T${start}:00Z`),
          end: Date.parse(`2026-11-01T${end}:00Z`),
          timeZone,
        },
        i18n.t.bind(i18n),
        "en-US",
      )
      expect(result.summary).toBe(summary)
      expect(result.range).toBe(
        `Nov 1, 2026 ${summary} (${expectedPeriodZone(timeZone)}${suffix})`,
      )
    },
  )

  it("adds offsets to interval endpoints when a clock repeats a wall time", async () => {
    const i18n = await createResourceTestI18n({
      en: { account: accountLocale },
    })
    const result = describeObservationWindow(
      {
        start: Date.parse("2026-11-01T05:30:00Z"),
        end: Date.parse("2026-11-01T06:30:00Z"),
        timeZone: "America/New_York",
      },
      i18n.t.bind(i18n),
      "en-US",
    )
    expect(result.range).toMatch(/01:30 GMT-4/)
    expect(result.range).toMatch(/01:30 GMT-5/)
  })
})
