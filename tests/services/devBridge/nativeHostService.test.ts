import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { assert, beforeEach, describe, expect, it, vi } from "vitest"

import { STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  BRIDGE_OPERATION,
  BRIDGE_SCOPES,
  DEV_BRIDGE_ACCESS_KEY,
  DEV_BRIDGE_ACTION,
  DEV_BRIDGE_GRANT_KEY,
  DEV_BRIDGE_RAW_SESSION_KEY,
  DEV_BRIDGE_REVOCATION_KEY,
  DEV_BRIDGE_SESSION_KEY,
  DEV_BRIDGE_SNAPSHOT_KEY,
  GRANT_DURATION,
  GRANT_KIND,
  type BridgeOperation,
  type BridgeResponse,
  type GrantDuration,
} from "~/services/devBridge/contracts"
import { createDeferred } from "~~/tests/test-utils/deferred"

const mocks = vi.hoisted(() => {
  const port = {
    onMessage: {
      listeners: [] as Array<(message: unknown) => void>,
      addListener(listener: (message: unknown) => void) {
        this.listeners.push(listener)
      },
      removeListener(listener: (message: unknown) => void) {
        this.listeners = this.listeners.filter(
          (candidate) => candidate !== listener,
        )
      },
    },
    onDisconnect: {
      listeners: [] as Array<() => void>,
      addListener(listener: () => void) {
        this.listeners.push(listener)
      },
      removeListener(listener: () => void) {
        this.listeners = this.listeners.filter(
          (candidate) => candidate !== listener,
        )
      },
    },
    postMessage: vi.fn(
      (message: {
        command?: string
        reqId?: string
        publicationId?: string
      }) => {
        queueMicrotask(() => {
          for (const listener of port.onMessage.listeners) {
            if (message.command === "publish" && mocks.holdPublishResponse)
              continue
            if (message.command === "publish")
              listener(
                mocks.publishError
                  ? {
                      command: "hostError",
                      publicationId: message.publicationId,
                      error: mocks.publishError,
                    }
                  : {
                      command: "published",
                      publicationId: message.publicationId,
                      directory: "bridge/live",
                    },
              )
            if (message.command === "revoke") {
              listener({ command: "other" })
              listener({ command: "revoked" })
            }
          }
        })
      },
    ),
    disconnect: vi.fn(),
  }
  return {
    port,
    runtimeMessage: undefined as
      | ((
          message: Record<string, unknown>,
          sender: { id: string },
          sendResponse: (value: BridgeResponse) => void,
        ) => unknown)
      | undefined,
    permissionsRemoved: undefined as
      ((permissions: { permissions?: string[] }) => void) | undefined,
    storageChanged: undefined as
      | ((
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          area: string,
        ) => void)
      | undefined,
    localValues: {} as Record<string, unknown>,
    sessionValues: {} as Record<string, unknown>,
    unlocked: false,
    permission: true,
    publishError: undefined as string | undefined,
    holdPublishResponse: false,
    sessionWriteResult: true,
    getLocalStorageValues: vi.fn(async () => mocks.localValues),
    getSessionStorageValues: vi.fn(
      async (_key?: string | string[]) => mocks.sessionValues,
    ),
    setLocalStorage: vi.fn(async (values) =>
      Object.assign(mocks.localValues, values),
    ),
    removeLocalStorage: vi.fn(
      async (key: string) => delete mocks.localValues[key],
    ),
    setSessionStorageValues: vi.fn(async (values) => {
      if (mocks.sessionWriteResult) Object.assign(mocks.sessionValues, values)
      return mocks.sessionWriteResult
    }),
    removeSessionStorageValues: vi.fn(
      async (key: string) => delete mocks.sessionValues[key],
    ),
    containsPermissions: vi.fn(async () => mocks.permission),
    onRuntimeMessage: vi.fn((listener) => {
      mocks.runtimeMessage = listener
    }),
    onPermissionsRemoved: vi.fn((listener) => {
      mocks.permissionsRemoved = listener
      return () => {}
    }),
    onStorageChanged: vi.fn((listener) => {
      mocks.storageChanged = listener
      return () => {}
    }),
    connectNativeHost: vi.fn<() => typeof port | undefined>(() => port),
    isDevUnlocked: vi.fn(() => mocks.unlocked),
    ensureDevBridgeInstallationId: vi.fn(
      async () => "a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6",
    ),
    readBridgeDomain: vi.fn(async (scope: string): Promise<unknown> => ({
      scope,
    })),
    readGrantIdentity: vi.fn(async () => "fixture-binding"),
    readRawBridgeAccount: vi.fn(async () => ({ id: "account-1" })),
    resolveRawBridgeAccountId: vi.fn(async () => "account-1"),
    readRawBridgeAccounts: vi.fn(async () => [
      { ref: 1, accountId: "account-1" },
    ]),
    appendLogHistory: vi.fn(async (_entry: unknown) => {}),
  }
})

const nativeHostFile = fileURLToPath(
  new URL("../../../scripts/dev-bridge/native-host.mjs", import.meta.url),
)

vi.mock("~/utils/browser/permissions", () => ({
  containsPermissions: mocks.containsPermissions,
  onPermissionsRemoved: mocks.onPermissionsRemoved,
}))

vi.mock("~/utils/browser/runtime", () => ({
  connectNativeHost: mocks.connectNativeHost,
  getRuntimeId: () => "test-extension-id",
  getRuntimeLastErrorMessage: () => undefined,
  onRuntimeMessage: mocks.onRuntimeMessage,
}))

vi.mock("~/utils/browser/storage", () => ({
  getLocalStorageValues: mocks.getLocalStorageValues,
  getSessionStorageValues: mocks.getSessionStorageValues,
  onStorageChanged: mocks.onStorageChanged,
  removeLocalStorage: mocks.removeLocalStorage,
  removeSessionStorageValues: mocks.removeSessionStorageValues,
  setLocalStorage: mocks.setLocalStorage,
  setSessionStorageValues: mocks.setSessionStorageValues,
}))

vi.mock("~/utils/core/devMode", () => ({ isDevUnlocked: mocks.isDevUnlocked }))

vi.mock("~/services/devBridge/data", () => ({
  ensureDevBridgeInstallationId: mocks.ensureDevBridgeInstallationId,
  readBridgeDomain: mocks.readBridgeDomain,
  readGrantIdentity: mocks.readGrantIdentity,
  readRawBridgeAccount: mocks.readRawBridgeAccount,
  resolveRawBridgeAccountId: mocks.resolveRawBridgeAccountId,
  readRawBridgeAccounts: mocks.readRawBridgeAccounts,
  readRawBridgeSelection: async () => ({
    accounts: await mocks.readRawBridgeAccounts(),
    selectionIdentity: "fixture-binding",
  }),
}))

vi.mock("~/services/logging/logHistory", () => ({
  appendLogHistory: mocks.appendLogHistory,
}))

describe("native bridge background service", () => {
  let service: typeof import("~/services/devBridge/nativeHost")

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
    mocks.readBridgeDomain.mockReset()
    mocks.port.onMessage.listeners = []
    mocks.port.onDisconnect.listeners = []
    mocks.port.postMessage.mockClear()
    mocks.port.postMessage.mockImplementation((message) => {
      queueMicrotask(() => {
        for (const listener of mocks.port.onMessage.listeners) {
          if (message.command === "publish" && mocks.holdPublishResponse)
            continue
          if (message.command === "publish")
            listener(
              mocks.publishError
                ? {
                    command: "hostError",
                    publicationId: message.publicationId,
                    error: mocks.publishError,
                  }
                : {
                    command: "published",
                    publicationId: message.publicationId,
                    directory: "bridge/live",
                  },
            )
          if (message.command === "revoke") {
            listener({ command: "other" })
            listener({ command: "revoked" })
          }
        }
      })
    })
    mocks.port.disconnect.mockClear()
    mocks.localValues = {}
    mocks.sessionValues = {}
    mocks.getSessionStorageValues.mockImplementation(
      async () => mocks.sessionValues,
    )
    mocks.unlocked = false
    mocks.permission = true
    mocks.publishError = undefined
    mocks.holdPublishResponse = false
    mocks.sessionWriteResult = true
    service = await import("~/services/devBridge/nativeHost")
  })

  async function setup() {
    await service.setupDevBridge()
    if (!mocks.runtimeMessage)
      throw new Error("runtime listener not registered")
  }

  async function send(message: Record<string, unknown>, timeout?: number) {
    const listener = mocks.runtimeMessage
    if (!listener) throw new Error("runtime listener not registered")
    let response: BridgeResponse | undefined
    listener(message, { id: "test-extension-id" }, (value) => {
      response = value
    })
    await vi.waitFor(() => expect(response).toBeDefined(), timeout)
    assert.isDefined(response)
    return response
  }

  // Keep this request pending while another publication takes its place.
  function startAccountScopeChange() {
    return new Promise<BridgeResponse>((resolve) => {
      mocks.runtimeMessage?.(
        {
          action: "devBridge",
          operation: BRIDGE_OPERATION.Scope,
          scope: "accounts",
          allowed: true,
        },
        { id: "test-extension-id" },
        resolve,
      )
    })
  }

  function publishCount() {
    return mocks.port.postMessage.mock.calls.filter(
      ([message]) => message.command === "publish",
    ).length
  }

  function emitHostMessage(message: unknown) {
    for (const listener of mocks.port.onMessage.listeners) listener(message)
  }

  const password = "synthetic-bridge-password"
  const action = (operation: BridgeOperation, values = {}) =>
    send({ action: DEV_BRIDGE_ACTION, operation, ...values })

  async function grantAll(duration: GrantDuration = GRANT_DURATION.Permanent) {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await action(BRIDGE_OPERATION.GrantDomains, {
      scopes: BRIDGE_SCOPES,
      duration,
    })
    return action(BRIDGE_OPERATION.UnlockRaw, {
      allAccounts: true,
      duration,
      selectionIdentity: "fixture-binding",
    })
  }

  async function restartBrowser() {
    vi.resetModules()
    mocks.port.onMessage.listeners = []
    mocks.port.onDisconnect.listeners = []
    mocks.sessionValues = {}
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    return action(BRIDGE_OPERATION.State)
  }

  it("encrypts all selected domains with the same stored key and clears them together", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    // Browser storage returns a snapshot, never a reference to subsequent writes.
    mocks.getSessionStorageValues.mockImplementation(async () => ({
      ...mocks.sessionValues,
    }))
    const all = await action(BRIDGE_OPERATION.Scope, {
      all: true,
      allowed: true,
    })
    expect(all.state?.scopes).toEqual(BRIDGE_SCOPES)
    for (const scope of BRIDGE_SCOPES)
      expect(await readPublishedSnapshot(scope)).toEqual({ scope })
    expect(
      (await action(BRIDGE_OPERATION.Scope, { all: true, allowed: false }))
        .state?.scopes,
    ).toEqual([])
  })

  it("fails domain renewal and clears stale consent when the identity changed", async () => {
    await grantAll()
    mocks.readGrantIdentity.mockResolvedValueOnce("replacement")
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Hour,
        scopes: ["runtime"],
      }),
    ).toMatchObject({
      success: false,
      error: "CONSENT_CHANGED",
      state: { enabled: false, grantEndReason: "invalidated" },
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
  })

  it.each([BRIDGE_OPERATION.Revoke, BRIDGE_OPERATION.RevokeRaw])(
    "retires durable authority before recording %s in session storage",
    async (operation) => {
      await grantAll()
      let atSessionWrite: Record<string, unknown> | undefined
      const save = mocks.setSessionStorageValues.getMockImplementation()!
      mocks.setSessionStorageValues.mockImplementation(async (values) => {
        if (Object.hasOwn(values, DEV_BRIDGE_SESSION_KEY))
          atSessionWrite = { ...mocks.localValues }
        return save(values)
      })
      try {
        expect(await action(operation)).toMatchObject({ success: true })
      } finally {
        mocks.setSessionStorageValues.mockImplementation(save)
      }
      assert.isDefined(atSessionWrite)
      mocks.localValues = atSessionWrite
      const restored = await restartBrowser()
      expect(restored.rawAccess).toBeUndefined()
      if (operation === BRIDGE_OPERATION.Revoke)
        expect(restored.state?.enabled).toBe(false)
      else
        expect(restored.state).toMatchObject({
          enabled: true,
          scopes: BRIDGE_SCOPES,
          persistent: { expiresAt: null },
        })
    },
  )

  it.each(["session", "identity"])(
    "cancels startup when a saved grant is removed during the %s read",
    async (stage) => {
      await grantAll()
      const previous = publishCount()
      const captured = { ...mocks.localValues }
      mocks.getLocalStorageValues.mockResolvedValueOnce(captured)
      const remove = () => {
        delete mocks.localValues[DEV_BRIDGE_GRANT_KEY]
        mocks.storageChanged?.(
          {
            [DEV_BRIDGE_GRANT_KEY]: {
              oldValue: captured[DEV_BRIDGE_GRANT_KEY],
            },
          },
          "local",
        )
      }
      if (stage === "session")
        mocks.getSessionStorageValues.mockImplementationOnce(async () => {
          remove()
          return {}
        })
      else
        mocks.readGrantIdentity.mockImplementationOnce(async () => {
          remove()
          return "fixture-binding"
        })
      expect((await restartBrowser()).state?.enabled).toBe(false)
      expect(publishCount()).toBe(previous)
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    },
  )

  it("waits for a pending live enable when State is requested during the session write", async () => {
    mocks.unlocked = true
    await setup()
    mocks.holdPublishResponse = true
    let refresh!: Promise<BridgeResponse>
    mocks.setSessionStorageValues.mockImplementationOnce(async (values) => {
      Object.assign(mocks.sessionValues, values)
      refresh = action(BRIDGE_OPERATION.State)
      return true
    })
    const enable = action(BRIDGE_OPERATION.Enable, { enabled: true })
    await vi.waitFor(() => expect(publishCount()).toBe(1))
    const last = mocks.port.postMessage.mock.calls.at(-1)![0]
    emitHostMessage({
      command: "published",
      publicationId: last.publicationId,
      directory: "bridge/live",
    })
    expect(await enable).toMatchObject({ success: true })
    expect(await refresh).toMatchObject({
      hostConnected: true,
      directory: "bridge/live",
    })
  })

  it.each([BRIDGE_OPERATION.RevokeRaw, BRIDGE_OPERATION.GrantDomains])(
    "keeps %s durable if an overlapping identity check fails during its audit",
    async (operation) => {
      await grantAll()
      const count = publishCount()
      const paused = createDeferred<void>()
      const started = createDeferred<void>()
      mocks.appendLogHistory.mockImplementationOnce(async () => {
        started.resolve()
        await paused.promise
      })
      const first = action(operation, {
        duration: GRANT_DURATION.Hour,
        scopes: ["runtime"],
      })
      await started.promise
      mocks.readGrantIdentity.mockRejectedValueOnce(
        new Error("storage offline"),
      )
      const failed = await action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Day,
        scopes: ["accounts"],
      })
      paused.resolve()
      expect(failed).toMatchObject({
        success: false,
        error: "GRANT_IDENTITY_UNAVAILABLE",
      })
      const applied = await first
      expect(applied.success).toBe(true)
      expect(publishCount()).toBe(count + 1)
      const restored = await restartBrowser()
      if (operation === BRIDGE_OPERATION.RevokeRaw) {
        expect(restored.rawAccess).toBeUndefined()
        expect(restored.state?.scopes).toEqual(BRIDGE_SCOPES)
      } else {
        expect(restored.state?.scopes).toEqual(["runtime"])
        expect(restored.state?.persistent?.expiresAt).toEqual(
          expect.any(Number),
        )
        expect(restored.state?.persistent).toEqual(applied.state?.persistent)
      }
    },
  )

  it("reports a retryable publication failure while preserving the saved grant", async () => {
    await grantAll()
    const count = publishCount()
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("unavailable"))
    expect(await action(BRIDGE_OPERATION.RevokeRaw)).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
      state: { enabled: true },
    })
    expect(publishCount()).toBe(count)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toMatchObject({
      scopes: BRIDGE_SCOPES,
    })
    expect((await restartBrowser()).rawAccess).toBeUndefined()
    expect(publishCount()).toBe(count + 1)
  })

  it("finishes startup raw revocation against the saved grant before acknowledging it", async () => {
    await grantAll()
    const pending = createDeferred<Record<string, unknown>>()
    const reading = createDeferred<void>()
    mocks.getSessionStorageValues.mockImplementationOnce(() => {
      reading.resolve()
      return pending.promise
    })
    const startup = restartBrowser()
    await reading.promise
    const revoke = action(BRIDGE_OPERATION.RevokeRaw)
    await new Promise((resolve) => setTimeout(resolve, 0))
    pending.resolve({})
    await startup
    expect((await revoke).success).toBe(true)
    const restored = await restartBrowser()
    expect(restored.rawAccess).toBeUndefined()
    expect(restored.state?.scopes).toEqual(BRIDGE_SCOPES)
  })

  it("recovers a temporary startup identity failure on State without extending the deadline", async () => {
    const { state } = await grantAll(GRANT_DURATION.Hour)
    const count = publishCount()
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("offline"))
    const recovered = await restartBrowser()
    expect(recovered.state?.persistent).toEqual(state?.persistent)
    expect(recovered.rawAccess).toMatchObject({ accountIds: ["account-1"] })
    expect(publishCount()).toBe(count + 1)
  })

  it("does not acknowledge raw revocation while startup identity reads keep failing", async () => {
    await grantAll()
    mocks.readGrantIdentity
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("offline"))
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    expect(await action(BRIDGE_OPERATION.RevokeRaw)).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
    })
    expect((await action(BRIDGE_OPERATION.RevokeRaw)).success).toBe(true)
    expect((await restartBrowser()).rawAccess).toBeUndefined()
  })

  it("retries startup publication after the second identity read recovers", async () => {
    await grantAll()
    const count = publishCount()
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    const recovered = await restartBrowser()
    expect(recovered).toMatchObject({
      success: true,
      hostConnected: true,
      rawAccess: { accountIds: ["account-1"] },
    })
    expect(publishCount()).toBe(count + 1)
  })

  it.each([true, false])(
    "retries the saved reduced grant after startup publication fails, raw expired = %s",
    async (rawExpired) => {
      const original = await grantAll(GRANT_DURATION.Hour)
      const grant = mocks.localValues[DEV_BRIDGE_GRANT_KEY] as {
        expiresAt: number
        raw: { expiresAt: number }
      }
      if (rawExpired) grant.raw.expiresAt = Date.now() - 1
      else grant.expiresAt = Date.now() - 1
      const count = publishCount()
      mocks.readGrantIdentity
        .mockResolvedValueOnce("fixture-binding")
        .mockRejectedValueOnce(new Error("offline"))
      // A real local write also emits a storage change during startup.
      mocks.setLocalStorage.mockImplementationOnce(async (values) => {
        Object.assign(mocks.localValues, values)
        mocks.storageChanged?.(
          {
            [DEV_BRIDGE_GRANT_KEY]: {
              oldValue: grant,
              newValue: values[DEV_BRIDGE_GRANT_KEY],
            },
          },
          "local",
        )
        return values
      })
      const recovered = await restartBrowser()
      expect(recovered).toMatchObject({
        success: true,
        hostConnected: true,
        state: {
          expiredAccess: rawExpired ? GRANT_KIND.Raw : GRANT_KIND.Domains,
        },
      })
      expect(recovered.state?.persistent).toEqual(
        rawExpired ? original.state?.persistent : undefined,
      )
      expect(recovered.rawAccess).toEqual(
        rawExpired
          ? undefined
          : original.rawAccess && {
              accountIds: ["account-1"],
              rawGrantId: original.rawAccess.rawGrantId,
              expiresAt: original.rawAccess.expiresAt,
              session: original.rawAccess.session,
            },
      )
      expect(publishCount()).toBe(count + 1)
      const restored = await restartBrowser()
      expect(restored.state?.persistent).toEqual(recovered.state?.persistent)
      expect(restored.rawAccess).toEqual(recovered.rawAccess)
    },
  )

  it("retries permanent domains without reviving five-minute raw access on worker wake", async () => {
    await grantAll()
    const raw = await action(BRIDGE_OPERATION.UnlockRaw, {
      selectionIdentity: "fixture-binding",
      duration: GRANT_DURATION.FiveMinutes,
      accountId: "account-1",
    })
    const deadline = raw.rawAccess?.expiresAt
    if (typeof deadline !== "number") throw new Error("Missing raw deadline")
    const clock = vi.spyOn(Date, "now").mockReturnValue(deadline + 1)
    try {
      const count = publishCount()
      mocks.readGrantIdentity
        .mockResolvedValueOnce("fixture-binding")
        .mockRejectedValueOnce(new Error("offline"))
      vi.resetModules()
      service = await import("~/services/devBridge/nativeHost")
      await setup()
      expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).not.toHaveProperty(
        "sessionRaw",
      )
      const recovered = await action(BRIDGE_OPERATION.State)
      expect(recovered).toMatchObject({
        success: true,
        hostConnected: true,
        state: {
          scopes: BRIDGE_SCOPES,
          persistent: { expiresAt: null },
          expiredAccess: GRANT_KIND.Raw,
        },
      })
      expect(recovered.rawAccess).toBeUndefined()
      expect(publishCount()).toBe(count + 1)
    } finally {
      clock.mockRestore()
    }
  })

  it("retries the reduced grant after a late storage notification during disconnect", async () => {
    const original = await grantAll(GRANT_DURATION.Hour)
    const grant = mocks.localValues[DEV_BRIDGE_GRANT_KEY] as {
      raw: { expiresAt: number }
    }
    grant.raw.expiresAt = Date.now() - 1
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    const remove = mocks.removeSessionStorageValues.getMockImplementation()!
    mocks.removeSessionStorageValues
      .mockImplementationOnce(remove)
      .mockImplementationOnce(async (key) => {
        expect(key).toBe(DEV_BRIDGE_SNAPSHOT_KEY)
        mocks.storageChanged?.(
          {
            [DEV_BRIDGE_GRANT_KEY]: {
              oldValue: grant,
              newValue: mocks.localValues[DEV_BRIDGE_GRANT_KEY],
            },
          },
          "local",
        )
        return remove(key)
      })
    const recovered = await restartBrowser()
    expect(recovered.hostConnected).toBe(true)
    expect(recovered.state?.persistent).toEqual(original.state?.persistent)
    expect(recovered.rawAccess).toBeUndefined()
  })

  it("cleans up once when startup partial expiry fails with a host error", async () => {
    await grantAll()
    const grant = mocks.localValues[DEV_BRIDGE_GRANT_KEY] as {
      raw: { expiresAt: number }
    }
    grant.raw.expiresAt = Date.now() - 1
    mocks.publishError = "HOST_START_FAILED"
    mocks.port.disconnect.mockClear()
    await expect(restartBrowser()).rejects.toThrow("HOST_START_FAILED")
    expect(mocks.port.disconnect).toHaveBeenCalledTimes(1)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    expect((await action(BRIDGE_OPERATION.State)).state?.enabled).toBe(false)
  })

  it("retries permanent raw revocation when startup snapshot cleanup rejects", async () => {
    await grantAll()
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    mocks.removeSessionStorageValues.mockImplementationOnce(async (key) => {
      expect(key).toBe(DEV_BRIDGE_SNAPSHOT_KEY)
      throw new Error("key cleanup failed")
    })
    await expect(restartBrowser()).rejects.toThrow("key cleanup failed")
    expect((await action(BRIDGE_OPERATION.RevokeRaw)).success).toBe(true)
    const restored = await restartBrowser()
    expect(restored.rawAccess).toBeUndefined()
    expect(restored.state?.scopes).toEqual(BRIDGE_SCOPES)
  })

  it.each([GRANT_DURATION.Permanent, GRANT_DURATION.FiveMinutes])(
    "does not authorize a failed raw unlock in memory or after restart for %s",
    async (duration) => {
      await grantAll()
      await action(BRIDGE_OPERATION.RevokeRaw)
      mocks.readGrantIdentity
        .mockResolvedValueOnce("fixture-binding")
        .mockRejectedValueOnce(new Error("offline"))
      expect(
        await action(BRIDGE_OPERATION.UnlockRaw, {
          selectionIdentity: "fixture-binding",
          duration,
          allAccounts: true,
        }),
      ).toMatchObject({ success: false, error: "GRANT_IDENTITY_UNAVAILABLE" })
      expect((await action(BRIDGE_OPERATION.State)).rawAccess).toBeUndefined()
      expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).not.toHaveProperty(
        "sessionRaw",
      )
      const restored = await restartBrowser()
      expect(restored.rawAccess).toBeUndefined()
      expect(restored.state?.scopes).toEqual(BRIDGE_SCOPES)
    },
  )

  const redact = () =>
    action(BRIDGE_OPERATION.Redaction, { redaction: "masked" })
  const rawSelection = {
    accountId: "account-1",
    selectionIdentity: "fixture-binding",
    duration: GRANT_DURATION.Permanent,
  }
  const authorizeRaw = () => action(BRIDGE_OPERATION.UnlockRaw, rawSelection)

  it("reports a superseded raw revoke while the other tab retains raw access", async () => {
    await grantAll()
    mocks.containsPermissions.mockImplementationOnce(async () => {
      await redact()
      return true
    })
    expect(await action(BRIDGE_OPERATION.RevokeRaw)).toMatchObject({
      success: false,
      error: "CONSENT_CHANGED",
      state: { rawEnabled: true, redaction: "masked" },
    })
    expect((await restartBrowser()).rawAccess).toMatchObject({
      accountIds: ["account-1"],
    })
  })

  it("rejects a superseded raw unlock while reading the selected account", async () => {
    await grantAll()
    await action(BRIDGE_OPERATION.RevokeRaw)
    mocks.readRawBridgeAccount.mockImplementationOnce(async () => {
      await redact()
      return { id: "account-1" }
    })
    expect(await authorizeRaw()).toMatchObject({
      success: false,
      error: "CONSENT_CHANGED",
      state: { enabled: true, redaction: "masked" },
    })
    expect((await restartBrowser()).rawAccess).toBeUndefined()
  })

  it.each([true, false])(
    "waits for carried raw consent to be saved and published, revoke = %s",
    async (revoke) => {
      await grantAll()
      if (!revoke) await action(BRIDGE_OPERATION.RevokeRaw)
      const audit = createDeferred<void>()
      const releaseAudit = createDeferred<void>()
      const saving = createDeferred<void>()
      const releaseSave = createDeferred<void>()
      mocks.appendLogHistory.mockImplementationOnce(async () => {
        audit.resolve()
        await releaseAudit.promise
      })
      mocks.setLocalStorage.mockImplementationOnce(async (values) => {
        saving.resolve()
        await releaseSave.promise
        return Object.assign(mocks.localValues, values)
      })
      mocks.holdPublishResponse = true
      const before = publishCount()
      const respond = vi.fn()
      mocks.runtimeMessage?.(
        {
          action: "devBridge",
          ...(revoke
            ? { operation: BRIDGE_OPERATION.RevokeRaw }
            : { operation: BRIDGE_OPERATION.UnlockRaw, ...rawSelection }),
        },
        { id: "test-extension-id" },
        respond,
      )
      await audit.promise
      const replacement = redact()
      const publishing = () =>
        vi.waitFor(() => expect(publishCount()).toBe(before + 1))
      // Revocation saves first. New access waits for host confirmation first.
      if (revoke) await saving.promise
      else await publishing()
      releaseAudit.resolve()
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(respond).not.toHaveBeenCalled()
      const acknowledge = () =>
        emitHostMessage({
          command: "published",
          publicationId:
            mocks.port.postMessage.mock.calls.at(-1)![0].publicationId,
          directory: "bridge/live",
        })
      if (revoke) {
        releaseSave.resolve()
        await publishing()
        expect(respond).not.toHaveBeenCalled()
        acknowledge()
      } else {
        acknowledge()
        await saving.promise
        expect(respond).not.toHaveBeenCalled()
        releaseSave.resolve()
      }
      expect((await replacement).success).toBe(true)
      await vi.waitFor(() =>
        expect(respond).toHaveBeenCalledWith(
          expect.objectContaining({ success: true }),
        ),
      )
      mocks.holdPublishResponse = false
      const restored = await restartBrowser()
      if (revoke) expect(restored.rawAccess).toBeUndefined()
      else expect(restored.rawAccess).toMatchObject({ accountId: "account-1" })
    },
  )

  it("rejects a superseded raw unlock if a different raw decision wins", async () => {
    await grantAll()
    mocks.appendLogHistory.mockImplementationOnce(async () => {
      expect((await action(BRIDGE_OPERATION.RevokeRaw)).success).toBe(true)
    })
    expect(await authorizeRaw()).toMatchObject({
      success: false,
      error: "CONSENT_CHANGED",
    })
    expect((await restartBrowser()).rawAccess).toBeUndefined()
  })

  it("preserves the previously authorized target after a failed raw replacement", async () => {
    await grantAll()
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    expect(await authorizeRaw()).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
    })
    expect((await restartBrowser()).rawAccess).toMatchObject({
      accountIds: ["account-1"],
    })
  })

  it("expires at the previous Hour deadline after a failed raw replacement", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
    try {
      await grantAll(GRANT_DURATION.Hour)
      await action(BRIDGE_OPERATION.Scope, { all: true, allowed: false })
      const previous = (await action(BRIDGE_OPERATION.State)).rawAccess
      const deadline = previous?.expiresAt
      if (typeof deadline !== "number") throw new Error("Missing hour deadline")
      await vi.advanceTimersByTimeAsync(60000)
      const count = publishCount()
      mocks.readGrantIdentity
        .mockResolvedValueOnce("fixture-binding")
        .mockRejectedValueOnce(new Error("offline"))
      expect(await authorizeRaw()).toMatchObject({
        success: false,
        error: "GRANT_IDENTITY_UNAVAILABLE",
      })
      expect(publishCount()).toBe(count)
      await vi.advanceTimersByTimeAsync(deadline - Date.now() - 1)
      expect(mocks.port.disconnect).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(1)
      expect(mocks.port.disconnect).toHaveBeenCalledOnce()
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    } finally {
      vi.useRealTimers()
    }
  })

  it("keeps the prior deadline after a failed snapshot extension", async () => {
    const original = await grantAll(GRANT_DURATION.Hour)
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    const result = await action(BRIDGE_OPERATION.GrantDomains, {
      duration: GRANT_DURATION.Permanent,
      scopes: BRIDGE_SCOPES,
    })
    expect(result).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
      state: { persistent: original.state?.persistent },
    })
    const restored = await restartBrowser()
    expect(restored.state?.persistent).toEqual(original.state?.persistent)
    expect(restored.rawAccess).toEqual(
      original.rawAccess && {
        rawGrantId: original.rawAccess.rawGrantId,
        accountIds: ["account-1"],
        expiresAt: original.rawAccess.expiresAt,
        session: original.rawAccess.session,
      },
    )
  })

  it("keeps interrupted snapshot consent session-only until the host confirms", async () => {
    await grantAll(GRANT_DURATION.Session)
    const count = publishCount()
    mocks.holdPublishResponse = true
    const pending = action(BRIDGE_OPERATION.GrantDomains, {
      duration: GRANT_DURATION.Permanent,
      scopes: BRIDGE_SCOPES,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(count + 1))
    const beforeAck = structuredClone(mocks.localValues)
    const message = mocks.port.postMessage.mock.calls.at(-1)![0]
    emitHostMessage({
      command: "published",
      publicationId: message.publicationId,
      directory: "bridge/live",
    })
    expect((await pending).success).toBe(true)
    mocks.holdPublishResponse = false
    mocks.localValues = beforeAck
    expect((await restartBrowser()).state?.enabled).toBe(false)
  })

  it.each(["permission", "audit"])(
    "joins simultaneous raw revokes during %s before reporting durable success",
    async (stage) => {
      await grantAll()
      const started = createDeferred<void>()
      const resume = createDeferred<void>()
      const pause = async () => {
        started.resolve()
        await resume.promise
      }
      if (stage === "audit")
        mocks.appendLogHistory.mockImplementationOnce(pause)
      else
        mocks.containsPermissions.mockImplementationOnce(async () => {
          await pause()
          return true
        })
      const first = action(BRIDGE_OPERATION.RevokeRaw)
      await started.promise
      const respond = vi.fn()
      mocks.runtimeMessage?.(
        { action: "devBridge", operation: BRIDGE_OPERATION.RevokeRaw },
        { id: "test-extension-id" },
        respond,
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
      const premature = respond.mock.calls.length
      resume.resolve()
      expect((await first).success).toBe(true)
      await vi.waitFor(() =>
        expect(respond).toHaveBeenCalledWith(
          expect.objectContaining({ success: true }),
        ),
      )
      expect(premature).toBe(0)
      expect((await restartBrowser()).rawAccess).toBeUndefined()
    },
  )

  it("can retry an unresolved removal when cleanup and a second storage read fail", async () => {
    const original = await grantAll(GRANT_DURATION.Hour)
    const oldValue = mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    mocks.getLocalStorageValues
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new Error("still offline"))
    mocks.removeSessionStorageValues.mockRejectedValueOnce(
      new Error("cleanup unavailable"),
    )
    mocks.storageChanged?.({ [DEV_BRIDGE_GRANT_KEY]: { oldValue } }, "local")
    await vi.waitFor(() => expect(mocks.port.disconnect).toHaveBeenCalledOnce())
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toEqual(oldValue)
    const recovered = await action(BRIDGE_OPERATION.State)
    expect(recovered).toMatchObject({
      hostConnected: true,
      state: { persistent: original.state?.persistent },
      rawAccess: original.rawAccess && {
        accountIds: ["account-1"],
        expiresAt: original.rawAccess.expiresAt,
        session: original.rawAccess.session,
      },
    })
  })

  it("restores session-only domains after a failed snapshot promotion", async () => {
    await grantAll(GRANT_DURATION.Session)
    await action(BRIDGE_OPERATION.RevokeRaw)
    mocks.readGrantIdentity
      .mockResolvedValueOnce("fixture-binding")
      .mockRejectedValueOnce(new Error("offline"))
    const result = await action(BRIDGE_OPERATION.GrantDomains, {
      duration: GRANT_DURATION.Hour,
      scopes: ["runtime"],
    })
    expect(result).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
      state: { scopes: BRIDGE_SCOPES },
    })
    expect(result.state?.persistent).toBeUndefined()
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    expect((await restartBrowser()).state?.enabled).toBe(false)
  })

  it("fails closed when a local deletion cannot be verified", async () => {
    await grantAll()
    const oldValue = mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    delete mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    mocks.getLocalStorageValues.mockRejectedValueOnce(new Error("offline"))
    mocks.storageChanged?.({ [DEV_BRIDGE_GRANT_KEY]: { oldValue } }, "local")
    await vi.waitFor(() => expect(mocks.port.disconnect).toHaveBeenCalled())
    expect((await action(BRIDGE_OPERATION.State)).state?.enabled).toBe(false)
  })

  it("never stores unpublished raw authority for restart", async () => {
    await grantAll()
    await action(BRIDGE_OPERATION.RevokeRaw)
    const count = publishCount()
    mocks.holdPublishResponse = true
    const unlock = authorizeRaw()
    await vi.waitFor(() => expect(publishCount()).toBe(count + 1))
    const publication = mocks.port.postMessage.mock.calls.at(-1)![0]
    const interrupted = structuredClone(mocks.localValues)
    emitHostMessage({
      command: "read",
      reqId: "unconfirmed",
      scopes: ["accounts"],
      token: password,
      raw: true,
      accountRef: 1,
    })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ reqId: "unconfirmed", status: 403 }),
      ),
    )
    emitHostMessage({
      command: "published",
      publicationId: publication.publicationId,
      directory: "bridge/live",
    })
    expect((await unlock).success).toBe(true)
    mocks.holdPublishResponse = false
    mocks.localValues = interrupted
    const restored = await restartBrowser()
    expect(restored.rawAccess).toBeUndefined()
    expect(restored.state?.scopes).toEqual(BRIDGE_SCOPES)
  })

  it.each([false, true])(
    "ignores an older deletion while replacement durable consent is queued, re-read fails = %s",
    async (failRead) => {
      await grantAll()
      await action(BRIDGE_OPERATION.RevokeRaw)
      const oldValue = mocks.localValues[DEV_BRIDGE_GRANT_KEY]
      const removing = createDeferred<void>()
      const finish = createDeferred<void>()
      mocks.removeLocalStorage.mockImplementationOnce(async (key) => {
        removing.resolve()
        await finish.promise
        delete mocks.localValues[key]
        if (failRead)
          mocks.getLocalStorageValues.mockRejectedValueOnce(
            new Error("offline"),
          )
        mocks.storageChanged?.({ [key]: { oldValue } }, "local")
        return true
      })
      const cleared = action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Session,
        scopes: ["accounts"],
      })
      await removing.promise
      const replacement = action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Hour,
        scopes: ["runtime"],
      })
      await vi.waitFor(async () =>
        expect((await action(BRIDGE_OPERATION.State)).state?.scopes).toEqual([
          "runtime",
        ]),
      )
      finish.resolve()
      await cleared
      const applied = await replacement
      expect(applied).toMatchObject({ success: true, state: { enabled: true } })
      if (failRead) {
        await vi.waitFor(() => expect(mocks.port.disconnect).toHaveBeenCalled())
        expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
          hostConnected: true,
          state: { persistent: applied.state?.persistent },
        })
      }
      expect((await restartBrowser()).state?.scopes).toEqual(["runtime"])
    },
  )

  it("reports a superseded duration while its replacement is still saving", async () => {
    await grantAll()
    const audit = createDeferred<void>()
    const saving = createDeferred<void>()
    const resume = createDeferred<void>()
    mocks.appendLogHistory.mockImplementationOnce(async () => {
      audit.resolve()
      await saving.promise
    })
    mocks.setLocalStorage.mockImplementationOnce(async (values) => {
      saving.resolve()
      await resume.promise
      return Object.assign(mocks.localValues, values)
    })
    const duration = action(BRIDGE_OPERATION.GrantDomains, {
      duration: GRANT_DURATION.Hour,
      scopes: ["runtime"],
    })
    await audit.promise
    const replacement = action(BRIDGE_OPERATION.Redaction, {
      redaction: "masked",
    })
    try {
      expect(await duration).toMatchObject({
        success: false,
        error: "CONSENT_CHANGED",
      })
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toMatchObject({
        expiresAt: null,
      })
    } finally {
      resume.resolve()
    }
    expect((await replacement).success).toBe(true)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toMatchObject({
      expiresAt: expect.any(Number),
    })
  })

  it("can still refresh settings if the retry encounters a host error", async () => {
    await grantAll()
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("offline"))
    mocks.publishError = "HOST_START_FAILED"
    expect((await restartBrowser()).success).toBe(false)
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      success: true,
      state: { enabled: false },
    })
  })

  it("does not retry a removed grant after a failed startup lookup", async () => {
    await grantAll()
    const count = publishCount()
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("offline"))
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    delete mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    mocks.storageChanged?.(
      { [DEV_BRIDGE_GRANT_KEY]: { oldValue: {} } },
      "local",
    )
    expect((await action(BRIDGE_OPERATION.State)).state?.enabled).toBe(false)
    expect(publishCount()).toBe(count)
  })

  it("waits for an expiring port to disconnect before a new enable publishes", async () => {
    await grantAll(GRANT_DURATION.Hour)
    mocks.port.postMessage.mockImplementationOnce(() => {})
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 3600001)
    const count = publishCount()
    try {
      const expire = action(BRIDGE_OPERATION.State)
      await vi.waitFor(() =>
        expect(mocks.port.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ command: "revoke" }),
        ),
      )
      const enable = action(BRIDGE_OPERATION.Enable, { enabled: true })
      await vi.waitFor(() =>
        expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toMatchObject({
          enabled: true,
        }),
      )
      const beforeAck = publishCount()
      emitHostMessage({ command: "revoked" })
      await expire
      expect(await enable).toMatchObject({ success: true, hostConnected: true })
      expect(beforeAck).toBe(count)
      expect(mocks.connectNativeHost).toHaveBeenCalledTimes(2)
      expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
        hostConnected: true,
        state: { enabled: true },
      })
    } finally {
      clock.mockRestore()
    }
  })

  it("waits for the restored native host acknowledgment before answering State", async () => {
    await grantAll()
    const previous = publishCount()
    mocks.holdPublishResponse = true
    const startup = restartBrowser()
    await vi.waitFor(() => expect(publishCount()).toBe(previous + 1))
    const response = action(BRIDGE_OPERATION.State)
    await vi.waitFor(() => expect(mocks.runtimeMessage).toBeDefined())
    await new Promise((resolve) => setTimeout(resolve, 20))
    const last = mocks.port.postMessage.mock.calls.at(-1)![0]
    emitHostMessage({
      command: "published",
      publicationId: last.publicationId,
      directory: "bridge/restored",
    })
    await startup
    expect(await response).toMatchObject({
      hostConnected: true,
      directory: "bridge/restored",
    })
  })

  it("does not combine an old account label and a newer raw grant in State", async () => {
    await grantAll()
    const unlock = (accountId: string) =>
      action(BRIDGE_OPERATION.UnlockRaw, {
        accountId,
        selectionIdentity: "fixture-binding",
        duration: GRANT_DURATION.Permanent,
      })
    await unlock("account-1")
    mocks.readRawBridgeAccounts
      .mockImplementationOnce(async () => {
        await unlock("account-2")
        return [{ ref: 1, accountId: "account-1" }]
      })
      .mockResolvedValueOnce([{ ref: 2, accountId: "account-2" }])
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      accounts: [{ ref: 2, accountId: "account-2" }],
      rawAccess: { accountId: "account-2" },
    })
    mocks.readRawBridgeAccounts.mockRejectedValueOnce(new Error("unavailable"))
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      accounts: undefined,
      rawAccess: { accountId: "account-2" },
    })
  })

  it("waits for the replacement when validation of the previous grant loses ownership", async () => {
    await grantAll()
    let resume!: (id: string) => void
    mocks.readGrantIdentity.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resume = resolve
        }),
    )
    const previous = publishCount()
    const older = startAccountScopeChange()
    await vi.waitFor(() => expect(resume).toBeDefined())
    mocks.holdPublishResponse = true
    const replacement = action(BRIDGE_OPERATION.RevokeRaw)
    await vi.waitFor(() => expect(publishCount()).toBe(previous + 1))
    resume("fixture-binding")
    await new Promise((resolve) => setTimeout(resolve, 0))
    const last = mocks.port.postMessage.mock.calls.at(-1)![0]
    emitHostMessage({
      command: "hostError",
      publicationId: last.publicationId,
      error: "replacement failed",
    })
    expect((await replacement).success).toBe(false)
    expect(await older).toMatchObject({
      success: false,
      error: "HOST_CONNECT_FAILED",
    })
    expect(publishCount()).toBe(previous + 1)
  })

  it("preserves existing consent when a duration change cannot read the identity", async () => {
    await grantAll()
    const saved = mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("storage offline"))
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Day,
        scopes: ["runtime"],
      }),
    ).toMatchObject({
      success: false,
      error: "GRANT_IDENTITY_UNAVAILABLE",
      state: { enabled: true },
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toEqual(saved)
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("storage offline"))
    expect((await action(BRIDGE_OPERATION.State)).success).toBe(false)
    expect((await action(BRIDGE_OPERATION.State)).state?.scopes).toEqual(
      BRIDGE_SCOPES,
    )
  })

  it("discards State captured before revocation during password lookup", async () => {
    await grantAll()
    mocks.getLocalStorageValues.mockImplementationOnce(async () => {
      await action(BRIDGE_OPERATION.Revoke)
      return mocks.localValues
    })
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false },
      hostConnected: false,
      rawAccess: undefined,
    })
  })

  it("serializes the first snapshot key write across overlapping publications", async () => {
    mocks.unlocked = true
    await setup()
    const { state } = await action(BRIDGE_OPERATION.Enable, { enabled: true })
    assert.isDefined(state)
    let resume!: () => void
    const saved = new Promise<void>((resolve) => {
      resume = resolve
    })
    mocks.setSessionStorageValues.mockImplementationOnce(async (values) => {
      await saved
      Object.assign(mocks.sessionValues, values)
      return true
    })
    const next = { ...state, scopes: [...BRIDGE_SCOPES] }
    const first = service.publishBridgeState(next)
    await vi.waitFor(() =>
      expect(mocks.setSessionStorageValues).toHaveBeenCalledWith(
        expect.objectContaining({
          [DEV_BRIDGE_SNAPSHOT_KEY]: expect.any(String),
        }),
      ),
    )
    const second = service.publishBridgeState(next)
    await new Promise((resolve) => setTimeout(resolve, 0))
    resume()
    await Promise.all([first, second])
    expect(await readPublishedSnapshot("runtime")).toEqual({ scope: "runtime" })
  })

  it("does not post snapshots on a failed identity lookup during publication", async () => {
    const { state } = await grantAll()
    assert.isDefined(state)
    const previous = publishCount()
    mocks.readGrantIdentity.mockRejectedValueOnce(new Error("offline"))
    await expect(service.publishBridgeState(state)).rejects.toThrow(
      "GRANT_IDENTITY_UNAVAILABLE",
    )
    expect(publishCount()).toBe(previous)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeDefined()
  })

  it("rejects a configuration when developer mode locks during publication", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    mocks.readBridgeDomain.mockImplementationOnce(async () => {
      mocks.unlocked = false
      throw new Error("locked")
    })
    expect(await startAccountScopeChange()).toMatchObject({
      success: false,
      error: "DEV_MODE_LOCKED",
      state: { enabled: false },
    })
  })

  it("drops legacy raw access after a password change in another tab", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await startAccountScopeChange()
    expect(
      (
        await action(BRIDGE_OPERATION.UnlockRaw, {
          accountId: "account-1",
          selectionIdentity: "fixture-binding",
        })
      ).success,
    ).toBe(true)
    mocks.storageChanged?.(
      { [DEV_BRIDGE_ACCESS_KEY]: { newValue: "replacement" } },
      "local",
    )
    expect((await action(BRIDGE_OPERATION.State)).rawAccess).toBeUndefined()
  })

  it("persists just one domain without silently authorizing raw reads", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        scopes: ["accounts"],
        duration: GRANT_DURATION.Permanent,
      }),
    ).toMatchObject({ success: true })
    const restored = await restartBrowser()
    expect(restored.state?.scopes).toEqual(["accounts"])
    expect(restored.rawAccess).toBeUndefined()
    emitHostMessage({
      command: "read",
      reqId: "denied",
      token: password,
      scopes: ["accounts"],
      raw: true,
      accountRef: 1,
    })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ reqId: "denied", status: 403 }),
      ),
    )
    expect(mocks.readRawBridgeAccount).not.toHaveBeenCalled()
  })

  it.each([{ accountId: "account-1" }, { allAccounts: true }])(
    "rejects a stale raw selection for %j without closing unrelated session snapshots",
    async (target) => {
      mocks.unlocked = true
      await setup()
      await action(BRIDGE_OPERATION.Enable, { enabled: true })
      await action(BRIDGE_OPERATION.SetAccessPassword, { password })
      await action(BRIDGE_OPERATION.Scope, { scope: "runtime", allowed: true })
      const options = await action(BRIDGE_OPERATION.RawAccounts, {
        explicit: true,
      })
      mocks.readGrantIdentity.mockResolvedValueOnce("reused-local-id")
      const result = await action(BRIDGE_OPERATION.UnlockRaw, {
        ...target,
        duration: GRANT_DURATION.Permanent,
        selectionIdentity: options.selectionIdentity,
      })
      expect(result).toMatchObject({
        success: false,
        error: "RAW_SELECTION_CHANGED",
      })
      expect(options.selectionIdentity).toBe("fixture-binding")
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
      expect(mocks.readRawBridgeAccount).not.toHaveBeenCalled()
      expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
        state: { enabled: true, scopes: ["runtime"] },
        rawAccess: undefined,
      })
      expect(
        await action(BRIDGE_OPERATION.UnlockRaw, {
          ...target,
          duration: GRANT_DURATION.Permanent,
        }),
      ).toMatchObject({ success: false })
    },
  )

  it("rejects an unbound or outdated legacy five-minute request", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await action(BRIDGE_OPERATION.Scope, { scope: "accounts", allowed: true })
    for (const selectionIdentity of [undefined, "old-binding"]) {
      expect(
        await action(BRIDGE_OPERATION.UnlockRaw, {
          accountId: "account-1",
          selectionIdentity,
        }),
      ).toMatchObject({ success: false })
    }
    expect(mocks.sessionValues[DEV_BRIDGE_RAW_SESSION_KEY]).toBeUndefined()
  })

  it("keeps a fixed full selection across worker wake and revokes it as one session grant", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    const grant = await action(BRIDGE_OPERATION.UnlockRaw, {
      accountIds: ["account-1"],
      selectionIdentity: "fixture-binding",
      duration: GRANT_DURATION.FiveMinutes,
    })
    expect(grant.rawAccess).toMatchObject({
      accountIds: ["account-1"],
      session: true,
      expiresAt: expect.any(Number),
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    expect((await action(BRIDGE_OPERATION.State)).rawAccess).toEqual(
      grant.rawAccess,
    )
    expect(await action(BRIDGE_OPERATION.RevokeRaw)).toMatchObject({
      success: true,
    })
    expect((await action(BRIDGE_OPERATION.State)).rawAccess).toBeUndefined()
    expect(mocks.appendLogHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("raw_unlock_all"),
      }),
    )
  })

  it("binds a subset to one snapshot, restores it and only reads one authorized reference", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    const accounts = [1, 2, 3].map((ref) => ({
      ref,
      accountId: "account-" + ref,
    }))
    mocks.readRawBridgeAccounts.mockResolvedValue(accounts)
    const grant = (accountIds: string[]) =>
      action(BRIDGE_OPERATION.UnlockRaw, {
        accountIds,
        selectionIdentity: "fixture-binding",
        duration: GRANT_DURATION.Hour,
      })
    for (const ids of [
      [],
      ["account-1", "account-1"],
      ["account-1", "missing"],
    ]) {
      expect(await grant(ids)).toMatchObject({ success: false })
    }
    const accountIds = ["account-1", "account-3"]
    const result = await grant(accountIds)
    expect(result).toMatchObject({
      success: true,
      rawAccess: { accountIds, session: false },
    })
    const restored = await restartBrowser()
    expect(restored.rawAccess).toEqual(result.rawAccess)
    const grantId = result.rawAccess?.rawGrantId
    expect(grantId).toEqual(expect.any(String))
    expect(restored.accounts).toEqual([accounts[0], accounts[2]])
    expect(restored.totalAccounts).toBe(3)
    for (const accountRef of [1, 2, 3, undefined]) {
      if (accountRef)
        mocks.resolveRawBridgeAccountId.mockResolvedValueOnce(
          "account-" + accountRef,
        )
      const reqId = "subset-" + accountRef
      emitHostMessage({
        command: "read",
        reqId,
        token: password,
        scopes: ["accounts"],
        raw: true,
        accountRef:
          accountRef === 1 ? accountRef : { ref: accountRef, grantId },
      })
      const status = accountRef === 1 || accountRef === 3 ? 200 : 403
      await vi.waitFor(() =>
        expect(mocks.port.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ reqId, status }),
        ),
      )
    }
    expect(mocks.readRawBridgeAccount.mock.calls).toEqual([
      ["account-1"],
      ["account-3"],
    ])
    mocks.readGrantIdentity.mockResolvedValueOnce("changed-order")
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false, grantEndReason: "invalidated" },
    })
    mocks.readRawBridgeAccounts.mockResolvedValue(accounts.slice(0, 1))
  })

  it("restores independent single-account consent without exposing other accounts or snapshots", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await action(BRIDGE_OPERATION.GrantDomains, {
      scopes: ["runtime"],
      duration: GRANT_DURATION.Permanent,
    })
    expect(
      await action(BRIDGE_OPERATION.UnlockRaw, {
        selectionIdentity: "fixture-binding",
        accountId: "account-1",
        duration: GRANT_DURATION.Permanent,
      }),
    ).toMatchObject({
      success: true,
      rawAccess: { accountId: "account-1", expiresAt: null },
    })
    const restored = await restartBrowser()
    expect(restored.state?.scopes).toEqual(["runtime"])
    expect(restored.rawAccess).toMatchObject({
      accountId: "account-1",
      expiresAt: null,
    })
    for (const [accountRef, raw, status] of [
      [1, true, 200],
      [2, true, 403],
      [1, false, 403],
    ] as const) {
      mocks.resolveRawBridgeAccountId.mockResolvedValueOnce(
        "account-" + accountRef,
      )
      const reqId = String(accountRef) + String(raw)
      emitHostMessage({
        command: "read",
        reqId,
        token: password,
        scopes: ["accounts"],
        raw,
        accountRef,
      })
      await vi.waitFor(() =>
        expect(mocks.port.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ reqId, status }),
        ),
      )
    }
    await action(BRIDGE_OPERATION.RevokeRaw)
    const revoked = await restartBrowser()
    expect(revoked.rawAccess).toBeUndefined()
    expect(revoked.state?.scopes).toEqual(["runtime"])
  })

  it("retains all-account session consent across a worker restart only", async () => {
    const result = await grantAll(GRANT_DURATION.Session)
    expect(result.rawAccess).toMatchObject({
      allAccounts: true,
      session: true,
      expiresAt: null,
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { scopes: BRIDGE_SCOPES },
      rawAccess: { accountIds: ["account-1"], session: true },
    })
    const closed = await restartBrowser()
    expect(closed.state?.enabled).toBe(false)
    expect(closed.rawAccess).toBeUndefined()
  })

  it.each([true, false])(
    "expires only the shorter grant, domains first = %s",
    async (domainsFirst) => {
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
      try {
        await grantAll()
        if (domainsFirst)
          await action(BRIDGE_OPERATION.GrantDomains, {
            duration: GRANT_DURATION.FiveMinutes,
            scopes: ["runtime"],
          })
        else
          await action(BRIDGE_OPERATION.UnlockRaw, {
            selectionIdentity: "fixture-binding",
            duration: GRANT_DURATION.FiveMinutes,
            accountId: "account-1",
          })
        await vi.advanceTimersByTimeAsync(300001)
        const after = await action(BRIDGE_OPERATION.State)
        expect(after.state?.enabled).toBe(true)
        expect(after.state?.scopes).toEqual(domainsFirst ? [] : BRIDGE_SCOPES)
        if (domainsFirst)
          expect(after.rawAccess).toMatchObject({ allAccounts: true })
        else expect(after.rawAccess).toBeUndefined()
        const expired = domainsFirst ? GRANT_KIND.Domains : GRANT_KIND.Raw
        expect(after.state?.expiredAccess).toBe(expired)
        vi.resetModules()
        service = await import("~/services/devBridge/nativeHost")
        await setup()
        expect(
          (await action(BRIDGE_OPERATION.State)).state?.expiredAccess,
        ).toBe(expired)
        const restored = await restartBrowser()
        expect(restored.state?.expiredAccess).toBeUndefined()
        expect(restored.state?.scopes).toEqual(after.state?.scopes)
        expect(restored.rawAccess).toEqual(
          after.rawAccess && {
            accountIds: ["account-1"],
            rawGrantId: after.rawAccess.rawGrantId,
            expiresAt: after.rawAccess.expiresAt,
            session: after.rawAccess.session,
          },
        )
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("retains only persistent consent across a browser restart for mixed grants", async () => {
    await grantAll(GRANT_DURATION.Session)
    await action(BRIDGE_OPERATION.UnlockRaw, {
      selectionIdentity: "fixture-binding",
      duration: GRANT_DURATION.Hour,
      accountId: "account-1",
    })
    const rawOnly = await restartBrowser()
    expect(rawOnly.state?.scopes).toEqual([])
    expect(rawOnly.rawAccess).toMatchObject({
      accountId: "account-1",
      session: false,
    })
    await action(BRIDGE_OPERATION.GrantDomains, {
      duration: GRANT_DURATION.Day,
      scopes: ["configs"],
    })
    await action(BRIDGE_OPERATION.UnlockRaw, {
      selectionIdentity: "fixture-binding",
      duration: GRANT_DURATION.Session,
      allAccounts: true,
    })
    const domainsOnly = await restartBrowser()
    expect(domainsOnly.state?.scopes).toEqual(["configs"])
    expect(domainsOnly.rawAccess).toBeUndefined()
  })

  it("rejects ambiguous raw targets, unknown domains and malformed saved raw grants", async () => {
    await grantAll()
    for (const values of [
      { allAccounts: true, accountId: "account-1" },
      { accountId: "" },
      {},
    ]) {
      expect(
        await action(BRIDGE_OPERATION.UnlockRaw, {
          selectionIdentity: "fixture-binding",
          duration: GRANT_DURATION.Permanent,
          ...values,
        }),
      ).toMatchObject({ success: false })
    }
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        duration: GRANT_DURATION.Permanent,
        scopes: ["unknown"],
      }),
    ).toMatchObject({ success: false })
    Object.assign(mocks.localValues[DEV_BRIDGE_GRANT_KEY] as object, {
      raw: { expiresAt: null, session: false },
    })
    expect(await restartBrowser()).toMatchObject({
      state: { enabled: false, grantEndReason: "invalidated" },
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
  })

  it("restores explicit full consent across browser sessions and authenticates each raw read", async () => {
    expect(await grantAll()).toMatchObject({
      success: true,
      state: {
        enabled: true,
        scopes: BRIDGE_SCOPES,
        persistent: { expiresAt: null },
      },
    })
    expect(
      JSON.stringify(mocks.localValues[DEV_BRIDGE_GRANT_KEY]),
    ).not.toContain(password)
    expect(await restartBrowser()).toMatchObject({
      state: {
        enabled: true,
        scopes: BRIDGE_SCOPES,
        persistent: { expiresAt: null },
      },
      hostConnected: true,
    })
    for (const [reqId, token, status] of [
      ["wrong", "wrong", 401],
      ["correct", password, 200],
    ] as const) {
      emitHostMessage({
        command: "read",
        reqId,
        scopes: ["accounts"],
        token,
        raw: true,
        accountRef: 1,
      })
      await vi.waitFor(() =>
        expect(mocks.port.postMessage).toHaveBeenCalledWith(
          expect.objectContaining({ command: "readResult", reqId, status }),
        ),
      )
    }
    expect(mocks.readRawBridgeAccount).toHaveBeenCalledOnce()
    expect(mocks.appendLogHistory).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining("raw_unlock_all"),
      }),
    )
    await action(BRIDGE_OPERATION.Revoke)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    expect(await restartBrowser()).toMatchObject({ state: { enabled: false } })
  })

  it("invalidates full consent before returning data if account identity changes during a read", async () => {
    await grantAll()
    mocks.readRawBridgeAccount.mockImplementationOnce(async () => {
      mocks.readGrantIdentity.mockResolvedValueOnce("another-user")
      return { id: "account-1" }
    })
    emitHostMessage({
      command: "read",
      reqId: "changed",
      scopes: ["accounts"],
      raw: true,
      token: password,
      accountRef: 1,
    })
    await vi.waitFor(() =>
      expect(mocks.readRawBridgeAccount).toHaveBeenCalled(),
    )
    await vi.waitFor(() =>
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined(),
    )
    expect(mocks.port.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ reqId: "changed", status: 200 }),
    )
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false },
    })
  })

  it("removes finite consent and snapshots at the original deadline after restart", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] })
    try {
      await grantAll(GRANT_DURATION.Hour)
      await action(BRIDGE_OPERATION.RevokeRaw)
      const deadline = (await action(BRIDGE_OPERATION.State)).state?.persistent
        ?.expiresAt
      assert(typeof deadline === "number")
      expect(deadline - Date.now()).toBeGreaterThan(3_599_000)
      expect(deadline - Date.now()).toBeLessThanOrEqual(3_600_000)
      vi.clearAllTimers()
      vi.setSystemTime(deadline - 60_000)
      expect(await restartBrowser()).toMatchObject({
        state: { persistent: { expiresAt: deadline } },
      })
      await vi.advanceTimersByTimeAsync(60_000)
      await vi.waitFor(() =>
        expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined(),
      )
      expect(mocks.sessionValues[DEV_BRIDGE_SNAPSHOT_KEY]).toBeUndefined()
      expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
        state: { enabled: false, grantEndReason: "expired" },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("revokes an active grant on account identity change without waiting for a read", async () => {
    await grantAll()
    mocks.readGrantIdentity.mockResolvedValueOnce("changed")
    mocks.storageChanged?.(
      { [STORAGE_KEYS.ACCOUNTS]: { newValue: {} } },
      "local",
    )
    await vi.waitFor(() =>
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined(),
    )
    expect(mocks.port.disconnect).toHaveBeenCalledOnce()
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false, grantEndReason: "invalidated" },
    })
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false, grantEndReason: "invalidated" },
    })
    const reopened = await action(BRIDGE_OPERATION.Enable, { enabled: true })
    assert.isDefined(reopened.state)
    expect(reopened.state.grantEndReason).toBeUndefined()
  })

  it("clears persistent consent when changing the bridge password", async () => {
    await grantAll()
    const result = await action(BRIDGE_OPERATION.SetAccessPassword, {
      password: "new-synthetic-password",
    })
    expect(result).toMatchObject({
      success: true,
      hasAccessPassword: true,
      state: { enabled: false },
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    expect(await restartBrowser()).toMatchObject({ state: { enabled: false } })
  })

  it("cannot keep using a full grant removed from local storage", async () => {
    await grantAll()
    const oldValue = mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    delete mocks.localValues[DEV_BRIDGE_GRANT_KEY]
    mocks.storageChanged?.({ [DEV_BRIDGE_GRANT_KEY]: { oldValue } }, "local")
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false },
    })
    expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toMatchObject({
      enabled: false,
    })
  })

  it("keeps the default bridge and five-minute grant session-only", async () => {
    mocks.unlocked = true
    await setup()
    expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
      state: { enabled: false, scopes: [] },
    })
    expect(
      await action(BRIDGE_OPERATION.Enable, { enabled: true }),
    ).toMatchObject({
      state: { enabled: true, scopes: [] },
    })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await action(BRIDGE_OPERATION.Scope, { scope: "accounts", allowed: true })
    const before = Date.now()
    const { rawAccess } = await action(BRIDGE_OPERATION.UnlockRaw, {
      selectionIdentity: "fixture-binding",
      accountId: "account-1",
    })
    assert.isDefined(rawAccess)
    expect(rawAccess.expiresAt).toBeGreaterThanOrEqual(before + 300_000)
    expect(rawAccess.expiresAt).toBeLessThanOrEqual(Date.now() + 300_000)
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    const restarted = await restartBrowser()
    expect(restarted.state).toMatchObject({ enabled: false, scopes: [] })
    expect(restarted.rawAccess).toBeUndefined()
  })

  it("keeps default snapshot switches on password change but revokes the five-minute raw grant", async () => {
    mocks.unlocked = true
    await setup()
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    await action(BRIDGE_OPERATION.Scope, { scope: "accounts", allowed: true })
    const granted = await action(BRIDGE_OPERATION.UnlockRaw, {
      selectionIdentity: "fixture-binding",
      duration: GRANT_DURATION.FiveMinutes,
      accountId: "account-1",
    })
    expect(granted.rawAccess).toMatchObject({
      accountId: "account-1",
      session: true,
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    await action(BRIDGE_OPERATION.SetAccessPassword, {
      password: "new-synthetic-password",
    })
    const after = await action(BRIDGE_OPERATION.State)
    expect(after.rawAccess).toBeUndefined()
    expect(after.state).toMatchObject({ enabled: true, scopes: ["accounts"] })
  })

  it("requires enablement, a password and an explicit supported duration", async () => {
    mocks.unlocked = true
    await setup()
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        scopes: ["runtime"],
        duration: GRANT_DURATION.Permanent,
      }),
    ).toMatchObject({
      success: false,
    })
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, {
        scopes: ["runtime"],
        duration: GRANT_DURATION.Day,
      }),
    ).toMatchObject({
      success: false,
    })
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    await action(BRIDGE_OPERATION.SetAccessPassword, { password })
    expect(await action(BRIDGE_OPERATION.GrantDomains)).toMatchObject({
      success: false,
    })
    expect(
      await action(BRIDGE_OPERATION.GrantDomains, { duration: "invalid" }),
    ).toMatchObject({
      success: false,
    })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
  })

  it.each(["expired", "identity", "permission", "locked", "malformed"])(
    "drops %s consent before publishing at startup",
    async (reason) => {
      await grantAll()
      if (reason === "expired" || reason === "malformed") {
        Object.assign(mocks.localValues[DEV_BRIDGE_GRANT_KEY] as object, {
          expiresAt: reason === "expired" ? Date.now() - 1 : undefined,
          ...(reason === "expired" && { raw: undefined }),
        })
      }
      if (reason === "identity")
        mocks.readGrantIdentity.mockResolvedValueOnce("replacement")
      if (reason === "permission") mocks.permission = false
      if (reason === "locked") mocks.unlocked = false
      const before = publishCount()
      expect(await restartBrowser()).toMatchObject({
        state: { enabled: false, scopes: [] },
      })
      if (reason === "expired" || reason === "identity")
        expect(await action(BRIDGE_OPERATION.State)).toMatchObject({
          state: {
            grantEndReason: reason === "expired" ? "expired" : "invalidated",
          },
        })
      expect(publishCount()).toBe(before)
      expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
    },
  )

  it("does not restore a revoked grant if local removal fails and the user re-enables the default mode", async () => {
    await grantAll()
    mocks.removeLocalStorage.mockRejectedValueOnce(new Error("remove failed"))
    expect(await action(BRIDGE_OPERATION.Revoke)).toMatchObject({
      success: false,
    })
    expect(await restartBrowser()).toMatchObject({ state: { enabled: false } })
    await action(BRIDGE_OPERATION.Enable, { enabled: true })
    expect(await restartBrowser()).toMatchObject({ state: { enabled: false } })
    expect(mocks.localValues[DEV_BRIDGE_GRANT_KEY]).toBeUndefined()
  })

  it("registers revocation observers when restoring the bridge fails", async () => {
    mocks.sessionValues[DEV_BRIDGE_SESSION_KEY] = {
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    }
    mocks.unlocked = true
    mocks.publishError = "HOST_START_FAILED"

    await expect(service.setupDevBridge()).rejects.toThrow("HOST_START_FAILED")

    expect(mocks.permissionsRemoved).toBeTypeOf("function")
    expect(mocks.storageChanged).toBeTypeOf("function")
  })

  it("does not restore a stale enabled session after revoke during startup", async () => {
    const staleSession = {
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    }
    mocks.sessionValues[DEV_BRIDGE_SESSION_KEY] = staleSession
    mocks.unlocked = true
    let sessionReadStarted = false
    let finishSessionRead!: (values: Record<string, unknown>) => void
    mocks.getSessionStorageValues.mockImplementation(async (key) => {
      if (key === DEV_BRIDGE_SESSION_KEY) {
        sessionReadStarted = true
        return new Promise((resolve) => {
          finishSessionRead = resolve
        }).then(() => ({ [DEV_BRIDGE_SESSION_KEY]: staleSession }))
      }
      return mocks.sessionValues
    })

    const startup = service.setupDevBridge()
    await vi.waitFor(() => expect(sessionReadStarted).toBe(true))
    await send({ action: "devBridge", operation: "enable", enabled: false })
    finishSessionRead(mocks.sessionValues)
    await startup

    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({
      state: { enabled: false },
      hostConnected: false,
    })
    expect(publishCount()).toBe(0)
  })

  it("does not restore a stale session when revocation changes during marker read", async () => {
    const staleSession = {
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    }
    mocks.sessionValues[DEV_BRIDGE_SESSION_KEY] = staleSession
    mocks.unlocked = true
    let finishMarkerRead!: (values: Record<string, unknown>) => void
    mocks.getLocalStorageValues.mockImplementationOnce(() =>
      new Promise((resolve) => (finishMarkerRead = resolve)).then(() => ({})),
    )
    const remove = mocks.removeSessionStorageValues.getMockImplementation()!
    mocks.removeSessionStorageValues.mockImplementation(async (key) => {
      if (key === DEV_BRIDGE_SESSION_KEY)
        throw new Error("SESSION_REMOVE_FAILED")
      return remove(key)
    })

    const startup = service.setupDevBridge()
    await vi.waitFor(() => expect(finishMarkerRead).toBeTypeOf("function"))
    await expect(
      send({ action: "devBridge", operation: "enable", enabled: true }),
    ).resolves.toMatchObject({ success: true })
    const publicationCountBeforeRestore = publishCount()
    mocks.sessionWriteResult = false
    await expect(
      send({ action: "devBridge", operation: "enable", enabled: false }),
    ).resolves.toMatchObject({ success: false })
    expect(mocks.localValues[DEV_BRIDGE_REVOCATION_KEY]).toBe(true)

    mocks.removeSessionStorageValues.mockImplementation(remove)
    finishMarkerRead({})
    await startup

    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({
      state: { enabled: false },
      hostConnected: false,
    })
    expect(mocks.localValues[DEV_BRIDGE_REVOCATION_KEY]).toBe(true)
    expect(publishCount()).toBe(publicationCountBeforeRestore)
  })

  it("does not let startup restoration invalidate a live raw unlock", async () => {
    mocks.unlocked = true
    mocks.sessionValues[DEV_BRIDGE_SESSION_KEY] = {
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    }
    let finishMarkerRead!: (values: Record<string, unknown>) => void
    let finishAudit!: () => void
    mocks.getLocalStorageValues.mockImplementationOnce(() =>
      new Promise((resolve) => (finishMarkerRead = resolve)).then(() => ({})),
    )
    mocks.appendLogHistory.mockImplementationOnce(
      async (_entry: unknown) =>
        new Promise<void>((resolve) => (finishAudit = resolve)),
    )

    const startup = service.setupDevBridge()
    await vi.waitFor(() => expect(finishMarkerRead).toBeTypeOf("function"))
    await send({
      action: "devBridge",
      operation: "setAccessPassword",
      password: "long-enough-password",
    })
    await send({ action: "devBridge", operation: "enable", enabled: true })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    const unlock = send({
      action: "devBridge",
      operation: "unlockRaw",
      selectionIdentity: "fixture-binding",
      accountId: "account-1",
    })
    await vi.waitFor(() => expect(finishAudit).toBeTypeOf("function"))
    expect(mocks.sessionValues[DEV_BRIDGE_RAW_SESSION_KEY]).toMatchObject({
      accountId: "account-1",
    })

    finishMarkerRead({})
    await startup
    finishAudit()

    await expect(unlock).resolves.toMatchObject({
      success: true,
      rawAccess: { accountId: "account-1" },
    })
    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({
      rawAccess: { accountId: "account-1" },
    })
  })

  it("rejects messages from another extension and answers own state requests", async () => {
    await setup()
    expect(
      mocks.runtimeMessage?.({ action: "devBridge" }, { id: "other" }, vi.fn()),
    ).toBeUndefined()
    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({
      success: true,
      hostConnected: false,
      hasAccessPassword: false,
    })
  })

  it("requires developer unlock and the optional native messaging permission", async () => {
    await setup()
    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: "DEV_MODE_LOCKED" })
    mocks.localValues.aah_dev_features_unlocked = true
    mocks.permission = false
    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: "NATIVE_PERMISSION_REQUIRED" })
  })

  it("connects, encrypts selected snapshots, and closes after revoke", async () => {
    mocks.unlocked = true
    await setup()
    const enabled = await send({
      action: "devBridge",
      operation: "enable",
      enabled: true,
    })
    expect(enabled).toMatchObject({ success: true, hostConnected: true })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    expect(mocks.connectNativeHost).toHaveBeenCalledWith(
      "io.github.all_api_hub.dev_bridge",
    )
    const publishCall = mocks.port.postMessage.mock.calls
      .filter(([message]) => message.command === "publish")
      .pop()
    const publish = publishCall?.[0]
    const encryptedSnapshot = (
      publish as { snapshots?: Record<string, unknown> } | undefined
    )?.snapshots?.accounts
    expect(encryptedSnapshot).toMatchObject({
      schemaVersion: 1,
      encrypted: true,
      scope: "accounts",
      iv: expect.any(String),
      ciphertext: expect.any(String),
    })
    expect(encryptedSnapshot).not.toHaveProperty("apiKey")
    expect(publish).toMatchObject({
      command: "publish",
      state: { enabled: true },
    })
    const revoked = await send({ action: "devBridge", operation: "revoke" })
    expect(revoked).toMatchObject({ success: true, state: { enabled: false } })
    expect(mocks.port.disconnect).toHaveBeenCalledOnce()
  })

  it("persists producer-encrypted snapshot data through the native host", async () => {
    const localData = await mkdtemp(path.join(os.tmpdir(), "aah-dev-bridge-"))
    const child = spawn(process.execPath, [nativeHostFile], {
      env: { ...process.env, LOCALAPPDATA: localData },
      stdio: ["pipe", "pipe", "pipe"],
    })
    let responseBuffer = Buffer.alloc(0)
    let hostStderr = ""
    let directory: string | undefined
    child.stdout.on("data", (chunk) => {
      responseBuffer = Buffer.concat([responseBuffer, chunk])
      while (responseBuffer.length >= 4) {
        const length = responseBuffer.readUInt32LE(0)
        if (responseBuffer.length < length + 4) return
        const message = JSON.parse(
          responseBuffer.subarray(4, length + 4).toString("utf8"),
        )
        responseBuffer = responseBuffer.subarray(length + 4)
        if (message.command === "published") directory = message.directory
        for (const listener of mocks.port.onMessage.listeners) listener(message)
      }
    })
    child.stderr.on("data", (chunk) => {
      hostStderr += chunk.toString("utf8")
    })
    const sendToHost = async (message: Record<string, unknown>) => {
      try {
        return await send({ action: "devBridge", ...message }, 15_000)
      } catch (error) {
        throw new Error(`${String(error)}\n${hostStderr}`, { cause: error })
      }
    }
    mocks.port.postMessage.mockImplementation((message) => {
      const body = Buffer.from(JSON.stringify(message))
      const header = Buffer.alloc(4)
      header.writeUInt32LE(body.length)
      child.stdin.write(Buffer.concat([header, body]))
    })

    try {
      mocks.unlocked = true
      mocks.ensureDevBridgeInstallationId.mockResolvedValueOnce(randomUUID())
      mocks.readBridgeDomain.mockImplementation(async (scope) => ({
        scope,
        accountId: "account-1",
        apiKey: "producer-to-disk-plaintext-fixture",
      }))
      await setup()
      await sendToHost({
        action: "devBridge",
        operation: "enable",
        enabled: true,
      })
      await sendToHost({
        action: "devBridge",
        operation: "scope",
        scope: "accounts",
        allowed: true,
      })
      await vi.waitFor(() => expect(directory).toBeTypeOf("string"))

      const persisted = await readFile(
        path.join(directory!, "accounts.json"),
        "utf8",
      )
      expect(JSON.parse(persisted)).toMatchObject({
        data: {
          schemaVersion: 1,
          encrypted: true,
          scope: "accounts",
          iv: expect.any(String),
          ciphertext: expect.any(String),
        },
      })
      expect(persisted).not.toContain("producer-to-disk-plaintext-fixture")
    } finally {
      child.kill()
      if (child.exitCode === null)
        await new Promise<void>((resolve) =>
          child.once("exit", () => resolve()),
        )
      await rm(localData, { recursive: true, force: true })
    }
  })

  it("handles password, raw-account, and invalid-operation requests", async () => {
    mocks.unlocked = true
    await setup()
    expect(
      await send({
        action: "devBridge",
        operation: "setAccessPassword",
        password: "short",
      }),
    ).toMatchObject({ success: false, error: "ACCESS_PASSWORD_LENGTH" })
    const saved = await action(BRIDGE_OPERATION.SetAccessPassword, {
      password: "long-enough-password",
    })
    expect(saved).toMatchObject({
      success: true,
      hasAccessPassword: true,
      passwordRevision: expect.any(String),
    })
    expect(mocks.localValues[DEV_BRIDGE_ACCESS_KEY]).toMatchObject({
      salt: saved.passwordRevision,
    })
    expect(
      await send({ action: "devBridge", operation: "clearAccessPassword" }),
    ).toMatchObject({ success: true, hasAccessPassword: false })
    expect(
      await send({ action: "devBridge", operation: "rawAccounts" }),
    ).toMatchObject({ success: false, error: "SCOPE_NOT_AUTHORIZED" })
    expect(
      await send({ action: "devBridge", operation: "unknown" }),
    ).toMatchObject({ success: false, error: "INVALID_OPERATION" })
  })

  it("lists and grants account access only after explicit domain consent", async () => {
    mocks.unlocked = true
    await setup()
    await send({
      action: "devBridge",
      operation: "setAccessPassword",
      password: "long-enough-password",
    })
    await send({ action: "devBridge", operation: "enable", enabled: true })
    expect(
      await send({
        action: "devBridge",
        operation: "unlockRaw",
        selectionIdentity: "fixture-binding",
        accountId: "account-1",
      }),
    ).toMatchObject({ success: false, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(
      await send({ action: "devBridge", operation: "rawAccounts" }),
    ).toMatchObject({ success: false, error: "SCOPE_NOT_AUTHORIZED" })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    expect(
      await send({ action: "devBridge", operation: "rawAccounts" }),
    ).toMatchObject({ success: true, accounts: [{ ref: 1 }] })
    expect(
      await send({
        action: "devBridge",
        operation: "unlockRaw",
        selectionIdentity: "fixture-binding",
        accountId: "account-1",
      }),
    ).toMatchObject({ success: true, rawAccess: { accountId: "account-1" } })
    expect(
      await send({ action: "devBridge", operation: "revokeRaw" }),
    ).toMatchObject({ success: true })
  })

  it("does not grant raw access when session storage rejects the grant", async () => {
    mocks.unlocked = true
    await setup()
    await send({
      action: "devBridge",
      operation: "setAccessPassword",
      password: "long-enough-password",
    })
    await send({ action: "devBridge", operation: "enable", enabled: true })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    mocks.sessionWriteResult = false

    expect(
      await send({
        action: "devBridge",
        operation: "unlockRaw",
        selectionIdentity: "fixture-binding",
        accountId: "account-1",
      }),
    ).toMatchObject({ success: false, error: "RAW_ACCESS_NOT_AUTHORIZED" })
    expect(
      await send({ action: "devBridge", operation: "state" }),
    ).toMatchObject({ rawAccess: undefined })
  })

  it("removes persisted consent when saving the closed session fails", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toMatchObject({
      enabled: true,
    })
    mocks.sessionWriteResult = false

    expect(
      await send({ action: "devBridge", operation: "enable", enabled: false }),
    ).toMatchObject({ success: true, state: { enabled: false } })
    expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toBeUndefined()
  })

  it("fails closed when session storage rejects an enabled bridge", async () => {
    mocks.unlocked = true
    await setup()
    mocks.sessionWriteResult = false

    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: "HOST_CONNECT_FAILED" })
    expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toBeUndefined()
    expect(mocks.port.postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ command: "publish" }),
    )
    expect(mocks.port.disconnect).not.toHaveBeenCalled()
  })

  it("keeps consent revoked after failed session cleanup and a worker restart", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    mocks.sessionWriteResult = false
    mocks.removeSessionStorageValues.mockImplementation(async (key) => {
      if (key === DEV_BRIDGE_SESSION_KEY) throw new Error("session unavailable")
      return delete mocks.sessionValues[key]
    })

    expect(
      await send({ action: "devBridge", operation: "enable", enabled: false }),
    ).toMatchObject({ success: false })
    expect(mocks.sessionValues[DEV_BRIDGE_SESSION_KEY]).toMatchObject({
      enabled: true,
    })

    mocks.sessionWriteResult = true
    mocks.removeSessionStorageValues.mockImplementation(
      async (key) => delete mocks.sessionValues[key],
    )
    mocks.port.onMessage.listeners = []
    mocks.port.onDisconnect.listeners = []
    vi.resetModules()
    service = await import("~/services/devBridge/nativeHost")
    await setup()

    expect(
      await send({ action: "devBridge", operation: "state" }),
    ).toMatchObject({ state: { enabled: false }, hostConnected: false })
  })

  it("publishes audit events and answers authorized host reads", async () => {
    mocks.unlocked = true
    await setup()
    await send({
      action: "devBridge",
      operation: "setAccessPassword",
      password: "long-enough-password",
    })
    await send({ action: "devBridge", operation: "enable", enabled: true })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    const message = mocks.port.onMessage.listeners[0]
    if (!message) throw new Error("native host message listener not registered")
    message({ command: "auditEvent", entry: null })
    message({ command: "auditEvent", entry: {} })
    expect(mocks.appendLogHistory).not.toHaveBeenCalled()
    message({
      command: "auditEvent",
      entry: { at: 12, action: "read", scope: "accounts", status: 200 },
    })
    await vi.waitFor(() => expect(mocks.appendLogHistory).toHaveBeenCalled())
    message({
      command: "read",
      reqId: "read-ok",
      scopes: ["accounts"],
      token: "long-enough-password",
    })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          command: "readResult",
          reqId: "read-ok",
          status: 200,
        }),
      ),
    )
    message({
      command: "read",
      reqId: "read-1",
      scopes: ["accounts"],
      token: "wrong",
    })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          command: "readResult",
          reqId: "read-1",
          status: 401,
        }),
      ),
    )
    await send({
      action: "devBridge",
      operation: "unlockRaw",
      selectionIdentity: "fixture-binding",
      accountId: "account-1",
    })
    message({
      command: "read",
      reqId: "read-2",
      scopes: ["accounts"],
      token: "long-enough-password",
      raw: true,
      accountRef: 1,
    })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({
          command: "readResult",
          reqId: "read-2",
          status: 200,
        }),
      ),
    )
  })

  it("maps missing permission during an enabled scope update", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    mocks.permission = false

    expect(
      await send({
        action: "devBridge",
        operation: "scope",
        scope: "accounts",
        allowed: true,
      }),
    ).toMatchObject({ success: false, error: "NATIVE_PERMISSION_REQUIRED" })
  })

  it("returns runtime failures from the background message handler", async () => {
    mocks.unlocked = true
    await setup()
    mocks.setLocalStorage.mockRejectedValueOnce(new Error("storage failed"))

    expect(
      await send({
        action: "devBridge",
        operation: "setAccessPassword",
        password: "long-enough-password",
      }),
    ).toMatchObject({ success: false, error: "Error: storage failed" })
  })

  it("updates redaction through the background host API", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })

    expect(
      await send({
        action: "devBridge",
        operation: "redaction",
        redaction: "masked",
      }),
    ).toMatchObject({ success: true, state: { redaction: "masked" } })
  })

  it("reports unavailable Native Messaging and missing registered hosts", async () => {
    mocks.unlocked = true
    await setup()
    mocks.connectNativeHost.mockReturnValueOnce(undefined)
    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: "NATIVE_UNAVAILABLE" })

    mocks.publishError = "Specified native messaging host not found"
    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: "HOST_NOT_FOUND" })
  })

  it("does not let an older failed configuration revoke a newer enable", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    let finishPermissionCheck!: (allowed: boolean) => void
    mocks.containsPermissions
      .mockImplementationOnce(async () => true)
      .mockImplementationOnce(
        () => new Promise((resolve) => (finishPermissionCheck = resolve)),
      )
    mocks.publishError = "HOST_START_FAILED"

    const olderConfiguration = send({
      action: "devBridge",
      operation: "scope",
      scope: "accounts",
      allowed: true,
    })
    await vi.waitFor(() => expect(finishPermissionCheck).toBeTypeOf("function"))
    mocks.publishError = undefined
    const newerEnable = await send({
      action: "devBridge",
      operation: "enable",
      enabled: true,
    })
    finishPermissionCheck(true)

    await expect(olderConfiguration).resolves.toMatchObject({
      success: false,
      state: { enabled: true },
    })
    expect(newerEnable).toMatchObject({
      success: true,
      state: { enabled: true },
    })
    expect(mocks.port.disconnect).toHaveBeenCalledOnce()
  })

  it("removes snapshot encryption state when the bridge closes before connecting", async () => {
    await setup()
    await service.publishBridgeState({
      enabled: false,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
    expect(mocks.removeSessionStorageValues).toHaveBeenCalledWith(
      "devBridge_snapshot_key_v1",
    )
    expect(mocks.port.disconnect).not.toHaveBeenCalled()
  })

  it("times out a host connection that never publishes its directory", async () => {
    await setup()
    vi.useFakeTimers()
    mocks.port.postMessage.mockImplementation(() => {})
    const published = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
    const rejection = expect(published).rejects.toThrow(
      "Native messaging host did not respond",
    )
    try {
      await vi.advanceTimersByTimeAsync(15_000)
      await rejection
    } finally {
      vi.useRealTimers()
    }
  })

  it("cancels a pending publication waiter when the local port closes", async () => {
    await setup()
    vi.useFakeTimers()
    mocks.holdPublishResponse = true
    const published = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
    let publicationSettled = false
    void published.catch(() => {
      publicationSettled = true
    })
    try {
      await vi.waitFor(() => expect(publishCount()).toBe(1))
      await service.closeNativeBridge()
      await Promise.resolve()
      expect(publicationSettled).toBe(true)
    } finally {
      await vi.advanceTimersByTimeAsync(15_000)
      await published.catch(() => {})
      vi.useRealTimers()
    }
  })

  it("correlates concurrent publication acknowledgements and failures", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const publications: Array<Record<string, unknown>> = []
    mocks.port.postMessage.mockImplementation((message) => {
      if (message.command === "publish") publications.push(message)
      if (message.command === "revoke") emitHostMessage({ command: "revoked" })
    })
    const previousCount = publishCount()
    const earlier = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 2,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 1))
    const later = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 3,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 2))
    let laterSettled = false
    void later.then(
      () => (laterSettled = true),
      () => (laterSettled = true),
    )

    emitHostMessage({
      command: "published",
      publicationId: publications[0]?.publicationId,
      directory: "bridge/older",
    })
    let earlierSettled = false
    void earlier.then(
      () => (earlierSettled = true),
      () => (earlierSettled = true),
    )
    await Promise.resolve()
    expect(earlierSettled).toBe(false)
    expect(laterSettled).toBe(false)
    emitHostMessage({
      command: "hostError",
      publicationId: publications[1]?.publicationId,
      error: "SNAPSHOT_WRITE_FAILED",
    })
    await expect(later).rejects.toThrow("SNAPSHOT_WRITE_FAILED")
    await expect(earlier).rejects.toThrow("SNAPSHOT_WRITE_FAILED")
  })

  it("publishes only the latest state queued during port teardown", async () => {
    mocks.unlocked = true
    await setup()
    const { state } = await action(BRIDGE_OPERATION.Enable, { enabled: true })
    assert.isDefined(state)
    const count = publishCount()
    mocks.port.postMessage.mockImplementationOnce(() => {})
    const closing = service.closeNativeBridge()
    const earlier = service.publishBridgeState(state)
    const latest = service.publishBridgeState({ ...state, scopes: ["runtime"] })
    emitHostMessage({ command: "revoked" })
    await Promise.all([closing, earlier, latest])
    expect(publishCount()).toBe(count + 1)
    expect(await readPublishedSnapshot("runtime")).toEqual({ scope: "runtime" })
  })

  it("waits for the replacement when superseded before connecting the host", async () => {
    await setup()
    let finishInstallationId!: (id: string) => void
    mocks.ensureDevBridgeInstallationId.mockImplementationOnce(
      () => new Promise((resolve) => (finishInstallationId = resolve)),
    )
    mocks.holdPublishResponse = true
    const earlier = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
    let earlierSettled = false
    void earlier.then(
      () => (earlierSettled = true),
      () => (earlierSettled = true),
    )
    await vi.waitFor(() => expect(finishInstallationId).toBeTypeOf("function"))
    const replacement = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 2,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(1))
    finishInstallationId("a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(earlierSettled).toBe(false)

    const publication = mocks.port.postMessage.mock.calls.find(
      ([message]) => message.command === "publish",
    )?.[0]
    emitHostMessage({
      command: "hostError",
      publicationId: publication?.publicationId,
      error: "REPLACEMENT_FAILED",
    })
    await expect(replacement).rejects.toThrow("REPLACEMENT_FAILED")
    await expect(earlier).rejects.toThrow("REPLACEMENT_FAILED")
  })

  it("uses the replacement when superseded before connecting the host", async () => {
    await setup()
    let finishInstallationId!: (id: string) => void
    mocks.ensureDevBridgeInstallationId.mockImplementationOnce(
      () => new Promise((resolve) => (finishInstallationId = resolve)),
    )
    mocks.holdPublishResponse = true
    const earlier = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 1,
    })
    let earlierSettled = false
    void earlier.then(
      () => (earlierSettled = true),
      () => (earlierSettled = true),
    )
    await vi.waitFor(() => expect(finishInstallationId).toBeTypeOf("function"))
    const replacement = service.publishBridgeState({
      enabled: true,
      scopes: [],
      redaction: "redacted",
      generation: 2,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(1))
    finishInstallationId("a8e9d5a2-77da-4222-a8ef-5bfbc561d6e6")
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(earlierSettled).toBe(false)

    const publication = mocks.port.postMessage.mock.calls.find(
      ([message]) => message.command === "publish",
    )?.[0]
    emitHostMessage({
      command: "published",
      publicationId: publication?.publicationId,
      directory: "bridge/replacement",
    })
    await expect(replacement).resolves.toBeUndefined()
    await expect(earlier).resolves.toBeUndefined()
  })

  it("waits for replacement acknowledgment when superseded during snapshot reads", async () => {
    await setup()
    let finishRead!: (value: { scope: string }) => void
    mocks.readBridgeDomain.mockImplementationOnce(
      () => new Promise((resolve) => (finishRead = resolve)),
    )
    let encryptionCalls = 0
    const completedEncryptions = new Set<number>()
    const originalEncrypt = crypto.subtle.encrypt.bind(crypto.subtle)
    vi.spyOn(crypto.subtle, "encrypt").mockImplementation((...args) => {
      const call = ++encryptionCalls
      return originalEncrypt(...args).then((result) => {
        completedEncryptions.add(call)
        return result
      })
    })
    mocks.holdPublishResponse = true
    const earlier = service.publishBridgeState({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 1,
    })
    let earlierSettled = false
    void earlier.then(
      () => (earlierSettled = true),
      () => (earlierSettled = true),
    )
    await vi.waitFor(() => expect(finishRead).toBeTypeOf("function"))
    const replacement = service.publishBridgeState({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 2,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(1))
    finishRead({ scope: "accounts" })
    await vi.waitFor(() => expect(encryptionCalls).toBe(2))
    await vi.waitFor(() => expect(completedEncryptions.has(2)).toBe(true))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(earlierSettled).toBe(false)

    const publication = mocks.port.postMessage.mock.calls.find(
      ([message]) => message.command === "publish",
    )?.[0]
    emitHostMessage({
      command: "published",
      publicationId: publication?.publicationId,
      directory: "bridge/replacement",
    })
    await expect(replacement).resolves.toBeUndefined()
    await expect(earlier).resolves.toBeUndefined()
  })

  it("reports a failed replacement publication to the settings operation", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const previousCount = publishCount()
    mocks.holdPublishResponse = true
    const settingsChange = startAccountScopeChange()
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 1))
    mocks.storageChanged?.({ example: { newValue: true } }, "local")
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 2), {
      timeout: 5000,
    })

    const publications = mocks.port.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.command === "publish")
    emitHostMessage({
      command: "published",
      publicationId: publications[1]?.publicationId,
      directory: "bridge/settings",
    })
    await Promise.resolve()
    emitHostMessage({
      command: "hostError",
      publicationId: publications[publications.length - 1]?.publicationId,
      error: "REPLACEMENT_FAILED",
    })

    await expect(settingsChange).resolves.toMatchObject({
      success: false,
      error: "HOST_CONNECT_FAILED",
      state: { enabled: false },
    })
  })

  it("keeps a successful replacement when the older publication fails", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const previousCount = publishCount()
    mocks.holdPublishResponse = true
    const settingsChange = startAccountScopeChange()
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 1))
    mocks.storageChanged?.({ example: { newValue: true } }, "local")
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 2), {
      timeout: 5000,
    })
    const publications = mocks.port.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.command === "publish")

    emitHostMessage({
      command: "hostError",
      publicationId: publications[1]?.publicationId,
      error: "OLDER_PUBLICATION_FAILED",
    })
    emitHostMessage({
      command: "published",
      publicationId: publications[2]?.publicationId,
      directory: "bridge/replacement",
    })

    await expect(settingsChange).resolves.toMatchObject({
      success: true,
      state: { enabled: true, scopes: ["accounts"] },
      hostConnected: true,
      directory: "bridge/replacement",
    })
    expect(mocks.port.disconnect).not.toHaveBeenCalled()
  })

  it("keeps a successful replacement when an older snapshot read fails", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const previousCount = publishCount()
    let failRead!: (error: Error) => void
    mocks.readBridgeDomain.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (failRead = reject)),
    )
    mocks.holdPublishResponse = true
    const settingsChange = startAccountScopeChange()
    await vi.waitFor(() => expect(failRead).toBeTypeOf("function"))
    const replacement = service.publishBridgeState({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 3,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 1))
    const publications = mocks.port.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.command === "publish")
    emitHostMessage({
      command: "published",
      publicationId: publications[1]?.publicationId,
      directory: "bridge/replacement",
    })
    await vi.waitFor(async () =>
      expect(
        await send({ action: "devBridge", operation: "state" }),
      ).toMatchObject({ hostConnected: true, directory: "bridge/replacement" }),
    )
    failRead(new Error("OLDER_SNAPSHOT_FAILED"))

    await expect(settingsChange).resolves.toMatchObject({
      success: true,
      state: { enabled: true, scopes: ["accounts"] },
      hostConnected: true,
      directory: "bridge/replacement",
    })
    await expect(replacement).resolves.toBeUndefined()
    expect(mocks.port.disconnect).not.toHaveBeenCalled()
  })

  it("keeps a successful replacement when the older publication succeeds", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const previousCount = publishCount()
    mocks.holdPublishResponse = true
    const earlier = service.publishBridgeState({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 2,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 1))
    const replacement = service.publishBridgeState({
      enabled: true,
      scopes: ["accounts"],
      redaction: "redacted",
      generation: 3,
    })
    await vi.waitFor(() => expect(publishCount()).toBe(previousCount + 2))
    const publications = mocks.port.postMessage.mock.calls
      .map(([message]) => message)
      .filter((message) => message.command === "publish")
    emitHostMessage({
      command: "published",
      publicationId: publications[1]?.publicationId,
      directory: "bridge/older",
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    let earlierSettled = false
    void earlier.then(
      () => (earlierSettled = true),
      () => (earlierSettled = true),
    )
    await Promise.resolve()
    expect(earlierSettled).toBe(false)
    emitHostMessage({
      command: "published",
      publicationId: publications[2]?.publicationId,
      directory: "bridge/replacement",
    })

    await expect(replacement).resolves.toBeUndefined()
    await expect(earlier).resolves.toBeUndefined()
    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({
      directory: "bridge/replacement",
      hostConnected: true,
    })
  })

  it("fails closed when the session cannot store the snapshot encryption key", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    mocks.setSessionStorageValues
      .mockResolvedValueOnce(true)
      .mockResolvedValueOnce(false)
    expect(
      await send({
        action: "devBridge",
        operation: "scope",
        scope: "accounts",
        allowed: true,
      }),
    ).toMatchObject({ success: false, error: "HOST_CONNECT_FAILED" })
    expect(mocks.port.disconnect).toHaveBeenCalledOnce()
  })

  it.each([
    ["permission denied", "NATIVE_PERMISSION_REQUIRED"],
    ["native host did not respond", "HOST_START_TIMEOUT"],
    ["native host disconnected", "HOST_DISCONNECTED"],
    ["unexpected host failure", "HOST_CONNECT_FAILED"],
  ])("maps host startup failures for %s", async (error, expected) => {
    mocks.unlocked = true
    mocks.publishError = error
    await setup()

    expect(
      await send({ action: "devBridge", operation: "enable", enabled: true }),
    ).toMatchObject({ success: false, error: expected })
  })

  it("clears the active host connection after a native disconnect", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    for (const listener of mocks.port.onDisconnect.listeners) listener()

    await expect(
      send({ action: "devBridge", operation: "state" }),
    ).resolves.toMatchObject({ success: true, hostConnected: false })
  })

  it("ignores storage changes outside local storage and debounces local republishing", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const beforeStorageChange = publishCount()
    mocks.storageChanged?.({ example: { newValue: true } }, "sync")
    expect(publishCount()).toBe(beforeStorageChange)

    vi.useFakeTimers()
    try {
      mocks.storageChanged?.({ example: { newValue: true } }, "local")
      await vi.advanceTimersByTimeAsync(2000)
      expect(publishCount()).toBeGreaterThan(beforeStorageChange)
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not republish snapshots when bridge audit logs change", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const beforeAuditChange = publishCount()

    vi.useFakeTimers()
    try {
      mocks.storageChanged?.(
        {
          [STORAGE_KEYS.LOG_HISTORY]: {
            oldValue: {
              entries: [{ id: "previous", scope: "native_bridge" }],
            },
            newValue: {
              entries: [
                { id: "audit", scope: "native_bridge" },
                { id: "previous", scope: "native_bridge" },
              ],
            },
          },
        },
        "local",
      )
      await vi.advanceTimersByTimeAsync(2000)
      expect(publishCount()).toBe(beforeAuditChange)
    } finally {
      vi.useRealTimers()
    }
  })

  it("ignores serialized publish audits across all domains but still republishes ordinary entries", async () => {
    await grantAll()
    const before = publishCount()
    const audits = BRIDGE_SCOPES.map((id) => ({ id, scope: "native_bridge" }))
    const history = (entries: unknown[]) =>
      JSON.stringify({ version: 1, entries })
    const change = (oldValue: unknown, newValue: unknown) =>
      mocks.storageChanged?.(
        { [STORAGE_KEYS.LOG_HISTORY]: { oldValue, newValue } },
        "local",
      )
    mocks.readBridgeDomain.mockClear()
    vi.useFakeTimers()
    try {
      change(undefined, history(audits))
      await vi.advanceTimersByTimeAsync(2100)
      change(
        history(audits),
        history([{ id: "read", scope: "native_read" }, ...audits]),
      )
      await vi.advanceTimersByTimeAsync(4100)
      expect(mocks.readBridgeDomain).not.toHaveBeenCalled()
      expect(publishCount()).toBe(before)
      change(
        history(audits),
        history([{ id: "user", scope: "settings" }, ...audits]),
      )
      await vi.advanceTimersByTimeAsync(2100)
      await vi.waitFor(() => expect(publishCount()).toBe(before + 1))
    } finally {
      vi.useRealTimers()
    }
  })

  const readPublishedSnapshot = async (scope: string) => {
    const publish = mocks.port.postMessage.mock.calls
      .filter(([message]) => message.command === "publish")
      .map(([message]) => message)
      .at(-1) as { snapshots?: Record<string, unknown> } | undefined
    const encrypted = publish?.snapshots?.[scope] as
      { iv?: unknown; ciphertext?: unknown } | undefined
    const encodedKey = mocks.sessionValues[DEV_BRIDGE_SNAPSHOT_KEY]
    if (
      typeof encodedKey !== "string" ||
      typeof encrypted?.iv !== "string" ||
      typeof encrypted.ciphertext !== "string"
    )
      throw new Error("Published snapshot is unavailable")
    const decodeBase64 = (value: string) =>
      Uint8Array.from(atob(value), (character) => character.charCodeAt(0))
        .buffer as ArrayBuffer
    const key = await crypto.subtle.importKey(
      "raw",
      decodeBase64(encodedKey),
      "AES-GCM",
      false,
      ["decrypt"],
    )
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64(encrypted.iv) },
      key,
      decodeBase64(encrypted.ciphertext),
    )
    return JSON.parse(new TextDecoder().decode(plaintext)) as unknown
  }

  it("publishes a large audit history and restores the permanent grant with decryptable diagnostics", async () => {
    const history = {
      version: 1,
      entries: Array.from({ length: 750 }, (_, i) => ({
        id: crypto.randomUUID(),
        timestamp: Date.now() - i,
        level: "info",
        context: "Unknown",
        scope: "native_bridge",
        message: "snapshot_write 200 (diagnostics)",
        details: "x".repeat(850),
      })),
    }
    const original = mocks.readBridgeDomain.getMockImplementation()!
    mocks.readBridgeDomain.mockImplementation(async (scope) =>
      scope === "diagnostics" ? history : { scope },
    )
    try {
      expect(await grantAll()).toMatchObject({
        success: true,
        state: { persistent: { expiresAt: null } },
      })
      expect(await readPublishedSnapshot("diagnostics")).toEqual(history)
      expect(await restartBrowser()).toMatchObject({
        hostConnected: true,
        state: { persistent: { expiresAt: null } },
      })
      expect(await readPublishedSnapshot("diagnostics")).toEqual(history)
    } finally {
      mocks.readBridgeDomain.mockImplementation(original)
    }
  })

  it("publishes diagnostics changes for ordinary and mixed log updates", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    await send({
      action: "devBridge",
      operation: "scope",
      scope: "diagnostics",
      allowed: true,
    })
    let diagnosticEntries: Array<{ id: string; scope: string }> = []
    const diagnosticSnapshots: Array<Array<{ id: string; scope: string }>> = []
    mocks.readBridgeDomain.mockImplementation(async (scope) => {
      if (scope === "diagnostics") {
        const snapshot = [...diagnosticEntries]
        diagnosticSnapshots.push(snapshot)
        return { entries: snapshot }
      }
      return { scope }
    })
    const beforeLogChange = publishCount()

    vi.useFakeTimers()
    try {
      diagnosticEntries = [{ id: "ordinary", scope: "settings" }]
      mocks.storageChanged?.(
        {
          [STORAGE_KEYS.LOG_HISTORY]: {
            oldValue: { entries: [{ id: "previous", scope: "native_bridge" }] },
            newValue: {
              entries: [
                { id: "ordinary", scope: "settings" },
                { id: "previous", scope: "native_bridge" },
              ],
            },
          },
        },
        "local",
      )
      await vi.advanceTimersByTimeAsync(2000)
      await vi.waitFor(() =>
        expect(publishCount()).toBeGreaterThan(beforeLogChange),
      )
      expect(diagnosticSnapshots.at(-1)).toEqual(diagnosticEntries)
      expect(await readPublishedSnapshot("diagnostics")).toEqual({
        entries: diagnosticEntries,
      })

      const beforeMixedChange = publishCount()
      diagnosticEntries = [
        { id: "mixed-ordinary", scope: "settings" },
        { id: "mixed-audit", scope: "native_bridge" },
      ]
      mocks.storageChanged?.(
        {
          [STORAGE_KEYS.LOG_HISTORY]: {
            oldValue: { entries: [{ id: "ordinary", scope: "settings" }] },
            newValue: {
              entries: [
                ...diagnosticEntries,
                { id: "ordinary", scope: "settings" },
              ],
            },
          },
        },
        "local",
      )
      await vi.advanceTimersByTimeAsync(2000)
      await vi.waitFor(() =>
        expect(publishCount()).toBeGreaterThan(beforeMixedChange),
      )
      expect(diagnosticSnapshots.at(-1)).toEqual(diagnosticEntries)
      expect(await readPublishedSnapshot("diagnostics")).toEqual({
        entries: diagnosticEntries,
      })

      const beforeEviction = publishCount()
      const fullLogHistory = Array.from({ length: 1000 }, (_, index) => ({
        id: `ordinary-${index}`,
        scope: "settings",
      }))
      mocks.storageChanged?.(
        {
          [STORAGE_KEYS.LOG_HISTORY]: {
            oldValue: { entries: fullLogHistory },
            newValue: {
              entries: [
                { id: "new-audit", scope: "native_bridge" },
                ...fullLogHistory.slice(0, -1),
              ],
            },
          },
        },
        "local",
      )
      await vi.advanceTimersByTimeAsync(2000)
      expect(publishCount()).toBe(beforeEviction)
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not republish when publish audits evict entries from full log history", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    const configured = await send({
      action: "devBridge",
      operation: "scope",
      scope: "diagnostics",
      allowed: true,
    })
    const previousCount = publishCount()
    let entries = Array.from({ length: 1000 }, (_, index) => ({
      id: `ordinary-${index}`,
      scope: "settings",
    }))
    mocks.appendLogHistory.mockImplementationOnce(async (entry: unknown) => {
      const oldEntries = entries
      entries = [entry as (typeof entries)[number], ...entries].slice(0, 1000)
      mocks.storageChanged?.(
        {
          [STORAGE_KEYS.LOG_HISTORY]: {
            oldValue: { entries: oldEntries },
            newValue: { entries },
          },
        },
        "local",
      )
    })

    vi.useFakeTimers()
    try {
      mocks.port.postMessage.mockImplementation((message) => {
        queueMicrotask(() => {
          if (message.command !== "publish") return
          emitHostMessage({
            command: "auditEvent",
            entry: {
              at: Date.now(),
              action: "snapshot_write",
              scope: "diagnostics",
              status: 200,
            },
          })
          emitHostMessage({
            command: "published",
            publicationId: message.publicationId,
            directory: "bridge/live",
          })
        })
      })
      assert.isDefined(configured.state)
      await service.publishBridgeState(configured.state)
      await vi.waitFor(() =>
        expect(mocks.appendLogHistory).toHaveBeenCalledOnce(),
      )
      await vi.advanceTimersByTimeAsync(2000)
      await vi.advanceTimersByTimeAsync(2000)

      expect(entries).toHaveLength(1000)
      expect(entries[0]).toMatchObject({ scope: "native_bridge" })
      expect(publishCount()).toBe(previousCount + 1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("revokes the bridge when its native permission or developer unlock is removed", async () => {
    mocks.unlocked = true
    await setup()
    await send({ action: "devBridge", operation: "enable", enabled: true })
    mocks.permissionsRemoved?.({ permissions: ["nativeMessaging"] })
    await vi.waitFor(() =>
      expect(mocks.port.postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ command: "revoke" }),
      ),
    )
    await vi.waitFor(() => expect(mocks.port.disconnect).toHaveBeenCalled())

    await send({ action: "devBridge", operation: "enable", enabled: true })
    const disconnectsBeforeUnlockRemoval =
      mocks.port.disconnect.mock.calls.length
    mocks.storageChanged?.(
      { aah_dev_features_unlocked: { newValue: false } },
      "local",
    )
    await vi.waitFor(() =>
      expect(mocks.port.disconnect.mock.calls.length).toBeGreaterThan(
        disconnectsBeforeUnlockRemoval,
      ),
    )
  })
})
