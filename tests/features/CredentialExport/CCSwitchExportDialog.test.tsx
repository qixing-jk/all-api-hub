import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { CCSwitchExportDialog } from "~/features/CredentialExport/CCSwitchExportDialog"
import { CC_SWITCH_EXPORT_TEST_IDS } from "~/features/CredentialExport/CCSwitchExportDialog.testIds"
import { createProfileCredentialExportSource } from "~/services/apiCredentialProfiles/credentialExport"
import { CCSWITCH_APP_IDS } from "~/services/integrations/ccSwitch"
import { CREDENTIAL_ACCESS_INTENTS } from "~/services/integrations/credentialExport"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import {
  createAccountExportSource,
  createKimiExportSource,
} from "~~/tests/test-utils/credentialExportSources"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildApiCredentialProfile } from "~~/tests/test-utils/factories"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const mockDiscoverOpenAICompatibleModels = vi.fn()
const mockOpenInCCSwitch = vi.fn()
const mockResolveDisplayAccountRuntimeKeySecret = vi.fn()
const createModelDiscovery = (
  models: { id: string }[] = [],
  resolvedBaseUrl = "https://x.test/v1",
) => ({ models, resolvedBaseUrl })
const selectApiFormat = async (
  user: ReturnType<typeof userEvent.setup>,
  formatId: string,
) => {
  await user.click(screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect))
  await user.click(await screen.findByTestId(formatId))
}
const { startProductAnalyticsActionMock, completeProductAnalyticsActionMock } =
  vi.hoisted(() => ({
    startProductAnalyticsActionMock: vi.fn(),
    completeProductAnalyticsActionMock: vi.fn(),
  }))

vi.mock(
  "~/services/accounts/utils/apiServiceRequest",
  async (importOriginal) => {
    const original =
      await importOriginal<
        typeof import("~/services/accounts/utils/apiServiceRequest")
      >()
    return {
      ...original,
      resolveDisplayAccountRuntimeKeySecret: (
        ...args: Parameters<
          typeof original.resolveDisplayAccountRuntimeKeySecret
        >
      ) => mockResolveDisplayAccountRuntimeKeySecret(...args),
    }
  },
)

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  discoverOpenAICompatibleModels: (
    ...args: Parameters<
      typeof import("~/services/aiApi/openaiCompatible").discoverOpenAICompatibleModels
    >
  ) => mockDiscoverOpenAICompatibleModels(...args),
}))

vi.mock("~/services/integrations/ccSwitch", async (importOriginal) => {
  const original =
    await importOriginal<typeof import("~/services/integrations/ccSwitch")>()
  return {
    ...original,
    openInCCSwitch: (...args: Parameters<typeof original.openInCCSwitch>) =>
      mockOpenInCCSwitch(...args),
  }
})

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: startProductAnalyticsActionMock,
}))

describe("CCSwitchExportDialog", () => {
  beforeEach(() => {
    mockDiscoverOpenAICompatibleModels.mockReset()
    mockOpenInCCSwitch.mockReset()
    mockResolveDisplayAccountRuntimeKeySecret.mockReset()
    startProductAnalyticsActionMock.mockReset()
    completeProductAnalyticsActionMock.mockReset()
    mockResolveDisplayAccountRuntimeKeySecret.mockImplementation(
      async (_account, token) => token,
    )
    mockOpenInCCSwitch.mockReturnValue(true)
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
  })

  it("shows protocol icons and default or routing badges in compact select options", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    const formatSelect = await screen.findByTestId(
      CC_SWITCH_EXPORT_TEST_IDS.formatSelect,
    )
    expect(formatSelect).toHaveTextContent(
      "exportTools:ccswitch.formatOptions.anthropic",
    )
    expect(
      formatSelect.querySelector(".text-warning-soft-foreground"),
    ).toBeNull()
    expect(
      screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatAnthropicIcon),
    ).toBeInTheDocument()
    await user.click(formatSelect)

    const openAIOption = await screen.findByTestId(
      CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat,
    )
    expect(openAIOption).toHaveTextContent(
      "exportTools:ccswitch.outcomes.routing",
    )
    expect(
      within(openAIOption).getByText(
        "exportTools:ccswitch.formatOptions.requiresRouting",
      ),
    ).toHaveAttribute("data-variant", "warning")
    expect(openAIOption.querySelectorAll('[data-slot="badge"]')).toHaveLength(1)
    expect(
      screen.queryByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic),
    ).toHaveTextContent("exportTools:ccswitch.outcomes.direct")
    expect(
      within(
        screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic),
      ).getByText("exportTools:ccswitch.formatOptions.default"),
    ).toHaveAttribute("data-variant", "secondary")
  })

  it.each([
    CCSWITCH_APP_IDS.Pi,
    CCSWITCH_APP_IDS.MiniMaxCode,
    CCSWITCH_APP_IDS.KimiCode,
    CCSWITCH_APP_IDS.DeepSeekHarness,
    CCSWITCH_APP_IDS.OhMyPi,
  ])("blocks %s export until a model is selected", async (app) => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(
      createModelDiscovery([{ id: "test-model" }]),
    )
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )
    const user = userEvent.setup()
    await user.click(
      await screen.findByLabelText("exportTools:provider.fields.app"),
    )
    await user.click(
      await screen.findByRole("option", {
        name: `exportTools:ccswitch.appOptions.${app}`,
      }),
    )
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
    const button = screen.getByRole("button", {
      name: "common:actions.export",
    })
    expect(button).toBeDisabled()
    await waitFor(() =>
      expect(
        screen.getByLabelText("exportTools:ccswitch.fields.model"),
      ).not.toBeDisabled(),
    )
    await user.click(screen.getByLabelText("exportTools:ccswitch.fields.model"))
    await user.click(await screen.findByRole("option", { name: "test-model" }))
    expect(button).toBeEnabled()
    await user.click(button)
    await waitFor(() =>
      expect(mockOpenInCCSwitch).toHaveBeenCalledWith(
        expect.objectContaining({
          app,
          model: "test-model",
          endpoint: "https://x.test/v1",
        }),
      ),
    )
  })

  it("shows format compatibility guidance when a model-required app uses a non-default format", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()

    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    await user.click(
      await screen.findByLabelText("exportTools:provider.fields.app"),
    )
    await user.click(
      await screen.findByRole("option", {
        name: `exportTools:ccswitch.appOptions.${CCSWITCH_APP_IDS.Pi}`,
      }),
    )
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic)

    expect(
      screen.getByText(/exportTools:ccswitch.warnings.formatVersion/),
    ).toBeVisible()
    expect(
      screen.getByText(/exportTools:ccswitch.warnings.modelRequired/),
    ).toBeVisible()
  })

  it.each([
    CCSWITCH_APP_IDS.Pi,
    CCSWITCH_APP_IDS.MiniMaxCode,
    CCSWITCH_APP_IDS.KimiCode,
    CCSWITCH_APP_IDS.DeepSeekHarness,
    CCSWITCH_APP_IDS.OhMyPi,
  ])("allows a custom model for %s while discovery is stalled", async (app) => {
    const discovery = createDeferred<ReturnType<typeof createModelDiscovery>>()
    mockDiscoverOpenAICompatibleModels.mockReturnValue(discovery.promise)
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )
    const model = await screen.findByLabelText(
      "exportTools:ccswitch.fields.model",
    )
    await waitFor(() => expect(model).toHaveAttribute("aria-busy", "true"))
    await user.click(screen.getByLabelText("exportTools:provider.fields.app"))
    await user.click(
      await screen.findByRole("option", {
        name: `exportTools:ccswitch.appOptions.${app}`,
      }),
    )
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
    const button = screen.getByRole("button", {
      name: "common:actions.export",
    })
    expect(button).toBeDisabled()
    expect(model).toBeEnabled()
    await user.click(model)
    await user.type(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.modelSearchInput),
      "manual-model",
    )
    await user.click(
      await screen.findByRole("option", {
        name: "ui:searchableSelect.useValue",
      }),
    )
    expect(model).toHaveAttribute("aria-busy", "true")
    expect(button).toBeEnabled()
    await user.click(button)
    await waitFor(() =>
      expect(mockOpenInCCSwitch).toHaveBeenCalledWith(
        expect.objectContaining({ app, model: "manual-model" }),
      ),
    )
  })

  it("clears the previous catalog status before endpoint debounce completes", async () => {
    mockDiscoverOpenAICompatibleModels
      .mockResolvedValueOnce(createModelDiscovery([{ id: "known" }]))
      .mockResolvedValueOnce(createModelDiscovery([{ id: "updated" }]))
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )
    await screen.findByLabelText("ui:searchableSelect.fetchSuccess")
    fireEvent.change(
      screen.getByLabelText("exportTools:ccswitch.fields.endpoint"),
      { target: { value: "https://new.test/v1" } },
    )
    expect(
      screen.queryByLabelText("ui:searchableSelect.fetchSuccess"),
    ).not.toBeInTheDocument()
    expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(1)
    await waitFor(() =>
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(2),
    )
    expect(mockDiscoverOpenAICompatibleModels).toHaveBeenLastCalledWith(
      expect.objectContaining({ baseUrl: "https://new.test" }),
    )
    expect(
      await screen.findByLabelText("ui:searchableSelect.fetchSuccess"),
    ).toBeVisible()
    await userEvent.click(
      screen.getByLabelText("exportTools:ccswitch.fields.model"),
    )
    expect(await screen.findByRole("option", { name: "updated" })).toBeVisible()
    expect(screen.queryByRole("option", { name: "known" })).toBeNull()
  })

  it("indicates model discovery on the control without replacing its label", async () => {
    const discovery = createDeferred<ReturnType<typeof createModelDiscovery>>()
    mockDiscoverOpenAICompatibleModels.mockReturnValueOnce(discovery.promise)
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )
    const model = await screen.findByLabelText(
      "exportTools:ccswitch.fields.model",
    )
    await waitFor(() => expect(model).toHaveAttribute("aria-busy", "true"))
    expect(model).not.toHaveTextContent("common:status.loading")
    expect(model).toBeEnabled()

    await act(async () =>
      discovery.resolve(createModelDiscovery([{ id: "gpt-4" }])),
    )
    expect(model).not.toHaveAttribute("aria-busy", "true")
    expect(model).toBeEnabled()
  })

  it("exposes stable test ids for E2E flows", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery(),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    expect(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.dialog),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.modelPicker),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.exportButton),
    ).toBeInTheDocument()
    expect(
      screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.cancelButton),
    ).toBeInTheDocument()

    await user.click(screen.getByTestId(CC_SWITCH_EXPORT_TEST_IDS.modelPicker))
    expect(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.modelSearchInput),
    ).toBeInTheDocument()
  })

  it("starts at the Claude default format and carries the selected format to export", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()

    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    expect(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    ).toHaveTextContent("exportTools:ccswitch.formatOptions.anthropic")
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
    expect(
      screen.getByText("exportTools:ccswitch.warnings.localRouting"),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "common:actions.export" }),
    )
    await waitFor(() =>
      expect(mockOpenInCCSwitch).toHaveBeenCalledWith(
        expect.objectContaining({
          apiFormat: "openai_chat",
          app: CCSWITCH_APP_IDS.ClaudeCode,
        }),
      ),
    )
  })

  it("shows the fixed Gemini Native format for a single-format app", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )
    await user.click(
      await screen.findByLabelText("exportTools:provider.fields.app"),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.gemini",
      }),
    )
    expect(
      screen.queryByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic),
    ).not.toBeInTheDocument()
    expect(
      screen.getByText("exportTools:ccswitch.outcomes.nativeOnly"),
    ).toBeVisible()
  })

  it("requires a model for Claude Desktop with a non-Anthropic format", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )
    await user.click(
      await screen.findByLabelText("exportTools:provider.fields.app"),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.claudeDesktop",
      }),
    )
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
    expect(
      screen.getByRole("button", { name: "common:actions.export" }),
    ).toBeDisabled()
    expect(
      screen.getByText("exportTools:ccswitch.fields.required"),
    ).toBeVisible()
    expect(
      screen.getByLabelText("exportTools:ccswitch.fields.model"),
    ).toHaveAttribute("aria-required", "true")
    expect(
      screen.getByText("exportTools:ccswitch.warnings.desktopMapping"),
    ).toBeVisible()
  })

  it("preserves a supported format across app changes and updates automatic endpoints", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={{
          ...createAccountExportSource(
            { id: "acc", name: "Example", baseUrl: "https://x.test" },
            { key: "sk-test" },
          ),
          anthropicBaseUrl: "https://anthropic.test/proxy/v1",
        }}
      />,
    )
    const endpoint = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )
    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
    expect(endpoint).toHaveValue("https://x.test/v1")
    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.opencode",
      }),
    )
    expect(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    ).toHaveTextContent("exportTools:ccswitch.formatOptions.openAIChat")

    await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic)
    await waitFor(() =>
      expect(endpoint).toHaveValue("https://anthropic.test/proxy/v1"),
    )
  })

  it("restores the recommended endpoint after a manual edit", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    const user = userEvent.setup()
    render(
      <CCSwitchExportDialog
        isOpen
        onClose={vi.fn()}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )
    const endpoint = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    await user.clear(endpoint)
    await user.type(endpoint, "https://custom.test/router")
    await user.click(
      screen.getByRole("button", {
        name: "exportTools:ccswitch.actions.useRecommendedEndpoint",
      }),
    )
    await waitFor(() => expect(endpoint).toHaveValue("https://x.test"))
  })

  it("places the app selector before provider details", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery(),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )
    const nameInput = await screen.findByLabelText(
      "exportTools:provider.fields.name",
    )

    expect(
      appSelect.compareDocumentPosition(nameInput) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0)
  })

  it("prefills the provider name with the site and key", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    expect(
      await screen.findByLabelText("exportTools:provider.fields.name"),
    ).toHaveValue("Example - Test Token")
  })

  it("does not repeat a profile name that already carries its key", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createProfileCredentialExportSource(
          buildApiCredentialProfile({ name: "Example - Key A" }),
        )}
      />,
    )

    expect(
      await screen.findByLabelText("exportTools:provider.fields.name"),
    ).toHaveValue("Example - Key A")
  })

  it("loads upstream model ids and exposes them as a selectable default model", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery([{ id: "gpt-4" }, { id: "claude" }]),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledWith({
        baseUrl: "https://x.test",
        apiKey: "sk-test",
      })
    })

    const modelCombo = await screen.findByLabelText(
      "exportTools:ccswitch.fields.model",
    )
    await user.click(modelCombo)
    expect(await screen.findByText("gpt-4")).toBeInTheDocument()
  })

  it("discovers models on the OpenAI-compatible address when the endpoint shows the Anthropic address", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery([{ id: "moonshot-v1" }]),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createKimiExportSource()}
      />,
    )

    // The Claude default rewrites the endpoint to the Anthropic address; model
    // discovery must not follow it, or a split-protocol source returns no models.
    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledWith({
        baseUrl: "https://api.moonshot.ai",
        apiKey: "sk-test",
      })
    })
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    expect(mockDiscoverOpenAICompatibleModels).not.toHaveBeenCalledWith({
      baseUrl: "https://api.moonshot.ai/anthropic",
      apiKey: "sk-test",
    })
  })

  it.each(["", "not a url"])(
    "keeps an invalid source %j editable without requesting models",
    async (baseUrl) => {
      const user = userEvent.setup()
      const source = {
        ...createKimiExportSource(),
        baseUrl,
        anthropicBaseUrl: undefined,
      }
      render(
        <CCSwitchExportDialog
          isOpen={true}
          onClose={() => {}}
          source={source}
        />,
      )
      await user.click(
        await screen.findByLabelText("exportTools:provider.fields.app"),
      )
      await user.click(
        await screen.findByRole("option", {
          name: "exportTools:ccswitch.appOptions.codex",
        }),
      )
      expect(
        screen.getByLabelText("exportTools:ccswitch.fields.endpoint"),
      ).toHaveValue(baseUrl)
      expect(mockDiscoverOpenAICompatibleModels).not.toHaveBeenCalled()
    },
  )

  it("uses the endpoint confirmed by model discovery for Codex", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(
      createModelDiscovery([], "https://ark.example.invalid/api/v3"),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          {
            id: "acc",
            name: "Example",
            baseUrl: "https://ark.example.invalid/api/v3",
          },
          { key: "sk-test" },
        )}
      />,
    )

    const endpointInput = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    expect(endpointInput).toHaveValue("https://ark.example.invalid/api/v3")

    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledWith({
        baseUrl: "https://ark.example.invalid/api/v3",
        apiKey: "sk-test",
      })
    })

    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )
    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.codex",
      }),
    )
    await user.click(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    )
    await user.click(
      await screen.findByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
      ),
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://ark.example.invalid/api/v3")
    })
  })

  it("uses a discovered /v1 endpoint for Codex without another model request", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(
      createModelDiscovery([], "https://x.test/v1"),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(1)
    })

    const endpointInput = screen.getByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    const appSelect = screen.getByLabelText("exportTools:provider.fields.app")
    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.codex",
      }),
    )
    await user.click(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    )
    await user.click(
      await screen.findByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
      ),
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://x.test/v1")
    })
    expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(1)
  })

  it.each([
    {
      baseUrl: "https://x.test",
      expectedEndpoint: "https://x.test/v1",
    },
    {
      baseUrl: "https://ark.example.invalid/api/v3",
      expectedEndpoint: "https://ark.example.invalid/api/v3",
    },
    // A declared gateway root that carries a path still needs its version
    // segment, or Codex would request `/api/responses`.
    {
      baseUrl: "https://openrouter.ai",
      siteType: SITE_TYPES.OPENROUTER,
      expectedEndpoint: "https://openrouter.ai/api/v1",
    },
  ])(
    "uses the conservative Codex fallback for $baseUrl when discovery is inconclusive",
    async ({ baseUrl, expectedEndpoint, siteType }) => {
      const user = userEvent.setup()
      mockDiscoverOpenAICompatibleModels.mockRejectedValue(
        new Error("network error"),
      )
      const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})

      render(
        <CCSwitchExportDialog
          isOpen={true}
          onClose={() => {}}
          source={createAccountExportSource(
            {
              id: "acc",
              name: "Example",
              baseUrl,
              ...(siteType ? { siteType } : {}),
            },
            { key: "sk-test" },
          )}
        />,
      )

      await waitFor(() => {
        expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalled()
      })

      const endpointInput = screen.getByLabelText(
        "exportTools:ccswitch.fields.endpoint",
      )
      const appSelect = screen.getByLabelText("exportTools:provider.fields.app")
      await user.click(appSelect)
      await user.click(
        await screen.findByRole("option", {
          name: "exportTools:ccswitch.appOptions.codex",
        }),
      )
      await user.click(
        await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
      )
      await user.click(
        await screen.findByTestId(
          CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
        ),
      )

      await waitFor(() => {
        expect(endpointInput).toHaveValue(expectedEndpoint)
      })
      warnSpy.mockRestore()
    },
  )

  // Claude Code and Gemini CLI append the version segment they own, so their
  // endpoint must be the protocol root; a versioned mount here is appended
  // twice upstream.
  it("hands the SDK-native apps a protocol root rather than a versioned mount", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    const endpointInput = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    expect(endpointInput).toHaveValue("https://x.test")

    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )
    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.gemini",
      }),
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://x.test")
    })
  })

  it.each([
    {
      scenario: "OpenCode Anthropic adds its version mount",
      appOption: "exportTools:ccswitch.appOptions.opencode",
      baseUrl: "https://x.test",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic,
      expectedEndpoint: "https://x.test/v1",
    },
    {
      scenario: "Claude Code Gemini Native adds its version mount",
      appOption: null,
      baseUrl: "https://x.test",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatGeminiNative,
      expectedEndpoint: "https://x.test/v1beta",
    },
    {
      scenario: "invalid Gemini Native source remains editable",
      appOption: null,
      baseUrl: "not a url",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatGeminiNative,
      expectedEndpoint: "not a url",
    },
    {
      scenario: "invalid OpenCode Anthropic source remains editable",
      appOption: "exportTools:ccswitch.appOptions.opencode",
      baseUrl: "not a url",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic,
      expectedEndpoint: "not a url",
    },
  ])(
    "$scenario",
    async ({ appOption, baseUrl, formatId, expectedEndpoint }) => {
      const user = userEvent.setup()
      mockDiscoverOpenAICompatibleModels.mockResolvedValue(
        createModelDiscovery(),
      )

      render(
        <CCSwitchExportDialog
          isOpen
          onClose={vi.fn()}
          source={createAccountExportSource(
            { id: "acc", name: "Example", baseUrl },
            { key: "sk-test" },
          )}
        />,
      )

      if (appOption) {
        await user.click(
          await screen.findByLabelText("exportTools:provider.fields.app"),
        )
        await user.click(await screen.findByRole("option", { name: appOption }))
      }

      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect)
      await selectApiFormat(user, formatId)
      expect(
        await screen.findByLabelText("exportTools:ccswitch.fields.endpoint"),
      ).toHaveValue(expectedEndpoint)
    },
  )

  it.each([
    ["gpt-4o", true],
    ["claude-sonnet-4-5", false],
  ])(
    "shows Claude Desktop's model mapping notice for model %s: %s",
    async (model, mappingExpected) => {
      const user = userEvent.setup()
      mockDiscoverOpenAICompatibleModels.mockResolvedValue(
        createModelDiscovery([{ id: model }]),
      )

      render(
        <CCSwitchExportDialog
          isOpen
          onClose={vi.fn()}
          source={createAccountExportSource(
            { id: "acc", name: "Example", baseUrl: "https://x.test" },
            { key: "sk-test" },
          )}
        />,
      )

      await user.click(
        await screen.findByLabelText("exportTools:provider.fields.app"),
      )
      await user.click(
        await screen.findByRole("option", {
          name: "exportTools:ccswitch.appOptions.claudeDesktop",
        }),
      )
      await user.click(
        await screen.findByLabelText("exportTools:ccswitch.fields.model"),
      )
      await user.click(await screen.findByRole("option", { name: model }))

      const mappingNotice = screen.queryByText(
        "exportTools:ccswitch.warnings.desktopModelMapping",
      )
      if (mappingExpected) {
        expect(mappingNotice).toBeVisible()
      } else {
        expect(mappingNotice).not.toBeInTheDocument()
      }
    },
  )

  it("prefers a declared Anthropic endpoint for Claude over the OpenAI address", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          {
            id: "acc",
            name: "Kimi",
            siteType: SITE_TYPES.KIMI_GLOBAL,
            baseUrl: "https://platform.kimi.ai",
          },
          { key: "sk-test" },
        )}
      />,
    )

    const endpointInput = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://api.moonshot.ai/anthropic")
    })
  })

  // CC Switch documents these targets with a versioned base
  // (`https://api.example.com/v1`) because their clients append only an
  // operation path, so the export must add the segment the account root lacks.
  it.each([
    ["exportTools:ccswitch.appOptions.opencode", "openai_chat"],
    ["exportTools:ccswitch.appOptions.openclaw", "openai_chat"],
    ["exportTools:ccswitch.appOptions.hermes", "openai_chat"],
    ["exportTools:ccswitch.appOptions.grokbuild", "openai_responses"],
  ])("fills the versioned base URL for %s", async (appLabel, format) => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    const endpointInput = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )

    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: appLabel,
      }),
    )
    await selectApiFormat(
      user,
      format === "openai_chat"
        ? CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat
        : CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://x.test/v1")
    })
  })

  it.each([
    {
      appLabel: "exportTools:ccswitch.appOptions.opencode",
      outcome: "exportTools:ccswitch.outcomes.direct",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat,
    },
    {
      appLabel: "exportTools:ccswitch.appOptions.openclaw",
      outcome: "exportTools:ccswitch.outcomes.direct",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat,
    },
    {
      appLabel: "exportTools:ccswitch.appOptions.hermes",
      outcome: "exportTools:ccswitch.outcomes.direct",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat,
    },
    {
      appLabel: "exportTools:ccswitch.appOptions.claudeDesktop",
      outcome: "exportTools:ccswitch.outcomes.native",
      formatId: CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic,
    },
  ])(
    "shows format-specific compatibility guidance for $appLabel",
    async ({ appLabel, outcome, formatId }) => {
      const user = userEvent.setup()
      mockDiscoverOpenAICompatibleModels.mockResolvedValue(
        createModelDiscovery(),
      )

      render(
        <CCSwitchExportDialog
          isOpen={true}
          onClose={() => {}}
          source={createAccountExportSource(
            { id: "acc", name: "Example", baseUrl: "https://x.test" },
            { key: "sk-test" },
          )}
        />,
      )

      const appSelect = await screen.findByLabelText(
        "exportTools:provider.fields.app",
      )
      await user.click(appSelect)
      await user.click(
        await screen.findByRole("option", {
          name: appLabel,
        }),
      )

      await user.click(
        await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
      )
      const selectedOption = await screen.findByTestId(formatId)
      expect(selectedOption).toHaveTextContent(outcome)
      expect(
        screen.queryByText(/does not support configuring/i),
      ).not.toBeInTheDocument()
    },
  )

  it.each([
    {
      app: CCSWITCH_APP_IDS.Antigravity,
      appLabel: "exportTools:ccswitch.appOptions.agy",
    },
    {
      app: CCSWITCH_APP_IDS.ClaudeDesktop,
      appLabel: "exportTools:ccswitch.appOptions.claudeDesktop",
    },
    {
      app: CCSWITCH_APP_IDS.GrokBuild,
      appLabel: "exportTools:ccswitch.appOptions.grokbuild",
    },
    {
      app: CCSWITCH_APP_IDS.Hermes,
      appLabel: "exportTools:ccswitch.appOptions.hermes",
    },
  ] as const)(
    "submits the selected $app CC Switch app",
    async ({ app, appLabel }) => {
      const user = userEvent.setup()
      mockDiscoverOpenAICompatibleModels.mockResolvedValue(
        createModelDiscovery(),
      )

      render(
        <CCSwitchExportDialog
          isOpen={true}
          onClose={() => {}}
          source={{
            ...createAccountExportSource(
              { id: "acc", name: "Example", baseUrl: "https://x.test" },
              { key: "sk-test" },
            ),
            anthropicBaseUrl: "https://anthropic.test/proxy/v1",
          }}
        />,
      )

      const appSelect = await screen.findByLabelText(
        "exportTools:provider.fields.app",
      )
      await user.click(appSelect)
      await user.click(await screen.findByRole("option", { name: appLabel }))
      if (app === CCSWITCH_APP_IDS.GrokBuild) {
        await user.click(
          await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
        )
        await user.click(
          await screen.findByTestId(
            CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
          ),
        )
      }
      if (app === CCSWITCH_APP_IDS.Hermes) {
        await selectApiFormat(user, CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat)
      }
      await user.click(
        screen.getByRole("button", {
          name: "common:actions.export",
        }),
      )

      await waitFor(() => {
        expect(mockOpenInCCSwitch).toHaveBeenCalledWith(
          expect.objectContaining({
            app,
            endpoint:
              app === CCSWITCH_APP_IDS.ClaudeDesktop
                ? "https://anthropic.test/proxy"
                : app === CCSWITCH_APP_IDS.Antigravity
                  ? "https://x.test"
                  : "https://x.test/v1",
          }),
        )
      })
    },
  )

  it("shows the selected protocol result for Codex", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )
    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.codex",
      }),
    )

    await user.click(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    )
    expect(
      await screen.findByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
      ),
    ).toHaveTextContent("exportTools:ccswitch.outcomes.direct")
  })

  it("preserves a custom endpoint when switching between CC Switch apps", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test" },
          { key: "sk-test" },
        )}
      />,
    )

    const endpointInput = await screen.findByLabelText(
      "exportTools:ccswitch.fields.endpoint",
    )
    const appSelect = await screen.findByLabelText(
      "exportTools:provider.fields.app",
    )

    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.codex",
      }),
    )
    await user.click(
      await screen.findByTestId(CC_SWITCH_EXPORT_TEST_IDS.formatSelect),
    )
    await user.click(
      await screen.findByTestId(
        CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses,
      ),
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://x.test/v1")
    })

    await user.clear(endpointInput)
    await user.click(endpointInput)
    await user.paste("https://custom.test/router")

    await user.click(appSelect)
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:ccswitch.appOptions.opencode",
      }),
    )

    await waitFor(() => {
      expect(endpointInput).toHaveValue("https://custom.test/router")
    })
  })

  it("uses a user command only for a manual retry when automatic key access is blocked", async () => {
    const user = userEvent.setup()
    const resolveApiKey = vi.fn(async (intent?: string) => {
      if (intent !== CREDENTIAL_ACCESS_INTENTS.UserCommand)
        throw new Error("Automatic access disabled")
      return "sk-studio"
    })
    const source = {
      ...createAccountExportSource(
        { id: "acc", name: "Qulink", baseUrl: "https://qulink.cyou" },
        { key: "" },
      ),
      resolveApiKey,
    }
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(
      createModelDiscovery([{ id: "studio-model" }]),
    )
    render(<CCSwitchExportDialog isOpen onClose={vi.fn()} source={source} />)
    await user.click(
      await screen.findByLabelText("exportTools:ccswitch.fields.model"),
    )
    const retry = await screen.findByRole("button", {
      name: "common:actions.retry",
    })
    expect(resolveApiKey).toHaveBeenCalledWith(
      CREDENTIAL_ACCESS_INTENTS.Automatic,
    )
    expect(mockDiscoverOpenAICompatibleModels).not.toHaveBeenCalled()
    await user.click(retry)
    expect(
      await screen.findByRole("option", { name: "studio-model" }),
    ).toBeVisible()
    await user.keyboard("{Escape}")
    fireEvent.change(
      screen.getByLabelText("exportTools:ccswitch.fields.endpoint"),
      { target: { value: "https://other.test" } },
    )
    await waitFor(() => expect(resolveApiKey).toHaveBeenCalledTimes(3))
    expect(resolveApiKey.mock.calls).toEqual([
      [CREDENTIAL_ACCESS_INTENTS.Automatic],
      [CREDENTIAL_ACCESS_INTENTS.UserCommand],
      [CREDENTIAL_ACCESS_INTENTS.Automatic],
    ])
    expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(1)
  })

  it("keeps the model picker usable when upstream model fetch fails", async () => {
    mockDiscoverOpenAICompatibleModels.mockRejectedValueOnce(
      new Error("network error"),
    )

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalled()
    })

    const modelCombo = await screen.findByLabelText(
      "exportTools:ccswitch.fields.model",
    )
    expect(modelCombo).toBeEnabled()
    expect(modelCombo).toHaveTextContent(
      "exportTools:provider.modelOptions.none",
    )
    expect(screen.queryByText("gpt-4")).toBeNull()
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery([{ id: "gpt-4" }]),
    )
    const user = userEvent.setup()
    await user.click(modelCombo)
    await user.click(
      await screen.findByRole("button", { name: "common:actions.retry" }),
    )
    expect(await screen.findByRole("option", { name: "gpt-4" })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "common:actions.retry" }),
    ).not.toBeInTheDocument()
    expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledTimes(2)
    warnSpy.mockRestore()
  })

  it("prefills notes from the API token note field", async () => {
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery(),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test", note: "token note" },
        )}
      />,
    )

    expect(
      await screen.findByLabelText("exportTools:provider.fields.notes"),
    ).toHaveValue("token note")
  })

  it("tracks successful CC Switch exports without sensitive metadata", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={onClose}
        source={createAccountExportSource(
          {
            id: "acc",
            name: "Sensitive Provider",
            baseUrl: "https://private.example.com/v1",
          },
          { key: "sk-sensitive", note: "private note" },
        )}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.export",
      }),
    )

    await waitFor(() => {
      expect(mockOpenInCCSwitch).toHaveBeenCalled()
    })
    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ImportExport,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportAccountTokenToCCSwitch,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.AccountTokenThirdPartyExportDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
    expect(onClose).toHaveBeenCalledTimes(1)

    const analyticsCalls = JSON.stringify([
      startProductAnalyticsActionMock.mock.calls,
      completeProductAnalyticsActionMock.mock.calls,
    ])
    expect(analyticsCalls).not.toContain("sk-sensitive")
    expect(analyticsCalls).not.toContain("https://private.example.com")
    expect(analyticsCalls).not.toContain("Sensitive Provider")
    expect(analyticsCalls).not.toContain("private note")
  })

  it("tracks false CC Switch export results as failures", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    mockOpenInCCSwitch.mockReturnValueOnce(false)

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.export",
      }),
    )

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
      )
    })
  })

  it("uses an explicit analytics context for profile-origin exports", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-test" },
        )}
        analyticsContext={{
          featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
          actionId:
            PRODUCT_ANALYTICS_ACTION_IDS.ExportApiCredentialProfileToCCSwitch,
          surfaceId:
            PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
          entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
        }}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.export",
      }),
    )

    await waitFor(() => {
      expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
        actionId:
          PRODUCT_ANALYTICS_ACTION_IDS.ExportApiCredentialProfileToCCSwitch,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
    })
  })

  it("exports profile-backed credentials without requiring account API context", async () => {
    const user = userEvent.setup()
    const profile: ApiCredentialProfile = {
      id: "profile-1",
      name: "Profile Provider",
      apiType: "openai-compatible",
      baseUrl: "https://profile.example.com",
      apiKey: "sk-profile",
      tagIds: [],
      notes: "profile note",
      createdAt: 1,
      updatedAt: 2,
    }
    mockResolveDisplayAccountRuntimeKeySecret.mockRejectedValue(
      new Error("account_api_context_missing_user_id"),
    )
    mockDiscoverOpenAICompatibleModels.mockResolvedValueOnce(
      createModelDiscovery([{ id: "gpt-4o" }]),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createProfileCredentialExportSource(profile)}
      />,
    )

    await waitFor(() => {
      expect(mockDiscoverOpenAICompatibleModels).toHaveBeenCalledWith({
        baseUrl: "https://profile.example.com",
        apiKey: "sk-profile",
      })
    })

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.export",
      }),
    )

    await waitFor(() => {
      expect(mockOpenInCCSwitch).toHaveBeenCalledWith(
        expect.objectContaining({
          credential: {
            providerId: "api-credential-profile:profile-1",
            providerName: profile.name,
            baseUrl: profile.baseUrl,
            apiKey: "sk-profile",
          },
        }),
      )
    })
    expect(mockResolveDisplayAccountRuntimeKeySecret).not.toHaveBeenCalled()
  })

  it("tracks thrown CC Switch submissions as unknown failures", async () => {
    const user = userEvent.setup()
    mockDiscoverOpenAICompatibleModels.mockResolvedValue(createModelDiscovery())
    mockResolveDisplayAccountRuntimeKeySecret.mockRejectedValue(
      new Error("secret unavailable"),
    )

    render(
      <CCSwitchExportDialog
        isOpen={true}
        onClose={() => {}}
        source={createAccountExportSource(
          { id: "acc", name: "Example", baseUrl: "https://x.test/v1" },
          { key: "sk-abcd************wxyz" },
        )}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "common:actions.export",
      }),
    )

    await waitFor(() => {
      expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Failure,
        {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        },
      )
    })
  })
})
