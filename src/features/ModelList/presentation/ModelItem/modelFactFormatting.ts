/** Keep sub-second latencies legible in both model and route facts. */
export function formatDuration(milliseconds: number, language: string) {
  const seconds = milliseconds >= 1000
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: seconds ? "second" : "millisecond",
    maximumFractionDigits: 2,
  }).format(seconds ? milliseconds / 1000 : milliseconds)
}

/** Catalog percentages are already on a 0–100 scale. */
export function formatPercent(value: number, language: string) {
  return new Intl.NumberFormat(language, {
    style: "percent",
    maximumFractionDigits: 2,
  }).format(value / 100)
}
