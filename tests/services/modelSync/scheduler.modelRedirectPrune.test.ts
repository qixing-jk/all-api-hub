import { beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { REQUEST_SCHEDULING_PRIORITIES } from "~/services/apiTransport/requestScheduling"
import { applyModelMappingToChannel } from "~/services/models/modelRedirect/mappingMutation"
import { modelSyncScheduler } from "~/services/models/modelSync/scheduler"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { ManagedModelChannel } from "~/types/managedResourceModels"
import { DEFAULT_MODEL_REDIRECT_PREFERENCES } from "~/types/managedSiteModelRedirect"
import { modelResourceRef } from "~~/tests/test-utils/managedModelResource"

vi.mock(
  "~/services/preferences/preferencesDefaults",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/preferences/preferencesDefaults")
      >()
    return {
      ...actual,
      DEFAULT_PREFERENCES: {
        managedSiteModelSync: {
          enabled: true,
          interval: 60_000,
          concurrency: 1,
          maxRetries: 1,
          rateLimit: { requestsPerMinute: 10, burst: 2 },
          allowedModels: [],
          globalChannelModelFilters: [],
        },
      },
    }
  },
)

vi.mock(
  "~/services/managedSites/configuration/legacyChannelConfigMigration",
  () => ({
    ensureLegacyChannelConfigMigrationReady: vi
      .fn()
      .mockResolvedValue(undefined),
  }),
)

vi.mock(
  "~/services/models/modelRedirect/modelMatching",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/models/modelRedirect/modelMatching")
      >()
    return {
      ...actual,
      generateModelMappingForChannel: vi.fn(
        actual.generateModelMappingForChannel,
      ),
    }
  },
)
vi.mock(
  "~/services/models/modelRedirect/mappingMutation",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/models/modelRedirect/mappingMutation")
      >()
    return { ...actual, applyModelMappingToChannel: vi.fn() }
  },
)
const mockedApplyModelMapping = vi.mocked(applyModelMappingToChannel)

const {
  mockGetChannelConfigsForScope,
  mockGetPreferences,
  mockListChannels,
  mockRunBatch,
  mockSaveLastExecution,
} = vi.hoisted(() => ({
  mockGetChannelConfigsForScope: vi.fn(),
  mockGetPreferences: vi.fn(),
  mockListChannels: vi.fn(),
  mockRunBatch: vi.fn(),
  mockSaveLastExecution: vi.fn(),
}))

vi.mock("~/services/managedSites/configuration/channelConfigStorage", () => ({
  channelConfigStorage: {
    getConfigsForScope: mockGetChannelConfigsForScope,
  },
}))

vi.mock("~/services/models/modelSync/storage", () => ({
  managedSiteModelSyncStorage: {
    saveLastExecution: mockSaveLastExecution,
    saveChannelUpstreamModelOptions: vi.fn(),
    getLastExecution: vi.fn(),
    getPreferences: vi.fn(),
    getChannelUpstreamModelOptions: vi.fn(),
  },
}))

vi.mock("~/services/models/modelSync/modelSyncService", () => {
  class ModelSyncServiceMock {
    listChannels = mockListChannels
    runBatch = mockRunBatch
    setChannelConfigs = vi.fn()
  }
  return {
    ModelSyncService: ModelSyncServiceMock,
  }
})

vi.mock("~/services/preferences/userPreferences", () => ({
  userPreferences: {
    getPreferences: mockGetPreferences,
    savePreferences: vi.fn(),
  },
}))

describe("modelSyncScheduler.executeSync - model redirect pruning", () => {
  const mockedUserPreferences = userPreferences as unknown as {
    getPreferences: Mock
  }

  beforeEach(() => {
    vi.clearAllMocks()

    mockGetChannelConfigsForScope.mockResolvedValue({})
    mockSaveLastExecution.mockResolvedValue(undefined)

    mockedApplyModelMapping.mockResolvedValue({
      updated: false,
      prunedCount: 0,
    })
  })

  const setPrefs = (overrides: {
    pruneMissingTargetsOnModelSync: boolean
    standardModels?: string[]
  }) => {
    mockedUserPreferences.getPreferences.mockResolvedValue({
      managedSiteType: SITE_TYPES.NEW_API,
      newApi: {
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      },
      managedSiteModelSync: {
        enabled: true,
        interval: 60_000,
        concurrency: 1,
        maxRetries: 1,
        rateLimit: { requestsPerMinute: 10, burst: 2 },
        allowedModels: [],
        globalChannelModelFilters: [],
      },
      modelRedirect: {
        ...DEFAULT_MODEL_REDIRECT_PREFERENCES,
        enabled: true,
        standardModels: overrides.standardModels ?? ["gpt-4o"],
        pruneMissingTargetsOnModelSync:
          overrides.pruneMissingTargetsOnModelSync,
      },
    } as any)
  }

  const setServiceMocks = (params: {
    oldModels?: string[]
    newModels?: string[]
    ref?: ManagedModelChannel["ref"]
  }) => {
    const channel: ManagedModelChannel = {
      ref: params.ref ?? modelResourceRef(1),
      name: "channel-1",
      type: 1,
      baseUrl: "https://channel.example.com",
      models: ["a"],
      disabled: false,
      modelMapping: "{}",
    }
    mockListChannels.mockResolvedValue({ items: [channel] })

    mockRunBatch.mockImplementation(async (_channels: any, options: any) => {
      const lastResult = {
        resourceRef: channel.ref,
        channelName: "channel-1",
        ok: true,
        attempts: 1,
        finishedAt: Date.now(),
        oldModels: params.oldModels,
        newModels: params.newModels,
      }

      await options.onProgress?.({
        completed: 1,
        total: 1,
        lastResult,
      })

      return {
        items: [lastResult],
        statistics: {
          total: 1,
          successCount: 1,
          failureCount: 0,
          durationMs: 0,
          startedAt: 0,
          endedAt: 0,
        },
      }
    })

    return { channel }
  }

  it("syncs Magpie models without attempting unsupported redirect mapping", async () => {
    setPrefs({ pruneMissingTargetsOnModelSync: true })
    const preferences = await mockedUserPreferences.getPreferences()
    mockedUserPreferences.getPreferences.mockResolvedValue({
      ...preferences,
      managedSiteType: SITE_TYPES.MAGPIE,
      magpie: { baseUrl: "http://magpie.test:3430", webKey: "test-web-key" },
    })
    const ref = modelResourceRef(1, {
      siteType: SITE_TYPES.MAGPIE,
      scopeKey: "http://magpie.test:3430",
    })
    setServiceMocks({ oldModels: ["a"], newModels: ["a", "b"], ref })
    await modelSyncScheduler.executeSync([ref])
    expect(mockRunBatch).toHaveBeenCalled()
    expect(mockedApplyModelMapping).not.toHaveBeenCalled()
  })

  it("passes prune options when enabled and model list changed", async () => {
    setPrefs({ pruneMissingTargetsOnModelSync: true })
    const newModels = ["a", "b"]
    const { channel } = setServiceMocks({
      oldModels: ["a"],
      newModels,
    })

    await modelSyncScheduler.executeSync([modelResourceRef(1)])

    expect(mockListChannels).toHaveBeenCalledWith(
      expect.objectContaining({
        priority: REQUEST_SCHEDULING_PRIORITIES.Background,
        onWait: expect.any(Function),
        queueSignal: expect.any(AbortSignal),
      }),
    )
    expect(mockedApplyModelMapping).toHaveBeenCalledWith(
      channel,
      {},
      expect.anything(),
      {
        pruneMissingTargets: true,
        availableModels: newModels,
        modelMappingPolicy: { supportsChaining: true },
      },
    )
  })

  it("preserves dated model identities while applying normal prune orchestration", async () => {
    setPrefs({
      pruneMissingTargetsOnModelSync: true,
      standardModels: ["model-a-2025-01-01"],
    })
    const newModels = ["model-a-2025-02-02"]
    const { channel } = setServiceMocks({
      oldModels: ["model-a-2025-01-01"],
      newModels,
    })

    await modelSyncScheduler.executeSync([modelResourceRef(1)])

    expect(mockedApplyModelMapping).toHaveBeenCalledWith(
      channel,
      {},
      expect.anything(),
      {
        pruneMissingTargets: true,
        availableModels: newModels,
        modelMappingPolicy: { supportsChaining: true },
      },
    )
  })

  it("does not pass prune options when model list is unchanged (set equality)", async () => {
    setPrefs({ pruneMissingTargetsOnModelSync: true })
    const newModels = ["b", "a"]
    const { channel } = setServiceMocks({
      oldModels: ["a", "b"],
      newModels,
    })

    await modelSyncScheduler.executeSync([modelResourceRef(1)])

    expect(mockedApplyModelMapping).toHaveBeenCalledWith(
      channel,
      {},
      expect.anything(),
      undefined,
    )
  })

  it("does not pass prune options when newModels is empty", async () => {
    setPrefs({ pruneMissingTargetsOnModelSync: true })
    const { channel } = setServiceMocks({
      oldModels: ["a"],
      newModels: [],
    })

    await modelSyncScheduler.executeSync([modelResourceRef(1)])

    expect(mockedApplyModelMapping).toHaveBeenCalledWith(
      channel,
      {},
      expect.anything(),
      undefined,
    )
  })

  it("does not pass prune options when prune flag is disabled", async () => {
    setPrefs({ pruneMissingTargetsOnModelSync: false })
    const { channel } = setServiceMocks({
      oldModels: ["a"],
      newModels: ["a", "b"],
    })

    await modelSyncScheduler.executeSync([modelResourceRef(1)])

    expect(mockedApplyModelMapping).toHaveBeenCalledWith(
      channel,
      {},
      expect.anything(),
      undefined,
    )
  })
})
