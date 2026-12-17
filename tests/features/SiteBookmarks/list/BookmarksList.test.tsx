import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import BookmarksList from "~/features/SiteBookmarks/list/BookmarksList"
import { useBookmarksListViewModel } from "~/features/SiteBookmarks/list/useBookmarksListViewModel"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { SiteBookmark, Tag, TagStore } from "~/types"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

let bookmarksMock: SiteBookmark[] = []
let isInitialLoadMock = false
let pinnedAccountIdsMock: string[] = []
let orderedAccountIdsMock: string[] = []
let tagsMock: Tag[] = []
let tagStoreMock: TagStore = { version: 1, tagsById: {} }

const togglePinAccountMock = vi.fn()
const handleBookmarkReorderMock = vi.fn()
const loadAccountDataMock = vi.fn()

const {
  mockCreateTab,
  mockCloseIfPopup,
  mockDeleteBookmark,
  toastSuccessMock,
  toastErrorMock,
  clipboardWriteTextMock,
  openAddBookmarkMock,
  openEditBookmarkMock,
  startProductAnalyticsActionMock,
  trackProductAnalyticsActionStartedMock,
  completeProductAnalyticsActionMock,
} = vi.hoisted(() => ({
  mockCreateTab: vi.fn().mockResolvedValue(undefined),
  mockCloseIfPopup: vi.fn(),
  mockDeleteBookmark: vi.fn().mockResolvedValue(true),
  toastSuccessMock: vi.fn(),
  toastErrorMock: vi.fn(),
  clipboardWriteTextMock: vi.fn().mockResolvedValue(undefined),
  openAddBookmarkMock: vi.fn(),
  openEditBookmarkMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
  trackProductAnalyticsActionStartedMock: vi.fn(),
  completeProductAnalyticsActionMock: vi.fn(),
}))

vi.mock("~/services/accounts/accountStorage/bookmarkRepository", () => ({
  bookmarkRepository: {
    deleteBookmark: mockDeleteBookmark,
  },
}))

vi.mock("~/utils/browser/tabs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/utils/browser/tabs")>()
  return { ...actual, createTab: mockCreateTab }
})

vi.mock("~/utils/navigation/popup", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/popup")>()
  return { ...actual, closeIfPopup: mockCloseIfPopup }
})

vi.mock("~/lib/notify", () => ({
  default: {
    success: toastSuccessMock,
    error: toastErrorMock,
  },
}))

vi.mock("~/hooks/useMediaQuery", () => ({
  useIsSmallScreen: () => false,
  useIsDesktop: () => false,
}))

// DnD-kit mocks keep the bookmark list UI renderable without simulating drag events.
vi.mock("@dnd-kit/core", () => ({
  closestCenter: vi.fn(),
  DndContext: ({ children }: { children: any }) => children,
  KeyboardSensor: vi.fn(),
  PointerSensor: vi.fn(),
  useSensor: vi.fn(),
  useSensors: () => [],
}))

vi.mock("@dnd-kit/sortable", () => ({
  arrayMove: (array: any[], from: number, to: number) => {
    const next = array.slice()
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    return next
  },
  SortableContext: ({ children }: { children: any }) => children,
  verticalListSortingStrategy: vi.fn(),
  useSortable: () => ({
    attributes: {},
    listeners: {},
    setNodeRef: vi.fn(),
    setActivatorNodeRef: vi.fn(),
    transform: null,
    transition: undefined,
    isDragging: false,
  }),
}))

vi.mock("~/features/AccountManagement/data/AccountDataContext", () => ({
  useAccountDataContext: () => ({
    bookmarks: bookmarksMock,
    isInitialLoad: isInitialLoadMock,
    pinnedAccountIds: pinnedAccountIdsMock,
    orderedAccountIds: orderedAccountIdsMock,
    tags: tagsMock,
    tagStore: tagStoreMock,
    isAccountPinned: (id: string) => pinnedAccountIdsMock.includes(id),
    togglePinAccount: togglePinAccountMock,
    handleBookmarkReorder: handleBookmarkReorderMock,
    loadAccountData: loadAccountDataMock,
  }),
}))

vi.mock("~/features/SiteBookmarks/editor/BookmarkDialogStateContext", () => ({
  useBookmarkDialogContext: () => ({
    openAddBookmark: openAddBookmarkMock,
    openEditBookmark: openEditBookmarkMock,
  }),
}))

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/services/productAnalytics/actions")>()

  return {
    ...actual,
    startProductAnalyticsAction: (...args: any[]) =>
      startProductAnalyticsActionMock(...args),
    trackProductAnalyticsActionStarted: (...args: any[]) =>
      trackProductAnalyticsActionStartedMock(...args),
  }
})

const expectBookmarkActionTracked = (
  actionId: (typeof PRODUCT_ANALYTICS_ACTION_IDS)[keyof typeof PRODUCT_ANALYTICS_ACTION_IDS],
  surfaceId: (typeof PRODUCT_ANALYTICS_SURFACE_IDS)[keyof typeof PRODUCT_ANALYTICS_SURFACE_IDS],
) => {
  expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
    featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BookmarkManagement,
    actionId,
    surfaceId,
    entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
  })
}

const deleteBookmarkActionContext = {
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.BookmarkManagement,
  actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteBookmark,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
}

const expectConfirmedDeleteBookmarkActionStarted = () => {
  expect(startProductAnalyticsActionMock).toHaveBeenCalledWith(
    deleteBookmarkActionContext,
  )
  expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith(
    deleteBookmarkActionContext,
  )
}

beforeEach(() => {
  vi.useRealTimers()
  bookmarksMock = []
  isInitialLoadMock = false
  pinnedAccountIdsMock = []
  orderedAccountIdsMock = []
  tagsMock = []
  tagStoreMock = { version: 1, tagsById: {} }

  togglePinAccountMock.mockReset()
  handleBookmarkReorderMock.mockReset()
  loadAccountDataMock.mockReset()

  mockCreateTab.mockReset().mockResolvedValue(undefined)
  mockCloseIfPopup.mockClear()
  mockDeleteBookmark.mockClear()
  toastSuccessMock.mockClear()
  toastErrorMock.mockClear()
  clipboardWriteTextMock.mockReset().mockResolvedValue(undefined)
  openAddBookmarkMock.mockClear()
  openEditBookmarkMock.mockClear()
  startProductAnalyticsActionMock.mockReset()
  trackProductAnalyticsActionStartedMock.mockReset()
  completeProductAnalyticsActionMock.mockReset()
  startProductAnalyticsActionMock.mockReturnValue({
    complete: completeProductAnalyticsActionMock,
  })
  completeProductAnalyticsActionMock.mockResolvedValue(undefined)

  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      writeText: clipboardWriteTextMock,
    },
  })
})

describe("BookmarksList", () => {
  it("keeps the empty bookmark badge unless the host provides a page header", async () => {
    const { rerender } = render(<BookmarksList />)
    const heading = await screen.findByRole("heading", {
      name: "bookmark:emptyState",
    })
    expect(heading.previousElementSibling).toHaveClass("bg-primary-soft")
    expect(heading.previousElementSibling).not.toHaveClass("sm:bg-transparent")

    rerender(<BookmarksList hasPageHeader />)
    expect(heading.previousElementSibling).toHaveClass("sm:bg-transparent")
  })

  it("waits for saved bookmarks before showing first-use guidance", async () => {
    isInitialLoadMock = true
    const { rerender } = render(<BookmarksList />)
    expect(await screen.findByText("common:status.loading")).toBeVisible()
    expect(screen.queryByText("bookmark:emptyState")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "bookmark:addFirstBookmark" }),
    ).not.toBeInTheDocument()

    isInitialLoadMock = false
    rerender(<BookmarksList />)
    expect(screen.getByText("bookmark:description")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "bookmark:addFirstBookmark" }),
    ).toBeVisible()
  })
  const createBookmark = (id: string, name: string): SiteBookmark => ({
    id,
    name,
    url: `https://${id}.example.com`,
    tagIds: [],
    notes: "",
    created_at: 0,
    updated_at: 0,
  })

  it("explains an empty search and clears it without offering first-use onboarding", async () => {
    bookmarksMock = [createBookmark("docs", "Saved Docs")]
    render(<BookmarksList initialSearchQuery="missing-bookmark" />)
    expect(await screen.findByText("bookmark:search.noResults")).toBeVisible()
    expect(screen.queryByText("bookmark:emptyState")).not.toBeInTheDocument()
    await userEvent.setup().click(
      within(screen.getByRole("status")).getByRole("button", {
        name: "common:actions.clear",
      }),
    )
    expect(
      await screen.findByRole("button", { name: "Saved Docs" }),
    ).toBeVisible()
  })

  it("keeps pinned ordering, reorders known rows and ignores invalid drag targets", () => {
    bookmarksMock = [
      createBookmark("b1", "Docs"),
      createBookmark("b2", "Console"),
      createBookmark("b3", "Admin"),
    ]
    pinnedAccountIdsMock = ["b1", "missing"]
    orderedAccountIdsMock = ["b1", "b2", "missing"]
    const { result } = renderHook(() => useBookmarksListViewModel())
    expect(result.current.sortedIds).toEqual(["b1", "b2", "b3"])
    act(() => result.current.reorder("b3", "b2"))
    expect(handleBookmarkReorderMock).toHaveBeenCalledExactlyOnceWith([
      "b1",
      "b3",
      "b2",
    ])
    act(() => {
      result.current.reorder("b1", undefined)
      result.current.reorder("b1", "b1")
      result.current.reorder("missing", "b1")
      result.current.reorder("b1", "missing")
    })
    expect(handleBookmarkReorderMock).toHaveBeenCalledOnce()
  })

  it("normalizes full-width search and clears filtering before allowing reorder", () => {
    bookmarksMock = [
      createBookmark("b1", "Docs"),
      createBookmark("b2", "Console"),
    ]
    const { result } = renderHook(() => useBookmarksListViewModel("ＤＯＣＳ"))
    expect(result.current.displayedResults.map((item) => item.id)).toEqual([
      "b1",
    ])
    act(() => result.current.reorder("b1", "b2"))
    expect(handleBookmarkReorderMock).not.toHaveBeenCalled()
    act(() => result.current.clearSearch())
    expect(result.current.query).toBe("")
    expect(result.current.displayedResults).toHaveLength(2)
    expect(result.current.dragDisabled).toBe(false)
  })

  it("reports open, clipboard and pin failures without a false success", async () => {
    const bookmark = createBookmark("b1", "Docs")
    bookmarksMock = [bookmark]
    mockCreateTab.mockRejectedValueOnce(new Error("Tab unavailable"))
    clipboardWriteTextMock.mockRejectedValueOnce(
      new Error("Clipboard unavailable"),
    )
    togglePinAccountMock.mockResolvedValueOnce(false)
    const { result } = renderHook(() => useBookmarksListViewModel())
    await act(async () => {
      await result.current.handleOpenBookmark(bookmark)
      await result.current.handleCopyUrl(bookmark)
      await result.current.handleTogglePin(bookmark)
    })
    expect(mockCloseIfPopup).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledTimes(3)
    expect(toastSuccessMock).not.toHaveBeenCalled()
    pinnedAccountIdsMock = [bookmark.id]
    togglePinAccountMock.mockResolvedValueOnce(true)
    await act(async () => {
      await result.current.handleTogglePin(bookmark)
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "messages:toast.success.bookmarkUnpinned",
    )
  })

  it("renders empty state and opens add bookmark dialog", async () => {
    render(<BookmarksList />)

    expect(await screen.findByText("bookmark:emptyState")).toBeInTheDocument()

    fireEvent.click(
      await screen.findByRole("button", { name: "bookmark:addFirstBookmark" }),
    )

    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.OpenCreateBookmarkDialog,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementEmptyState,
    )
    expect(openAddBookmarkMock).toHaveBeenCalledTimes(1)
  })

  it("filters bookmarks by initialSearchQuery", async () => {
    const b1: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: ["t1"],
      notes: "read me",
      created_at: 0,
      updated_at: 0,
    }
    const b2: SiteBookmark = {
      id: "b2",
      name: "Console",
      url: "https://example.com/admin",
      tagIds: ["t2"],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [b1, b2]
    tagsMock = [
      { id: "t1", name: "Tag One", createdAt: 0, updatedAt: 0 },
      { id: "t2", name: "Tag Two", createdAt: 0, updatedAt: 0 },
    ]
    tagStoreMock = {
      version: 1,
      tagsById: {
        t1: atIndex(tagsMock, 0),
        t2: atIndex(tagsMock, 1),
      },
    }

    render(<BookmarksList initialSearchQuery="docs" />)

    expect(await screen.findByText("Docs")).toBeInTheDocument()
    await waitFor(() => {
      expect(screen.queryByText("Console")).not.toBeInTheDocument()
    })
  })

  it("filters bookmarks by selected tags", async () => {
    const b1: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: ["t1"],
      notes: "read me",
      created_at: 0,
      updated_at: 0,
    }
    const b2: SiteBookmark = {
      id: "b2",
      name: "Console",
      url: "https://example.com/admin",
      tagIds: ["t2"],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [b1, b2]
    tagsMock = [
      { id: "t1", name: "Tag One", createdAt: 0, updatedAt: 0 },
      { id: "t2", name: "Tag Two", createdAt: 0, updatedAt: 0 },
    ]
    tagStoreMock = {
      version: 1,
      tagsById: {
        t1: atIndex(tagsMock, 0),
        t2: atIndex(tagsMock, 1),
      },
    }

    render(<BookmarksList />)

    expect(await screen.findByText("Docs")).toBeInTheDocument()
    expect(await screen.findByText("Console")).toBeInTheDocument()

    fireEvent.click(await screen.findByRole("button", { name: /Tag One/ }))

    await waitFor(() => {
      expect(screen.getByText("Docs")).toBeInTheDocument()
      expect(screen.queryByText("Console")).not.toBeInTheDocument()
    })
  })

  it("supports row actions (open/copy/edit)", async () => {
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    togglePinAccountMock.mockResolvedValue(true)

    render(<BookmarksList />)

    fireEvent.click(
      await screen.findByRole("button", { name: "bookmark:actions.open" }),
    )

    await waitFor(() => {
      expect(mockCreateTab).toHaveBeenCalledWith(
        "https://example.com/docs",
        true,
      )
    })
    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.OpenBookmark,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )
    expect(mockCloseIfPopup).toHaveBeenCalledTimes(1)

    fireEvent.click(
      await screen.findByRole("button", { name: "bookmark:actions.copyUrl" }),
    )

    await waitFor(() => {
      expect(clipboardWriteTextMock).toHaveBeenCalledWith(
        "https://example.com/docs",
      )
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "messages:toast.success.bookmarkUrlCopied",
    )
    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.CopyBookmarkUrl,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )

    fireEvent.click(
      await screen.findByRole("button", { name: "common:actions.edit" }),
    )
    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.OpenEditBookmarkDialog,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )
    expect(openEditBookmarkMock).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "b1",
        name: "Docs",
        url: "https://example.com/docs",
      }),
    )
  })

  it("opens bookmark when clicking name or url", async () => {
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]

    render(<BookmarksList />)

    fireEvent.click(await screen.findByRole("button", { name: "Docs" }))

    await waitFor(() => {
      expect(mockCreateTab).toHaveBeenCalledWith(
        "https://example.com/docs",
        true,
      )
    })
    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.OpenBookmark,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )
    expect(mockCloseIfPopup).toHaveBeenCalledTimes(1)

    mockCreateTab.mockClear()
    mockCloseIfPopup.mockClear()

    fireEvent.click(
      await screen.findByRole("button", { name: "https://example.com/docs" }),
    )

    await waitFor(() => {
      expect(mockCreateTab).toHaveBeenCalledWith(
        "https://example.com/docs",
        true,
      )
    })
    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.OpenBookmark,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )
    expect(mockCloseIfPopup).toHaveBeenCalledTimes(1)
  })

  it("shows drag handles only when not filtering", async () => {
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]

    const { unmount } = render(<BookmarksList />)
    expect(
      await screen.findByRole("button", { name: "bookmark:list.dragHandle" }),
    ).toBeInTheDocument()

    unmount()

    render(<BookmarksList initialSearchQuery="docs" />)
    expect(
      screen.queryByRole("button", { name: "bookmark:list.dragHandle" }),
    ).not.toBeInTheDocument()
  })

  it("pins a bookmark from its actions menu", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    togglePinAccountMock.mockResolvedValue(true)
    loadAccountDataMock.mockResolvedValue(undefined)
    mockDeleteBookmark.mockResolvedValue(true)

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "bookmark:actions.pin" }),
    )

    expectBookmarkActionTracked(
      PRODUCT_ANALYTICS_ACTION_IDS.ToggleBookmarkPin,
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsBookmarkManagementRowActions,
    )
    expect(togglePinAccountMock).toHaveBeenCalledWith("b1")
    await waitFor(() => {
      expect(toastSuccessMock).toHaveBeenCalledWith(
        "messages:toast.success.bookmarkPinned",
      )
    })
  })

  it("deletes a bookmark after confirmation", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    togglePinAccountMock.mockResolvedValue(true)
    loadAccountDataMock.mockResolvedValue(undefined)
    mockDeleteBookmark.mockResolvedValue(true)

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "common:actions.delete" }),
    )

    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith(
      deleteBookmarkActionContext,
    )
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()

    const dialog = await screen.findByRole("dialog")
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "common:actions.delete",
      }),
    )
    expectConfirmedDeleteBookmarkActionStarted()

    await waitFor(() => {
      expect(mockDeleteBookmark).toHaveBeenCalledWith("b1")
    })
    expect(loadAccountDataMock).toHaveBeenCalledTimes(1)
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "messages:toast.success.bookmarkDeleted",
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("displays working state during deletion and closes dialog immediately on success", async () => {
    const user = userEvent.setup()
    let resolveDelete!: (value: boolean) => void
    const deletePromise = new Promise<boolean>((resolve) => {
      resolveDelete = resolve
    })
    mockDeleteBookmark.mockReturnValue(deletePromise)

    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }
    bookmarksMock = [bookmark]

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "common:actions.delete" }),
    )

    const dialog = await screen.findByRole("dialog")
    const confirmButton = await within(dialog).findByRole("button", {
      name: "common:actions.delete",
    })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(
        within(dialog).getByRole("button", { name: "common:status.deleting" }),
      ).toHaveAttribute("aria-busy", "true")
    })

    resolveDelete(true)

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
    expect(toastSuccessMock).toHaveBeenCalledWith(
      "messages:toast.success.bookmarkDeleted",
    )
  })

  it("blocks a new delete selection until the previous deletion reload finishes", async () => {
    let finishReload!: () => void
    loadAccountDataMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        finishReload = resolve
      }),
    )
    bookmarksMock = [
      {
        id: "b1",
        name: "First",
        url: "https://example.com/first",
        tagIds: [],
        notes: "",
        created_at: 0,
        updated_at: 0,
      },
      {
        id: "b2",
        name: "Second",
        url: "https://example.com/second",
        tagIds: [],
        notes: "",
        created_at: 0,
        updated_at: 0,
      },
    ]
    // Menu hit testing and the working dialog are covered by the UI cases above.
    const { result } = renderHook(() => useBookmarksListViewModel())
    act(() => result.current.requestDelete(atIndex(bookmarksMock, 0)))
    let deletion!: Promise<void>
    await act(async () => {
      deletion = result.current.handleConfirmDelete()
    })
    expect(loadAccountDataMock).toHaveBeenCalledTimes(1)
    expect(result.current.isDeleting).toBe(true)
    expect(result.current.deleteTarget).toBeNull()
    act(() => result.current.requestDelete(atIndex(bookmarksMock, 1)))
    expect(result.current.deleteTarget).toBeNull()
    await act(async () => {
      finishReload()
      await deletion
    })
    expect(result.current.isDeleting).toBe(false)
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
    act(() => result.current.requestDelete(atIndex(bookmarksMock, 1)))
    expect(result.current.deleteTarget?.id).toBe("b2")
    expect(mockDeleteBookmark).toHaveBeenCalledWith("b1")
    expect(mockDeleteBookmark).toHaveBeenCalledTimes(1)
  })

  it("offers the unpin action for a pinned bookmark", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    pinnedAccountIdsMock = [bookmark.id]

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )

    expect(
      await screen.findByRole("menuitem", {
        name: "bookmark:actions.unpin",
      }),
    ).toBeInTheDocument()
  })

  it("does not start delete bookmark analytics when confirmation is cancelled", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "common:actions.delete" }),
    )

    const dialog = await screen.findByRole("dialog")
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "common:actions.cancel",
      }),
    )

    expect(mockDeleteBookmark).not.toHaveBeenCalled()
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
    expect(trackProductAnalyticsActionStartedMock).not.toHaveBeenCalledWith(
      deleteBookmarkActionContext,
    )
  })

  it("tracks delete bookmark failure when storage delete returns false", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    mockDeleteBookmark.mockResolvedValue(false)

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "common:actions.delete" }),
    )

    const dialog = await screen.findByRole("dialog")
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "common:actions.delete",
      }),
    )
    expectConfirmedDeleteBookmarkActionStarted()

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
      )
    })
    expect(loadAccountDataMock).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith(
      "messages:toast.error.operationFailed",
    )
  })

  it("tracks delete bookmark failure when storage delete rejects", async () => {
    const user = userEvent.setup()
    const bookmark: SiteBookmark = {
      id: "b1",
      name: "Docs",
      url: "https://example.com/docs",
      tagIds: [],
      notes: "",
      created_at: 0,
      updated_at: 0,
    }

    bookmarksMock = [bookmark]
    mockDeleteBookmark.mockRejectedValue(new Error("delete failed"))

    render(<BookmarksList />)

    await user.click(
      await screen.findByRole("button", { name: "common:actions.more" }),
    )
    await user.click(
      await screen.findByRole("menuitem", { name: "common:actions.delete" }),
    )

    const dialog = await screen.findByRole("dialog")
    fireEvent.click(
      await within(dialog).findByRole("button", {
        name: "common:actions.delete",
      }),
    )
    expectConfirmedDeleteBookmarkActionStarted()

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
      )
    })
    expect(loadAccountDataMock).not.toHaveBeenCalled()
    expect(toastErrorMock).toHaveBeenCalledWith(
      "messages:toast.error.operationFailed",
    )
  })
})
