import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { tempWindowBackgroundRuntime } from "~/services/browsingContext/tempPage/runtime"
import { executeAuthorizedTempContextTask } from "~/services/browsingContext/tempPage/taskDispatch"
import {
  PROTECTION_BYPASS_SURFACES,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"

const authorizeAtAcquire = async () => {
  throw new Error("Authorization is handled by the stubbed acquisition")
}

it.each([
  ["/api/points/keys", "/api/dist/site/info"],
  ["/api/points/key-secret", "/api/dist/site/info"],
  ["/api/points/key-status", "/api/dist/site/info"],
  ["/api/points/check-in", ""],
])(
  "uses a lightweight document only for Qulink points key actions (%s)",
  async (path, page) => {
    const origin = "https://qulink.cyou"
    const acquire = vi
      .spyOn(tempWindowBackgroundRuntime, "acquire")
      .mockRejectedValue(new Error("Stopped before opening a page"))
    try {
      await executeAuthorizedTempContextTask(
        {
          kind: TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
          params: {
            siteType: SITE_TYPES.QULINK,
            originUrl: origin,
            fetchUrl: origin + path,
            fetchOptions: { method: "POST" },
            authType: AuthTypeEnum.Cookie,
          },
        },
        PROTECTION_BYPASS_SURFACES.Options,
        authorizeAtAcquire,
        vi.fn(),
      )
      expect(acquire.mock.calls[0]?.[0]).toBe(origin + page)
    } finally {
      acquire.mockRestore()
    }
  },
)

it("opens a temporary bearer request in its pinned browser cookie store", async () => {
  const acquire = vi
    .spyOn(tempWindowBackgroundRuntime, "acquire")
    .mockRejectedValue(new Error("Fixture stopped before opening a page"))
  const origin = "https://sub2api.example"
  try {
    await executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          siteType: SITE_TYPES.SUB2API,
          originUrl: origin,
          fetchUrl: `${origin}/api/v1/auth/me`,
          requestId: "browser-context-request",
          authType: AuthTypeEnum.AccessToken,
          cookieStoreId: "firefox-container-2",
        },
      },
      PROTECTION_BYPASS_SURFACES.Background,
      authorizeAtAcquire,
      vi.fn(),
    )
    expect(acquire).toHaveBeenCalledExactlyOnceWith(
      origin,
      "browser-context-request",
      false,
      { incognito: false, cookieStoreId: "firefox-container-2" },
      authorizeAtAcquire,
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
    const result = executeAuthorizedTempContextTask(
      {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl: origin,
          fetchUrl: `${origin}/api/v1/user/checkin`,
          fetchOptions: { method: "POST" },
        },
      },
      PROTECTION_BYPASS_SURFACES.Background,
      authorizeAtAcquire,
      sendResponse,
      undefined,
      {
        beforeFetchDispatch: async () => {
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
