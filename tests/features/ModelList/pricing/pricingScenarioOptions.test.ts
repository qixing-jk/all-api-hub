import { describe, expect, it } from "vitest"

import { formatWeekdayList } from "~/features/ModelList/pricing/pricingScenarioOptions"

describe("formatWeekdayList", () => {
  it("uses Chinese enumeration commas and keeps each weekday atomic", () => {
    const result = formatWeekdayList([1, 2, 3, 4, 5], "zh-CN")

    expect(result).toBe(
      "周\u2060一、周\u2060二、周\u2060三、周\u2060四、周\u2060五",
    )
    expect(result).not.toContain(",")
    expect(result).not.toMatch(/周(?!\u2060)/u)
  })

  it("keeps the English comma list unchanged", () => {
    expect(formatWeekdayList([1, 2, 3, 4, 5], "en")).toBe(
      "M\u2060o\u2060n, T\u2060u\u2060e, W\u2060e\u2060d, T\u2060h\u2060u, F\u2060r\u2060i",
    )
  })
})
