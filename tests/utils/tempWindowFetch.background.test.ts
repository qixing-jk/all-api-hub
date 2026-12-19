import { readFileSync } from "node:fs"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { tempWindowOpenRouterManagementKeyAction } from "~/services/apiAdapters/openrouter/keys/managementKeyActionClient"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import {
  PROTECTION_BYPASS_AUTOMATIC_TRIGGERS,
  PROTECTION_BYPASS_FEATURES,
  PROTECTION_BYPASS_SURFACES,
  PROTECTION_BYPASS_USER_COMMANDS,
  TEMP_CONTEXT_TASK_KINDS,
} from "~/services/protectionBypass/contracts"
import { AuthTypeEnum } from "~/types/auth"
import * as tempWindowFetchClient from "~/utils/browser/tempWindowFetch"
import {
  registerBackgroundProtectionBypassExecutor,
  tempWindowFetch,
  tempWindowGetRenderedTitle,
  tempWindowTriggerCheckinPageAction,
  tempWindowTurnstileFetch,
} from "~/utils/browser/tempWindowFetch"

const { executeProtectionBypassTaskMock, sendRuntimeMessageMock } = vi.hoisted(
  () => ({
    executeProtectionBypassTaskMock: vi.fn(),
    sendRuntimeMessageMock: vi.fn(),
  }),
)

const testExecution = {
  version: 2,
  kind: "automatic",
  feature: PROTECTION_BYPASS_FEATURES.AccountRefresh,
  trigger: PROTECTION_BYPASS_AUTOMATIC_TRIGGERS.BackgroundRecovery,
  surface: PROTECTION_BYPASS_SURFACES.Background,
} as const

function expectNoTaskLevelExecutionDuplicate(): void {
  const envelope = executeProtectionBypassTaskMock.mock.calls.at(-1)?.[0]

  expect(envelope).not.toHaveProperty("protectionBypassExecution")
  expect(envelope).not.toHaveProperty("tempWindowRequestSource")
  expect(envelope?.task).not.toHaveProperty("execution")
  expect(envelope?.task?.params).not.toHaveProperty("protectionBypassExecution")
  expect(envelope?.task?.params).not.toHaveProperty("tempWindowRequestSource")
}

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: sendRuntimeMessageMock }
})

describe("tempWindowFetch helpers (background context)", () => {
  let unregisterExecutor: () => void

  it("rejects a guarded fetch in extension pages before sending a runtime message", async () => {
    unregisterExecutor()
    await expect(
      tempWindowFetch(
        {
          protectionBypassExecution: testExecution,
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/test",
          fetchOptions: { method: "POST" },
        },
        { beforeFetchDispatch: vi.fn() },
      ),
    ).rejects.toThrow("Browser fetch guards require background execution")
    expect(sendRuntimeMessageMock).not.toHaveBeenCalled()
    expect(executeProtectionBypassTaskMock).not.toHaveBeenCalled()
  })

  it("keeps a bound check-in in the background even when the page has no executor", async () => {
    unregisterExecutor()
    const origin = "https://luna-ai.shop"
    await expect(
      tempWindowTurnstileFetch(
        {
          protectionBypassExecution: testExecution,
          originUrl: origin,
          pageUrl: origin + "/points",
          fetchUrl: origin + "/api/v1/user/points/check-in",
          fetchOptions: { method: "POST" },
        },
        {
          boundCheckIn: {
            request: {
              baseUrl: origin,
              auth: { authType: AuthTypeEnum.Cookie, userId: "7" },
              directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
            },
            beforeResume: vi.fn(),
            prepareDispatch: vi.fn(),
          },
        },
      ),
    ).rejects.toThrow("Browser fetch guards require background execution")
    expect(sendRuntimeMessageMock).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "keeps native admission guards local (background: %s)",
    async (isBackground) => {
      // Shared Firefox chunks can have the same build-time value as extension pages.
      vi.stubEnv("ENTRYPOINT", "html")
      if (!isBackground) unregisterExecutor()
      const localHooks = {
        beforeNativePageAction: async () => "account_unavailable" as const,
      }
      const task = tempWindowTriggerCheckinPageAction(
        {
          protectionBypassExecution: testExecution,
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/check-in",
          siteType: "sub2api",
          expectedUserId: "42",
        },
        localHooks,
      )
      if (!isBackground) {
        await expect(task).rejects.toThrow(
          "Native mutation guards require background execution",
        )
        expect(sendRuntimeMessageMock).not.toHaveBeenCalled()
      } else {
        await task
        const [envelope, hooks] = executeProtectionBypassTaskMock.mock.calls[0]!
        expect(hooks).toBe(localHooks)
        expect(envelope.task.params).not.toHaveProperty(
          "beforeNativePageAction",
        )
      }
    },
  )

  afterEach(() => {
    unregisterExecutor()
    vi.unstubAllEnvs()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    executeProtectionBypassTaskMock.mockReset()
    sendRuntimeMessageMock.mockReset()
    unregisterExecutor = registerBackgroundProtectionBypassExecutor({
      execute: executeProtectionBypassTaskMock,
    })
  })

  it.each([true, false])(
    "routes protected tasks by runtime context (background: %s)",
    async (isBackground) => {
      vi.stubEnv("ENTRYPOINT", "html")
      if (!isBackground) unregisterExecutor()
      const expected = { success: true, data: "protected-result" }
      executeProtectionBypassTaskMock.mockResolvedValueOnce(expected)
      sendRuntimeMessageMock.mockResolvedValueOnce(expected)
      const response = await tempWindowFetch({
        protectionBypassExecution: testExecution,
        originUrl: "https://example.invalid",
        fetchUrl: "https://example.invalid/api/test",
      })
      expect(response).toEqual(expected)
      expect(executeProtectionBypassTaskMock).toHaveBeenCalledTimes(
        isBackground ? 1 : 0,
      )
      expect(sendRuntimeMessageMock).toHaveBeenCalledTimes(isBackground ? 0 : 1)
    },
  )

  it("keeps provider-specific OpenRouter transport out of the generic facade", () => {
    expect(tempWindowFetchClient).not.toHaveProperty(
      "tempWindowOpenRouterManagementKeyAction",
    )
    expect(tempWindowFetchClient).not.toHaveProperty(
      "cancelTempWindowOpenRouterManagementKeyAction",
    )

    const genericTypeSource = readFileSync(
      new URL("../../src/types/tempWindowFetch.ts", import.meta.url),
      "utf8",
    )
    const genericClientSource = readFileSync(
      new URL("../../src/utils/browser/tempWindowFetch.ts", import.meta.url),
      "utf8",
    )
    expect(genericTypeSource).not.toMatch(/OpenRouterManagementKey/)
    expect(genericClientSource).not.toMatch(/OpenRouterManagementKey/)
  })

  it("passes one OpenRouter management-key execution through the provider client", async () => {
    const execution = {
      version: 2,
      kind: "user_command",
      command: PROTECTION_BYPASS_USER_COMMANDS.AddAccount,
      surface: PROTECTION_BYPASS_SURFACES.Options,
    } as const
    executeProtectionBypassTaskMock.mockResolvedValueOnce({
      requestId: "request-openrouter-management-key",
      operation: "create",
      mutationState: "not_dispatched",
      attemptOutcome: "failed",
      label: "Account connection (example)",
    })

    await tempWindowOpenRouterManagementKeyAction({
      requestId: "request-openrouter-management-key",
      operation: { kind: "create", label: "Account connection (example)" },
      protectionBypassExecution: execution,
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.OpenRouterManagementKeyAction,
        params: {
          requestId: "request-openrouter-management-key",
          operation: {
            kind: "create",
            label: "Account connection (example)",
          },
        },
      },
    })
    expectNoTaskLevelExecutionDuplicate()
  })

  it("passes the exact fetch envelope to the background Coordinator", async () => {
    const coordinatorResponse = { success: true, data: "fetch-result" }
    executeProtectionBypassTaskMock.mockResolvedValueOnce(coordinatorResponse)

    const response = await tempWindowFetch({
      protectionBypassExecution: testExecution,
      originUrl: "https://example.invalid",
      fetchUrl: "https://example.invalid/api/test",
      fetchOptions: { method: "GET" },
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledOnce()
    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution: testExecution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.ApiFallbackFetch,
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/test",
          fetchOptions: { method: "GET" },
        },
      },
    })
    expectNoTaskLevelExecutionDuplicate()
    expect(sendRuntimeMessageMock).not.toHaveBeenCalled()
    expect(response).toBe(coordinatorResponse)
  })

  it.each([
    TEMP_CONTEXT_TASK_KINDS.ProfileIsolatedFetch,
    TEMP_CONTEXT_TASK_KINDS.ExplicitPageFetch,
  ])("passes %s through the same Coordinator API", async (taskKind) => {
    const coordinatorResponse = { success: true, data: "isolated-result" }
    executeProtectionBypassTaskMock.mockResolvedValueOnce(coordinatorResponse)

    const response = await tempWindowFetch({
      protectionBypassExecution: testExecution,
      originUrl: "https://example.invalid",
      fetchUrl: "https://example.invalid/api/test",
      tempContextTaskKind: taskKind,
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution: testExecution,
      task: {
        kind: taskKind,
        params: {
          originUrl: "https://example.invalid",
          fetchUrl: "https://example.invalid/api/test",
          tempContextTaskKind: taskKind,
        },
      },
    })
    expectNoTaskLevelExecutionDuplicate()
    expect(response).toBe(coordinatorResponse)
  })

  it("passes the exact Turnstile envelope to the background Coordinator", async () => {
    const coordinatorResponse = {
      success: true,
      data: "turnstile-result",
      turnstile: { status: "token_obtained", hasTurnstile: true },
    }
    executeProtectionBypassTaskMock.mockResolvedValueOnce(coordinatorResponse)

    const response = await tempWindowTurnstileFetch({
      protectionBypassExecution: testExecution,
      originUrl: "https://example.invalid",
      pageUrl: "https://example.invalid/checkin",
      fetchUrl: "https://example.invalid/api/checkin",
      fetchOptions: { method: "POST" },
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution: testExecution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.TurnstileFetch,
        params: {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/checkin",
          fetchUrl: "https://example.invalid/api/checkin",
          fetchOptions: { method: "POST" },
        },
      },
    })
    expectNoTaskLevelExecutionDuplicate()
    expect(response).toBe(coordinatorResponse)
  })

  it("passes the exact native page-action envelope to the background Coordinator", async () => {
    const coordinatorResponse = {
      success: true,
      reason: "clicked",
      identity: { userId: "example-user", user: { id: "example-user" } },
    }
    executeProtectionBypassTaskMock.mockResolvedValueOnce(coordinatorResponse)

    const response = await tempWindowTriggerCheckinPageAction({
      protectionBypassExecution: testExecution,
      originUrl: "https://example.invalid",
      pageUrl: "https://example.invalid/console/personal",
      siteType: "new-api",
      expectedUserId: "example-user",
      requestId: "request-native-action",
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution: testExecution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.NativePageAction,
        params: {
          originUrl: "https://example.invalid",
          pageUrl: "https://example.invalid/console/personal",
          siteType: "new-api",
          expectedUserId: "example-user",
          requestId: "request-native-action",
        },
      },
    })
    expectNoTaskLevelExecutionDuplicate()
    expect(response).toBe(coordinatorResponse)
  })

  it("passes the exact rendered-title envelope and validates its response", async () => {
    const coordinatorResponse = { success: true, title: "Example title" }
    executeProtectionBypassTaskMock.mockResolvedValueOnce(coordinatorResponse)

    const response = await tempWindowGetRenderedTitle({
      protectionBypassExecution: testExecution,
      originUrl: "https://example.invalid",
      requestId: "request-rendered-title",
    })

    expect(executeProtectionBypassTaskMock).toHaveBeenCalledWith({
      execution: testExecution,
      task: {
        kind: TEMP_CONTEXT_TASK_KINDS.RenderedTitle,
        params: {
          originUrl: "https://example.invalid",
          requestId: "request-rendered-title",
        },
      },
    })
    expect(response).toBe(coordinatorResponse)
  })

  it("returns an explicit error for a malformed Coordinator title response", async () => {
    executeProtectionBypassTaskMock.mockResolvedValueOnce({
      success: true,
      title: 123,
    })

    await expect(
      tempWindowGetRenderedTitle({
        protectionBypassExecution: testExecution,
        originUrl: "https://example.invalid",
      }),
    ).resolves.toEqual({
      success: false,
      error: "Invalid tempWindowGetRenderedTitle response",
    })
  })
})
