import { afterEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import { setupContentMessageHandlers } from "~/entrypoints/content/messageHandlers"
import { getSub2ApiBrowserSessionDeployment } from "~/services/accountSiteDefinitions/sub2apiBrowserSessions"
import { sub2ApiBrowserIdentity } from "~/services/apiAdapters/sub2api/auth/browserIdentity"
import * as browserSession from "~/services/apiService/sub2api/auth/browserSession"
import * as runtime from "~/utils/browser/runtime"
import * as messages from "~/utils/browser/runtimeMessages"

vi.mock("~/entrypoints/content/messageHandlers/handlers", async () => ({
  handlePerformTempWindowFetch: (
    await import("~/entrypoints/content/messageHandlers/handlers/tempWindowFetch")
  ).handlePerformTempWindowFetch,
}))
const origin = "https://luna-ai.shop"
const sender = { url: "chrome-extension://test/options.html" }
const connect = {
  action: RuntimeActionIds.ContentConnectSub2ApiBrowserSession,
  origin,
  expectedUserId: "42",
}
const describeSession = {
  ...connect,
  action: RuntimeActionIds.ContentDescribeSub2ApiBrowserSession,
}
const fetchRequest = {
  action: RuntimeActionIds.ContentPerformTempWindowFetch,
  expectedOrigin: origin,
  fetchUrl: origin + "/api/v1/keys",
  browserSession: { id: "old", userId: "42" },
}

function setup() {
  const top = {}
  vi.stubGlobal("window", Object.assign(top, { top }))
  vi.stubGlobal("location", new URL(origin))
  vi.stubGlobal("document", { cookie: "luna_auth_csrf=csrf" })
  vi.stubGlobal("localStorage", { getItem: () => JSON.stringify({ id: 42 }) })
  vi.stubGlobal("navigator", {
    locks: { request: vi.fn(async (_name, _options, work) => work({})) },
  })
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        code: 0,
        message: "ok",
        data: { access_token: "test-access", expires_in: 120 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        code: 0,
        message: "ok",
        data: { id: 42, username: "user" },
      }),
    )
    .mockImplementation(async () => Response.json({ ok: true }))
  vi.stubGlobal("fetch", fetch)
  const session = browserSession.createSub2ApiCookieBearerSession(
    getSub2ApiBrowserSessionDeployment(origin)!,
  )
  const getSession = vi
    .spyOn(browserSession, "getSub2ApiDocumentCookieBearerSession")
    .mockReturnValue(session)
  vi.spyOn(runtime, "getExtensionURL").mockReturnValue(
    "chrome-extension://test/",
  )
  vi.spyOn(runtime, "getRuntimeId").mockReturnValue("test")
  const listener = vi
    .spyOn(messages, "onRuntimeMessage")
    .mockImplementation(() => () => {})
  setupContentMessageHandlers()
  const handle = listener.mock.calls[0]![0]
  const send = (
    request: object,
    from: browser.runtime.MessageSender = sender,
  ) => new Promise<unknown>((resolve) => handle(request, from, resolve))
  const expectSenderRejected = (from: browser.runtime.MessageSender) => {
    const respond = vi.fn()
    handle(connect, from, respond)
    expect(respond).toHaveBeenCalledWith(null)
    expect(handle(fetchRequest, from, respond)).toBeUndefined()
  }
  return { expectSenderRejected, send, fetch, getSession, session }
}

describe("Luna extension messages", () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
  it("keeps credentials inside the connected document for reads and writes and expires identity evidence", async () => {
    const { send, fetch } = setup()
    const observe = () =>
      sub2ApiBrowserIdentity.observe({
        origin,
        siteType: SITE_TYPES.SUB2API,
        candidateUserIds: [],
      })
    expect(observe()).toBeNull()
    expect(await send(describeSession)).toEqual({ session: null })
    const connected = (await send(connect)) as {
      session: { id: string; userId: string }
    }
    expect(connected).toEqual({
      session: { id: expect.any(String), userId: "42", username: "user" },
    })
    expect(await send(describeSession)).toEqual(connected)
    const observed = await observe()
    const read = vi.fn()
    expect(await observed?.verify(read)).toBe("42")
    expect(read).not.toHaveBeenCalled()
    for (const method of [undefined, "GET", "POST"]) {
      expect(
        await send({
          ...fetchRequest,
          browserSession: connected.session,
          fetchOptions: { method },
        }),
      ).toMatchObject({ success: true, status: 200 })
      const options = fetch.mock.calls.at(-1)![1]
      expect(new Headers(options.headers).get("Authorization")).toBe(
        "Bearer test-access",
      )
      expect(options.credentials).toBe("omit")
    }
    document.cookie = "luna_auth_csrf=other"
    expect(await observed?.verify(read)).toBeNull()
  })
  it.each(["null", "chrome-extension://test"])(
    "connects and reads from the extension worker without a sender URL (origin %s)",
    async (workerOrigin) => {
      const { send } = setup()
      const worker = { id: "test", origin: workerOrigin }
      const connected = (await send(connect, worker)) as {
        session: { id: string; userId: string }
      }
      expect(connected).toMatchObject({ session: { userId: "42" } })
      expect(await send(describeSession, worker)).toEqual(connected)
      expect(
        await send(
          { ...fetchRequest, browserSession: connected.session },
          worker,
        ),
      ).toMatchObject({ success: true, status: 200 })
    },
  )
  it("rejects ambiguous, foreign and page senders for both session actions and fetches", () => {
    const { expectSenderRejected, fetch } = setup()
    const worker = { id: "test", origin: "null" }
    for (const from of [
      {},
      { id: "test" },
      { ...worker, id: "other" },
      { ...worker, origin },
      { ...worker, url: origin },
      { ...worker, frameId: 0 },
      { ...worker, tab: { id: 1 } as browser.tabs.Tab },
    ]) {
      expectSenderRejected(from)
    }
    expect(fetch).not.toHaveBeenCalled()
  })
  it("rejects wrong origins, malformed bindings, foreign senders and subframes before dispatch", async () => {
    const { expectSenderRejected, send, fetch } = setup()
    for (const request of [
      { ...connect, origin: "https://elsewhere.invalid" },
      { ...connect, expectedUserId: 42 },
      { ...connect, checkInLeaseId: 123 },
    ])
      expect(await send(request)).toBeNull()
    expectSenderRejected({ url: origin })
    vi.stubGlobal("window", { top: {} })
    expectSenderRejected(sender)
    expect(fetch).not.toHaveBeenCalled()
  })
  it("returns no connection when the browser lock service rejects", async () => {
    const { send, fetch } = setup()
    vi.stubGlobal("navigator", {
      locks: { request: vi.fn().mockRejectedValue(new Error("offline")) },
    })
    expect(await send(connect)).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
  })
  it("returns no session or authenticated response on an unregistered page", async () => {
    const { getSession, send, fetch } = setup()
    getSession.mockReturnValue(undefined)
    expect(await send(connect)).toBeNull()
    expect(await send(fetchRequest)).toMatchObject({
      success: false,
      status: 401,
    })
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each([401, 403])(
    "allows an explicit reconnect in the same tab after a rejected refresh (%i)",
    async (status) => {
      const { send, fetch } = setup()
      fetch
        .mockReset()
        .mockResolvedValueOnce(new Response(null, { status }))
        .mockResolvedValueOnce(
          Response.json({
            code: 0,
            message: "ok",
            data: { access_token: "new-session", expires_in: 120 },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({
            code: 0,
            message: "ok",
            data: { id: 42, username: "user" },
          }),
        )
      expect(await send(connect)).toEqual({ session: null })
      expect(await send(describeSession)).toEqual({ session: null })
      expect(fetch).toHaveBeenCalledOnce()
      expect(await send(connect)).toEqual({
        session: { id: expect.any(String), userId: "42", username: "user" },
      })
      expect(fetch.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
        "/api/v1/auth/refresh",
        "/api/v1/auth/refresh",
        "/api/v1/auth/me",
      ])
    },
  )
  it("reports throttling without disclosing site data and allows a later explicit retry", async () => {
    const { send, fetch } = setup()
    fetch
      .mockReset()
      .mockResolvedValueOnce(
        new Response(null, { status: 429, headers: { "Retry-After": "15" } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect(await send({ ...connect, expectedUserId: undefined })).toEqual({
      session: null,
      rateLimited: true,
      retryAfter: "15",
    })
    expect(await send(connect)).toMatchObject({
      session: null,
      rateLimited: true,
    })
  })
})
