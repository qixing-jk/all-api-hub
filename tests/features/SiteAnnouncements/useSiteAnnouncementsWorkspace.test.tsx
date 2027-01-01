import { act, renderHook, waitFor } from "@testing-library/react"
import { beforeEach, expect, it, vi } from "vitest"

import { useSiteAnnouncementsWorkspace } from "~/features/SiteAnnouncements/useSiteAnnouncementsWorkspace"
import { PRODUCT_ANALYTICS_SURFACE_IDS } from "~/services/productAnalytics/contracts"
import { SiteAnnouncementsMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import type {
  SiteAnnouncementRecordView,
  SiteAnnouncementStatusView,
} from "~/types/siteAnnouncements"

const mocks = vi.hoisted(() => ({ send: vi.fn() }))
beforeEach(() => mocks.send.mockReset())
vi.mock("~/features/DevPanel", () => ({ useRegisterDevPanelSection: vi.fn() }))
vi.mock("~/features/SiteAnnouncements/useSiteAnnouncementsDevSection", () => ({
  useSiteAnnouncementsDevSection: vi.fn(),
}))
vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccounts: async () => [] },
}))
vi.mock("~/services/siteAnnouncements/messaging", () => ({
  sendSiteAnnouncementsMessage: mocks.send,
}))
vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: () => ({ complete: vi.fn() }),
}))

it("marks a newly expanded unread message when another expansion update is pending", async () => {
  const records = ["first", "second"].map((id) => ({
    id,
    title: id,
    siteKey: "site",
    siteType: "sub2api",
    siteName: "Site",
    baseUrl: "https://example.com",
    accountId: "account",
    sourceScope: "account",
    content: "Message",
    fingerprint: id,
    firstSeenAt: 1,
    lastSeenAt: 1,
    read: false,
    canSyncRead: id === "second",
  })) as SiteAnnouncementRecordView[]
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data: type === SiteAnnouncementsMessageTypes.ListRecords ? records : [],
  }))
  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.records).toHaveLength(2))
  await act(async () => {
    result.current.toggleExpanded(records[0]!)
    result.current.toggleExpanded(records[1]!)
  })
  expect(result.current.expandedIds.has("second")).toBe(true)
  expect(mocks.send).toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.MarkRead,
    { recordId: "second" },
  )
})

it("reports a rejected mark-read operation without changing cached read state", async () => {
  const record = {
    id: "unread",
    siteKey: "site",
    title: "Title",
    content: "Message",
    siteName: "Site",
    baseUrl: "https://example.com",
    read: false,
    firstSeenAt: 1,
    lastSeenAt: 1,
  } as SiteAnnouncementRecordView
  mocks.send.mockImplementation(async (type: string) => {
    if (type === SiteAnnouncementsMessageTypes.MarkRead)
      throw new Error("offline")
    return {
      success: true,
      data: type === SiteAnnouncementsMessageTypes.ListRecords ? [record] : [],
    }
  })
  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.records).toHaveLength(1))
  await act(async () => {
    await result.current.handleMarkRead("unread")
  })
  expect(result.current.records[0]?.read).toBe(false)
})

it("accepts legacy mark-all replies without numeric counts and reloads records", async () => {
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data: type === SiteAnnouncementsMessageTypes.MarkAllRead ? undefined : [],
  }))
  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))
  await act(async () => {
    await result.current.handleMarkAllRead()
  })
  expect(mocks.send).toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.MarkAllRead,
    { siteKey: undefined },
  )
  expect(
    mocks.send.mock.calls.filter(
      ([type]) => type === SiteAnnouncementsMessageTypes.ListRecords,
    ),
  ).toHaveLength(2)
})

it("keeps unavailable unsupported sources out of the unsupported-only state", async () => {
  const unavailableUnsupported = {
    siteKey: "disabled-source",
    siteName: "Disabled source",
    siteType: "sub2api",
    baseUrl: "https://example.com",
    accountId: "disabled-account",
    sourceScope: "account",
    status: "unsupported",
    unavailable: true,
    records: [],
  } as SiteAnnouncementStatusView
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data:
      type === SiteAnnouncementsMessageTypes.GetStatus
        ? [unavailableUnsupported]
        : [],
  }))

  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))

  expect(result.current.onlyUnsupported).toBe(false)
  expect(result.current.showNoAccountsSetup).toBe(true)
  expect(result.current.canRunManualCheck).toBe(true)
})

it("allows manual recovery when cached unsupported status has incomplete source discovery", async () => {
  const unsupported = {
    siteKey: "cached-source",
    siteName: "Cached source",
    siteType: "sub2api",
    baseUrl: "https://example.com",
    accountId: "cached-account",
    sourceScope: "account",
    status: "unsupported",
    sourceDiscoveryIncomplete: true,
    records: [],
  } as SiteAnnouncementStatusView
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data: type === SiteAnnouncementsMessageTypes.GetStatus ? [unsupported] : [],
  }))

  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))

  expect(result.current.onlyUnsupported).toBe(false)
  expect(result.current.canRunManualCheck).toBe(true)
})

it("suppresses manual checks when a complete inventory is unsupported", async () => {
  const unsupported = {
    siteKey: "unsupported-source",
    siteName: "Unsupported source",
    siteType: "sub2api",
    baseUrl: "https://example.com",
    accountId: "unsupported-account",
    sourceScope: "account",
    status: "unsupported",
    records: [],
  } as SiteAnnouncementStatusView
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data: type === SiteAnnouncementsMessageTypes.GetStatus ? [unsupported] : [],
  }))

  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))

  expect(result.current.onlyUnsupported).toBe(true)
  expect(result.current.canRunManualCheck).toBe(false)
})

it("does not send an explicit retry when no selected sources remain available", async () => {
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data: type === SiteAnnouncementsMessageTypes.ListRecords ? [] : [],
  }))
  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))

  await act(async () => {
    await result.current.handleCheckAccounts([])
  })

  expect(result.current.checkFeedback).toBe(
    "siteAnnouncements:checkResults.unavailable",
  )
  expect(mocks.send).not.toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.CheckNow,
    expect.anything(),
  )
})

it("excludes unavailable cached sources from an unscoped manual check", async () => {
  const cached = {
    id: "cached",
    siteKey: "unavailable-source",
    title: "Cached announcement",
    content: "Message",
    siteName: "Unavailable source",
    siteType: "sub2api",
    baseUrl: "https://example.com",
    accountId: "disabled-account",
    sourceScope: "account",
    fingerprint: "cached",
    firstSeenAt: 1,
    lastSeenAt: 1,
    read: false,
  } as SiteAnnouncementRecordView
  mocks.send.mockImplementation(async (type: string) => ({
    success: true,
    data:
      type === SiteAnnouncementsMessageTypes.ListRecords
        ? [cached]
        : type === SiteAnnouncementsMessageTypes.GetStatus
          ? [
              {
                siteKey: cached.siteKey,
                siteName: cached.siteName,
                siteType: cached.siteType,
                baseUrl: cached.baseUrl,
                accountId: cached.accountId,
                sourceScope: "account",
                status: "success",
                unavailable: true,
                records: [cached],
              },
            ]
          : [],
  }))
  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.isLoading).toBe(false))

  await act(async () => {
    await result.current.handleCheckNow(
      PRODUCT_ANALYTICS_SURFACE_IDS.OptionsSiteAnnouncementsPage,
    )
  })

  expect(result.current.canRunManualCheck).toBe(false)
  expect(mocks.send).not.toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.CheckNow,
    expect.anything(),
  )
})

it("retains the complete selected site scope when grouped source order changes after a check", async () => {
  const source = (siteKey: string, accountId: string) =>
    ({
      siteKey,
      siteName: "Shared site",
      siteType: "new-api",
      baseUrl: "https://shared.example.com",
      accountId,
      sourceScope: siteKey === "account-a" ? "account" : "site",
      status: "never",
      records: [],
    }) as SiteAnnouncementStatusView
  const sources = [
    source("site-z", "site-account"),
    source("account-a", "account"),
  ]
  const records = sources.map(
    (item) =>
      ({
        id: item.siteKey,
        title: item.siteKey,
        siteKey: item.siteKey,
        siteType: item.siteType,
        siteName: item.siteName,
        baseUrl: item.baseUrl,
        accountId: item.accountId,
        sourceScope: item.sourceScope,
        content: "Message",
        fingerprint: item.siteKey,
        firstSeenAt: 1,
        lastSeenAt: 1,
        read: false,
        canSyncRead: false,
      }) as SiteAnnouncementRecordView,
  )
  let statusReadCount = 0
  mocks.send.mockImplementation(async (type: string) => {
    if (type === SiteAnnouncementsMessageTypes.GetStatus) {
      statusReadCount += 1
      return {
        success: true,
        data: statusReadCount === 1 ? sources : [...sources].reverse(),
      }
    }
    if (type === SiteAnnouncementsMessageTypes.CheckNow)
      return {
        success: true,
        data: { checked: 1, failed: 0, unsupported: 0 },
      }
    return {
      success: true,
      data: type === SiteAnnouncementsMessageTypes.ListRecords ? records : [],
    }
  })

  const { result } = renderHook(() =>
    useSiteAnnouncementsWorkspace({ pollingEnabled: false }),
  )
  await waitFor(() => expect(result.current.status).toHaveLength(2))
  await act(async () => {
    result.current.setSiteKey("site-z")
  })
  await waitFor(() => expect(result.current.siteKey).toBe("account-a"))
  expect(result.current.totalCount).toBe(2)

  await act(async () => {
    await result.current.handleCheckAccounts([sources[0]!])
  })
  expect(statusReadCount).toBe(2)
  expect(result.current.siteKey).toBe("account-a")
  expect(result.current.totalCount).toBe(2)
  await act(async () => {
    await result.current.handleMarkAllRead()
  })
  expect(mocks.send).toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.MarkAllRead,
    { siteKey: "site-z" },
  )
  expect(mocks.send).toHaveBeenCalledWith(
    SiteAnnouncementsMessageTypes.MarkAllRead,
    { siteKey: "account-a" },
  )
})
