import { getVerificationHeader } from "~~/tests/test-utils/verificationWorkspace"

import "./apiCheckModalHostMocks"

import {
  act,
  fireEvent,
  isInaccessible,
  renderHook,
  render as renderRtl,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  API_CHECK_MODAL_CLOSE_REASONS,
  API_CHECK_MODAL_CLOSED_EVENT,
  dispatchOpenApiCheckModal,
} from "~/features/WebAiApiCheck/content/events"
import { useApiCheckModalViewModel } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalViewModel"
import {
  parseDateInputValue,
  useApiCheckProfileSaveWorkflow,
} from "~/features/WebAiApiCheck/content/profiles/useApiCheckProfileSaveWorkflow"
import {
  getWebAiApiCheckProbeTestId,
  WEB_AI_API_CHECK_TEST_IDS,
} from "~/features/WebAiApiCheck/content/testIds"
import toast from "~/lib/notify/content"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { sendRuntimeMessage } from "~/utils/browser/runtimeMessages"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

import {
  completeProductAnalyticsActionMock,
  startProductAnalyticsActionMock,
  upsertVerificationHistorySummaryMock,
} from "./apiCheckModalHostMocks"
import {
  createDeferred,
  expectAnalyticsCallsToExcludeSensitiveValues,
  expectTypedApiCheckMessage,
  getApiCheckMessageCalls,
  openModal,
  pasteIntoField,
  setupApiCheckModalHostTest,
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

  it("saves credentials to API profiles", async () => {
    const user = userEvent.setup()
    const saveDeferred = createDeferred<any>()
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
              status: "pass",
              latencyMs: 1,
              summary: "OK",
            },
          }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return saveDeferred.promise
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

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.FetchModels, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-secret-fixture",
      })
    })

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(saveButton)

    const savingButton = screen.getByRole("button", {
      name: "webAiApiCheck:modal.actions.saving",
    })
    expect(savingButton).toHaveAttribute("aria-busy", "true")
    expect(savingButton).toBeDisabled()
    const testButton = screen.getByRole("button", {
      name: "webAiApiCheck:modal.actions.test",
    })
    expect(testButton).not.toHaveAttribute("aria-busy")

    await user.click(savingButton)
    expect(
      vi
        .mocked(sendWebAiApiCheckMessage)
        .mock.calls.filter(
          ([type]) => type === WebAiApiCheckMessageTypes.SaveProfile,
        ),
    ).toHaveLength(1)

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.SaveProfile, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-secret-fixture",
        pageUrl: "https://example.com",
        sourceUrl: "https://example.com",
      })
    })

    await act(async () => {
      saveDeferred.resolve({
        success: true,
        profileId: "p-1",
        name: "proxy.example.com",
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
      })
    })

    await waitFor(() => {
      expect(
        screen.queryByRole("button", {
          name: "webAiApiCheck:modal.actions.saving",
        }),
      ).not.toBeInTheDocument()
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.WebAiApiCheck,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateApiCredentialProfile,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.ContentApiCheckModal,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Content,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
        },
      },
    )
  })

  it.each([false, true])(
    "saves a verified profile once even when history persistence fails: %s",
    async (historyFails) => {
      const user = userEvent.setup()
      if (historyFails)
        upsertVerificationHistorySummaryMock.mockRejectedValueOnce(
          new Error("storage unavailable"),
        )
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
                mode: message.mode,
                status: "pass",
                latencyMs: 12,
                summary: "Text generation OK",
                summaryKey: "verifyDialog.summaries.textGenerationSucceeded",
                summaryParams: { model: "gpt-test-model" },
              },
            }
          }
          if (type === WebAiApiCheckMessageTypes.SaveProfile) {
            return {
              success: true,
              profileId: "p-verified",
              name: "proxy.example.com",
              apiType: message.apiType,
              baseUrl: "https://proxy.example.com/api",
            }
          }
          return { success: false }
        },
      )

      await openModal()

      await user.click(
        await screen.findByPlaceholderText("https://example.com/api"),
      )
      await user.paste("https://proxy.example.com/api")
      await user.click(await screen.findByPlaceholderText("sk-..."))
      await user.paste("sk-test-secret-fixture")

      await waitFor(() => {
        expect(
          screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
        ).toHaveTextContent("gpt-test-model")
      })

      const probeCard = await screen.findByTestId(
        getWebAiApiCheckProbeTestId("text-generation"),
      )
      await user.click(
        screen.getByRole("combobox", {
          name: "aiApiVerification:verifyDialog.meta.mode",
        }),
      )
      await user.click(
        screen.getByRole("option", {
          name: "aiApiVerification:verifyDialog.modes.nonStreaming",
        }),
      )
      await user.click(
        within(probeCard).getByRole("button", {
          name: "aiApiVerification:verifyDialog.actions.runOne",
        }),
      )
      await user.click(
        within(probeCard).getByRole("button", {
          name: "aiApiVerification:verifyDialog.probes.text-generation",
        }),
      )
      expect(
        await within(getVerificationHeader(probeCard)).findByText(
          "aiApiVerification:verifyDialog.summaries.textGenerationSucceeded",
        ),
      ).toBeVisible()

      await user.click(
        await screen.findByRole("button", {
          name: "webAiApiCheck:modal.actions.saveToProfiles",
        }),
      )

      await waitFor(() => {
        expect(upsertVerificationHistorySummaryMock).toHaveBeenCalledWith(
          expect.objectContaining({
            target: {
              kind: "profile-model",
              profileId: "p-verified",
              modelId: "gpt-test-model",
            },
            targetKey: "profile:p-verified:model:gpt-test-model",
            status: "pass",
            apiType: "openai-compatible",
            resolvedModelId: "gpt-test-model",
            probes: [
              expect.objectContaining({
                id: "text-generation",
                mode: "non-streaming",
                status: "pass",
                latencyMs: 12,
                summary: "Text generation OK",
                summaryKey: "verifyDialog.summaries.textGenerationSucceeded",
                summaryParams: { model: "gpt-test-model" },
              }),
            ],
          }),
          {
            apiKey: "sk-test-secret-fixture",
            baseUrl: "https://proxy.example.com/api",
          },
        )
      })
      await waitFor(() => expect(toast.success).toHaveBeenCalled())
      await user.click(screen.getByLabelText("common:actions.close"))
      await act(async () =>
        dispatchOpenApiCheckModal({
          sourceText: "",
          pageUrl: "https://example.com",
          trigger: "contextMenu",
        }),
      )
      expect(!!screen.queryByText("webAiApiCheck:modal.session.restored")).toBe(
        historyFails,
      )
      if (historyFails) {
        expect(screen.getByPlaceholderText("sk-...")).toHaveValue(
          "sk-test-secret-fixture",
        )
        await user.click(
          screen.getByText("webAiApiCheck:modal.session.reextract"),
        )
        expect(
          screen.queryByText("webAiApiCheck:modal.session.restored"),
        ).toBeNull()
      }
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.SaveProfile),
      ).toHaveLength(1)
      expect(toast.error).not.toHaveBeenCalled()
    },
  )

  it.each([
    { baseUrl: " ", apiKey: "secret" },
    { baseUrl: "https://proxy.example.com", apiKey: " " },
  ])("rejects a save without both credentials: %j", async (credentials) => {
    const setValidationError = vi.fn()
    const recordBaseUrlHistory = vi.fn()
    const { result } = renderHook(() =>
      useApiCheckProfileSaveWorkflow({
        draft: {
          ...credentials,
          apiType: "openai-compatible",
          trigger: "contextMenu",
          pageUrl: "https://page.example.com",
          notes: "",
          sourceUrl: "",
          expiresAtInput: "",
          selectedTagIds: [],
        },
        setValidationError,
        recordBaseUrlHistory,
        getCurrentVerificationResultsSnapshot: () => null,
      }),
    )
    expect(result.current.canSaveProfile).toBe(false)
    await act(async () => result.current.saveProfile())
    expect(setValidationError).toHaveBeenLastCalledWith("missing-credentials")
    expect(sendWebAiApiCheckMessage).not.toHaveBeenCalled()
    expect(recordBaseUrlHistory).not.toHaveBeenCalled()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      "skipped",
      expect.objectContaining({ errorCategory: "validation" }),
    )
  })

  it("does not persist stale pre-save probe results after credentials change", async () => {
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
              status: "pass",
              latencyMs: 12,
              summary: "Text generation OK",
            },
          }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-changed",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: "https://proxy.example.com/api",
          }
        }
        return { success: false }
      },
    )

    await openModal()

    await user.click(
      await screen.findByPlaceholderText("https://example.com/api"),
    )
    await user.paste("https://proxy.example.com/api")
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")
    await user.click(apiKeyInput)
    await user.paste("sk-test-original-fixture")

    await waitFor(() => {
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-test-model")
    })

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )
    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    )
    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "Text generation OK",
      ),
    ).toBeVisible()

    await user.clear(apiKeyInput)
    await user.paste("sk-test-changed-fixture")
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.actions.saveToProfiles",
      }),
    )

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.SaveProfile, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-changed-fixture",
        pageUrl: "https://example.com",
        sourceUrl: "https://example.com",
      })
    })
    expect(upsertVerificationHistorySummaryMock).not.toHaveBeenCalled()
  })

  it("does not persist mixed-context pre-save probe results after a later probe matches changed credentials", async () => {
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
              status: "pass",
              latencyMs: 12,
              summary:
                message.probeId === "models"
                  ? "Original models OK"
                  : "Changed text generation OK",
            },
          }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-changed",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: "https://proxy.example.com/api",
          }
        }
        return { success: false }
      },
    )

    await openModal()

    await user.click(
      await screen.findByPlaceholderText("https://example.com/api"),
    )
    await user.paste("https://proxy.example.com/api")
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")
    await user.click(apiKeyInput)
    await user.paste("sk-test-original-fixture")

    await waitFor(() => {
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-test-model")
    })

    const modelsProbeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("models"),
    )
    await user.click(
      within(modelsProbeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    expect(
      await within(getVerificationHeader(modelsProbeCard)).findByText(
        "Original models OK",
      ),
    ).toBeVisible()

    await user.clear(apiKeyInput)
    await user.paste("sk-test-changed-fixture")

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.FetchModels, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-changed-fixture",
      })
    })

    const textGenerationProbeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )
    await user.click(
      within(textGenerationProbeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )
    await user.click(
      within(textGenerationProbeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    )
    expect(
      await within(getVerificationHeader(textGenerationProbeCard)).findByText(
        "Changed text generation OK",
      ),
    ).toBeVisible()

    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.actions.saveToProfiles",
      }),
    )

    await waitFor(() => {
      expect(upsertVerificationHistorySummaryMock).toHaveBeenCalled()
    })
    const indexedItem = atIndex(
      upsertVerificationHistorySummaryMock.mock.calls,
      0,
    )
    const summary = atIndex(indexedItem, 0)
    expect(summary.probes).toEqual([
      expect.objectContaining({
        id: "text-generation",
        summary: "Changed text generation OK",
      }),
    ])
  })

  it("saves profile metadata entered in the API check modal", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return {
            success: true,
            tags: [
              { id: "tag-work", name: "Work", createdAt: 1, updatedAt: 1 },
              {
                id: "tag-expiring",
                name: "Expiring",
                createdAt: 2,
                updatedAt: 2,
              },
            ],
          }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-1",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: "https://proxy.example.com/api",
          }
        }
        return { success: false }
      },
    )

    await openModal()

    await user.click(
      await screen.findByPlaceholderText("https://example.com/api"),
    )
    await user.paste("https://proxy.example.com/api")
    await user.click(await screen.findByPlaceholderText("sk-..."))
    await user.paste("sk-test-secret-fixture")

    expect(
      screen.queryByRole("button", {
        name: "webAiApiCheck:modal.optionalProfileFields.title",
      }),
    ).not.toBeNull()
    expect(
      screen.queryByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    ).not.toBeNull()

    await expandOptionalSaveFields(user)

    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    expect(screen.queryByLabelText("common:actions.delete")).toBeNull()
    await user.click(await screen.findByText("Work"))
    await user.click(await screen.findByText("Expiring"))

    await user.click(
      await screen.findByPlaceholderText(
        "webAiApiCheck:modal.placeholders.notes",
      ),
    )
    await user.paste("Shared by Alice")
    fireEvent.change(
      await screen.findByLabelText("webAiApiCheck:modal.fields.expiresAt"),
      { target: { value: "2026-10-31" } },
    )

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })
    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(saveButton)

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.SaveProfile, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-secret-fixture",
        pageUrl: "https://example.com",
        sourceUrl: "https://example.com",
        tagIds: ["tag-work", "tag-expiring"],
        notes: "Shared by Alice",
        expiresAt: new Date(2026, 9, 31).getTime(),
      })
    })
  })

  it("ignores impossible calendar dates when preparing profile metadata", () => {
    expect(parseDateInputValue("2026-02-31")).toBeNull()
  })

  it("rejects expanded-year calendar dates when preparing profile metadata", () => {
    expect(parseDateInputValue("202607-01-01")).toBeNull()
  })

  it("clears stale global tags before reloading them on modal open", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return {
            success: true,
            tags: [
              { id: "tag-work", name: "Work", createdAt: 1, updatedAt: 1 },
            ],
          }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )

    await openModal()

    const optionalSaveFieldsTrigger = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.optionalProfileFields.title",
    })
    if (optionalSaveFieldsTrigger.getAttribute("aria-expanded") === "false")
      await user.click(optionalSaveFieldsTrigger)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    expect(await screen.findByText("Work")).toBeInTheDocument()
    await user.keyboard("{Escape}")

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.close",
      }),
    )

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return { success: false, error: "Tags unavailable" }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )

    await act(async () => {
      dispatchOpenApiCheckModal({
        sourceText: "",
        pageUrl: "https://example.com/next",
        trigger: "contextMenu",
      })
    })

    await expandOptionalSaveFields(user)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )

    await waitFor(() => {
      expect(screen.queryByText("Work")).toBeNull()
    })
  })

  it("adds created tags to the modal tag picker and selection", async () => {
    const user = userEvent.setup()

    await openModal()

    await expandOptionalSaveFields(user)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "Created",
    )
    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.CreateTag, {
        name: "Created",
      })
    })
    expect(
      await screen.findByRole("button", {
        name: "ui:tagPicker.selectedCount",
      }),
    ).toBeInTheDocument()
  })

  it("shows the local create-tag fallback when the background response has no error", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return { success: true, tags: [] }
        }
        if (type === WebAiApiCheckMessageTypes.CreateTag) {
          return { success: false }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )

    await openModal()

    await expandOptionalSaveFields(user)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "Created",
    )
    await user.click(
      await screen.findByRole("button", {
        name: "ui:tagPicker.create",
      }),
    )

    expect(
      await screen.findByRole("alert", {
        name: "",
      }),
    ).toHaveTextContent("common:feedback.operationFailed")
  })

  it("renames global tags in the modal tag picker", async () => {
    const user = userEvent.setup()

    await openModal()

    await expandOptionalSaveFields(user)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    await user.type(
      await screen.findByPlaceholderText("ui:tagPicker.searchPlaceholder"),
      "Work",
    )
    await user.click(await screen.findByLabelText("ui:tagPicker.rename"))
    const renameInput = (await screen.findAllByDisplayValue("Work")).find(
      (input) =>
        input.getAttribute("placeholder") !== "ui:tagPicker.searchPlaceholder",
    ) as HTMLInputElement
    await user.clear(renameInput)
    await user.type(renameInput, "Renamed")
    await user.click(await screen.findByLabelText("common:actions.save"))

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.RenameTag, {
        tagId: "tag-work",
        name: "Renamed",
      })
    })
    await user.click(
      await screen.findByRole("button", { name: "common:actions.clear" }),
    )
    expect(await screen.findByText("Renamed")).toBeInTheDocument()
  })

  it("shows the local rename-tag fallback when the background response has no error", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return {
            success: true,
            tags: [
              { id: "tag-work", name: "Work", createdAt: 1, updatedAt: 1 },
            ],
          }
        }
        if (type === WebAiApiCheckMessageTypes.RenameTag) {
          return { success: false }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )

    await openModal()

    await expandOptionalSaveFields(user)
    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    await user.click(await screen.findByLabelText("ui:tagPicker.rename"))
    const renameInput = await screen.findByDisplayValue("Work")
    await user.clear(renameInput)
    await user.type(renameInput, "Renamed")
    await user.click(await screen.findByLabelText("common:actions.save"))

    expect(
      await screen.findByRole("alert", {
        name: "",
      }),
    ).toHaveTextContent("common:feedback.operationFailed")
  })

  it("omits an invalid profile expiration date when saving metadata", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.ListTags) {
          return { success: true, tags: [] }
        }
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-1",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: "https://proxy.example.com/api",
          }
        }
        return { success: false }
      },
    )

    await openModal()

    await user.click(
      await screen.findByPlaceholderText("https://example.com/api"),
    )
    await user.paste("https://proxy.example.com/api")
    await user.click(await screen.findByPlaceholderText("sk-..."))
    await user.paste("sk-test-secret-fixture")
    await expandOptionalSaveFields(user)
    fireEvent.change(
      await screen.findByLabelText("webAiApiCheck:modal.fields.expiresAt"),
      { target: { value: "2026-02-31" } },
    )

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })
    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })
    await user.click(saveButton)

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.SaveProfile, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-secret-fixture",
        pageUrl: "https://example.com",
        sourceUrl: "https://example.com",
      })
    })
  })

  it("lets users collapse optional save fields without losing entered metadata", async () => {
    const user = userEvent.setup()

    await openModal()

    const optionalSaveFieldsTrigger = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.optionalProfileFields.title",
    })
    if (optionalSaveFieldsTrigger.getAttribute("aria-expanded") === "false")
      await user.click(optionalSaveFieldsTrigger)

    await user.click(
      await screen.findByRole("button", {
        name: "webAiApiCheck:modal.placeholders.tags",
      }),
    )
    await user.click(await screen.findByText("Work"))

    fireEvent.change(
      await screen.findByLabelText("webAiApiCheck:modal.fields.expiresAt"),
      { target: { value: "2026-10-31" } },
    )

    await user.click(
      await screen.findByPlaceholderText(
        "webAiApiCheck:modal.placeholders.notes",
      ),
    )
    await user.paste("Shared by Alice")

    expect(
      screen.getByText("webAiApiCheck:modal.optionalProfileFields.hasInput"),
    ).toBeInTheDocument()

    await user.click(optionalSaveFieldsTrigger)

    expect(
      screen.queryByPlaceholderText("webAiApiCheck:modal.placeholders.notes"),
    ).toBeNull()
    expect(optionalSaveFieldsTrigger).toHaveAttribute("aria-expanded", "false")

    await user.click(optionalSaveFieldsTrigger)

    expect(await screen.findByText("Work")).toBeInTheDocument()
    expect(
      await screen.findByLabelText("webAiApiCheck:modal.fields.expiresAt"),
    ).toHaveValue("2026-10-31")
    expect(
      await screen.findByPlaceholderText(
        "webAiApiCheck:modal.placeholders.notes",
      ),
    ).toHaveValue("Shared by Alice")
  })

  it.each([false, true])(
    "shows a quick-open button after saving to profiles (metadata incomplete %s)",
    async (metadataIncomplete) => {
      const user = userEvent.setup()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
        async (type: any, message: any) => {
          if (type === WebAiApiCheckMessageTypes.FetchModels) {
            return { success: true, modelIds: [] }
          }
          if (type === WebAiApiCheckMessageTypes.SaveProfile) {
            return {
              success: true,
              profileId: "p-1",
              unappliedFields: metadataIncomplete ? ["notes" as const] : [],
              name: "proxy.example.com",
              apiType: message.apiType,
              baseUrl: "https://proxy.example.com/api",
            }
          }
          return { success: false }
        },
      )
      vi.mocked(sendRuntimeMessage).mockResolvedValue({ success: true })

      await openModal()

      const baseUrlInput = await screen.findByPlaceholderText(
        "https://example.com/api",
      )
      const apiKeyInput = await screen.findByPlaceholderText("sk-...")

      await user.click(baseUrlInput)
      await user.paste("https://proxy.example.com/api")
      await user.click(apiKeyInput)
      await user.paste("sk-test-secret-fixture")

      const saveButton = await screen.findByRole("button", {
        name: "webAiApiCheck:modal.actions.saveToProfiles",
      })

      await waitFor(() => {
        expect(saveButton).not.toBeDisabled()
      })

      await user.click(saveButton)

      if (metadataIncomplete) {
        expect(
          await screen.findByText(
            "webAiApiCheck:modal.messages.existingProfileDetails",
          ),
        ).toBeVisible()
        expect(toast.success).not.toHaveBeenCalled()
        expect(toast.info).not.toHaveBeenCalled()
      } else {
        await waitFor(() => expect(toast.success).toHaveBeenCalled())
        const toastRenderer = (toast.success as any).mock.calls[0]?.[0]
        renderRtl(toastRenderer({ id: "toast-1" }))
      }
      await user.click(
        screen.getByRole("button", {
          name: "webAiApiCheck:modal.actions.openApiProfiles",
        }),
      )

      expect(sendRuntimeMessage).toHaveBeenCalledWith({
        action: RuntimeActionIds.OpenSettingsApiCredentialProfiles,
      })
      if (!metadataIncomplete)
        expect(toast.dismiss).toHaveBeenCalledWith("toast-1")
    },
  )

  it("still dismisses the success toast when opening profiles from the toast fails", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-1",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: "https://proxy.example.com/api",
          }
        }
        return { success: false }
      },
    )
    vi.mocked(sendRuntimeMessage).mockRejectedValue(
      new Error("settings page failed"),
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

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(saveButton)

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalled()
    })

    const toastRenderer = (toast.success as any).mock.calls[0]?.[0]
    expect(toastRenderer).toEqual(expect.any(Function))

    const toastInstance = { id: "toast-open-settings-fail" } as any
    const { container: toastContainer } = renderRtl(
      toastRenderer(toastInstance),
    )

    await user.click(
      within(toastContainer).getByRole("button", {
        name: "webAiApiCheck:modal.actions.openApiProfiles",
      }),
    )

    await act(async () => {
      await Promise.resolve()
    })

    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.OpenSettingsApiCredentialProfiles,
    })
    expect(toast.dismiss).toHaveBeenCalledWith("toast-open-settings-fail")
  })

  it("falls back to the local save-profile error when the background call throws", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          throw new Error("save exploded")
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

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(saveButton)

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "webAiApiCheck:modal.errors.saveToProfilesFailed",
      )
    })
  })

  it("allows saving credentials while tests are running", async () => {
    const user = userEvent.setup()

    let resolveModelsProbe: ((value: any) => void) | null = null

    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }

        if (
          type === WebAiApiCheckMessageTypes.RunProbe &&
          message.probeId === "models"
        ) {
          return await new Promise<any>((resolve) => {
            resolveModelsProbe = resolve
          })
        }

        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "pass",
              latencyMs: 1,
              summary: "OK",
            },
          }
        }

        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return {
            success: true,
            profileId: "p-1",
            name: "proxy.example.com",
            apiType: message.apiType,
            baseUrl: message.baseUrl,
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

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    )

    await waitFor(() => {
      expect(typeof resolveModelsProbe).toBe("function")
      expect(saveButton).not.toBeDisabled()
    })

    const resolveProbe = resolveModelsProbe as ((value: any) => void) | null
    if (!resolveProbe) {
      throw new Error("Expected models probe resolver to be available")
    }

    resolveProbe({
      success: true,
      result: {
        id: "models",
        status: "pass",
        latencyMs: 1,
        summary: "OK",
      },
    })

    await user.click(saveButton)

    await waitFor(() => {
      expectTypedApiCheckMessage(WebAiApiCheckMessageTypes.SaveProfile, {
        apiType: "openai-compatible",
        baseUrl: "https://proxy.example.com/api",
        apiKey: "sk-test-secret-fixture",
        pageUrl: "https://example.com",
        sourceUrl: "https://example.com",
      })
    })
  })

  it("retranslates local probe failures without running verification again", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-test-model"] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return { success: false }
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

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    )
    expect(
      await within(getVerificationHeader(probeCard)).findByText(
        "webAiApiCheck:modal.errors.runProbeFailed",
      ),
    ).toBeInTheDocument()
    await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.test",
    })
    const runCount = getApiCheckMessageCalls(
      WebAiApiCheckMessageTypes.RunProbe,
    ).length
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
        within(getVerificationHeader(probeCard)).getByText(
          testI18n.t("webAiApiCheck:modal.errors.runProbeFailed"),
        ),
      ).toBeVisible()
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
      ).toHaveLength(runCount)
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-test-model")
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "webAiApiCheck")
    }
  })

  it("retranslates missing credentials without fetching models", async () => {
    const user = userEvent.setup()

    await openModal()

    await user.click(screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId))
    await user.click(
      screen.getByRole("button", {
        name: "webAiApiCheck:modal.actions.fetchModels",
      }),
    )

    expect(
      await screen.findByText("webAiApiCheck:modal.errors.missingBaseUrlOrKey"),
    ).toBeInTheDocument()
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
    ).toHaveLength(0)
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
          testI18n.t("webAiApiCheck:modal.errors.missingBaseUrlOrKey"),
        ),
      ).toBeVisible()
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
      ).toHaveLength(0)
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "webAiApiCheck")
    }
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      expect.objectContaining({
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
        diagnostics: expect.objectContaining({
          context: {
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
            apiType: "openai-compatible",
          },
          outcome: {
            modelCount: 0,
          },
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
            stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Validation,
            reason: PRODUCT_ANALYTICS_FAILURE_REASONS.MissingCredentials,
          },
        }),
      }),
    )
  })

  it("shows validation error instead of running a probe without credentials", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    act(() =>
      dispatchOpenApiCheckModal({
        sourceText: "",
        pageUrl: "https://example.com",
        trigger: "contextMenu",
      }),
    )
    await act(async () => result.current.actions.runProbe("text-generation"))
    expect(result.current.view.validationError).toBe(
      "webAiApiCheck:modal.errors.missingBaseUrlOrKey",
    )
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(0)
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      expect.objectContaining({
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
        insights: expect.objectContaining({
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          apiType: "openai-compatible",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
        }),
      }),
    )
  })

  it("shows validation error instead of running a model-required probe without a model", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        return { success: false }
      },
    )

    await openModal()

    const baseUrlInput = await screen.findByLabelText(
      "webAiApiCheck:modal.fields.baseUrl",
    )
    const apiKeyInput = screen.getByLabelText(
      "webAiApiCheck:modal.fields.apiKey",
    )
    await pasteIntoField(user, baseUrlInput, "https://proxy.example.com/api")
    await pasteIntoField(user, apiKeyInput, "sk-test-missing-model-fixture")
    const modeSelect = screen.getByRole("combobox", {
      name: "aiApiVerification:verifyDialog.meta.mode",
    })
    await user.click(modeSelect)
    await user.click(
      screen.getByRole("option", {
        name: "aiApiVerification:verifyDialog.modes.nonStreaming",
      }),
    )

    const probeCard = await screen.findByTestId(
      getWebAiApiCheckProbeTestId("text-generation"),
    )

    await user.click(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.actions.runOne",
      }),
    )

    const missingModel = "aiApiVerification:verifyDialog.requiresModelId"
    const header = getVerificationHeader(probeCard)
    expect(await within(header).findByText(missingModel)).toBeInTheDocument()
    // The modal must also show a visible warning outside the probe result.
    const warning = screen
      .getAllByText(missingModel)
      .find((node) => !header.contains(node) && !isInaccessible(node))
    expect(warning).toBeVisible()
    expect(
      getApiCheckMessageCalls(WebAiApiCheckMessageTypes.RunProbe),
    ).toHaveLength(0)
    expect(
      within(probeCard).getByRole("button", {
        name: "aiApiVerification:verifyDialog.probes.text-generation",
      }),
    ).toHaveAccessibleDescription(
      /aiApiVerification:verifyDialog.modes.nonStreaming/,
    )
  })

  it("skips model-required probes during run-all until a model is selected", async () => {
    const user = userEvent.setup()
    const runProbeMessages: Array<Record<string, unknown>> = []
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          runProbeMessages.push(message)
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

    await openModal()

    const baseUrlInput = await screen.findByLabelText(
      "webAiApiCheck:modal.fields.baseUrl",
    )
    const apiKeyInput = screen.getByLabelText(
      "webAiApiCheck:modal.fields.apiKey",
    )
    await pasteIntoField(user, baseUrlInput, "https://proxy.example.com/api")
    await pasteIntoField(
      user,
      apiKeyInput,
      "sk-test-run-all-missing-model-fixture",
    )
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
      await screen.findByText("webAiApiCheck:modal.actions.test"),
    )

    await waitFor(() => {
      expect(runProbeMessages).toEqual([
        expect.objectContaining({ probeId: "models" }),
      ])
    })
    await waitFor(() => {
      expect(
        screen.getAllByText("aiApiVerification:verifyDialog.requiresModelId")
          .length,
      ).toBeGreaterThanOrEqual(4)
    })
    expect(
      within(
        screen.getByTestId(getWebAiApiCheckProbeTestId("text-generation")),
      ).getByRole("button", {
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
  }, 30_000)

  it("retranslates local model discovery errors without fetching or clearing credentials", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: false }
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

    fireEvent.click(
      await screen.findByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
    )
    expect(
      await screen.findByText("webAiApiCheck:modal.errors.fetchModelsFailed"),
    ).toBeInTheDocument()
    const fetchCount = getApiCheckMessageCalls(
      WebAiApiCheckMessageTypes.FetchModels,
    ).length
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
          testI18n.t("webAiApiCheck:modal.errors.fetchModelsFailed"),
        ),
      ).toBeVisible()
      expect(
        getApiCheckMessageCalls(WebAiApiCheckMessageTypes.FetchModels),
      ).toHaveLength(fetchCount)
      expect(baseUrlInput).toHaveValue("https://proxy.example.com/api")
      expect(apiKeyInput).toHaveValue("sk-test-secret-fixture")
    } finally {
      await act(async () => {
        await testI18n.changeLanguage("en")
      })
      testI18n.removeResourceBundle("zh-CN", "webAiApiCheck")
    }
  })

  it("shows a local fetch-models error when the background request rejects", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          throw new Error("runtime unavailable")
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

    fireEvent.click(
      await screen.findByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
    )
    expect(
      await screen.findByText("webAiApiCheck:modal.errors.fetchModelsFailed"),
    ).toBeInTheDocument()
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      }),
    )
  })

  it("uses background validation category for model fetch analytics", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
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

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
          diagnostics: expect.objectContaining({
            context: {
              sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Auto,
              apiType: "openai-compatible",
            },
            outcome: {
              modelCount: 0,
            },
            failure: {
              category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Validation,
              stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
              reason: PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
            },
          }),
        }),
      )
    })
  })

  it("classifies sanitized background model-fetch messages locally", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return {
            success: false,
            error: "Session expired for sanitized account",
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

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        expect.objectContaining({
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
          diagnostics: expect.objectContaining({
            context: {
              sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Auto,
              apiType: "openai-compatible",
            },
            outcome: {
              modelCount: 0,
            },
            failure: {
              category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Auth,
              stage: PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
              reason: PRODUCT_ANALYTICS_FAILURE_REASONS.SessionExpired,
            },
          }),
        }),
      )
    })
    expectAnalyticsCallsToExcludeSensitiveValues([
      "Session expired for sanitized account",
      "sk-test-secret-fixture",
      "https://proxy.example.com/api",
    ])
  })

  it("falls back to local save-profile error when background returns no message", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: [] }
        }
        if (type === WebAiApiCheckMessageTypes.SaveProfile) {
          return { success: false }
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

    const saveButton = await screen.findByRole("button", {
      name: "webAiApiCheck:modal.actions.saveToProfiles",
    })

    await waitFor(() => {
      expect(saveButton).not.toBeDisabled()
    })

    await user.click(saveButton)

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "webAiApiCheck:modal.errors.saveToProfilesFailed",
      )
    })
  })

  it("dispatches a completed close event after a probe result succeeds", async () => {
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
              status: "pass",
              latencyMs: 5,
              summary: "Probe OK",
            },
          }
        }
        return { success: false }
      },
    )

    const closedDetailPromise = new Promise<any>((resolve) => {
      window.addEventListener(
        API_CHECK_MODAL_CLOSED_EVENT,
        (event) => resolve((event as CustomEvent).detail),
        { once: true },
      )
    })

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")
    await waitFor(() => {
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-test-model")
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

    await user.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )

    await expect(closedDetailPromise).resolves.toEqual({
      pageUrl: "https://example.com",
      trigger: "contextMenu",
      reason: API_CHECK_MODAL_CLOSE_REASONS.Completed,
    })
  })

  it("dispatches a completed close event after model fetch succeeds", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["gpt-4o-mini"] }
        }
        return { success: false }
      },
    )

    const closedDetailPromise = new Promise<any>((resolve) => {
      window.addEventListener(
        API_CHECK_MODAL_CLOSED_EVENT,
        (event) => resolve((event as CustomEvent).detail),
        { once: true },
      )
    })

    await openModal()

    const baseUrlInput = await screen.findByPlaceholderText(
      "https://example.com/api",
    )
    const apiKeyInput = await screen.findByPlaceholderText("sk-...")

    await user.click(baseUrlInput)
    await user.paste("https://proxy.example.com/api")
    await user.click(apiKeyInput)
    await user.paste("sk-test-secret-fixture")

    await waitFor(() => {
      expect(
        screen.getByTestId(WEB_AI_API_CHECK_TEST_IDS.modelId),
      ).toHaveTextContent("gpt-4o-mini")
    })

    await user.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )

    await expect(closedDetailPromise).resolves.toEqual({
      pageUrl: "https://example.com",
      trigger: "contextMenu",
      reason: API_CHECK_MODAL_CLOSE_REASONS.Completed,
    })
  })

  it("renders embedding probe and executes embedding verification for embedding models", async () => {
    const user = userEvent.setup()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
      async (type: any, message: any) => {
        if (type === WebAiApiCheckMessageTypes.FetchModels) {
          return { success: true, modelIds: ["text-embedding-3-small"] }
        }
        if (type === WebAiApiCheckMessageTypes.RunProbe) {
          return {
            success: true,
            result: {
              id: message.probeId,
              status: "pass",
              latencyMs: 15,
              summary: "Embedding succeeded",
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
    await waitForSelectedModelId("text-embedding-3-small")

    expect(
      await screen.findByTestId(getWebAiApiCheckProbeTestId("embedding")),
    ).toBeInTheDocument()
    expect(
      screen.queryByTestId(getWebAiApiCheckProbeTestId("text-generation")),
    ).not.toBeInTheDocument()

    expect(
      screen.queryByRole("combobox", {
        name: "aiApiVerification:verifyDialog.meta.mode",
      }),
    ).not.toBeInTheDocument()
  })
})
