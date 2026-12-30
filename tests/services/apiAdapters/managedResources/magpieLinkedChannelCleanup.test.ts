import { beforeEach, expect, it, vi } from "vitest"

import { magpieManagedResourceRegistration } from "~/services/apiAdapters/managedResources/magpie"
import * as providers from "~/services/apiService/magpie/providers"

const { state } = vi.hoisted(() => ({
  state: {
    current: [] as {
      id: string
      name: string
      chat: string
      responses: string
      anthropic: string
      gemini?: string
      key: { set: boolean; masked: string; optional: boolean }
      keyList: {
        id: string
        active: boolean
        on: boolean
        masked: string
      }[]
      chosen: string[] | null
      models: { id: string }[] | null
      off: boolean
    }[],
  },
}))

vi.mock("~/services/apiService/magpie/providers", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/apiService/magpie/providers")
  >()),
  listMagpieProviders: vi.fn(),
  mutateMagpieProviderKey: vi.fn(),
  readMagpieProviderKey: vi.fn(),
  deleteMagpieProvider: vi.fn(),
}))
vi.mock("~/services/managedSites/configuration/runtimeConfig", () => ({
  getManagedSiteRuntimeConfigForType: async () => ({
    siteType: "magpie",
    config: { baseUrl: "http://magpie.test:3430", webKey: "test-web-key" },
  }),
}))

const ref = (id: string) => ({
  siteType: "magpie" as const,
  kind: "channel" as const,
  scopeKey: "http://magpie.test:3430",
  resourceId: id,
})
const makeProvider = (keys: readonly string[]) => ({
  id: "relay",
  name: "Relay",
  chat: "https://source.example/v1",
  responses: "",
  anthropic: "",
  key: { set: true, masked: "sk-***ple", optional: false },
  keyList: keys.map((id, index) => ({
    id,
    active: index === 0,
    on: true,
    masked: "sk-***ple",
  })),
  chosen: ["test-model"],
  models: [{ id: "test-model" }],
  off: false,
})
const sourceRef = "a68b0b4ed3"
const retainedRef = "21849da930"

beforeEach(() => {
  state.current = [makeProvider([retainedRef, sourceRef])]
  vi.resetAllMocks()
  vi.mocked(providers.listMagpieProviders).mockImplementation(
    async () => state.current as providers.MagpieProvider[],
  )
  vi.mocked(providers.deleteMagpieProvider).mockResolvedValue(
    [] as providers.MagpieProvider[],
  )
  vi.mocked(providers.readMagpieProviderKey).mockRejectedValue(
    new Error("Unexpected key reveal for a provider with native key refs"),
  )
  vi.mocked(providers.mutateMagpieProviderKey).mockImplementation(
    async (_config, action, payload) => {
      if (action !== "remove") throw new Error("unexpected key operation")
      const current = state.current[0]!
      state.current = [
        makeProvider(
          current.keyList
            .filter((key) => key.id !== payload.ref)
            .map((key) => key.id),
        ),
      ]
      return state.current as providers.MagpieProvider[]
    },
  )
})

it.each([
  { initialRefs: [retainedRef, sourceRef], expectedRefs: [retainedRef] },
  { initialRefs: [sourceRef, retainedRef], expectedRefs: [retainedRef] },
])(
  "binds the confirmed source secret to its Magpie key ref before deletion when order is $initialRefs",
  async ({ initialRefs, expectedRefs }) => {
    state.current = [makeProvider(initialRefs)]
    const workspace = await magpieManagedResourceRegistration.open()
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))

    expect(cleanup.keys).toEqual(initialRefs)
    expect(cleanup.keyRefs).toEqual(initialRefs)
    expect(providers.readMagpieProviderKey).not.toHaveBeenCalled()

    // A primary-key change reverses the native order after the initial read.
    const current = state.current[0]!
    state.current = [
      makeProvider([...current.keyList].reverse().map((key) => key.id)),
    ]
    await cleanup.remove([initialRefs.indexOf(sourceRef)])

    expect(providers.mutateMagpieProviderKey).toHaveBeenCalledWith(
      expect.anything(),
      "remove",
      { id: "relay", ref: sourceRef },
      undefined,
    )
    expect(state.current[0]?.keyList.map((key) => key.id)).toEqual(expectedRefs)
    expect(state.current[0]?.keyList[0]?.active).toBe(true)
  },
)

it.each([
  { keys: [sourceRef], deleteChannel: true, removeKey: false },
  { keys: [sourceRef, retainedRef], deleteChannel: false, removeKey: true },
  { keys: [retainedRef], deleteChannel: false, removeKey: false },
])(
  "decides the write from the latest pool $keys",
  async ({ keys, deleteChannel, removeKey }) => {
    state.current = [makeProvider([sourceRef])]
    const workspace = await magpieManagedResourceRegistration.open()
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))
    state.current = [makeProvider(keys)]
    const result = await cleanup.remove([0])
    expect(result.outcome).toBe("succeeded")
    expect(providers.deleteMagpieProvider).toHaveBeenCalledTimes(
      Number(deleteChannel),
    )
    expect(providers.mutateMagpieProviderKey).toHaveBeenCalledTimes(
      Number(removeKey),
    )
    if (!deleteChannel)
      expect(state.current[0]?.keyList.map((k) => k.id)).toEqual([retainedRef])
  },
)

it.each([[sourceRef], [sourceRef, retainedRef]].map((keys) => ({ keys })))(
  "rejects a changed endpoint before touching $keys",
  async ({ keys }) => {
    state.current = [makeProvider(keys)]
    const workspace = await magpieManagedResourceRegistration.open()
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))
    state.current = [
      { ...makeProvider(keys), chat: "https://moved.example/v1" },
    ]
    await expect(cleanup.remove([0])).rejects.toMatchObject({
      failure: { code: "resource_changed" },
    })
    expect(providers.deleteMagpieProvider).not.toHaveBeenCalled()
    expect(providers.mutateMagpieProviderKey).not.toHaveBeenCalled()
  },
)

it.each(["subscription", "keyless"])(
  "does not reveal or match a %s provider",
  async (kind) => {
    const provider = makeProvider([])
    if (kind === "subscription")
      Object.assign(provider, { account: { id: "account" } })
    else provider.key.set = false
    state.current = [provider]
    const workspace = await magpieManagedResourceRegistration.open()
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))
    expect(cleanup.keys).toEqual([])
    expect(providers.readMagpieProviderKey).not.toHaveBeenCalled()
  },
)

it("does not treat an unreadable fresh key ref as a confirmed replacement", async () => {
  const workspace = await magpieManagedResourceRegistration.open()
  const cleanup = await workspace.openKeyCleanup!(ref("relay"))
  state.current = [makeProvider(["broken", sourceRef])]
  await expect(cleanup.remove([1])).rejects.toMatchObject({
    failure: { code: "unavailable" },
  })
  expect(providers.mutateMagpieProviderKey).not.toHaveBeenCalled()
})

it("rechecks a single revealed key when the inventory lacks native refs", async () => {
  state.current = [makeProvider([])]
  vi.mocked(providers.readMagpieProviderKey)
    .mockResolvedValueOnce("sk-target-secret")
    .mockResolvedValueOnce("sk-replacement")
  const workspace = await magpieManagedResourceRegistration.open()
  const cleanup = await workspace.openKeyCleanup!(ref("relay"))
  expect(cleanup.keyRefs).toEqual(["59dfc7686e"])
  await cleanup.remove([0])
  expect(providers.readMagpieProviderKey).toHaveBeenCalledTimes(2)
  expect(providers.deleteMagpieProvider).not.toHaveBeenCalled()
  expect(providers.mutateMagpieProviderKey).not.toHaveBeenCalled()
})

it("blocks cleanup when the single key reveal returns a mask", async () => {
  state.current = [makeProvider([])]
  vi.mocked(providers.readMagpieProviderKey).mockResolvedValue("sk-***ple")
  const workspace = await magpieManagedResourceRegistration.open()
  await expect(workspace.openKeyCleanup!(ref("relay"))).rejects.toMatchObject({
    failure: { code: "unavailable" },
  })
})

it.each([
  { reason: "missing channel", saved: [] },
  { reason: "unchanged pool", saved: [makeProvider([retainedRef, sourceRef])] },
  { reason: "missing retained key", saved: [makeProvider([])] },
])(
  "does not confirm removal with a $reason in the response",
  async ({ saved }) => {
    vi.mocked(providers.mutateMagpieProviderKey).mockResolvedValue(saved)
    const workspace = await magpieManagedResourceRegistration.open()
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))
    await expect(cleanup.remove([1])).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect(providers.deleteMagpieProvider).not.toHaveBeenCalled()
  },
)

it.each([
  {
    gemini: "https://gemini.example/v1beta",
    urls: ["https://gemini.example/v1beta", "https://gemini.example"],
  },
  { gemini: "https://", urls: ["https://"] },
])(
  "derives the same cleanup addresses for discovery and fresh reads of $gemini",
  async ({ gemini, urls }) => {
    state.current = [{ ...makeProvider([sourceRef]), chat: "", gemini }]
    const workspace = await magpieManagedResourceRegistration.open()
    const page = await workspace.list({})
    const cleanup = await workspace.openKeyCleanup!(ref("relay"))
    expect(page.items[0]?.keyCleanupBaseUrls).toEqual(urls)
    expect(cleanup.baseUrls).toEqual(urls)
  },
)
