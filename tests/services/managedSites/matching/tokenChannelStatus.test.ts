import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  buildAccountKeyResourceRuntimeKey,
  buildServiceCredentialRuntimeKey,
  formatAccountRuntimeKeySecretForSite,
} from "~/services/accounts/keys/accountRuntimeKeys"
import * as openaiCompatible from "~/services/aiApi/openaiCompatible"
import { MANAGED_RESOURCE_EXACT_MATCH_BASES } from "~/services/apiAdapters/contracts/managedResourceMatching"
import { magpieManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/magpie"
import { newApiManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/newApi"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import {
  MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS,
  MANAGED_SITE_CHANNEL_MATCH_UNRESOLVED_REASONS,
  MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS,
  MatchResolutionUnresolvedError,
} from "~/services/managedSites/matching/channelMatch"
import {
  getManagedSiteTokenChannelStatus,
  MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS,
  MANAGED_SITE_TOKEN_CHANNEL_STATUSES,
  resolveManagedSiteTokenChannelStatusWithVerifiedKey,
} from "~/services/managedSites/matching/tokenChannelStatus"
import { supportsManagedSiteBaseUrlChannelLookup } from "~/services/managedSites/utils/managedSite"
import type { ManagedSiteChannelDraftSource } from "~/types/managedSiteChannelDraft"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"
import {
  buildManagedResourceMatchCandidate,
  matchingResourceRef,
} from "~~/tests/test-utils/managedResourceMatching"
import { createManagedSiteCapabilitiesStub } from "~~/tests/test-utils/managedSiteCapabilitiesFactory"

const buildExpectedAssessment = (
  overrides: Record<string, unknown> = {},
  resourceRef = matchingResourceRef(12),
) => ({
  searchBaseUrl: "https://api.example.com",
  searchCompleted: true,
  url: {
    matched: true,
    candidateCount: 1,
    channel: {
      ref: resourceRef,
      name: "Managed Channel 12",
    },
  },
  key: {
    comparable: true,
    matched: true,
    reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.MATCHED,
    channel: {
      ref: resourceRef,
      name: "Managed Channel 12",
    },
  },
  models: {
    comparable: true,
    matched: true,
    reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.EXACT,
    channel: {
      ref: resourceRef,
      name: "Managed Channel 12",
    },
    similarityScore: 1,
  },
  ...overrides,
})

const sessionResyncExecution = {
  version: 2 as const,
  kind: "automatic" as const,
  feature: "managed_site_channels" as const,
  trigger: "background_recovery" as const,
  surface: "background" as const,
}

const sessionResyncOptions = {
  protectionBypassExecution: sessionResyncExecution,
}

const { resolveDisplayAccountRuntimeKeySecretMock } = vi.hoisted(() => ({
  resolveDisplayAccountRuntimeKeySecretMock: vi.fn(),
}))

const { getNewApiLoginAssistConfigMock } = vi.hoisted(() => ({
  getNewApiLoginAssistConfigMock: vi.fn(),
}))

const { hasNewApiAuthenticatedBrowserSessionMock } = vi.hoisted(() => ({
  hasNewApiAuthenticatedBrowserSessionMock: vi.fn(),
}))

const { resolveManagedUpstreamResourceFeatureCapabilitiesMock } = vi.hoisted(
  () => ({
    resolveManagedUpstreamResourceFeatureCapabilitiesMock: vi.fn(),
  }),
)

vi.mock("~/services/accounts/utils/apiServiceRequest", () => ({
  resolveDisplayAccountRuntimeKeySecret: (...args: unknown[]) =>
    resolveDisplayAccountRuntimeKeySecretMock(...args),
}))

vi.mock(
  "~/services/managedSites/providers/newApi/newApiChannelSecrets",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/managedSites/providers/newApi/newApiChannelSecrets")
      >()

    return {
      ...actual,
      getNewApiLoginAssistConfig: (...args: unknown[]) =>
        getNewApiLoginAssistConfigMock(...args),
    }
  },
)

vi.mock(
  "~/services/managedSites/providers/newApi/newApiSession",
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import("~/services/managedSites/providers/newApi/newApiSession")
      >()

    return {
      ...actual,
      hasNewApiAuthenticatedBrowserSession: (...args: unknown[]) =>
        hasNewApiAuthenticatedBrowserSessionMock(...args),
    }
  },
)

const buildRecoverableVerificationUnavailableStatus = (
  overrides: Record<string, unknown> = {},
) => ({
  status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
  reason:
    MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
  assessment: {
    searchBaseUrl: "https://api.example.com",
    searchCompleted: true,
    url: {
      matched: true,
      candidateCount: 1,
      channel: {
        ref: matchingResourceRef(12),
        name: "Managed Channel 12",
      },
    },
    key: {
      comparable: false,
      matched: false,
      reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.COMPARISON_UNAVAILABLE,
      channel: undefined,
    },
    models: {
      comparable: true,
      matched: true,
      reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.EXACT,
      channel: {
        ref: matchingResourceRef(12),
        name: "Managed Channel 12",
      },
      similarityScore: 1,
    },
  },
  ...overrides,
})

describe("resolveManagedSiteTokenChannelStatusWithVerifiedKey", () => {
  it("returns the original status when there is no assessment to update", () => {
    const status = {
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.INPUT_PREPARATION_FAILED,
    }

    expect(
      resolveManagedSiteTokenChannelStatusWithVerifiedKey({
        status,
        tokenKey: "sk-token-secret",
        resourceRef: matchingResourceRef(12),
        channelKey: "sk-token-secret",
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toBe(status)
  })

  it.each([
    matchingResourceRef(999),
    matchingResourceRef(12, { scopeKey: "https://other.example" }),
    matchingResourceRef(12, { siteType: SITE_TYPES.DONE_HUB }),
  ])(
    "ignores a verified key for a resource absent from the current assessment: %o",
    (resourceRef) => {
      const status = buildRecoverableVerificationUnavailableStatus()
      const result = resolveManagedSiteTokenChannelStatusWithVerifiedKey({
        status,
        tokenKey: "sk-token-secret",
        resourceRef,
        channelKey: "sk-token-secret",
        siteType: SITE_TYPES.NEW_API,
      })

      expect(result).toBe(status)
      expect(result).not.toHaveProperty("resolvedChannelKeysByResourceKey")
    },
  )

  it("marks the token as added when the verified channel key matches the token key", () => {
    const result = resolveManagedSiteTokenChannelStatusWithVerifiedKey({
      status: buildRecoverableVerificationUnavailableStatus() as any,
      tokenKey: "sk-token-secret",
      resourceRef: matchingResourceRef(12),
      channelKey: "sk-token-secret",
      siteType: SITE_TYPES.NEW_API,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
      matchedChannel: {
        ref: matchingResourceRef(12),
        name: "Managed Channel 12",
      },
      resolvedChannelKeysByResourceKey: {
        [getManagedResourceRefKey(matchingResourceRef(12))]: "sk-token-secret",
      },
      assessment: buildExpectedAssessment(),
    })
  })

  it("marks the token as not added when the sole verified key does not match", () => {
    const result = resolveManagedSiteTokenChannelStatusWithVerifiedKey({
      status: buildRecoverableVerificationUnavailableStatus() as any,
      tokenKey: "sk-token-secret",
      resourceRef: matchingResourceRef(12),
      channelKey: "sk-other-secret",
      siteType: SITE_TYPES.NEW_API,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
      resolvedChannelKeysByResourceKey: {
        [getManagedResourceRefKey(matchingResourceRef(12))]: "sk-other-secret",
      },
      assessment: buildExpectedAssessment({
        key: {
          comparable: true,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.NO_MATCH,
          channel: undefined,
        },
      }),
    })
  })

  it("marks the token as not added when the verified key has no URL, key, or model match", () => {
    const status = buildRecoverableVerificationUnavailableStatus() as any
    status.assessment = {
      ...status.assessment,
      url: {
        matched: false,
        candidateCount: 0,
        channel: {
          ref: matchingResourceRef(12),
          name: "Managed Channel 12",
        },
      },
      models: {
        comparable: true,
        matched: false,
        reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MATCH,
        channel: undefined,
      },
    }

    const result = resolveManagedSiteTokenChannelStatusWithVerifiedKey({
      status,
      tokenKey: "sk-token-secret",
      resourceRef: matchingResourceRef(12),
      channelKey: "sk-other-secret",
      siteType: SITE_TYPES.NEW_API,
    })

    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
      resolvedChannelKeysByResourceKey: {
        [getManagedResourceRefKey(matchingResourceRef(12))]: "sk-other-secret",
      },
      assessment: {
        url: {
          matched: false,
        },
        key: {
          matched: false,
        },
        models: {
          matched: false,
        },
      },
    })
  })
})

describe("getManagedSiteTokenChannelStatus", () => {
  it("keeps malformed inventories unknown instead of treating them as empty", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const runtimeKey = buildNewApiRuntimeKey(
      account,
      buildNewApiToken({ key: "" }),
    )
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({ total: 1, type_counts: {} }),
      },
    })
    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey,
      managedSite,
    })
    expect(result).toMatchObject({
      status: "unknown",
      reason: "backend-search-failed",
    })
    expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "preserves unknown evidence or cancellation when mask preflight fails (abort=%s)",
    async (abort) => {
      const account = buildDisplaySiteData({ siteType: SITE_TYPES.NEW_API })
      const runtimeKey = {
        ...buildNewApiRuntimeKey(account, buildNewApiToken({ key: "" })),
        keyMask: { prefix: "abcd", suffix: "1234" },
      }
      const controller = new AbortController()
      const managedSite = createManagedSiteCapabilitiesStub({
        siteType: SITE_TYPES.NEW_API,
        channelDrafts: {
          prepareFormData: vi.fn(async () => {
            if (abort) controller.abort()
            throw new Error("preflight unavailable")
          }),
        },
      })
      const pending = getManagedSiteTokenChannelStatus({
        runtimeKey,
        managedSite,
        signal: controller.signal,
      })
      if (abort)
        await expect(pending).rejects.toMatchObject({ name: "AbortError" })
      else
        await expect(pending).resolves.toMatchObject({
          status: "unknown",
          reason:
            MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.INPUT_PREPARATION_FAILED,
        })
      expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
    },
  )

  it("preserves a raw account mask that matches a prefixed credential on an exact-comparison gateway", async () => {
    const account = buildDisplaySiteData({
      baseUrl: "https://api.example.com",
      siteType: SITE_TYPES.NEW_API,
    })
    const runtimeKey = {
      ...buildNewApiRuntimeKey(account, buildNewApiToken({ key: "" })),
      keyMask: { prefix: "abcd", suffix: "1234" },
    }
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementation(
      async (_, key, options) => {
        options.onInventoryCacheHit?.()
        return { ...key, secret: "sk-abcd-original-1234" }
      },
    )
    const managedSite = createManagedSiteCapabilitiesStub({
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
      channelDrafts: {
        prepareFormData: vi.fn(
          async (source: ManagedSiteChannelDraftSource) => ({
            name: source.name,
            type: 1,
            key: source.apiKey,
            base_url: source.baseUrl,
            models: ["gpt-4o"],
            groups: [],
            priority: 0,
            weight: 0,
            enabled: true,
          }),
        ),
      },
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(1, {
                siteType: SITE_TYPES.CLAUDE_CODE_HUB,
              }),
              base_url: account.baseUrl,
              key: "sk-abcd-original-1234",
              models: "gpt-4o",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })
    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey,
      managedSite,
    })
    expect(result.sourceKeyFromCache).toBe(true)
    expect(result.status).toBe("added")
    expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledOnce()
  })

  it.each(["abcd-original-hidden-1234", "abcd-different-hidden-1234"])(
    "continues exact verification for compatible masks: %s",
    async (targetKey) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://api.example.com",
      })
      const runtimeKey = {
        ...buildNewApiRuntimeKey(account, buildNewApiToken({ key: "" })),
        keyMask: { prefix: "abcd", suffix: "1234" },
      }
      resolveDisplayAccountRuntimeKeySecretMock.mockResolvedValue({
        ...runtimeKey,
        secret: "abcd-original-hidden-1234",
      })
      const fetchSecretKey = vi.fn().mockResolvedValue(targetKey)
      const search = vi.fn().mockResolvedValue({
        items: [
          {
            ...buildManagedResourceMatchCandidate({
              base_url: account.baseUrl,
              key: "abcd••••••1234",
              models: "gpt-4o",
            }),
            keyMasks: [{ prefix: "abcd", suffix: "1234" }],
          },
        ],
        total: 1,
        type_counts: {},
      })
      const managedSite = createManagedSiteCapabilitiesStub({
        channelDrafts: {
          prepareFormData: vi.fn(
            async (source: ManagedSiteChannelDraftSource) => ({
              name: source.name,
              type: 1,
              key: source.apiKey,
              base_url: source.baseUrl,
              models: ["gpt-4o"],
              groups: [],
              priority: 0,
              weight: 0,
              enabled: true,
            }),
          ),
        },
        matching: { fetchSecretKey, search },
      })
      const result = await getManagedSiteTokenChannelStatus({
        runtimeKey,
        managedSite,
        ...sessionResyncOptions,
      })
      expect(result.status).toBe(
        targetKey === "abcd-original-hidden-1234" ? "added" : "not-added",
      )
      expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledOnce()
      expect(fetchSecretKey).toHaveBeenCalledOnce()
      expect(search).toHaveBeenCalledOnce()
    },
  )

  it.each(["empty inventory", "conflicting masks"])(
    "returns not-added before resolving the account key for %s",
    async (kind) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://api.example.com",
      })
      const runtimeKey = {
        ...buildNewApiRuntimeKey(account, buildNewApiToken({ key: "" })),
        keyMask: { prefix: "abcd", suffix: "1234" },
      }
      resolveDisplayAccountRuntimeKeySecretMock.mockRejectedValue(
        new Error("must not reveal source"),
      )
      const fetchSecretKey = vi
        .fn()
        .mockRejectedValue(new Error("must not reveal target"))
      const managedSite = createManagedSiteCapabilitiesStub({
        channelDrafts: {
          prepareFormData: vi.fn(
            async (source: ManagedSiteChannelDraftSource) => ({
              name: source.name,
              type: 1,
              key: source.apiKey,
              base_url: source.baseUrl,
              models: [],
              groups: [],
              priority: 0,
              weight: 0,
              enabled: true,
            }),
          ),
        },
        matching: {
          fetchSecretKey,
          search: vi.fn().mockResolvedValue({
            items:
              kind === "empty inventory"
                ? []
                : [
                    {
                      ...buildManagedResourceMatchCandidate({
                        base_url: account.baseUrl,
                        key: "wxyz••••••1234",
                      }),
                      keyMasks: [{ prefix: "wxyz", suffix: "1234" }],
                    },
                  ],
            total: kind === "empty inventory" ? 0 : 1,
            type_counts: {},
          }),
        },
      })
      const result = await getManagedSiteTokenChannelStatus({
        runtimeKey,
        managedSite,
        ...sessionResyncOptions,
      })
      expect(result.status).toBe(MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED)
      expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
      expect(fetchSecretKey).not.toHaveBeenCalled()
    },
  )

  it.each([
    {
      siteType: SITE_TYPES.MAGPIE,
      candidate: "absent",
      expected: "not-added",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.MAGPIE,
      candidate: "different-key",
      expected: "not-added",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.MAGPIE,
      candidate: "matching-key",
      expected: "added",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.MAGPIE,
      candidate: "hidden-key",
      expected: "unknown",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "absent",
      expected: "not-added",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "different-key",
      expected: "not-added",
      reads: 0,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "matching-key",
      expected: "added",
      reads: 1,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "different-models",
      expected: "unknown",
      reads: 1,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "hidden-key",
      expected: "unknown",
      reads: 1,
    },
    {
      siteType: SITE_TYPES.NEW_API,
      candidate: "search-failed",
      expected: "unknown",
      reads: 0,
    },
  ])(
    "reads models only when needed for $siteType / $candidate",
    async ({ siteType, candidate, expected, reads }) => {
      const fetchModels = vi
        .spyOn(openaiCompatible, "fetchOpenAICompatibleModelIds")
        .mockResolvedValue(["gpt-4o"])
      try {
        const search = vi.fn().mockResolvedValue(
          candidate === "search-failed"
            ? null
            : {
                items:
                  candidate === "absent"
                    ? []
                    : [
                        buildManagedResourceMatchCandidate({
                          ref: matchingResourceRef("model-order", { siteType }),
                          base_url: "https://api.example.com",
                          key:
                            candidate === "different-key"
                              ? "another-key"
                              : candidate === "hidden-key"
                                ? "sk-****"
                                : "test-token-key",
                          models:
                            candidate === "different-models"
                              ? "other-model"
                              : "gpt-4o",
                        }),
                      ],
                total: candidate === "absent" ? 0 : 1,
              },
        )
        const nativeSite =
          siteType === SITE_TYPES.MAGPIE
            ? magpieManagedSiteCapabilities
            : newApiManagedSiteCapabilities
        const managedSite = createManagedSiteCapabilitiesStub({
          siteType,
          channelDrafts: nativeSite.channelDrafts,
          matching: {
            exactMatchBasis: nativeSite.matching.exactMatchBasis,
            search,
          },
        })
        const result = await getManagedSiteTokenChannelStatus({
          runtimeKey: buildNewApiRuntimeKey(
            buildDisplaySiteData({ baseUrl: "https://api.example.com" }),
            buildNewApiToken({ key: "test-token-key" }),
          ),
          managedSite,
        })
        expect(result.status).toBe(expected)
        expect(fetchModels).toHaveBeenCalledTimes(reads)
        expect(search).toHaveBeenCalledOnce()
        if (candidate === "hidden-key")
          expect(result).toMatchObject({
            reason:
              MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
          })
        if (candidate === "search-failed")
          expect(result).toMatchObject({
            reason:
              MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.BACKEND_SEARCH_FAILED,
          })
      } finally {
        fetchModels.mockRestore()
      }
    },
  )

  beforeEach(() => {
    resolveDisplayAccountRuntimeKeySecretMock.mockReset()
    resolveDisplayAccountRuntimeKeySecretMock.mockImplementation(
      async (_account, token) => token,
    )
    getNewApiLoginAssistConfigMock.mockReset()
    getNewApiLoginAssistConfigMock.mockResolvedValue({
      baseUrl: "https://managed.example",
      username: "admin",
      password: "secret-password",
      totpSecret: "JBSWY3DPEHPK3PXP",
    })
    hasNewApiAuthenticatedBrowserSessionMock.mockReset()
    hasNewApiAuthenticatedBrowserSessionMock.mockResolvedValue(false)
    resolveManagedUpstreamResourceFeatureCapabilitiesMock.mockReset()
    resolveManagedUpstreamResourceFeatureCapabilitiesMock.mockImplementation(
      (siteType, feature) => ({
        supported: false,
        siteType,
        feature,
        reason: "feature-slice-disabled",
      }),
    )
  })

  it.each([
    { siteType: SITE_TYPES.NEW_API, resourceId: 12 },
    { siteType: SITE_TYPES.AXON_HUB, resourceId: "native/12+=" },
  ])(
    "preserves the stable $siteType identity when an exact comparable channel match exists",
    async ({ siteType, resourceId }) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://api.example.com",
      })
      const token = buildNewApiToken({ key: "test-token-key" })
      const exactMatch = {
        ...buildManagedResourceMatchCandidate({
          ref: matchingResourceRef(12),
          name: "Managed Channel 12",
          base_url: "https://api.example.com",
          models: "gpt-4o",
          key: "test-token-key",
        }),
        ref: matchingResourceRef(resourceId, { siteType }),
      }
      const managedSite = createManagedSiteCapabilitiesStub({
        siteType,
        matching: {
          search: vi.fn().mockResolvedValue({
            items: [exactMatch],
            total: 1,
            type_counts: {},
          }),
        },
      })

      const result = await getManagedSiteTokenChannelStatus({
        runtimeKey: buildNewApiRuntimeKey(account, token),
        managedSite,
      })

      expect(result).toEqual({
        status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
        matchedChannel: {
          ref: matchingResourceRef(resourceId, { siteType }),
          name: "Managed Channel 12",
        },
        assessment: buildExpectedAssessment(
          {},
          matchingResourceRef(resourceId, { siteType }),
        ),
      })
    },
  )

  it("lets the provider match policy evaluate an empty model list", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const exactMatch = buildManagedResourceMatchCandidate({
      ref: matchingResourceRef(13, { siteType: SITE_TYPES.SUB2API }),
      name: "URL and key duplicate",
      base_url: "https://api.example.com",
      models: "",
      key: "test-token-key",
    })
    const searchChannel = vi
      .fn()
      .mockResolvedValue({ items: [exactMatch], total: 1, type_counts: {} })
    const managedSite = createManagedSiteCapabilitiesStub({
      siteType: SITE_TYPES.SUB2API,
      channelDrafts: {
        prepareFormData: vi.fn().mockResolvedValue({
          name: "Imported account",
          type: 1,
          key: "test-token-key",
          base_url: "https://api.example.com",
          models: [],
          groups: [],
          priority: 1,
          weight: 1,
          enabled: true,
        }),
      },
      matching: {
        exactMatchBasis: MANAGED_RESOURCE_EXACT_MATCH_BASES.URL_KEY,
        search: searchChannel,
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(searchChannel).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
      matchedChannel: {
        ref: matchingResourceRef(13, { siteType: SITE_TYPES.SUB2API }),
        name: "URL and key duplicate",
      },
    })
  })

  it.each(["service credential", "native key"])(
    "matches a %s using its API endpoint and supplied secret",
    async (sourceKind) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://dashboard.example.invalid",
        siteType:
          sourceKind === "service credential"
            ? SITE_TYPES.SHAREDCHAT
            : SITE_TYPES.OPENROUTER,
      })
      const baseUrl = "https://runtime.example.invalid/api/v1"
      const secret = "test-native-create-secret"
      const runtimeKey =
        sourceKind === "service credential"
          ? buildServiceCredentialRuntimeKey(account, {
              kind: "singleton_service_key",
              service: "codex",
              label: "Selected key",
              key: secret,
              baseUrl,
              isAuthenticated: true,
            })
          : {
              ...buildAccountKeyResourceRuntimeKey(account, {
                ref: {
                  accountId: account.id,
                  siteType: account.siteType,
                  scopeKey: "workspace-a",
                  resourceId: "opaque-key/7",
                },
                label: "Selected key",
                secret,
              }),
              baseUrl,
            }
      const managedSite = createManagedSiteCapabilitiesStub({
        channelDrafts: {
          prepareFormData: vi.fn(
            async (source: ManagedSiteChannelDraftSource) => ({
              name: source.name,
              type: 1,
              key: source.apiKey,
              base_url: source.baseUrl,
              models: ["gpt-4o"],
              groups: [],
              priority: 0,
              weight: 0,
              enabled: true,
            }),
          ),
        },
        matching: {
          search: vi.fn().mockResolvedValue({
            items: [
              buildManagedResourceMatchCandidate({
                ref: matchingResourceRef(17),
                name: "Imported key",
                base_url: baseUrl,
                key: secret,
                models: "gpt-4o",
              }),
            ],
            total: 1,
            type_counts: {},
          }),
        },
      })

      const status = await getManagedSiteTokenChannelStatus({
        runtimeKey,
        managedSite,
      })

      expect(status).toMatchObject({
        status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
        matchedChannel: { ref: matchingResourceRef(17), name: "Imported key" },
      })
      expect(managedSite.channelDrafts.prepareFormData).toHaveBeenCalledWith(
        expect.objectContaining({ baseUrl, apiKey: secret }),
        expect.objectContaining({ purpose: "matching" }),
      )
      if (sourceKind === "service credential") {
        expect(resolveDisplayAccountRuntimeKeySecretMock).not.toHaveBeenCalled()
      } else {
        expect(resolveDisplayAccountRuntimeKeySecretMock).toHaveBeenCalledWith(
          runtimeKey.account,
          runtimeKey,
          expect.any(Object),
        )
      }
    },
  )

  it("maps incomplete match evidence instead of rejecting it before matching", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const searchChannel = vi.fn().mockResolvedValue({
      items: [
        buildManagedResourceMatchCandidate({
          ref: matchingResourceRef(14),
          name: "Candidate requiring model comparison",
          base_url: "https://api.example.com",
          models: "gpt-4o",
          key: "test-token-key",
        }),
      ],
      total: 1,
      type_counts: {},
    })
    const managedSite = createManagedSiteCapabilitiesStub({
      channelDrafts: {
        prepareFormData: vi.fn().mockResolvedValue({
          name: "Imported channel",
          type: 1,
          key: "test-token-key",
          base_url: "https://api.example.com",
          models: [],
          groups: [],
          priority: 0,
          weight: 0,
          enabled: true,
        }),
      },
      matching: { search: searchChannel },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(searchChannel).toHaveBeenCalledOnce()
    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.MATCH_REQUIRES_CONFIRMATION,
      assessment: {
        url: { matched: true },
        key: { matched: true },
        models: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MODELS_PROVIDED,
        },
      },
    })
  })

  it("returns not-added when exact comparison completes without a match", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [],
          total: 0,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: false,
          candidateCount: 0,
          channel: undefined,
        },
        key: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.COMPARISON_UNAVAILABLE,
          channel: undefined,
        },
        models: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MODELS_PROVIDED,
          channel: undefined,
          similarityScore: undefined,
        },
      },
    })
  })

  it.each([
    {
      keys: ["different-key"],
      expected: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
    },
    {
      keys: ["first-key\nsecond-key", "third-key"],
      expected: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
    },
    {
      keys: ["different-key", ""],
      expected: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
    },
    {
      keys: ["different-key\nsk-****"],
      expected: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
    },
  ])(
    "uses complete DoneHub key evidence for URL-only candidates: $keys",
    async ({ keys, expected }) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://api.example.com",
      })
      const token = buildNewApiToken({ key: "test-token-key" })
      const managedSite = createManagedSiteCapabilitiesStub({
        siteType: SITE_TYPES.DONE_HUB,
        matching: {
          search: vi.fn().mockResolvedValue({
            items: keys.map((key, index) =>
              buildManagedResourceMatchCandidate({
                ref: matchingResourceRef(index + 100, {
                  siteType: SITE_TYPES.DONE_HUB,
                }),
                base_url: account.baseUrl,
                models: "unrelated-model",
                key,
              }),
            ),
            total: keys.length,
          }),
        },
      })
      const result = await getManagedSiteTokenChannelStatus({
        runtimeKey: buildNewApiRuntimeKey(account, token),
        managedSite,
      })
      expect(result.status).toBe(expected)
      expect(result).toMatchObject({
        assessment: {
          url: { matched: true },
          key: {
            matched: false,
            comparable:
              expected === MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
          },
          models: { matched: false },
        },
      })
    },
  )

  it("returns not added without comparing models when the URL matches but the key does not", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(23),
              name: "Managed Channel 23",
              base_url: "https://api.example.com",
              models: "gpt-4o",
              key: "different-key",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: true,
          candidateCount: 1,
          channel: {
            ref: matchingResourceRef(23),
            name: "Managed Channel 23",
          },
        },
        key: {
          comparable: true,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.NO_MATCH,
          channel: undefined,
        },
        models: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MODELS_PROVIDED,
          channel: undefined,
          similarityScore: undefined,
        },
      },
    })
  })

  it("returns exact-verification-unavailable when URL evidence exists but channel keys are not comparable", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(23_1),
              name: "Managed Channel 23 Hidden Key",
              base_url: "https://api.example.com",
              models: "gpt-4o",
              key: "",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: true,
          candidateCount: 1,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
        },
        key: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.COMPARISON_UNAVAILABLE,
          channel: undefined,
        },
        models: {
          comparable: true,
          matched: true,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.EXACT,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
          similarityScore: 1,
        },
      },
      recovery: {
        siteType: "new-api",
        managedBaseUrl: "https://managed.example",
        searchBaseUrl: "https://api.example.com",
        loginCredentialsConfigured: true,
        authenticatedBrowserSessionExists: false,
        automaticCodeConfigured: true,
      },
    })
  })

  it.each([
    { siteType: SITE_TYPES.NEW_API, registered: false },
    { siteType: SITE_TYPES.DONE_HUB, registered: false },
    { siteType: SITE_TYPES.DONE_HUB, registered: true },
  ])(
    "derives recovery from the registered workflow ($siteType, $registered)",
    async ({ siteType, registered }) => {
      const account = buildDisplaySiteData({
        baseUrl: "https://api.example.com",
      })
      const token = buildNewApiToken({ key: "test-token-key" })
      const recovery = {
        siteType,
        managedBaseUrl: "https://managed.example",
        searchBaseUrl: "https://api.example.com",
        loginCredentialsConfigured: false,
        authenticatedBrowserSessionExists: false,
        automaticCodeConfigured: false,
      }
      const getRecovery = vi.fn().mockResolvedValue(recovery)
      const managedSite = createManagedSiteCapabilitiesStub({
        siteType,
        matching: {
          secretVerification: registered
            ? {
                kind: "new-api-session",
                getRecovery,
                getUnavailableHint: () => "Verification required",
              }
            : undefined,
          search: vi.fn().mockResolvedValue({
            items: [
              buildManagedResourceMatchCandidate({
                ref: matchingResourceRef(231, { siteType }),
                base_url: "https://api.example.com",
                models: "gpt-4o",
                key: "",
              }),
            ],
            total: 1,
            type_counts: {},
          }),
        },
      })
      const result = await getManagedSiteTokenChannelStatus({
        runtimeKey: buildNewApiRuntimeKey(account, token),
        managedSite,
      })
      expect(result).toMatchObject({
        status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
        reason:
          MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
      })
      if (registered) {
        expect(result).toHaveProperty("recovery", recovery)
        expect(getRecovery).toHaveBeenCalledWith(
          expect.objectContaining({ baseUrl: "https://managed.example" }),
          "https://api.example.com",
        )
      } else {
        expect(result).not.toHaveProperty("recovery")
        expect(hasNewApiAuthenticatedBrowserSessionMock).not.toHaveBeenCalled()
      }
    },
  )

  it("returns exact verification unavailable when candidate key hydration cannot resolve comparable keys", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(77),
              key: "",
              base_url: "https://api.example.com/v1",
              models: "gpt-4o",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
        hydrateComparableKeys: vi.fn(async () => {
          throw new MatchResolutionUnresolvedError(
            MANAGED_SITE_CHANNEL_MATCH_UNRESOLVED_REASONS.KEY_RESOLUTION_FAILED,
          )
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
    })
  })

  it("uses a resolved hidden channel key for exact matching even when the list payload still masks it", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(23_1),
              name: "Managed Channel 23 Hidden Key",
              base_url: "https://api.example.com",
              models: "gpt-4o",
              key: "",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
      resolvedChannelKeysByResourceKey: {
        [getManagedResourceRefKey(matchingResourceRef(23_1))]: "test-token-key",
      },
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
      matchedChannel: {
        ref: matchingResourceRef(23_1),
        name: "Managed Channel 23 Hidden Key",
      },
      resolvedChannelKeysByResourceKey: {
        [getManagedResourceRefKey(matchingResourceRef(23_1))]: "test-token-key",
      },
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: true,
          candidateCount: 1,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
        },
        key: {
          comparable: true,
          matched: true,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.MATCHED,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
        },
        models: {
          comparable: true,
          matched: true,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.EXACT,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
          similarityScore: 1,
        },
      },
    })
  })

  it("returns unknown assessment metadata when only the key matches", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(24),
              name: "Managed Channel 24",
              base_url: "https://api.example.com",
              models: "gpt-4.1",
              key: "test-token-key",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.MATCH_REQUIRES_CONFIRMATION,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: true,
          candidateCount: 1,
          channel: {
            ref: matchingResourceRef(24),
            name: "Managed Channel 24",
          },
        },
        key: {
          comparable: true,
          matched: true,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.MATCHED,
          channel: {
            ref: matchingResourceRef(24),
            name: "Managed Channel 24",
          },
        },
        models: {
          comparable: true,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MATCH,
          channel: undefined,
        },
      },
    })
  })

  it("returns not-added without a source secret when the URL has no candidates", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "" })
    const managedSite = createManagedSiteCapabilitiesStub({
      channelDrafts: {
        prepareFormData: vi.fn().mockResolvedValue({
          name: "Managed Channel",
          type: 1,
          key: "",
          base_url: "https://api.example.com",
          models: ["gpt-4o"],
          groups: ["default"],
          priority: 0,
          weight: 0,
          enabled: true,
        }),
      },
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [],
          total: 0,
          type_counts: {},
        }),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: false,
          candidateCount: 0,
          channel: undefined,
        },
        key: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.NO_KEY_PROVIDED,
          channel: undefined,
        },
        models: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.NO_MODELS_PROVIDED,
          channel: undefined,
          similarityScore: undefined,
        },
      },
    })
    expect(result).not.toHaveProperty("recovery")
  })

  it("degrades recovery metadata gracefully when the browser-session probe fails", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({
              ref: matchingResourceRef(23_1),
              name: "Managed Channel 23 Hidden Key",
              base_url: "https://api.example.com",
              models: "gpt-4o",
              key: "",
            }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
    })

    hasNewApiAuthenticatedBrowserSessionMock.mockRejectedValueOnce(
      new Error("session probe failed"),
    )

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
      assessment: {
        searchBaseUrl: "https://api.example.com",
        searchCompleted: true,
        url: {
          matched: true,
          candidateCount: 1,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
        },
        key: {
          comparable: false,
          matched: false,
          reason: MANAGED_SITE_CHANNEL_KEY_MATCH_REASONS.COMPARISON_UNAVAILABLE,
          channel: undefined,
        },
        models: {
          comparable: true,
          matched: true,
          reason: MANAGED_SITE_CHANNEL_MODELS_MATCH_REASONS.EXACT,
          channel: {
            ref: matchingResourceRef(23_1),
            name: "Managed Channel 23 Hidden Key",
          },
          similarityScore: 1,
        },
      },
    })
    expect(result).not.toHaveProperty("recovery")
  })

  it("returns unknown config-missing when managed-site admin config is unavailable", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      config: { get: vi.fn().mockResolvedValue(null) },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason: MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.CONFIG_MISSING,
    })
  })

  it("checks Veloera through the registered matching capability", async () => {
    const searchChannel = vi
      .fn()
      .mockResolvedValue({ items: [], total: 0, type_counts: {} })
    const managedSite = createManagedSiteCapabilitiesStub({
      siteType: SITE_TYPES.VELOERA,
      matching: { search: searchChannel },
    })
    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(
        buildDisplaySiteData(),
        buildNewApiToken(),
      ),
      managedSite,
    })
    expect(supportsManagedSiteBaseUrlChannelLookup(managedSite.siteType)).toBe(
      true,
    )
    expect(searchChannel).toHaveBeenCalledOnce()
    expect(result.status).toBe(MANAGED_SITE_TOKEN_CHANNEL_STATUSES.NOT_ADDED)
  })

  it("checks Claude Code Hub token channel status through base URL search", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const searchChannel = vi.fn().mockResolvedValue({
      items: [
        buildManagedResourceMatchCandidate({
          ref: matchingResourceRef(42, {
            siteType: SITE_TYPES.CLAUDE_CODE_HUB,
          }),
          name: "Claude Code Hub Provider",
          base_url: "https://api.example.com",
          key: "test-token-key",
          models: "gpt-4o",
        }),
      ],
      total: 1,
      type_counts: {},
    })
    const managedSite = createManagedSiteCapabilitiesStub({
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
      matching: { search: searchChannel },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(supportsManagedSiteBaseUrlChannelLookup(managedSite.siteType)).toBe(
      true,
    )
    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
      matchedChannel: {
        ref: matchingResourceRef(42, { siteType: SITE_TYPES.CLAUDE_CODE_HUB }),
        name: "Claude Code Hub Provider",
      },
    })
    expect(searchChannel).toHaveBeenCalled()
  })

  it("resolves Claude Code Hub masked provider keys before token channel comparison", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const fetchChannelSecretKey = vi.fn().mockResolvedValue("test-token-key")
    const searchChannel = vi.fn().mockResolvedValue({
      items: [
        buildManagedResourceMatchCandidate({
          ref: matchingResourceRef(43, {
            siteType: SITE_TYPES.CLAUDE_CODE_HUB,
          }),
          name: "Masked Claude Code Hub Provider",
          base_url: "https://api.example.com",
          key: "sk-***",
          models: "gpt-4o",
        }),
      ],
      total: 1,
      type_counts: {},
    })
    const managedSite = createManagedSiteCapabilitiesStub({
      siteType: SITE_TYPES.CLAUDE_CODE_HUB,
      matching: {
        search: searchChannel,
        fetchSecretKey: fetchChannelSecretKey,
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
      protectionBypassExecution: sessionResyncExecution,
    })

    expect(fetchChannelSecretKey).toHaveBeenCalledWith(
      {
        baseUrl: "https://managed.example",
        adminToken: "managed-admin-token",
        userId: "1",
      },
      matchingResourceRef(43, { siteType: SITE_TYPES.CLAUDE_CODE_HUB }),
      expect.objectContaining(sessionResyncOptions),
    )
    expect(result).toMatchObject({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.ADDED,
      matchedChannel: {
        ref: matchingResourceRef(43, { siteType: SITE_TYPES.CLAUDE_CODE_HUB }),
        name: "Masked Claude Code Hub Provider",
      },
    })
  })

  it("returns backend-search-failed without assessment when the backend search cannot complete", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "test-token-key" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: { search: vi.fn().mockResolvedValue(null) },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.BACKEND_SEARCH_FAILED,
    })
    expect(result).not.toHaveProperty("assessment")
  })

  it("redacts raw and formatted key values and admin secrets from failure diagnostics", async () => {
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.NEW_API,
      baseUrl: "https://api.example.com",
    })
    const token = buildNewApiToken({ key: "secret-token-value" })
    const runtimeKey = formatAccountRuntimeKeySecretForSite(
      buildNewApiRuntimeKey(account, token),
    )
    const managedSite = createManagedSiteCapabilitiesStub({
      config: {
        get: vi.fn().mockResolvedValue({
          baseUrl: "https://managed.example",
          adminToken: "secret-admin-value",
          userId: "1",
        }),
      },
      channelDrafts: {
        prepareFormData: vi
          .fn()
          .mockRejectedValue(
            new Error(
              "secret-token-value sk-secret-token-value secret-admin-value exploded",
            ),
          ),
      },
    })

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey,
      managedSite,
    })

    expect(result.status).toBe(MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN)
    if (result.status !== MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN) {
      throw new Error("Expected unknown result")
    }

    if (!("diagnostic" in result)) {
      throw new Error("Expected diagnostic to be present")
    }

    expect(result.reason).toBe(
      MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.INPUT_PREPARATION_FAILED,
    )
    expect(result.diagnostic).toContain("[REDACTED]")
    expect(result.diagnostic).not.toContain("secret-token-value")
    expect(result.diagnostic).not.toContain("secret-admin-value")
  })

  it("returns unknown exact-verification-unavailable when secret resolution fails", async () => {
    const account = buildDisplaySiteData({ baseUrl: "https://api.example.com" })
    const token = buildNewApiToken({ key: "sk-abcd************wxyz" })
    const managedSite = createManagedSiteCapabilitiesStub({
      matching: {
        search: vi.fn().mockResolvedValue({
          items: [
            buildManagedResourceMatchCandidate({ base_url: account.baseUrl }),
          ],
          total: 1,
          type_counts: {},
        }),
      },
      config: {
        get: vi.fn().mockResolvedValue({
          baseUrl: "https://managed.example",
          adminToken: "secret-admin-value",
          userId: "1",
        }),
      },
    })

    resolveDisplayAccountRuntimeKeySecretMock.mockRejectedValueOnce(
      new Error("sk-abcd************wxyz secret-admin-value blocked"),
    )

    const result = await getManagedSiteTokenChannelStatus({
      runtimeKey: buildNewApiRuntimeKey(account, token),
      managedSite,
    })

    expect(result).toEqual({
      status: MANAGED_SITE_TOKEN_CHANNEL_STATUSES.UNKNOWN,
      reason:
        MANAGED_SITE_TOKEN_CHANNEL_STATUS_UNKNOWN_REASONS.EXACT_VERIFICATION_UNAVAILABLE,
      diagnostic: "[REDACTED] [REDACTED] blocked",
    })
    expect(result).not.toHaveProperty("recovery")
  })
})
