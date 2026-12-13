const COMPACT_COUNT_THRESHOLD = 10_000

/** Use compact notation for large request, token and saved plan counters. */
export const formatAccountCount = (value: number) =>
  new Intl.NumberFormat(undefined, {
    notation:
      Math.abs(value) >= COMPACT_COUNT_THRESHOLD ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value)
