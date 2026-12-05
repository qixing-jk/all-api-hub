import { afterEach, describe, expect, it, vi } from "vitest"

import { downloadLogHistoryFile } from "~/features/Logging/logHistoryExport"

const createObjectUrlDescriptor = Object.getOwnPropertyDescriptor(
  URL,
  "createObjectURL",
)
const revokeObjectUrlDescriptor = Object.getOwnPropertyDescriptor(
  URL,
  "revokeObjectURL",
)

describe("log history file downloads", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
    if (createObjectUrlDescriptor)
      Object.defineProperty(URL, "createObjectURL", createObjectUrlDescriptor)
    else Reflect.deleteProperty(URL, "createObjectURL")
    if (revokeObjectUrlDescriptor)
      Object.defineProperty(URL, "revokeObjectURL", revokeObjectUrlDescriptor)
    else Reflect.deleteProperty(URL, "revokeObjectURL")
  })

  it.each([
    ["json", "application/json;charset=utf-8"],
    ["csv", "text/csv;charset=utf-8"],
  ] as const)(
    "downloads a %s file and releases its object URL",
    async (format, mime) => {
      vi.useFakeTimers()
      const objectUrl = "blob:log-history-export"
      const createObjectUrl = vi.fn().mockReturnValue(objectUrl)
      const revokeObjectUrl = vi.fn()
      Object.defineProperty(URL, "createObjectURL", {
        configurable: true,
        value: createObjectUrl,
      })
      Object.defineProperty(URL, "revokeObjectURL", {
        configurable: true,
        value: revokeObjectUrl,
      })
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(function (this: HTMLAnchorElement) {
          expect(this.href).toBe(objectUrl)
          expect(this.download).toBe(`all-api-hub-logs-2026-12-05.${format}`)
          expect(this.style.display).toBe("none")
          expect(this.isConnected).toBe(true)
        })

      expect(
        downloadLogHistoryFile(
          "export contents",
          format,
          new Date("2026-12-05T04:03:02.000Z"),
        ),
      ).toBe(`all-api-hub-logs-2026-12-05.${format}`)

      const blob = createObjectUrl.mock.calls[0]?.[0]
      expect(blob).toBeInstanceOf(Blob)
      expect(blob?.type).toBe(mime)
      expect(click).toHaveBeenCalledOnce()
      expect(document.querySelector("a[download]")).toBeNull()
      expect(revokeObjectUrl).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(1000)
      expect(revokeObjectUrl).toHaveBeenCalledWith(objectUrl)
    },
  )

  it("removes the download link and releases its object URL when clicking fails", () => {
    vi.useFakeTimers()
    const objectUrl = "blob:log-history-export"
    const revokeObjectUrl = vi.fn()
    Object.defineProperty(URL, "createObjectURL", {
      configurable: true,
      value: vi.fn().mockReturnValue(objectUrl),
    })
    Object.defineProperty(URL, "revokeObjectURL", {
      configurable: true,
      value: revokeObjectUrl,
    })
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {
      throw new Error("download blocked")
    })

    expect(() =>
      downloadLogHistoryFile(
        "export contents",
        "json",
        new Date("2026-12-05T04:03:02.000Z"),
      ),
    ).toThrow("download blocked")
    expect(document.querySelector("a[download]")).toBeNull()

    vi.runAllTimers()
    expect(revokeObjectUrl).toHaveBeenCalledWith(objectUrl)
  })
})
