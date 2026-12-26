import type { Locator } from "@playwright/test"

/** Locate the ECharts HTML tooltip by a displayed account or reading. */
export function chartTooltip(chart: Locator, hasText: string) {
  return chart.locator("[_echarts_instance_] > div").filter({ hasText })
}
