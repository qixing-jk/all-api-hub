import type { LogHistoryEntry } from "~/types/logging"

export interface LogHistoryExportFilters {
  search: string
  level: string
  context: string
  period: string
}

export interface LogHistoryExportMetadata {
  entries: LogHistoryEntry[]
  retainedCount: number
  filters: LogHistoryExportFilters
  exportedAt: string
  extensionVersion: string
}

/** Build the stable versioned envelope used by JSON log exports. */
export function createLogHistoryExport({
  entries,
  retainedCount,
  filters,
  exportedAt,
  extensionVersion,
}: LogHistoryExportMetadata) {
  return {
    type: "all-api-hub-log-export",
    version: 1,
    exportedAt,
    extensionVersion,
    scope: "filtered",
    filters,
    counts: { exported: entries.length, retained: retainedCount },
    entries,
  }
}

/** Quote a CSV field and prevent spreadsheet formula execution. */
function csvField(value: string | number | null): string {
  const text = value == null ? "" : String(value)
  const safeText = /^[\t\r\n ]*[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

/** Serialize all supplied entries as UTF-8-compatible CSV text. */
export function serializeLogHistoryCsv(entries: LogHistoryEntry[]): string {
  const rows = entries.map((entry) =>
    [
      new Date(entry.timestamp).toISOString(),
      entry.id,
      entry.level,
      entry.context,
      entry.scope,
      entry.message,
      entry.details,
    ]
      .map(csvField)
      .join(","),
  )

  return `\uFEFFtimestamp,id,level,context,scope,message,details\n${rows.join("\n")}`
}

/** Start a browser download and return its suggested filename. */
export function downloadLogHistoryFile(
  text: string,
  format: "json" | "csv",
  exportedAt: Date,
): string {
  const date = exportedAt.toISOString().slice(0, 10)
  const filename = `all-api-hub-logs-${date}.${format}`
  const mime =
    format === "json"
      ? "application/json;charset=utf-8"
      : "text/csv;charset=utf-8"
  const objectUrl = URL.createObjectURL(new Blob([text], { type: mime }))
  const link = document.createElement("a")
  link.href = objectUrl
  link.download = filename
  link.style.display = "none"
  document.body.append(link)

  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  return filename
}
