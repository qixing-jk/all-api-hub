import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { executeTempWindowFetch } from "~/services/browsingContext/tempPage/fetchTasks"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { AuthTypeEnum } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"

it("opens a temporary bearer request in its pinned browser cookie store", async () => {
  const acquire = vi
    .spyOn(tempWindowBackgroundRuntime, "acquire")
    .mockRejectedValue(new Error("Fixture stopped before opening a page"))
  const origin = "https://sub2api.example"
  try {
    await executeTempWindowFetch(
      {
        siteType: SITE_TYPES.SUB2API,
        originUrl: origin,
        fetchUrl: `${origin}/api/v1/auth/me`,
        requestId: "browser-context-request",
        authType: AuthTypeEnum.AccessToken,
        cookieStoreId: "firefox-container-2",
      },
      true,
      vi.fn(),
    )
    expect(acquire).toHaveBeenCalledExactlyOnceWith(
      origin,
      "browser-context-request",
      true,
      { incognito: false, cookieStoreId: "firefox-container-2" },
      undefined,
    )
  } finally {
    acquire.mockRestore()
  }
})

it("rechecks mutation admission after preparing the temporary browser context", async () => {
  const preparation = createDeferred<{
    ruleIds: number[]
    effectiveFetchOptions: RequestInit
  }>()
  const adapting = createDeferred<void>()
  vi.spyOn(tempWindowBackgroundRuntime, "acquire").mockResolvedValue({
    tabId: 14,
  } as Awaited<ReturnType<typeof tempWindowBackgroundRuntime.acquire>>)
  vi.spyOn(
    tempWindowBackgroundRuntime,
    "prepareFetchOptions",
  ).mockImplementation(async () => {
    adapting.resolve()
    return await preparation.promise
  })
  vi.spyOn(tempWindowBackgroundRuntime, "release").mockResolvedValue(undefined)
  const send = vi
    .spyOn(browser.tabs, "sendMessage")
    .mockResolvedValue({ success: true, data: "submitted" })
  const sendResponse = vi.fn()
  const origin = "https://sub2api.example"
  let eligible = true
  try {
    const result = executeTempWindowFetch(
      {
        originUrl: origin,
        fetchUrl: `${origin}/api/v1/user/checkin`,
        fetchOptions: { method: "POST" },
      },
      true,
      sendResponse,
      undefined,
      {
        beforeDispatch: async () => {
          if (!eligible) throw new Error("Account removed")
        },
      },
    )
    await adapting.promise
    eligible = false
    preparation.resolve({
      ruleIds: [],
      effectiveFetchOptions: { method: "POST" },
    })
    await result
    expect(send).not.toHaveBeenCalled()
    expect(sendResponse).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
    )
  } finally {
    vi.restoreAllMocks()
  }
})
