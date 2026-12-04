import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  DEV_BRIDGE_RAW_SESSION_KEY,
  DEV_BRIDGE_REVOCATION_KEY,
  DEV_BRIDGE_SESSION_KEY,
  DEV_BRIDGE_SNAPSHOT_KEY,
} from "~/services/devBridge/contracts"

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
          message: any,
          sender: { id: string },
          sendResponse: (value: any) => void,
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
  readRawBridgeAccount: mocks.readRawBridgeAccount,
  resolveRawBridgeAccountId: mocks.resolveRawBridgeAccountId,
  readRawBridgeAccounts: mocks.readRawBridgeAccounts,
}))

vi.mock("~/services/logging/logHistory", () => ({
  appendLogHistory: mocks.appendLogHistory,
}))

describe("native bridge background service", () => {
  let service: typeof import("~/services/devBridge/nativeHost")

  beforeEach(async () => {
    vi.resetModules()
    vi.clearAllMocks()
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

  async function send(message: Record<string, unknown>) {
    const listener = mocks.runtimeMessage
    if (!listener) throw new Error("runtime listener not registered")
    let response: unknown
    listener(message, { id: "test-extension-id" }, (value) => {
      response = value
    })
    await vi.waitFor(() => expect(response).toBeDefined())
    return response as Record<string, any>
  }

  function publishCount() {
    return mocks.port.postMessage.mock.calls.filter(
      ([message]) => message.command === "publish",
    ).length
  }

  function emitHostMessage(message: unknown) {
    for (const listener of mocks.port.onMessage.listeners) listener(message)
  }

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
    mocks.removeSessionStorageValues
      .mockResolvedValueOnce(true)
      .mockRejectedValueOnce(new Error("SESSION_REMOVE_FAILED"))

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
        let response: unknown
        mocks.runtimeMessage?.(
          { action: "devBridge", ...message },
          { id: "test-extension-id" },
          (value) => (response = value),
        )
        await vi.waitFor(() => expect(response).toBeDefined(), {
          timeout: 15_000,
        })
        return response as Record<string, any>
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
    expect(
      await send({
        action: "devBridge",
        operation: "setAccessPassword",
        password: "long-enough-password",
      }),
    ).toMatchObject({ success: true, hasAccessPassword: true })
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
    const settingsChange = new Promise<Record<string, any>>((resolve) => {
      mocks.runtimeMessage?.(
        {
          action: "devBridge",
          operation: "scope",
          scope: "accounts",
          allowed: true,
        },
        { id: "test-extension-id" },
        resolve,
      )
    })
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
    const settingsChange = new Promise<Record<string, any>>((resolve) => {
      mocks.runtimeMessage?.(
        {
          action: "devBridge",
          operation: "scope",
          scope: "accounts",
          allowed: true,
        },
        { id: "test-extension-id" },
        resolve,
      )
    })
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
    const settingsChange = new Promise<Record<string, any>>((resolve) => {
      mocks.runtimeMessage?.(
        {
          action: "devBridge",
          operation: "scope",
          scope: "accounts",
          allowed: true,
        },
        { id: "test-extension-id" },
        resolve,
      )
    })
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
    const readPublishedDiagnostics = async () => {
      const publish = mocks.port.postMessage.mock.calls
        .filter(([message]) => message.command === "publish")
        .map(([message]) => message)
        .at(-1) as { snapshots?: Record<string, unknown> } | undefined
      const encrypted = publish?.snapshots?.diagnostics as
        { iv?: unknown; ciphertext?: unknown } | undefined
      const encodedKey = mocks.sessionValues[DEV_BRIDGE_SNAPSHOT_KEY]
      if (
        typeof encodedKey !== "string" ||
        typeof encrypted?.iv !== "string" ||
        typeof encrypted.ciphertext !== "string"
      )
        throw new Error("Published diagnostics snapshot is unavailable")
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
      expect(await readPublishedDiagnostics()).toEqual({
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
      expect(await readPublishedDiagnostics()).toEqual({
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
