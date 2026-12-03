import { describe, expect, it, vi } from "vitest"

import { DevBridge } from "~/services/devBridge/bridge"

function fixture() {
  const deps = {
    isUnlocked: vi.fn(async () => true),
    hasPermission: vi.fn(async () => true),
    hasAccessCredential: vi.fn(async () => true),
    verifyAccessToken: vi.fn(async (token: unknown) => token === "test-token"),
    readDomain: vi.fn(async (scope: string) => ({ scope, count: 2 })),
    resolveRawAccountId: vi.fn(
      async (accountRef: number) => `account-${accountRef}`,
    ),
    readRawAccount: vi.fn(async (accountId: string) => ({
      id: accountId,
      apiKey: "raw-secret",
    })),
    saveSession: vi.fn(async () => {}),
    saveRawSession: vi.fn(async () => {}),
    audit: vi.fn(async () => {}),
    publish: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  return { deps, bridge: new DevBridge(deps) }
}

describe("developer bridge authorization", () => {
  it("requires the master switch and explicit domain consent before reading", async () => {
    const { bridge, deps } = fixture()
    expect(
      await bridge.read({ scopes: ["accounts"], token: "test-token" }),
    ).toEqual({
      status: 403,
      error: "BRIDGE_DISABLED",
    })
    await bridge.configure({ enabled: true })
    expect(
      await bridge.read({ scopes: ["accounts"], token: "test-token" }),
    ).toEqual({
      status: 403,
      error: "SCOPE_NOT_AUTHORIZED",
    })
    await bridge.configure({ scope: "accounts", allowed: true })
    expect(
      (await bridge.read({ scopes: ["accounts"], token: "test-token" })).status,
    ).toBe(200)
    expect(
      await bridge.read({
        scopes: ["accounts", "configs"],
        token: "test-token",
      }),
    ).toEqual({
      status: 403,
      error: "SCOPE_NOT_AUTHORIZED",
    })
    expect(
      deps.readDomain.mock.calls.every(([scope]) => scope === "accounts"),
    ).toBe(true)
  })

  it("requires the configured access token on every external read", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })

    expect(await bridge.read({ scopes: ["accounts"] })).toEqual({
      status: 401,
      error: "ACCESS_TOKEN_REQUIRED",
    })
    expect(
      await bridge.read({ scopes: ["accounts"], token: "wrong-token" }),
    ).toEqual({ status: 401, error: "INVALID_ACCESS_TOKEN" })
    expect(deps.readDomain).not.toHaveBeenCalled()
  })

  it("invalidates an in-flight read before waiting for host deletion", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finish!: (value: { scope: string; count: number }) => void
    deps.readDomain.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve
        }),
    )
    const read = bridge.read({ scopes: ["accounts"], token: "test-token" })
    await vi.waitFor(() => expect(finish).toBeTypeOf("function"))
    await bridge.configure({ enabled: false })
    finish({ scope: "accounts", count: 2 })
    expect(await read).toEqual({ status: 403, error: "CONSENT_CHANGED" })
    expect(bridge.getState().scopes).toEqual([])
    expect(deps.close).toHaveBeenCalledOnce()
  })

  it("restores only validated browser-session consent after worker activation", async () => {
    const { bridge, deps } = fixture()
    await bridge.restore({
      enabled: true,
      scopes: ["accounts", "unknown"],
      redaction: "raw",
      generation: 4,
    })
    expect(bridge.getState()).toEqual({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 5,
    })
    deps.isUnlocked.mockResolvedValue(false)
    await bridge.restore({ enabled: true, scopes: ["accounts"], generation: 8 })
    expect(bridge.getState().enabled).toBe(false)
  })

  it("closes the bridge and clears session authorization when host setup fails", async () => {
    const { bridge, deps } = fixture()
    deps.publish.mockRejectedValueOnce(new Error("HOST_NOT_FOUND"))
    await expect(bridge.configure({ enabled: true })).rejects.toThrow(
      "HOST_NOT_FOUND",
    )
    expect(bridge.getState()).toEqual({
      enabled: false,
      scopes: [],
      redaction: "redacted",
      generation: 2,
    })
    expect(deps.saveSession).toHaveBeenLastCalledWith(bridge.getState())
    expect(deps.close).toHaveBeenCalledOnce()
  })

  it("returns one raw account only during its explicit short-lived grant", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    const grant = await bridge.unlockRaw("account-2")
    deps.readRawAccount.mockClear()

    expect(grant.expiresAt - Date.now()).toBeLessThanOrEqual(5 * 60 * 1000)
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 2,
      }),
    ).toEqual({
      status: 200,
      snapshots: { accounts: [{ id: "account-2", apiKey: "raw-secret" }] },
    })
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(deps.audit).toHaveBeenCalledWith({
      action: "raw_read",
      scopes: ["accounts"],
      status: 200,
    })

    await bridge.revokeRaw()
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 2,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(deps.readRawAccount).toHaveBeenCalledOnce()
  })

  it("denies raw access when account-list changes make the selected reference point elsewhere", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("stable-account-a")
    deps.readRawAccount.mockClear()
    deps.resolveRawAccountId.mockResolvedValueOnce("stable-account-b")

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(deps.readRawAccount).not.toHaveBeenCalled()
  })

  it("expires raw access after five minutes and records the denied read", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-04T00:00:00.000Z"))
    try {
      const { bridge, deps } = fixture()
      await bridge.configure({ enabled: true })
      await bridge.configure({ scope: "accounts", allowed: true })
      await bridge.unlockRaw("account-2")
      deps.readRawAccount.mockClear()
      vi.advanceTimersByTime(5 * 60 * 1000)

      expect(
        await bridge.read({
          scopes: ["accounts"],
          token: "test-token",
          raw: true,
          accountRef: 2,
        }),
      ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
      expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
      expect(deps.audit).toHaveBeenCalledWith({
        action: "raw_revoke",
        scopes: ["accounts"],
        status: 200,
      })
      expect(deps.audit).toHaveBeenCalledWith({
        action: "raw_read",
        scopes: [],
        status: 403,
      })
      expect(deps.readRawAccount).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })
})
