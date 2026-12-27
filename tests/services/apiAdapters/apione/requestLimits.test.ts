import { afterEach, beforeEach, expect, it, vi } from "vitest"

import { APIONE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { keyEditor } from "~/services/apiAdapters/apione/keyEditor"
import { apioneModelPricing } from "~/services/apiAdapters/apione/modelCatalog"
import { withApioneConsole } from "~/services/apiService/apione/console"
import { deleteKey, listKeys } from "~/services/apiService/apione/keys"
import { REQUEST_SCHEDULING_PRIORITIES } from "~/services/apiTransport/requestScheduling"
import {
  reportSiteRateLimit,
  withSiteApiRequestTask,
} from "~/services/apiTransport/siteRequestLimiter"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import * as scripting from "~/utils/browser/scripting"
import { createDeferred } from "~~/tests/test-utils/deferred"

vi.mock("~/utils/core/environment", async (load) => ({
  ...(await load()),
  isTestMode: () => false,
}))
vi.mock("~/services/apiService/apione/console", () => ({
  withApioneConsole: vi.fn(async (run) => run(42)),
}))

const request = {
  baseUrl: APIONE_ORIGIN,
  auth: { authType: AuthTypeEnum.Cookie, userId: "owner@example.org" },
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
}
const session = "/maxx-api/auth/session"
const square = APIONE_ORIGIN + "/maxx-api/square/models"
const models = () => apioneModelPricing.fetchPricing(request)
const limited = () =>
  new Response(null, { status: 429, headers: { "Retry-After": "60" } })
const success = (url: string) =>
  Response.json({
    data:
      url === session
        ? { user: { email: request.auth.userId, id: 1 } }
        : { items: [] },
  })
const send = vi.fn(async (url: string) => success(url))

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal("location", new URL(APIONE_ORIGIN))
  vi.stubGlobal("localStorage", {
    getItem: (key: string) =>
      key === "apione.memberAccessToken" ? "test" : null,
  })
  vi.stubGlobal("fetch", send)
  vi.spyOn(scripting, "executeIsolatedFunction").mockImplementation(
    async (_id, func, args) => func(...args),
  )
})

afterEach(async () => {
  // Expire the shared production limiter's idle state between scenarios.
  await vi.runAllTimersAsync()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it.each(["identity", "write"] as const)(
  "pauses the square after HTTP 429 during %s without replay or false write evidence",
  async (stage) => {
    const observer = {
      onDispatch: vi.fn(),
      onResponse: vi.fn(),
      onMutationAccepted: vi.fn(),
    }
    if (stage === "write") send.mockResolvedValueOnce(success(session))
    send.mockResolvedValueOnce(limited())
    await expect(deleteKey({ ...request, observer }, 17)).rejects.toMatchObject(
      {
        statusCode: 429,
      },
    )
    const writes = stage === "write" ? 1 : 0
    expect(observer.onDispatch).toHaveBeenCalledTimes(writes)
    expect(observer.onResponse).toHaveBeenCalledTimes(writes)
    expect(observer.onMutationAccepted).not.toHaveBeenCalled()
    const pending = models()
    await vi.advanceTimersByTimeAsync(59_999)
    expect(send).toHaveBeenCalledTimes(1 + writes)
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(send.mock.calls.map(([url]) => url)).toEqual([
      session,
      ...(writes ? ["/maxx-api/api-keys/17"] : []),
      square,
    ])
  },
)

it("holds console work and write admission after a square 429", async () => {
  send.mockResolvedValueOnce(limited())
  await expect(models()).rejects.toMatchObject({ statusCode: 429 })
  const beforeMutationDispatch = vi.fn().mockRejectedValue(new Error("stopped"))
  const refused = deleteKey({ ...request, beforeMutationDispatch }, 17).catch(
    (error) => error,
  )
  await vi.advanceTimersByTimeAsync(59_999)
  expect(withApioneConsole).not.toHaveBeenCalled()
  expect(beforeMutationDispatch).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(await refused).toEqual(new Error("stopped"))
  expect(beforeMutationDispatch).toHaveBeenCalledOnce()
  expect(send.mock.calls.map(([url]) => url)).toEqual([square, session])
})

it("uses shared backoff for a key read 429 without Retry-After and never replays the read", async () => {
  send.mockResolvedValueOnce(success(session))
  send.mockResolvedValueOnce(new Response(null, { status: 429 }))
  await expect(listKeys(request)).rejects.toMatchObject({ statusCode: 429 })
  const ordinary = vi.fn(async () => "ok")
  const pending = withSiteApiRequestTask(APIONE_ORIGIN, ordinary)
  await vi.advanceTimersByTimeAsync(999)
  expect(ordinary).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(251)
  await pending
  expect(send).toHaveBeenCalledTimes(2)
})

it("lets foreground work take both slots before queued background key and model reads", async () => {
  reportSiteRateLimit(APIONE_ORIGIN, "60")
  const background = {
    ...request,
    requestScheduling: { priority: REQUEST_SCHEDULING_PRIORITIES.Background },
  }
  const hold = createDeferred<void>()
  const foreground = vi.fn(() => hold.promise)
  const work = [
    listKeys(background),
    apioneModelPricing.fetchPricing(background),
    withSiteApiRequestTask(APIONE_ORIGIN, foreground),
    withSiteApiRequestTask(APIONE_ORIGIN, foreground),
  ]
  await vi.advanceTimersByTimeAsync(60_000)
  expect(foreground).toHaveBeenCalledTimes(2)
  expect(send).not.toHaveBeenCalled()
  hold.resolve()
  await vi.advanceTimersByTimeAsync(2000)
  await Promise.all(work)
  expect(send).toHaveBeenCalledTimes(3)
})

it("does not inject a write if another response starts a cooldown during admission", async () => {
  const beforeMutationDispatch = async () =>
    reportSiteRateLimit(APIONE_ORIGIN, "60")
  await expect(
    deleteKey({ ...request, beforeMutationDispatch }, 17),
  ).rejects.toBeDefined()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(send.mock.calls.map(([url]) => url)).toEqual([session])
})

it("stops a queued mutation when a square 429 arrives during identity verification", async () => {
  const identity = createDeferred<Response>()
  send.mockReturnValueOnce(identity.promise)
  const observer = { onDispatch: vi.fn(), onResponse: vi.fn() }
  const beforeMutationDispatch = vi.fn()
  const pending = deleteKey(
    { ...request, observer, beforeMutationDispatch },
    17,
  )
  await vi.advanceTimersByTimeAsync(1)
  expect(send.mock.calls[0]?.[0]).toBe(session)
  send.mockResolvedValueOnce(limited())
  await expect(models()).rejects.toMatchObject({ statusCode: 429 })
  identity.resolve(success(session))
  await expect(pending).rejects.toBeDefined()
  await vi.advanceTimersByTimeAsync(60_000)
  expect(send.mock.calls.map(([url]) => url)).toEqual([session, square])
  expect(observer.onDispatch).not.toHaveBeenCalled()
  expect(beforeMutationDispatch).not.toHaveBeenCalled()
})

it("charges identity and key reads separately alongside ordinary and square traffic", async () => {
  await Promise.all([listKeys(request), listKeys(request)])
  const pending = models()
  const ordinary = vi.fn(async () => "ok")
  const other = withSiteApiRequestTask(APIONE_ORIGIN, ordinary)
  await vi.advanceTimersByTimeAsync(1999)
  expect(send).toHaveBeenCalledTimes(4)
  expect(ordinary).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  await pending
  expect(send).toHaveBeenCalledTimes(5)
  expect(ordinary).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2000)
  await other
  expect(ordinary).toHaveBeenCalledOnce()
})

it("drops a queued catalogue read when the required group lookup fails", async () => {
  const hold = createDeferred<void>()
  const other = withSiteApiRequestTask(APIONE_ORIGIN, () => hold.promise)
  // With only one slot free, the catalogue queues behind the group lookup.
  send.mockResolvedValueOnce(new Response(null, { status: 401 }))
  await expect(keyEditor(request)).rejects.toMatchObject({ statusCode: 401 })
  hold.resolve()
  await other
  await vi.advanceTimersByTimeAsync(2000)
  expect(send.mock.calls.map(([url]) => url)).toEqual([session])
})

it("cancels a queued write before opening a tab or admitting the mutation", async () => {
  reportSiteRateLimit(APIONE_ORIGIN, "60")
  const controller = new AbortController()
  const beforeMutationDispatch = vi.fn()
  const task = deleteKey(
    { ...request, abortSignal: controller.signal, beforeMutationDispatch },
    17,
  )
  await vi.advanceTimersByTimeAsync(1)
  controller.abort()
  await expect(task).rejects.toBe(controller.signal.reason)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(withApioneConsole).not.toHaveBeenCalled()
  expect(beforeMutationDispatch).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})
