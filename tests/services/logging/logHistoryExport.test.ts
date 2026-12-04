import { describe, expect, it } from "vitest"

import {
  createLogHistoryExport,
  serializeLogHistoryCsv,
} from "~/features/Logging/logHistoryExport"
import type { LogHistoryEntry } from "~/types/logging"

const entry: LogHistoryEntry = {
  id: "event-1",
  timestamp: Date.UTC(2026, 11, 5, 4, 3, 2),
  level: "error",
  context: "Background",
  scope: "Probe",
  message: "Quoted, localized 中文\nnext line",
  details: JSON.stringify({ note: 'say "hello"' }),
}

describe("log history export serialization", () => {
  it("includes each entry's stable ID in CSV output", () => {
    const csv = serializeLogHistoryCsv([entry])

    expect(csv).toMatch(
      /^\uFEFFtimestamp,id,level,context,scope,message,details\n/,
    )
    expect(csv).toContain('"2026-12-05T04:03:02.000Z","event-1","error"')
  })

  it("wraps the complete filtered result in versioned JSON metadata", () => {
    const result = createLogHistoryExport({
      entries: [entry],
      retainedCount: 8,
      filters: {
        search: "trace-7",
        level: "error",
        context: "Background",
        period: "hour",
      },
      exportedAt: "2026-12-05T04:03:02.000Z",
      extensionVersion: "4.14.0",
    })

    expect(result).toEqual({
      type: "all-api-hub-log-export",
      version: 1,
      exportedAt: "2026-12-05T04:03:02.000Z",
      extensionVersion: "4.14.0",
      scope: "filtered",
      filters: {
        search: "trace-7",
        level: "error",
        context: "Background",
        period: "hour",
      },
      counts: { exported: 1, retained: 8 },
      entries: [entry],
    })
  })

  it("quotes CSV fields, keeps newlines, and neutralizes spreadsheet formulas", () => {
    const csv = serializeLogHistoryCsv([
      { ...entry, message: '=HYPERLINK("https://example.test")' },
      { ...entry, id: "event-2", message: "逗号, localized 中文\nnext line" },
    ])

    expect(csv).toMatch(
      /^\uFEFFtimestamp,id,level,context,scope,message,details\n/,
    )
    expect(csv).toContain('"\'=HYPERLINK(""https://example.test"")"')
    expect(csv).toContain('"逗号, localized 中文\nnext line"')
    expect(csv).toContain(`"${entry.details!.replaceAll('"', '""')}"`)
  })

  it("writes an empty CSV field when an entry has no details", () => {
    const csv = serializeLogHistoryCsv([{ ...entry, details: null }])

    expect(csv).toContain('"Probe","Quoted, localized 中文\nnext line",""')
  })
})
