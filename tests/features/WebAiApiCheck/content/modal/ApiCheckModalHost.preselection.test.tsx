import "./apiCheckModalHostMocks"

import { act, renderHook, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import {
  dispatchOpenApiCheckModal,
  type ApiCheckOpenModalDetail,
} from "~/features/WebAiApiCheck/content/events"
import { BASE_URL_EDIT_SOURCES } from "~/features/WebAiApiCheck/content/modal/apiCheckModalTypes"
import { useApiCheckModalViewModel } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalViewModel"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS,
  API_VERIFICATION_REQUEST_PROFILES,
} from "~/services/verification/aiApiVerification/types"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"

import {
  deferBaseUrlHistory,
  getApiCheckMessageCalls,
  openModal,
  pasteIntoField,
  setupApiCheckModalHostTest,
} from "./apiCheckModalHostTestSupport"

const RESPONSES_ENDPOINT = "https://relay.example.invalid/v1/responses"
const RESPONSES_SOURCE = `base_url=${RESPONSES_ENDPOINT}\napi_key=sk-responses-fixture`
const COMPATIBLE_SOURCE =
  "base_url=https://relay.example.invalid/v1\napi_key=sk-compatible-fixture"
const RESPONSES_DETAIL: ApiCheckOpenModalDetail = {
  sourceText: RESPONSES_SOURCE,
  pageUrl: "https://relay.example.invalid/console",
  trigger: "contextMenu",
}
const COMPATIBLE_DETAIL: ApiCheckOpenModalDetail = {
  sourceText: COMPATIBLE_SOURCE,
  pageUrl: "https://relay.example.invalid/console",
  trigger: "contextMenu",
}

/** Open through the event the content script dispatches. */
async function openResponses(
  result: { current: ReturnType<typeof useApiCheckModalViewModel> },
  trigger: ApiCheckOpenModalDetail["trigger"] = "contextMenu",
) {
  await act(async () =>
    dispatchOpenApiCheckModal({ ...RESPONSES_DETAIL, trigger }),
  )
  await waitFor(() => expect(result.current.view.isOpen).toBe(true))
}

describe("web API check protocol preselection", () => {
  setupApiCheckModalHostTest()

  it.each([
    ["v1/responses", "v1", "OpenAI-compatible"],
    ["v1/responses", "v1/models", "OpenAI-compatible"],
    ["v1/chat/completions", "v1/responses", "OpenAI"],
    ["responses/v1/models", "responses", "OpenAI"],
    ["responses/v1/models", "responses/", "OpenAI"],
  ])(
    "uses the typed address after replacing /%s with /%s",
    async (from, to, expected) => {
      const user = userEvent.setup()
      const gateway = "https://relay.example.invalid"
      await openModal({
        sourceText: `base_url=${gateway}/${from}\napi_key=sk-replace-fixture`,
      })
      const address = screen.getByPlaceholderText("https://example.com/api")
      await user.clear(address)
      await pasteIntoField(user, address, `${gateway}/${to}`)
      expect(
        screen.getByRole("combobox", {
          name: "webAiApiCheck:modal.fields.apiType",
        }).textContent,
      ).toBe(expected)
    },
  )

  it("keeps a shortened candidate distinct from typing it and re-extracts the new source", async () => {
    const user = userEvent.setup()
    const prefix = "https://relay.example.invalid/responses"
    await openModal({
      sourceText: `base_url=${prefix}/v1/models\napi_key=sk-replace-fixture`,
    })
    const address = screen.getByPlaceholderText("https://example.com/api")
    await user.clear(address)
    await pasteIntoField(user, address, prefix)
    const protocol = screen.getByRole("combobox", {
      name: "webAiApiCheck:modal.fields.apiType",
    })
    expect(protocol.textContent).toBe("OpenAI")
    await user.click(screen.getByRole("button", { name: prefix }))
    expect(protocol.textContent).toBe("OpenAI-compatible")
    const source = screen.getByLabelText(
      "aiApiVerification:verifyDialog.workspace.source",
    )
    await user.clear(source)
    await pasteIntoField(user, source, RESPONSES_SOURCE)
    expect(protocol.textContent).toBe("OpenAI")
  })

  it("preselects Responses only for a complete /responses endpoint", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: RESPONSES_SOURCE })

    expect(result.current.view.apiType).toBe("openai")
    // The stored base URL still drops the operation path.
    expect(result.current.view.baseUrl).toBe("https://relay.example.invalid")
  })

  it("preselects OpenCode for the literal opencode.ai source address", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText:
        "base_url=https://opencode.ai/zen/v1\napi_key=sk-opencode-fixture",
    })

    expect(result.current.view.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.OpenCode,
    )
  })

  it.each([false, true])(
    "reopens an OpenCode selection with draft recall only after a manual change (%s)",
    async (manual) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      const detail: ApiCheckOpenModalDetail = {
        ...COMPATIBLE_DETAIL,
        sourceText:
          "base_url=https://opencode.ai/zen/v1\napi_key=sk-opencode-fixture",
      }
      await act(async () => dispatchOpenApiCheckModal(detail))
      expect(result.current.view.requestProfile).toBe(
        API_VERIFICATION_REQUEST_PROFILES.OpenCode,
      )
      if (manual)
        act(() =>
          result.current.actions.setRequestProfile(
            API_VERIFICATION_REQUEST_PROFILES.Default,
          ),
        )

      act(() => result.current.actions.close())
      await act(async () => dispatchOpenApiCheckModal(detail))

      expect(result.current.view.restoredDraft).toBe(manual)
      expect(result.current.view.requestProfile).toBe(
        manual
          ? API_VERIFICATION_REQUEST_PROFILES.Default
          : API_VERIFICATION_REQUEST_PROFILES.OpenCode,
      )
    },
  )

  it("does not preselect OpenCode when another literal URL only mentions that host", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText:
        "base_url=https://relay.example.invalid/v1\nDocs: https://opencode.ai/docs\napi_key=sk-relay-fixture",
    })

    expect(result.current.view.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
  })

  it("does not treat an address from history as literal OpenCode evidence", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText:
        "base_url=https://opencode.ai/zen/v1\napi_key=sk-history-opencode-fixture",
    })
    expect(result.current.view.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.OpenCode,
    )

    act(() =>
      result.current.actions.selectBaseUrlHistory(
        "https://relay.example.invalid/v1",
      ),
    )

    expect(result.current.view.requestProfile).toBe(
      API_VERIFICATION_REQUEST_PROFILES.Default,
    )
  })

  it.each([false, true])(
    "keeps the current address's routine result only if the effective profile stays OpenCode (manual: %s)",
    async (manual) => {
      const send = vi.mocked(sendWebAiApiCheckMessage)
      const original = send.getMockImplementation()!
      send.mockImplementation(async (type: any, message: any) =>
        type === WebAiApiCheckMessageTypes.RunProbe
          ? {
              success: true,
              result: {
                id: message.probeId,
                status: "pass",
                latencyMs: 1,
                summary: "OpenCode probe passed",
              },
            }
          : original(type, message),
      )
      const { result } = renderHook(useApiCheckModalViewModel)
      await openModal({
        sourceText:
          "base_url=https://opencode.ai/zen/v1\napi_key=sk-history-opencode-fixture",
      })
      const profile = API_VERIFICATION_REQUEST_PROFILES.OpenCode
      if (manual) act(() => result.current.actions.setRequestProfile(profile))
      act(() => result.current.actions.setModelId("fixture-model"))
      const probeId = API_VERIFICATION_PROBE_IDS.TextGeneration
      const getResult = () =>
        result.current.view.probes.find((probe) => probe.id === probeId)?.result
      await act(
        async () => void (await result.current.actions.runProbe(probeId)),
      )
      expect(getResult()?.summary).toBe("OpenCode probe passed")
      const address = result.current.view.baseUrl

      act(() => result.current.actions.selectBaseUrlHistory(address))

      expect(result.current.view.baseUrl).toBe(address)
      expect(result.current.view.requestProfile).toBe(
        manual ? profile : API_VERIFICATION_REQUEST_PROFILES.Default,
      )
      if (manual) expect(getResult()?.summary).toBe("OpenCode probe passed")
      else expect(getResult()).toBeNull()
    },
  )

  it("updates the automatic profile when the source text is re-extracted", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: COMPATIBLE_SOURCE })

    act(() =>
      result.current.actions.setSourceText(
        "base_url=https://opencode.ai/zen/v1\napi_key=sk-reextract-opencode-fixture",
      ),
    )

    await waitFor(() =>
      expect(result.current.view.requestProfile).toBe(
        API_VERIFICATION_REQUEST_PROFILES.OpenCode,
      ),
    )
  })

  it("updates the OpenCode preselection from an address edit until the user chooses a profile", async () => {
    const user = userEvent.setup()
    await openModal({
      sourceText: COMPATIBLE_SOURCE,
    })
    const address = screen.getByPlaceholderText("https://example.com/api")
    await user.clear(address)
    await pasteIntoField(user, address, "https://opencode.ai/zen/v1")

    const profile = screen.getByRole("combobox", { name: /requestProfile/ })
    await waitFor(() => expect(profile).toHaveTextContent(/opencode/i))

    await user.click(profile)
    await user.click(
      screen.getByRole("option", {
        name: "aiApiVerification:verifyDialog.requestProfiles.default",
      }),
    )
    await user.clear(address)
    await pasteIntoField(user, address, "https://relay.example.invalid/v1")
    await user.clear(address)
    await pasteIntoField(user, address, "https://opencode.ai/zen/v1")

    expect(profile).toHaveTextContent(
      "aiApiVerification:verifyDialog.requestProfiles.default",
    )
  })

  it("uses edited source routes when applying an extracted base URL candidate", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: RESPONSES_SOURCE })

    act(() =>
      result.current.actions.setSourceText(
        "base_url=https://relay.example.invalid/v1/chat/completions\napi_key=sk-chat-fixture",
      ),
    )
    await waitFor(() =>
      expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE),
    )

    const candidate =
      result.current.view.extractionMetadata?.candidates.baseUrls[0]?.value
    expect(candidate).toBeDefined()
    act(() =>
      result.current.actions.updateBaseUrl(
        candidate!,
        BASE_URL_EDIT_SOURCES.Candidate,
      ),
    )

    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
  })

  it("keeps the compatible default for a brand, a version mount and a model list", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText:
        "base_url=https://api.openai.com/v1\nbase_url=https://relay.example.invalid/v1/models\napi_key=sk-compatible-fixture",
    })

    expect(result.current.view.apiType).toBe("openai-compatible")
  })

  it.each([
    [RESPONSES_ENDPOINT, "https://relay.example.invalid/v1/chat/completions"],
    ["https://relay.example.invalid/v1/chat/completions", RESPONSES_ENDPOINT],
  ])(
    "keeps the compatible default when source routes appear as %s then %s",
    async (...routes) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await openModal({
        sourceText: [
          ...routes.map((route) => `base_url=${route}`),
          "api_key=sk-conflict-fixture",
        ].join("\n"),
      })

      expect(result.current.view.apiType).toBe("openai-compatible")
    },
  )

  it("keeps a manual protocol choice when the address changes", async () => {
    const user = userEvent.setup()
    await openModal({ sourceText: RESPONSES_SOURCE })
    await user.click(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    )
    await user.click(screen.getByRole("option", { name: "Anthropic" }))

    await pasteIntoField(
      user,
      screen.getByPlaceholderText("sk-..."),
      "sk-manual-fixture",
    )
    await pasteIntoField(
      user,
      screen.getByPlaceholderText("https://example.com/api"),
      RESPONSES_ENDPOINT,
    )

    expect(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    ).toHaveTextContent("Anthropic")
  })

  it("keeps a manual choice of OpenAI-compatible after the address already preselected OpenAI", async () => {
    const user = userEvent.setup()
    await openModal({ sourceText: COMPATIBLE_SOURCE })
    const baseUrl = screen.getByPlaceholderText("https://example.com/api")
    await user.clear(baseUrl)
    await user.click(baseUrl)
    await user.paste(RESPONSES_ENDPOINT)
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "webAiApiCheck:modal.fields.apiType",
        }),
      ).toHaveTextContent(/^OpenAI$/),
    )

    await user.click(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    )
    await user.click(screen.getByRole("option", { name: "OpenAI-compatible" }))
    await user.clear(baseUrl)
    await user.click(baseUrl)
    await user.paste(RESPONSES_ENDPOINT)

    expect(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    ).toHaveTextContent("OpenAI-compatible")
  })

  it("updates the preselection when the address changes before any manual choice", async () => {
    const user = userEvent.setup()
    await openModal({ sourceText: COMPATIBLE_SOURCE })
    const baseUrl = screen.getByPlaceholderText("https://example.com/api")
    expect(
      screen.getByRole("combobox", {
        name: "webAiApiCheck:modal.fields.apiType",
      }),
    ).toHaveTextContent("OpenAI-compatible")

    await user.clear(baseUrl)
    await user.click(baseUrl)
    await user.paste(RESPONSES_ENDPOINT)
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "webAiApiCheck:modal.fields.apiType",
        }),
      ).toHaveTextContent(/^OpenAI$/),
    )
    // Chat and Responses share the same model list; only the protocol changes.
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels).at(
        -1,
      )?.[1],
    ).toMatchObject({
      apiType: "openai",
      baseUrl: RESPONSES_ENDPOINT,
    })

    // Leaving the endpoint restores the compatible fallback while unchosen.
    await user.clear(baseUrl)
    await user.click(baseUrl)
    await user.paste("https://relay.example.invalid/v1")
    await waitFor(() =>
      expect(
        screen.getByRole("combobox", {
          name: "webAiApiCheck:modal.fields.apiType",
        }),
      ).toHaveTextContent("OpenAI-compatible"),
    )
  })

  it("does not treat a restored draft as an edit and reopens it with its protocol", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openResponses(result)
    expect(result.current.view.apiType).toBe("openai")
    act(() => result.current.actions.setNotes("draft note"))

    act(() => result.current.actions.close())
    await act(async () => dispatchOpenApiCheckModal(RESPONSES_DETAIL))

    expect(result.current.view.restoredDraft).toBe(true)
    expect(result.current.view.apiType).toBe("openai")
    expect(result.current.view.notes).toBe("draft note")
  })

  it("keeps the preselection from overriding a manual choice across drafts", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openResponses(result)
    act(() => result.current.actions.setApiType(API_TYPES.OPENAI_COMPATIBLE))
    act(() => result.current.actions.close())

    await act(async () => dispatchOpenApiCheckModal(COMPATIBLE_DETAIL))
    expect(result.current.view.apiType).toBe("openai-compatible")

    act(() => result.current.actions.close())
    await act(async () => dispatchOpenApiCheckModal(RESPONSES_DETAIL))
    expect(result.current.view.apiType).toBe("openai")
  })

  it("does not preselect from a base URL the caller supplies without an endpoint", async () => {
    vi.mocked(sendWebAiApiCheckMessage).mockResolvedValue({ success: false })
    const { result } = renderHook(useApiCheckModalViewModel)
    await act(async () =>
      dispatchOpenApiCheckModal({
        trigger: "contextMenu",
        pageUrl: "https://relay.example.invalid/console",
        sourceText: "",
      }),
    )

    expect(result.current.view.baseUrl).toBe("")
    expect(result.current.view.apiType).toBe("openai-compatible")

    act(() =>
      result.current.actions.updateBaseUrl("https://relay.example.invalid/v1"),
    )
    expect(result.current.view.apiType).toBe("openai-compatible")

    act(() => result.current.actions.updateBaseUrl(RESPONSES_ENDPOINT))
    expect(result.current.view.apiType).toBe("openai")
  })

  it("opens from the auto-detect path with the same preselection", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openResponses(result, "autoDetect")

    expect(result.current.view.apiType).toBe("openai")
  })

  it("keeps the saved protocol equal to the preselected one", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: RESPONSES_SOURCE })
    await waitFor(() => expect(result.current.view.canClose).toBe(true))

    await result.current.actions.saveProfile()

    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile).at(
        -1,
      )?.[1],
    ).toMatchObject({ apiType: "openai" })
  })

  it("still preselects Responses when the opening event carries the endpoint", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText: RESPONSES_SOURCE,
      extraction: {
        candidates: {
          baseUrls: [
            {
              value: "https://relay.example.invalid",
              kind: "baseUrl",
              confidence: "standard",
              reasons: ["genericUrl"],
              autoPromptEligible: true,
            },
            {
              value: RESPONSES_ENDPOINT,
              kind: "baseUrl",
              confidence: "standard",
              reasons: ["genericUrl"],
              autoPromptEligible: true,
            },
          ],
          apiKeys: [
            {
              value: "sk-responses-fixture",
              kind: "apiKey",
              confidence: "standard",
              reasons: ["knownPrefix"],
              autoPromptEligible: true,
            },
          ],
        },
        summary: {
          hasEnhancedBaseUrl: false,
          hasEnhancedApiKey: false,
          hasCleanup: false,
          usesEnhancedResult: false,
          autoPromptEligible: true,
          enhancedAutoPromptEligible: false,
        },
      },
    })

    expect(result.current.view.apiType).toBe("openai")
  })

  it.each([
    ["responses/v1/chat/completions", "openai-compatible"],
    ["responses/v1/models", "openai-compatible"],
    ["responses/v1", "openai-compatible"],
  ])(
    "keeps a derived /responses prefix compatible for %s",
    async (suffix, expected) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await openModal({
        sourceText: `base_url=https://relay.example.invalid/${suffix}\napi_key=sk-prefix-fixture`,
      })

      expect(result.current.view.apiType).toBe(expected)
    },
  )

  it("keeps history prefill on the compatible protocol after the opening endpoint is cleared", async () => {
    const history = deferBaseUrlHistory()
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({
      sourceText:
        "base_url=https://opening.example.invalid/v1/responses\napi_key=sk-history-clear-fixture",
    })
    await waitFor(() =>
      expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
        WebAiApiCheckMessageTypes.GetBaseUrlHistorySuggestions,
        expect.any(Object),
      ),
    )
    await waitFor(() =>
      expect(result.current.view.baseUrl).toBe(
        "https://opening.example.invalid",
      ),
    )

    act(() => result.current.actions.updateBaseUrl(""))
    expect(result.current.view.baseUrl).toBe("")
    await act(async () =>
      history.resolve({
        success: true,
        suggestions: [
          {
            baseUrl: "https://prior.example.invalid/api",
            lastUsedAt: 2,
            useCount: 1,
          },
        ],
      }),
    )

    await waitFor(() =>
      expect(result.current.view.baseUrl).toBe(
        "https://prior.example.invalid/api",
      ),
    )
    expect(result.current.view.apiType).toBe("openai-compatible")
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels).filter(
        (call) =>
          (call[1] as { baseUrl?: string }).baseUrl ===
          "https://prior.example.invalid/api",
      ),
    ).toHaveLength(0)
  })

  it("does not fetch a history-prefilled gateway when the user clears it later", async () => {
    const history = deferBaseUrlHistory({ modelIds: [] })
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: "api_key=sk-history-first-fixture" })
    await waitFor(() =>
      expect(sendWebAiApiCheckMessage).toHaveBeenCalledWith(
        WebAiApiCheckMessageTypes.GetBaseUrlHistorySuggestions,
        expect.any(Object),
      ),
    )

    await act(async () =>
      history.resolve({
        success: true,
        suggestions: [
          {
            baseUrl: "https://prior.example.invalid/api",
            lastUsedAt: 2,
            useCount: 1,
          },
        ],
      }),
    )
    await waitFor(() =>
      expect(result.current.view.baseUrl).toBe(
        "https://prior.example.invalid/api",
      ),
    )
    act(() => result.current.actions.updateBaseUrl(""))

    expect(result.current.view.apiType).toBe("openai-compatible")
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels).filter(
        (call) =>
          (call[1] as { baseUrl?: string }).baseUrl ===
          "https://prior.example.invalid/api",
      ),
    ).toHaveLength(0)
  })

  it("keeps a manual protocol choice when history prefills after the address is cleared", async () => {
    const history = deferBaseUrlHistory({ modelIds: [] })
    const { result } = renderHook(useApiCheckModalViewModel)
    await openModal({ sourceText: "api_key=sk-history-manual-fixture" })
    act(() => result.current.actions.setApiType(API_TYPES.ANTHROPIC))
    act(() => result.current.actions.updateBaseUrl(""))
    await act(async () =>
      history.resolve({
        success: true,
        suggestions: [
          {
            baseUrl: "https://prior.example.invalid/api/v3/responses",
            lastUsedAt: 2,
            useCount: 1,
          },
        ],
      }),
    )

    await waitFor(() =>
      expect(result.current.view.baseUrl).toBe(
        "https://prior.example.invalid/api/v3/responses",
      ),
    )
    expect(result.current.view.apiType).toBe("anthropic")
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels).filter(
        (call) =>
          (call[1] as { baseUrl?: string }).baseUrl ===
          "https://prior.example.invalid/api/v3/responses",
      ),
    ).toHaveLength(0)
  })
})
