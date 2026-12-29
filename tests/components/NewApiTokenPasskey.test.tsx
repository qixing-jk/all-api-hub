import { expect, it, vi } from "vitest"

import * as content from "~/services/apiService/newApiFamily/accessTokens/content"
import {
  readNewApiDashboardSessionAuth,
  rememberVerifiedNewApiDashboardSession,
} from "~/services/apiService/newApiFamily/passwordUi"
import { createDeferred } from "~~/tests/test-utils/deferred"

const refreshUrl = `${location.origin}/api/user/auth/refresh`
const selfUrl = `${location.origin}/api/user/self`

it.each([
  ["wrong origin", "https://other.test", "42"],
  ["empty identity", location.origin, ""],
  ["non-string identity", location.origin, 42],
] as const)(
  "does not fetch session data for %s",
  async (_case, origin, identity) => {
    const fetch = vi.fn()
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(origin, identity),
    ).rejects.toThrow("INVALID_TOKEN_CONTEXT")
    expect(fetch).not.toHaveBeenCalled()
  },
)

it.each([
  ["malformed session", { session: {} }, undefined, "AUTH_SESSION_UNAVAILABLE"],
  ["missing identity", { user: {} }, undefined, "AUTH_SESSION_UNAVAILABLE"],
  [
    "wrong self identity",
    {},
    { success: true, data: { id: 99 } },
    "ACCOUNT_IDENTITY_MISMATCH",
  ],
  [
    "missing self identity",
    {},
    { success: true, data: {} },
    "AUTH_SESSION_UNAVAILABLE",
  ],
  [
    "unsuccessful self envelope",
    {},
    { success: false, data: { id: 777 } },
    "AUTH_SESSION_UNAVAILABLE",
  ],
] as const)(
  "refuses a refreshed session with %s",
  async (_case, change, self, error) => {
    const fetch = vi.fn().mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          access_token: "test-session",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 300,
          session: { sid: "fresh", current: true },
          user: { id: 777 },
          ...change,
        },
      }),
    )
    if (self) fetch.mockResolvedValueOnce(Response.json(self))
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "777"),
    ).rejects.toThrow(error)
    expect(fetch).toHaveBeenCalledTimes(self ? 2 : 1)
  },
)

it.each([
  [404, "SCOPED_TOKEN_UNSUPPORTED"],
  [405, "SCOPED_TOKEN_UNSUPPORTED"],
  [401, "AUTH_SESSION_UNAVAILABLE"],
  [403, "AUTH_SESSION_UNAVAILABLE"],
] as const)(
  "classifies dashboard refresh HTTP %s as %s",
  async (status, code) => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}", { status }))
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "42"),
    ).rejects.toThrow(code)
    expect(fetch).toHaveBeenCalledWith(
      refreshUrl,
      expect.objectContaining({ method: "POST" }),
    )
  },
)

it.each([
  ["<html>Gateway</html>", {}, "AUTH_SESSION_UNAVAILABLE"],
  [
    JSON.stringify({
      success: false,
      message: "Verification",
      code: "ROBOT_CHALLENGE",
    }),
    {},
    "SITE_CHALLENGE",
  ],
  ["<html>Challenge</html>", { "cf-mitigated": "challenge" }, "SITE_CHALLENGE"],
  [JSON.stringify({ notice: "proxy" }), {}, "AUTH_SESSION_UNAVAILABLE"],
  [JSON.stringify({ message: "Unauthorized" }), {}, "AUTH_SESSION_UNAVAILABLE"],
  [JSON.stringify({ code: 401 }), {}, "AUTH_SESSION_UNAVAILABLE"],
  [
    JSON.stringify({ code: 401, message: "Unauthorized" }),
    {},
    "AUTH_SESSION_UNAVAILABLE",
  ],
  [
    JSON.stringify({ code: "401", message: "Gateway error" }),
    {},
    "AUTH_SESSION_UNAVAILABLE",
  ],
  [
    JSON.stringify({ success: false, code: "401" }),
    {},
    "AUTH_SESSION_UNAVAILABLE",
  ],
] as const)(
  "does not refresh a cached identity on an unattributed 401 (%s)",
  async (body, headers, code) => {
    rememberVerifiedNewApiDashboardSession({
      token: "old",
      sessionId: "old-session",
      user: { id: 43 },
      expiresAt: Date.now() / 1000 + 300,
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(body, { status: 401, headers }))
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "43"),
    ).rejects.toThrow(code)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([selfUrl])
  },
)

it.each([
  [401, { "cf-mitigated": "challenge" }, "SITE_CHALLENGE"],
  [502, {}, "AUTH_SESSION_UNAVAILABLE"],
] as const)(
  "does not use a manual reconnect to refresh past a %s protection or gateway error",
  async (status, headers, code) => {
    rememberVerifiedNewApiDashboardSession({
      token: "old",
      sessionId: "old-session",
      user: { id: 43 },
      expiresAt: Date.now() / 1000 + 300,
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>Proxy</html>", { status, headers }),
      )
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "43", undefined, true),
    ).rejects.toThrow(code)
    expect(fetch).toHaveBeenCalledOnce()
  },
)

it.each([
  { success: false, code: "ACCOUNT_IDENTITY_MISMATCH", message: "Wrong user" },
  { success: false, code: "REQUEST_PROOF_INVALID", message: "Invalid proof" },
  { success: false, code: "ACCOUNT_IDENTITY_MISMATCH" },
  { error: { type: "new_api_error", code: "REQUEST_PROOF_INVALID" } },
  { code: 40101 },
  { success: false, code: "401_INVALID_PROOF" },
])(
  "does not refresh on manual reconnect after a specific 401 rejection %j",
  async (body) => {
    rememberVerifiedNewApiDashboardSession({
      token: "old",
      sessionId: "old-session",
      user: { id: 43 },
      expiresAt: Date.now() / 1000 + 300,
    })
    const fetch = vi
      .fn()
      .mockImplementation(async () => Response.json(body, { status: 401 }))
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "43", undefined, true),
    ).rejects.toThrow("AUTH_SESSION_UNAVAILABLE")
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([selfUrl])
    expect(
      readNewApiDashboardSessionAuth(location.origin)?.data.session.sid,
    ).toBe("old-session")
  },
)

it.each([
  [401, "SITE_LOGIN_REQUIRED"],
  [405, "SCOPED_TOKEN_UNSUPPORTED"],
] as const)(
  "reports the actual refresh rejection (%s) after an unattributed 401",
  async (status, code) => {
    rememberVerifiedNewApiDashboardSession({
      token: "old",
      sessionId: "old-session",
      user: { id: 43 },
      expiresAt: Date.now() / 1000 + 300,
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response("<html>Gateway</html>", { status: 401 }),
      )
      .mockResolvedValueOnce(
        Response.json(
          { success: false, message: "Session expired" },
          { status },
        ),
      )
    vi.stubGlobal("fetch", fetch)
    await expect(
      content.prepareNewApiTokenSession(location.origin, "43", undefined, true),
    ).rejects.toThrow(code)
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([selfUrl, refreshUrl])
    expect(
      readNewApiDashboardSessionAuth(location.origin)?.data.session.sid,
    ).toBe("old-session")
  },
)

it("distinguishes a self response without a valid session from a different account", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          access_token: "site-session",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 300,
          session: { sid: "site-session-id", current: true },
          user: { id: 42 },
        },
      }),
    )
    .mockResolvedValueOnce(Response.json({ success: false }, { status: 403 }))
  vi.stubGlobal("fetch", fetch)
  await expect(
    content.prepareNewApiTokenSession(location.origin, "42"),
  ).rejects.toThrow("AUTH_SESSION_UNAVAILABLE")
})

it("does not refresh after a cancelled cached identity read returns a late 401", async () => {
  rememberVerifiedNewApiDashboardSession({
    token: "cached",
    sessionId: "cached-session",
    user: { id: 51 },
    expiresAt: Date.now() / 1000 + 300,
  })
  const late = createDeferred<Response>()
  const fetch = vi.fn().mockReturnValueOnce(late.promise)
  vi.stubGlobal("fetch", fetch)
  const pending = content.prepareNewApiTokenSession(
    location.origin,
    "51",
    "old",
  )
  content.cancelNewApiTokenSession(location.origin, "old")
  late.resolve(
    Response.json({ success: false, message: "Expired" }, { status: 401 }),
  )
  await expect(pending).rejects.toMatchObject({ name: "AbortError" })
  expect(fetch).toHaveBeenCalledExactlyOnceWith(
    selfUrl,
    expect.objectContaining({
      signal: expect.objectContaining({ aborted: true }),
    }),
  )
  expect(
    readNewApiDashboardSessionAuth(location.origin)?.data.session.sid,
  ).toBe("cached-session")
})

it.each(["refresh", "identity"])(
  "keeps the retry's verified session when the cancelled %s returns late",
  async (stage) => {
    const id = stage === "refresh" ? 52 : 53
    const session = (token: string) =>
      Response.json({
        success: true,
        data: {
          access_token: token,
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 300,
          session: { sid: token, current: true },
          user: { id },
        },
      })
    const identity = () => Response.json({ success: true, data: { id } })
    const started = createDeferred<void>()
    const late = createDeferred<Response>()
    const fetch = vi.fn()
    if (stage === "identity") fetch.mockResolvedValueOnce(session("B"))
    fetch
      .mockImplementationOnce(() => {
        started.resolve()
        return late.promise
      })
      .mockResolvedValueOnce(session("C"))
      .mockResolvedValueOnce(identity())
    vi.stubGlobal("fetch", fetch)

    const prepare = (requestId: string) =>
      content.prepareNewApiTokenSession(location.origin, String(id), requestId)
    const old = prepare("old")
    await started.promise
    content.cancelNewApiTokenSession(location.origin, "old")
    const retry = prepare("retry")
    content.cancelNewApiTokenSession(location.origin, "old")
    content.cancelNewApiTokenSession("https://other.test", "retry")
    await expect(retry).resolves.toMatchObject({ token: "C" })
    late.resolve(stage === "refresh" ? session("B") : identity())
    await expect(old).rejects.toMatchObject({ name: "AbortError" })
    expect(fetch).toHaveBeenCalledTimes(stage === "refresh" ? 3 : 4)
    expect(
      readNewApiDashboardSessionAuth(location.origin)?.data.session.sid,
    ).toBe("C")
  },
)

it.each([
  ["expired", { success: false, message: "Expired" }, 42],
  ["code only", { success: false, code: "AUTH_UNAUTHORIZED" }, 42],
  [
    "code only on manual reconnect",
    { success: false, code: "AUTH_UNAUTHORIZED" },
    42,
  ],
  [
    "code only then account switch",
    { success: false, code: "AUTH_UNAUTHORIZED" },
    7,
  ],
  ["manual reconnect after gateway 401", "<html>Gateway</html>", 42],
  ["standalone message", { message: "Unauthorized" }, 42],
  ["numeric status", { code: 401 }, 42],
  ["status with message", { code: "401", message: "Unauthorized" }, 42],
  ["string status", { success: false, code: "401" }, 42],
  ["numeric status then account switch", { code: 401 }, 7],
  ["string status then account switch", { success: false, code: "401" }, 7],
] as const)(
  "rechecks the renewed bearer before replacing the cached session (%s)",
  async (scenario, rejection, selfId) => {
    rememberVerifiedNewApiDashboardSession({
      token: "old",
      expiresAt: Date.now() / 1000 + 300,
      sessionId: "old-session",
      user: { id: 42 },
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        typeof rejection === "string"
          ? new Response(rejection, { status: 401 })
          : Response.json(rejection, { status: 401 }),
      )
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          data: {
            access_token: "renewed",
            token_type: "Bearer",
            access_expires_at: Date.now() / 1000 + 300,
            session: { sid: "new-session", current: true },
            user: { id: 42 },
          },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({ success: true, data: { id: selfId } }),
      )
    vi.stubGlobal("fetch", fetch)
    const open = content.prepareNewApiTokenSession(
      location.origin,
      "42",
      undefined,
      scenario !== "expired",
    )
    if (selfId === 42)
      await expect(open).resolves.toMatchObject({ token: "renewed" })
    else await expect(open).rejects.toThrow("ACCOUNT_IDENTITY_MISMATCH")
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      selfUrl,
      refreshUrl,
      selfUrl,
    ])
    expect(fetch).toHaveBeenLastCalledWith(
      selfUrl,
      expect.objectContaining({
        headers: { Authorization: "Bearer renewed" },
      }),
    )
    expect(
      readNewApiDashboardSessionAuth(location.origin)?.data.session.sid,
    ).toBe(selfId === 42 ? "new-session" : "old-session")
  },
)

it.each([42, 7])(
  "refreshes a cached session for a different account and checks the returned identity (%s)",
  async (refreshedId) => {
    rememberVerifiedNewApiDashboardSession({
      token: "previous-account",
      expiresAt: Date.now() / 1000 + 300,
      sessionId: "previous-session",
      user: { id: 7 },
    })
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json({
          success: true,
          data: {
            access_token: "refreshed-account",
            token_type: "Bearer",
            access_expires_at: Date.now() / 1000 + 300,
            session: { sid: "refreshed-session", current: true },
            user: { id: refreshedId },
          },
        }),
      )
      .mockResolvedValueOnce(Response.json({ success: true, data: { id: 42 } }))
    vi.stubGlobal("fetch", fetch)
    const open = content.prepareNewApiTokenSession(location.origin, "42")
    if (refreshedId === 42) {
      await expect(open).resolves.toMatchObject({ token: "refreshed-account" })
      expect(fetch).toHaveBeenNthCalledWith(
        2,
        selfUrl,
        expect.objectContaining({
          headers: { Authorization: "Bearer refreshed-account" },
        }),
      )
    } else {
      await expect(open).rejects.toThrow("ACCOUNT_IDENTITY_MISMATCH")
      expect(fetch).toHaveBeenCalledTimes(1)
    }
    expect(fetch).toHaveBeenNthCalledWith(
      1,
      refreshUrl,
      expect.objectContaining({ method: "POST" }),
    )
  },
)

it("cancels only the owning Passkey request and releases the native prompt", async () => {
  let promptSignal: AbortSignal | undefined
  vi.stubGlobal("navigator", {
    credentials: {
      get: vi.fn(({ signal }: { signal: AbortSignal }) => {
        promptSignal = signal
        return new Promise((_, reject) => {
          signal.addEventListener("abort", () => reject(signal.reason))
        })
      }),
    },
  })
  const pending = content.requestNewApiTokenPasskey(
    location.origin,
    {
      challenge: "YQ",
    },
    "owned-request",
  )
  const rejected = expect(pending).rejects.toThrow()
  content.cancelNewApiTokenPasskey(location.origin, "other-request")
  content.cancelNewApiTokenPasskey("https://different.test", "owned-request")
  expect(promptSignal?.aborted).toBe(false)
  await expect(
    content.requestNewApiTokenPasskey(
      location.origin,
      { challenge: "YQ" },
      "other-request",
    ),
  ).rejects.toThrow("PASSKEY_REQUEST_BUSY")
  content.cancelNewApiTokenPasskey(location.origin, "owned-request")
  await rejected
  expect(promptSignal?.aborted).toBe(true)
})

it.each([
  ["https://different.test", { challenge: "YQ" }, "owned-request"],
  [location.origin, null, "owned-request"],
  [location.origin, "YQ", "owned-request"],
  [location.origin, {}, 5],
  [location.origin, {}, ""],
] as const)(
  "rejects a Passkey request with invalid context (%s, %s, %s)",
  async (origin, options, requestId) => {
    const prompt = vi.fn()
    vi.stubGlobal("navigator", { credentials: { get: prompt } })
    await expect(
      content.requestNewApiTokenPasskey(origin, options, requestId),
    ).rejects.toThrow("INVALID_PASSKEY_CONTEXT")
    expect(prompt).not.toHaveBeenCalled()
  },
)

it("decodes the site's binary options and encodes the browser's Passkey assertion", async () => {
  const bytes = (...values: number[]) => Uint8Array.from(values).buffer
  const prompt = vi.fn().mockResolvedValue({
    id: "test-passkey",
    rawId: bytes(251, 255),
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: bytes(97),
      authenticatorData: bytes(98),
      signature: bytes(99),
      userHandle: null,
    },
    getClientExtensionResults: () => ({ appid: false }),
  })
  vi.stubGlobal("navigator", { credentials: { get: prompt } })
  const result = await content.requestNewApiTokenPasskey(
    location.origin,
    {
      publicKey: {
        challenge: "-_8",
        allowCredentials: [{ type: "public-key", id: "Yg" }],
        rpId: location.hostname,
      },
    },
    "assertion",
  )
  expect(prompt).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      publicKey: {
        challenge: new Uint8Array([251, 255]),
        allowCredentials: [{ type: "public-key", id: new Uint8Array([98]) }],
        rpId: location.hostname,
      },
    }),
  )
  expect(result).toEqual({
    id: "test-passkey",
    rawId: "-_8",
    type: "public-key",
    authenticatorAttachment: "platform",
    response: {
      clientDataJSON: "YQ",
      authenticatorData: "Yg",
      signature: "Yw",
      userHandle: null,
    },
    clientExtensionResults: { appid: false },
  })
})

it("reports a dismissed native Passkey prompt without a credential", async () => {
  vi.stubGlobal("navigator", {
    credentials: {
      get: vi
        .fn()
        .mockRejectedValue(new DOMException("Dismissed", "NotAllowedError")),
    },
  })
  await expect(
    content.requestNewApiTokenPasskey(
      location.origin,
      { challenge: "YQ" },
      "dismissed",
    ),
  ).resolves.toBeNull()
})
