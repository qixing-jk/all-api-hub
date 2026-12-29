import { webcrypto } from "node:crypto"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { AccountKeyResourceError } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  ManagedResourceError,
  type ManagedResourceRef,
} from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  deleteWithLinkedChannelCleanup,
  finishLinkedChannelCleanup,
  getLinkedChannelCleanupTasks,
  getPendingLinkedChannelCleanupTasks,
  prepareLinkedChannelCleanup,
  runLinkedChannelCleanup,
} from "~/services/managedSites/linkedChannelCleanup"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

const mocks = vi.hoisted(() => ({
  siteType: "new-api",
  stored: new Map<string, unknown>(),
  list: vi.fn(),
  openKeys: vi.fn(),
  removeChannel: vi.fn(),
  accounts: vi.fn(),
  tokens: vi.fn(),
  config: vi.fn(),
  open: vi.fn(),
  sourceGet: vi.fn(),
}))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    async get(key: string) {
      return structuredClone(mocks.stored.get(key))
    }
    async set(key: string, value: unknown) {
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
  getManagedSiteCapabilities: () => ({ config: { get: mocks.config } }),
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
  siteType: SITE_TYPES.NEW_API,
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
    ).rejects.toThrow()
    mocks.open.mockResolvedValue({ list: mocks.list })
    await expect(prepare()).rejects.toThrow()
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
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
  it("does not scan or persist work without a configured managed site", async () => {
    mocks.config.mockResolvedValue(null)
    expect(await prepare()).toBeNull()
    expect(mocks.list).not.toHaveBeenCalled()
  })
})

describe("cleanup activity", () => {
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
      expect(await getPendingLinkedChannelCleanupTasks()).toEqual([])
      query.mockResolvedValue({ held: [], pending: [] })
      expect(await getPendingLinkedChannelCleanupTasks()).toHaveLength(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
