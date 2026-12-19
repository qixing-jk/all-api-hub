import { USAGE_TIMING_FIELDS } from "~/types/usageHistory"

export const TREND_METRICS = {
  Cost: "cost",
  Tokens: "tokens",
  Requests: "requests",
  P95: "p95",
} as const

export type TrendMetric = (typeof TREND_METRICS)[keyof typeof TREND_METRICS]

export const TREND_PERIODS = { Day: "day", Week: "week" } as const

export const LATENCY_MODES = {
  Duration: "duration",
  ...USAGE_TIMING_FIELDS,
} as const
export type LatencyMode = (typeof LATENCY_MODES)[keyof typeof LATENCY_MODES]
