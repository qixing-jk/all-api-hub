import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES } from "~/features/ModelList/verification/batchVerification"
import { executeBatchModelVerification } from "~/features/ModelList/verification/executeBatchModelVerification"
import { AccountRuntimeKeySecretUnavailableError } from "~/services/accounts/utils/apiServiceRequest"
import {
  API_TYPES,
  API_VERIFICATION_MODES,
  API_VERIFICATION_PROBE_IDS,
} from "~/services/verification/aiApiVerification"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import {
  buildApiCredentialProfile,
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"

const { mockLoggerError, mockRunApiVerificationProbe } = vi.hoisted(() => ({
  mockLoggerError: vi.fn(),
  mockRunApiVerificationProbe: vi.fn(),
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => ({
    error: mockLoggerError,
    warn: vi.fn(),
    info: vi.fn(),
    debug: vi.fn(),
  }),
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
      runApiVerificationProbe: (
        ...args: Parameters<typeof actual.runApiVerificationProbe>
      ) => mockRunApiVerificationProbe(...args),
    }
  },
)

describe("executeBatchModelVerification", () => {
  it("does not start inventory when stopped while waiting for a preparation slot", async () => {
    const controller = new AbortController()
    const getAccountRuntimeKeys = vi.fn()
    const persistResult = vi.fn()
    mockRunApiVerificationProbe.mockClear()
    const status = await executeBatchModelVerification(
      {
        key: "queued",
        modelId: "gpt-4o",
        enableGroups: null,
        source: createAccountSource(buildDisplaySiteData()),
      },
      {
        apiTypeMode: MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        verificationMode: API_VERIFICATION_MODES.Streaming,
        selectedProbeIds: [API_VERIFICATION_PROBE_IDS.TextGeneration],
        abortSignal: controller.signal,
        shouldStop: () => false,
        prepare: async (_account, task) => {
          controller.abort()
          return task()
        },
        getAccountRuntimeKeys,
        getResolvedRuntimeKey: vi.fn(),
        persistResult,
        recordFailureCategory: vi.fn(),
        publish: vi.fn(),
      },
    )
    expect(status).toBeUndefined()
    expect(getAccountRuntimeKeys).not.toHaveBeenCalled()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(persistResult).not.toHaveBeenCalled()
  })

  it.each([undefined, { "x-client": "fixture-private-header" }])(
    "redacts secret material from rejected profile probes with headers %j",
    async (requestHeaders) => {
      const profile = buildApiCredentialProfile({
        apiKey: "fixture-profile-secret",
        requestHeaders,
      })
      mockLoggerError.mockClear()
      mockRunApiVerificationProbe.mockRejectedValueOnce(
        new Error(
          `Rejected ${profile.apiKey} ${requestHeaders?.["x-client"] ?? ""}`,
        ),
      )
      const publish = vi.fn()
      const persistResult = vi.fn().mockResolvedValue(undefined)
      const status = await executeBatchModelVerification(
        {
          key: "profile-failure",
          modelId: "gpt-4o",
          enableGroups: null,
          source: createProfileSource(profile),
        },
        {
          apiTypeMode: MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
          verificationMode: API_VERIFICATION_MODES.Streaming,
          selectedProbeIds: [API_VERIFICATION_PROBE_IDS.TextGeneration],
          abortSignal: new AbortController().signal,
          shouldStop: () => false,
          getAccountRuntimeKeys: vi.fn(),
          getResolvedRuntimeKey: vi.fn(),
          persistResult,
          recordFailureCategory: vi.fn(),
          publish,
        },
      )
      expect(status).toBe("fail")
      expect(persistResult).toHaveBeenCalled()
      const output = JSON.stringify([
        publish.mock.calls,
        mockLoggerError.mock.calls,
      ])
      expect(output).toContain("Rejected")
      expect(output).not.toContain("fixture-profile-secret")
      expect(output).not.toContain("fixture-private-header")
    },
  )

  it("logs an error and continues when persistResult rejects", async () => {
    mockRunApiVerificationProbe.mockResolvedValueOnce({
      id: API_VERIFICATION_PROBE_IDS.Models,
      status: "pass",
      latencyMs: 10,
      summary: "Models found",
    })

    const profileSource = createProfileSource({
      id: "profile-1",
      name: "Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://example.com/v1",
      apiKey: "sk-test",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    })

    const item = {
      key: "profile:profile-1:gpt-4o",
      modelId: "gpt-4o",
      enableGroups: null,
      source: profileSource,
    }

    const publish = vi.fn()
    const persistResult = vi
      .fn()
      .mockRejectedValue(new Error("Storage full error"))

    const status = await executeBatchModelVerification(item, {
      apiTypeMode: MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
      verificationMode: API_VERIFICATION_MODES.Streaming,
      selectedProbeIds: [API_VERIFICATION_PROBE_IDS.Models],
      abortSignal: new AbortController().signal,
      shouldStop: () => false,
      getAccountRuntimeKeys: vi.fn(),
      getResolvedRuntimeKey: vi.fn(),
      persistResult,
      recordFailureCategory: vi.fn(),
      publish,
    })

    expect(status).toBe("pass")
    expect(mockLoggerError).toHaveBeenCalledWith(
      "Failed to persist batch verification result",
      expect.objectContaining({
        modelId: "gpt-4o",
        error: expect.any(Error),
      }),
    )
  })
})

it.each(["resolved", "unavailable", "fallback"] as const)(
  "honors cancellation and account URL fallback on %s catalog resolution",
  async (outcome) => {
    const account = buildDisplaySiteData({
      siteType: SITE_TYPES.GPTGOD,
      baseUrl: "https://gptgod.online",
    })
    const keys = [1, 2].map((id) =>
      buildNewApiRuntimeKey(
        account,
        buildNewApiToken({ id, key: "sk-***masked", group: "vip" }),
      ),
    )
    const controller = new AbortController()
    const resolve = vi.fn(async () => {
      if (outcome !== "fallback") controller.abort()
      if (outcome === "unavailable")
        throw new AccountRuntimeKeySecretUnavailableError("unavailable")
      return { ...keys[0]!, baseUrl: "", secret: "sk-resolved-fixture" }
    })
    mockRunApiVerificationProbe.mockClear()
    if (outcome === "fallback")
      mockRunApiVerificationProbe.mockResolvedValueOnce({
        id: API_VERIFICATION_PROBE_IDS.Models,
        status: "pass",
        latencyMs: 1,
        summary: "OK",
      })
    const persistResult = vi.fn().mockResolvedValue(undefined)
    const status = await executeBatchModelVerification(
      {
        key: "gptgod:gpt-4o:vip",
        modelId: "gpt-4o",
        enableGroups: ["vip"],
        source: createAccountSource(account),
        sourceIdentity: {
          kind: "provider-catalog",
          id: "provider-catalog:gptgod",
          provider: SITE_TYPES.GPTGOD,
          providerName: "GPT-GOD",
          hasSelectedAccount: true,
        },
      },
      {
        apiTypeMode: MODEL_LIST_BATCH_VERIFY_API_TYPE_MODES.AUTO,
        verificationMode: API_VERIFICATION_MODES.Streaming,
        selectedProbeIds: [API_VERIFICATION_PROBE_IDS.Models],
        abortSignal: controller.signal,
        shouldStop: () => false,
        getAccountRuntimeKeys: async () => keys,
        getResolvedRuntimeKey: resolve,
        persistResult,
        recordFailureCategory: vi.fn(),
        publish: vi.fn(),
      },
    )
    expect(resolve).toHaveBeenCalledOnce()
    if (outcome === "fallback") {
      expect(status).toBe("pass")
      expect(mockRunApiVerificationProbe).toHaveBeenCalledWith(
        expect.objectContaining({
          baseUrl: account.baseUrl,
          apiKey: "sk-resolved-fixture",
        }),
      )
      return
    }
    expect(status).toBeUndefined()
    expect(mockRunApiVerificationProbe).not.toHaveBeenCalled()
    expect(persistResult).not.toHaveBeenCalled()
  },
)
