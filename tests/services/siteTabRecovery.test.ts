import { beforeEach, expect, it, vi } from "vitest"

import {
  assertSiteTabOrigin,
  findMatchingSiteTab,
  focusSiteTab,
  reloadSiteTabAndWait,
  resolveOrCreateSiteTab,
} from "~/services/browsingContext/siteTabRecovery"
import { waitForTabComplete } from "~/services/browsingContext/tempPage/browserAdapter"
import {
  createTab,
  focusTab,
  getActiveTab,
  getCurrentTab,
  getTab,
  onTabUpdated,
  queryTabs,
  reloadTab,
} from "~/utils/browser/tabs"

vi.mock("~/services/browsingContext/tempPage/browserAdapter", () => ({
  waitForTabComplete: vi.fn(),
}))
vi.mock("~/utils/browser/tabs", () => ({
  createTab: vi.fn(),
  focusTab: vi.fn(),
  getActiveTab: vi.fn(),
  getCurrentTab: vi.fn(),
  getTab: vi.fn(),
  onTabUpdated: vi.fn(),
  queryTabs: vi.fn(),
  reloadTab: vi.fn(),
}))

const origin = "https://example.test"
const siteUrl = `${origin}/profile`
const current = { windowId: 4, incognito: true, cookieStoreId: "container-a" }

function tab(id: number, properties: Partial<browser.tabs.Tab> = {}) {
  return {
    ...current,
    id,
    url: siteUrl,
    active: false,
    status: "complete",
    ...properties,
  } as browser.tabs.Tab
}

beforeEach(() => {
  vi.spyOn(browser.runtime, "sendMessage").mockResolvedValue({
    success: true,
    tabIds: [],
  })
  vi.mocked(getCurrentTab).mockResolvedValue(tab(100))
  vi.mocked(queryTabs).mockResolvedValue([])
  vi.mocked(reloadTab).mockResolvedValue()
  vi.mocked(waitForTabComplete).mockResolvedValue()
})

it.each([undefined, 5, 8])(
  "ignores a temporary detection tab when selecting or focusing a user page (preferred %s)",
  async (preferred) => {
    vi.mocked(queryTabs).mockResolvedValue([tab(5, { active: true }), tab(8)])
    vi.mocked(browser.runtime.sendMessage).mockResolvedValue({
      success: true,
      tabIds: [5],
    })
    vi.mocked(getTab).mockImplementation(async (id) => tab(id))
    await expect(resolveOrCreateSiteTab(siteUrl, preferred)).resolves.toEqual({
      tabId: 8,
      existing: true,
      cookieStoreId: "container-a",
      origin,
    })
    await focusSiteTab(siteUrl, preferred)
    expect(focusTab).toHaveBeenCalledExactlyOnceWith(tab(8), undefined)
    expect(createTab).not.toHaveBeenCalled()
  },
)

it("opens a user page when the only matching tab is temporary", async () => {
  vi.mocked(queryTabs).mockResolvedValue([tab(5)])
  vi.mocked(browser.runtime.sendMessage).mockResolvedValue({
    success: true,
    tabIds: [5],
  })
  vi.mocked(createTab).mockResolvedValue(tab(9))
  await expect(resolveOrCreateSiteTab(siteUrl)).resolves.toEqual({
    tabId: 9,
    existing: false,
    cookieStoreId: "container-a",
    origin,
  })
  expect(createTab).toHaveBeenCalledExactlyOnceWith(origin, true, {
    windowId: 4,
    cookieStoreId: "container-a",
  })
})

it("leaves candidate tabs alone when ownership cannot be confirmed", async () => {
  vi.mocked(queryTabs).mockResolvedValue([tab(5)])
  vi.mocked(browser.runtime.sendMessage).mockResolvedValue({ success: false })
  await expect(resolveOrCreateSiteTab(siteUrl)).rejects.toThrow()
  expect(createTab).not.toHaveBeenCalled()
  expect(reloadTab).not.toHaveBeenCalled()
  expect(focusTab).not.toHaveBeenCalled()
})

it.each([
  [8, 8],
  [5, 7],
  [6, 7],
  [9, 7],
  [undefined, 7],
] as const)(
  "prefers an eligible site tab in the invoking context (%s)",
  async (preferred, expected) => {
    vi.mocked(queryTabs).mockResolvedValue([
      tab(5, { incognito: false }),
      tab(6, { cookieStoreId: "container-b" }),
      tab(9, { url: "https://example.test:8080/profile" }),
      tab(8, { windowId: 5, active: true }),
      tab(10),
      tab(7, { active: true }),
    ])
    const result = await findMatchingSiteTab(siteUrl, preferred)
    expect(queryTabs).toHaveBeenCalledExactlyOnceWith({ url: `${origin}/*` })
    expect(result.origin).toBe(origin)
    expect(result.current).toMatchObject(current)
    expect(result.tab?.id).toBe(expected)
  },
)

it.each(["container-b", undefined])(
  "does not use a new tab whose container differs from the selected one (%s)",
  async (cookieStoreId) => {
    vi.mocked(createTab).mockResolvedValue(tab(20, { cookieStoreId }))
    await expect(
      resolveOrCreateSiteTab(siteUrl, 8, "container-a"),
    ).rejects.toThrow("SITE_TAB_UNAVAILABLE")
  },
)

it.each([
  "present",
  "closed",
  "navigated",
  "internal",
  "no replacement",
] as const)(
  "keeps the sidebar in the selected container when the original page is %s",
  async (state) => {
    const other = tab(30, { active: true, cookieStoreId: "container-b" })
    const original = tab(
      8,
      state === "navigated" ? { url: "https://other.test" } : {},
    )
    const replacement = tab(11)
    vi.mocked(getCurrentTab).mockResolvedValue(undefined)
    vi.mocked(getActiveTab).mockResolvedValue(other)
    vi.mocked(queryTabs).mockResolvedValue([
      other,
      tab(14, { incognito: false }),
      ...(state === "no replacement" ? [] : [replacement]),
      ...(state === "closed" || state === "no replacement" ? [] : [original]),
    ])
    if (state === "internal")
      vi.mocked(browser.runtime.sendMessage).mockResolvedValue({
        success: true,
        tabIds: [original.id],
      })
    vi.mocked(getTab).mockImplementation(async (id) => tab(id))
    vi.mocked(createTab).mockResolvedValue(tab(20))
    const expected =
      state === "present" ? 8 : state === "no replacement" ? 20 : 11
    const result = await resolveOrCreateSiteTab(siteUrl, 8, "container-a")
    expect(result.tabId).toBe(expected)
    expect(result.cookieStoreId).toBe("container-a")
    if (state === "no replacement") {
      expect(createTab).toHaveBeenCalledExactlyOnceWith(origin, true, {
        windowId: 4,
        cookieStoreId: "container-a",
      })
    } else {
      await focusSiteTab(siteUrl, 8, "container-a")
      expect(focusTab).toHaveBeenCalledExactlyOnceWith(tab(expected), undefined)
      expect(createTab).not.toHaveBeenCalled()
    }
  },
)

it("validates the scheme before looking at tabs", async () => {
  await expect(findMatchingSiteTab("about:blank")).rejects.toThrow()
  expect(queryTabs).not.toHaveBeenCalled()
})

it("uses a port-free match pattern and still selects the exact origin", async () => {
  vi.mocked(queryTabs).mockResolvedValue([
    tab(7, { active: true, url: "http://localhost:4568/profile" }),
    tab(8, { url: "http://localhost:4567/profile" }),
  ])
  const result = await findMatchingSiteTab("http://localhost:4567/security")
  expect(queryTabs).toHaveBeenCalledWith({ url: "http://localhost/*" })
  expect(result.tab?.id).toBe(8)
})

it("creates the origin in the caller's container", async () => {
  vi.mocked(getCurrentTab).mockResolvedValue(undefined)
  vi.mocked(getActiveTab).mockResolvedValue(tab(100))
  vi.mocked(createTab).mockResolvedValue(tab(9))
  await expect(resolveOrCreateSiteTab(siteUrl)).resolves.toEqual({
    tabId: 9,
    existing: false,
    cookieStoreId: "container-a",
    origin,
  })
  expect(createTab).toHaveBeenCalledExactlyOnceWith(origin, true, {
    windowId: 4,
    cookieStoreId: "container-a",
  })
})

it("rechecks origin before focusing an existing tab", async () => {
  vi.mocked(queryTabs).mockResolvedValue([tab(9)])
  vi.mocked(getTab).mockResolvedValueOnce(
    tab(9, { url: "https://other.test/" }),
  )
  await expect(focusSiteTab(siteUrl)).rejects.toThrow()
  expect(focusTab).not.toHaveBeenCalled()
  vi.mocked(getTab).mockResolvedValueOnce(tab(9))
  await focusSiteTab(siteUrl)
  expect(focusTab).toHaveBeenCalledExactlyOnceWith(tab(9), undefined)
})

it("does not load or reload anything when no matching tab exists and creation is disabled", async () => {
  await expect(
    reloadSiteTabAndWait({ siteUrl, createIfMissing: false }),
  ).resolves.toBeNull()
  expect(reloadTab).not.toHaveBeenCalled()
  expect(createTab).not.toHaveBeenCalled()
  expect(waitForTabComplete).not.toHaveBeenCalled()
})

it("waits for a newly created tab without reloading it", async () => {
  vi.mocked(createTab).mockResolvedValue(tab(9))
  vi.mocked(getTab).mockResolvedValue(tab(9))
  await expect(
    reloadSiteTabAndWait({ siteUrl, createIfMissing: true }),
  ).resolves.toBe(9)
  expect(reloadTab).not.toHaveBeenCalled()
  expect(waitForTabComplete).toHaveBeenCalledExactlyOnceWith(9, { origin })
})

it("waits for the matching tab to start reloading before probing readiness and rechecks origin", async () => {
  vi.mocked(queryTabs).mockResolvedValue([tab(9)])
  vi.mocked(getTab).mockResolvedValue(tab(9))
  const detach = vi.fn()
  vi.mocked(onTabUpdated).mockReturnValue(detach)
  const reloading = reloadSiteTabAndWait({ siteUrl })
  await vi.waitFor(() => expect(reloadTab).toHaveBeenCalledExactlyOnceWith(9))
  expect(browser.runtime.sendMessage).not.toHaveBeenCalled()
  const update = vi.mocked(onTabUpdated).mock.lastCall![0]
  update(9, { status: "complete" }, tab(9))
  update(15, { status: "loading" }, tab(15))
  expect(waitForTabComplete).not.toHaveBeenCalled()
  update(9, { status: "loading" }, tab(9))
  await expect(reloading).resolves.toBe(9)
  expect(waitForTabComplete).toHaveBeenCalledExactlyOnceWith(9, { origin })
  expect(getTab).toHaveBeenCalledTimes(2)
  expect(detach).toHaveBeenCalledOnce()
})

it("rejects a tab that redirects away during reload", async () => {
  vi.mocked(queryTabs).mockResolvedValue([tab(9)])
  vi.mocked(getTab)
    .mockResolvedValueOnce(tab(9))
    .mockResolvedValueOnce(tab(9, { url: "https://other.test/" }))
  vi.mocked(onTabUpdated).mockImplementationOnce((update) => {
    vi.mocked(reloadTab).mockImplementationOnce(async () =>
      update(9, { status: "loading" }, tab(9)),
    )
    return vi.fn()
  })
  await expect(reloadSiteTabAndWait({ siteUrl })).rejects.toThrow()
})

it("rejects a tab whose URL becomes unavailable", async () => {
  vi.mocked(getTab).mockResolvedValue(tab(9, { url: undefined }))
  await expect(assertSiteTabOrigin(9, origin)).rejects.toThrow()
})
