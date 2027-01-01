import { webcrypto } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  ManagedResourceError,
  type ManagedResourceRef,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import { cliProxyApiManagedResourceRegistration } from "~/services/apiAdapters/managedResources/cliProxyApi"
import {
  deleteWithLinkedChannelCleanup,
  finishLinkedChannelCleanup,
  getLinkedChannelCleanupSnapshot,
  getLinkedChannelCleanupTasks,
  prepareLinkedChannelCleanup,
  runLinkedChannelCleanup,
} from "~/services/managedSites/linkedChannelCleanup"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const getPendingLinkedChannelCleanupTasks = async () =>
  (await getLinkedChannelCleanupSnapshot()).pending

const mocks = vi.hoisted(() => ({
  siteType: "new-api" as ManagedResourceRef["siteType"],
  stored: new Map<string, unknown>(),
  list: vi.fn(),
  openKeys: vi.fn(),
  removeChannel: vi.fn(),
  accounts: vi.fn(),
  tokens: vi.fn(),
  config: vi.fn(),
  open: vi.fn(),
  sourceGet: vi.fn(),
  readFailure: 0,
  write: vi.fn(),
}))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    async get(key: string) {
      if (mocks.readFailure > 0) {
        mocks.readFailure -= 1
        throw new Error("readback offline")
      }
      return structuredClone(mocks.stored.get(key))
    }
    async set(key: string, value: unknown) {
      mocks.write()
      mocks.stored.set(key, structuredClone(value))
    }
  },
}))
vi.mock("~/services/accounts/accountStorage/accountQueries", () => ({
  accountQueries: { getAllAccounts: mocks.accounts },
}))
vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  createAccountApiRequestFromStoredAccount: () => ({ request: {} }),
}))
vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: () => ({
    account: {
      keyResourceManagement: {
        open: async () => ({
          resolveDefaultScope: async () => ({ scopeKey: "account" }),
          openCollection: async () => ({
            get: mocks.sourceGet,
            list: async () => ({
              items: (await mocks.tokens()).map((token: { id: number }) => ({
                ref: {
                  accountId: "account",
                  siteType: "new-api",
                  scopeKey: "account",
                  resourceId: String(token.id),
                },
                runtimeKey: { legacyTokenId: token.id },
              })),
            }),
          }),
        }),
      },
    },
  }),
}))
vi.mock("~/services/managedSites/configuration/runtimeConfig", () => ({
  getCurrentManagedSiteType: async () => mocks.siteType,
  getManagedSiteRuntimeConfigForType: async () => ({
    config: { baseUrl: "https://managed.example", adminToken: "fixture" },
  }),
  getCurrentManagedSiteRuntimeConfigStrict: async () => {
    const config = await mocks.config()
    return config ? { siteType: mocks.siteType, config } : null
  },
}))
vi.mock("~/services/apiAdapters/managedResources/registry", () => ({
  getManagedResourceRegistration: () => ({
    open: mocks.open,
  }),
}))

type Channel = {
  keys: string[]
  url: string
  fail?: boolean
  throwAfter?: boolean
}
let channels: Map<string, Channel>
const sourceUrl = "https://upstream.example/v1"
const ref = (id: string): ManagedResourceRef => ({
  siteType: mocks.siteType,
  kind: "channel",
  scopeKey: "https://managed.example",
  resourceId: id,
})
const input = {
  source: { accountId: "account", tokenId: 7 },
  baseUrl: sourceUrl,
  key: "sk-target-secret",
}
const prepare = () => prepareLinkedChannelCleanup(input)

beforeEach(() => {
  mocks.siteType = SITE_TYPES.NEW_API
  vi.clearAllMocks()
  vi.stubGlobal("crypto", webcrypto)
  mocks.stored.clear()
  mocks.readFailure = 0
  mocks.open.mockResolvedValue({
    list: mocks.list,
    openKeyCleanup: mocks.openKeys,
    delete: mocks.removeChannel,
  })
  channels = new Map([
    ["single", { keys: ["target-secret"], url: sourceUrl }],
    [
      "multi",
      {
        keys: ["retained", "sk-target-secret", "sk-target-secret"],
        url: sourceUrl,
      },
    ],
    ["unrelated", { keys: ["sk-target-secret"], url: "https://other.example" }],
  ])
  mocks.config.mockResolvedValue({ baseUrl: "https://managed.example" })
  mocks.accounts.mockResolvedValue([
    { id: "account", site_url: sourceUrl, site_type: SITE_TYPES.NEW_API },
  ])
  mocks.tokens.mockResolvedValue([])
  mocks.list.mockImplementation(async () => ({
    items: [...channels].map(([id, value]) => ({
      ref: ref(id),
      displayName: id,
      fields: [{ fieldId: "newApi.baseUrl", kind: "text", value: value.url }],
    })),
    total: channels.size,
  }))
  mocks.openKeys.mockImplementation(async (reference: ManagedResourceRef) => {
    const current = channels.get(reference.resourceId)
    if (!current) throw new ManagedResourceError({ code: "not_found" })
    return {
      baseUrls: [current.url],
      keys: [...current.keys],
      confirmedEmpty:
        reference.siteType === SITE_TYPES.CLI_PROXY_API &&
        current.keys.every((key) => !key.trim()),
      matchSourceKeyFormats: reference.siteType === SITE_TYPES.CLI_PROXY_API,
      allowEmptyKeys: reference.siteType === SITE_TYPES.CLI_PROXY_API,
      remove: async (indices: number[]) => {
        if (current.fail) throw new Error("offline")
        current.keys = current.keys.filter(
          (_, index) => !indices.includes(index),
        )
        if (current.throwAfter) throw new Error("response lost")
        return { outcome: "succeeded" }
      },
    }
  })
  mocks.removeChannel.mockImplementation(
    async (reference: ManagedResourceRef) => {
      const current = channels.get(reference.resourceId)!
      if (current.fail) throw new Error("offline")
      channels.delete(reference.resourceId)
      if (current.throwAfter) throw new Error("response lost")
      return { outcome: "succeeded" }
    },
  )
})

describe("linked channel cleanup", () => {
  it("reconciles a deleted source when its gateway differs from the account URL", async () => {
    const task = await prepareLinkedChannelCleanup({
      ...input,
      source: {
        accountId: "account",
        accountBaseUrl: "https://console.example",
        ref: {
          accountId: "account",
          siteType: SITE_TYPES.NEW_API,
          scopeKey: "account",
          resourceId: "7",
        },
      },
    })
    mocks.accounts.mockResolvedValue([
      {
        id: "account",
        site_url: "https://console.example",
        site_type: SITE_TYPES.NEW_API,
      },
    ])
    mocks.sourceGet.mockRejectedValue(
      new AccountKeyResourceError({ code: "not_found" }),
    )

    await runLinkedChannelCleanup(task!)

    expect(mocks.sourceGet).toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("retains pending work when source identity no longer matches its account", async () => {
    const task = await prepare()
    task!.source = {
      accountId: "account",
      ref: {
        accountId: "account",
        siteType: SITE_TYPES.SUB2API,
        scopeKey: "keys",
        resourceId: "7",
      },
    }
    mocks.stored.forEach((_value, key) => mocks.stored.set(key, [task]))
    await runLinkedChannelCleanup(task!)
    expect(mocks.sourceGet).not.toHaveBeenCalled()
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    task!.source = { accountId: "account" }
    mocks.stored.forEach((_value, key) => mocks.stored.set(key, [task]))
    await runLinkedChannelCleanup(task!)
    expect(mocks.tokens).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
  })

  it("keeps an ambiguous replacement pending if readback lost an unrelated key", async () => {
    channels = new Map([
      ["multi", { keys: ["target-secret", "retained"], url: sourceUrl }],
    ])
    const task = await prepare()
    const read = mocks.openKeys.getMockImplementation()!
    mocks.openKeys.mockImplementationOnce(async (ref: ManagedResourceRef) => ({
      ...(await read(ref)),
      remove: async () => {
        channels.get("multi")!.keys = ["different"]
        return { outcome: "uncertain" }
      },
    }))
    await finishLinkedChannelCleanup(task)
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
  })

  it.each(["present", "not_found", "unavailable"] as const)(
    "confirms native source absence only from not_found (%s)",
    async (state) => {
      const task = await prepareLinkedChannelCleanup({
        ...input,
        source: {
          accountId: "account",
          ref: {
            accountId: "account",
            siteType: SITE_TYPES.NEW_API,
            scopeKey: "keys",
            resourceId: "7",
          },
        },
      })
      if (state === "present") mocks.sourceGet.mockResolvedValue({})
      else
        mocks.sourceGet.mockRejectedValue(
          new AccountKeyResourceError({ code: state }),
        )
      if (state === "unavailable")
        await expect(runLinkedChannelCleanup(task!)).rejects.toThrow()
      else await runLinkedChannelCleanup(task!)
      expect(await getLinkedChannelCleanupTasks()).toHaveLength(
        state === "not_found" ? 0 : 1,
      )
      if (state !== "not_found")
        expect(mocks.removeChannel).not.toHaveBeenCalled()
    },
  )

  it("rejects unreadable source keys and unsupported cleanup workspaces before deletion", async () => {
    await expect(
      prepareLinkedChannelCleanup({ ...input, key: "sk-****" }),
    ).rejects.toMatchObject({
      name: "LinkedChannelCleanupPrepareError",
      reason: "source_key_unavailable",
      failure: { code: "unavailable" },
    })
    mocks.open.mockResolvedValue({ list: mocks.list })
    await expect(prepare()).rejects.toMatchObject({
      name: "LinkedChannelCleanupPrepareError",
      reason: "unsupported",
      failure: { code: "unavailable" },
    })
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it.each([
    ["permission_denied", "permission_denied"],
    ["authentication_failed", "authentication_failed"],
    ["unavailable", "unavailable"],
  ] as const)(
    "classifies pre-delete %s failures from deleteWithLinkedChannelCleanup",
    async (code, expectedReason) => {
      mocks.openKeys.mockRejectedValueOnce(new ManagedResourceError({ code }))
      const deleteSource = vi.fn()
      await expect(
        deleteWithLinkedChannelCleanup(input, deleteSource),
      ).rejects.toMatchObject({
        name: "LinkedChannelCleanupPrepareError",
        reason: expectedReason,
        failure: { code },
      })
      expect(deleteSource).not.toHaveBeenCalled()
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  it.each(["configuration_required", "invalid_configuration"] as const)(
    "keeps the source and identifies New API workspace error %s before retry",
    async (code) => {
      mocks.open.mockRejectedValueOnce(new ManagedResourceError({ code }))
      const deleteSource = vi.fn()
      await expect(
        deleteWithLinkedChannelCleanup(input, deleteSource),
      ).rejects.toMatchObject({
        reason: "configuration_unavailable",
        failure: { code },
      })
      expect(deleteSource).not.toHaveBeenCalled()
      expect(mocks.list).not.toHaveBeenCalled()
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
      await expect(
        deleteWithLinkedChannelCleanup(input, deleteSource),
      ).resolves.toEqual({ pendingTargetsCount: 0 })
      expect(deleteSource).toHaveBeenCalledOnce()
    },
  )

  it("treats a failed strict managed-site read as an unavailable configuration", async () => {
    mocks.config.mockRejectedValueOnce(new Error("settings unreadable"))
    const deleteSource = vi.fn()

    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({
      reason: "configuration_unavailable",
      failure: { code: "unavailable" },
    })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("normalizes managed-resource configuration-read and unexpected errors", async () => {
    const deleteSource = vi.fn()
    mocks.open.mockRejectedValueOnce(
      new ManagedResourceError({
        code: "unavailable",
        recoveryHint: "configuration_read_failed",
      }),
    )
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({
      reason: "configuration_unavailable",
      failure: { code: "unavailable" },
    })
    expect(deleteSource).not.toHaveBeenCalled()

    mocks.open.mockRejectedValueOnce(new Error("workspace unavailable"))
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({
      reason: "unavailable",
      failure: { code: "unavailable" },
    })
    expect(deleteSource).not.toHaveBeenCalled()
  })

  it("keeps the source on local save failure and accepts a retry", async () => {
    const deleteSource = vi.fn()
    mocks.write.mockImplementationOnce(() => {
      throw new Error("local storage full")
    })
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({ reason: "save_failed" })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).resolves.toEqual({ pendingTargetsCount: 0 })
    expect(deleteSource).toHaveBeenCalledOnce()
  })

  it("distinguishes interactive verification from missing permissions before deleting", async () => {
    mocks.openKeys.mockRejectedValueOnce(
      new ManagedResourceError({
        code: "permission_denied",
        recoveryHint: "interactive_verification",
      }),
    )
    const deleteSource = vi.fn()
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({
      reason: "interactive_verification",
    })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("reports remaining pending targets after source deletion completes", async () => {
    channels.get("multi")!.fail = true
    const result = await deleteWithLinkedChannelCleanup(input, vi.fn())
    expect(result).toEqual({
      pendingTaskId: atIndex(await getPendingLinkedChannelCleanupTasks(), 0).id,
      pendingTargetsCount: 1,
      siteType: SITE_TYPES.NEW_API,
    })
    expect(await getPendingLinkedChannelCleanupTasks()).toHaveLength(1)
  })

  it("reports zero pending targets when cleanup finishes or is skipped", async () => {
    await expect(
      deleteWithLinkedChannelCleanup(null, vi.fn()),
    ).resolves.toEqual({ pendingTargetsCount: 0 })
    await expect(
      deleteWithLinkedChannelCleanup(input, vi.fn()),
    ).resolves.toEqual({ pendingTargetsCount: 0 })
  })

  it("reports saved targets when execution fails but the final read succeeds", async () => {
    const task = await prepare()
    mocks.open.mockRejectedValueOnce(new Error("workspace offline"))
    await expect(finishLinkedChannelCleanup(task)).resolves.toEqual({
      pendingTaskId: task?.id,
      pendingTargetsCount: 2,
      siteType: SITE_TYPES.NEW_API,
    })
    const pending = await getPendingLinkedChannelCleanupTasks()
    expect(pending).toMatchObject([{ sourceDeleted: true }])
    await runLinkedChannelCleanup(atIndex(pending, 0))
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("reports source deletion while marking cleanup readback as unconfirmed", async () => {
    channels = new Map([
      ["single", { keys: ["target-secret"], url: sourceUrl }],
    ])
    const task = await prepare()
    mocks.readFailure = 2
    await expect(finishLinkedChannelCleanup(task)).resolves.toEqual({
      pendingTargetsCount: 0,
      cleanupStatus: "unconfirmed",
    })
  })

  it("retains an ambiguous delete until readback confirms the intended key disappeared", async () => {
    channels = new Map([
      ["single", { keys: ["target-secret"], url: sourceUrl }],
    ])
    const task = await prepare()
    mocks.removeChannel.mockResolvedValueOnce({ outcome: "uncertain" })
    await finishLinkedChannelCleanup(task)
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
    const read = mocks.openKeys.getMockImplementation()!
    mocks.openKeys
      .mockImplementationOnce(read)
      .mockRejectedValueOnce(new Error("readback offline"))
    mocks.removeChannel.mockResolvedValueOnce({ outcome: "uncertain" })
    await runLinkedChannelCleanup(task!)
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
  })

  it("accumulates matching channels across inventory pages", async () => {
    const page = await mocks.list()
    mocks.list.mockClear()
    mocks.list
      .mockResolvedValueOnce({
        items: page.items.slice(0, 1),
        total: 3,
        nextCursor: "next",
      })
      .mockResolvedValueOnce({ items: page.items.slice(1), total: 3 })
    const task = await prepare()
    expect(task?.targets.map(({ name }) => name)).toEqual(["single", "multi"])
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(atIndex(mocks.list.mock.calls, 1)[0]).toEqual({ cursor: "next" })
  })

  it("skips an empty CLIProxyAPI OpenAI Compatibility row at the source URL", async () => {
    mocks.siteType = SITE_TYPES.CLI_PROXY_API
    channels.get("single")!.keys = ["sk-target-secret"]
    channels.set("empty-compatibility", { keys: [], url: sourceUrl })

    const task = await prepare()

    expect(task?.targets.map(({ name }) => name)).toEqual(["single", "multi"])
  })

  it("skips an empty CLIProxyAPI scalar key row", async () => {
    mocks.siteType = SITE_TYPES.CLI_PROXY_API
    channels.get("single")!.keys = ["sk-target-secret"]
    channels.set("empty-scalar", { keys: [""], url: sourceUrl })

    const task = await prepare()
    expect(task?.targets.map(({ name }) => name)).toEqual(["single", "multi"])
  })

  it.each(
    [[], [""], ["target-secret", " "], ["sk-****"]].map((keys) => ({ keys })),
  )(
    "preserves the source when a New API channel has unreadable keys $keys",
    async ({ keys }) => {
      channels.set("incomplete", { keys, url: sourceUrl })
      const deleteSource = vi.fn()
      await expect(
        deleteWithLinkedChannelCleanup(input, deleteSource),
      ).rejects.toMatchObject({
        failure: { code: "unavailable" },
      })
      expect(deleteSource).not.toHaveBeenCalled()
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  it("rejects a repeated inventory cursor without saving incomplete work", async () => {
    mocks.list.mockResolvedValue({ items: [], nextCursor: "repeated" })
    await expect(prepare()).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("does not equate removing a local account with deleting its upstream key", async () => {
    const task = await prepare()
    mocks.accounts.mockResolvedValue([])
    await runLinkedChannelCleanup(task!)
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
  })

  it("releases stalled workspace opens so pending cleanup can be retried", async () => {
    const task = await prepare()
    vi.useFakeTimers()
    try {
      mocks.open.mockImplementationOnce(() => new Promise(() => {}))
      const pending = runLinkedChannelCleanup(task!, true)
      const rejection = expect(pending).rejects.toThrow()
      await vi.advanceTimersByTimeAsync(30_000)
      await rejection
      expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
      expect(atIndex(mocks.open.mock.calls, 1)[0].signal.aborted).toBe(true)
      await runLinkedChannelCleanup(task!)
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it.each([false, true])(
    "accepts confirmed cleanup without a redundant read (multi-key: %s)",
    async (multiKey) => {
      channels = new Map([
        [
          "target",
          {
            keys: multiKey ? ["target-secret", "retained"] : ["target-secret"],
            url: sourceUrl,
          },
        ],
      ])
      const read = mocks.openKeys.getMockImplementation()!
      const removeChannel = mocks.removeChannel.getMockImplementation()!
      let confirmed = false
      mocks.openKeys.mockImplementation(
        async (reference: ManagedResourceRef) => {
          if (confirmed) throw new Error("readback unavailable")
          const current = await read(reference)
          const remove = current.remove
          current.remove = async (indices: number[]) => {
            const result = await remove(indices)
            confirmed = true
            return result
          }
          return current
        },
      )
      mocks.removeChannel.mockImplementation(
        async (reference: ManagedResourceRef) => {
          const result = await removeChannel(reference)
          confirmed = true
          return result
        },
      )
      await finishLinkedChannelCleanup(await prepare())
      expect(confirmed).toBe(true)
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
      expect(mocks.openKeys).toHaveBeenCalledTimes(2)
    },
  )
  it("serializes cleanup of different source keys in the same channel", async () => {
    channels = new Map([
      [
        "multi",
        {
          keys: ["target-secret", "second-secret", "retained"],
          url: sourceUrl,
        },
      ],
    ])
    const first = await prepare()
    const second = await prepareLinkedChannelCleanup({
      ...input,
      key: "second-secret",
      source: { accountId: "account", tokenId: 8 },
    })
    await Promise.all([
      finishLinkedChannelCleanup(first),
      finishLinkedChannelCleanup(second),
    ])
    expect(channels.get("multi")?.keys).toEqual(["retained"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })
  it("reads detail when cleanup URLs are absent, regardless of misleading display fields", async () => {
    mocks.list.mockResolvedValue({
      items: [
        {
          ref: ref("multi"),
          displayName: "multi",
          fields: [
            {
              fieldId: "baseURL",
              kind: "text",
              value: "https://display.example",
            },
          ],
        },
      ],
      total: 1,
    })
    const task = await prepare()
    expect(mocks.openKeys).toHaveBeenCalledWith(ref("multi"), expect.anything())
    expect(task?.targets.map(({ ref }) => ref.resourceId)).toEqual(["multi"])
  })

  it("skips an explicitly unrelated cleanup URL without reading credentials", async () => {
    mocks.list.mockResolvedValue({
      items: [
        {
          ref: ref("multi"),
          displayName: "multi",
          keyCleanupBaseUrls: ["https://other.example"],
          fields: [{ fieldId: "baseURL", kind: "text", value: sourceUrl }],
        },
      ],
      total: 1,
    })
    expect(await prepare()).toBeNull()
    expect(mocks.openKeys).not.toHaveBeenCalled()
  })

  it("collects all matching channels and persists no plaintext credentials", async () => {
    const task = await prepare()
    expect(task?.targets.map((target) => target.ref.resourceId)).toEqual([
      "single",
      "multi",
    ])
    expect(JSON.stringify(await getLinkedChannelCleanupTasks())).not.toContain(
      "target-secret",
    )
    expect(mocks.removeChannel).not.toHaveBeenCalled()
  })
  it("deletes single-key channels, removes all duplicate matching entries and retains other channels", async () => {
    await finishLinkedChannelCleanup(await prepare())
    expect(channels.has("single")).toBe(false)
    expect(channels.get("multi")?.keys).toEqual(["retained"])
    expect(channels.get("unrelated")?.keys).toEqual(["sk-target-secret"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })
  it.each([{ urls: [] }, { urls: ["https://primary.example", sourceUrl] }])(
    "reads matching credentials when summary endpoints are $urls",
    async ({ urls }) => {
      mocks.list.mockResolvedValue({
        items: [
          {
            ref: ref("multi"),
            displayName: "multi",
            keyCleanupBaseUrls: urls,
            fields: [
              {
                fieldId: "octopus.baseUrl",
                kind: "text",
                value: urls[0] ?? "",
              },
            ],
          },
        ],
        total: 1,
      })
      await finishLinkedChannelCleanup(await prepare())
      expect(channels.get("multi")?.keys).toEqual(["retained"])
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )
  it.each(
    [["9da9e8325a"], ["9da9e8325a", "21849da930"]].map((keys) => ({ keys })),
  )(
    "keeps rejected native cleanup retryable while the source ref remains in $keys",
    async ({ keys }) => {
      mocks.list.mockResolvedValue({
        items: [{ ref: ref("relay"), displayName: "Relay" }],
      })
      const remove = vi.fn().mockRejectedValue(new Error("denied"))
      mocks.removeChannel.mockImplementation(remove)
      mocks.openKeys.mockImplementation(async () => ({
        baseUrls: [sourceUrl],
        keys,
        keyRefs: keys,
        remove,
      }))
      await finishLinkedChannelCleanup(await prepare())
      const pending = await getPendingLinkedChannelCleanupTasks()
      expect(pending).toHaveLength(1)
      expect(remove).toHaveBeenCalledOnce()
      remove.mockResolvedValue({ outcome: "succeeded" })
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(remove).toHaveBeenCalledTimes(2)
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  it.each([
    { reason: "missing", refs: [] },
    { reason: "invalid", refs: ["broken"] },
    { reason: "duplicate", refs: ["59dfc7686e", "59dfc7686e"] },
  ])("preserves the source when native refs are $reason", async ({ refs }) => {
    mocks.siteType = SITE_TYPES.MAGPIE
    const deleteSource = vi.fn()
    mocks.list.mockResolvedValue({
      items: [
        {
          ref: { ...ref("relay"), siteType: SITE_TYPES.MAGPIE },
          displayName: "Relay",
        },
      ],
    })
    mocks.openKeys.mockResolvedValue({
      baseUrls: [sourceUrl],
      keys: refs.length ? refs : ["59dfc7686e"],
      keyRefs: refs,
    })
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it.each([
    {
      sourceType: SITE_TYPES.NEW_API,
      key: "target-secret",
      nativeRef: "59dfc7686e",
      matches: true,
    },
    {
      sourceType: SITE_TYPES.NEW_API,
      key: "sk-target-secret",
      nativeRef: "9da9e8325a",
      matches: true,
    },
    {
      sourceType: SITE_TYPES.SUB2API,
      key: "target-secret",
      nativeRef: "59dfc7686e",
      matches: false,
    },
  ])(
    "matches Magpie import formatting only for optional-prefix sources ($sourceType, $nativeRef)",
    async ({ sourceType, key, nativeRef, matches }) => {
      mocks.siteType = SITE_TYPES.MAGPIE
      mocks.list.mockResolvedValue({
        items: [
          {
            ref: { ...ref("relay"), siteType: SITE_TYPES.MAGPIE },
            displayName: "Relay",
          },
        ],
      })
      const keyRefs = [nativeRef]
      const remove = vi
        .fn()
        .mockRejectedValueOnce(new Error("denied"))
        .mockResolvedValue({ outcome: "succeeded" })
      mocks.openKeys.mockResolvedValue({
        baseUrls: [sourceUrl],
        keys: keyRefs,
        keyRefs,
        remove,
      })
      const task = await prepareLinkedChannelCleanup({
        ...input,
        key,
        source: {
          accountId: "account",
          ref: {
            accountId: "account",
            siteType: sourceType,
            scopeKey: "keys",
            resourceId: "7",
          },
        },
      })
      expect(Boolean(task)).toBe(matches)
      if (!matches) return
      await finishLinkedChannelCleanup(task)
      const pending = await getPendingLinkedChannelCleanupTasks()
      expect(pending).toHaveLength(1)
      expect(JSON.stringify(pending)).not.toContain("target-secret")
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(remove).toHaveBeenCalledTimes(2)
      expect(await getPendingLinkedChannelCleanupTasks()).toEqual([])
    },
  )
  it("matches and removes Magpie-native refs without re-reading ambiguous secrets", async () => {
    channels = new Map([
      ["multi", { keys: ["opaque-key-ref", "retained-ref"], url: sourceUrl }],
    ])
    mocks.list.mockResolvedValue({
      items: [{ ref: ref("multi"), displayName: "Relay" }],
      total: 1,
    })
    mocks.openKeys.mockImplementation(async (reference: ManagedResourceRef) => {
      const current = channels.get(reference.resourceId)!
      return {
        baseUrls: [current.url],
        keys: [...current.keys],
        keyRefs: ["9da9e8325a", "21849da930"],
        remove: async (indices: readonly number[]) => {
          current.keys = current.keys.filter(
            (_, index) => !indices.includes(index),
          )
          return { outcome: "succeeded" }
        },
      }
    })
    await finishLinkedChannelCleanup(await prepare())
    expect(channels.get("multi")?.keys).toEqual(["retained-ref"])
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("keeps only failed targets and retries using durable fingerprints after source deletion", async () => {
    const task = await prepare()
    channels.get("multi")!.fail = true
    await finishLinkedChannelCleanup(task)
    const pending = await getLinkedChannelCleanupTasks()
    expect(
      atIndex(pending, 0).targets.map((target) => target.ref.resourceId),
    ).toEqual(["multi"])
    channels.get("multi")!.fail = false
    await runLinkedChannelCleanup(atIndex(pending, 0))
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    expect(mocks.removeChannel).toHaveBeenCalledTimes(1)
  })
  it("reconciles a lost delete/update response by readback without replay", async () => {
    channels.get("single")!.throwAfter = true
    channels.get("multi")!.throwAfter = true
    await finishLinkedChannelCleanup(await prepare())
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    expect(mocks.removeChannel).toHaveBeenCalledTimes(1)
  })
  it("keeps a successful native result pending until both target fingerprints disappear", async () => {
    mocks.siteType = SITE_TYPES.CLI_PROXY_API
    mocks.open.mockResolvedValue({
      list: mocks.list,
      openKeyCleanup: mocks.openKeys,
      delete: mocks.removeChannel,
      cleanupSuccessRequiresReadback: true,
    })
    channels = new Map([
      ["single", { keys: ["sk-target-secret"], url: sourceUrl }],
    ])
    mocks.openKeys.mockImplementation(async (reference: ManagedResourceRef) => {
      const current = channels.get(reference.resourceId)!
      return {
        baseUrls: [current.url],
        keys: [...current.keys],
        matchSourceKeyFormats: true,
        remove: async () => ({ outcome: "succeeded" }),
      }
    })
    mocks.removeChannel.mockResolvedValue({ outcome: "succeeded" })

    await finishLinkedChannelCleanup(await prepare())

    expect(channels.get("single")?.keys).toEqual(["sk-target-secret"])
    expect(await getPendingLinkedChannelCleanupTasks()).toMatchObject([
      { sourceDeleted: true, targets: [{ ref: { resourceId: "single" } }] },
    ])
  })
  it("does not clean channels if an interrupted source deletion is not confirmed", async () => {
    const task = (await prepare())!
    mocks.tokens.mockResolvedValue([{ id: 7 }])
    await runLinkedChannelCleanup(task)
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    expect(channels.get("multi")?.keys).toHaveLength(3)
    mocks.tokens.mockResolvedValue([])
    await runLinkedChannelCleanup(task)
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })
  it("preserves changed source URLs and replacement credentials", async () => {
    const task = await prepare()
    channels.get("single")!.url = "https://changed.example"
    channels.get("multi")!.keys = ["replacement"]
    await finishLinkedChannelCleanup(task)
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    expect(channels.get("multi")?.keys).toEqual(["replacement"])
    expect(
      atIndex(await getLinkedChannelCleanupTasks(), 0).targets,
    ).toHaveLength(1)
  })
  it("does not delete a channel when another credential was added after inspection", async () => {
    const task = await prepare()
    channels.get("single")!.keys.push("new-key")
    await finishLinkedChannelCleanup(task)
    expect(channels.get("single")?.keys).toEqual(["new-key"])
    expect(mocks.removeChannel).not.toHaveBeenCalled()
  })
  it("fails preparation on incomplete or masked inventories before saving a deletion plan", async () => {
    mocks.list.mockResolvedValueOnce({ items: [], total: 4 })
    await expect(prepare()).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    channels.get("multi")!.keys = ["sk-****"]
    await expect(prepare()).rejects.toMatchObject({
      failure: { code: "unavailable" },
    })
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })
  it("keeps the source when the selected configuration is unavailable and accepts a retry", async () => {
    const deleteSource = vi.fn()
    mocks.config.mockResolvedValueOnce(null)
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({ reason: "configuration_unavailable" })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(mocks.list).not.toHaveBeenCalled()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).resolves.toEqual({ pendingTargetsCount: 0 })
    expect(deleteSource).toHaveBeenCalledOnce()
    expect(mocks.removeChannel).toHaveBeenCalledOnce()
  })
})

describe("CLIProxyAPI scalar linked cleanup", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it.each([
    { key: "", blocked: false },
    { key: "sk-target-secret", blocked: true },
    { key: "sk-****", blocked: true },
  ])(
    "skips only anonymous Gemini rows with a shared locator ($key)",
    async ({ key, blocked }) => {
      mocks.siteType = SITE_TYPES.CLI_PROXY_API
      mocks.open.mockImplementation(() =>
        cliProxyApiManagedResourceRegistration.open(),
      )
      const kind = "gemini-api-key"
      const shared = { "base-url": sourceUrl, prefix: "same", "api-key": key }
      const siblings = [
        { ...shared, headers: { "Header-A": "1" } },
        { ...shared, headers: { "Header-B": "2" } },
      ]
      const rows = [
        ...siblings,
        { ...shared, prefix: "target", "api-key": input.key },
      ]
      const writes: string[] = []
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = new URL(url).pathname.split("/").at(-1)!
        if (init.method === "GET")
          return Response.json({ [family]: family === kind ? rows : [] })
        writes.push(init.method!)
        if (init.method === "DELETE")
          rows.splice(Number(new URL(url).searchParams.get("index")), 1)
        return Response.json({ status: "ok" })
      })
      const workspace = await cliProxyApiManagedResourceRegistration.open()
      const inventory = await workspace.list()
      expect(inventory.items).toHaveLength(3)
      await expect(
        workspace.get(atIndex(inventory.items, 0).ref),
      ).rejects.toMatchObject({ failure: { code: "validation_failed" } })
      const deleteSource = vi.fn()
      const deletion = deleteWithLinkedChannelCleanup(input, deleteSource)
      if (blocked) {
        await expect(deletion).rejects.toMatchObject({
          failure: { code: "validation_failed" },
        })
        expect(deleteSource).not.toHaveBeenCalled()
        expect(writes).toEqual([])
        expect(rows).toHaveLength(3)
      } else {
        await deletion
        expect(deleteSource).toHaveBeenCalledOnce()
        expect(writes).toEqual(["DELETE"])
        expect(rows).toEqual(siblings)
      }
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )
})

describe("CLIProxyAPI linked cleanup readback", () => {
  const compatibility = "openai-compatibility"
  const provider = (...keys: string[]) => ({
    name: "Shared",
    "base-url": sourceUrl,
    "api-key-entries": keys.map((key) => ({ "api-key": key })),
  })

  beforeEach(() => {
    mocks.siteType = SITE_TYPES.CLI_PROXY_API
    mocks.open.mockImplementation(() =>
      cliProxyApiManagedResourceRegistration.open(),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  const source = {
    accountId: "account",
    ref: {
      accountId: "account",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "keys",
      resourceId: "7",
    },
  }
  const raw = "target-secret"

  it.each([
    { status: 400, duplicates: false },
    { status: 503, duplicates: false },
    { status: 400, duplicates: true },
    { status: 503, duplicates: true },
  ])(
    "retries a cleanup after its $status write and successful removal of a retained credential ($duplicates)",
    async ({ status, duplicates }) => {
      const otherKey = "sk-second-secret"
      const original = duplicates
        ? [provider(input.key, otherKey, otherKey, "", "keep", "")]
        : [provider(input.key, otherKey)]
      let rows = original
      let rejectNext = true
      const writes: string[] = []
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = url.pathname.split("/").at(-1)!
        if (init.method === "GET")
          return Response.json({
            [family]: family === compatibility ? rows : [],
          })
        writes.push(init.method!)
        if (rejectNext) {
          rejectNext = false
          return Response.json({}, { status })
        }
        if (init.method === "DELETE") rows = []
        else rows = [JSON.parse(String(init.body)).value]
        return Response.json({ status: "ok" })
      })
      await deleteWithLinkedChannelCleanup({ ...input, source }, async () => {})
      expect(rows).toEqual(original)
      const firstPending = await getPendingLinkedChannelCleanupTasks()
      expect(firstPending).toHaveLength(1)
      const firstTarget = atIndex(atIndex(firstPending, 0).targets, 0)
      if (status === 400) {
        expect(firstTarget.retainedSlotHashes).toBeUndefined()
        expect(firstTarget.removalSlotHashes).toBeUndefined()
      } else {
        expect(firstTarget.retainedSlotHashes).toHaveLength(duplicates ? 5 : 1)
        expect(firstTarget.removalSlotHashes).toHaveLength(1)
      }

      await deleteWithLinkedChannelCleanup(
        {
          ...input,
          key: otherKey,
          source: { ...source, ref: { ...source.ref, resourceId: "8" } },
        },
        async () => {},
      )
      expect(rows).toEqual(
        duplicates
          ? [provider(input.key, "", "keep", "")]
          : [provider(input.key)],
      )
      const pending = await getPendingLinkedChannelCleanupTasks()
      expect(pending).toHaveLength(1)
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(rows).toEqual(duplicates ? [provider("", "keep", "")] : [])
      expect(writes).toEqual([
        "PATCH",
        "PATCH",
        duplicates ? "PATCH" : "DELETE",
      ])
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  it("refreshes retained slots when an uncertain write left the target present", async () => {
    let rows = [provider(input.key, "keep")]
    let rejectNext = true
    const writes: string[] = []
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      const family = url.pathname.split("/").at(-1)!
      if (init.method === "GET")
        return Response.json({
          [family]: family === compatibility ? rows : [],
        })
      writes.push(init.method!)
      if (rejectNext) {
        rejectNext = false
        return Response.json({}, { status: 503 })
      }
      rows = [JSON.parse(String(init.body)).value]
      return Response.json({ status: "ok" })
    })
    await deleteWithLinkedChannelCleanup({ ...input, source }, async () => {})
    expect(rows).toEqual([provider(input.key, "keep")])
    const [pending] = await getPendingLinkedChannelCleanupTasks()
    if (!pending) throw new Error("Expected pending cleanup task")

    rows = [provider(input.key, "rotated")]
    await runLinkedChannelCleanup(pending)

    expect(rows).toEqual([provider("rotated")])
    expect(writes).toEqual(["PATCH", "PATCH"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it.each([
    [SITE_TYPES.NEW_API, raw, input.key, true],
    [SITE_TYPES.NEW_API, input.key, raw, true],
    [SITE_TYPES.SUB2API, raw, input.key, false],
  ] as const)(
    "retries a legacy %s task with only the original hash (%s to %s)",
    async (siteType, original, replacement, equivalent) => {
      let rows = [provider(original)]
      const writes: string[] = []
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = url.pathname.split("/").at(-1)!
        if (init.method === "GET")
          return Response.json({
            [family]: family === compatibility ? rows : [],
          })
        writes.push(family + " " + init.method)
        rows = []
        return Response.json({ status: "ok" })
      })
      const task = await prepareLinkedChannelCleanup({
        ...input,
        key: original,
        source: { ...source, ref: { ...source.ref, siteType } },
      })
      if (!task) throw new Error("Expected an original cleanup target")
      delete task.alternateKeyHash
      delete task.readableCollections
      task.sourceDeleted = true
      mocks.stored.forEach((_value, key) => mocks.stored.set(key, [task]))

      rows = [{ ...provider(replacement), name: "Moved" }]
      await runLinkedChannelCleanup(task)
      expect(writes).toEqual([])
      expect(await getPendingLinkedChannelCleanupTasks()).toMatchObject(
        equivalent ? [task] : [],
      )
      if (!equivalent) return

      rows = [provider(replacement)]
      await runLinkedChannelCleanup(task)
      expect(writes).toEqual([compatibility + " DELETE"])
      expect(rows).toEqual([])
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  it("persists newly readable collections while a sibling is still pending", async () => {
    const added = ["vertex-api-key", "xai-api-key", "interactions-api-key"]
    let release!: () => void
    const sibling = new Promise<void>((resolve) => {
      release = resolve
    })
    let rows = [provider(input.key, "keep")]
    let written = false
    let held = false
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      const kind = url.pathname.split("/").at(-1)!
      if (init.method !== "GET") {
        rows = [JSON.parse(String(init.body)).value]
        written = true
        return Response.json({ status: "ok" })
      }
      if (!written && added.includes(kind))
        return Response.json({}, { status: 404 })
      if (written && kind === "codex-api-key") {
        held = true
        await sibling
      }
      return Response.json({ [kind]: kind === compatibility ? rows : [] })
    })
    const cleanup = deleteWithLinkedChannelCleanup(
      { ...input, source },
      async () => {},
    )
    try {
      await vi.waitFor(async () => {
        expect(held).toBe(true)
        const [saved] = await getLinkedChannelCleanupTasks()
        expect(saved?.readableCollections).toEqual(
          expect.arrayContaining(added),
        )
      })
      expect(await getPendingLinkedChannelCleanupTasks()).toEqual([])
    } finally {
      release()
      await cleanup
    }
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("keeps newly readable collections when their first proof save fails", async () => {
    let rows = [provider(input.key, "keep")]
    let patched = false
    let hideVertex = false
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      const family = url.pathname.split("/").at(-1)!
      if (init.method !== "GET") {
        rows = [JSON.parse(String(init.body)).value]
        patched = true
        return Response.json({ status: "ok" })
      }
      if (family === "vertex-api-key" && (!patched || hideVertex))
        return Response.json({}, { status: 404 })
      if (family === "vertex-api-key") return Response.json({ [family]: [] })
      return Response.json({ [family]: family === compatibility ? rows : [] })
    })
    const originalSet = mocks.stored.set.bind(mocks.stored)
    let failed = false
    mocks.stored.set = ((key: string, value: unknown) => {
      const hasReadableCollections =
        Array.isArray(value) &&
        value.some(
          (task) =>
            task &&
            typeof task === "object" &&
            Array.isArray(
              (task as { readableCollections?: unknown }).readableCollections,
            ) &&
            (
              task as { readableCollections: unknown[] }
            ).readableCollections.includes("vertex-api-key"),
        )
      if (hasReadableCollections && !failed) {
        failed = true
        throw new Error("persist proof")
      }
      return originalSet(key, value)
    }) as typeof mocks.stored.set
    try {
      await deleteWithLinkedChannelCleanup({ ...input, source }, async () => {})
    } finally {
      mocks.stored.set = originalSet
    }
    expect(failed).toBe(true)
    const [pending] = await getPendingLinkedChannelCleanupTasks()
    if (!pending) throw new Error("Expected pending cleanup task")
    expect(pending.readableCollections).toContain("vertex-api-key")
    hideVertex = true
    await runLinkedChannelCleanup(pending)
    expect(await getPendingLinkedChannelCleanupTasks()).toEqual([pending])
  })

  it("remembers a late successful read even when a sibling fails first", async () => {
    let rows = [provider(input.key, "keep")]
    let attempt = 0
    const events: string[] = []
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      const family = url.pathname.split("/").at(-1)!
      if (init.method !== "GET") {
        rows = [JSON.parse(String(init.body)).value]
        attempt = 1
        return Response.json({ status: "ok" })
      }
      if (family === "codex-api-key" && attempt === 1) {
        events.push("Codex 503")
        return Response.json({}, { status: 503 })
      }
      if (family === "vertex-api-key") {
        if (attempt === 0 || attempt === 2)
          return Response.json({}, { status: 404 })
        if (attempt === 1) {
          await new Promise<void>((resolve) => setImmediate(resolve))
          events.push("Vertex 200")
        }
      }
      return Response.json({ [family]: family === compatibility ? rows : [] })
    })
    await deleteWithLinkedChannelCleanup({ ...input, source }, async () => {})
    expect(events).toEqual(["Codex 503", "Vertex 200"])
    const pending = await getPendingLinkedChannelCleanupTasks()
    expect(pending).toHaveLength(1)
    attempt = 2
    await runLinkedChannelCleanup(atIndex(pending, 0))
    expect(await getPendingLinkedChannelCleanupTasks()).toEqual(pending)
    attempt = 3
    await runLinkedChannelCleanup(atIndex(pending, 0))
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it.each(["vertex-api-key", "xai-api-key", "interactions-api-key"])(
    "distinguishes a missing %s endpoint from losing a previously readable collection",
    async (kind) => {
      for (const order of ["first", "retry", "newly supported", "old"]) {
        let rows = [provider(input.key, "keep")]
        let moved = false
        const statuses: number[] = []
        const writes: string[] = []
        const deleteSource = vi.fn(async () => {})
        let status = order === "old" || order === "newly supported" ? 404 : 200
        vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
          const family = url.pathname.split("/").at(-1)!
          if (init.method !== "GET") {
            writes.push(family + " " + init.method)
            rows = [JSON.parse(String(init.body)).value]
            moved = order !== "old"
            status = order === "first" || order === "old" ? 404 : 200
            return Response.json({ status: "ok" })
          }
          if (family === kind) {
            statuses.push(status)
            if (status === 404) return Response.json({}, { status })
            return Response.json({
              [kind]: moved ? [{ "base-url": sourceUrl, "api-key": raw }] : [],
            })
          }
          return Response.json({
            [family]: family === compatibility ? rows : [],
          })
        })
        await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
        if (order === "old") {
          expect(statuses).toEqual([404, 404])
        } else {
          const pending = await getPendingLinkedChannelCleanupTasks()
          expect(pending, order).toMatchObject([{ sourceDeleted: true }])
          status = order === "first" ? 200 : 404
          await runLinkedChannelCleanup(atIndex(pending, 0))
          expect(await getPendingLinkedChannelCleanupTasks(), order).toEqual(
            pending,
          )
          status = 200
          moved = false
          await runLinkedChannelCleanup(atIndex(pending, 0))
          expect(statuses).toEqual([
            order === "newly supported" ? 404 : 200,
            order === "first" ? 404 : 200,
            order === "first" ? 200 : 404,
            200,
          ])
        }
        expect(await getLinkedChannelCleanupTasks()).toEqual([])
        expect(deleteSource).toHaveBeenCalledOnce()
        expect(writes).toEqual([compatibility + " PATCH"])
        expect(rows).toEqual([provider("keep")])
      }
    },
  )

  it.each(["moved", "masked", 404, 503])(
    "requires readable same-endpoint inventory across collections before clearing the last target (%s)",
    async (condition) => {
      let rows = [provider(input.key, "keep")]
      let recovered = false
      const writes: string[] = []
      const deleteSource = vi.fn(async () => {})
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = url.pathname.split("/").at(-1)!
        if (init.method !== "GET") {
          writes.push(family + " " + init.method)
          rows = [JSON.parse(String(init.body)).value]
          return Response.json({ status: "ok" })
        }
        if (family === "codex-api-key" && writes.length) {
          if (!recovered && typeof condition === "number")
            return Response.json({}, { status: condition })
          return Response.json({
            [family]: [
              {
                "base-url": recovered ? "https://other.example" : sourceUrl,
                "api-key": condition === "masked" ? "sk-****" : raw,
              },
            ],
          })
        }
        if (family === "vertex-api-key")
          return Response.json({}, { status: 404 })
        return Response.json({ [family]: family === compatibility ? rows : [] })
      })
      await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
      const pending = await getPendingLinkedChannelCleanupTasks()
      expect(pending).toMatchObject([{ sourceDeleted: true }])
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(await getPendingLinkedChannelCleanupTasks()).toEqual(pending)
      recovered = true
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
      expect(deleteSource).toHaveBeenCalledOnce()
      expect(writes).toEqual([compatibility + " PATCH"])
      expect(rows).toEqual([provider("keep")])
    },
  )

  it("keeps cleanup pending when an unplanned same-endpoint row retains the key", async () => {
    const other = { ...provider(input.key), name: "Other" }
    let rows = [provider(input.key, "keep")]
    const writes: string[] = []
    vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
      const family = url.pathname.split("/").at(-1)!
      if (init.method === "GET")
        return Response.json({
          [family]: family === compatibility ? rows : [],
        })
      writes.push(init.method!)
      rows = [JSON.parse(String(init.body)).value, other]
      return Response.json({ status: "ok" })
    })
    const deleteSource = vi.fn(async () => {})
    await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
    const [pending] = await getPendingLinkedChannelCleanupTasks()
    expect(pending).toMatchObject({ sourceDeleted: true })
    expect(writes).toEqual(["PATCH"])
    expect(rows).toEqual([provider("keep"), other])
  })

  it.each([compatibility, "codex-api-key"])(
    "keeps %s pending when a missing locked row reappears on the final read",
    async (kind) => {
      const row =
        kind === compatibility
          ? provider(input.key)
          : { "base-url": sourceUrl, "api-key": input.key }
      let reads = 0
      const writes: string[] = []
      const deleteSource = vi.fn(async () => {})
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = url.pathname.split("/").at(-1)!
        if (family !== kind) return Response.json({ [family]: [] })
        if (init.method !== "GET") writes.push(init.method!)
        const missing = deleteSource.mock.calls.length && ++reads === 2
        return Response.json({ [kind]: missing ? [] : [row] })
      })
      await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
      expect(deleteSource).toHaveBeenCalledOnce()
      expect(reads).toBe(3)
      expect(writes).toEqual([])
      expect(await getPendingLinkedChannelCleanupTasks()).toMatchObject([
        { sourceDeleted: true },
      ])
    },
  )

  it.each([1, 2, 3, 4])(
    "keeps a changed Codex locator pending when either fingerprint survives on read %i",
    async (read) => {
      for (const start of [raw, input.key]) {
        let key: string | undefined = start
        let reads = 0
        let writes = 0
        const deleteSource = vi.fn(async () => {})
        vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
          const family = url.pathname.split("/").at(-1)!
          if (family !== "codex-api-key") return Response.json({ [family]: [] })
          if (init.method === "GET") {
            if (deleteSource.mock.calls.length && ++reads === read)
              key = start === raw ? input.key : raw
            return Response.json({
              [family]: key ? [{ "base-url": sourceUrl, "api-key": key }] : [],
            })
          }
          writes++
          key = undefined
          return Response.json({ status: "ok" })
        })
        await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
        expect(deleteSource).toHaveBeenCalledOnce()
        expect(key).toBe(start === raw ? input.key : raw)
        expect(writes).toBe(read > 2 ? 1 : 0)
        const tasks = await getPendingLinkedChannelCleanupTasks()
        expect(tasks).toMatchObject([{ sourceDeleted: true }])
        key = "rotated"
        await runLinkedChannelCleanup(atIndex(tasks, 0))
        expect(await getLinkedChannelCleanupTasks()).toEqual([])
        expect(key).toBe("rotated")
      }
    },
  )

  it.each([
    { aliasFirst: false, status: 200 },
    { aliasFirst: true, status: 200 },
    { aliasFirst: false, status: 503 },
    { aliasFirst: true, status: 503 },
    { aliasFirst: false, status: 200, gone: true },
    { aliasFirst: false, status: 503, gone: true },
    { aliasFirst: true, status: 200, inserted: true },
  ])(
    "requires every locked slot after PATCH and on retry %o",
    async ({ aliasFirst, status, gone, inserted }) => {
      const keep = "other-secret"
      const target = provider(input.key, gone ? keep : "")
      const alias = provider("")
      let rows =
        gone || inserted
          ? [target]
          : aliasFirst
            ? [alias, target]
            : [target, alias]
      const writes: unknown[] = []
      let reads = 0
      const deleteSource = vi.fn(async () => {})
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = url.pathname.split("/").at(-1)!
        if (family !== compatibility) return Response.json({ [family]: [] })
        if (init.method === "GET") {
          if (deleteSource.mock.calls.length && ++reads === 2 && inserted)
            rows.unshift(alias)
          return Response.json({ [family]: rows })
        }
        const body = JSON.parse(String(init.body))
        writes.push([init.method, body])
        if (gone) rows = []
        else rows[body.index] = provider()
        return Response.json({ status: "ok" }, { status })
      })

      await deleteWithLinkedChannelCleanup({ ...input, source }, deleteSource)
      expect(deleteSource).toHaveBeenCalledOnce()
      expect(writes).toEqual([
        [
          "PATCH",
          { index: aliasFirst ? 1 : 0, value: provider(gone ? keep : "") },
        ],
      ])
      const tasks = await getPendingLinkedChannelCleanupTasks()
      expect(tasks).toMatchObject([{ sourceDeleted: true }])
      expect(JSON.stringify(tasks)).not.toContain(keep)
      await runLinkedChannelCleanup(atIndex(tasks, 0))
      expect(await getPendingLinkedChannelCleanupTasks()).toEqual(tasks)

      rows = gone ? [provider(keep)] : [alias, provider("")]
      await runLinkedChannelCleanup(atIndex(tasks, 0))
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
      expect(writes).toHaveLength(1)
    },
  )

  it.each([compatibility, "codex-api-key"])(
    "keeps %s deletion uncertain when readback disables or masks the target",
    async (kind) => {
      const row = (key: string) =>
        kind === compatibility
          ? provider(key)
          : { "base-url": sourceUrl, "api-key": key }
      for (const key of [input.key, "sk-****"]) {
        let rows: object[] = [row(input.key)]
        const writes: string[] = []
        vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
          const family = new URL(url).pathname.split("/").at(-1)!
          if (init.method === "GET")
            return Response.json({ [family]: family === kind ? rows : [] })
          writes.push(init.method!)
          rows =
            writes.length === 1
              ? [{ ...row(key), disabled: key === input.key }]
              : []
          return Response.json({ status: "ok" })
        })
        const api = await cliProxyApiManagedResourceRegistration.open()
        const target = (await api.list()).items[0]!.ref
        const result = await api.delete(target, {
          linkedKeyCleanupBaseUrl: sourceUrl,
        })
        expect(writes).toEqual(["DELETE"])
        expect(result.outcome).not.toBe("succeeded")
      }
    },
  )
})

describe("CLIProxyAPI OpenAI Compatibility linked cleanup", () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const imported = "sk-target-secret"
  const masked = "sk-****"
  it.each([
    { order: "empty first", index: 1 },
    { order: "keyed first", index: 0 },
    { order: "reordered under lock", index: 0 },
    { order: "partial", index: 1 },
    { order: "two keyed", index: null },
    { order: "masked sibling", index: null },
  ])(
    "resolves a shared Compatibility locator ($order)",
    async ({ order, index }) => {
      mocks.siteType = SITE_TYPES.CLI_PROXY_API
      mocks.open.mockImplementation(() =>
        cliProxyApiManagedResourceRegistration.open(),
      )
      const kind = "openai-compatibility"
      const provider = (...keys: string[]) => ({
        name: "Shared",
        "base-url": sourceUrl,
        "api-key-entries": keys.map((key) => ({ "api-key": key })),
      })
      const sibling =
        order === "two keyed"
          ? provider("other")
          : order === "masked sibling"
            ? provider(masked)
            : provider()
      const partial = order === "partial"
      const target = partial
        ? provider(imported, "", "keep")
        : provider(imported)
      const rows =
        order === "keyed first" ? [target, sibling] : [sibling, target]
      const writes: string[] = []
      let cleaning = false
      let reads = 0
      vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
        const family = new URL(url).pathname.split("/").at(-1)!
        if (family !== kind) return Response.json({ [family]: [] })
        if (init.method === "GET") {
          if (cleaning && ++reads === 2 && order === "reordered under lock")
            rows.reverse()
          return Response.json({ [kind]: rows })
        }
        if (init.method === "PATCH") {
          const body = JSON.parse(String(init.body))
          writes.push("PATCH " + body.index)
          rows[body.index] = body.value
        } else {
          const position = new URL(url).searchParams.get("index")
          writes.push(init.method + " " + position)
          rows.splice(Number(position), 1)
        }
        return Response.json({ status: "ok" })
      })
      const workspace = await cliProxyApiManagedResourceRegistration.open()
      const inventory = await workspace.list()
      expect(inventory.items).toHaveLength(2)
      const deleteSource = vi.fn(async () => {
        cleaning = true
      })
      const deletion = deleteWithLinkedChannelCleanup(input, deleteSource)
      if (index === null) {
        await expect(deletion).rejects.toBeInstanceOf(ManagedResourceError)
        expect(deleteSource).not.toHaveBeenCalled()
        expect(writes).toEqual([])
      } else {
        await deletion
        expect(deleteSource).toHaveBeenCalledOnce()
        expect(writes).toEqual([(partial ? "PATCH " : "DELETE ") + index])
        expect(rows).toEqual(
          partial ? [sibling, provider("", "keep")] : [sibling],
        )
        expect(reads).toBe(4)
      }
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
    },
  )

  describe.each(["initial", "retry"])("%s cleanup", (entry) => {
    it.each([
      {
        read: 1,
        change: [imported, "added"],
        remaining: ["added"],
        patch: true,
        pending: false,
      },
      {
        read: 2,
        change: [imported, "added"],
        remaining: [imported, "added"],
        pending: true,
      },
      {
        read: 1,
        initial: [imported, "keep"],
        change: ["", imported, "keep", ""],
        remaining: ["", "keep", ""],
        patch: true,
        pending: false,
      },
      {
        read: 2,
        initial: [imported, "keep"],
        change: ["", imported, "keep", ""],
        remaining: ["", "keep", ""],
        patch: true,
        pending: false,
      },
      {
        read: 2,
        change: [imported, ""],
        remaining: [""],
        pending: false,
        patch: true,
      },
      { read: 1, change: ["rotated"], remaining: ["rotated"], pending: false },
      { read: 2, change: ["rotated"], remaining: ["rotated"], pending: false },
      { read: 1, change: [masked], remaining: [masked], pending: true },
      { read: 2, change: [masked], remaining: [masked], pending: true },
    ])(
      "preserves the provider when keys become $change on read $read",
      async ({
        read,
        initial = [imported],
        change,
        remaining,
        pending,
        patch,
      }) => {
        mocks.siteType = SITE_TYPES.CLI_PROXY_API
        mocks.open.mockImplementation(() =>
          cliProxyApiManagedResourceRegistration.open(),
        )
        const kind = "openai-compatibility"
        let keys = initial
        const writes: string[] = []
        let reads = 0
        let cleaning = false
        vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
          const family = new URL(url).pathname.split("/").at(-1)!
          if (family !== kind) return Response.json({ [family]: [] })
          if (init.method === "GET") {
            if (cleaning && ++reads === read) keys = change
            return Response.json({
              [kind]: keys.length
                ? [
                    {
                      name: "Primary",
                      "base-url": sourceUrl,
                      "api-key-entries": keys.map((key) => ({
                        "api-key": key,
                      })),
                      models: [{ name: "model" }],
                    },
                  ]
                : [],
            })
          }
          writes.push(init.method!)
          if (init.method === "DELETE") keys = []
          if (init.method === "PATCH") {
            const { value } = JSON.parse(String(init.body))
            keys = value["api-key-entries"].map(
              (item: { "api-key": string }) => item["api-key"],
            )
          }
          return Response.json({ status: "ok" })
        })
        const deleteSource = vi.fn(async () => {
          if (entry === "retry") keys = [masked]
          else cleaning = true
        })
        await deleteWithLinkedChannelCleanup(
          {
            source: {
              accountId: "account",
              ref: {
                accountId: "account",
                siteType: SITE_TYPES.NEW_API,
                scopeKey: "keys",
                resourceId: "7",
              },
            },
            baseUrl: sourceUrl,
            key: "target-secret",
          },
          deleteSource,
        )
        if (entry === "retry") {
          keys = initial
          cleaning = true
          await runLinkedChannelCleanup(
            atIndex(await getPendingLinkedChannelCleanupTasks(), 0),
          )
        }
        // One readback confirms the write or reconciles a rejected snapshot.
        if (read === 2)
          expect(reads).toBe(pending || remaining.includes("rotated") ? 3 : 4)
        expect(writes).toEqual(patch ? ["PATCH"] : [])
        expect(keys).toEqual(remaining)
        const tasks = await getPendingLinkedChannelCleanupTasks()
        if (pending) {
          expect(tasks).toMatchObject([
            { sourceDeleted: true, targets: [{ name: "Primary" }] },
          ])
          const restore = keys.includes(masked)
          if (restore) keys = [imported]
          await runLinkedChannelCleanup(atIndex(tasks, 0))
          expect(writes).toEqual([restore ? "DELETE" : "PATCH"])
          expect(keys).toEqual(restore ? [] : ["added"])
        }
        expect(await getLinkedChannelCleanupTasks()).toEqual([])
        expect(deleteSource).toHaveBeenCalledOnce()
      },
    )
  })
})

describe("cleanup activity", () => {
  it.each([
    [SITE_TYPES.NEW_API, "target-secret", "sk-target-secret", true],
    [SITE_TYPES.NEW_API, "sk-target-secret", "target-secret", true],
    [SITE_TYPES.SUB2API, "target-secret", "sk-target-secret", false],
    [SITE_TYPES.SUB2API, "target-secret", "target-secret", true],
  ] as const)(
    "matches CLIProxyAPI imports from %s (%s vs %s) through persisted retries",
    async (siteType, key, imported, matches) => {
      mocks.siteType = SITE_TYPES.CLI_PROXY_API
      const target: Channel = { keys: [imported, "retained"], url: sourceUrl }
      channels = new Map([["provider", target]])
      const deleteSource = vi.fn(async () => {
        target.keys = ["sk-****", "retained"]
      })
      await deleteWithLinkedChannelCleanup(
        {
          baseUrl: sourceUrl,
          key,
          source: {
            accountId: "account",
            ref: {
              accountId: "account",
              siteType,
              scopeKey: "keys",
              resourceId: "7",
            },
          },
        },
        deleteSource,
      )
      expect(deleteSource).toHaveBeenCalledOnce()
      const pending = await getPendingLinkedChannelCleanupTasks()
      expect(pending).toHaveLength(matches ? 1 : 0)
      expect(JSON.stringify(pending)).not.toContain("target-secret")
      if (!matches) return
      target.keys = [imported, "retained"]
      await runLinkedChannelCleanup(atIndex(pending, 0))
      expect(target.keys).toEqual(["retained"])
      expect(await getLinkedChannelCleanupTasks()).toEqual([])
      expect(deleteSource).toHaveBeenCalledOnce()
    },
  )

  it("leaves the source and all channels intact when a later candidate is unreadable, then rescans on confirmation", async () => {
    const deleteSource = vi.fn(async () => {})
    const multi = channels.get("multi")!
    multi.keys = [input.key, "sk-****"]
    await expect(
      deleteWithLinkedChannelCleanup(input, deleteSource),
    ).rejects.toMatchObject({ failure: { code: "unavailable" } })
    expect(deleteSource).not.toHaveBeenCalled()
    expect(mocks.removeChannel).not.toHaveBeenCalled()
    expect(multi.keys).toEqual([input.key, "sk-****"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])

    multi.keys = [input.key, "retained"]
    await deleteWithLinkedChannelCleanup(input, deleteSource)
    expect(deleteSource).toHaveBeenCalledOnce()
    expect(channels.has("single")).toBe(false)
    expect(multi.keys).toEqual(["retained"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  })

  it("retries only the unreadable target when access changes after source deletion", async () => {
    const multi = channels.get("multi")!
    const deleteSource = vi.fn(async () => {
      multi.keys = ["sk-****"]
    })
    await deleteWithLinkedChannelCleanup(input, deleteSource)
    const pending = await getPendingLinkedChannelCleanupTasks()
    expect(pending).toMatchObject([
      { sourceDeleted: true, targets: [{ ref: { resourceId: "multi" } }] },
    ])
    expect(channels.has("single")).toBe(false)
    expect(multi.keys).toEqual(["sk-****"])

    multi.keys = ["retained", input.key]
    await runLinkedChannelCleanup(atIndex(pending, 0))
    expect(multi.keys).toEqual(["retained"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    expect(deleteSource).toHaveBeenCalledOnce()
    expect(mocks.removeChannel).toHaveBeenCalledOnce()
  })

  it("hides persisted work during source deletion and exposes only failed targets afterwards", async () => {
    let release!: () => void
    const source = new Promise<void>((resolve) => {
      release = resolve
    })
    const deleteSource = vi.fn(() => source)
    const operation = deleteWithLinkedChannelCleanup(input, deleteSource)
    await vi.waitFor(() => expect(deleteSource).toHaveBeenCalledOnce())
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(1)
    expect(await getPendingLinkedChannelCleanupTasks()).toEqual([])
    channels.get("multi")!.fail = true
    release()
    await operation
    const pending = await getPendingLinkedChannelCleanupTasks()
    expect(pending).toHaveLength(1)
    expect(
      atIndex(pending, 0).targets.map((target) => target.ref.resourceId),
    ).toEqual(["multi"])
  })

  it("releases activity when source deletion fails without touching target channels", async () => {
    await expect(
      deleteWithLinkedChannelCleanup(input, async () => {
        throw new Error("source failed")
      }),
    ).rejects.toThrow("source failed")
    expect(await getPendingLinkedChannelCleanupTasks()).toHaveLength(1)
    expect(mocks.removeChannel).not.toHaveBeenCalled()
  })

  it("treats another context's live lock as active and recovers its work when the lock disappears", async () => {
    const task = await prepare()
    const query = vi.fn(async () => ({
      held: [{ name: `linked-channel-cleanup-active:${task!.id}` }],
      pending: [],
    }))
    vi.stubGlobal("navigator", { locks: { query } })
    try {
      expect(await getLinkedChannelCleanupSnapshot()).toEqual({
        stored: [task],
        pending: [],
      })
      query.mockResolvedValue({ held: [], pending: [] })
      expect(await getPendingLinkedChannelCleanupTasks()).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
