import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { beforeEach, expect, it, vi } from "vitest"

import { Modal } from "~/components/ui"
import { ModelsProbeResult } from "~/features/Verification/api/ModelsProbeResult"
import { VerificationModelContext } from "~/features/Verification/api/VerificationModelContext"
import { VerificationSelectionContext } from "~/features/Verification/api/VerificationSelectionContext"
import en from "~/locales/en/aiApiVerification.json"
import { modelMetadataService } from "~/services/models/modelMetadata"
import { REQUEST_TIMEOUT_SUMMARY_KEY } from "~/services/verification/aiApiVerification/types"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

it("guides unauthorized-client model-list failures to client simulation", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  renderWithProviders(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 15,
          summary: "UNAUTHENTICATED",
          summaryKey: "verifyDialog.summaries.unauthorized",
          input: { apiType: "openai-compatible" },
          output: {
            inferredHttpStatus: 401,
            failureKind: "upstream",
            upstreamCode: "unauthorized_client_error",
          },
        }}
      />
    </I18nextProvider>,
  )

  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent(
    "The site rejected the current client identity for model listing.",
  )
  expect(alert).toHaveTextContent(
    "Change the Client simulation profile in the configuration panel (Codex CLI, Claude Code, or Gemini CLI), then retry.",
  )
  expect(alert).not.toHaveTextContent("Authentication failed (401)")
  expect(alert).not.toHaveTextContent("Check the API key or API type")
  expect(alert).not.toHaveTextContent("UNAUTHENTICATED")
})

it("offers authentication recovery when client simulation is unavailable", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  renderWithProviders(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        canSwitchClientSimulation={false}
        result={{
          id: "models",
          status: "fail",
          latencyMs: 1,
          summary: "UNAUTHENTICATED",
          output: {
            inferredHttpStatus: 401,
            failureKind: "upstream",
            upstreamCode: "unauthorized_client_error",
          },
        }}
      />
    </I18nextProvider>,
  )
  const alert = await screen.findByRole("alert")
  expect(alert).toHaveTextContent(
    "The site rejected the current client identity for model listing.",
  )
  expect(alert).toHaveTextContent("Check the API key or API type")
  expect(alert).not.toHaveTextContent("Change the Client simulation profile")
})

it("renders the current model as a closed selected row and available models as outline actions", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider
        value={{ modelId: "current-model", onModelChange: vi.fn() }}
      >
        <ModelsProbeResult
          result={{
            id: "models",
            status: "pass",
            latencyMs: 15,
            summary: "Fetched 2 models",
            output: {
              modelCount: 2,
              suggestedModelId: "current-model",
              modelIdsPreview: ["current-model", "available-model"],
              models: [{ id: "current-model" }, { id: "available-model" }],
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  const selectedRow = screen.getByLabelText("Current").closest("article")
  expect(selectedRow).toHaveAttribute("data-selected", "true")
  expect(selectedRow).toHaveClass(
    "rounded-lg",
    "ring-inset",
    "ring-primary-soft-border",
  )
  expect(selectedRow).not.toHaveClass("border-l-2")
  const currentStatus = screen.getByLabelText("Current")
  expect(currentStatus).not.toHaveClass("rounded-full")
  expect(currentStatus).not.toHaveClass("bg-primary-soft")
  expect(currentStatus.tagName).not.toBe("BUTTON")
  await user.click(selectedRow!.querySelector("button[aria-controls]")!)
  expect(selectedRow).toHaveAttribute("data-expanded", "true")
  expect(selectedRow).toHaveAttribute("data-selected", "true")
  await user.click(selectedRow!.querySelector("button[aria-controls]")!)
  expect(selectedRow).not.toHaveAttribute("data-expanded")

  const availableRow = screen
    .getByRole("button", { name: "Use for testing" })
    .closest("article")
  expect(availableRow).not.toHaveAttribute("data-selected")
  expect(
    screen.getByRole("button", { name: "Use for testing" }),
  ).toHaveAttribute("data-variant", "outline")
})

beforeEach(() => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
  })
})

it("clears a model filter before closing verification on the next Escape", async () => {
  const user = userEvent.setup()
  const onClose = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  renderWithProviders(
    <I18nextProvider i18n={i18n}>
      <Modal isOpen onClose={onClose} title="Verification">
        <ModelsProbeResult
          result={{
            id: "models",
            status: "pass",
            latencyMs: 15,
            summary: "Fetched 2 models",
            output: { modelCount: 2, models: [{ id: "one" }, { id: "two" }] },
          }}
        />
      </Modal>
    </I18nextProvider>,
  )
  const search = await screen.findByRole("textbox", {
    name: "Search model ID or vendor",
  })
  await user.type(search, "one")
  await user.keyboard("{Escape}")
  expect(onClose).not.toHaveBeenCalled()
  expect(search).toHaveValue("")
  expect(search).toHaveFocus()
  await user.keyboard("{Escape}")
  expect(onClose).toHaveBeenCalledOnce()
})

it("searches the complete live list and selects a model for subsequent tests", async () => {
  const user = userEvent.setup()
  const onModelChange = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider
        value={{ modelId: "old-model", onModelChange }}
      >
        <ModelsProbeResult
          result={{
            id: "models",
            status: "pass",
            latencyMs: 15,
            summary: "Fetched 2 models",
            input: {
              apiType: "openai-compatible",
              baseUrl: "https://example.com/v1",
            },
            output: {
              modelCount: 2,
              suggestedModelId: "second-model",
              modelIdsPreview: ["first-model", "second-model"],
              models: [{ id: "first-model" }, { id: "second-model" }],
              resolvedBaseUrl: "https://example.com/v1",
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  expect(screen.getByText("2", { selector: "strong" })).toBeVisible()
  expect(screen.getByText("old-model", { exact: false })).toBeVisible()
  await user.type(
    screen.getByRole("textbox", { name: "Search model ID or vendor" }),
    "second",
  )
  expect(screen.queryByText("first-model")).not.toBeInTheDocument()
  await user.keyboard("{Escape}")
  expect(screen.getByText("first-model")).toBeVisible()
  await user.type(
    screen.getByRole("textbox", { name: "Search model ID or vendor" }),
    "second",
  )
  await user.click(screen.getByRole("button", { name: "Use for testing" }))
  expect(onModelChange).toHaveBeenCalledWith("second-model")
})

it("selects the suggested model, switches groupings, and copies an individual row", async () => {
  const user = userEvent.setup()
  const onModelChange = vi.fn()
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  })
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider value={{ modelId: "", onModelChange }}>
        <ModelsProbeResult
          result={{
            id: "models",
            status: "pass",
            latencyMs: 15,
            summary: "Fetched 2 models",
            output: {
              modelCount: 2,
              suggestedModelId: "gpt-4.1-mini",
              modelIdsPreview: ["gpt-4.1-mini", "dall-e-3"],
              models: [
                { id: "custom-model" },
                { id: "gpt-4.1-mini", ownedBy: "openai" },
                { id: "dall-e-3", ownedBy: "adobe" },
              ],
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  await user.click(
    screen.getAllByRole("button", { name: "Use for testing" })[0]!,
  )
  expect(onModelChange).toHaveBeenCalledWith("gpt-4.1-mini")
  await user.click(screen.getByRole("button", { name: "Vendor" }))
  expect(
    screen
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-expanded")).length,
  ).toBeGreaterThan(1)
  expect(screen.getByText("Other")).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Order" }))
  expect(screen.getByRole("button", { name: "Order" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await user.click(screen.getByRole("button", { name: "Copy gpt-4.1-mini" }))
  expect(writeText).toHaveBeenCalledWith("gpt-4.1-mini")
  expect(screen.getByText("Copied 1 model ID.")).toBeVisible()
})

it("copies the full list and reports clipboard failures", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const writeText = vi.fn().mockResolvedValue(undefined)
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  })
  const { rerender } = render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 2 models",
          output: {
            modelCount: 2,
            suggestedModelId: null,
            modelIdsPreview: ["first", "second"],
            models: [{ id: "first" }, { id: "second" }],
          },
        }}
      />
    </I18nextProvider>,
  )

  await user.click(screen.getByRole("button", { name: "Copy all (2)" }))
  expect(writeText).toHaveBeenCalledWith("first\nsecond")
  expect(screen.getByText("Copied 2 model IDs.")).toBeVisible()

  writeText.mockRejectedValueOnce(new Error("clipboard unavailable"))
  await user.click(screen.getByRole("button", { name: "Copy all (2)" }))
  expect(screen.getByText("Could not copy model IDs.")).toBeVisible()

  rerender(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 2 models",
          output: {
            modelCount: 2,
            suggestedModelId: null,
            modelIdsPreview: ["first", "second"],
            models: [{ id: "first" }, { id: "second" }],
          },
        }}
      />
    </I18nextProvider>,
  )
})

it.each([false, true])(
  "locates the selected model after clearing filters and expanding its group (truncated: %s)",
  async (truncated) => {
    const user = userEvent.setup()
    const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
    const scrollIntoView = vi.fn()
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
      configurable: true,
      value: scrollIntoView,
    })
    render(
      <I18nextProvider i18n={i18n}>
        <VerificationModelContext.Provider
          value={{ modelId: "target-embed", onModelChange: vi.fn() }}
        >
          <ModelsProbeResult
            result={{
              id: "models",
              status: "pass",
              latencyMs: 15,
              summary: "Fetched 2 models",
              output: {
                modelCount: 2,
                suggestedModelId: null,
                modelIdsPreview: ["target-embed", "chat-model"],
                pagination: { pagesFetched: 1, truncated },
                models: [{ id: "target-embed" }, { id: "chat-model" }],
              },
            }}
          />
        </VerificationModelContext.Provider>
      </I18nextProvider>,
    )
    await user.type(
      screen.getByRole("textbox", { name: "Search model ID or vendor" }),
      "missing",
    )
    await user.click(screen.getByRole("button", { name: "Locate" }))
    expect(screen.getByText("target-embed")).toBeVisible()
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" })
    delete (HTMLElement.prototype as { scrollIntoView?: unknown })
      .scrollIntoView
  },
)

it("shows more models from a large group in pages", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const models = [
    ...Array.from({ length: 51 }, (_, index) => ({ id: `chat-${index}` })),
    { id: "dall-e-3" },
  ]
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: `Fetched ${models.length} models`,
          output: {
            modelCount: models.length,
            suggestedModelId: null,
            modelIdsPreview: models.map(({ id }) => id),
            models,
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.queryByText("chat-50")).not.toBeInTheDocument()
  await user.click(
    screen.getByRole("button", { name: "Show next 45 models in Text" }),
  )
  expect(screen.getByText("chat-49")).toBeVisible()
  const group = screen
    .getAllByRole("button")
    .find(
      (button) =>
        button.hasAttribute("aria-expanded") &&
        button.textContent?.includes("Text"),
    )!
  await user.click(group)
  expect(group).toHaveAttribute("aria-expanded", "false")
  await user.click(group)
  expect(group).toHaveAttribute("aria-expanded", "true")
})

it("uses singular copy for one copied ID and one hidden model", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  expect(
    i18n.t("modelsResult.copied", {
      ns: "aiApiVerification",
      count: 1,
    }),
  ).toBe("Copied 1 model ID.")
  expect(
    i18n.t("modelsResult.showMoreGroup", {
      ns: "aiApiVerification",
      count: 1,
      group: "Text",
    }),
  ).toBe("Show next 1 model in Text")
  expect(
    i18n.t("modelsResult.partialError", {
      ns: "aiApiVerification",
      count: 1,
      failedPage: 2,
    }),
  ).toBe("Loaded 1 page. Page 2 failed, so remaining models are unavailable.")
  expect(
    i18n.t("modelsResult.invalidItems", {
      ns: "aiApiVerification",
      count: 1,
    }),
  ).toBe("Skipped 1 invalid entry.")
})

it("does not change the selected model while another probe holds the run lock", async () => {
  const user = userEvent.setup()
  const onModelChange = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider
        value={{ modelId: "current-model", onModelChange, disabled: true }}
      >
        <ModelsProbeResult
          result={{
            id: "models",
            status: "pass",
            latencyMs: 15,
            summary: "Fetched 1 model",
            output: {
              modelCount: 1,
              suggestedModelId: "suggested-model",
              modelIdsPreview: ["available-model"],
              models: [{ id: "available-model" }],
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  await user.click(screen.getByRole("button", { name: "Use for testing" }))
  expect(onModelChange).not.toHaveBeenCalled()
  expect(screen.queryByText(/Selected available-model/)).not.toBeInTheDocument()
})

it("keeps group headings visible, exposes settings recovery, and omits redundant single-modality controls", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const openSettings = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider
        value={{ modelId: "gpt-4.1-mini", onModelChange: vi.fn() }}
      >
        <VerificationSelectionContext.Provider
          value={{
            selectedId: "models",
            isWide: true,
            availableHeight: 700,
            openSettings,
            select: vi.fn(),
            register: vi.fn(),
          }}
        >
          <ModelsProbeResult
            result={{
              id: "models",
              status: "pass",
              latencyMs: 15,
              summary: "Fetched 3 models",
              output: {
                modelCount: 3,
                suggestedModelId: "gpt-4.1-mini",
                modelIdsPreview: [
                  "gpt-4.1-mini",
                  "dall-e-3",
                  "text-embedding-3-small",
                ],
                models: [
                  { id: "gpt-4.1-mini", ownedBy: "openai" },
                  { id: "dall-e-3", ownedBy: "openai" },
                  { id: "text-embedding-3-small", ownedBy: "openai" },
                ],
              },
            }}
          />
        </VerificationSelectionContext.Provider>
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  expect(screen.getByRole("button", { name: "Locate" })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Text/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Image/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Embedding/ })).toBeVisible()
  expect(screen.getByRole("button", { name: "Copy dall-e-3" })).toBeVisible()
  expect(
    screen.getByRole("button", { name: "Copy gpt-4.1-mini" }),
  ).toBeVisible()
  const textGroup = screen
    .getAllByRole("button")
    .find(
      (button) =>
        button.getAttribute("aria-expanded") === "true" &&
        button.textContent?.includes("Text"),
    )!
  await user.click(textGroup)
  expect(textGroup).toHaveAttribute("aria-expanded", "false")
})

it("lets users submit a manual model with Enter and shows localized HTTP recovery", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const onModelChange = vi.fn()
  const openSettings = vi.fn()
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider value={{ modelId: "", onModelChange }}>
        <VerificationSelectionContext.Provider
          value={{
            selectedId: "models",
            isWide: true,
            availableHeight: 700,
            openSettings,
            select: vi.fn(),
            register: vi.fn(),
          }}
        >
          <ModelsProbeResult
            result={{
              id: "models",
              status: "fail",
              latencyMs: 15,
              summary: "请求失败: 404",
              input: { apiType: "openai-compatible" },
              output: {
                modelCount: 0,
                suggestedModelId: null,
                modelIdsPreview: [],
                inferredHttpStatus: 404,
              },
            }}
          />
        </VerificationSelectionContext.Provider>
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  expect(screen.getByText(/model-list endpoint was not found/i)).toBeVisible()
  expect(screen.getByText(/\/v1\/models.*\/models/)).toBeVisible()
  expect(screen.queryByText("请求失败: 404")).not.toBeInTheDocument()
  await user.click(screen.getByRole("button", { name: "Open settings" }))
  expect(openSettings).toHaveBeenCalledOnce()
  await user.type(
    screen.getByRole("textbox", { name: "Enter model ID" }),
    "custom-model{Enter}",
  )
  expect(onModelChange).toHaveBeenCalledWith("custom-model")
})

it("shows a neutral stopped outcome without unsupported protocol recovery", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "unsupported",
          latencyMs: 0,
          summary: "Stopped",
          summaryKey: "verifyDialog.summaries.stopped",
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByRole("status")).toHaveTextContent("Stopped by user.")
  expect(
    screen.queryByText(/not supported for this API type/i),
  ).not.toBeInTheDocument()
  expect(
    screen.queryByRole("textbox", { name: "Enter model ID" }),
  ).not.toBeInTheDocument()
})

it("offers manual model entry for unsupported APIs", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "unsupported",
          latencyMs: 0,
          summary: "Unsupported API type",
          input: { apiType: "custom" },
        }}
      />
    </I18nextProvider>,
  )

  expect(
    screen.getByText(
      "Automatic model listing is not supported for this API type.",
    ),
  ).toBeVisible()
  expect(screen.getByRole("textbox", { name: "Enter model ID" })).toBeVisible()
})

it.each([
  [
    "unauthorized",
    "verifyDialog.summaries.unauthorized",
    /authentication failed/i,
  ],
  [
    "endpoint not found",
    "verifyDialog.summaries.endpointNotFound",
    /model-list endpoint was not found/i,
  ],
])(
  "uses legacy summary keys for %s failures",
  async (_name, summaryKey, message) => {
    const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
    render(
      <I18nextProvider i18n={i18n}>
        <ModelsProbeResult
          result={{
            id: "models",
            status: "fail",
            latencyMs: 15,
            summary: "Legacy verification result",
            summaryKey,
            output: {
              modelCount: 0,
              suggestedModelId: null,
              modelIdsPreview: [],
            },
          }}
        />
      </I18nextProvider>,
    )

    expect(screen.getByText(message)).toBeVisible()
  },
)

it("renders translated labels for each model grouping option", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 1 model",
          input: {
            apiType: "openai-compatible",
            baseUrl: "https://example.com/v1",
          },
          output: {
            modelCount: 1,
            suggestedModelId: "test-model",
            modelIdsPreview: ["test-model"],
            models: [{ id: "test-model" }],
            resolvedBaseUrl: "https://example.com/v1",
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByRole("button", { name: "Type" })).toBeVisible()
  expect(screen.getByRole("button", { name: "Vendor" })).toBeVisible()
  expect(screen.getByRole("button", { name: "Order" })).toBeVisible()
})

it("uses the singular historical model-count form", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })

  expect(
    i18n.t("modelsResult.historical", {
      ns: "aiApiVerification",
      count: 1,
      total: 1,
    }),
  ).toContain("1 model.")
})

it("offers direct model entry when the endpoint returns an empty list", async () => {
  const user = userEvent.setup()
  const onModelChange = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider value={{ modelId: "", onModelChange }}>
        <ModelsProbeResult
          result={{
            id: "models",
            status: "fail",
            latencyMs: 20,
            summary: "No models returned",
            output: {
              modelCount: 0,
              suggestedModelId: null,
              modelIdsPreview: [],
              failureKind: "empty",
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )
  await user.type(
    screen.getByRole("textbox", { name: "Enter model ID" }),
    "custom-model",
  )
  await user.click(screen.getByRole("button", { name: "Use model ID" }))
  expect(onModelChange).toHaveBeenCalledWith("custom-model")
  expect(
    screen.getByText("Selected custom-model as the current test model."),
  ).toHaveAttribute("aria-live", "polite")
})

it("preserves manually entered model IDs while selection is locked", async () => {
  const user = userEvent.setup()
  const onModelChange = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <VerificationModelContext.Provider
        value={{ modelId: "", onModelChange, disabled: true }}
      >
        <ModelsProbeResult
          result={{
            id: "models",
            status: "fail",
            latencyMs: 20,
            summary: "No models returned",
            output: {
              modelCount: 0,
              suggestedModelId: null,
              modelIdsPreview: [],
              failureKind: "empty",
            },
          }}
        />
      </VerificationModelContext.Provider>
    </I18nextProvider>,
  )

  const input = screen.getByRole("textbox", { name: "Enter model ID" })
  await user.type(input, "custom-model")
  await user.click(screen.getByRole("button", { name: "Use model ID" }))

  expect(input).toHaveValue("custom-model")
  expect(onModelChange).not.toHaveBeenCalled()
})

it("shows partial, truncated, and sanitized discovery metadata", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 20,
          summary: "Fetched 1 model",
          output: {
            modelCount: 1,
            suggestedModelId: "fixture-model",
            modelIdsPreview: ["fixture-model"],
            models: [{ id: "fixture-model" }],
            pagination: {
              pagesFetched: 2,
              truncated: true,
              partialError: true,
            },
            sanitization: { droppedInvalidCount: 3, deduplicatedCount: 2 },
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByText(/Loaded 2 pages/)).toBeVisible()
  expect(screen.getByText(/Skipped 3 invalid/)).toBeVisible()
  expect(screen.queryByText(/Skipped 0 invalid/)).not.toBeInTheDocument()
})

it("reports the failed page and keeps retry available for a partial list", async () => {
  const user = userEvent.setup()
  const onRetry = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        onRetry={onRetry}
        result={{
          id: "models",
          status: "pass",
          latencyMs: 20,
          summary: "Fetched 1 model",
          output: {
            modelCount: 1,
            suggestedModelId: "fixture-model",
            modelIdsPreview: ["fixture-model"],
            models: [{ id: "fixture-model" }],
            pagination: {
              pagesFetched: 2,
              truncated: false,
              partialError: true,
              failedPage: 3,
            },
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByText(/Page 3 failed/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Retry full list" }))
  expect(onRetry).toHaveBeenCalledOnce()
  expect(screen.getByText("fixture-model")).toBeVisible()
})

it("shows pagination failure recovery when the first page is empty", async () => {
  const user = userEvent.setup()
  const onRetry = vi.fn()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const scrollIntoView = vi.fn()
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: scrollIntoView,
  })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        onRetry={onRetry}
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Page 2 failed",
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            failureKind: "empty",
            pagination: {
              pagesFetched: 1,
              partialError: true,
              failedPage: 2,
              failureReason: "temporary upstream failure",
            },
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByText(/Page 2 failed/)).toBeVisible()
  expect(screen.getByText("temporary upstream failure")).toBeVisible()
  await user.click(screen.getByRole("button", { name: "View request details" }))
  expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" })
  expect(await screen.findByText(/partialError/)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Retry full list" }))
  expect(onRetry).toHaveBeenCalledOnce()
  delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView
})

it("uses failure-specific recovery guidance and keeps safe diagnostics", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Unauthorized (401): invalid key",
          summaryKey: "verifyDialog.summaries.unauthorized",
          input: {
            apiType: "openai-compatible",
            baseUrl: "https://example.test/v1",
          },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            inferredHttpStatus: 401,
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByText(/authentication failed/i)).toBeVisible()
  expect(
    screen.queryByRole("textbox", { name: "Enter model ID" }),
  ).not.toBeInTheDocument()
  await userEvent.click(screen.getByRole("button", { name: "Request details" }))
  expect(await screen.findByText(/inferredHttpStatus/)).toBeVisible()
})

it("keeps manual model recovery available for 404 but hides it for malformed responses", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const { rerender } = render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Not found",
          summaryKey: "verifyDialog.summaries.endpointNotFound",
          input: {
            apiType: "openai-compatible",
            baseUrl: "https://example.test/v1",
          },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            inferredHttpStatus: 404,
          },
        }}
      />
    </I18nextProvider>,
  )
  expect(screen.getByRole("textbox", { name: "Enter model ID" })).toBeVisible()

  rerender(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Not found",
          summaryKey: "verifyDialog.summaries.endpointNotFound",
          input: { apiType: "anthropic", baseUrl: "https://example.test" },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            inferredHttpStatus: 404,
          },
        }}
      />
    </I18nextProvider>,
  )
  expect(screen.getByRole("textbox", { name: "Enter model ID" })).toBeVisible()

  rerender(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Invalid response format",
          input: {
            apiType: "openai-compatible",
            baseUrl: "https://example.test/v1",
          },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
          },
        }}
      />
    </I18nextProvider>,
  )
  expect(
    screen.getByText(/could not be parsed as OpenAI-compatible/i),
  ).toBeVisible()
  expect(
    screen.queryByRole("textbox", { name: "Enter model ID" }),
  ).not.toBeInTheDocument()
})

it.each([
  {
    name: "timeout",
    summary: "Request timed out",
    summaryKey: REQUEST_TIMEOUT_SUMMARY_KEY,
    output: {},
    message: /model-list request timed out/i,
    recovery: /retry/i,
  },
  {
    name: "network failure",
    summary: "Failed to fetch",
    output: {},
    message: /could not reach the server/i,
    recovery: /check the network connection/i,
  },
  {
    name: "legacy forbidden listing with a network description",
    summary: "Failed to fetch model list",
    summaryKey: "verifyDialog.summaries.forbidden",
    output: {},
    message: /access to the model list was denied/i,
    recovery: /gateways disable model listing/i,
  },
  {
    name: "upstream failure",
    summary: "Internal Server Error (500)",
    output: { inferredHttpStatus: 500, failureKind: "upstream" },
    message: /could not return the model list/i,
    recovery: /retry/i,
    diagnostic: "Internal Server Error (500)",
  },
])("shows a specific diagnosis and recovery for $name", async (scenario) => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: scenario.summary,
          summaryKey: scenario.summaryKey,
          input: { apiType: "openai-compatible" },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            ...scenario.output,
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByRole("alert")).toHaveAttribute("data-verification-message")
  expect(screen.getByText(scenario.message)).toBeVisible()
  expect(screen.getByText(scenario.recovery)).toBeVisible()
  if (scenario.diagnostic) {
    expect(screen.getByText(scenario.diagnostic)).toBeVisible()
  }
  expect(
    screen.queryByText(/could not be parsed as OpenAI-compatible/i),
  ).not.toBeInTheDocument()
})

it("shows malformed-response guidance once when a non-auth HTTP summary exists", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary: "Invalid response format (HTTP 200)",
          input: { apiType: "openai-compatible" },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            inferredHttpStatus: 200,
            failureKind: "malformed",
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(
    screen.getByText("The response could not be parsed as OpenAI-compatible."),
  ).toBeVisible()
  expect(screen.queryByText(/invalid response format/i)).not.toBeInTheDocument()
  expect(
    screen.getByText(/check the base URL path and API type/i),
  ).toBeVisible()
})

it.each([
  [403, "Forbidden"],
  [404, "Not found"],
])("shows the HTTP %i summary only once", async (status, summary) => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "fail",
          latencyMs: 20,
          summary,
          summaryKey:
            status === 403
              ? "verifyDialog.summaries.forbidden"
              : "verifyDialog.summaries.endpointNotFound",
          input: { apiType: "openai-compatible" },
          output: {
            modelCount: 0,
            suggestedModelId: null,
            modelIdsPreview: [],
            inferredHttpStatus: status,
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getAllByText(summary)).toHaveLength(1)
})

it("keeps model IDs flexible at narrow widths while preserving touch targets", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 1 model",
          output: {
            modelCount: 1,
            suggestedModelId: "a-very-long-model-identifier-for-small-screens",
            modelIdsPreview: ["a-very-long-model-identifier-for-small-screens"],
            models: [{ id: "a-very-long-model-identifier-for-small-screens" }],
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(
    screen.getByText("a-very-long-model-identifier-for-small-screens"),
  ).toBeVisible()
  const copyButton = screen.getByRole("button", {
    name: "Copy a-very-long-model-identifier-for-small-screens",
  })
  expect(copyButton.className.split(" ")).toContain(
    "[@media(pointer:coarse)]:min-w-11",
  )
  expect(copyButton.className.split(" ")).not.toContain("min-w-11")
  expect(
    screen
      .getByText("a-very-long-model-identifier-for-small-screens")
      .closest("button")?.className,
  ).toContain("flex-1")
})

it("uses the same stable modality color for spectrum and legend", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 2 models",
          output: {
            modelCount: 2,
            suggestedModelId: "fixture-chat-1",
            modelIdsPreview: ["fixture-chat-1", "fixture-embed-1"],
            models: [{ id: "fixture-chat-1" }, { id: "fixture-embed-1" }],
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(
    screen.getByRole("button", { name: "Embedding" }).getAttribute("style"),
  ).toContain("var(--chart-3)")
  expect(
    screen
      .getByRole("button", { name: "Embedding 1" })
      .querySelector("span[aria-hidden='true']")
      ?.getAttribute("style"),
  ).toContain("var(--chart-3)")
})

it("uses Google supported methods when classifying a custom model ID", async () => {
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const user = userEvent.setup()
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 1 model",
          input: { apiType: "google" },
          output: {
            modelCount: 2,
            suggestedModelId: null,
            modelIdsPreview: ["custom-model", "chat-model"],
            models: [
              { id: "custom-model", supportedMethods: ["embedContent"] },
              { id: "chat-model" },
            ],
          },
        }}
      />
    </I18nextProvider>,
  )

  await user.click(screen.getByRole("button", { name: "Embedding 1" }))
  expect(screen.getByRole("button", { name: "Embedding 1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  const distribution = screen.getByLabelText("Model type distribution")
  await user.click(distribution.querySelector('button[aria-label="Text"]')!)
  expect(screen.getByRole("button", { name: "Text 1" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await user.click(screen.getByRole("button", { name: "All 2" }))
  expect(screen.getByRole("button", { name: "All 2" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
})

it("clears unmatched searches and presents every modality group", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })
  const models = [
    { id: "chat-model" },
    { id: "dall-e-3" },
    { id: "text-embedding-3-small" },
    { id: "bge-reranker-v2" },
    { id: "sora-1" },
    { id: "typesafe/jev-1.13.0" },
  ]
  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: `Fetched ${models.length} models`,
          output: {
            modelCount: models.length,
            suggestedModelId: null,
            modelIdsPreview: models.map(({ id }) => id),
            models,
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(screen.getByRole("heading", { name: /Text/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Image/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Embedding/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Rerank/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Video/ })).toBeVisible()
  expect(screen.getByRole("heading", { name: /Decision/ })).toBeVisible()

  await user.type(
    screen.getByRole("textbox", { name: "Search model ID or vendor" }),
    "not-present",
  )
  expect(screen.getByText("No models match not-present.")).toBeVisible()
  const clearButtons = screen.getAllByRole("button", { name: "Clear filters" })
  await user.click(clearButtons[clearButtons.length - 1]!)
  expect(screen.getByText("chat-model")).toBeVisible()

  await user.type(
    screen.getByRole("textbox", { name: "Search model ID or vendor" }),
    "chat",
  )
  await user.click(screen.getByRole("button", { name: "Clear filters" }))
  expect(screen.getByText("dall-e-3")).toBeVisible()
  await user.type(
    screen.getByRole("textbox", { name: "Search model ID or vendor" }),
    "not-present",
  )
  await user.click(screen.getByRole("button", { name: "Clear search" }))
  expect(screen.getByText("chat-model")).toBeVisible()
})

it("rebuilds the inventory after model metadata finishes loading", async () => {
  let finishInitialization!: () => void
  const initialize = vi
    .spyOn(modelMetadataService, "initialize")
    .mockReturnValue(
      new Promise<void>((resolve) => {
        finishInitialization = resolve
      }),
    )
  const resolveIdentity = vi
    .spyOn(modelMetadataService, "resolveModelIdentity")
    .mockReturnValue({ state: "unmatched" })
  const i18n = await createResourceTestI18n({ en: { aiApiVerification: en } })

  const { unmount } = render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeResult
        result={{
          id: "models",
          status: "pass",
          latencyMs: 15,
          summary: "Fetched 1 model",
          output: {
            modelCount: 1,
            suggestedModelId: null,
            modelIdsPreview: ["fixture-model"],
            models: [{ id: "fixture-model" }],
          },
        }}
      />
    </I18nextProvider>,
  )

  expect(initialize).toHaveBeenCalledOnce()
  expect(screen.queryByText("Fixture Vendor")).not.toBeInTheDocument()
  resolveIdentity.mockReturnValue({
    state: "resolved",
    match: "exact",
    metadata: {
      id: "fixture-model",
      name: "Fixture Model",
      provider_id: "Fixture Vendor",
    },
  })
  finishInitialization()
  expect(await screen.findByLabelText("Fixture Vendor")).toBeVisible()

  unmount()
  initialize.mockRestore()
  resolveIdentity.mockRestore()
})
