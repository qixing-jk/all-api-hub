import { fireEvent, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ManagedSiteTokenBatchExportPreviewList } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewList"
import type { ManagedSiteTokenBatchExportPreviewItem } from "~/types/managedSiteTokenBatchExport"
import { render, waitFor } from "~~/tests/test-utils/render"

const mockVirtuoso = vi.hoisted(() => ({
  rangeChanged: undefined as
    ((range: { startIndex: number; endIndex: number }) => void) | undefined,
}))

vi.mock(
  "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportPreviewRow",
  () => ({
    ManagedSiteTokenBatchExportPreviewRow: ({
      item,
    }: {
      item: ManagedSiteTokenBatchExportPreviewItem
    }) => (
      <div data-testid="preview-row">
        {item.id}
        <input
          type="checkbox"
          data-testid={`key-management-managed-site-batch-export-row-select-checkbox-${item.id}`}
        />
        <input aria-label={`edit-model-${item.id}`} />
        <button data-testid={`verify-${item.id}`}>Verify</button>
      </div>
    ),
  }),
)

vi.mock(
  "~/features/KeyManagement/batchExport/managedSiteTokenBatchExportPreview",
  () => ({ isMissingGatewayConfiguration: () => false }),
)

vi.mock("react-virtuoso", () => ({
  Virtuoso: ({
    data,
    itemContent,
    rangeChanged,
    scrollerRef,
    computeItemKey,
  }: {
    data: ManagedSiteTokenBatchExportPreviewItem[]
    itemContent: (
      index: number,
      item: ManagedSiteTokenBatchExportPreviewItem,
    ) => React.ReactNode
    scrollerRef: (element: HTMLElement | null) => void
    computeItemKey: (
      index: number,
      item: ManagedSiteTokenBatchExportPreviewItem,
    ) => string
    rangeChanged: (range: { startIndex: number; endIndex: number }) => void
  }) => {
    mockVirtuoso.rangeChanged = rangeChanged
    return (
      <div data-testid="virtualized-preview" ref={scrollerRef} tabIndex={-1}>
        {data.slice(0, 2).map((item, index) => (
          <div key={computeItemKey(index, item)}>
            {itemContent(index, item)}
          </div>
        ))}
      </div>
    )
  },
}))

const buildItem = (id: string): ManagedSiteTokenBatchExportPreviewItem => ({
  id,
  accountId: id,
  accountName: id,
  runtimeKeyId: id,
  runtimeKeyName: id,
  draft: null,
  status: "blocked",
  warningCodes: [],
})

const buildProps = (items: ManagedSiteTokenBatchExportPreviewItem[]) => ({
  t: ((key: string) => key) as never,
  preview: {
    intent: { source: "manual-selection", verification: "complete" } as const,
    siteType: SITE_TYPES.NEW_API,
    targetFingerprint: null,
    targetSummary: null,
    items,
    totalCount: items.length,
    readyCount: 0,
    warningCount: 0,
    skippedCount: 0,
    blockedCount: items.length,
  },
  selectedIds: new Set<string>(),
  executableSelection: {
    checked: false as const,
    itemCount: 0,
    selectedCount: 0,
  },
  modelOptions: [],
  executionResult: null,
  isLoadingPreview: false,
  isManualPreviewRefresh: false,
  isRunning: false,
  verifyingItemId: null,
  isVerificationDialogOpen: false,
  onToggleAll: vi.fn(),
  onRefreshPreview: vi.fn(),
  onToggleItem: vi.fn(),
  onItemModelsChange: vi.fn(),
  onItemModelSourceChange: vi.fn(),
  onVerifyAndRefresh: vi.fn(),
})

const renderPreview = (items: ManagedSiteTokenBatchExportPreviewItem[]) =>
  render(<ManagedSiteTokenBatchExportPreviewList {...buildProps(items)} />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

describe("ManagedSiteTokenBatchExportPreviewList", () => {
  it("keeps small previews in the existing full-list layout", () => {
    renderPreview([buildItem("one")])

    expect(screen.queryByTestId("virtualized-preview")).toBeNull()
    expect(screen.getByTestId("preview-row")).toHaveTextContent("one")
  })

  it("virtualizes previews larger than the bounded threshold", () => {
    const items = Array.from({ length: 21 }, (_, index) =>
      buildItem(String(index)),
    )
    renderPreview(items)

    expect(screen.getByTestId("virtualized-preview")).toBeInTheDocument()
    expect(screen.getAllByTestId("preview-row")).toHaveLength(2)
    expect(screen.getAllByTestId("preview-row")[0]).toHaveTextContent("0")
  })

  it("moves focus to the scroller while the focused row is recycled and restores it when it returns", async () => {
    const items = Array.from({ length: 21 }, (_, index) =>
      buildItem(String(index)),
    )
    renderPreview(items)
    const row = screen.getByTestId(
      "key-management-managed-site-batch-export-row-select-checkbox-0",
    )
    const scroller = screen.getByTestId("virtualized-preview")

    row.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 1, endIndex: 2 })
    expect(document.activeElement).toBe(scroller)

    mockVirtuoso.rangeChanged?.({ startIndex: 0, endIndex: 2 })
    await waitFor(() => expect(document.activeElement).toBe(row))
  })

  it.each([
    ["model editor", (id: string) => screen.getByLabelText(`edit-model-${id}`)],
    ["verification button", (id: string) => screen.getByTestId(`verify-${id}`)],
  ])(
    "restores focus to the original %s after its virtualized row returns",
    async (_label, getControl) => {
      const items = Array.from({ length: 21 }, (_, index) =>
        buildItem(String(index)),
      )
      renderPreview(items)
      const control = getControl("0")
      const scroller = screen.getByTestId("virtualized-preview")

      control.focus()
      mockVirtuoso.rangeChanged?.({ startIndex: 1, endIndex: 2 })
      expect(document.activeElement).toBe(scroller)

      mockVirtuoso.rangeChanged?.({ startIndex: 0, endIndex: 2 })
      await waitFor(() => {
        expect(document.activeElement).toBe(control)
      })
    },
  )

  it("does not reclaim focus after the user moves it away while the row is recycled", () => {
    const items = Array.from({ length: 21 }, (_, index) =>
      buildItem(String(index)),
    )
    renderPreview(items)
    const control = screen.getByLabelText("edit-model-0")
    const outside = document.createElement("button")
    document.body.append(outside)

    control.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 1, endIndex: 2 })
    outside.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 0, endIndex: 2 })

    expect(document.activeElement).toBe(outside)
    outside.remove()
  })

  it("does not restore a row after focus moved to another recycled row", async () => {
    const items = Array.from({ length: 21 }, (_, index) =>
      buildItem(String(index)),
    )
    renderPreview(items)
    const original = screen.getByTestId(
      "key-management-managed-site-batch-export-row-select-checkbox-0",
    )
    const other = screen.getByTestId("verify-1")
    const scroller = screen.getByTestId("virtualized-preview")

    original.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 1, endIndex: 2 })
    mockVirtuoso.rangeChanged?.({ startIndex: 0, endIndex: 2 })
    other.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })

    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    expect(document.activeElement).toBe(scroller)
  })

  it("keeps outside focus when it moves during the deferred restore", async () => {
    const items = Array.from({ length: 21 }, (_, index) =>
      buildItem(String(index)),
    )
    const { container } = renderPreview(items)
    const control = screen.getByLabelText("edit-model-0")
    const outside = document.createElement("button")
    container.append(outside)
    control.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    mockVirtuoso.rangeChanged?.({ startIndex: 0, endIndex: 2 })
    outside.focus()

    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    )
    expect(document.activeElement).toBe(outside)
  })

  it("does not take focus before any row control has been used", () => {
    renderPreview(
      Array.from({ length: 21 }, (_, index) => buildItem(String(index))),
    )
    const active = document.activeElement
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    expect(document.activeElement).toBe(active)
  })

  it("ignores a removed row when the preview data changes", () => {
    const { rerender } = renderPreview(
      Array.from({ length: 21 }, (_, index) => buildItem(String(index))),
    )
    screen.getByLabelText("edit-model-0").focus()
    rerender(
      <ManagedSiteTokenBatchExportPreviewList
        {...buildProps(
          Array.from({ length: 21 }, (_, index) => buildItem(`new-${index}`)),
        )}
      />,
    )
    const active = document.activeElement
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    expect(document.activeElement).toBe(active)
  })

  it("leaves outside focus alone when the remembered row leaves the range", () => {
    const { container } = renderPreview(
      Array.from({ length: 21 }, (_, index) => buildItem(String(index))),
    )
    const outside = document.createElement("button")
    container.append(outside)
    screen.getByLabelText("edit-model-0").focus()
    outside.focus()
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    expect(document.activeElement).toBe(outside)
  })

  it("ignores non-HTML focus targets inside the virtualized list", () => {
    renderPreview(
      Array.from({ length: 21 }, (_, index) => buildItem(String(index))),
    )
    const scroller = screen.getByTestId("virtualized-preview")
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    scroller.append(svg)
    fireEvent.focus(svg)
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    expect(scroller).not.toHaveFocus()
  })

  it("preserves an SVG focus target outside the remembered row", () => {
    const { container } = renderPreview(
      Array.from({ length: 21 }, (_, index) => buildItem(String(index))),
    )
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    svg.setAttribute("tabindex", "0")
    container.append(svg)
    screen.getByLabelText("edit-model-0").focus()
    svg.focus()
    expect(document.activeElement).toBe(svg)
    mockVirtuoso.rangeChanged?.({ startIndex: 2, endIndex: 3 })
    expect(document.activeElement).toBe(svg)
  })
})
