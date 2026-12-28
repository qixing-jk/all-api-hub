import {
  API_TYPES,
  API_VERIFICATION_REQUEST_PROFILES,
  API_VERIFICATION_MODES as MODE,
  API_VERIFICATION_PROBE_IDS as PROBE,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
} from "~/services/verification/aiApiVerification/types"
import { getVerificationHeader } from "~~/tests/test-utils/verificationWorkspace"

import "./apiCheckModalHostMocks"

import {
  act,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { dispatchOpenApiCheckModal } from "~/features/WebAiApiCheck/content/events"
import { useApiCheckModalViewModel } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalViewModel"
import {
  getWebAiApiCheckProbeTestId,
  WEB_AI_API_CHECK_TEST_IDS,
} from "~/features/WebAiApiCheck/content/testIds"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import { upsertVerificationHistorySummaryMock } from "./apiCheckModalHostMocks"
import {
  createDeferred,
  getApiCheckMessageCalls,
  openModal,
  pasteIntoField,
  setupApiCheckModalHostTest,
  waitForSelectedModelId,
} from "./apiCheckModalHostTestSupport"

describe("web API verification modes", () => {
  setupApiCheckModalHostTest()

  it("sends the agent workspace mode and cancels the same background run", async () => {
    const pending = createDeferred<any>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.RunPelican)
          return pending.promise
        if (type === WebAiApiCheckMessageTypes.FetchModels)
          return { success: true, modelIds: ["model"] }
        return { success: true }
      },
    )
    const { result } = renderHook(useApiCheckModalViewModel)
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    act(() => {
      result.current.actions.updateBaseUrl("https://example.invalid")
      result.current.actions.setApiKey("synthetic-key")
      result.current.actions.setModelId("model")
    })
    await waitFor(() => expect(result.current.view.modelId).toBe("model"))
    act(() =>
      result.current.view.verificationTools.setPelicanExecutionMode("agent"),
    )
    act(() => result.current.view.verificationTools.runPelican())
    await waitFor(() =>
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunPelican),
      ).toHaveLength(1),
    )
    const request = getApiCheckMessageCalls(
      WebAiApiCheckMessageTypes.RunPelican,
    )[0]![1] as any
    expect(request).toMatchObject({
      executionMode: "agent",
      runId: expect.any(String),
      requestProfile: "default",
    })
    act(() => result.current.view.verificationTools.stopPelican())
    await waitFor(() =>
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.CancelRunProbe),
      ).toContainEqual([
        WebAiApiCheckMessageTypes.CancelRunProbe,
        { runId: request.runId },
      ]),
    )
    await act(async () => pending.resolve({ success: false, error: "Aborted" }))
    await waitFor(() => expect(result.current.view.canClose).toBe(true))
  })

  it("ignores enhanced simulation changes while a page probe is active", async () => {
    const pending = createDeferred<any>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels)
          return { success: true, modelIds: ["model"] }
        if (type === WebAiApiCheckMessageTypes.RunProbe) return pending.promise
        return { success: false }
      },
    )
    const { result } = renderHook(useApiCheckModalViewModel)
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    act(() => {
      result.current.actions.updateBaseUrl("https://example.invalid")
      result.current.actions.setApiKey("synthetic-key")
      result.current.actions.setRequestProfile(
        API_VERIFICATION_REQUEST_PROFILES.Codex,
      )
      result.current.actions.setModelId("model")
    })
    act(() => result.current.actions.runProbe("models"))
    await waitFor(() => expect(result.current.view.canClose).toBe(false))
    act(() => result.current.actions.setRequestProfileEnhanced(true))
    expect(result.current.view.requestProfileEnhanced).toBe(false)
    await act(async () => {
      pending.resolve({
        success: true,
        result: {
          id: "models",
          status: "pass",
          latencyMs: 1,
          summary: "OK",
        },
      })
    })
    await waitFor(() => expect(result.current.view.canClose).toBe(true))
    act(() =>
      result.current.actions.setRequestProfile(
        API_VERIFICATION_REQUEST_PROFILES.Default,
      ),
    )
    expect(result.current.view.apiType).toBe("openai")
    expect(result.current.view.requestProfileEnhanced).toBe(false)
  })

  function mockResponsesOnlyGateway() {
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type, request) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels)
          return { success: true, modelIds: ["gpt-test"] }
        if (
          type === WebAiApiCheckMessageTypes.RunProbe &&
          request &&
          "probeId" in request &&
          "apiType" in request
        )
          return {
            success: true,
            result: {
              id: request.probeId,
              mode: MODE.Streaming,
              status: STATUS.Fail,
              latencyMs: 1,
              input: { apiType: request.apiType },
              output: { inferredHttpStatus: 400 },
              summary: "本站当前仅开放 OpenAI Responses 协议（/v1/responses）",
            },
          }
        return { success: false }
      },
    )
  }

  /** Run the initial Chat request against the original target. */
  async function failCompatibleGeneration({ withCodex = false } = {}) {
    mockResponsesOnlyGateway()
    const { result } = renderHook(useApiCheckModalViewModel)
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    act(() => {
      result.current.actions.updateBaseUrl("https://first.invalid")
      result.current.actions.setApiKey("synthetic-key")
    })
    await waitFor(() => expect(result.current.view.modelId).toBe("gpt-test"))
    if (withCodex) {
      act(() =>
        result.current.actions.setRequestProfile(
          API_VERIFICATION_REQUEST_PROFILES.Codex,
        ),
      )
      act(() => result.current.actions.setApiType(API_TYPES.OPENAI_COMPATIBLE))
      await waitFor(() => expect(result.current.view.modelId).toBe("gpt-test"))
    }
    const failure = () =>
      result.current.view.probes.find((p) => p.id === PROBE.TextGeneration)
        ?.result
    act(() => result.current.actions.runProbe(PROBE.TextGeneration))
    await waitFor(() => expect(failure()?.status).toBe(STATUS.Fail))
    return { result, failure, previous: failure()! }
  }

  it("links the original test to its profile when switching to Responses during save", async () => {
    const { result, previous, failure } = await failCompatibleGeneration()
    const profile = {
      success: true,
      profileId: "chat",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://first.invalid",
      name: "Chat",
    } as const
    const pending = createDeferred<typeof profile>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === WebAiApiCheckMessageTypes.SaveProfile
        ? pending.promise
        : { success: false },
    )
    act(() => result.current.actions.saveProfile())
    act(() => result.current.actions.switchToResponses(previous))
    expect(failure()).toBeFalsy()
    await act(async () => pending.resolve(profile))
    expect(
      upsertVerificationHistorySummaryMock,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        targetKey: "profile:chat:model:gpt-test",
        probes: [
          expect.objectContaining({
            id: PROBE.TextGeneration,
            status: STATUS.Fail,
          }),
        ],
      }),
      { apiKey: "synthetic-key", baseUrl: "https://first.invalid" },
    )
    act(() => result.current.actions.close())
    await act(async () =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    expect(result.current.view.restoredDraft).toBe(true)
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI)
  })

  it("keeps Responses and its result only while resuming the same draft", async () => {
    const { result, previous, failure } = await failCompatibleGeneration()
    act(() => result.current.actions.switchToResponses(previous))
    await act(async () => result.current.actions.runProbe(PROBE.TextGeneration))
    const retry = failure()
    expect(retry?.input).toMatchObject({ apiType: API_TYPES.OPENAI })
    act(() => result.current.actions.close())
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      apiType: API_TYPES.OPENAI,
      modelId: "gpt-test",
    })
    expect(failure()).toBe(retry)
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(2)
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
    ).toHaveLength(1)
    await act(async () => result.current.actions.reextract())
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(failure()).toBeFalsy()
  })

  it("restores the manual protocol when leaving Codex after a Responses switch", async () => {
    const { result, previous } = await failCompatibleGeneration({
      withCodex: true,
    })
    act(() => result.current.actions.switchToResponses(previous))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI)
    act(() =>
      result.current.actions.setRequestProfile(
        API_VERIFICATION_REQUEST_PROFILES.Default,
      ),
    )
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    await act(async () => result.current.actions.saveProfile())
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile).at(
        -1,
      )?.[1],
    ).toMatchObject({
      apiType: API_TYPES.OPENAI_COMPATIBLE,
    })
    act(() => result.current.actions.close())
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
  })

  it("saves the visible API type only on explicit save after a Responses switch", async () => {
    const { result, previous } = await failCompatibleGeneration()
    act(() => result.current.actions.switchToResponses(previous))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI)
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile),
    ).toHaveLength(0)
    await act(async () => result.current.actions.saveProfile())
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile),
    ).toEqual([
      [
        WebAiApiCheckMessageTypes.SaveProfile,
        expect.objectContaining({
          apiType: API_TYPES.OPENAI,
          baseUrl: "https://first.invalid",
        }),
      ],
    ])
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(1)
  })

  it("keeps an explicit OpenAI selection across target edits after leaving recovery", async () => {
    const { result, previous } = await failCompatibleGeneration()
    act(() => result.current.actions.switchToResponses(previous))
    act(() => result.current.actions.setApiType(API_TYPES.OPENAI_COMPATIBLE))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    act(() => result.current.actions.setApiType(API_TYPES.OPENAI))
    await waitFor(() => expect(result.current.view.modelId).toBe("gpt-test"))
    act(() => result.current.actions.setModelId("next-model"))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI)
    await act(async () => result.current.actions.runProbe(PROBE.TextGeneration))
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe).at(-1)?.[1],
    ).toMatchObject({ apiType: API_TYPES.OPENAI, modelId: "next-model" })
  })

  it.each(["URL", "key", "model"])(
    "does not run or save a new %s with another target's Responses switch",
    async (field) => {
      const { result, previous } = await failCompatibleGeneration()
      act(() => result.current.actions.switchToResponses(previous))
      expect(result.current.view.apiType).toBe(API_TYPES.OPENAI)
      act(() => {
        if (field === "URL")
          result.current.actions.updateBaseUrl("https://next.invalid")
        if (field === "key") result.current.actions.setApiKey("next-key")
        if (field === "model") result.current.actions.setModelId("next-model")
      })
      expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
      const modelId = field === "model" ? "next-model" : "gpt-test"
      await waitFor(() => expect(result.current.view.modelId).toBe(modelId))
      await act(async () => result.current.actions.saveProfile())
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile).at(
          -1,
        )?.[1],
      ).toMatchObject({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
      })
      await act(async () =>
        result.current.actions.runProbe(PROBE.TextGeneration),
      )
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe).at(-1)?.[1],
      ).toMatchObject({
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        modelId,
      })
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
      ).toHaveLength(2)
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
      ).toHaveLength(field === "model" ? 1 : 2)
    },
  )

  it("rejects an old Responses action before the new URL discovers the same model", async () => {
    const { result, failure, previous } = await failCompatibleGeneration()
    act(() => result.current.actions.updateBaseUrl("https://next.invalid"))
    act(() => result.current.actions.switchToResponses(previous))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    await waitFor(() => expect(result.current.view.modelId).toBe("gpt-test"))
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels).at(
        -1,
      )?.[1],
    ).toMatchObject({
      apiType: "openai-compatible",
      baseUrl: "https://next.invalid",
    })
    act(() => result.current.actions.switchToResponses(previous))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    act(() => result.current.actions.updateBaseUrl("https://first.invalid"))
    await waitFor(() => expect(failure()).toBe(previous))
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(1)
  })

  it("keeps the selected model without another discovery request when switching to Responses", async () => {
    const user = userEvent.setup()
    mockResponsesOnlyGateway()
    await openModal()
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("https://example.com/api"),
      "https://proxy.example.com/api",
    )
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("sk-..."),
      "sk-page-test",
    )
    await waitForSelectedModelId("gpt-test")
    const probe = within(
      screen.getByTestId(getWebAiApiCheckProbeTestId(PROBE.TextGeneration)),
    )
    await user.click(
      probe.getByRole("button", { name: /probes.text-generation/ }),
    )
    const run = () =>
      probe.getByLabelText("aiApiVerification:verifyDialog.actions.runOne")
    await user.click(run())
    await user.click(
      await screen.findByRole("button", { name: /responsesOnly.switch/ }),
    )
    await waitForSelectedModelId("gpt-test")
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(1)
    await user.click(run())
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe).at(-1)?.[1],
    ).toMatchObject({ apiType: "openai", modelId: "gpt-test" })
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
    ).toHaveLength(1)
    await user.click(screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.closeButton))
    act(() =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://example.invalid",
        sourceText: "",
      }),
    )
    expect(
      screen.getByLabelText("webAiApiCheck:modal.fields.apiType"),
    ).toHaveTextContent("OpenAI-compatible")
  })

  it("lets a page text test select a CLI request profile through the modal portal", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, request: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels)
          return { success: true, modelIds: ["gpt-test"] }
        if (type === WebAiApiCheckMessageTypes.RunProbe)
          return {
            success: true,
            result: {
              id: request.probeId,
              status: "pass",
              latencyMs: 1,
              summary: "OK",
              requestProfile: request.requestProfile,
            },
          }
        return { success: false }
      },
    )
    await openModal()
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("https://example.com/api"),
      "https://proxy.example.com/api",
    )
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("sk-..."),
      "sk-page-test",
    )
    await waitForSelectedModelId("gpt-test")
    await user.click(screen.getByRole("combobox", { name: /requestProfile/ }))
    const option = await screen.findByRole("option", { name: /codex/ })
    expect(
      document.querySelector('[data-slot="api-check-portal-container"]'),
    ).toContainElement(option)
    await user.click(option)
    expect(
      screen.queryByRole("switch", { name: /enhancedLabel/ }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /enhancedLabel/ }))
    const enhanced = screen.getByRole("switch", { name: /enhancedLabel/ })
    expect(enhanced).not.toBeChecked()
    await user.click(enhanced)
    await user.click(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    )
    await user.click(screen.getByRole("option", { name: "OpenAI-compatible" }))
    expect(
      screen.getByRole("combobox", { name: /requestProfile/ }),
    ).toHaveTextContent(/codex/)
    expect(screen.getByRole("switch", { name: /enhancedLabel/ })).toBeChecked()
    expect(
      screen.getByText(
        "aiApiVerification:verifyDialog.requestProfiles.protocolMismatch",
      ),
    ).toBeVisible()
    const probe = screen.getByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )
    await user.click(
      within(probe).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    await waitFor(() =>
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
      ).toContainEqual([
        WebAiApiCheckMessageTypes.RunProbe,
        expect.objectContaining({
          apiType: "openai-compatible",
          requestProfile: API_VERIFICATION_REQUEST_PROFILES.Codex,
          requestProfileEnhanced: true,
          probeId: "text-generation",
        }),
      ]),
    )
  })

  it.each(["failed response", "rejected message"])(
    "retains generation modes after a %s without labeling model-list results",
    async (failure) => {
      const user = userEvent.setup()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
        async (type: any) => {
          if (type === WebAiApiCheckMessageTypes.FetchModels) {
            return { success: true, modelIds: ["mode-test"] }
          }
          if (
            type === WebAiApiCheckMessageTypes.RunProbe &&
            failure === "rejected message"
          ) {
            throw new Error("Message unavailable")
          }
          return { success: false }
        },
      )

      await openModal()
      await pasteIntoField(
        user,
        screen.getByPlaceholderText("https://example.com/api"),
        "https://proxy.example.com/api",
      )
      await pasteIntoField(
        user,
        screen.getByPlaceholderText("sk-..."),
        "sk-test-mode-fixture",
      )
      await waitForSelectedModelId("mode-test")
      const modeSelect = screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.mode",
      })
      await user.click(modeSelect)
      await user.click(
        screen.getByRole("option", {
          name: "aiApiVerification:verifyDialog.modes.nonStreaming",
        }),
      )
      await user.click(
        screen.getByRole("button", {
          name: "webAiApiCheck:modal.actions.test",
        }),
      )

      await waitFor(() => {
        expect(
          getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
        ).toHaveLength(5)
        expect(modeSelect).toBeEnabled()
      })
      const textProbe = screen.getByTestId(
        getWebAiApiCheckProbeTestId("text-generation"),
      )
      await user.click(
        within(textProbe).getByRole("button", {
          name: "aiApiVerification:verifyDialog.probes.text-generation",
        }),
      )
      expect(
        within(getVerificationHeader(textProbe)).getByText(
          "webAiApiCheck:modal.errors.runProbeFailed",
        ),
      ).toBeVisible()
      expect(
        within(textProbe).getByRole("button", {
          name: "aiApiVerification:verifyDialog.probes.text-generation",
        }),
      ).toHaveAccessibleDescription(
        /aiApiVerification:verifyDialog.modes.nonStreaming/,
      )
      expect(
        within(
          screen.getByTestId(getWebAiApiCheckProbeTestId("models")),
        ).queryByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
      ).not.toBeInTheDocument()
    },
  )

  it("selects API types from the project control inside the page modal portal", async () => {
    const user = userEvent.setup()
    await openModal({
      sourceText: "https://proxy.example.com/api sk-test-complete-fixture",
    })

    const apiTypeSelect = screen.getByRole("combobox", {
      name: "webAiApiCheck:modal.fields.apiType",
    })
    await user.click(apiTypeSelect)
    const anthropicOption = await screen.findByRole("option", {
      name: "Anthropic",
    })
    expect(
      document.querySelector('[data-slot="api-check-portal-container"]'),
    ).toContainElement(anthropicOption)
    await user.click(anthropicOption)
    expect(apiTypeSelect).toHaveTextContent(/^Anthropic$/)
  })

  it.each([false, true])(
    "keeps the selected mode through execution and recorded results (run all: %s)",
    async (runAll) => {
      const user = userEvent.setup()
      const probeGate = createDeferred<void>()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
        async (type: any, request: any) => {
          if (type === WebAiApiCheckMessageTypes.FetchModels) {
            return { success: true, modelIds: ["mode-test"] }
          }
          if (type === WebAiApiCheckMessageTypes.RunProbe) {
            await probeGate.promise
            return {
              success: true,
              result: {
                id: request.probeId,
                ...(request.probeId === "models" ? {} : { mode: request.mode }),
                status: "pass",
                latencyMs: 1,
                summary: "Mode fixture passed",
              },
            }
          }
          return { success: false }
        },
      )

      await openModal()
      await pasteIntoField(
        user,
        screen.getByPlaceholderText("https://example.com/api"),
        "https://proxy.example.com/api",
      )
      await pasteIntoField(
        user,
        screen.getByPlaceholderText("sk-..."),
        "sk-test-mode-fixture",
      )
      await waitForSelectedModelId("mode-test")

      const modeSelect = screen.getByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.mode",
      })
      expect(modeSelect).toHaveTextContent(
        "aiApiVerification:verifyDialog.modes.streaming",
      )
      await user.click(modeSelect)
      const nonStreamingOption = screen.getByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      })
      expect(
        document.querySelector('[data-slot="api-check-portal-container"]'),
      ).toContainElement(nonStreamingOption)
      await user.click(nonStreamingOption)

      const textProbe = screen.getByTestId(
        getWebAiApiCheckProbeTestId("text-generation"),
      )
      await user.click(
        runAll
          ? screen.getByRole("button", {
              name: "webAiApiCheck:modal.actions.test",
            })
          : within(textProbe).getByRole("button", {
              name: "aiApiVerification:verifyDialog.actions.runOne",
            }),
      )

      await waitFor(() => {
        expect(
          getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
        ).toHaveLength(1)
      })
      expect(
        screen.getByRole("combobox", {
          name: "webAiApiCheck:modal.fields.apiType",
        }),
      ).toBeDisabled()
      expect(modeSelect).toBeDisabled()
      expect(
        atIndex(
          getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
          0,
        )[1],
      ).toMatchObject({ mode: "non-streaming" })

      await act(async () => {
        probeGate.resolve()
      })
      await user.click(
        within(textProbe).getByRole("button", {
          name: "aiApiVerification:verifyDialog.probes.text-generation",
        }),
      )
      expect(
        await within(getVerificationHeader(textProbe)).findByText(
          "Mode fixture passed",
        ),
      ).toBeVisible()
      await waitFor(() => expect(modeSelect).toBeEnabled())

      const probeRequests = getApiCheckMessageCalls(
        WebAiApiCheckMessageTypes.RunProbe,
      )
      expect(probeRequests).toHaveLength(runAll ? 5 : 1)
      for (const [, request] of probeRequests) {
        expect(request).toMatchObject({ mode: "non-streaming" })
      }

      await user.click(modeSelect)
      await user.click(
        screen.getByRole("option", {
          name: "aiApiVerification:verifyDialog.modes.streaming",
        }),
      )
      expect(
        within(textProbe).getByRole("button", {
          name: "aiApiVerification:verifyDialog.probes.text-generation",
        }),
      ).toHaveAccessibleDescription(
        /aiApiVerification:verifyDialog.modes.nonStreaming/,
      )
      expect(
        within(
          screen.getByTestId(getWebAiApiCheckProbeTestId("models")),
        ).queryByText("aiApiVerification:verifyDialog.modes.nonStreaming"),
      ).not.toBeInTheDocument()

      await user.click(modeSelect)
      await user.click(
        screen.getByRole("option", {
          name: "aiApiVerification:verifyDialog.modes.nonStreaming",
        }),
      )
      await user.click(
        screen.getByRole("button", { name: "common:actions.close" }),
      )
      await act(async () => {
        dispatchOpenApiCheckModal({
          sourceText: "https://proxy.example.com/api sk-test-complete-fixture",
          pageUrl: "https://example.com",
          trigger: "contextMenu",
        })
      })
      const settings = screen.getByRole("button", {
        name: "aiApiVerification:verifyDialog.workspace.settings",
      })
      if (settings.getAttribute("aria-expanded") === "false")
        await user.click(settings)
      expect(
        screen.getByRole("combobox", {
          name: "aiApiVerification:verifyDialog.meta.mode",
        }),
      ).toHaveTextContent("aiApiVerification:verifyDialog.modes.streaming")
    },
  )

  it("displays modality notices for image and video models", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["flux-schnell", "sora-1"] }
        }
        return { success: false }
      },
    )

    await openModal()
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("https://example.com/api"),
      "https://proxy.example.com/api",
    )
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("sk-..."),
      "sk-test-mode-modality",
    )
    await waitForSelectedModelId("flux-schnell")
    expect(
      screen.getByText("aiApiVerification:verifyDialog.modalityNotice.image"),
    ).toBeInTheDocument()

    await user.click(screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId))
    await user.click(await screen.findByText("sora-1"))
    await waitForSelectedModelId("sora-1")

    expect(
      screen.getByText("aiApiVerification:verifyDialog.modalityNotice.video"),
    ).toBeInTheDocument()
  })
})
