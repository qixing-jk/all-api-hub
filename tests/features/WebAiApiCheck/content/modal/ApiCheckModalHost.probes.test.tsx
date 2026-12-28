import { getVerificationHeader } from "~~/tests/test-utils/verificationWorkspace"

import "./apiCheckModalHostMocks"

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import {
  getWebAiApiCheckProbeTestId,
  WEB_AI_API_CHECK_TEST_IDS,
} from "~/features/WebAiApiCheck/content/testIds"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { ApiVerificationProbeId } from "~/services/verification/aiApiVerification"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import type { ApiCheckRunProbeResponse } from "~/services/verification/webAiApiCheck/types"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import {
  completeProductAnalyticsActionMock,
  startProductAnalyticsActionMock,
} from "./apiCheckModalHostMocks"
import {
  createDeferred,
  expectAnalyticsCallsToExcludeSensitiveValues,
  expectTypedApiCheckMessage,
  getApiCheckMessageCalls,
  openModal,
  pasteIntoField,
  setupApiCheckModalHostTest,
  startManualProbeSuite,
  waitForSelectedModelId,
} from "./apiCheckModalHostTestSupport"

async function expandOptionalSaveFields(
  user: ReturnType<typeof userEvent.setup>,
) {
  const trigger = await screen.findByRole("button", {
    name: "webAiApiCheck:modal.optionalProfileFields.title",
  })
  if (trigger.getAttribute("aria-expanded") === "false")
    await user.click(trigger)
}

describe("ApiCheckModalHost", () => {
  setupApiCheckModalHostTest()

  it("saves the source page edited in optional profile fields", async () => {
    const user = userEvent.setup()
    await openModal()
    await pasteIntoField(
      user,
      await screen.findByPlaceholderText("https://example.com/api"),
      "https://proxy.example.com",
    )
    await pasteIntoField(
      user,
      await screen.findByPlaceholderText("sk-..."),
      "fixture-key",
    )
    await expandOptionalSaveFields(user)
    const source = screen.getByPlaceholderText(
      "webAiApiCheck:modal.placeholders.sourceUrl",
    )
    await user.clear(source)
    await pasteIntoField(user, source, "https://source.example.com/credentials")
    await user.click(
      screen.getByRole("button", {
        name: "webAiApiCheck:modal.actions.saveToProfiles",
      }),
    )
    await waitFor(() =>
      expectTypedApiCheckMessage(
        WebAiApiCheckMessageTypes.SaveProfile,
        expect.objectContaining({
          sourceUrl: "https://source.example.com/credentials",
        }),
      ),
    )
  })

  it("tracks single unsupported probe completion as skipped", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "unsupported",
              latencyMs: 0,
              summary: "Streaming is not supported",
            },
          }
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "Streaming is not supported",
      ),
    ).toBeInTheDocument()
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbe,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      {
        insights: {
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
        },
      },
    )
  })

  it("stops an individual running API probe and ignores its late result", async () => {
    const user = userEvent.setup()
    const probeDeferred = createDeferred<ApiCheckRunProbeResponse>()
    const runProbeMessages: Array<Record<string, unknown>> = []

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          return { success: true, cancelled: true }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          runProbeMessages.push(message)
          return await probeDeferred.promise
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    const activeRunId = await waitFor(() => {
      expect(runProbeMessages).toEqual([
        expect.objectContaining({
          probeId: "text-generation",
          runId: expect.any(String),
        }),
      ])
      return atIndex(runProbeMessages, 0).runId as string
    })

    await user.click(
      within(probeCard).getByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    )

    expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
      WebAiApiCheckMessageTypes.CancelRunProbe,
      { runId: activeRunId },
    )
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbe,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Cancelled,
      {
        insights: {
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.CancelledByUser,
        },
      },
    )

    await act(async () => {
      probeDeferred.resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "fail",
          latencyMs: 0,
          summary: "Cancelled by user",
        },
      })
    })

    expect(
      within(probeCard).queryByText("Cancelled by user"),
    ).not.toBeInTheDocument()
    expect(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    ).toBeInTheDocument()
  })

  it("reports the one-off CLI protocol when stopping a webpage retry", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<ApiCheckRunProbeResponse>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type, request) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels)
          return { success: true, modelIds: ["gpt-test"] }
        if (type === WebAiApiCheckMessageTypes.CancelRunProbe)
          return { success: true, cancelled: true }
        if (
          type !== WebAiApiCheckMessageTypes.RunProbe ||
          !request ||
          !("probeId" in request)
        )
          return { success: false }
        if (request.requestProfile === "codex") return pending.promise
        return {
          success: true,
          result: {
            id: request.probeId,
            status: "fail",
            mode: "streaming",
            latencyMs: 1,
            summary: "Codex CLI required",
            input: {
              apiType: request.apiType,
              modelId: "gpt-test",
              prompt: "Reply OK",
            },
            output: { inferredHttpStatus: 400 },
          },
        }
      },
    )
    await openModal()
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("https://example.com/api"),
      "https://proxy.example.com",
    )
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("sk-..."),
      "fixture-key",
    )
    await waitForSelectedModelId("gpt-test")
    const row = within(
      screen.getByTestId(getWebAiApiCheckProbeTestId("text-generation")),
    )
    await user.click(
      row.getByRole("button", { name: /probes.text-generation/ }),
    )
    await user.click(row.getByLabelText(/actions.runOne/))
    const retry = await screen.findByRole("region", { name: /cliRetry.single/ })
    await user.click(
      within(retry).getByRole("button", { name: /OpenAI Responses/ }),
    )
    const calls = getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe)
    expect(calls.map(([, message]) => message)).toMatchObject([
      { apiType: "openai-compatible" },
      {
        apiType: "openai",
        requestProfile: "codex",
        requestProfileEnhanced: true,
      },
    ])
    await user.click(
      await row.findByRole("button", { name: /actions.stopTest/ }),
    )
    await act(async () => pending.resolve({ success: false, error: "Aborted" }))
    expect(completeProductAnalyticsActionMock).toHaveBeenLastCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Cancelled,
      {
        insights: {
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.CancelledByUser,
        },
      },
    )
  })

  it("keeps a retried probe running when the stopped run resolves late", async () => {
    const user = userEvent.setup()
    const firstProbeDeferred = createDeferred<ApiCheckRunProbeResponse>()
    const secondProbeDeferred = createDeferred<ApiCheckRunProbeResponse>()
    const runProbeMessages: Array<Record<string, unknown>> = []

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          return { success: true, cancelled: true }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          runProbeMessages.push(message)
          return runProbeMessages.length === 1
            ? await firstProbeDeferred.promise
            : await secondProbeDeferred.promise
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    await waitFor(() => {
      expect(runProbeMessages).toHaveLength(1)
    })

    await user.click(
      within(probeCard).getByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    )
    await user.click(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    )

    await waitFor(() => {
      expect(runProbeMessages).toHaveLength(2)
      expect(
        within(probeCard).getByRole("button", {
          name: "webAiApiCheck:modal.actions.stopTest",
        }),
      ).toBeInTheDocument()
    })

    await act(async () => {
      firstProbeDeferred.resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "fail",
          latencyMs: 0,
          summary: "Cancelled first run",
        },
      })
    })

    expect(
      within(probeCard).getByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    ).toBeInTheDocument()
    expect(
      within(probeCard).queryByText("Cancelled first run"),
    ).not.toBeInTheDocument()

    await act(async () => {
      secondProbeDeferred.resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "Retry OK",
        },
      })
    })

    expect(
      await within(getVerificationHeader(probeCard)).findByText("Retry OK"),
    ).toBeInTheDocument()
  })

  it("ignores a stopped probe failure response and cancel transport errors", async () => {
    const user = userEvent.setup()
    const probeDeferred = createDeferred<ApiCheckRunProbeResponse>()

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          throw new Error("cancel transport failed")
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return await probeDeferred.promise
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    await user.click(
      await within(probeCard).findByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    )

    await act(async () => {
      probeDeferred.resolve({
        success: false,
        error: "Should not show",
      })
    })

    expect(
      within(probeCard).queryByText("Should not show"),
    ).not.toBeInTheDocument()
    expect(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    ).toBeInTheDocument()
  })

  it("ignores a stopped probe rejected request", async () => {
    const user = userEvent.setup()
    const probeDeferred = createDeferred<ApiCheckRunProbeResponse>()

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          return { success: true, cancelled: true }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return await probeDeferred.promise
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    await user.click(
      await within(probeCard).findByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    )

    await act(async () => {
      probeDeferred.reject(new Error("probe transport failed"))
    })

    expect(
      within(probeCard).queryByText(
        "webAiApiCheck:modal.errors.runProbeFailed",
      ),
    ).not.toBeInTheDocument()
    expect(
      within(probeCard).getByRole("button", {
        name: "common:actions.retry",
      }),
    ).toBeInTheDocument()
  })

  it("maps structured probe HTTP status to an auth analytics failure", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "fail",
              latencyMs: 0,
              summary: "Request failed",
              output: { inferredHttpStatus: 401 },
            },
          }
        }

        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
        }),
      )
    })
  })

  it("tracks successful individual probe with fixed source/mode and no credential details", async () => {
    const user = userEvent.setup()
    const sourceText =
      "Base URL: https://proxy.example.com/api\nAPI Key: sk-test-secret-fixture"
    const pageUrl = "https://console.example.com/settings?token=secret"
    const baseUrl = "https://proxy.example.com/api"
    const apiKey = "sk-test-secret-fixture"
    const modelId = "gpt-4o-sensitive"

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [modelId] }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "pass",
              latencyMs: 5,
              summary: "Probe OK",
            },
          }
        }

        return { success: false }
      },
    )

    await openModal({
      sourceText,
      pageUrl,
      trigger: "contextMenu",
    })

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.FetchModels, {
        apiType: "openai-compatible",
        baseUrl,
        apiKey,
      })
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent(modelId)
    })

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    expect(
      await within(getVerificationHeader(probeCard)).findByText("Probe OK"),
    ).toBeInTheDocument()
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbe,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: expect.objectContaining({
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
        }),
      },
    )

    expectAnalyticsCallsToExcludeSensitiveValues([
      sourceText,
      apiKey,
      baseUrl,
      pageUrl,
      modelId,
    ])
  })

  it("test displays sanitized errors returned from background", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "fail",
              latencyMs: 0,
              summary: "Unauthorized: [REDACTED]",
            },
          }
        }
        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    )

    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "Unauthorized: [REDACTED]",
      ),
    ).toBeInTheDocument()
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RunApiCredentialProbeSuite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: {
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          itemCount: 5,
          successCount: 0,
          failureCount: 5,
          skippedCount: 0,
        },
      },
    )
  })

  it("retranslates stopping and stopped API probes without replaying queued probes", async () => {
    const user = userEvent.setup()
    const firstProbeDeferred = createDeferred<ApiCheckRunProbeResponse>()
    const runProbeMessages: Array<Record<string, unknown>> = []

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          return { success: true, cancelled: true }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          runProbeMessages.push(message)
          const probeId = message.probeId as ApiVerificationProbeId
          if (message.probeId === "text-generation") {
            return await firstProbeDeferred.promise
          }

          return {
            success: true,
            result: {
              id: probeId,
              status: "pass",
              latencyMs: 1,
              summary: "Should not run",
            },
          }
        }

        return { success: false }
      },
    )

    await startManualProbeSuite(user, { waitForModelId: "gpt-test-model" })

    const activeRunId = await waitFor(() => {
      const activeProbeMessage = runProbeMessages.find(
        (message) => message.probeId === "text-generation",
      )
      expect(activeProbeMessage).toEqual(
        expect.objectContaining({
          probeId: "text-generation",
          runId: expect.any(String),
        }),
      )
      return activeProbeMessage!.runId as string
    })

    const stopButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.stopTest",
    })
    expect(stopButton).toBeEnabled()
    expect(stopButton).toHaveAttribute("aria-busy", "true")
    await user.click(stopButton)

    expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
      WebAiApiCheckMessageTypes.CancelRunProbe,
      { runId: activeRunId },
    )
    testI18n.addResourceBundle(
      "zh-CN",
      "webAiApiCheck",
      (await import("~/locales/zh-CN/webAiApiCheck.json")).default,
    )
    try {
      await act(async () => {
        await testI18n.changeLanguage("zh-CN")
      })
      expect(
        screen.getByText(
          testI18n.t("webAiApiCheck:modal.messages.stoppingTest"),
        ),
      ).toBeVisible()
      await act(async () => {
        firstProbeDeferred.resolve({
          success: true,
          result: {
            id: "text-generation",
            status: "fail",
            latencyMs: 0,
            summary: "Cancelled by user",
          },
        })
      })
      expect(
        await screen.findByText(
          testI18n.t("webAiApiCheck:modal.messages.testStopped"),
        ),
      ).toBeVisible()
      expect(runProbeMessages).toHaveLength(2)
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.CancelRunProbe),
      ).toHaveLength(1)
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-test-model")
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "webAiApiCheck")
    }

    expect(
      await screen.findByText("webAiApiCheck:modal.messages.testStopped"),
    ).toBeInTheDocument()

    await waitFor(() => {
      expect(runProbeMessages).toHaveLength(2)
    })
    expect(
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Cancelled,
        {
          insights: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
            apiType: "openai-compatible",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
            itemCount: 5,
            successCount: 1,
            failureCount: 0,
            skippedCount: 4,
            failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.CancelledByUser,
          },
        },
      )
    })
  })

  it("counts completed unsupported probes as skipped when the API probe suite is stopped", async () => {
    const user = userEvent.setup()
    const secondProbeDeferred = createDeferred<ApiCheckRunProbeResponse>()
    const runProbeMessages: Array<Record<string, unknown>> = []

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.CancelRunProbe) {
          return { success: true, cancelled: true }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          runProbeMessages.push(message)
          if (message.probeId === "models") {
            return {
              success: true,
              result: {
                id: "models",
                status: "unsupported",
                latencyMs: 1,
                summary: "Models are unsupported",
              },
            }
          }
          if (message.probeId === "text-generation") {
            return await secondProbeDeferred.promise
          }

          return {
            success: true,
            result: {
              id: message.probeId as ApiVerificationProbeId,
              status: "pass",
              latencyMs: 1,
              summary: "Should not run",
            },
          }
        }

        return { success: false }
      },
    )

    await startManualProbeSuite(user, { waitForModelId: "gpt-test-model" })

    await waitFor(() => {
      expect(runProbeMessages.map((message) => message.probeId)).toEqual([
        "models",
        "text-generation",
      ])
    })

    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.actions.stopTest",
      }),
    )

    await act(async () => {
      secondProbeDeferred.resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "fail",
          latencyMs: 0,
          summary: "Cancelled by user",
        },
      })
    })

    expect(
      await screen.findByText("webAiApiCheck:modal.messages.testStopped"),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Cancelled,
        {
          insights: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
            apiType: "openai-compatible",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
            itemCount: 5,
            successCount: 0,
            failureCount: 0,
            skippedCount: 5,
            failureReason: PRODUCT_ANALYTICS_FAILURE_REASONS.CancelledByUser,
          },
        },
      )
    })
  })

  it("keeps the modal open when the backdrop is clicked while the API probe suite is running", async () => {
    const user = userEvent.setup()
    const firstProbeDeferred = createDeferred<ApiCheckRunProbeResponse>()

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          if (message.probeId === "text-generation") {
            return await firstProbeDeferred.promise
          }

          return {
            success: true,
            result: {
              id: message.probeId as ApiVerificationProbeId,
              status: "pass",
              latencyMs: 1,
              summary: "Probe OK",
            },
          }
        }

        return { success: false }
      },
    )

    await startManualProbeSuite(user, { waitForModelId: "gpt-test-model" })
    await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.stopTest",
    })

    fireEvent.click(screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.backdrop))

    expect(
      screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modal),
    ).toBeInTheDocument()
    expect(sendWebAiApiCheckMessage).not.toHaveBeenCalledWith(
      WebAiApiCheckMessageTypes.CancelRunProbe,
      expect.anything(),
    )

    await act(async () => {
      firstProbeDeferred.resolve({
        success: true,
        result: {
          id: "text-generation",
          status: "pass",
          latencyMs: 1,
          summary: "Probe OK",
        },
      })
    })

    await waitFor(() => {
      expect(
        screen.getByText("webAiApiCheck:modal.actions.test"),
      ).toBeInTheDocument()
    })
  })

  it("closes the modal when the backdrop is clicked while probes are idle", async () => {
    await openModal()

    fireEvent.click(
      await screen.findByTestId(WEB_AI_API_CHECK_TEST_IDS.backdrop),
    )

    expect(
      screen.queryByTestId(WEB_AI_API_CHECK_TEST_IDS.modal),
    ).not.toBeInTheDocument()
  })

  it("falls back to the local probe error when the background probe call throws", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          throw new Error("probe transport failed")
        }
        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    )

    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "webAiApiCheck:modal.errors.runProbeFailed",
      ),
    ).toBeInTheDocument()
  })

  it("uses background validation category for probe-suite analytics", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: false,
            error: "Invalid baseUrl",
            errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          }
        }
        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitForSelectedModelId("gpt-test-model")

    await user.click(
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    )

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          insights: expect.objectContaining({
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
            apiType: "openai-compatible",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          }),
        }),
      )
    })
  })
})
