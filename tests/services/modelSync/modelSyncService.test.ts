import { beforeEach, describe, expect, it, vi } from "vitest"

import { DoneHubChannelType } from "~/constants/doneHub"
import { ChannelType } from "~/constants/newApi"
import { SITE_TYPES, type ManagedSiteType } from "~/constants/siteType"
import { REQUEST_SCHEDULING_PRIORITIES } from "~/services/apiTransport/requestScheduling"
import {
  createSiteRequestLeaseLimiter,
  SiteRequestDeferred,
} from "~/services/apiTransport/siteRequestLimiter"
import type { ManagedSiteRuntimeConfig } from "~/services/managedSites/configuration/runtimeConfig"
import {
  applyChannelModelFilters,
  matchesProbeFilterRule as evaluateProbeFilterRule,
  type ProbeFilterContext,
} from "~/services/models/modelSync/channelModelFilterEvaluator"
import { ChannelModelSelection } from "~/services/models/modelSync/channelModelSelection"
import { ModelSyncService } from "~/services/models/modelSync/modelSyncService"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import type { ChannelResourceConfigMap } from "~/types/channelConfig"
import type {
  ChannelModelFilterRule,
  ChannelModelPatternFilterRule,
  ChannelModelProbeFilterRule,
} from "~/types/channelModelFilters"
import type { ManagedModelChannel } from "~/types/managedResourceModels"
import type { ExecutionItemResult } from "~/types/managedSiteModelSync"
import {
  createManagedUpstreamResourceRef,
  getManagedUpstreamResourceRefKey,
} from "~/types/managedUpstreamResource"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { modelResourceRef } from "~~/tests/test-utils/managedModelResource"

const loggerMocks = vi.hoisted(() => ({
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => loggerMocks,
}))

const {
  getSiteTypeCapabilitiesMock,
  listAllChannelsMock,
  fetchChannelModelsMock,
  updateChannelModelsMock,
  updateChannelModelMappingMock,
  fetchChannelSecretKeyMock,
  getManagedSiteCapabilitiesForTypeMock,
  runApiVerificationProbeMock,
} = vi.hoisted(() => ({
  getSiteTypeCapabilitiesMock: vi.fn(),
  listAllChannelsMock: vi.fn(),
  fetchChannelModelsMock: vi.fn(),
  updateChannelModelsMock: vi.fn(),
  updateChannelModelMappingMock: vi.fn(),
  fetchChannelSecretKeyMock: vi.fn(),
  getManagedSiteCapabilitiesForTypeMock: vi.fn(),
  runApiVerificationProbeMock: vi.fn(),
}))

vi.mock("~/services/apiAdapters/registry", () => ({
  getSiteTypeCapabilities: getSiteTypeCapabilitiesMock,
  getManagedSiteCapabilities: getManagedSiteCapabilitiesForTypeMock,
}))

vi.mock(
  "~/services/verification/aiApiVerification/apiVerificationService",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/verification/aiApiVerification/apiVerificationService")
      >()
    return {
      ...actual,
      runApiVerificationProbe: runApiVerificationProbeMock,
    }
  },
)

// Supply the same adapter-owned protocol decision that the real sync callers provide.
const matchesProbeFilterRule = (
  rule: ChannelModelProbeFilterRule,
  modelId: string,
  context: ProbeFilterContext,
) => {
  context.models = getSiteTypeCapabilitiesMock(context.managedConfig.siteType)
    ?.managedSites?.models
  return evaluateProbeFilterRule(rule, modelId, context)
}
const resolveApiVerificationTypeForChannelType = (
  siteType: ManagedSiteType,
  channelType: unknown,
) =>
  getSiteTypeCapabilitiesMock(
    siteType,
  )?.managedSites?.models?.resolveVerificationProtocol?.(channelType) ?? null

const makeFilterRule = (
  partial: Partial<ChannelModelPatternFilterRule>,
): ChannelModelFilterRule => ({
  id: partial.id ?? "id",
  kind: "pattern",
  name: partial.name ?? "rule",
  pattern: partial.pattern ?? "",
  isRegex: partial.isRegex ?? false,
  action: partial.action ?? "include",
  enabled: partial.enabled ?? true,
  createdAt: partial.createdAt ?? Date.now(),
  updatedAt: partial.updatedAt ?? Date.now(),
  description: partial.description,
})

const makeProbeRule = (
  partial: Partial<ChannelModelProbeFilterRule> = {},
): ChannelModelProbeFilterRule => ({
  id: partial.id ?? "probe-rule",
  kind: "probe",
  name: partial.name ?? "probe rule",
  probeIds: partial.probeIds ?? ["text-generation"],
  match: partial.match ?? "all",
  action: partial.action ?? "include",
  enabled: partial.enabled ?? true,
  createdAt: partial.createdAt ?? Date.now(),
  updatedAt: partial.updatedAt ?? Date.now(),
  description: partial.description,
})

function makeRuntimeConfig(
  partial: Partial<
    Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.NEW_API }>
  >,
): Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.NEW_API }>
function makeRuntimeConfig(
  partial: Partial<
    Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.OCTOPUS }>
  >,
): Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.OCTOPUS }>
function makeRuntimeConfig(
  partial: Partial<
    Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.AXON_HUB }>
  >,
): Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.AXON_HUB }>
function makeRuntimeConfig(
  partial: Partial<
    Extract<
      ManagedSiteRuntimeConfig,
      { siteType: typeof SITE_TYPES.CLAUDE_CODE_HUB }
    >
  >,
): Extract<
  ManagedSiteRuntimeConfig,
  { siteType: typeof SITE_TYPES.CLAUDE_CODE_HUB }
>
function makeRuntimeConfig(
  partial: Partial<
    Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.DONE_HUB }>
  >,
): Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.DONE_HUB }>
function makeRuntimeConfig(
  partial: Partial<
    Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.VELOERA }>
  >,
): Extract<ManagedSiteRuntimeConfig, { siteType: typeof SITE_TYPES.VELOERA }>
function makeRuntimeConfig(
  partial: Partial<ManagedSiteRuntimeConfig> = {},
): ManagedSiteRuntimeConfig {
  if (partial.siteType === SITE_TYPES.OCTOPUS) {
    return {
      siteType: SITE_TYPES.OCTOPUS,
      config: {
        baseUrl: "https://example.com",
        username: "admin",
        password: "secret",
        ...partial.config,
      },
    }
  }

  if (partial.siteType === SITE_TYPES.AXON_HUB) {
    return {
      siteType: SITE_TYPES.AXON_HUB,
      config: {
        baseUrl: "https://example.com",
        email: "admin@example.com",
        password: "secret",
        ...partial.config,
      },
    }
  }

  if (partial.siteType === SITE_TYPES.CLAUDE_CODE_HUB) {
    return {
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
      config: {
        baseUrl: "https://example.com",
        adminToken: "admin-token",
        ...partial.config,
      },
    }
  }

  if (partial.siteType === SITE_TYPES.DONE_HUB) {
    return {
      siteType: SITE_TYPES.DONE_HUB,
      config: {
        baseUrl: "https://example.com",
        adminToken: "admin-token",
        userId: "1",
        ...partial.config,
      },
    }
  }

  if (partial.siteType === SITE_TYPES.VELOERA) {
    return {
      siteType: SITE_TYPES.VELOERA,
      config: {
        baseUrl: "https://example.com",
        adminToken: "admin-token",
        userId: "1",
        ...partial.config,
      },
    }
  }

  return {
    siteType: SITE_TYPES.NEW_API,
    config: {
      baseUrl: "https://example.com",
      adminToken: "admin-token",
      userId: "1",
      ...(partial.config as
        | Partial<
            Extract<
              ManagedSiteRuntimeConfig,
              { siteType: typeof SITE_TYPES.NEW_API }
            >["config"]
          >
        | undefined),
    },
  }
}

const makeNewApiRuntimeConfig = (
  config: Partial<{
    baseUrl: string
    adminToken: string
    userId: string
  }> = {},
): ManagedSiteRuntimeConfig =>
  makeRuntimeConfig({
    siteType: SITE_TYPES.NEW_API,
    config: {
      baseUrl: config.baseUrl ?? "https://example.com",
      adminToken: config.adminToken ?? "admin-token",
      userId: config.userId ?? "1",
    },
  })

const makeExampleRuntimeConfig = (): ManagedSiteRuntimeConfig =>
  makeNewApiRuntimeConfig({
    baseUrl: "https://example.com",
    adminToken: "token",
    userId: "1",
  })

const makeChannel = (
  partial: Partial<ManagedModelChannel> & { id: number | string },
): ManagedModelChannel => ({
  ref: partial.ref ?? modelResourceRef(partial.id),
  type: partial.type ?? ChannelType.OpenAI,
  credential: partial.credential ?? "",
  name: partial.name ?? `Channel ${partial.id}`,
  baseUrl: partial.baseUrl ?? "https://channel.example.com",
  models: partial.models ?? [],
  disabled: partial.disabled ?? false,
  modelMapping: partial.modelMapping ?? "",
})

const makeChannelConfigs = (
  rulesByChannelId: Record<number, ChannelModelFilterRule[]>,
  scopeKey = "https://example.com",
): ChannelResourceConfigMap =>
  Object.fromEntries(
    Object.entries(rulesByChannelId).map(([channelId, rules]) => {
      const numericChannelId = Number(channelId)
      const resourceRef = createManagedUpstreamResourceRef({
        managedSiteType: SITE_TYPES.NEW_API,
        scopeKey,
        resourceId: numericChannelId,
      })
      return [
        getManagedUpstreamResourceRefKey(resourceRef),
        {
          resourceRef,
          channelId: numericChannelId,
          modelFilterSettings: {
            rules,
            updatedAt: 0,
          },
          createdAt: 0,
          updatedAt: 0,
        },
      ]
    }),
  )

// Load the real protocol resolver once with the suite's dependencies, rather
// than charging a cold registry import to the first case's setup timeout.
const actualRegistry = await vi.importActual<
  typeof import("~/services/apiAdapters/registry")
>("~/services/apiAdapters/registry")

beforeEach(() => {
  vi.clearAllMocks()
  getSiteTypeCapabilitiesMock.mockImplementation((siteType) => ({
    siteType,
    managedSites: {
      matching: getManagedSiteCapabilitiesForTypeMock()?.matching,
      models: {
        resolveVerificationProtocol:
          actualRegistry.getSiteTypeCapabilities(siteType).managedSites?.models
            ?.resolveVerificationProtocol,
        list: listAllChannelsMock,
        fetchModels: fetchChannelModelsMock,
        updateModels: updateChannelModelsMock,
        updateModelMapping: updateChannelModelMappingMock,
      },
    },
  }))
  getManagedSiteCapabilitiesForTypeMock.mockReturnValue({
    matching: { fetchSecretKey: fetchChannelSecretKeyMock },
  })
  fetchChannelSecretKeyMock.mockResolvedValue("sk-resolved-channel-key")
  updateChannelModelsMock.mockResolvedValue({
    outcome: "succeeded",
    data: undefined,
    confirmedEffects: [
      { kind: "models-updated", resourceKind: "channel", resourceId: 1 },
    ],
  })
  updateChannelModelMappingMock.mockResolvedValue({
    outcome: "succeeded",
    data: undefined,
    confirmedEffects: [
      {
        kind: "model-mapping-updated",
        resourceKind: "channel",
        resourceId: 1,
      },
    ],
  })
  runApiVerificationProbeMock.mockResolvedValue({
    id: "text-generation",
    status: "pass",
    latencyMs: 1,
    summary: "ok",
  })
})

describe("ChannelModelSelection - allowed model filtering", async () => {
  const createService = (allowed?: string[]) =>
    new ChannelModelSelection(
      makeNewApiRuntimeConfig({
        baseUrl: "https://example.com",
        adminToken: "dummy-token",
        userId: "1",
      }),
      allowed,
    )

  const callFilter = (selection: ChannelModelSelection, models: string[]) =>
    selection.select(makeChannel({ id: 1 }), models)

  it("returns trimmed unique models when no allow-list exists", async () => {
    const service = createService()

    const result = await callFilter(service, [
      "  gpt-4o  ",
      "gpt-4o",
      "claude-3",
      "  ",
    ])

    expect(result).toEqual(["gpt-4o", "claude-3"])
  })

  it("filters models using the configured allow-list", async () => {
    const service = createService(["gpt-4o", "claude-3"])

    const result = await callFilter(service, [
      " gpt-4o  ",
      "gpt-4o-mini",
      "claude-3",
      "unknown-model",
    ])

    expect(result).toEqual(["gpt-4o", "claude-3"])
  })

  it("deduplicates after filtering", async () => {
    const service = createService(["gpt-4o"])

    const result = await callFilter(service, ["gpt-4o", " gpt-4o  ", "gpt-4o"])

    expect(result).toEqual(["gpt-4o"])
  })
})

describe("ChannelModelSelection - attempt lifetime", () => {
  it("aborts an unfinished probe at the fallback deadline", async () => {
    vi.useFakeTimers()
    vi.stubGlobal("AbortSignal", { timeout: undefined })
    try {
      let markStarted!: () => void
      const started = new Promise<void>((resolve) => {
        markStarted = resolve
      })
      let signal!: AbortSignal
      runApiVerificationProbeMock.mockImplementationOnce(({ abortSignal }) => {
        signal = abortSignal
        return new Promise((_resolve, reject) => {
          abortSignal.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          )
          markStarted()
        })
      })
      const selection = new ChannelModelSelection(
        makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
        undefined,
        undefined,
        [makeProbeRule()],
      )
      const result = selection.select(
        makeChannel({ id: 79, credential: "sk-channel", models: [] }),
        ["model-a"],
      )
      await started
      expect(signal.aborted).toBe(false)
      await vi.advanceTimersByTimeAsync(30_000)
      await expect(result).resolves.toEqual([])
      expect(signal.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })

  it("shares secret and probe evidence across scopes but refreshes it for each attempt", async () => {
    const selection = new ChannelModelSelection(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      makeChannelConfigs(
        { 79: [makeProbeRule({ id: "channel-duplicate" })] },
        "https://example.com",
      ),
      [makeProbeRule({ id: "global-duplicate" })],
    )
    const channel = makeChannel({ id: 79, credential: "", models: [] })
    await expect(
      selection.select(channel, ["model-a", "model-b"]),
    ).resolves.toEqual(["model-a", "model-b"])
    expect(fetchChannelSecretKeyMock).toHaveBeenCalledTimes(1)
    expect(runApiVerificationProbeMock).toHaveBeenCalledTimes(2)

    fetchChannelSecretKeyMock.mockResolvedValueOnce("sk-replacement")
    runApiVerificationProbeMock.mockResolvedValue({
      id: "text-generation",
      status: "fail",
      latencyMs: 1,
      summary: "failed",
    })
    await expect(
      selection.select(channel, ["model-a", "model-b"]),
    ).resolves.toEqual([])
    expect(fetchChannelSecretKeyMock).toHaveBeenCalledTimes(2)
    expect(runApiVerificationProbeMock).toHaveBeenCalledTimes(4)
    expect(runApiVerificationProbeMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ apiKey: "sk-replacement" }),
    )
  })

  it.each(["success", "failure"] as const)(
    "releases the fallback probe deadline after %s",
    async (outcome) => {
      vi.useFakeTimers()
      vi.stubGlobal("AbortSignal", { timeout: undefined })
      try {
        const selection = new ChannelModelSelection(
          makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
          undefined,
          undefined,
          [makeProbeRule()],
        )
        if (outcome === "failure")
          fetchChannelSecretKeyMock.mockRejectedValueOnce(
            new Error("hidden key unavailable"),
          )
        const result = selection.select(
          makeChannel({ id: 79, credential: "", models: [] }),
          ["model-a"],
        )
        if (outcome === "success")
          await expect(result).resolves.toEqual(["model-a"])
        else await expect(result).rejects.toThrow()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.unstubAllGlobals()
        vi.useRealTimers()
      }
    },
  )
})

describe("ModelSyncService - siteType routing", () => {
  it("includes GPT-Load management credentials in the service diagnostic snapshot", () => {
    const service = new ModelSyncService({
      siteType: SITE_TYPES.GPT_LOAD,
      config: {
        baseUrl: "https://gpt-load.example.invalid",
        managementKey: "gpt-load-management-secret",
      },
    })
    expect(service.knownSecrets).toContain("gpt-load-management-secret")
    expect(service.knownSecretsComplete).toBe(true)
  })

  it("exposes an immutable complete secret snapshot for the runtime config", () => {
    const service = new ModelSyncService(
      makeNewApiRuntimeConfig({ adminToken: "snapshot-secret-placeholder" }),
    )

    expect(service.knownSecrets).toContain("snapshot-secret-placeholder")
    expect(Object.isFrozen(service.knownSecrets)).toBe(true)
    expect(service.knownSecretsComplete).toBe(true)
  })

  it("reconciles through a throttled fresh channel-list request", async () => {
    const acquire = vi.fn().mockResolvedValue(undefined)
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    ;(service as any).rateLimiter = { acquire }
    listAllChannelsMock.mockImplementation(async (_config, options) => {
      await options.beforeRequest()
      return { items: [], total: 0, type_counts: {} }
    })

    await service.reconcileChannel()

    expect(acquire).toHaveBeenCalledOnce()
    expect(listAllChannelsMock).toHaveBeenCalledWith(
      expect.objectContaining({ baseUrl: "https://example.com" }),
      expect.objectContaining({
        beforeRequest: expect.any(Function),
      }),
    )
  })

  it("forwards runtime config site type to managed-site channel capabilities", async () => {
    listAllChannelsMock.mockResolvedValue({
      items: [],
      total: 0,
      type_counts: {},
    })

    const service = new ModelSyncService(
      makeRuntimeConfig({
        siteType: SITE_TYPES.VELOERA,
        config: {
          baseUrl: "https://example.com",
          adminToken: "token",
          userId: "1",
        },
      }),
    )

    await service.listChannels()

    expect(getSiteTypeCapabilitiesMock).toHaveBeenCalledWith(SITE_TYPES.VELOERA)
    expect(listAllChannelsMock).toHaveBeenCalledWith(
      {
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      },
      expect.objectContaining({
        beforeRequest: expect.any(Function),
      }),
    )
  })

  it("uses runtime config object inputs at the channel capability boundary", async () => {
    const runtimeConfig = makeRuntimeConfig({
      siteType: SITE_TYPES.DONE_HUB,
      config: {
        baseUrl: "https://done.example.com",
        adminToken: "admin-token",
        userId: "2",
      },
    })
    listAllChannelsMock.mockResolvedValue({
      items: [],
      total: 0,
      type_counts: {},
    })

    const service = new ModelSyncService(runtimeConfig)

    await service.listChannels()

    expect(getSiteTypeCapabilitiesMock).toHaveBeenCalledWith(
      SITE_TYPES.DONE_HUB,
    )
    expect(listAllChannelsMock).toHaveBeenCalledWith(
      runtimeConfig.config,
      expect.anything(),
    )
  })

  it("lists channels when model-sync write methods are not implemented", async () => {
    const axonHubConfig = makeRuntimeConfig({
      siteType: SITE_TYPES.AXON_HUB,
    })
    const listResponse = {
      items: [
        makeChannel({
          id: 1,
          name: "Axon",
          ref: modelResourceRef(1, { siteType: SITE_TYPES.AXON_HUB }),
        }),
      ],
      total: 1,
      type_counts: { openai: 1 },
    }
    listAllChannelsMock.mockResolvedValue(listResponse)
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AXON_HUB,
      managedSites: {
        models: {
          list: listAllChannelsMock,
          search: vi.fn(),
          create: vi.fn(),
          update: vi.fn(),
          delete: vi.fn(),
        },
      },
    })

    await expect(
      new ModelSyncService(axonHubConfig).listChannels(),
    ).resolves.toBe(listResponse)
    expect(listAllChannelsMock).toHaveBeenCalledWith(
      axonHubConfig.config,
      expect.objectContaining({
        beforeRequest: expect.any(Function),
      }),
    )
  })

  it("throws a clear error when channel listing is missing", async () => {
    const cchConfig = makeRuntimeConfig({
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
    })
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
      managedSites: {
        models: {
          search: vi.fn(),
          create: vi.fn(),
          update: vi.fn(),
          delete: vi.fn(),
        },
      },
    })

    await expect(
      new ModelSyncService(cchConfig).listChannels(),
    ).rejects.toThrow(
      "managed-site channel listing is not implemented for claude-code-hub",
    )
  })

  it("throws a clear error when channel model-sync methods are missing", async () => {
    const axonHubConfig = makeRuntimeConfig({
      siteType: SITE_TYPES.AXON_HUB,
    })
    getSiteTypeCapabilitiesMock.mockReturnValueOnce({
      siteType: SITE_TYPES.AXON_HUB,
      managedSites: {
        models: {
          list: listAllChannelsMock,
          search: vi.fn(),
          create: vi.fn(),
          update: vi.fn(),
          delete: vi.fn(),
        },
      },
    })

    await expect(
      new ModelSyncService(axonHubConfig).fetchChannelModels(
        modelResourceRef(1, { siteType: SITE_TYPES.AXON_HUB }),
      ),
    ).rejects.toThrow("managed-site model sync is not implemented for axonhub")
  })
})

describe("ModelSyncService - global and channel filters", () => {
  const baseModels = ["gpt-4o", "gpt-4o-mini", "claude-3", "local-debug-model"]

  const callApplyFilters = (
    rules: ChannelModelFilterRule[] | null | undefined,
    models: string[],
  ): Promise<string[]> => applyChannelModelFilters(rules, models)

  it("returns normalized models when no filters are provided", async () => {
    const result = await callApplyFilters(undefined, [" gpt-4o ", "gpt-4o", ""])
    expect(result).toEqual(["gpt-4o"])
  })

  it("applies include-then-exclude logic correctly", async () => {
    const rules: ChannelModelFilterRule[] = [
      makeFilterRule({
        id: "include-openai",
        name: "Include GPT-4 family",
        pattern: "gpt-4o",
        isRegex: false,
        action: "include",
      }),
      makeFilterRule({
        id: "exclude-mini",
        name: "Exclude mini",
        pattern: "mini",
        isRegex: false,
        action: "exclude",
      }),
    ]

    const result = await callApplyFilters(rules, baseModels)
    expect(result).toEqual(["gpt-4o"])
  })

  it("supports regex patterns in filters", async () => {
    const rules: ChannelModelFilterRule[] = [
      makeFilterRule({
        id: "include-gpt",
        name: "Include GPT*",
        pattern: "^gpt-",
        isRegex: true,
        action: "include",
      }),
    ]

    const result = await callApplyFilters(rules, baseModels)
    expect(result.sort()).toEqual(["gpt-4o", "gpt-4o-mini"].sort())
  })

  it("returns an empty result when regex filters are invalid", async () => {
    const rules: ChannelModelFilterRule[] = [
      makeFilterRule({
        id: "broken",
        pattern: "[",
        isRegex: true,
        action: "include",
      }),
    ]

    const result = await callApplyFilters(rules, baseModels)
    expect(result).toEqual([])
  })

  it("rejects unsafe regex filters from legacy or imported storage at runtime", async () => {
    const rules: ChannelModelFilterRule[] = [
      makeFilterRule({
        id: "unsafe",
        pattern: "(a+)+$",
        isRegex: true,
        action: "include",
      }),
    ]

    await expect(
      callApplyFilters(rules, ["a".repeat(40), "a".repeat(30)]),
    ).resolves.toEqual([])
    expect(loggerMocks.warn).toHaveBeenCalledTimes(1)
  })

  it("fails closed when a probe rule is evaluated without channel context", async () => {
    const probeRule = {
      id: "probe",
      kind: "probe",
      name: "Probe",
      probeIds: ["text-generation"],
      match: "all",
      action: "include",
      enabled: true,
      createdAt: 100,
      updatedAt: 100,
    } as ChannelModelFilterRule

    await expect(
      callApplyFilters([probeRule], ["gpt-4o"]),
    ).rejects.toMatchObject({ reason: "provider-unsupported" })
  })

  it("treats an unknown imported rule kind as non-matching", async () => {
    const unknownRule = {
      ...makeFilterRule({ id: "unknown", pattern: "gpt-4o" }),
      kind: "future-kind",
    } as unknown as ChannelModelFilterRule

    await expect(callApplyFilters([unknownRule], ["gpt-4o"])).resolves.toEqual(
      [],
    )
  })
})

describe("ModelSyncService - channel execution", () => {
  it("invokes the configured rate limiter before channel listing callbacks run", async () => {
    const acquire = vi.fn().mockResolvedValue(undefined)
    listAllChannelsMock.mockImplementation(async (_config, options) => {
      await options.beforeRequest?.()
      return {
        items: [],
        total: 0,
        type_counts: {},
      }
    })

    const service = new ModelSyncService(makeExampleRuntimeConfig())
    ;(service as any).rateLimiter = { acquire }

    await service.listChannels()

    expect(acquire).toHaveBeenCalledTimes(1)
    expect(listAllChannelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      expect.objectContaining({
        beforeRequest: expect.any(Function),
      }),
    )
  })

  it("skips channel updates when the normalized model set is unchanged", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce([" model-b ", "model-a"])

    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const channel = makeChannel({
      id: 1,
      name: "Alpha",
      models: ["model-a", "model-b"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result).toMatchObject({
      resourceRef: modelResourceRef(1),
      channelName: "Alpha",
      ok: true,
      oldModels: ["model-a", "model-b"],
      newModels: ["model-b", "model-a"],
      message: "Success",
    })
    expect(updateChannelModelsMock).not.toHaveBeenCalled()
  })

  it("composes global and channel filters before updating changed models", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce([
      "gpt-4o",
      "gpt-4o-mini",
      "claude-3",
    ])

    const service = new ModelSyncService(
      makeExampleRuntimeConfig(),
      undefined,
      undefined,
      undefined,
      [
        makeFilterRule({
          id: "exclude-mini",
          action: "exclude",
          pattern: "mini",
        }),
      ],
    )
    service.setChannelConfigs(
      makeChannelConfigs({
        7: [
          makeFilterRule({
            id: "include-claude",
            action: "include",
            pattern: "claude",
          }),
        ],
      }),
    )

    const channel = makeChannel({
      id: 7,
      name: "Scoped",
      models: ["gpt-4o"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(updateChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(7),
      ["claude-3"],
      undefined,
    )
    expect(channel.models).toEqual(["claude-3"])
    expect(result).toMatchObject({
      resourceRef: modelResourceRef(7),
      ok: true,
      oldModels: ["gpt-4o"],
      newModels: ["claude-3"],
    })
  })

  it("retries rejected channel writes only through the shared retry policy", async () => {
    vi.useFakeTimers()
    fetchChannelModelsMock.mockResolvedValue(["new-model"])
    updateChannelModelsMock.mockResolvedValue({
      outcome: "rejected",
      diagnostic: { message: "write rejected" },
    })
    const service = new ModelSyncService(makeExampleRuntimeConfig())

    try {
      const resultPromise = service.runForChannel(
        makeChannel({ id: 21, models: ["old-model"] }),
        1,
      )
      await vi.runAllTimersAsync()
      const result = await resultPromise

      expect(updateChannelModelsMock).toHaveBeenCalledTimes(2)
      expect(result).toMatchObject({
        resourceRef: modelResourceRef(21),
        ok: false,
        attempts: 2,
        message: "write rejected",
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["thrown", "malformed"] as const)(
    "propagates a %s write failure without replay",
    async (failureKind) => {
      fetchChannelModelsMock.mockResolvedValue(["new-model"])
      const thrown = new Error("model write invariant failed")
      if (failureKind === "thrown") {
        updateChannelModelsMock.mockRejectedValue(thrown)
      } else {
        updateChannelModelsMock.mockResolvedValue(undefined)
      }
      const service = new ModelSyncService(makeExampleRuntimeConfig())

      const execution = service.runForChannel(
        makeChannel({ id: 211, models: ["old-model"] }),
        2,
      )

      if (failureKind === "thrown") {
        await expect(execution).rejects.toBe(thrown)
      } else {
        await expect(execution).rejects.toThrow(
          "Invalid managed site mutation result",
        )
      }
      expect(updateChannelModelsMock).toHaveBeenCalledOnce()
      expect(fetchChannelModelsMock).toHaveBeenCalledOnce()
      if (failureKind === "thrown") {
        expect(loggerMocks.error).not.toHaveBeenCalledWith(
          expect.anything(),
          expect.objectContaining({ error: thrown }),
        )
      }
    },
  )

  it.each([
    { label: "null", value: null },
    { label: "undefined", value: undefined },
    { label: "string", value: "primitive write failure" },
    { label: "symbol", value: Symbol("primitive write failure") },
  ])(
    "propagates a $label write failure without retry or raw logging",
    async ({ value }) => {
      vi.useFakeTimers()
      fetchChannelModelsMock.mockResolvedValue(["new-model"])
      updateChannelModelsMock.mockRejectedValue(value)
      const service = new ModelSyncService(makeExampleRuntimeConfig())

      try {
        const observed = service
          .runForChannel(makeChannel({ id: 212, models: ["old-model"] }), 2)
          .then(
            () => ({ status: "resolved" as const, error: undefined }),
            (error: unknown) => ({ status: "rejected" as const, error }),
          )
        await vi.runAllTimersAsync()

        await expect(observed).resolves.toEqual({
          status: "rejected",
          error: value,
        })
        expect(updateChannelModelsMock).toHaveBeenCalledOnce()
        expect(fetchChannelModelsMock).toHaveBeenCalledOnce()
        expect(loggerMocks.error).not.toHaveBeenCalledWith(
          "Unexpected error for channel",
          expect.objectContaining({ error: value }),
        )
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("does not carry write-failure identity into a later read operation", async () => {
    vi.useFakeTimers()
    const reused = new Error("reused operation failure")
    fetchChannelModelsMock
      .mockResolvedValueOnce(["new-model"])
      .mockRejectedValueOnce(reused)
      .mockResolvedValueOnce(["old-model"])
    updateChannelModelsMock.mockRejectedValueOnce(reused)
    const service = new ModelSyncService(makeExampleRuntimeConfig())

    try {
      await expect(
        service.runForChannel(
          makeChannel({ id: 213, models: ["old-model"] }),
          0,
        ),
      ).rejects.toBe(reused)

      const laterRead = service
        .runForChannel(makeChannel({ id: 214, models: ["old-model"] }), 1)
        .then(
          (result) => ({ status: "resolved" as const, result }),
          (error: unknown) => ({ status: "rejected" as const, error }),
        )
      await vi.runAllTimersAsync()

      await expect(laterRead).resolves.toMatchObject({
        status: "resolved",
        result: { resourceRef: modelResourceRef(214), ok: true, attempts: 1 },
      })
      expect(fetchChannelModelsMock).toHaveBeenCalledTimes(3)
      expect(updateChannelModelsMock).toHaveBeenCalledOnce()
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["partial", "uncertain"] as const)(
    "requests a fresh channel read and never replays a %s write",
    async (outcome) => {
      fetchChannelModelsMock.mockResolvedValue(["new-model"])
      updateChannelModelsMock.mockResolvedValue(
        outcome === "partial"
          ? {
              outcome,
              confirmedEffects: [
                {
                  kind: "models-updated",
                  resourceKind: "channel",
                  resourceId: 22,
                },
              ],
              completion: "uncertain",
              diagnostic: { message: `${outcome} write` },
            }
          : {
              outcome,
              diagnostic: { message: `${outcome} write` },
            },
      )
      listAllChannelsMock.mockResolvedValue({
        items: [makeChannel({ id: 22, models: ["new-model"] })],
        total: 1,
        type_counts: { "1": 1 },
      })
      const service = new ModelSyncService(makeExampleRuntimeConfig())

      const result = await service.runForChannel(
        makeChannel({ id: 22, models: ["old-model"] }),
        2,
      )

      expect(updateChannelModelsMock).toHaveBeenCalledTimes(1)
      expect(listAllChannelsMock).toHaveBeenCalledOnce()
      expect(result).toMatchObject({
        resourceRef: modelResourceRef(22),
        ok: false,
        attempts: 1,
        message: `${outcome} write`,
      })
    },
  )

  it("clears stored models when the upstream response only contains blank entries", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce([" ", "", "   "])

    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const channel = makeChannel({
      id: 8,
      name: "Blank Upstream",
      models: ["gpt-4o"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(updateChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(8),
      [],
      undefined,
    )
    expect(channel.models).toEqual([])
    expect(result).toMatchObject({
      resourceRef: modelResourceRef(8),
      ok: true,
      oldModels: ["gpt-4o"],
      newModels: [],
    })
  })

  it("retries failed channel fetches and returns a terminal failure after max retries", async () => {
    vi.useFakeTimers()
    fetchChannelModelsMock.mockRejectedValue(new Error("upstream failed"))

    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const channel = makeChannel({
      id: 2,
      name: "Beta",
      models: ["gpt-4o"],
    })

    try {
      const resultPromise = service.runForChannel(channel, 1)
      await vi.runAllTimersAsync()
      const result = await resultPromise

      expect(fetchChannelModelsMock).toHaveBeenCalledTimes(2)
      expect(result).toMatchObject({
        resourceRef: modelResourceRef(2),
        channelName: "Beta",
        ok: false,
        attempts: 2,
        message: "upstream failed",
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("falls back to an unknown error message when terminal failures have no message", async () => {
    fetchChannelModelsMock.mockRejectedValue({
      httpStatus: 503,
    })

    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const channel = makeChannel({
      id: 9,
      name: "Status Only",
      models: ["gpt-4o"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result).toMatchObject({
      resourceRef: modelResourceRef(9),
      ok: false,
      httpStatus: 503,
      attempts: 1,
      message: "Unknown error",
      oldModels: ["gpt-4o"],
    })
  })
})

describe("ModelSyncService - probe-backed filters", () => {
  it("passes channel credentials and model ids to selected probes", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a", "model-b"])
    runApiVerificationProbeMock.mockImplementation(async ({ modelId }) => ({
      id: "text-generation",
      status: modelId === "model-a" ? "pass" : "fail",
      latencyMs: 1,
      summary: "ok",
    }))

    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [makeProbeRule()],
    )
    const channel = makeChannel({
      id: 77,
      name: "Probe Channel",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "sk-channel-key",
      models: ["model-a", "model-b"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(runApiVerificationProbeMock).toHaveBeenCalledWith({
      baseUrl: "https://channel.example.com",
      apiKey: "sk-channel-key",
      apiType: "openai-compatible",
      modelId: "model-a",
      probeId: "text-generation",
      abortSignal: expect.any(AbortSignal),
    })
    expect(runApiVerificationProbeMock).toHaveBeenCalledWith({
      baseUrl: "https://channel.example.com",
      apiKey: "sk-channel-key",
      apiType: "openai-compatible",
      modelId: "model-b",
      probeId: "text-generation",
      abortSignal: expect.any(AbortSignal),
    })
    expect(updateChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "admin-token",
        userId: "1",
      }),
      modelResourceRef(77),
      ["model-a"],
      undefined,
    )
    expect(result).toMatchObject({
      ok: true,
      newModels: ["model-a"],
    })
  })

  it("resolves hidden channel keys through the managed-site provider", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a"])
    const runtimeConfig = makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API })

    const service = new ModelSyncService(
      runtimeConfig,
      undefined,
      undefined,
      undefined,
      [makeProbeRule()],
    )
    const channel = makeChannel({
      id: 78,
      name: "Hidden Key",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "",
      models: [],
    })

    await service.runForChannel(channel, 0)

    expect(fetchChannelSecretKeyMock).toHaveBeenCalledWith(
      runtimeConfig.config,
      modelResourceRef(78),
    )
    expect(runApiVerificationProbeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "sk-resolved-channel-key",
        modelId: "model-a",
        abortSignal: expect.any(AbortSignal),
      }),
    )
  })

  it("caches duplicate probe checks across global and channel rules", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a", "model-b"])

    const duplicateRule = makeProbeRule({ id: "duplicate" })
    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [duplicateRule],
    )
    service.setChannelConfigs(
      makeChannelConfigs(
        {
          79: [makeProbeRule({ id: "channel-duplicate" })],
        },
        "https://example.com",
      ),
    )

    const channel = makeChannel({
      id: 79,
      name: "Cached",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "sk-channel-key",
      models: [],
    })

    await service.runForChannel(channel, 0)

    expect(runApiVerificationProbeMock).toHaveBeenCalledTimes(2)
  })

  it("includes a model when any selected probe passes under match:any", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a"])
    runApiVerificationProbeMock.mockImplementation(
      async ({ probeId }: { probeId: string }) => ({
        id: probeId,
        status: probeId === "text-generation" ? "pass" : "fail",
        latencyMs: 1,
        summary: "ok",
      }),
    )

    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [
        makeProbeRule({
          probeIds: ["text-generation", "tool-calling"],
          match: "any",
        }),
      ],
    )
    const channel = makeChannel({
      id: 99,
      name: "Any Mode",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "sk-key",
      models: [],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result).toMatchObject({
      ok: true,
      newModels: ["model-a"],
    })
    expect(updateChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "admin-token",
        userId: "1",
      }),
      modelResourceRef(99),
      ["model-a"],
      undefined,
    )
  })

  it("marks a model as unmatched when probe execution throws", async () => {
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 92,
        ref: modelResourceRef(92, { siteType: SITE_TYPES.VELOERA }),
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "sk-channel-key",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.VELOERA }),
      cache: new Map<string, boolean>(),
    }
    runApiVerificationProbeMock.mockRejectedValueOnce(
      new Error("probe failed with sk-channel-key"),
    )

    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", context),
    ).resolves.toBe(false)

    expect(context.cache.size).toBe(1)
  })

  it("rejects probe filtering when the channel base URL is missing", async () => {
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 93,
        ref: modelResourceRef(93, { siteType: SITE_TYPES.VELOERA }),
        type: ChannelType.OpenAI,
        baseUrl: "   ",
        credential: "sk-channel-key",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.VELOERA }),
      cache: new Map<string, boolean>(),
    }

    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", context),
    ).rejects.toMatchObject({
      reason: "base-url-missing",
      message:
        "Probe filtering could not run because the channel base URL is missing.",
    })
  })

  it("uses the adapter's protocol decision for a native channel type", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValue({
      managedSites: {
        models: { resolveVerificationProtocol: () => "anthropic" },
      },
    })
    await matchesProbeFilterRule(makeProbeRule(), "model-a", {
      channel: makeChannel({
        id: 1,
        type: "adapter-native-type",
        credential: "sk-test",
      }),
      managedConfig: makeExampleRuntimeConfig(),
      cache: new Map(),
    })
    expect(runApiVerificationProbeMock).toHaveBeenCalledWith(
      expect.objectContaining({ apiType: "anthropic" }),
    )
  })

  it("does not infer a protocol when the adapter declares the channel unsupported", async () => {
    getSiteTypeCapabilitiesMock.mockReturnValue({
      managedSites: {
        models: { resolveVerificationProtocol: () => null },
      },
    })
    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", {
        channel: makeChannel({ id: 1, credential: "sk-test" }),
        managedConfig: makeExampleRuntimeConfig(),
        cache: new Map(),
      }),
    ).rejects.toMatchObject({ reason: "channel-type-unsupported" })
    expect(runApiVerificationProbeMock).not.toHaveBeenCalled()
  })

  it("maps supported string and numeric channel types to verification api types", async () => {
    expect(
      resolveApiVerificationTypeForChannelType(
        SITE_TYPES.NEW_API,
        String(ChannelType.Anthropic),
      ),
    ).toBe("anthropic")
    expect(
      resolveApiVerificationTypeForChannelType(
        SITE_TYPES.NEW_API,
        ChannelType.PaLM,
      ),
    ).toBe("google")
    expect(
      resolveApiVerificationTypeForChannelType(
        SITE_TYPES.AXON_HUB,
        "anthropic",
      ),
    ).toBe("anthropic")
    expect(
      resolveApiVerificationTypeForChannelType(SITE_TYPES.AXON_HUB, "gemini"),
    ).toBe("google")
  })

  it.each([undefined, null, {}])(
    "rejects malformed native channel type %j during protocol selection",
    async (channelType) => {
      expect(
        resolveApiVerificationTypeForChannelType(
          SITE_TYPES.NEW_API,
          channelType,
        ),
      ).toBeNull()
    },
  )

  it.each([
    { channelType: DoneHubChannelType.Gemini, expectedApiType: "google" },
    {
      channelType: DoneHubChannelType.Mistral,
      expectedApiType: "openai-compatible",
    },
  ])(
    "probes DoneHub channel type $channelType using its native protocol",
    async ({ channelType, expectedApiType }) => {
      runApiVerificationProbeMock.mockResolvedValue({ status: "pass" })

      await expect(
        matchesProbeFilterRule(makeProbeRule(), "model-a", {
          channel: makeChannel({
            id: 94,
            ref: modelResourceRef(94, { siteType: SITE_TYPES.DONE_HUB }),
            type: channelType,
            credential: "native-donehub-key",
          }),
          managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.DONE_HUB }),
          cache: new Map<string, boolean>(),
        }),
      ).resolves.toBe(true)

      expect(runApiVerificationProbeMock).toHaveBeenCalledWith(
        expect.objectContaining({
          apiType: expectedApiType,
          apiKey: "native-donehub-key",
          modelId: "model-a",
        }),
      )
    },
  )

  it("does not treat DoneHub Azure Speech as New API Gemini", async () => {
    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", {
        channel: makeChannel({
          id: 94,
          ref: modelResourceRef(94, { siteType: SITE_TYPES.DONE_HUB }),
          type: DoneHubChannelType.AzureSpeech,
          credential: "native-donehub-key",
        }),
        managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.DONE_HUB }),
        cache: new Map<string, boolean>(),
      }),
    ).rejects.toMatchObject({ reason: "channel-type-unsupported" })

    expect(runApiVerificationProbeMock).not.toHaveBeenCalled()
  })

  it("does not update models when probe filtering cannot resolve a hidden key", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a"])
    getManagedSiteCapabilitiesForTypeMock.mockReturnValue({})

    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [makeProbeRule()],
    )
    const channel = makeChannel({
      id: 80,
      name: "Unsupported Provider",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "",
      models: ["model-a"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result).toMatchObject({
      ok: false,
      oldModels: ["model-a"],
    })
    expect(updateChannelModelsMock).not.toHaveBeenCalled()
    expect(runApiVerificationProbeMock).not.toHaveBeenCalled()
  })

  it("does not update models for unsupported channel types", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a"])

    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [makeProbeRule()],
    )
    const channel = makeChannel({
      id: 81,
      name: "Unsupported Type",
      type: ChannelType.Midjourney,
      baseUrl: "https://channel.example.com",
      credential: "sk-channel-key",
      models: ["model-a"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result).toMatchObject({
      ok: false,
      message: "Probe filtering is unsupported for this channel type.",
    })
    expect(updateChannelModelsMock).not.toHaveBeenCalled()
    expect(runApiVerificationProbeMock).not.toHaveBeenCalled()
  })

  it("keeps key-resolution failure messages secret-safe", async () => {
    fetchChannelModelsMock.mockResolvedValueOnce(["model-a"])
    fetchChannelSecretKeyMock.mockRejectedValueOnce(
      new Error("failed with admin-token sk-hidden-channel-key 123456"),
    )

    const service = new ModelSyncService(
      makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      undefined,
      undefined,
      undefined,
      [makeProbeRule()],
    )
    const channel = makeChannel({
      id: 82,
      name: "Secret Safe",
      type: ChannelType.OpenAI,
      baseUrl: "https://channel.example.com",
      credential: "",
      models: ["model-a"],
    })

    const result = await service.runForChannel(channel, 0)

    expect(result.message).not.toContain("admin-token")
    expect(result.message).not.toContain("sk-hidden-channel-key")
    expect(result.message).not.toContain("123456")
    expect(updateChannelModelsMock).not.toHaveBeenCalled()
  })

  it("redacts token-shaped runtime configs from key-resolution failures", async () => {
    fetchChannelSecretKeyMock.mockRejectedValueOnce(
      new Error("failed with runtime-token sk-hidden-channel-key 123456"),
    )
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 83,
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "",
      }),
      managedConfig: {
        siteType: SITE_TYPES.NEW_API,
        config: {
          baseUrl: "https://example.com",
          token: "runtime-token",
          userId: "1",
        },
      } as any,
      cache: new Map<string, boolean>(),
    }

    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", context),
    ).rejects.toMatchObject({
      reason: "key-unavailable",
    })
    const diagnostics = JSON.stringify(loggerMocks.warn.mock.calls)
    expect(diagnostics).not.toContain("runtime-token")
    expect(diagnostics).not.toContain("sk-hidden-channel-key")
  })

  it("redacts Octopus and AxonHub secrets from key-resolution failures", async () => {
    const cases = [
      {
        runtimeConfig: makeRuntimeConfig({ siteType: SITE_TYPES.OCTOPUS }),
        secret: "secret",
      },
      {
        runtimeConfig: makeRuntimeConfig({ siteType: SITE_TYPES.AXON_HUB }),
        secret: "secret",
      },
    ]

    for (const item of cases) {
      fetchChannelSecretKeyMock.mockRejectedValueOnce(
        new Error(`failed with ${item.secret} sk-hidden-channel-key 123456`),
      )
      const context = {
        matching: { fetchSecretKey: fetchChannelSecretKeyMock },
        channel: makeChannel({
          id: 84,
          ref: modelResourceRef(84, { siteType: item.runtimeConfig.siteType }),
          type:
            item.runtimeConfig.siteType === SITE_TYPES.OCTOPUS ? 0 : "openai",
          baseUrl: "https://channel.example.com",
          credential: "",
        }),
        managedConfig: item.runtimeConfig,
        cache: new Map<string, boolean>(),
      }

      await expect(
        matchesProbeFilterRule(makeProbeRule(), "model-a", context),
      ).rejects.toMatchObject({
        reason: "key-unavailable",
      })
    }
  })

  it("rejects unusable keys returned by the managed-site provider", async () => {
    fetchChannelSecretKeyMock.mockResolvedValueOnce("sk-mask***")
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 85,
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      cache: new Map<string, boolean>(),
    }

    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", context),
    ).rejects.toMatchObject({
      reason: "key-unavailable",
    })
  })

  it("resolves a hidden key only once across repeated probe evaluations", async () => {
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 90,
        ref: modelResourceRef(90, { siteType: SITE_TYPES.VELOERA }),
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.VELOERA }),
      cache: new Map<string, boolean>(),
    }

    await matchesProbeFilterRule(makeProbeRule(), "model-a", context)
    await matchesProbeFilterRule(
      makeProbeRule({ id: "other-rule" }),
      "model-b",
      context,
    )

    expect(fetchChannelSecretKeyMock).toHaveBeenCalledTimes(1)
  })

  it("passes explicit model-sync intent through hidden-key resolution before probing", async () => {
    const protectionBypassExecution = userCommandExecution(
      PROTECTION_BYPASS_USER_COMMANDS.SyncManagedSiteModels,
    )
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 90,
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.NEW_API }),
      protectionBypassExecution,
      cache: new Map<string, boolean>(),
    }

    await expect(
      matchesProbeFilterRule(makeProbeRule(), "model-a", context),
    ).resolves.toBe(true)
    expect(fetchChannelSecretKeyMock).toHaveBeenCalledWith(
      context.managedConfig.config,
      context.channel.ref,
      { protectionBypassExecution },
    )
    expect(runApiVerificationProbeMock).toHaveBeenCalledWith(
      expect.objectContaining({
        apiKey: "sk-resolved-channel-key",
        modelId: "model-a",
      }),
    )
  })

  it("treats empty probe rules as non-matches", async () => {
    const context = {
      matching: { fetchSecretKey: fetchChannelSecretKeyMock },
      channel: makeChannel({
        id: 91,
        type: ChannelType.OpenAI,
        baseUrl: "https://channel.example.com",
        credential: "sk-channel-key",
      }),
      managedConfig: makeRuntimeConfig({ siteType: SITE_TYPES.VELOERA }),
      cache: new Map<string, boolean>(),
    }

    await expect(
      matchesProbeFilterRule(
        makeProbeRule({ probeIds: [] }),
        "model-a",
        context,
      ),
    ).resolves.toBe(false)

    expect(runApiVerificationProbeMock).not.toHaveBeenCalled()
  })
})

describe("ModelSyncService - batching and mapping", () => {
  it("returns empty statistics without progress callbacks when no channels are provided", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const onProgress = vi.fn()

    const result = await service.runBatch([], {
      concurrency: 0,
      maxRetries: 0,
      onProgress,
    })

    expect(onProgress).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      items: [],
      statistics: {
        total: 0,
        successCount: 0,
        failureCount: 0,
      },
    })
  })

  it("records failures when a worker throws unexpectedly during batch execution", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const runForChannelSpy = vi
      .spyOn(service, "runForChannel")
      .mockImplementation(async (channel): Promise<ExecutionItemResult> => {
        if (channel.ref.resourceId === "2") {
          throw new Error("worker exploded")
        }

        return {
          resourceRef: channel.ref,
          channelName: channel.name,
          ok: true,
          attempts: 0,
          finishedAt: 1,
          message: "Success",
        }
      })

    const onProgress = vi.fn()
    const result = await service.runBatch(
      [
        makeChannel({ id: 1, name: "Alpha", models: [] }),
        makeChannel({ id: 2, name: "Beta", models: [] }),
      ],
      {
        concurrency: 5,
        maxRetries: 0,
        onProgress,
      },
    )

    expect(runForChannelSpy).toHaveBeenCalledTimes(2)
    expect(onProgress).toHaveBeenCalledTimes(2)
    expect(result.statistics).toMatchObject({
      total: 2,
      successCount: 1,
      failureCount: 1,
    })
    expect(result.items).toEqual([
      expect.objectContaining({
        resourceRef: modelResourceRef(1),
        ok: true,
      }),
      expect.objectContaining({
        resourceRef: modelResourceRef(2),
        ok: false,
        attempts: 1,
        message: "worker exploded",
      }),
    ])
  })

  it("marks a channel failed when per-channel processing exceeds the configured timeout", async () => {
    vi.useFakeTimers()
    try {
      const service = new ModelSyncService(makeExampleRuntimeConfig())
      const runForChannelSpy = vi
        .spyOn(service, "runForChannel")
        .mockImplementation(
          () => new Promise<ExecutionItemResult>(() => undefined),
        )

      const onProgress = vi.fn()
      const resultPromise = service.runBatch(
        [makeChannel({ id: 10, name: "Slow Channel", models: ["gpt-4o"] })],
        {
          concurrency: 1,
          maxRetries: 2,
          channelProcessingTimeout: 1,
          onProgress,
        },
      )

      await vi.advanceTimersByTimeAsync(1_000)
      const result = await resultPromise

      expect(runForChannelSpy).toHaveBeenCalledTimes(1)
      expect(runForChannelSpy).toHaveBeenCalledWith(
        expect.objectContaining({ ref: modelResourceRef(10) }),
        2,
        expect.any(AbortSignal),
        expect.any(Object),
      )
      expect(result.statistics).toMatchObject({
        total: 1,
        successCount: 0,
        failureCount: 1,
      })
      expect(result.items).toEqual([
        expect.objectContaining({
          resourceRef: modelResourceRef(10),
          channelName: "Slow Channel",
          ok: false,
          attempts: 3,
          message: "managedSiteModelSync:execution.errors.channelTimeout",
        }),
      ])
      expect(onProgress).toHaveBeenCalledWith({
        completed: 1,
        total: 1,
        lastResult: expect.objectContaining({
          resourceRef: modelResourceRef(10),
          ok: false,
          message: "managedSiteModelSync:execution.errors.channelTimeout",
        }),
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it("lets an in-flight model write settle while stopping pending channels", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const controller = new AbortController()
    const finish = createDeferred<void>()
    const sending = createDeferred<void>()
    fetchChannelModelsMock.mockResolvedValue(["new"])
    updateChannelModelsMock.mockImplementationOnce(async () => {
      sending.resolve()
      await finish.promise
      return { outcome: "succeeded", data: undefined, confirmedEffects: [] }
    })
    const batch = service.runBatch(
      [makeChannel({ id: 1 }), makeChannel({ id: 2 })],
      {
        concurrency: 1,
        maxRetries: 1,
        requestScheduling: {
          priority: REQUEST_SCHEDULING_PRIORITIES.Foreground,
          queueSignal: controller.signal,
        },
      },
    )
    await sending.promise
    controller.abort(new SiteRequestDeferred())
    finish.resolve()
    expect((await batch).items).toMatchObject([
      { ok: true, newModels: ["new"] },
      { ok: false, attempts: 0 },
    ])
    expect(updateChannelModelsMock).toHaveBeenCalledOnce()
    expect(fetchChannelModelsMock).toHaveBeenCalledOnce()
  })
  it.each(["resume", "cancel", "backoff"])(
    "applies the user budget at admission and stops queued batch work (%s)",
    async (mode) => {
      vi.useFakeTimers()
      try {
        const service = new ModelSyncService(makeExampleRuntimeConfig(), {
          requestsPerMinute: 20,
          burst: 1,
        })
        const limiter = createSiteRequestLeaseLimiter({
          maxConcurrentPerSite: 2,
          requestsPerMinute: 120,
          burst: 10,
        })
        const start = Date.now()
        if (mode !== "backoff") limiter.pause("test", "15")
        const sends: number[] = []
        const controller = new AbortController()
        const run = vi.spyOn(service, "runForChannel")
        fetchChannelModelsMock.mockImplementation(
          async (_config, _ref, options) =>
            limiter(
              "test",
              () => {
                sends.push(Date.now() - start)
                const result =
                  mode === "backoff"
                    ? Promise.reject(new Error("offline"))
                    : Promise.resolve(["old"])
                return { result, completion: result }
              },
              options.requestScheduling.queueSignal,
              options.requestScheduling,
            ),
        )
        const batch = service.runBatch(
          Array.from({ length: 8 }, (_, id) =>
            makeChannel({ id: id + 1, models: ["old"] }),
          ),
          {
            concurrency: 2,
            maxRetries: 1,
            requestScheduling: {
              priority: REQUEST_SCHEDULING_PRIORITIES.Foreground,
              queueSignal: controller.signal,
            },
          },
        )
        await vi.advanceTimersByTimeAsync(500)
        if (mode === "resume") {
          await vi.advanceTimersByTimeAsync(14500)
          expect(sends).toEqual([15000])
          await vi.advanceTimersByTimeAsync(22000)
          expect(sends).toEqual([
            15000, 18000, 21000, 24000, 27000, 30000, 33000, 36000,
          ])
        } else {
          controller.abort(new SiteRequestDeferred())
          await vi.advanceTimersByTimeAsync(1)
          expect(
            await Promise.race([batch, Promise.resolve("pending")]),
          ).not.toBe("pending")
          expect(run).toHaveBeenCalledTimes(2)
          const result = await batch
          expect(result.items).toHaveLength(8)
          expect(
            result.items
              .slice(2)
              .every(
                (item) =>
                  item.attempts === 0 &&
                  item.message === "common:status.cancelled",
              ),
          ).toBe(true)
          await vi.advanceTimersByTimeAsync(60000)
          expect(sends).toHaveLength(mode === "backoff" ? 1 : 0)
        }
        await batch
      } finally {
        vi.useRealTimers()
      }
    },
  )
  it("uses a per-channel deadline without explicit queue options and skips backoff after cancellation", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig(), {
      requestsPerMinute: 30,
      burst: 1,
    })
    const channel = makeChannel({ id: 42, models: ["old"] })
    fetchChannelModelsMock.mockResolvedValueOnce(["old"])
    await service.runBatch([channel], {
      concurrency: 1,
      maxRetries: 0,
      channelProcessingTimeout: 90,
    })
    expect(
      fetchChannelModelsMock.mock.calls[0]?.[2].requestScheduling,
    ).toMatchObject({
      deadlineAt: expect.any(Number),
      budget: expect.anything(),
    })
    const controller = new AbortController()
    fetchChannelModelsMock.mockImplementationOnce(async () => {
      controller.abort()
      throw new Error("offline")
    })
    const result = await service.runBatch([channel], {
      concurrency: 1,
      maxRetries: 2,
      requestScheduling: {
        priority: "foreground",
        queueSignal: controller.signal,
      },
    })
    expect(result.items[0]).toMatchObject({ attempts: 1, ok: false })
    expect(fetchChannelModelsMock).toHaveBeenCalledTimes(2)
  })
  it("does not consume retries after a queue deadline and preserves the last models", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const channel = makeChannel({ id: 55, models: ["old"] })
    fetchChannelModelsMock.mockRejectedValue(
      new SiteRequestDeferred(Date.now() + 60000),
    )
    const item = await service.runForChannel(channel, 2)
    expect(item).toMatchObject({
      ok: false,
      oldModels: ["old"],
      attempts: 1,
      retryAt: expect.any(Number),
    })
    expect(fetchChannelModelsMock).toHaveBeenCalledOnce()
  })
  it("keeps rate limiting in model sync and also respects the generic site limiter", async () => {
    const acquire = vi.fn().mockResolvedValue(undefined)
    const service = new ModelSyncService(makeExampleRuntimeConfig(), {
      requestsPerMinute: 120,
      burst: 5,
    })
    ;(service as any).rateLimiter = { acquire }

    fetchChannelModelsMock.mockResolvedValueOnce(["gpt-4o"])

    await service.fetchChannelModels(modelResourceRef(123))

    expect(acquire).toHaveBeenCalledTimes(1)
    expect(fetchChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      undefined,
    )
  })

  it("passes abort signals to fetch and update requests", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const controller = new AbortController()

    fetchChannelModelsMock.mockResolvedValueOnce(["gpt-4o"])
    updateChannelModelsMock.mockResolvedValueOnce({
      outcome: "succeeded",
      data: undefined,
      confirmedEffects: [
        { kind: "models-updated", resourceKind: "channel", resourceId: 123 },
      ],
    })
    updateChannelModelMappingMock.mockResolvedValueOnce({
      outcome: "succeeded",
      data: undefined,
      confirmedEffects: [
        {
          kind: "model-mapping-updated",
          resourceKind: "channel",
          resourceId: 123,
        },
      ],
    })

    await service.fetchChannelModels(modelResourceRef(123), controller.signal)
    await service.updateChannelModels(
      makeChannel({ id: 123, models: [] }),
      ["gpt-4o"],
      controller.signal,
    )
    await service.updateChannelModelMapping(
      makeChannel({ id: 123, models: ["gpt-4o"] }),
      { "gpt-4o": "gpt-4o" },
      controller.signal,
    )

    expect(fetchChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      { signal: controller.signal },
    )
    expect(updateChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      ["gpt-4o"],
      { signal: controller.signal },
    )
    expect(updateChannelModelMappingMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      ["gpt-4o"],
      { "gpt-4o": "gpt-4o" },
      { signal: controller.signal },
    )
  })

  it("combines abort signals with generic site limiting when model sync is rate-limited", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig(), {
      requestsPerMinute: 120,
      burst: 5,
    })
    const controller = new AbortController()

    fetchChannelModelsMock.mockResolvedValueOnce(["gpt-4o"])

    await service.fetchChannelModels(modelResourceRef(123), controller.signal)

    expect(fetchChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      {
        signal: controller.signal,
      },
    )
  })

  it("throws before request work when the abort signal is already cancelled", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const controller = new AbortController()
    controller.abort(new Error("cancelled"))

    await expect(
      service.fetchChannelModels(modelResourceRef(123), controller.signal),
    ).rejects.toThrow("cancelled")
    await expect(
      service.updateChannelModels(
        makeChannel({ id: 123, models: [] }),
        ["gpt-4o"],
        controller.signal,
      ),
    ).rejects.toThrow("cancelled")
    await expect(
      service.updateChannelModelMapping(
        makeChannel({ id: 123, models: ["gpt-4o"] }),
        { "gpt-4o": "gpt-4o" },
        controller.signal,
      ),
    ).rejects.toThrow("cancelled")
  })

  it("rethrows cancellation after fetch before channel update", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    const controller = new AbortController()

    fetchChannelModelsMock.mockImplementationOnce(async () => {
      controller.abort(new Error("cancelled after fetch"))
      return ["gpt-4o"]
    })

    await expect(
      service.runForChannel(
        makeChannel({ id: 123, models: [] }),
        0,
        controller.signal,
      ),
    ).rejects.toThrow("cancelled after fetch")

    expect(updateChannelModelsMock).not.toHaveBeenCalled()
  })

  it("does not run a model-sync throttle when model sync has no configured limiter", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())

    fetchChannelModelsMock.mockResolvedValueOnce(["gpt-4o"])

    await service.fetchChannelModels(modelResourceRef(123))

    expect(fetchChannelModelsMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(123),
      undefined,
    )
  })

  it("merges existing channel models with mapping keys before updating model_mapping", async () => {
    const service = new ModelSyncService(makeExampleRuntimeConfig())

    updateChannelModelMappingMock.mockResolvedValueOnce({
      outcome: "succeeded",
      data: undefined,
      confirmedEffects: [
        {
          kind: "model-mapping-updated",
          resourceKind: "channel",
          resourceId: 3,
        },
      ],
    })

    await service.updateChannelModelMapping(
      makeChannel({
        id: 3,
        name: "Gamma",
        models: ["gpt-4o", "claude-3"],
      }),
      {
        "gpt-4o": "gpt-4o",
        "deepseek-chat": "deepseek-chat",
      },
    )

    expect(updateChannelModelMappingMock).toHaveBeenCalledWith(
      expect.objectContaining({
        baseUrl: "https://example.com",
        adminToken: "token",
        userId: "1",
      }),
      modelResourceRef(3),
      ["gpt-4o", "claude-3", "deepseek-chat"],
      {
        "gpt-4o": "gpt-4o",
        "deepseek-chat": "deepseek-chat",
      },
      undefined,
    )
  })

  it("rate-limits the fresh read used to reconcile an uncertain mapping update", async () => {
    const acquire = vi.fn().mockResolvedValue(undefined)
    const service = new ModelSyncService(makeExampleRuntimeConfig())
    ;(service as any).rateLimiter = { acquire }
    updateChannelModelMappingMock.mockResolvedValueOnce({
      outcome: "uncertain",
      diagnostic: { message: "Mapping outcome is uncertain" },
    })
    listAllChannelsMock.mockImplementationOnce(async (_config, options) => {
      await options.beforeRequest()
      return { items: [], total: 0, type_counts: {} }
    })

    await expect(
      service.updateChannelModelMapping(
        makeChannel({ id: 3, models: ["gpt-4o"] }),
        { "gpt-4o": "gpt-4o" },
      ),
    ).rejects.toMatchObject({
      name: "ModelSyncMutationError",
      retryDecision: "reconcile-required",
    })

    expect(updateChannelModelMappingMock).toHaveBeenCalledOnce()
    expect(listAllChannelsMock).toHaveBeenCalledOnce()
    expect(acquire).toHaveBeenCalledTimes(2)
  })
})
