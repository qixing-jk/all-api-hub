// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://gateway.example/login"}
import {
  createDecipheriv,
  generateKeyPairSync,
  privateDecrypt,
  webcrypto,
} from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  handleClearNewApiPasswordLogin,
  handleNewApiPasswordLogin,
} from "~/services/apiService/newApiFamily/passwordLogin"
import { SUB2API_AUTH_STORAGE_KEYS } from "~/services/apiService/sub2api/auth/browserSession"
import {
  handleClearSub2ApiPasswordLogin,
  handleSub2ApiPasswordLogin,
} from "~/services/apiService/sub2api/auth/passwordLogin"

const fetchMock = vi.fn<typeof fetch>()
const request = {
  origin: "https://gateway.example",
  requestId: "password-1",
  expectedIdentity: "17",
  credentials: { username: "alice", password: " secret " },
}

function invoke(details = {}) {
  return new Promise((resolve) => {
    handleNewApiPasswordLogin({ ...request, ...details }, resolve)
  })
}

describe("password login content protocol", () => {
  beforeEach(() => {
    localStorage.clear()
    fetchMock.mockReset()
    vi.stubGlobal("fetch", fetchMock)
  })
  afterEach(() => vi.unstubAllGlobals())

  it.each([
    [{ success: false }, [], "failed"],
    [{ success: true, data: {} }, [{ success: false }], "failed"],
    [{ success: true, data: {} }, [{ success: true, data: {} }], "uncertain"],
    [
      { success: true, data: {} },
      [{ success: true, data: { id: 17 } }, { success: false }],
      "uncertain",
    ],
    [
      { success: true, data: {} },
      [
        { success: true, data: { id: 17 } },
        { success: true, data: { id: 18 } },
      ],
      "identity_mismatch",
    ],
  ])(
    "rejects unverified New API responses without publishing a session (%j)",
    async (status, responses, outcome) => {
      fetchMock.mockResolvedValueOnce(Response.json(status))
      for (const response of responses)
        fetchMock.mockResolvedValueOnce(Response.json(response))
      await expect(invoke()).resolves.toEqual({ status: outcome })
      expect(localStorage.getItem("user")).toBeNull()
      expect(fetchMock).toHaveBeenCalledTimes(1 + responses.length)
    },
  )

  it.each([
    [{ code: 1 }, [], "failed"],
    [{ code: 0, data: {} }, [{ code: 1 }], "failed"],
    [
      { code: 0, data: {} },
      [{ code: 0, data: { requires_2fa: true } }],
      "interaction_required",
    ],
    [{ code: 0, data: {} }, [{ code: 0, data: {} }], "uncertain"],
    [
      { code: 0, data: {} },
      [{ code: 0, data: { access_token: "unverified", user: { id: 18 } } }],
      "identity_mismatch",
    ],
    [
      { code: 0, data: {} },
      [
        { code: 0, data: { access_token: "unverified", user: { id: 17 } } },
        { code: 1 },
      ],
      "uncertain",
    ],
    [
      { code: 0, data: {} },
      [
        { code: 0, data: { access_token: "unverified", user: { id: 17 } } },
        { code: 0, data: { id: 18 } },
      ],
      "identity_mismatch",
    ],
  ])(
    "rejects unverified Sub2API responses without replacing the website session (%j)",
    async (settings, responses, outcome) => {
      localStorage.setItem(
        SUB2API_AUTH_STORAGE_KEYS.accessToken,
        "existing-token",
      )
      fetchMock.mockResolvedValueOnce(Response.json(settings))
      for (const response of responses)
        fetchMock.mockResolvedValueOnce(Response.json(response))
      await expect(
        new Promise((resolve) => handleSub2ApiPasswordLogin(request, resolve)),
      ).resolves.toEqual({ status: outcome })
      expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.accessToken)).toBe(
        "existing-token",
      )
      expect(fetchMock).toHaveBeenCalledTimes(1 + responses.length)
    },
  )

  it.each([null, 17, 18])(
    "cleans up only its own legacy New API login when the cache now holds %s",
    async (id) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: {} }),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: { id: 17 } }),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: { id: 17 } }),
      )
      await invoke()
      if (id === null) localStorage.removeItem("user")
      else if (id !== 17) localStorage.setItem("user", JSON.stringify({ id }))
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: { id: 17 } }),
      )
      fetchMock.mockResolvedValueOnce(Response.json({ success: true }))
      await new Promise((resolve) =>
        handleClearNewApiPasswordLogin(request, resolve),
      )
      expect(localStorage.getItem("user")).toBe(
        id === 18 ? JSON.stringify({ id }) : null,
      )
      expect(fetchMock).toHaveBeenLastCalledWith(
        "https://gateway.example/api/user/logout",
        expect.anything(),
      )
      const count = fetchMock.mock.calls.length
      await new Promise((resolve) =>
        handleClearNewApiPasswordLogin(request, resolve),
      )
      expect(fetchMock).toHaveBeenCalledTimes(count)
    },
  )

  it("preserves a newer legacy New API session during cleanup", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { id: 17 } }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { id: 17 } }),
    )
    await invoke()
    localStorage.setItem("user", JSON.stringify({ id: 18 }))
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { id: 18 } }),
    )
    await new Promise((resolve) =>
      handleClearNewApiPasswordLogin(request, resolve),
    )
    expect(JSON.parse(localStorage.getItem("user")!)).toEqual({ id: 18 })
    expect(
      fetchMock.mock.calls.some(
        ([url]) => url === "https://gateway.example/api/user/logout",
      ),
    ).toBe(false)
  })

  it("refuses malformed encryption keys without sending a plaintext password", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { password_login_encryption_enabled: true },
      }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { kid: "", public_key: "invalid" },
      }),
    )
    await expect(invoke()).resolves.toEqual({ status: "failed" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(
      fetchMock.mock.calls.some(
        ([url]) => url === "https://gateway.example/api/user/login",
      ),
    ).toBe(false)
  })

  it("removes stale Sub2API refresh/expiry data and cleans up its own verified session", async () => {
    localStorage.setItem(
      SUB2API_AUTH_STORAGE_KEYS.refreshToken,
      "stale-refresh",
    )
    localStorage.setItem(
      SUB2API_AUTH_STORAGE_KEYS.tokenExpiresAt,
      "stale-expiry",
    )
    fetchMock.mockResolvedValueOnce(Response.json({ code: 0, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: 0,
        data: { access_token: "owned", user: { id: 17 } },
      }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 0, data: { id: 17 } }),
    )
    await expect(
      new Promise((resolve) => handleSub2ApiPasswordLogin(request, resolve)),
    ).resolves.toEqual({ status: "authenticated", identity: "17" })
    expect(
      localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken),
    ).toBeNull()
    expect(
      localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.tokenExpiresAt),
    ).toBeNull()
    await new Promise((resolve) =>
      handleClearSub2ApiPasswordLogin(request, resolve),
    )
    for (const key of Object.values(SUB2API_AUTH_STORAGE_KEYS))
      expect(localStorage.getItem(key)).toBeNull()
    const count = fetchMock.mock.calls.length
    await new Promise((resolve) =>
      handleClearSub2ApiPasswordLogin(request, resolve),
    )
    expect(fetchMock).toHaveBeenCalledTimes(count)
  })

  it("does not submit an AgentRouter password when its public identity no longer matches", async () => {
    vi.stubGlobal("location", {
      origin: "https://agentrouter.org",
      href: "https://agentrouter.org/login",
      protocol: "https:",
    })
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { system_name: "Other site" } }),
    )
    await expect(
      invoke({ origin: "https://agentrouter.org" }),
    ).resolves.toEqual({ status: "unsupported" })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it("does not accept an incomplete modern auth bundle", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { access_token: "incomplete", user: { id: 17 } },
      }),
    )
    await expect(invoke()).resolves.toEqual({ status: "uncertain" })
    expect(localStorage.getItem("user")).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("logs in to legacy New API and verifies the server identity before publishing a browser session", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { id: 17, username: "alice", checked_in: true },
      }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { id: 17 } }),
    )

    await expect(invoke()).resolves.toEqual({
      status: "authenticated",
      identity: "17",
      evidence: { checkedIn: true },
    })
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://gateway.example/api/user/login",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ username: "alice", password: " secret " }),
        credentials: "include",
        redirect: "error",
      }),
    )
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      "https://gateway.example/api/user/self",
      expect.objectContaining({
        headers: expect.objectContaining({ "New-Api-User": "17" }),
      }),
    )
    expect(JSON.parse(localStorage.getItem("user")!)).toMatchObject({ id: 17 })
  })

  it.each([
    [{ password_login_enabled: false }, "unsupported"],
    [{ turnstile_check: true }, "interaction_required"],
  ])(
    "does not submit credentials when public settings require %s",
    async (settings, outcome) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: settings }),
      )
      await expect(invoke()).resolves.toEqual({ status: outcome })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it("reports 2FA as interaction required without accepting the partial login", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { require_2fa: true, flow_token: "secret-flow" },
      }),
    )
    await expect(invoke()).resolves.toEqual({ status: "interaction_required" })
    expect(localStorage.getItem("user")).toBeNull()
  })

  it("verifies a modern New API AuthBundle using its bearer without persisting or returning it", async () => {
    const bundle = {
      access_token: "session-secret",
      token_type: "Bearer",
      access_expires_at: Date.now() / 1000 + 600,
      session: { sid: "sid-1", current: true },
      user: { id: 17 },
    }
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: bundle }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ success: true, data: { id: 17 } }),
    )
    await expect(invoke()).resolves.toEqual({
      status: "authenticated",
      identity: "17",
    })
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://gateway.example/api/user/self",
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: "Bearer session-secret",
        }),
      }),
    )
    expect(localStorage.length).toBe(0)
  })

  it("logs in to Sub2API using email and commits a verified website token pair without exporting it", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ code: 0, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: 0,
        data: {
          access_token: "access-secret",
          refresh_token: "refresh-secret",
          expires_in: 600,
          token_type: "Bearer",
          user: { id: 17 },
        },
      }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 0, data: { id: 17 } }),
    )
    const result = await new Promise((resolve) =>
      handleSub2ApiPasswordLogin(request, resolve),
    )
    expect(result).toEqual({ status: "authenticated", identity: "17" })
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://gateway.example/api/v1/auth/login",
      expect.objectContaining({
        body: JSON.stringify({ email: "alice", password: " secret " }),
      }),
    )
    expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.accessToken)).toBe(
      "access-secret",
    )
    expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.refreshToken)).toBe(
      "refresh-secret",
    )
    expect(
      Number(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.tokenExpiresAt)),
    ).toBeGreaterThan(Date.now())
  })

  it.each([
    "turnstile_enabled",
    "tencent_captcha_enabled",
    "aliyun_captcha_enabled",
  ])(
    "requires interaction for Sub2API %s without submitting a password",
    async (flag) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ code: 0, data: { [flag]: true } }),
      )
      await expect(
        new Promise((resolve) => handleSub2ApiPasswordLogin(request, resolve)),
      ).resolves.toEqual({ status: "interaction_required" })
      expect(fetchMock).toHaveBeenCalledTimes(1)
    },
  )

  it("does not fall back to plaintext when New API requires password encryption", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { password_login_encryption_enabled: true },
      }),
    )
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: { kid: "broken", public_key: "invalid" },
      }),
    )
    await expect(invoke()).resolves.toEqual({ status: "failed" })
    expect(
      fetchMock.mock.calls.some(
        ([url]) => url === "https://gateway.example/api/user/login",
      ),
    ).toBe(false)
  })

  it.each([" secret ", "长密码".repeat(100)])(
    "uses New API's encrypted password wire format with exact UTF-8 plaintext %#",
    async (password) => {
      vi.stubGlobal("crypto", webcrypto)
      const keys = generateKeyPairSync("rsa", { modulusLength: 2048 })
      fetchMock.mockResolvedValueOnce(
        Response.json({
          success: true,
          data: { password_login_encryption_enabled: true },
        }),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json({
          success: true,
          data: {
            kid: "key-1",
            public_key: keys.publicKey.export({ type: "spki", format: "pem" }),
          },
        }),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: { id: 17 } }),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json({ success: true, data: { id: 17 } }),
      )
      await expect(
        invoke({ credentials: { username: "alice", password } }),
      ).resolves.toMatchObject({ status: "authenticated" })
      const body = JSON.parse(fetchMock.mock.calls[2]![1]!.body as string)
      expect(body).not.toHaveProperty("password")
      expect(body.encryption_key_id).toBe("key-1")
      const encrypted = body.password_encrypted as string
      let plaintext: Buffer
      if (encrypted.startsWith("v2.")) {
        const [, wrapped, nonce, ciphertext] = encrypted.split(".")
        const secret = privateDecrypt(
          {
            key: keys.privateKey,
            oaepHash: "sha256",
            oaepLabel: Buffer.from("password-v2"),
          },
          Buffer.from(wrapped!, "base64"),
        )
        const bytes = Buffer.from(ciphertext!, "base64")
        const decipher = createDecipheriv(
          "aes-256-gcm",
          secret,
          Buffer.from(nonce!, "base64"),
        )
        decipher.setAAD(Buffer.from("password-v2:key-1"))
        decipher.setAuthTag(bytes.subarray(-16))
        plaintext = Buffer.concat([
          decipher.update(bytes.subarray(0, -16)),
          decipher.final(),
        ])
      } else
        plaintext = privateDecrypt(
          { key: keys.privateKey, oaepHash: "sha256" },
          Buffer.from(encrypted, "base64"),
        )
      expect(plaintext.toString("utf8")).toBe(password)
    },
  )

  it("revokes only the observed modern session when a login belongs to the wrong saved identity", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        success: true,
        data: {
          access_token: "wrong-token",
          token_type: "Bearer",
          access_expires_at: Date.now() / 1000 + 600,
          session: { sid: "wrong-sid", current: true },
          user: { id: 18 },
        },
      }),
    )
    await expect(invoke()).resolves.toEqual({ status: "identity_mismatch" })
    fetchMock.mockResolvedValueOnce(Response.json({ success: true }))
    await new Promise((resolve) =>
      handleClearNewApiPasswordLogin(request, resolve),
    )
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://gateway.example/api/user/auth/logout",
      expect.objectContaining({
        headers: expect.objectContaining({ "X-Auth-Session": "wrong-sid" }),
      }),
    )
  })

  it("does not overwrite a newer Sub2API browser session while verification is in flight", async () => {
    localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "old-token")
    fetchMock.mockResolvedValueOnce(Response.json({ code: 0, data: {} }))
    fetchMock.mockResolvedValueOnce(
      Response.json({
        code: 0,
        data: {
          access_token: "owned-token",
          refresh_token: "owned-refresh",
          user: { id: 17 },
        },
      }),
    )
    fetchMock.mockImplementationOnce(async () => {
      localStorage.setItem(SUB2API_AUTH_STORAGE_KEYS.accessToken, "newer-token")
      return Response.json({ code: 0, data: { id: 17 } })
    })
    await expect(
      new Promise((resolve) => handleSub2ApiPasswordLogin(request, resolve)),
    ).resolves.toEqual({ status: "interaction_required" })
    fetchMock.mockResolvedValueOnce(Response.json({ code: 0 }))
    await new Promise((resolve) =>
      handleClearSub2ApiPasswordLogin(request, resolve),
    )
    expect(localStorage.getItem(SUB2API_AUTH_STORAGE_KEYS.accessToken)).toBe(
      "newer-token",
    )
    expect(fetchMock).toHaveBeenLastCalledWith(
      "https://gateway.example/api/v1/auth/logout",
      expect.objectContaining({
        body: JSON.stringify({ refresh_token: "owned-refresh" }),
      }),
    )
  })

  it.each([handleNewApiPasswordLogin, handleSub2ApiPasswordLogin])(
    "rejects cross-origin credential submission and returns no raw error or secrets",
    async (handler) => {
      await expect(
        new Promise((resolve) =>
          handler({ ...request, origin: "https://other.example" }, resolve),
        ),
      ).resolves.toEqual({ status: "failed" })
      expect(fetchMock).not.toHaveBeenCalled()
    },
  )

  it("reports a lost login response as uncertain without replaying the password or trying OAuth", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: {} }))
    fetchMock.mockRejectedValueOnce(
      new Error("password=secret; upstream failure"),
    )
    await expect(invoke()).resolves.toEqual({ status: "uncertain" })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it.each(["new-api", "sub2api"] as const)(
    "preserves uncertainty when %s login succeeded but identity readback was lost",
    async (kind) => {
      const sub2 = kind === "sub2api"
      fetchMock.mockResolvedValueOnce(
        Response.json(
          sub2 ? { code: 0, data: {} } : { success: true, data: {} },
        ),
      )
      fetchMock.mockResolvedValueOnce(
        Response.json(
          sub2
            ? {
                code: 0,
                data: {
                  user: { id: 17 },
                  access_token: "issued-token",
                  refresh_token: "issued-refresh",
                },
              }
            : { success: true, data: { id: 17 } },
        ),
      )
      fetchMock.mockRejectedValueOnce(new Error("secret readback error"))
      await expect(
        new Promise((resolve) =>
          (sub2 ? handleSub2ApiPasswordLogin : handleNewApiPasswordLogin)(
            request,
            resolve,
          ),
        ),
      ).resolves.toEqual({ status: "uncertain" })
      expect(fetchMock).toHaveBeenCalledTimes(3)
      expect(localStorage.length).toBe(0)
    },
  )
})
