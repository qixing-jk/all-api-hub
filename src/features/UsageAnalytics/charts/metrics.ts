export const TREND_METRICS = {
  Cost: "cost",
  Tokens: "tokens",
  Requests: "requests",
  P95: "p95",
} as const

export type TrendMetric = (typeof TREND_METRICS)[keyof typeof TREND_METRICS]

export const TREND_PERIODS = { Day: "day", Week: "week" } as const
