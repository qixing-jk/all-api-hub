import { describe, expect, it, vi } from "vitest"

import { DevBridge } from "~/services/devBridge/bridge"
import {
  BRIDGE_REDACTION,
  BRIDGE_SCOPES,
  GRANT_DURATION,
} from "~/services/devBridge/contracts"

function fixture() {
  const deps = {
    readRawSelection: vi.fn(async () => ({
      selectionIdentity: "identity",
      accounts: [{ accountId: "account-1" }],
    })),
    readGrantIdentity: vi.fn(async () => "identity"),
    isUnlocked: vi.fn(async () => true),
    hasPermission: vi.fn(async () => true),
    hasAccessCredential: vi.fn(async () => true),
    verifyAccessToken: vi.fn(async (token: unknown) => token === "test-token"),
    readDomain: vi.fn(async (scope: string) => ({ scope, count: 2 })),
    resolveRawAccountId: vi.fn(
      async (accountRef: number) => `account-${accountRef}`,
    ),
    readRawAccount: vi.fn(async (accountId: string): Promise<unknown> => ({
      id: accountId,
      apiKey: "raw-secret",
    })),
    saveSession: vi.fn(async () => {}),
    saveRawSession: vi.fn(
      async (
        _value:
          | {
              accountId: string
              expiresAt: number
              rawGrantId?: string
            }
          | undefined,
      ) => {},
    ),
    clearRawSessionIfMatches: vi.fn(
      async (_expected: {
        accountId: string
        expiresAt: number
        rawGrantId?: string
      }) => {},
    ),
    audit: vi.fn(async () => {}),
    publish: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  }
  return { deps, bridge: new DevBridge(deps) }
}

describe("developer bridge authorization", () => {
  function legacyGrant(expiresAt: number | null = null) {
    return {
      identity: "identity",
      redaction: "redacted",
      scopes: [],
      expiresAt: null,
      raw: { allAccounts: true, session: false, expiresAt },
    }
  }

  it.each([
    { selectionIdentity: "replacement", accounts: [{ accountId: "other" }] },
    { selectionIdentity: "identity", accounts: [] },
  ])(
    "invalidates legacy access on a changed or empty second snapshot %j",
    async (selection) => {
      const { bridge, deps } = fixture()
      deps.readRawSelection.mockResolvedValueOnce(selection)
      await bridge.restore(undefined, 0, legacyGrant())
      expect(bridge.getState()).toMatchObject({
        enabled: false,
        grantEndReason: "invalidated",
      })
      expect(bridge.getRawAccess()).toBeUndefined()
      expect(deps.publish).not.toHaveBeenCalled()
    },
  )

  it("keeps a newer revoke when restoring legacy access reads a stale selection", async () => {
    const { bridge, deps } = fixture()
    deps.readRawSelection.mockImplementationOnce(async () => {
      await bridge.configure({ enabled: false })
      return {
        selectionIdentity: "identity",
        accounts: [{ accountId: "account-1" }],
      }
    })
    await bridge.restore(undefined, 0, legacyGrant())
    expect(deps.readRawSelection).toHaveBeenCalledOnce()
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("denies raw access without invalidating consent when account storage is offline", async () => {
    const { bridge, deps } = fixture()
    deps.readRawSelection.mockRejectedValueOnce(new Error("offline"))
    await bridge.restore(undefined, 0, legacyGrant())
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.close).not.toHaveBeenCalled()
    expect(deps.saveSession).not.toHaveBeenCalled()
    await bridge.configure({ enabled: true })
    deps.readRawSelection.mockRejectedValueOnce(new Error("offline"))
    await expect(
      bridge.configure({
        raw: { accountIds: ["account-1"], duration: GRANT_DURATION.Day },
        selectionIdentity: "identity",
      }),
    ).rejects.toThrow("GRANT_IDENTITY_UNAVAILABLE")
    expect(bridge.getRawAccess()).toBeUndefined()
    expect(bridge.getState().enabled).toBe(true)
  })

  it("expands legacy all-account consent only after checking the original binding and keeps its deadline", async () => {
    const { bridge } = fixture()
    const expiresAt = Date.now() + 3600000
    await bridge.restore(undefined, 0, legacyGrant(expiresAt))
    expect(bridge.getRawAccess()).toEqual({
      accountIds: ["account-1"],
      rawGrantId: expect.any(String),
      session: false,
      expiresAt,
    })
    const outside = await bridge.read({
      token: "test-token",
      scopes: ["accounts"],
      raw: true,
      accountRef: 2,
    })
    expect(outside.status).toBe(403)
  })

  it.each([
    null,
    {
      identity: "identity",
      scopes: [],
      redaction: "redacted",
      expiresAt: null,
      raw: "invalid",
    },
  ])("rejects malformed saved consent %j", async (local) => {
    const { bridge, deps } = fixture()
    await bridge.restore(undefined, 0, local)
    expect(bridge.getState()).toMatchObject({
      enabled: false,
      grantEndReason: "invalidated",
    })
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("denies a transient identity failure without losing saved or active consent", async () => {
    const { bridge, deps } = fixture()
    const grant = {
      identity: "identity",
      scopes: ["runtime"],
      redaction: "masked",
      expiresAt: null,
    }
    deps.readGrantIdentity.mockRejectedValueOnce(new Error("storage offline"))
    await bridge.restore(undefined, 0, grant)
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
    expect(deps.saveSession).not.toHaveBeenCalled()
    await bridge.restore(undefined, bridge.getStateVersion(), grant)
    expect(bridge.getState().redaction).toBe(BRIDGE_REDACTION.Masked)
    deps.readGrantIdentity.mockRejectedValueOnce(new Error("storage offline"))
    const request = { token: "test-token", scopes: ["runtime"] }
    expect(await bridge.read(request)).toMatchObject({ status: 403 })
    expect(deps.readDomain).not.toHaveBeenCalled()
    expect(deps.close).not.toHaveBeenCalled()
    expect(await bridge.read(request)).toMatchObject({ status: 200 })
  })

  it("keeps a newer enable when a stale restore discovers an identity mismatch", async () => {
    const { bridge, deps } = fixture()
    deps.readGrantIdentity.mockImplementationOnce(async () => {
      await bridge.configure({ enabled: true })
      return "replacement"
    })
    await bridge.restore(undefined, 0, {
      identity: "old",
      scopes: ["runtime"],
      redaction: "masked",
      expiresAt: null,
    })
    expect(bridge.getState()).toMatchObject({ enabled: true, scopes: [] })
    expect(deps.close).not.toHaveBeenCalled()
  })

  it("keeps an intervening revoke while restoring an unexpired grant", async () => {
    const { bridge, deps } = fixture()
    // Revoke after the deadline check, before restore resumes to save the grant.
    const now = Date.now()
    const clock = vi.spyOn(Date, "now").mockImplementationOnce(() => {
      queueMicrotask(() => void bridge.configure({ enabled: false }))
      return now
    })
    await bridge.restore(undefined, 0, {
      identity: "identity",
      scopes: ["runtime"],
      redaction: "masked",
      expiresAt: null,
    })
    clock.mockRestore()
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("propagates cleanup failures after publication fails", async () => {
    const { bridge, deps } = fixture()
    deps.publish.mockRejectedValueOnce(new Error("publish failed"))
    deps.close.mockRejectedValueOnce(new Error("cleanup failed"))
    await expect(bridge.configure({ enabled: true })).rejects.toThrow(
      "cleanup failed",
    )
    expect(bridge.getState().enabled).toBe(false)
  })

  it("rejects a missing selected account and invalidates stale bound raw consent", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({
      scopes: ["runtime"],
      duration: GRANT_DURATION.Day,
    })
    const change = {
      raw: { accountId: "missing", duration: GRANT_DURATION.Permanent },
      selectionIdentity: "identity",
    }
    deps.readRawAccount.mockResolvedValueOnce(null)
    await expect(bridge.configure(change)).rejects.toThrow(
      "RAW_ACCESS_NOT_AUTHORIZED",
    )
    expect(bridge.getState().enabled).toBe(true)
    deps.readGrantIdentity.mockResolvedValueOnce("new")
    await expect(bridge.configure(change)).rejects.toThrow(
      "RAW_SELECTION_CHANGED",
    )
    expect(bridge.getState()).toMatchObject({
      enabled: false,
      grantEndReason: "invalidated",
    })
  })

  it("revalidates a superseded expiry before loading or auditing an expired scope", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({
      scopes: ["runtime"],
      duration: GRANT_DURATION.FiveMinutes,
    })
    await bridge.configure({
      raw: { allAccounts: true, duration: GRANT_DURATION.Permanent },
      selectionIdentity: "identity",
    })
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301000)
    try {
      deps.hasPermission.mockImplementationOnce(async () => {
        await bridge.configure({ redaction: BRIDGE_REDACTION.Masked })
        return true
      })
      const result = await bridge.read({
        token: "test-token",
        scopes: ["runtime"],
      })
      expect(result.status).toBe(403)
      expect(deps.readDomain).not.toHaveBeenCalled()
      expect(deps.audit).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: "read", status: 200 }),
      )
      expect(bridge.getState()).toMatchObject({
        enabled: true,
        scopes: [],
        rawEnabled: true,
      })
    } finally {
      clock.mockRestore()
    }
  })

  it("does not finish concurrent expiry checks with elapsed domains still active", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({
      scopes: ["runtime"],
      duration: GRANT_DURATION.FiveMinutes,
    })
    await bridge.configure({
      raw: { allAccounts: true, duration: GRANT_DURATION.Permanent },
      selectionIdentity: "identity",
    })
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 301000)
    try {
      let release!: () => void
      const held = new Promise<void>((resolve) => {
        release = resolve
      })
      const permission = vi.fn(async () => {
        await held
        return true
      })
      let releaseSecond!: () => void
      const next = new Promise<void>((resolve) => {
        releaseSecond = resolve
      })
      deps.hasPermission
        .mockImplementationOnce(permission)
        .mockImplementationOnce(async () => {
          await next
          return true
        })
      const first = bridge.validateGrant()
      await vi.waitFor(() => expect(permission).toHaveBeenCalledOnce())
      const second = bridge.validateGrant()
      const observed = first.then((valid) => ({
        valid,
        state: bridge.getState(),
      }))
      await new Promise((resolve) => setTimeout(resolve, 0))
      release()
      const state = await observed
      releaseSecond()
      expect(state).toMatchObject({
        valid: true,
        state: { scopes: [], rawEnabled: true },
      })
      await second
      expect(bridge.getRawAccess()).toMatchObject({ allAccounts: true })
    } finally {
      clock.mockRestore()
    }
  })

  it("rejects an old handoff after a new account takes the same reference", async () => {
    const { bridge, deps } = fixture()
    const grant = async (id: string, identity: string) => {
      deps.readGrantIdentity.mockResolvedValue(identity)
      deps.readRawSelection.mockResolvedValue({
        selectionIdentity: identity,
        accounts: [{ accountId: id }],
      })
      deps.resolveRawAccountId.mockResolvedValue(id)
      await bridge.configure({ enabled: true })
      await bridge.configure({
        raw: { accountIds: [id], duration: GRANT_DURATION.FiveMinutes },
        selectionIdentity: identity,
      })
      return bridge.getRawAccess()!.rawGrantId
    }
    const read = (grantId: unknown) =>
      bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: { ref: 1, grantId },
      })
    const original = await grant("first", "first-binding")
    expect(original).toEqual(expect.any(String))
    expect(await read(original)).toMatchObject({
      status: 200,
      snapshots: { accounts: [{ id: "first" }] },
    })
    await bridge.configure({ redaction: BRIDGE_REDACTION.Masked })
    expect(await read(original)).toMatchObject({ status: 200 })
    deps.readGrantIdentity.mockResolvedValue("replacement-binding")
    expect(await bridge.validateGrant()).toBe(false)
    const replacement = await grant("replacement", "replacement-binding")
    expect(replacement).not.toEqual(original)
    deps.readRawAccount.mockClear()
    for (const stale of [original, undefined, null, ""]) {
      expect(await read(stale)).toEqual({
        status: 403,
        error: "RAW_ACCESS_NOT_AUTHORIZED",
      })
    }
    expect(deps.readRawAccount).not.toHaveBeenCalled()
    expect(await read(replacement)).toMatchObject({
      status: 200,
      snapshots: { accounts: [{ id: "replacement" }] },
    })
    await bridge.revokeRaw()
    const renewed = await grant("replacement", "replacement-binding")
    expect(renewed).not.toEqual(replacement)
    expect(await read(replacement)).toMatchObject({ status: 403 })
  })

  it("allows the five domains and individual raw reads for multiple accounts without widening snapshot detail", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    const before = Date.now()
    const { persistent } = await bridge.configure({
      scopes: [...BRIDGE_SCOPES],
      duration: GRANT_DURATION.Day,
    })
    expect(persistent?.expiresAt).toBeGreaterThanOrEqual(before + 86_400_000)
    expect(persistent?.expiresAt).toBeLessThanOrEqual(Date.now() + 86_400_000)
    await bridge.configure({
      raw: { allAccounts: true, duration: GRANT_DURATION.Day },
      selectionIdentity: "identity",
    })
    const token = "test-token"
    const scopes = [
      "accounts",
      "configs",
      "preferences",
      "diagnostics",
      "runtime",
    ]
    expect(await bridge.read({ token, scopes })).toMatchObject({ status: 200 })
    expect(
      await bridge.read({ token, scopes, redaction: BRIDGE_REDACTION.Masked }),
    ).toMatchObject({ status: 403 })
    for (const accountRef of [1, 2]) {
      expect(
        await bridge.read({
          token,
          scopes: ["accounts"],
          raw: true,
          accountRef,
        }),
      ).toMatchObject({
        status: 200,
        snapshots: { accounts: [{ id: "account-" + accountRef }] },
      })
    }
    expect(
      await bridge.read({ token, scopes, raw: true, accountRef: 1 }),
    ).toMatchObject({ status: 403 })
    expect(
      await bridge.read({ token, scopes: ["accounts"], raw: true }),
    ).toMatchObject({ status: 403 })
    expect(deps.readRawAccount).toHaveBeenCalledTimes(2)
  })

  it("cancels a pending explicit raw grant and revokes active raw access without ending snapshots", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({
      scopes: ["runtime"],
      duration: GRANT_DURATION.Permanent,
    })
    deps.readRawAccount.mockImplementationOnce(async () => {
      await bridge.revokeRaw()
      return { id: "account-1" }
    })
    const raw = { accountId: "account-1", duration: GRANT_DURATION.Permanent }
    await expect(
      bridge.configure({ raw, selectionIdentity: "identity" }),
    ).rejects.toThrow("CONSENT_CHANGED")
    expect(bridge.getRawAccess()).toBeUndefined()
    await bridge.configure({ raw, selectionIdentity: "identity" })
    expect(bridge.getRawAccess()).toMatchObject({ accountId: "account-1" })
    await bridge.revokeRaw()
    expect(bridge.getRawAccess()).toBeUndefined()
    expect(bridge.getState()).toMatchObject({
      scopes: ["runtime"],
      persistent: { expiresAt: null },
    })
  })

  it("rejects an in-flight full snapshot after account replacement during the audit", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({
      scopes: [...BRIDGE_SCOPES],
      duration: GRANT_DURATION.Permanent,
    })
    deps.audit.mockImplementationOnce(async () => {
      deps.readGrantIdentity.mockResolvedValue("other-account")
    })
    expect(
      await bridge.read({ token: "test-token", scopes: ["accounts"] }),
    ).toMatchObject({ status: 403 })
    expect(bridge.getState().enabled).toBe(false)
  })

  it("never completes a pending full consent after a newer revocation", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    deps.readGrantIdentity.mockImplementationOnce(async () => {
      await bridge.configure({ enabled: false })
      return "identity"
    })
    await expect(
      bridge.configure({
        scopes: [...BRIDGE_SCOPES],
        duration: GRANT_DURATION.Permanent,
      }),
    ).rejects.toThrow("CONSENT_CHANGED")
    expect(bridge.getState()).toMatchObject({ enabled: false, scopes: [] })
    expect(bridge.getState().persistent).toBeUndefined()
    expect(deps.publish).toHaveBeenCalledOnce()
  })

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

  it("rejects snapshot reads when no access password is configured", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    deps.hasAccessCredential.mockResolvedValue(false)

    expect(
      await bridge.read({ scopes: ["accounts"], token: "test-token" }),
    ).toEqual({ status: 403, error: "ACCESS_PASSWORD_NOT_CONFIGURED" })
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

  it("defaults malformed saved consent fields to an empty redacted session", async () => {
    const { bridge } = fixture()
    await bridge.restore({
      enabled: true,
      scopes: "accounts",
      redaction: "raw",
      generation: Number.NaN,
    })

    expect(bridge.getState()).toEqual({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
  })

  it("does not publish restored consent after a newer revoke during session save", async () => {
    const { bridge, deps } = fixture()
    let finishSave!: () => void
    deps.saveSession.mockImplementationOnce(
      () => new Promise((resolve) => (finishSave = resolve)),
    )

    const restore = bridge.restore({ enabled: true, scopes: ["accounts"] })
    await vi.waitFor(() => expect(finishSave).toBeTypeOf("function"))
    const revoke = bridge.configure({ enabled: false })
    finishSave()

    await Promise.all([restore, revoke])

    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("restores only a current raw grant for an enabled accounts scope", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    const expiresAt = Date.now() + 60_000

    await bridge.restoreRaw({ accountId: "account-1", expiresAt })
    const grantId = bridge.getRawAccess()?.rawGrantId
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: { ref: 1, grantId },
      }),
    ).toMatchObject({ status: 200 })

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toMatchObject({
      status: 200,
      snapshots: { accounts: [{ id: "account-1" }] },
    })

    await bridge.restoreRaw({ accountId: "", expiresAt })
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it.each([{}, { rawGrantId: "invalid" }])(
    "keeps a copied handoff valid after another restore of a migrated session %j",
    async (legacy) => {
      const { bridge, deps } = fixture()
      const session = { enabled: true, scopes: ["accounts"] }
      await bridge.restore(session)
      const target = { accountId: "account-1", expiresAt: Date.now() + 60_000 }
      await bridge.restoreRaw({ ...target, ...legacy })
      const grantId = bridge.getRawAccess()?.rawGrantId
      const saved = deps.saveRawSession.mock.lastCall?.[0]
      expect(saved).toEqual({ ...target, rawGrantId: expect.any(String) })

      const restarted = new DevBridge(deps)
      await restarted.restore(session)
      await restarted.restoreRaw(saved)
      expect(deps.saveRawSession).toHaveBeenCalledTimes(1)
      expect(
        await restarted.read({
          scopes: ["accounts"],
          token: "test-token",
          raw: true,
          accountRef: { ref: 1, grantId },
        }),
      ).toMatchObject({
        status: 200,
        snapshots: { accounts: [{ id: "account-1" }] },
      })
    },
  )

  it("does not expose a migrated handoff if the session save fails", async () => {
    const { bridge, deps } = fixture()
    await bridge.restore({ enabled: true, scopes: ["accounts"] })
    deps.saveRawSession.mockRejectedValueOnce(new Error("storage offline"))
    await expect(
      bridge.restoreRaw({
        accountId: "account-1",
        expiresAt: Date.now() + 60_000,
      }),
    ).rejects.toThrow("storage offline")
    expect(bridge.getRawAccess()).toBeUndefined()
  })

  it("honors a revoke during raw session migration", async () => {
    const { bridge, deps } = fixture()
    await bridge.restore({ enabled: true, scopes: ["accounts"] })
    let finishSave!: () => void
    deps.saveRawSession.mockImplementationOnce(
      () => new Promise((resolve) => (finishSave = resolve)),
    )
    const restore = bridge.restoreRaw({
      accountId: "account-1",
      expiresAt: Date.now() + 60_000,
    })
    await vi.waitFor(() => expect(finishSave).toBeTypeOf("function"))
    expect(bridge.getRawAccess()).toBeUndefined()
    const revoke = bridge.revokeRaw()
    finishSave()
    await Promise.all([restore, revoke])
    expect(bridge.getRawAccess()).toBeUndefined()
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
  })

  it("restores a raw grant saved by the previous field name", async () => {
    const { bridge } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })

    await bridge.restoreRaw({
      accountId: "account-1",
      expiresAt: Date.now() + 60_000,
      grantId: "previous-session-grant",
    })

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toMatchObject({ status: 200 })
  })

  it("does not restore a raw grant captured before a newer revoke", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    const restoreVersion = bridge.getRawAccessVersion()
    const expiresAt = Date.now() + 60_000
    await bridge.revokeRaw()

    await bridge.restoreRaw(
      { accountId: "account-1", expiresAt },
      restoreVersion,
    )

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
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

  it("closes restored consent when host publication fails", async () => {
    const { bridge, deps } = fixture()
    deps.publish.mockRejectedValueOnce(new Error("HOST_NOT_FOUND"))

    await expect(
      bridge.restore({ enabled: true, scopes: ["accounts"], generation: 2 }),
    ).rejects.toThrow("HOST_NOT_FOUND")
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.close).toHaveBeenCalledOnce()
    expect(deps.saveSession).toHaveBeenLastCalledWith(bridge.getState())
  })

  it("closes the bridge when restored consent cannot be saved", async () => {
    const { bridge, deps } = fixture()
    deps.saveSession.mockRejectedValueOnce(new Error("SESSION_SAVE_FAILED"))

    await expect(
      bridge.restore({ enabled: true, scopes: ["accounts"] }),
    ).rejects.toThrow("SESSION_SAVE_FAILED")

    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
    expect(deps.close).toHaveBeenCalledOnce()
    expect(deps.saveSession).toHaveBeenLastCalledWith(bridge.getState())
  })

  it("rejects an enable that resumes after a newer revoke", async () => {
    const { bridge, deps } = fixture()
    let finishUnlockCheck!: (value: boolean) => void
    deps.isUnlocked.mockImplementationOnce(
      () => new Promise((resolve) => (finishUnlockCheck = resolve)),
    )

    const enable = bridge.configure({ enabled: true })
    await vi.waitFor(() => expect(finishUnlockCheck).toBeTypeOf("function"))
    await bridge.configure({ enabled: false })
    finishUnlockCheck(true)

    await expect(enable).resolves.toMatchObject({ enabled: false, scopes: [] })
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("rejects invalid scope changes and reports malformed read requests", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })

    await expect(
      bridge.configure({ scope: "unknown" as "accounts", allowed: true }),
    ).rejects.toThrow("BRIDGE_DISABLED")
    expect(await bridge.read({ scopes: [], token: "test-token" })).toEqual({
      status: 400,
      error: "INVALID_SCOPES",
    })
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        redaction: "masked",
      }),
    ).toEqual({ status: 403, error: "SCOPE_NOT_AUTHORIZED" })
    expect(deps.readDomain).not.toHaveBeenCalled()
  })

  it("accepts masked snapshots only after the user selects masked redaction", async () => {
    const { bridge } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        redaction: "masked",
      }),
    ).toEqual({ status: 403, error: "REDACTION_NOT_AUTHORIZED" })
    await bridge.configure({ redaction: "masked" })
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        redaction: "masked",
      }),
    ).toMatchObject({
      status: 200,
      snapshots: { accounts: { scope: "accounts" } },
    })
  })

  it("rejects unsupported redaction modes in read requests", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        redaction: "raw" as "redacted",
      }),
    ).toEqual({ status: 403, error: "REDACTION_NOT_AUTHORIZED" })
    expect(deps.readDomain).not.toHaveBeenCalled()
  })

  it("denies a raw read when the selected account reference is invalid", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("account-1", "identity")

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: Number.NaN,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(deps.resolveRawAccountId).not.toHaveBeenCalled()
  })

  it("returns one raw account only during its explicit short-lived grant", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    const grant = await bridge.unlockRaw("account-2", "identity")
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

  it("clears a raw grant when the access password or selected account is unavailable", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("account-1", "identity")
    deps.hasAccessCredential
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)

    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "ACCESS_PASSWORD_NOT_CONFIGURED" })
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)

    await bridge.unlockRaw("account-1", "identity")
    deps.readRawAccount.mockResolvedValueOnce(null)
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("denies raw access when account-list changes make the selected reference point elsewhere", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("stable-account-a", "identity")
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
      await bridge.unlockRaw("account-2", "identity")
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

  it("does not restore consent after a newer revoke", async () => {
    const { bridge, deps } = fixture()
    let finishUnlockCheck!: (value: boolean) => void
    deps.isUnlocked.mockImplementationOnce(
      () => new Promise((resolve) => (finishUnlockCheck = resolve)),
    )

    const restore = bridge.restore({ enabled: true, scopes: ["accounts"] })
    await vi.waitFor(() => expect(finishUnlockCheck).toBeTypeOf("function"))
    await bridge.configure({ enabled: false })
    finishUnlockCheck(true)
    await restore

    expect(bridge.getState().enabled).toBe(false)
    expect(deps.publish).not.toHaveBeenCalled()
  })

  it("does not install a raw grant when a pending unlock is revoked", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finishRead!: (value: { id: string; apiKey: string }) => void
    deps.readRawAccount.mockImplementationOnce(
      () => new Promise((resolve) => (finishRead = resolve)),
    )

    const unlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(finishRead).toBeTypeOf("function"))
    await bridge.revokeRaw()
    finishRead({ id: "account-1", apiKey: "raw-secret" })

    await expect(unlock).rejects.toThrow("RAW_ACCESS_NOT_AUTHORIZED")
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("keeps a grant revoked when its session save finishes late", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finishSave!: () => void
    deps.saveRawSession.mockImplementationOnce(
      () => new Promise((resolve) => (finishSave = resolve)),
    )

    const unlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(finishSave).toBeTypeOf("function"))
    const revoke = bridge.revokeRaw()
    finishSave()

    await revoke
    await expect(unlock).rejects.toThrow("RAW_ACCESS_NOT_AUTHORIZED")
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("does not keep an unlock active when it is revoked during audit", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finishAudit!: () => void
    deps.audit.mockImplementationOnce(
      () => new Promise((resolve) => (finishAudit = resolve)),
    )

    const unlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
    await bridge.revokeRaw()
    finishAudit()

    await expect(unlock).rejects.toThrow("RAW_ACCESS_NOT_AUTHORIZED")
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("does not retain a raw grant when session persistence fails", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    deps.saveRawSession.mockRejectedValueOnce(new Error("SESSION_WRITE_FAILED"))

    await expect(bridge.unlockRaw("account-1", "identity")).rejects.toThrow(
      "SESSION_WRITE_FAILED",
    )
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("clears a failed older raw grant without restoring it after restart", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let persisted: Record<string, unknown> | undefined
    let failOlderSave!: (error: Error) => void
    let saves = 0
    deps.saveRawSession.mockImplementation(async (value) => {
      saves += 1
      if (saves === 1) {
        persisted = value as unknown as Record<string, unknown>
        await new Promise<void>((_resolve, reject) => {
          failOlderSave = reject
        })
      }
      if (saves === 2) throw new Error("NEWER_SESSION_SAVE_FAILED")
      persisted = value as unknown as Record<string, unknown> | undefined
    })
    deps.clearRawSessionIfMatches.mockImplementation(async (expected) => {
      if (persisted?.rawGrantId === expected.rawGrantId) persisted = undefined
    })

    const olderUnlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(failOlderSave).toBeTypeOf("function"))
    const newerUnlock = bridge.unlockRaw("account-2", "identity")
    failOlderSave(new Error("OLDER_SESSION_SAVE_FAILED"))

    await expect(olderUnlock).rejects.toThrow("OLDER_SESSION_SAVE_FAILED")
    await expect(newerUnlock).rejects.toThrow("NEWER_SESSION_SAVE_FAILED")
    expect(persisted).toBeUndefined()

    const restarted = new DevBridge(deps)
    await restarted.restore({ enabled: true, scopes: ["accounts"] })
    await restarted.restoreRaw(persisted)
    expect(
      await restarted.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("clears an older grant when a newer unlock fails validation", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let persisted: Record<string, unknown> | undefined
    let finishSave!: () => void
    deps.saveRawSession.mockImplementationOnce(async (value) => {
      persisted = value as unknown as Record<string, unknown>
      await new Promise<void>((resolve) => (finishSave = resolve))
    })
    deps.clearRawSessionIfMatches.mockImplementation(async (expected) => {
      if (persisted?.rawGrantId === expected.rawGrantId) persisted = undefined
    })

    const olderUnlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(finishSave).toBeTypeOf("function"))
    deps.hasAccessCredential.mockResolvedValueOnce(false)
    await expect(bridge.unlockRaw("account-2", "identity")).rejects.toThrow(
      "RAW_ACCESS_NOT_AUTHORIZED",
    )
    finishSave()

    await expect(olderUnlock).rejects.toThrow("RAW_ACCESS_NOT_AUTHORIZED")
    expect(persisted).toBeUndefined()

    const restarted = new DevBridge(deps)
    await restarted.restore({ enabled: true, scopes: ["accounts"] })
    await restarted.restoreRaw(persisted)
    expect(
      await restarted.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("clears the failed grant from memory when a newer unlock fails", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let persisted: Record<string, unknown> | undefined
    let finishAudit!: () => void
    deps.saveRawSession.mockImplementationOnce(async (value) => {
      persisted = value as unknown as Record<string, unknown>
    })
    deps.audit.mockImplementationOnce(
      () => new Promise<void>((resolve) => (finishAudit = resolve)),
    )
    deps.clearRawSessionIfMatches.mockImplementation(async (expected) => {
      if (persisted?.rawGrantId === expected.rawGrantId) persisted = undefined
    })

    const olderUnlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
    deps.hasAccessCredential.mockResolvedValueOnce(false)
    await expect(bridge.unlockRaw("account-2", "identity")).rejects.toThrow(
      "RAW_ACCESS_NOT_AUTHORIZED",
    )
    finishAudit()

    await expect(olderUnlock).rejects.toThrow("RAW_ACCESS_NOT_AUTHORIZED")
    expect(persisted).toBeUndefined()
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "RAW_ACCESS_NOT_AUTHORIZED" })
  })

  it("preserves a newer raw grant when cleaning an older failed save", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let persisted: Record<string, unknown> | undefined
    let failOlderSave!: (error: Error) => void
    let olderGrantId: string | undefined
    let finishNewerSave!: () => void
    const newerSaveFinished = new Promise<void>(
      (resolve) => (finishNewerSave = resolve),
    )
    let markOlderCleanupStarted!: () => void
    const olderCleanupStarted = new Promise<void>(
      (resolve) => (markOlderCleanupStarted = resolve),
    )
    let finishOlderCleanup!: () => void
    const olderCleanupRelease = new Promise<void>(
      (resolve) => (finishOlderCleanup = resolve),
    )
    let saves = 0
    deps.saveRawSession.mockImplementation(async (value) => {
      saves += 1
      if (saves === 1) {
        persisted = value as unknown as Record<string, unknown>
        olderGrantId = persisted.rawGrantId as string
        await new Promise<void>((_resolve, reject) => {
          failOlderSave = reject
        })
        return
      }
      persisted = value as unknown as Record<string, unknown> | undefined
      finishNewerSave()
    })
    deps.clearRawSessionIfMatches.mockImplementation(async (expected) => {
      if (expected.rawGrantId === olderGrantId) {
        markOlderCleanupStarted()
        await olderCleanupRelease
      }
      if (persisted?.rawGrantId === expected.rawGrantId) persisted = undefined
    })

    const olderUnlock = bridge.unlockRaw("account-1", "identity")
    await vi.waitFor(() => expect(failOlderSave).toBeTypeOf("function"))
    const newerUnlock = bridge.unlockRaw("account-2", "identity")
    failOlderSave(new Error("OLDER_SESSION_SAVE_FAILED"))
    await olderCleanupStarted
    await newerSaveFinished
    finishOlderCleanup()

    await expect(olderUnlock).rejects.toThrow("OLDER_SESSION_SAVE_FAILED")
    await expect(newerUnlock).resolves.toMatchObject({ accountId: "account-2" })
    expect(persisted).toMatchObject({ accountId: "account-2" })

    const restarted = new DevBridge(deps)
    await restarted.restore({ enabled: true, scopes: ["accounts"] })
    await restarted.restoreRaw(persisted)
    expect(
      await restarted.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 2,
      }),
    ).toMatchObject({ status: 200 })
  })

  it("disables reads immediately when revoke cleanup fails", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    deps.saveRawSession.mockRejectedValueOnce(
      new Error("SESSION_REMOVE_FAILED"),
    )

    await expect(bridge.configure({ enabled: false })).rejects.toThrow(
      "SESSION_REMOVE_FAILED",
    )
    expect(bridge.getState().enabled).toBe(false)
    expect(deps.close).toHaveBeenCalledOnce()
    expect(
      await bridge.read({ scopes: ["accounts"], token: "test-token" }),
    ).toEqual({ status: 403, error: "BRIDGE_DISABLED" })
  })

  it("applies concurrent scope changes to the latest consent", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.configure({ scope: "preferences", allowed: true })
    let finishRemoval!: () => void
    deps.saveRawSession.mockImplementationOnce(
      () => new Promise((resolve) => (finishRemoval = resolve)),
    )

    const removeAccounts = bridge.configure({
      scope: "accounts",
      allowed: false,
    })
    await vi.waitFor(() => expect(finishRemoval).toBeTypeOf("function"))
    await bridge.configure({ scope: "preferences", allowed: false })
    finishRemoval()
    await removeAccounts

    expect(bridge.getState().scopes).toEqual([])
  })

  it("rechecks consent after auditing a completed snapshot read", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finishAudit!: () => void
    deps.audit.mockImplementationOnce(
      () => new Promise((resolve) => (finishAudit = resolve)),
    )

    const read = bridge.read({ scopes: ["accounts"], token: "test-token" })
    await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
    await bridge.configure({ scope: "accounts", allowed: false })
    finishAudit()

    expect(await read).toEqual({ status: 403, error: "CONSENT_CHANGED" })
  })

  it("rechecks raw access after auditing the account read", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("account-1", "identity")
    let finishAudit!: () => void
    deps.audit.mockImplementationOnce(
      () => new Promise((resolve) => (finishAudit = resolve)),
    )

    const read = bridge.read({
      scopes: ["accounts"],
      token: "test-token",
      raw: true,
      accountRef: 1,
    })
    await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
    await bridge.revokeRaw()
    finishAudit()

    expect(await read).toEqual({
      status: 403,
      error: "RAW_ACCESS_NOT_AUTHORIZED",
    })
  })

  it("rechecks snapshot consent after the final token verification", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    let finishTokenCheck!: (value: boolean) => void
    let tokenChecks = 0
    deps.verifyAccessToken.mockImplementation(async () => {
      tokenChecks += 1
      if (tokenChecks === 3)
        return await new Promise((resolve) => (finishTokenCheck = resolve))
      return true
    })

    const read = bridge.read({ scopes: ["accounts"], token: "test-token" })
    await vi.waitFor(() => expect(finishTokenCheck).toBeTypeOf("function"))
    await bridge.configure({ scope: "accounts", allowed: false })
    finishTokenCheck(true)

    expect(await read).toEqual({ status: 403, error: "CONSENT_CHANGED" })
  })

  it("rechecks raw consent after the final token verification", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("account-1", "identity")
    let finishTokenCheck!: (value: boolean) => void
    let tokenChecks = 0
    deps.verifyAccessToken.mockImplementation(async () => {
      tokenChecks += 1
      if (tokenChecks === 3)
        return await new Promise((resolve) => (finishTokenCheck = resolve))
      return true
    })

    const read = bridge.read({
      scopes: ["accounts"],
      token: "test-token",
      raw: true,
      accountRef: 1,
    })
    await vi.waitFor(() => expect(finishTokenCheck).toBeTypeOf("function"))
    await bridge.revokeRaw()
    finishTokenCheck(true)

    expect(await read).toEqual({
      status: 403,
      error: "RAW_ACCESS_NOT_AUTHORIZED",
    })
  })

  it("clears the raw grant when publishing a redaction change fails", async () => {
    const { bridge, deps } = fixture()
    await bridge.configure({ enabled: true })
    await bridge.configure({ scope: "accounts", allowed: true })
    await bridge.unlockRaw("account-1", "identity")
    deps.publish.mockRejectedValueOnce(new Error("HOST_PUBLISH_FAILED"))

    await expect(bridge.configure({ redaction: "masked" })).rejects.toThrow(
      "HOST_PUBLISH_FAILED",
    )
    expect(deps.saveRawSession).toHaveBeenLastCalledWith(undefined)
    expect(
      await bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      }),
    ).toEqual({ status: 403, error: "BRIDGE_DISABLED" })
  })

  it("denies a raw read whose grant expires during the audit", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-12-04T00:00:00.000Z"))
    try {
      const { bridge, deps } = fixture()
      await bridge.configure({ enabled: true })
      await bridge.configure({ scope: "accounts", allowed: true })
      await bridge.unlockRaw("account-1", "identity")
      let finishAudit!: () => void
      deps.audit.mockImplementationOnce(
        () => new Promise((resolve) => (finishAudit = resolve)),
      )

      const read = bridge.read({
        scopes: ["accounts"],
        token: "test-token",
        raw: true,
        accountRef: 1,
      })
      await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
      vi.advanceTimersByTime(5 * 60 * 1000)
      finishAudit()

      expect(await read).toEqual({
        status: 403,
        error: "RAW_ACCESS_NOT_AUTHORIZED",
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
