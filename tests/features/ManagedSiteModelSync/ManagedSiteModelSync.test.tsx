import {
  act,
  fireEvent,
  renderHook,
  render as rtlRender,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { useManagedSiteModelSyncCommands } from "~/features/ManagedSiteModelSync/commands/useManagedSiteModelSyncCommands"
import { useManagedSiteModelSyncData } from "~/features/ManagedSiteModelSync/data/useManagedSiteModelSyncData"
import { MODEL_SYNC_EXCLUSIONS_TARGET_ID } from "~/features/ManagedSiteModelSync/exclusions/targetIds"
import ManagedSiteModelSync from "~/features/ManagedSiteModelSync/ManagedSiteModelSync"
import { TAB_VALUE } from "~/features/ManagedSiteModelSync/workspace/modelSyncWorkspace"
import { OPTIONS_SEARCH_REGISTRY } from "~/features/OptionsSearch/registry"
import toast from "~/lib/notify"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import { channelConfigStorage } from "~/services/managedSites/configuration/channelConfigStorage"
import { getManagedSiteRuntimeConfigFingerprint } from "~/services/managedSites/configuration/runtimeConfig"
import { toManagedUpstreamResourceRef } from "~/services/managedSites/managedResourceIdentity"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TARGET_KINDS,
} from "~/services/productAnalytics/contracts"
import {
  PROTECTION_BYPASS_USER_COMMANDS,
  type ProtectionBypassSurface,
  type ProtectionBypassUserCommand,
} from "~/services/protectionBypass/contracts"
import { ModelSyncMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import type { ExecutionResult } from "~/types/managedSiteModelSync"
import { formatFullTime } from "~/utils/core/formatters"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { testI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { modelResourceRef } from "~~/tests/test-utils/managedModelResource"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

const {
  mockSendRuntimeMessage,
  mockUseUserPreferencesContext,
  mockWarningToast,
  mockOpenSettingsTab,
  mockStartProductAnalyticsAction,
  mockTrackProductAnalyticsActionCompleted,
  mockCompleteProductAnalyticsAction,
  mockWithProtectionBypassUserCommand,
  loggerMocks,
} = vi.hoisted(() => {
  return {
    mockSendRuntimeMessage: vi.fn(),
    mockUseUserPreferencesContext: vi.fn(),
    mockWarningToast: vi.fn(),
    mockOpenSettingsTab: vi.fn(),
    mockStartProductAnalyticsAction: vi.fn(),
    mockTrackProductAnalyticsActionCompleted: vi.fn(),
    mockCompleteProductAnalyticsAction: vi.fn(),
    mockWithProtectionBypassUserCommand: vi.fn(),
    loggerMocks: {
      error: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    },
  }
})

const pageRef = (
  id: string | number,
  overrides: Partial<Omit<ManagedResourceRef, "resourceId">> = {},
) => modelResourceRef(id, { scopeKey: "https://admin.example", ...overrides })

const currentConfigFingerprint = () => {
  const context = mockUseUserPreferencesContext()
  return getManagedSiteRuntimeConfigFingerprint(
    context.preferences,
    context.managedSiteType,
  )
}

const modelSyncExecution = userCommandExecution(
  PROTECTION_BYPASS_USER_COMMANDS.SyncManagedSiteModels,
)

vi.mock("~/lib/notify", () => ({
  default: {
    success: vi.fn(),
    error: vi.fn(),
    warning: mockWarningToast,
    info: vi.fn(),
  },
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: () => loggerMocks,
}))

vi.mock("~/utils/browser/runtimeMessages", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/browser/runtimeMessages")>()
  return { ...actual, sendRuntimeMessage: mockSendRuntimeMessage }
})

vi.mock("~/services/models/modelSync/messaging", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/models/modelSync/messaging")
    >()

  return {
    ...actual,
    sendModelSyncMessage: (type: string, data?: Record<string, unknown>) =>
      mockSendRuntimeMessage(type, data),
  }
})

vi.mock("~/services/protectionBypass/client", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/protectionBypass/client")
  >()),
  withProtectionBypassUserCommand: mockWithProtectionBypassUserCommand,
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: (...args: unknown[]) =>
    mockStartProductAnalyticsAction(...args),
  trackProductAnalyticsActionCompleted: (...args: unknown[]) =>
    mockTrackProductAnalyticsActionCompleted(...args),
}))

vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: mockUseUserPreferencesContext,
}))

vi.mock("~/utils/navigation", () => ({
  openSettingsTab: mockOpenSettingsTab,
}))

vi.mock("~/features/ManagedSiteWidgets/ManagedSiteTypeSwitcher", () => ({
  default: ({ ariaLabel }: { ariaLabel: string }) => (
    <div data-testid="managed-site-switcher">{ariaLabel}</div>
  ),
}))

vi.mock("~/features/ManagedSiteWidgets/ManagedSiteChannelLinkButton", () => ({
  default: ({
    resourceRef,
    channelName,
  }: {
    resourceRef?: ManagedResourceRef
    channelName: string
  }) => <span>{`${channelName}#${resourceRef?.resourceId ?? ""}`}</span>,
}))

vi.mock("~/components/ui", async (importOriginal) => {
  const actual = await importOriginal<typeof import("~/components/ui")>()

  return {
    ...actual,
    Button: ({
      analyticsAction,
      children,
      leftIcon,
      loading,
      rightIcon,
      disabled,
      "aria-busy": ariaBusy,
      ...props
    }: any) => (
      <button
        type="button"
        data-analytics-action={
          analyticsAction
            ? `${analyticsAction.featureId}:${analyticsAction.actionId}:${analyticsAction.surfaceId}:${analyticsAction.entrypoint}`
            : undefined
        }
        disabled={disabled || loading}
        aria-busy={loading ? true : ariaBusy}
        {...props}
      >
        {leftIcon}
        {children}
        {rightIcon}
      </button>
    ),
    EmptyState: ({ title, description, action, actions, icon }: any) => {
      const resolvedActions = actions ?? (action ? [action] : [])

      return (
        <div>
          {icon}
          <div>{title}</div>
          <div>{description}</div>
          {resolvedActions.map((resolvedAction: any, index: number) => (
            <button
              key={`${resolvedAction.label}-${index}`}
              type="button"
              onClick={resolvedAction.onClick}
              data-analytics-action={
                resolvedAction.analyticsAction
                  ? `${resolvedAction.analyticsAction.featureId}:${resolvedAction.analyticsAction.actionId}:${resolvedAction.analyticsAction.surfaceId}:${resolvedAction.analyticsAction.entrypoint}`
                  : undefined
              }
            >
              {resolvedAction.label}
            </button>
          ))}
        </div>
      )
    },
  }
})

function render(ui: ReactNode) {
  return rtlRender(<I18nextProvider i18n={testI18n}>{ui}</I18nextProvider>)
}

function expectRunSelectedHidden() {
  expect(
    screen.queryByRole("button", {
      name: /managedSiteModelSync:execution\.actions\.runSelected/,
    }),
  ).not.toBeInTheDocument()
}

function clearSelectionFromDock() {
  fireEvent.click(
    screen.getByRole("button", { name: "ui:multiSelect.cancelSelected" }),
  )
  expectRunSelectedHidden()
  for (const checkbox of screen.getAllByRole("checkbox")) {
    expect(checkbox).not.toBeChecked()
  }
}

function createExecution(
  channelName: string,
  channelId: number,
  overrides: Partial<Omit<ManagedResourceRef, "resourceId">> = {},
) {
  return {
    items: [
      {
        resourceRef: pageRef(channelId, overrides),
        channelName,
        ok: true,
        attempts: 1,
        finishedAt: 1_700_000_005_000,
      },
    ],
    statistics: {
      total: 1,
      successCount: 1,
      failureCount: 0,
      durationMs: 1000,
      startedAt: 1_700_000_004_000,
      endedAt: 1_700_000_005_000,
    },
  }
}

const actionBarAnalyticsContext = (actionId: string) => ({
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
  actionId,
  surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
})

function createSkippedExecution(): ExecutionResult {
  return {
    items: [101, 102].map((id) => ({
      resourceRef: pageRef(id),
      channelName: `Skipped ${id}`,
      ok: false,
      skipReason: "excluded",
      attempts: 0,
      finishedAt: 100,
    })),
    statistics: {
      total: 0,
      successCount: 0,
      failureCount: 0,
      skippedCount: 2,
      startedAt: 100,
      endedAt: 100,
      durationMs: 0,
    },
  }
}

const manualPanelAnalyticsContext = (actionId: string) => ({
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
  actionId,
  surfaceId:
    PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncManualPanel,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
})

const resultsTableAnalyticsContext = (actionId: string) => ({
  featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
  actionId,
  surfaceId:
    PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncResultsTable,
  entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
})

describe("ManagedSiteModelSync page", () => {
  it("recovers saved skip settings through the load-error retry action", async () => {
    const user = userEvent.setup()
    const ref = pageRef(101)
    await channelConfigStorage.setModelSyncExcluded(
      toManagedUpstreamResourceRef(ref),
      true,
    )
    const saved = await channelConfigStorage.getConfigsForScope({
      managedSiteType: ref.siteType,
      scopeKey: ref.scopeKey,
    })
    const retry = createDeferred<typeof saved>()
    const read = vi
      .spyOn(channelConfigStorage, "getConfigsForScope")
      .mockRejectedValueOnce(new Error("storage unavailable"))
      .mockReturnValueOnce(retry.promise)
    try {
      renderWithProviders(<ManagedSiteModelSync />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      const alert = await screen.findByRole("alert")
      expect(alert).toHaveTextContent(
        "managedSiteModelSync:execution.exclusions.loadFailed",
      )
      const row = (await screen.findByText("Alpha#101")).closest("tr")!
      const toggle = within(row).getByRole("switch")
      expect(toggle).toBeDisabled()
      await user.click(
        within(alert).getByRole("button", { name: "common:actions.retry" }),
      )
      expect(toggle).toBeDisabled()
      await act(async () => retry.resolve(saved))
      expect(screen.queryByRole("alert")).not.toBeInTheDocument()
      expect(toggle).toBeEnabled()
      expect(toggle).toBeChecked()
      expect(
        screen.getByRole("button", {
          name: "managedSiteModelSync:execution.actions.runAll",
        }),
      ).toBeEnabled()
    } finally {
      read.mockRestore()
    }
  })

  it("shows all-skipped completion as visible history with no failed-only retry", async () => {
    const user = userEvent.setup()
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.TriggerAll
        ? { success: true, data: createSkippedExecution() }
        : fallback(type, ...args),
    )
    render(<ManagedSiteModelSync />)
    const run = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    expect(await screen.findByText("Skipped 101#101")).toBeVisible()
    expect(screen.getByText("Skipped 102#102")).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: /managedSiteModelSync:execution.filters.skipped/,
      }),
    )
    expect(screen.getByText("Skipped 101#101")).toBeVisible()
    expect(screen.getByText("Skipped 102#102")).toBeVisible()
    expect(
      screen.getAllByText("managedSiteModelSync:execution.status.skipped"),
    ).toHaveLength(2)
    expect(toast.info).toHaveBeenCalledWith(
      "managedSiteModelSync:messages.info.allSkipped",
    )
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    ).toBeDisabled()
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      expect.objectContaining({
        insights: expect.objectContaining({
          skippedCount: 2,
          successCount: 0,
          failureCount: 0,
        }),
      }),
    )
  })

  it("keeps history and acknowledges cancelled inventory without a failure toast", async () => {
    const user = userEvent.setup()
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.TriggerAll
        ? { success: false, cancelled: true, error: "common:status.cancelled" }
        : fallback(type, ...args),
    )
    renderWithProviders(<ManagedSiteModelSync />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const button = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    await waitFor(() => expect(button).toBeEnabled())
    await user.click(button)
    expect(toast.info).toHaveBeenCalledWith("common:status.cancelled")
    expect(toast.error).not.toHaveBeenCalled()
    expect(await screen.findByText("Alpha#101")).toBeVisible()
  })
  it.each(["selected", "retry", "row"])(
    "keeps the previous run when cancelling %s inventory",
    async (action) => {
      const fallback = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
        type === ModelSyncMessageTypes.TriggerSelected
          ? { success: false, cancelled: true, error: "cancelled" }
          : fallback(type, ...args),
      )
      renderWithProviders(<ManagedSiteModelSync />, {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      })
      const row = (await screen.findByText("Alpha#101")).closest("tr")!
      if (action === "selected")
        fireEvent.click(atIndex(screen.getAllByRole("checkbox"), 1))
      const button =
        action === "row"
          ? within(row).getByRole("button", {
              name: "managedSiteModelSync:execution.table.syncChannel",
            })
          : screen.getByRole("button", {
              name:
                action === "selected"
                  ? "managedSiteModelSync:execution.actions.runSelected (1)"
                  : "managedSiteModelSync:execution.actions.retryFailed",
            })
      await waitFor(() => expect(button).toBeEnabled())
      fireEvent.click(button)
      await waitFor(() =>
        expect(toast.info).toHaveBeenCalledWith("common:status.cancelled"),
      )
      expect(toast.error).not.toHaveBeenCalled()
      expect(screen.getByText("Alpha#101")).toBeVisible()
    },
  )

  it("reports a separate limit without a toast retry and clears the count on a successful row retry", async () => {
    const user = userEvent.setup()
    const limited: ExecutionResult = createExecution("Limited", 101)
    limited.items[0]!.ok = false
    limited.items[0]!.retryAt = Date.now() + 60000
    Object.assign(limited.statistics, {
      successCount: 0,
      failureCount: 1,
      limitedCount: 1,
    })
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.TriggerAll
        ? { success: true, data: limited }
        : fallback(type, ...args),
    )
    renderWithProviders(<ManagedSiteModelSync />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })
    const run = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    const row = (await screen.findByText("Limited#101")).closest("tr")!
    expect(mockWarningToast).toHaveBeenCalledWith(
      expect.stringContaining("common:siteWait.syncSummary"),
    )
    expect(within(row).getByText("common:siteWait.limited")).toHaveClass(
      "bg-warning-soft",
    )
    expect(screen.getByText("common:siteWait.failedOrLimited")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "common:siteWait.retryUnfinished" }),
    ).toBeEnabled()
    const label = within(
      screen.getByText("managedSiteModelSync:execution.lastExecution")
        .parentElement!,
    ).getByText("common:siteWait.limited")
    expect(within(label.parentElement!).getByText("1")).toHaveClass(
      "text-warning-text",
    )
    expect(screen.getByText("common:siteWait.continueAt")).toBeVisible()
    mockSendRuntimeMessage.mockImplementationOnce(async () => ({
      success: true,
      data: limited,
    }))
    await user.click(
      within(row).getByRole("button", {
        name: "managedSiteModelSync:execution.table.syncChannel",
      }),
    )
    await waitFor(() => expect(mockWarningToast).toHaveBeenCalledTimes(2))
    await user.click(
      within(row).getByRole("button", {
        name: "managedSiteModelSync:execution.table.syncChannel",
      }),
    )
    await screen.findByText("Alpha#101")
    expect(screen.queryByText("common:siteWait.limited")).toBeNull()
    expect(screen.queryByText("common:siteWait.continueAt")).toBeNull()
  })
  it("includes skipped channels in the completion toast when every executed channel succeeds", async () => {
    const user = userEvent.setup()
    const mixed = createSkippedExecution()
    mixed.items.push(...createExecution("Successful", 103).items)
    mixed.statistics = { ...mixed.statistics, total: 1, successCount: 1 }
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.TriggerAll
        ? { success: true, data: mixed }
        : fallback(type, ...args),
    )
    render(<ManagedSiteModelSync />)
    const run = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    expect(await screen.findByText("Successful#103")).toBeVisible()
    expect(toast.success).toHaveBeenCalledWith(
      expect.stringContaining("managedSiteModelSync:messages.skippedSummary"),
    )
    expect(mockWarningToast).not.toHaveBeenCalled()
    expect(toast.info).not.toHaveBeenCalled()
  })

  it("keeps other skipped results and counts when explicitly syncing one skipped channel", async () => {
    const user = userEvent.setup()
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.GetLastExecution
        ? { success: true, data: createSkippedExecution() }
        : fallback(type, ...args),
    )
    render(<ManagedSiteModelSync />)
    const row = (await screen.findByText("Skipped 101#101")).closest("tr")!
    const run = within(row).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await screen.findByText("Alpha#101")
    expect(screen.getByText("Skipped 102#102")).toBeVisible()
    for (const [stat, value] of [
      ["success", "1"],
      ["failed", "0"],
      ["skipped", "1"],
      ["total", "1"],
    ]) {
      const label = screen.getByText(
        `managedSiteModelSync:execution.statistics.${stat}`,
      )
      expect(within(label.parentElement!).getByText(value!)).toBeVisible()
    }
  })

  it("excludes skipped results from the history and completion-toast retry actions", async () => {
    const user = userEvent.setup()
    const mixed = createSkippedExecution()
    mixed.items.push({
      ...createExecution("Failure", 103).items[0]!,
      ok: false,
    })
    mixed.statistics = { ...mixed.statistics, total: 1, failureCount: 1 }
    const fallback = mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(async (type, ...args) =>
      type === ModelSyncMessageTypes.TriggerAll
        ? { success: true, data: mixed }
        : fallback(type, ...args),
    )
    render(<ManagedSiteModelSync />)
    const run = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    await waitFor(() => expect(run).toBeEnabled())
    await user.click(run)
    await screen.findByText("Failure#103")
    expect(mockWarningToast).toHaveBeenCalledWith(
      expect.stringContaining("managedSiteModelSync:messages.skippedSummary"),
      expect.any(Object),
    )
    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    )
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      ModelSyncMessageTypes.TriggerSelected,
      expect.objectContaining({ resourceRefs: [pageRef(103)] }),
    )
    mockSendRuntimeMessage.mockClear()
    await act(async () => mockWarningToast.mock.calls[0]![1].action.onClick())
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      ModelSyncMessageTypes.TriggerSelected,
      expect.objectContaining({ resourceRefs: [pageRef(103)] }),
    )
  })

  it("can find currently excluded channels before running a sync", async () => {
    const user = userEvent.setup()
    await channelConfigStorage.setModelSyncExcluded(
      toManagedUpstreamResourceRef(pageRef(201)),
      true,
    )
    render(<ManagedSiteModelSync />)
    await screen.findByText("Alpha#101")
    await user.click(
      screen.getByRole("tab", {
        name: "managedSiteModelSync:execution.tabs.manual",
      }),
    )
    const filter = await screen.findByRole("button", {
      name: /managedSiteModelSync:execution.exclusions.showOnly/,
    })
    await waitFor(() => expect(filter).toBeEnabled())
    await user.click(filter)
    expect(await screen.findByText("Manual Alpha#201")).toBeVisible()
    expect(screen.queryByText("Manual Beta#202")).not.toBeInTheDocument()
    expect(
      screen.getByText(
        "managedSiteModelSync:execution.exclusions.excludedLabel",
      ),
    ).toBeVisible()
    await user.type(
      screen.getByPlaceholderText(
        "managedSiteModelSync:execution.manual.searchPlaceholder",
      ),
      "Beta",
    )
    expect(
      await screen.findByText("managedSiteModelSync:execution.empty.noResults"),
    ).toBeVisible()
    await user.click(filter)
    expect(await screen.findByText("Manual Beta#202")).toBeVisible()
  })

  it("blocks sync commands until an exclusion finishes saving", async () => {
    const user = userEvent.setup()
    const pending = createDeferred<void>()
    const save = vi
      .spyOn(channelConfigStorage, "setModelSyncExcluded")
      .mockReturnValueOnce(pending.promise)
    try {
      render(<ManagedSiteModelSync />)
      const row = (await screen.findByText("Alpha#101")).closest("tr")!
      const toggle = within(row).getByRole("switch")
      await waitFor(() => expect(toggle).toBeEnabled())
      await user.click(toggle)
      expect(toggle).toHaveAccessibleDescription(
        "managedSiteModelSync:execution.exclusions.autoSave",
      )
      expect(within(row).getByRole("status")).toHaveTextContent(
        "common:status.saving",
      )
      expect(toggle).toHaveAttribute("aria-busy", "true")
      expect(toast.success).not.toHaveBeenCalled()
      expect(
        screen.getByRole("button", {
          name: "managedSiteModelSync:execution.actions.runAll",
        }),
      ).toBeDisabled()
      expect(
        within(row).getByRole("button", {
          name: "managedSiteModelSync:execution.table.syncChannel",
        }),
      ).toBeDisabled()
      await act(async () => pending.resolve())
      await waitFor(() => expect(toggle).toBeEnabled())
      expect(within(row).queryByRole("status")).not.toBeInTheDocument()
      expect(toast.success).toHaveBeenCalledWith(
        "managedSiteModelSync:execution.exclusions.savedExcluded",
      )
    } finally {
      save.mockRestore()
    }
  })

  it("persists channel exclusions and still permits a deliberate single sync", async () => {
    const user = userEvent.setup()
    const ref = pageRef(101)
    await channelConfigStorage.setModelSyncExcluded(
      toManagedUpstreamResourceRef(ref),
      false,
    )
    const view = render(<ManagedSiteModelSync />)
    const row = (await screen.findByText("Alpha#101")).closest("tr")!
    const searchEntry = OPTIONS_SEARCH_REGISTRY.find(
      (item) => item.targetId === MODEL_SYNC_EXCLUSIONS_TARGET_ID,
    )
    expect(searchEntry?.pageId).toBe("managedSiteModelSync")
    expect(
      document.getElementById(MODEL_SYNC_EXCLUSIONS_TARGET_ID),
    ).toBeVisible()
    const toggle = within(row).getByRole("switch", {
      name: "managedSiteModelSync:execution.exclusions.toggle",
    })
    await waitFor(() => expect(toggle).toBeEnabled())
    await user.click(toggle)
    await waitFor(() => expect(toggle).toBeChecked())
    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteModelSync:execution.exclusions.savedExcluded",
    )
    expect(
      (await channelConfigStorage.getConfig(toManagedUpstreamResourceRef(ref)))
        .modelSyncExcluded,
    ).toBe(true)
    await user.click(
      within(row).getByRole("button", {
        name: "managedSiteModelSync:execution.table.syncChannel",
      }),
    )
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      ModelSyncMessageTypes.TriggerSelected,
      expect.objectContaining({ resourceRefs: [ref] }),
    )
    view.unmount()
    render(<ManagedSiteModelSync />)
    const restored = await screen.findAllByRole("switch", {
      name: "managedSiteModelSync:execution.exclusions.toggle",
    })
    await waitFor(() => expect(restored[0]).toBeChecked())
  })

  beforeEach(() => {
    vi.clearAllMocks()
    mockWithProtectionBypassUserCommand.mockImplementation(
      async (
        command: ProtectionBypassUserCommand,
        surface: ProtectionBypassSurface,
        work: (execution: unknown) => Promise<unknown>,
      ) => await work(userCommandExecution(command, surface)),
    )
    mockStartProductAnalyticsAction.mockReturnValue({
      complete: mockCompleteProductAnalyticsAction,
    })
    mockUseUserPreferencesContext.mockReturnValue({
      preferences: {
        managedSiteType: "new-api",
        newApi: {
          baseUrl: "https://admin.example",
          adminToken: "token",
          userId: "1",
        },
      },
      managedSiteType: "new-api",
    })
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: false,
                    message: "failed",
                    attempts: 2,
                    finishedAt: 1_700_000_000_000,
                    httpStatus: 500,
                  },
                  {
                    resourceRef: pageRef(102),
                    channelName: "Beta",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_001_000,
                  },
                ],
                statistics: {
                  total: 2,
                  successCount: 1,
                  failureCount: 1,
                  durationMs: 4000,
                  startedAt: 1_700_000_000_000,
                  endedAt: 1_700_000_004_000,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return {
              success: true,
              data: { nextScheduledAt: "2026-03-28T10:00:00.000Z" },
            }
          case ModelSyncMessageTypes.GetPreferences:
            return {
              success: true,
              data: { enableSync: true, intervalMs: 2 * 60 * 60 * 1000 },
            }
          case ModelSyncMessageTypes.TriggerSelected:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_005_000,
                  },
                ],
                statistics: {
                  total: 1,
                  successCount: 1,
                  failureCount: 0,
                  durationMs: 1000,
                  startedAt: 1_700_000_004_000,
                  endedAt: 1_700_000_005_000,
                },
              },
            }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [
                  { ref: pageRef(201), name: "Manual Alpha" },
                  { ref: pageRef(202), name: "Manual Beta" },
                ],
              },
            }
          default:
            return { success: true }
        }
      },
    )
  })

  it("loads history data, filters results, and runs selected rows", async () => {
    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText(
        "managedSiteModelSync:optionalGuidance.description",
      ),
    ).toBeVisible()
    expect(
      await screen.findByText(
        "managedSiteModelSync:execution.overview.enabled",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("Alpha#101")).toBeInTheDocument()
    expect(screen.getByText("Beta#102")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: /managedSiteModelSync:execution.filters.failed/,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText("Alpha#101")).toBeInTheDocument()
      expect(screen.queryByText("Beta#102")).not.toBeInTheDocument()
    })

    fireEvent.click(atIndex(screen.getAllByRole("checkbox"), 1))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        {
          resourceRefs: [pageRef(101)],
          protectionBypassExecution: modelSyncExecution,
        },
      )
    })
    expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledWith(
      "sync_managed_site_models",
      "options",
      expect.any(Function),
    )
    expect(toast.success).toHaveBeenCalled()
  })

  it.each([
    {
      messageType: ModelSyncMessageTypes.TriggerAll,
      pendingName: "managedSiteModelSync:execution.actions.runningAll",
      startName: "managedSiteModelSync:execution.actions.runAll",
      selectRow: false,
    },
    {
      messageType: ModelSyncMessageTypes.TriggerSelected,
      pendingName: "managedSiteModelSync:execution.actions.runningSelected",
      startName: "managedSiteModelSync:execution.actions.runSelected (1)",
      selectRow: true,
    },
    {
      messageType: ModelSyncMessageTypes.TriggerSelected,
      pendingName: "managedSiteModelSync:execution.actions.retryingFailed",
      startName: "managedSiteModelSync:execution.actions.retryFailed",
      selectRow: false,
    },
  ])(
    "keeps $startName busy through rejection cleanup and permits retry",
    async ({ messageType, pendingName, startName, selectRow }) => {
      const deferred = createDeferred<{ success: boolean }>()
      const originalImplementation =
        mockSendRuntimeMessage.getMockImplementation()!
      let actionAttempts = 0

      mockSendRuntimeMessage.mockImplementation(
        async (type: string, data?: any) => {
          if (type === messageType) {
            actionAttempts += 1
            if (actionAttempts === 1) return await deferred.promise
          }
          return await originalImplementation(type, data)
        },
      )

      render(<ManagedSiteModelSync />)
      expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

      if (selectRow) {
        fireEvent.click(atIndex(screen.getAllByRole("checkbox"), 1))
      }

      fireEvent.click(screen.getByRole("button", { name: startName }))

      await waitFor(() => {
        expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledWith(
          "sync_managed_site_models",
          "options",
          expect.any(Function),
        )
      })

      const pendingButton = screen.getByRole("button", { name: pendingName })
      expect(pendingButton).toBeDisabled()
      expect(pendingButton).toHaveAttribute("aria-busy", "true")
      const refreshButton = screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      })
      expect(refreshButton).toBeDisabled()
      expect(refreshButton).not.toHaveAttribute("aria-busy")
      fireEvent.click(pendingButton)
      expect(actionAttempts).toBe(1)

      deferred.reject(new Error("sync failed"))
      const restoredButton = await screen.findByRole("button", {
        name: startName,
      })
      expect(restoredButton).toBeEnabled()

      fireEvent.click(restoredButton)
      await waitFor(() => expect(actionAttempts).toBe(2))
    },
  )

  it("locks row sync controls while a bulk action promise is pending", async () => {
    const deferred = createDeferred<{ success: boolean }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerAll) {
          return await deferred.promise
        }
        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const runAllButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    const rowSyncButtons = screen.getAllByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    act(() => {
      runAllButton.click()
      atIndex(rowSyncButtons, 0).click()
    })

    const pendingRunAll = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runningAll",
    })
    expect(pendingRunAll).toHaveAttribute("aria-busy", "true")

    expect(rowSyncButtons).toHaveLength(2)
    for (const rowSyncButton of rowSyncButtons) {
      expect(rowSyncButton).toBeDisabled()
      expect(rowSyncButton).not.toHaveAttribute("aria-busy")
    }
    expect(
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.TriggerSelected,
      ),
    ).toHaveLength(0)

    deferred.reject(new Error("bulk sync failed"))
    expect(
      await screen.findByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    ).toBeEnabled()
  })

  it("locks bulk and manual controls while a row action promise is pending", async () => {
    const historyDeferred = createDeferred<{ success: boolean }>()
    const manualDeferred = createDeferred<{ success: boolean }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (
          type === ModelSyncMessageTypes.TriggerSelected &&
          data?.resourceRefs?.[0]?.resourceId === "101"
        ) {
          return await historyDeferred.promise
        }
        if (
          type === ModelSyncMessageTypes.TriggerSelected &&
          data?.resourceRefs?.[0]?.resourceId === "201"
        ) {
          return await manualDeferred.promise
        }
        return await originalImplementation(type, data)
      },
    )

    const { unmount } = render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const alphaRow = screen.getByText("Alpha#101").closest("tr")
    expect(alphaRow).toBeTruthy()
    fireEvent.click(within(alphaRow!).getByRole("checkbox"))

    const activeRowSync = within(alphaRow!).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    const lockedBulkButtons = [
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    ]
    act(() => {
      activeRowSync.click()
      for (const lockedBulkButton of lockedBulkButtons) {
        lockedBulkButton.click()
      }
    })

    await waitFor(() => {
      expect(mockWithProtectionBypassUserCommand).toHaveBeenCalledWith(
        "sync_managed_site_models",
        "options",
        expect.any(Function),
      )
    })

    expect(activeRowSync).toBeDisabled()
    expect(activeRowSync).toHaveAttribute("aria-busy", "true")

    const betaRow = screen.getByText("Beta#102").closest("tr")
    expect(betaRow).toBeTruthy()
    const lockedSiblingRowSync = within(betaRow!).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    expect(lockedSiblingRowSync).toBeDisabled()
    expect(lockedSiblingRowSync).not.toHaveAttribute("aria-busy")

    for (const lockedBulkButton of lockedBulkButtons) {
      expect(lockedBulkButton).toBeDisabled()
      expect(lockedBulkButton).not.toHaveAttribute("aria-busy")
    }

    expect(
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) =>
          type === ModelSyncMessageTypes.TriggerAll ||
          type === ModelSyncMessageTypes.TriggerFailedOnly,
      ),
    ).toHaveLength(0)
    expect(
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.TriggerSelected,
      ),
    ).toHaveLength(1)

    historyDeferred.reject(new Error("history row sync failed"))
    expect(
      await screen.findByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    ).toBeEnabled()
    unmount()

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)
    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()
    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))
    fireEvent.click(
      within(manualAlphaRow!).getByRole("button", {
        name: "managedSiteModelSync:execution.table.syncChannel",
      }),
    )

    const lockedManualRunSelected = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runSelected (1)",
    })
    const lockedManualRefresh = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.manual.refresh",
    })
    for (const lockedManualButton of [
      lockedManualRunSelected,
      lockedManualRefresh,
    ]) {
      expect(lockedManualButton).toBeDisabled()
      expect(lockedManualButton).not.toHaveAttribute("aria-busy")
      fireEvent.click(lockedManualButton)
    }

    expect(
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.TriggerSelected,
      ),
    ).toHaveLength(2)

    manualDeferred.reject(new Error("manual row sync failed"))
    expect(
      await screen.findByRole("button", {
        name: "managedSiteModelSync:execution.manual.refresh",
      }),
    ).toBeEnabled()
  })

  it("keeps a row action locked until its promise settles after non-running progress", async () => {
    const deferred = createDeferred<{ success: boolean }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (
          type === ModelSyncMessageTypes.TriggerSelected &&
          data?.resourceRefs?.[0]?.resourceId === "101"
        ) {
          return await deferred.promise
        }
        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const listener = addListener.mock.calls.at(-1)?.[0] as (
      message: any,
    ) => void
    expect(listener).toBeTypeOf("function")

    const alphaRow = screen.getByText("Alpha#101").closest("tr")
    expect(alphaRow).toBeTruthy()
    fireEvent.click(
      within(alphaRow!).getByRole("button", {
        name: "managedSiteModelSync:execution.table.syncChannel",
      }),
    )

    act(() => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: true,
          completed: 0,
          total: 1,
          failed: 0,
        },
      })
    })
    act(() => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: false,
          completed: 1,
          total: 1,
          failed: 0,
        },
      })
    })

    const activeRowSync = within(alphaRow!).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    expect(activeRowSync).toBeDisabled()
    expect(activeRowSync).toHaveAttribute("aria-busy", "true")

    const betaRow = screen.getByText("Beta#102").closest("tr")
    expect(betaRow).toBeTruthy()
    const lockedSiblingRowSync = within(betaRow!).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    expect(lockedSiblingRowSync).toBeDisabled()
    expect(lockedSiblingRowSync).not.toHaveAttribute("aria-busy")

    const lockedRunAll = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    expect(lockedRunAll).toBeDisabled()
    expect(lockedRunAll).not.toHaveAttribute("aria-busy")

    deferred.reject(new Error("row sync failed"))
    expect(
      await screen.findByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    ).toBeEnabled()
  })

  it("opens managed-site model sync settings from the title shortcut", async () => {
    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText(
        "managedSiteModelSync:execution.overview.enabled",
      ),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", { name: "common:labels.settings" }),
    )

    expect(mockOpenSettingsTab).toHaveBeenCalledWith("managedSite", {
      anchor: "managed-site-model-sync",
      preserveHistory: true,
    })
  })

  it("opens managed-site model sync settings from the disabled auto-sync prompt", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 0,
                  endedAt: 0,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return {
              success: true,
              data: { enableSync: false, intervalMs: 2 * 60 * 60 * 1000 },
            }
          case ModelSyncMessageTypes.ListChannels:
            return { success: true, data: { items: [] } }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText(
        "managedSiteModelSync:execution.overview.disabledHint",
      ),
    ).toBeInTheDocument()

    const configureButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.overview.enableAutoSync",
    })

    expect(configureButton).toHaveAttribute(
      "data-analytics-action",
      [
        PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
        PRODUCT_ANALYTICS_ACTION_IDS.OpenManagedSiteModelSyncSettings,
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
        PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      ].join(":"),
    )
    fireEvent.click(configureButton)

    expect(mockOpenSettingsTab).toHaveBeenCalledWith("managedSite", {
      anchor: "managed-site-model-sync",
      preserveHistory: true,
    })
  })

  it("shows a configuration empty state and skips model-sync loading when managed-site config is missing", async () => {
    mockUseUserPreferencesContext.mockReturnValue({
      preferences: {
        managedSiteType: "new-api",
        newApi: {
          baseUrl: "",
          adminToken: "",
          userId: "",
        },
      },
      managedSiteType: "new-api",
    })

    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText("common:status.configurationRequired"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("messages:newapi.configMissing"),
    ).toBeInTheDocument()
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
    expect(mockTrackProductAnalyticsActionCompleted).toHaveBeenCalledWith({
      ...actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.OpenManagedSiteModelSyncConfigRequired,
      ),
      result: PRODUCT_ANALYTICS_RESULTS.Skipped,
      insights: {
        managedSiteType: "new-api",
        targetKind: PRODUCT_ANALYTICS_TARGET_KINDS.ConfigRequired,
      },
    })
    expect(mockStartProductAnalyticsAction).not.toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.OpenManagedSiteModelSyncConfigRequired,
      ),
    )

    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.goToSettings" }),
    )

    expect(mockOpenSettingsTab).toHaveBeenCalledWith("managedSite", {
      preserveHistory: true,
    })
  })

  it("shows an unsupported empty state and skips model-sync loading for unsupported managed sites", async () => {
    mockUseUserPreferencesContext.mockReturnValue({
      preferences: {
        managedSiteType: "axonhub",
        axonHub: {
          baseUrl: "https://axon.example",
          email: "admin@example.com",
          password: "admin-password",
        },
      },
      managedSiteType: "axonhub",
    })

    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText(
        "managedSiteModelSync:execution.unsupported.title",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText("messages:managedSite.unsupportedModelSync"),
    ).toBeInTheDocument()
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("names Sub2API in the unsupported model-sync empty state", async () => {
    mockUseUserPreferencesContext.mockReturnValue({
      preferences: {
        managedSiteType: "sub2api",
        sub2apiManagedSite: {
          baseUrl: "https://sub2api.example.invalid",
          adminToken: "admin-api-key",
        },
      },
      managedSiteType: "sub2api",
    })

    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText(
        "managedSiteModelSync:execution.unsupported.title",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText("messages:managedSite.unsupportedModelSync"),
    ).toBeInTheDocument()
    expect(mockSendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("locks actions without attributing background reloads to manual refresh", async () => {
    const backgroundReload = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
    let lastExecutionCalls = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          lastExecutionCalls += 1
          if (lastExecutionCalls === 2) return await backgroundReload.promise
        }

        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const listener = addListener.mock.calls.at(-1)?.[0] as (
      message: any,
    ) => void
    expect(listener).toBeTypeOf("function")

    act(() => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: false,
          completed: 2,
          total: 2,
          failed: 0,
        },
      })
    })
    await waitFor(() => expect(lastExecutionCalls).toBe(2))

    const refreshButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.refresh",
    })
    expect(refreshButton).toBeDisabled()
    expect(refreshButton).not.toHaveAttribute("aria-busy")

    const runAllButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runAll",
    })
    expect(runAllButton).toBeDisabled()
    expect(runAllButton).not.toHaveAttribute("aria-busy")

    backgroundReload.resolve(
      await originalImplementation(ModelSyncMessageTypes.GetLastExecution),
    )
    await waitFor(() => expect(refreshButton).toBeEnabled())
  })

  it("keeps the current history snapshot rendered while a manual refresh is loading", async () => {
    let lastExecutionCalls = 0
    let resolveRefresh:
      ((value: { success: boolean; data: any }) => void) | undefined

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            lastExecutionCalls += 1

            if (lastExecutionCalls === 1) {
              return {
                success: true,
                data: {
                  items: [
                    {
                      resourceRef: pageRef(101),
                      channelName: "Alpha",
                      ok: false,
                      message: "failed",
                      attempts: 2,
                      finishedAt: 1_700_000_000_000,
                      httpStatus: 500,
                    },
                  ],
                  statistics: {
                    total: 1,
                    successCount: 0,
                    failureCount: 1,
                    durationMs: 4000,
                    startedAt: 1_700_000_000_000,
                    endedAt: 1_700_000_004_000,
                  },
                },
              }
            }

            return await new Promise<{ success: boolean; data: any }>(
              (resolve) => {
                resolveRefresh = resolve
              },
            )
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return {
              success: true,
              data: { nextScheduledAt: "2026-03-28T10:00:00.000Z" },
            }
          case ModelSyncMessageTypes.GetPreferences:
            return {
              success: true,
              data: { enableSync: true, intervalMs: 2 * 60 * 60 * 1000 },
            }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [
                  { ref: pageRef(201), name: "Manual Alpha" },
                  { ref: pageRef(202), name: "Manual Beta" },
                ],
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )

    await waitFor(() => {
      expect(lastExecutionCalls).toBe(2)
    })

    expect(screen.getByText("Alpha#101")).toBeInTheDocument()

    resolveRefresh?.({
      success: true,
      data: {
        items: [
          {
            resourceRef: pageRef(101),
            channelName: "Alpha",
            ok: true,
            attempts: 1,
            finishedAt: 1_700_000_005_000,
          },
        ],
        statistics: {
          total: 1,
          successCount: 1,
          failureCount: 0,
          durationMs: 1000,
          startedAt: 1_700_000_004_000,
          endedAt: 1_700_000_005_000,
        },
      },
    })

    await waitFor(() => {
      expect(screen.getByText("Alpha#101")).toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.queryByText("failed")).not.toBeInTheDocument()
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.RefreshManagedSiteModelSyncResults,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          itemCount: 1,
        },
      }),
    )
  })

  it("keeps manual refresh busy until every refresh request settles", async () => {
    const executionRefresh = createDeferred<{ success: boolean; data: any }>()
    const progressRefresh = createDeferred<{ success: boolean; data: any }>()
    const nextRunRefresh = createDeferred<{ success: boolean; data: any }>()
    const preferencesRefresh = createDeferred<{
      success: boolean
      data: any
    }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    const refreshedExecution = await originalImplementation(
      ModelSyncMessageTypes.GetLastExecution,
    )
    const attempts = new Map<string, number>()

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        const attempt = (attempts.get(type) ?? 0) + 1
        attempts.set(type, attempt)

        if (attempt > 1) {
          if (type === ModelSyncMessageTypes.GetLastExecution) {
            return await executionRefresh.promise
          }
          if (type === ModelSyncMessageTypes.GetProgress) {
            return await progressRefresh.promise
          }
          if (type === ModelSyncMessageTypes.GetNextRun) {
            return await nextRunRefresh.promise
          }
          if (type === ModelSyncMessageTypes.GetPreferences) {
            return await preferencesRefresh.promise
          }
        }

        return await originalImplementation(type, data)
      },
    )

    const user = userEvent.setup()
    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )

    const refreshingButton = screen.getByRole("button", {
      name: "common:status.refreshing",
    })
    expect(refreshingButton).toBeDisabled()
    expect(refreshingButton).toHaveAttribute("aria-busy", "true")

    executionRefresh.resolve(refreshedExecution)
    await waitFor(() =>
      expect(attempts.get(ModelSyncMessageTypes.GetPreferences)).toBe(2),
    )

    expect(
      screen.getByRole("button", { name: "common:status.refreshing" }),
    ).toHaveAttribute("aria-busy", "true")

    progressRefresh.resolve({
      success: true,
      data: {
        configFingerprint: currentConfigFingerprint(),
        isRunning: false,
        completed: 0,
        total: 0,
        failed: 0,
      },
    })
    nextRunRefresh.resolve({
      success: true,
      data: { nextScheduledAt: "2026-03-28T10:00:00.000Z" },
    })

    expect(
      screen.getByRole("button", { name: "common:status.refreshing" }),
    ).toHaveAttribute("aria-busy", "true")

    preferencesRefresh.resolve({
      success: true,
      data: { enableSync: true, intervalMs: 2 * 60 * 60 * 1000 },
    })

    const restoredRefresh = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.refresh",
    })
    expect(restoredRefresh).toBeEnabled()
  })

  it("keeps actions locked when a background reload outlives manual refresh", async () => {
    const manualExecution = createDeferred<{ success: boolean; data: any }>()
    const backgroundExecution = createDeferred<{
      success: boolean
      data: any
    }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    const refreshedExecution = await originalImplementation(
      ModelSyncMessageTypes.GetLastExecution,
    )
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
    let lastExecutionCalls = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          lastExecutionCalls += 1
          if (lastExecutionCalls === 2) return await manualExecution.promise
          if (lastExecutionCalls === 3) return await backgroundExecution.promise
        }

        return await originalImplementation(type, data)
      },
    )

    const user = userEvent.setup()
    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )
    expect(
      screen.getByRole("button", { name: "common:status.refreshing" }),
    ).toHaveAttribute("aria-busy", "true")

    const listener = addListener.mock.calls.at(-1)?.[0] as (
      message: any,
    ) => void
    expect(listener).toBeTypeOf("function")
    act(() => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: false,
          completed: 2,
          total: 2,
          failed: 0,
        },
      })
    })
    await waitFor(() => expect(lastExecutionCalls).toBe(3))

    manualExecution.resolve(refreshedExecution)

    const idleRefresh = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.refresh",
    })
    expect(idleRefresh).toBeDisabled()
    expect(idleRefresh).not.toHaveAttribute("aria-busy")

    backgroundExecution.resolve(refreshedExecution)
    await waitFor(() => expect(idleRefresh).toBeEnabled())
  })

  it("keeps the newest execution when same-context reloads resolve out of order", async () => {
    const manualRefresh = createDeferred<{ success: boolean; data: any }>()
    const runtimeReload = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
    let lastExecutionCalls = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          lastExecutionCalls += 1
          if (lastExecutionCalls === 2) return await manualRefresh.promise
          if (lastExecutionCalls === 3) return await runtimeReload.promise
        }

        return await originalImplementation(type, data)
      },
    )

    const user = userEvent.setup()
    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )
    await waitFor(() => expect(lastExecutionCalls).toBe(2))

    const listener = addListener.mock.calls.at(-1)?.[0] as (
      message: any,
    ) => void
    act(() => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: false,
          completed: 1,
          total: 1,
          failed: 0,
        },
      })
    })
    await waitFor(() => expect(lastExecutionCalls).toBe(3))

    runtimeReload.resolve({
      success: true,
      data: createExecution("Newest", 301),
    })
    expect(await screen.findByText("Newest#301")).toBeInTheDocument()

    manualRefresh.resolve({
      success: true,
      data: createExecution("Stale", 302),
    })

    const refreshButton = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.refresh",
    })
    expect(refreshButton).toBeEnabled()
    expect(screen.getByText("Newest#301")).toBeInTheDocument()
    expect(screen.queryByText("Stale#302")).not.toBeInTheDocument()
  })

  it("ignores an old execution response after the managed-site context changes", async () => {
    const oldContextLoad = createDeferred<{ success: boolean; data: any }>()
    const newContextLoad = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    let lastExecutionCalls = 0
    let context = {
      preferences: {
        managedSiteType: "new-api",
        newApi: {
          baseUrl: "https://admin.example",
          adminToken: "token",
          userId: "1",
        },
        veloera: {
          baseUrl: "https://veloera.example",
          adminToken: "token",
          userId: "2",
        },
      },
      managedSiteType: "new-api",
    }

    mockUseUserPreferencesContext.mockImplementation(() => context)
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          lastExecutionCalls += 1
          if (lastExecutionCalls === 1) return await oldContextLoad.promise
          if (lastExecutionCalls === 2) return await newContextLoad.promise
        }

        return await originalImplementation(type, data)
      },
    )

    const view = render(<ManagedSiteModelSync />)
    await waitFor(() => expect(lastExecutionCalls).toBe(1))

    context = {
      ...context,
      preferences: {
        ...context.preferences,
        managedSiteType: "Veloera",
      },
      managedSiteType: "Veloera",
    }
    view.rerender(
      <I18nextProvider i18n={testI18n}>
        <ManagedSiteModelSync />
      </I18nextProvider>,
    )
    await waitFor(() => expect(lastExecutionCalls).toBe(2))

    newContextLoad.resolve({
      success: true,
      data: createExecution("New Context", 401, {
        siteType: "Veloera",
        scopeKey: "https://veloera.example",
      }),
    })
    expect(await screen.findByText("New Context#401")).toBeInTheDocument()

    await act(async () => {
      oldContextLoad.resolve({
        success: true,
        data: createExecution("Old Context", 402),
      })
      await oldContextLoad.promise
    })

    expect(screen.queryByText("Old Context#402")).not.toBeInTheDocument()
    expect(screen.getByText("New Context#401")).toBeInTheDocument()
  })

  it("keeps a new-context sync locked when the old-context sync settles", async () => {
    const oldContextSync = createDeferred<{ success: boolean; data: any }>()
    const newContextSync = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    let triggerAllCalls = 0
    let lastExecutionCalls = 0
    let context = {
      preferences: {
        managedSiteType: "new-api",
        newApi: {
          baseUrl: "https://admin.example",
          adminToken: "token",
          userId: "1",
        },
        veloera: {
          baseUrl: "https://veloera.example",
          adminToken: "token",
          userId: "2",
        },
      },
      managedSiteType: "new-api",
    }

    mockUseUserPreferencesContext.mockImplementation(() => context)
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerAll) {
          triggerAllCalls += 1
          return await (triggerAllCalls === 1
            ? oldContextSync.promise
            : newContextSync.promise)
        }
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          lastExecutionCalls += 1
          if (lastExecutionCalls === 2) {
            return {
              success: true,
              data: createExecution("New Context", 501, {
                siteType: "Veloera",
                scopeKey: "https://veloera.example",
              }),
            }
          }
        }

        return await originalImplementation(type, data)
      },
    )

    const user = userEvent.setup()
    const view = render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )
    await waitFor(() => expect(triggerAllCalls).toBe(1))

    context = {
      ...context,
      preferences: {
        ...context.preferences,
        managedSiteType: "Veloera",
      },
      managedSiteType: "Veloera",
    }
    view.rerender(
      <I18nextProvider i18n={testI18n}>
        <ManagedSiteModelSync />
      </I18nextProvider>,
    )
    expect(await screen.findByText("New Context#501")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )
    await waitFor(() => expect(triggerAllCalls).toBe(2))

    await act(async () => {
      oldContextSync.resolve({
        success: true,
        data: createExecution("Old Sync", 502),
      })
      await oldContextSync.promise
    })

    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runningAll",
      }),
    ).toHaveAttribute("aria-busy", "true")
    expect(screen.queryByText("Old Sync#502")).not.toBeInTheDocument()

    newContextSync.resolve({
      success: true,
      data: createExecution("New Sync", 503, {
        siteType: "Veloera",
        scopeKey: "https://veloera.example",
      }),
    })
    expect(await screen.findByText("New Sync#503")).toBeInTheDocument()
  })

  it("retries the completed execution from its warning even after history refresh", async () => {
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    let history = createExecution("Alpha", 101)
    const failedExecution = createExecution("Beta", 102)
    atIndex(failedExecution.items, 0).ok = false
    failedExecution.statistics.successCount = 0
    failedExecution.statistics.failureCount = 1
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution)
          return { success: true, data: history }
        if (type === ModelSyncMessageTypes.TriggerAll)
          return { success: true, data: failedExecution }
        if (type === ModelSyncMessageTypes.TriggerSelected)
          return { success: true, data: createExecution("Beta", 102) }
        return await originalImplementation(type, data)
      },
    )
    const user = userEvent.setup()
    render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )
    await waitFor(() => expect(mockWarningToast).toHaveBeenCalledOnce())
    const retry = atIndex(mockWarningToast.mock.calls, 0)[1].action.onClick

    history = createExecution("Gamma", 103)
    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )
    expect(await screen.findByText("Gamma#103")).toBeInTheDocument()

    await act(async () => await retry())

    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      ModelSyncMessageTypes.TriggerSelected,
      {
        resourceRefs: [pageRef(102)],
        protectionBypassExecution: modelSyncExecution,
      },
    )
    expect(await screen.findByText("Beta#102")).toBeInTheDocument()
  })

  it("uses a warning toast when run-all completes with failed channels still present", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.TriggerAll:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_005_000,
                  },
                  {
                    resourceRef: pageRef(102),
                    channelName: "Beta",
                    ok: false,
                    message: "rate limited",
                    attempts: 2,
                    finishedAt: 1_700_000_006_000,
                  },
                ],
                statistics: {
                  total: 2,
                  successCount: 1,
                  failureCount: 1,
                  durationMs: 2000,
                  startedAt: 1_700_000_004_000,
                  endedAt: 1_700_000_006_000,
                },
              },
            }
          default:
            return {
              success: true,
              data:
                type === ModelSyncMessageTypes.GetLastExecution
                  ? {
                      items: [
                        {
                          resourceRef: pageRef(101),
                          channelName: "Alpha",
                          ok: false,
                          message: "failed",
                          attempts: 2,
                          finishedAt: 1_700_000_000_000,
                          httpStatus: 500,
                        },
                        {
                          resourceRef: pageRef(102),
                          channelName: "Beta",
                          ok: true,
                          attempts: 1,
                          finishedAt: 1_700_000_001_000,
                        },
                      ],
                      statistics: {
                        total: 2,
                        successCount: 1,
                        failureCount: 1,
                        durationMs: 4000,
                        startedAt: 1_700_000_000_000,
                        endedAt: 1_700_000_004_000,
                      },
                    }
                  : type === ModelSyncMessageTypes.GetProgress
                    ? {
                        isRunning: false,
                        completed: 0,
                        total: 0,
                        failed: 0,
                      }
                    : type === ModelSyncMessageTypes.GetNextRun
                      ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                      : type === ModelSyncMessageTypes.GetPreferences
                        ? {
                            enableSync: true,
                            intervalMs: 2 * 60 * 60 * 1000,
                          }
                        : type === ModelSyncMessageTypes.ListChannels
                          ? {
                              items: [
                                { ref: pageRef(201), name: "Manual Alpha" },
                                { ref: pageRef(202), name: "Manual Beta" },
                              ],
                            }
                          : undefined,
            }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )

    await waitFor(() => {
      expect(mockWarningToast).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.warning.syncCompletedWithFailures",
        expect.objectContaining({
          action: expect.objectContaining({
            label: "managedSiteModelSync:execution.actions.retryFailed",
          }),
        }),
      )
    })

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncAllManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        diagnostics: {
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          },
          execution: {
            retryAttempted: true,
            retryCount: 1,
          },
          outcome: {
            itemCount: 2,
            successCount: 1,
            failureCount: 1,
            skippedCount: 0,
            modelCount: 0,
          },
          failure: {
            category: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            stage: "execute",
            reason: "partial_success",
          },
        },
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          itemCount: 2,
          successCount: 1,
          failureCount: 1,
        },
      },
    )
    expect(toast.success).not.toHaveBeenCalled()
  })

  it("uses unscoped legacy route params for search without selecting a channel", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 1_700_000_000_000,
                  endedAt: 1_700_000_000_000,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: false, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [
                  { ref: pageRef(42), name: "Route Match" },
                  { ref: pageRef(99), name: "Other" },
                ],
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(
      <ManagedSiteModelSync
        routeParams={{ channelId: "42", tab: TAB_VALUE.manual }}
      />,
    )

    expect(await screen.findByText("Route Match#42")).toBeInTheDocument()
    const row = screen.getByText("Route Match#42").closest("tr")
    expect(row).toBeTruthy()
    expect(within(row!).getByRole("checkbox")).not.toBeChecked()
  })

  it("keeps legacy and foreign history visible without enabling retry", async () => {
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.GetLastExecution) {
          return {
            success: true,
            data: {
              items: [
                {
                  resourceRef: null,
                  legacyResourceId: "7",
                  channelName: "Legacy",
                  ok: false,
                  attempts: 1,
                  finishedAt: 1,
                },
                {
                  resourceRef: pageRef(7, {
                    scopeKey: "https://other.example",
                  }),
                  channelName: "Other site",
                  ok: false,
                  attempts: 1,
                  finishedAt: 1,
                },
              ],
              statistics: {
                total: 2,
                successCount: 0,
                failureCount: 2,
                durationMs: 0,
                startedAt: 1,
                endedAt: 1,
              },
            },
          }
        }
        return originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Legacy#")).toBeInTheDocument()
    expect(screen.getAllByText("7")).toHaveLength(2)
    for (const checkbox of screen.getAllByRole("checkbox"))
      expect(checkbox).toBeDisabled()
    expect(
      screen
        .getAllByRole("button", {
          name: "managedSiteModelSync:execution.table.syncChannel",
        })
        .every((button) => button.hasAttribute("disabled")),
    ).toBe(true)
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    ).toBeDisabled()
    expect(
      screen.getAllByText(
        "managedSiteModelSync:execution.table.resourceUnavailable",
      ),
    ).toHaveLength(2)
  })

  it("preselects and dispatches an opaque resource deep link with its full identity", async () => {
    const ref = pageRef("Provider/Key:Alpha")
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.ListChannels)
          return {
            success: true,
            data: { items: [{ ref, name: "Opaque channel" }] },
          }
        return originalImplementation(type, data)
      },
    )
    const user = userEvent.setup()
    render(
      <ManagedSiteModelSync
        routeParams={{ resourceRef: JSON.stringify(ref) }}
      />,
    )

    const row = (
      await screen.findByText("Opaque channel#Provider/Key:Alpha")
    ).closest("tr")!
    expect(within(row).getByRole("checkbox")).toBeChecked()
    await user.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    )
    expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
      ModelSyncMessageTypes.TriggerSelected,
      {
        resourceRefs: [ref],
        protectionBypassExecution: modelSyncExecution,
      },
    )
  })

  it.each([
    [
      "a different deployment",
      JSON.stringify(pageRef(201, { scopeKey: "https://other.example" })),
    ],
    ["malformed JSON", "{not-json"],
  ])(
    "clears a current selection when the deep link contains %s",
    async (_case, resourceRef) => {
      const view = render(
        <ManagedSiteModelSync
          routeParams={{ resourceRef: JSON.stringify(pageRef(201)) }}
        />,
      )
      const row = (await screen.findByText("Manual Alpha#201")).closest("tr")!
      expect(within(row).getByRole("checkbox")).toBeChecked()

      view.rerender(
        <I18nextProvider i18n={testI18n}>
          <ManagedSiteModelSync
            routeParams={{
              resourceRef,
            }}
          />
        </I18nextProvider>,
      )

      expect(await screen.findByRole("status")).toHaveTextContent(
        "managedSiteModelSync:execution.table.resourceUnavailable",
      )
      expect(within(row).getByRole("checkbox")).not.toBeChecked()
      expectRunSelectedHidden()
      expect(mockSendRuntimeMessage).not.toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        expect.anything(),
      )
    },
  )

  it.each<{
    label: string
    routeParams: Record<string, string>
    selected: boolean
  }>([
    {
      label: "scoped resource link",
      routeParams: { resourceRef: JSON.stringify(pageRef(201)) },
      selected: true,
    },
    {
      label: "legacy channel link",
      routeParams: { channelId: "201" },
      selected: false,
    },
    {
      label: "manual tab route",
      routeParams: { tab: TAB_VALUE.manual },
      selected: false,
    },
  ])(
    "restores the $label after the account changes within the deployment",
    async ({ routeParams, selected }) => {
      let context = mockUseUserPreferencesContext.getMockImplementation()!()
      mockUseUserPreferencesContext.mockImplementation(() => context)
      const view = render(<ManagedSiteModelSync routeParams={routeParams} />)
      const initialRow = (await screen.findByText("Manual Alpha#201")).closest(
        "tr",
      )!
      if (selected) {
        expect(within(initialRow).getByRole("checkbox")).toBeChecked()
      } else {
        expect(within(initialRow).getByRole("checkbox")).not.toBeChecked()
      }

      context = {
        ...context,
        preferences: {
          ...context.preferences,
          newApi: { ...context.preferences.newApi, userId: "2" },
        },
      }
      view.rerender(
        <I18nextProvider i18n={testI18n}>
          <ManagedSiteModelSync routeParams={routeParams} />
        </I18nextProvider>,
      )
      await waitFor(() =>
        expect(
          mockSendRuntimeMessage.mock.calls.filter(
            ([type]) => type === ModelSyncMessageTypes.ListChannels,
          ),
        ).toHaveLength(2),
      )

      const currentRow = (await screen.findByText("Manual Alpha#201")).closest(
        "tr",
      )!
      expect(
        screen.getByRole("tab", {
          name: "managedSiteModelSync:execution.tabs.manual",
          selected: true,
        }),
      ).toBeVisible()
      const runSelectedButton = screen.queryByRole("button", {
        name: `managedSiteModelSync:execution.actions.runSelected (${selected ? 1 : 0})`,
      })
      if (selected) {
        expect(within(currentRow).getByRole("checkbox")).toBeChecked()
        expect(runSelectedButton).toBeEnabled()
      } else {
        expect(within(currentRow).getByRole("checkbox")).not.toBeChecked()
        expect(runSelectedButton).not.toBeInTheDocument()
      }
      expect(mockSendRuntimeMessage).not.toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        expect.anything(),
      )
    },
  )

  it("shows an animated indicator while the manual tab loads channels", async () => {
    const pending = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.ListChannels) {
          return await pending.promise
        }
        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    const placeholder = await screen.findByText(
      "managedSiteModelSync:execution.manual.loading",
    )
    // The dashed placeholder has to look busy on its own, not only say so.
    expect(placeholder.querySelector("svg.animate-spin")).not.toBeNull()

    await act(async () => {
      pending.resolve({
        success: true,
        data: { items: [{ ref: pageRef(201), name: "Manual Alpha" }] },
      })
    })

    expect(await screen.findByText("Manual Alpha#201")).toBeVisible()
  })

  it("reloads and clears selection when the deployment URL changes within one site type", async () => {
    let context = mockUseUserPreferencesContext.getMockImplementation()!()
    mockUseUserPreferencesContext.mockImplementation(() => context)
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.ListChannels)
          return {
            success: true,
            data: {
              items: [
                {
                  ref: pageRef("same-id", {
                    scopeKey: context.preferences.newApi.baseUrl,
                  }),
                  name: "Selected resource",
                },
              ],
            },
          }
        return originalImplementation(type, data)
      },
    )
    const user = userEvent.setup()
    const view = render(
      <ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />,
    )
    const firstRow = (
      await screen.findByText("Selected resource#same-id")
    ).closest("tr")!
    await user.click(within(firstRow).getByRole("checkbox"))
    expect(within(firstRow).getByRole("checkbox")).toBeChecked()

    context = {
      ...context,
      preferences: {
        ...context.preferences,
        newApi: {
          ...context.preferences.newApi,
          baseUrl: "https://other.example",
        },
      },
    }
    view.rerender(
      <I18nextProvider i18n={testI18n}>
        <ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />
      </I18nextProvider>,
    )

    await waitFor(() =>
      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.ListChannels,
        ),
      ).toHaveLength(2),
    )
    const newRow = (
      await screen.findByText("Selected resource#same-id")
    ).closest("tr")!
    expect(within(newRow).getByRole("checkbox")).not.toBeChecked()
    expectRunSelectedHidden()
  })

  it.each([
    ["baseUrl", "https://other.example"],
    ["userId", "2"],
  ])(
    "ignores late progress, schedule, and settings responses after %s changes",
    async (field, value) => {
      let context = mockUseUserPreferencesContext.getMockImplementation()!()
      mockUseUserPreferencesContext.mockImplementation(() => context)
      const oldFingerprint = currentConfigFingerprint()
      const originalImplementation =
        mockSendRuntimeMessage.getMockImplementation()!
      const staleResponses = new Map<
        string,
        ReturnType<typeof createDeferred<{ success: true; data: unknown }>>
      >(
        [
          ModelSyncMessageTypes.GetProgress,
          ModelSyncMessageTypes.GetNextRun,
          ModelSyncMessageTypes.GetPreferences,
        ].map((type) => [
          type,
          createDeferred<{ success: true; data: unknown }>(),
        ]),
      )
      const attempts = new Map<string, number>()
      mockSendRuntimeMessage.mockImplementation(
        async (type: string, data?: unknown) => {
          const staleResponse = staleResponses.get(type)
          if (staleResponse) {
            const attempt = (attempts.get(type) ?? 0) + 1
            attempts.set(type, attempt)
            if (attempt === 1) return staleResponse.promise
          }
          return originalImplementation(type, data)
        },
      )
      const view = render(<ManagedSiteModelSync />)
      await waitFor(() => expect(attempts.size).toBe(3))

      context = {
        ...context,
        preferences: {
          ...context.preferences,
          newApi: { ...context.preferences.newApi, [field]: value },
        },
      }
      view.rerender(
        <I18nextProvider i18n={testI18n}>
          <ManagedSiteModelSync />
        </I18nextProvider>,
      )
      const currentSchedule = formatFullTime(
        new Date("2026-03-28T10:00:00.000Z"),
      )
      expect(await screen.findByText(currentSchedule)).toBeVisible()

      await act(async () => {
        staleResponses.get(ModelSyncMessageTypes.GetProgress)!.resolve({
          success: true,
          data: {
            configFingerprint: oldFingerprint,
            isRunning: true,
            completed: 1,
            total: 10,
            failed: 0,
          },
        })
        staleResponses.get(ModelSyncMessageTypes.GetNextRun)!.resolve({
          success: true,
          data: { nextScheduledAt: "2025-01-01T00:00:00.000Z" },
        })
        staleResponses.get(ModelSyncMessageTypes.GetPreferences)!.resolve({
          success: true,
          data: { enableSync: false, intervalMs: 60_000 },
        })
        await Promise.all(
          [...staleResponses.values()].map(({ promise }) => promise),
        )
      })

      expect(screen.getByText(currentSchedule)).toBeVisible()
      expect(
        screen.getByText("managedSiteModelSync:execution.overview.enabled"),
      ).toBeVisible()
      expect(
        screen.getByText("managedSiteModelSync:execution.overview.everyHours"),
      ).toBeVisible()
      expect(
        screen.getByRole("button", {
          name: "managedSiteModelSync:execution.actions.runAll",
        }),
      ).toBeEnabled()
    },
  )

  it.each([
    {
      tab: TAB_VALUE.history,
      messageType: ModelSyncMessageTypes.GetLastExecution,
      rowLabel: "Alpha#101",
      rejectOld: false,
    },
    {
      tab: TAB_VALUE.manual,
      messageType: ModelSyncMessageTypes.ListChannels,
      rowLabel: "Manual Alpha#201",
      rejectOld: false,
    },
    {
      tab: TAB_VALUE.manual,
      messageType: ModelSyncMessageTypes.ListChannels,
      rowLabel: "Manual Alpha#201",
      rejectOld: true,
    },
  ])(
    "keeps a new $tab refresh busy when the previous configuration's request settles (rejected: $rejectOld)",
    async ({ tab, messageType, rowLabel, rejectOld }) => {
      const user = userEvent.setup()
      let context = mockUseUserPreferencesContext.getMockImplementation()!()
      mockUseUserPreferencesContext.mockImplementation(() => context)
      const originalImplementation =
        mockSendRuntimeMessage.getMockImplementation()!
      const oldRefresh = createDeferred<unknown>()
      const newRefresh = createDeferred<unknown>()
      let requests = 0
      mockSendRuntimeMessage.mockImplementation(
        async (type: string, data?: unknown) => {
          if (type === messageType) {
            requests += 1
            if (requests === 2) return oldRefresh.promise
            if (requests === 4) return newRefresh.promise
          }
          return originalImplementation(type, data)
        },
      )
      const view = render(<ManagedSiteModelSync routeParams={{ tab }} />)
      expect(await screen.findByText(rowLabel)).toBeVisible()
      const refreshButton = () =>
        screen
          .getAllByRole("button", {
            name:
              tab === TAB_VALUE.manual
                ? "managedSiteModelSync:execution.manual.refresh"
                : "managedSiteModelSync:execution.actions.refresh",
          })
          .at(-1)!
      await user.click(refreshButton())
      await waitFor(() => expect(requests).toBe(2))

      context = {
        ...context,
        preferences: {
          ...context.preferences,
          newApi: { ...context.preferences.newApi, userId: "2" },
        },
      }
      view.rerender(
        <I18nextProvider i18n={testI18n}>
          <ManagedSiteModelSync routeParams={{ tab }} />
        </I18nextProvider>,
      )
      expect(await screen.findByText(rowLabel)).toBeVisible()
      await waitFor(() => expect(requests).toBe(3))
      await user.click(refreshButton())
      await waitFor(() => expect(requests).toBe(4))

      await act(async () => {
        if (rejectOld) {
          oldRefresh.reject(new Error("Old channel request failed"))
          await expect(oldRefresh.promise).rejects.toThrow(
            "Old channel request failed",
          )
        } else {
          oldRefresh.resolve(await originalImplementation(messageType))
          await oldRefresh.promise
        }
      })

      const refreshingButton = screen.getByRole("button", {
        name: "common:status.refreshing",
      })
      expect(refreshingButton).toHaveAttribute("aria-busy", "true")
      expect(refreshingButton).toBeDisabled()
      expect(toast.error).not.toHaveBeenCalled()
      expect(
        screen.queryByText("Old channel request failed"),
      ).not.toBeInTheDocument()
      await user.click(refreshingButton)
      expect(requests).toBe(4)

      await act(async () => {
        newRefresh.resolve(await originalImplementation(messageType))
        await newRefresh.promise
      })
      expect(refreshButton()).toBeEnabled()
      expect(refreshButton()).not.toHaveAttribute("aria-busy")
    },
  )

  it("ignores progress queried from a run owned by the previous configuration", async () => {
    let context = mockUseUserPreferencesContext.getMockImplementation()!()
    mockUseUserPreferencesContext.mockImplementation(() => context)
    const oldFingerprint = currentConfigFingerprint()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: unknown) => {
        if (
          type === ModelSyncMessageTypes.GetProgress &&
          context.preferences.newApi.userId === "2"
        ) {
          return {
            success: true,
            data: {
              configFingerprint: oldFingerprint,
              isRunning: true,
              completed: 1,
              total: 2,
              failed: 0,
            },
          }
        }
        return originalImplementation(type, data)
      },
    )
    const view = render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeVisible()

    context = {
      ...context,
      preferences: {
        ...context.preferences,
        newApi: { ...context.preferences.newApi, userId: "2" },
      },
    }
    view.rerender(
      <I18nextProvider i18n={testI18n}>
        <ManagedSiteModelSync />
      </I18nextProvider>,
    )
    expect(await screen.findByText("Alpha#101")).toBeVisible()
    expect(
      screen.queryByText("managedSiteModelSync:execution.status.running"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    ).toBeEnabled()
  })

  it("ignores delayed progress broadcasts and completion from the previous configuration", async () => {
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
    let context = mockUseUserPreferencesContext.getMockImplementation()!()
    mockUseUserPreferencesContext.mockImplementation(() => context)
    const oldFingerprint = currentConfigFingerprint()
    const view = render(<ManagedSiteModelSync />)
    expect(await screen.findByText("Alpha#101")).toBeVisible()
    const oldListener = addListener.mock.calls.at(-1)![0] as (
      message: unknown,
    ) => void

    context = {
      ...context,
      preferences: {
        ...context.preferences,
        newApi: { ...context.preferences.newApi, userId: "2" },
      },
    }
    view.rerender(
      <I18nextProvider i18n={testI18n}>
        <ManagedSiteModelSync />
      </I18nextProvider>,
    )
    expect(await screen.findByText("Alpha#101")).toBeVisible()
    const listener = addListener.mock.calls.at(-1)![0] as (
      message: unknown,
    ) => void
    const currentProgress = {
      configFingerprint: currentConfigFingerprint(),
      isRunning: true,
      completed: 1,
      total: 2,
      failed: 0,
      currentChannel: "Current task",
    }
    await act(async () => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: currentProgress,
      })
    })
    expect(await screen.findByText(/Current task/)).toBeVisible()
    const requestsBeforeStaleEvents = mockSendRuntimeMessage.mock.calls.length

    await act(async () => {
      for (const receive of [oldListener, listener]) {
        receive({
          type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
          payload: {
            ...currentProgress,
            configFingerprint: oldFingerprint,
            currentChannel: "Stale task",
          },
        })
        receive({
          type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
          payload: {
            ...currentProgress,
            configFingerprint: oldFingerprint,
            isRunning: false,
          },
        })
      }
    })

    expect(screen.getByText(/Current task/)).toBeVisible()
    expect(screen.queryByText(/Stale task/)).not.toBeInTheDocument()
    expect(mockSendRuntimeMessage).toHaveBeenCalledTimes(
      requestsBeforeStaleEvents,
    )

    await act(async () => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: { ...currentProgress, isRunning: false },
      })
    })
    expect(screen.queryByText(/Current task/)).not.toBeInTheDocument()
    expect(mockSendRuntimeMessage.mock.calls.length).toBeGreaterThan(
      requestsBeforeStaleEvents,
    )
  })

  it("uses route search params to prefilter both history and manual tabs", async () => {
    const user = userEvent.setup()

    render(<ManagedSiteModelSync routeParams={{ search: "  Beta  " }} />)

    expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument()
    expect(screen.getByText("Beta#102")).toBeInTheDocument()
    expect(screen.queryByText("Alpha#101")).not.toBeInTheDocument()
    expect(screen.getByRole("tablist")).toHaveAttribute(
      "data-slot",
      "tabs-list",
    )

    await user.click(
      screen.getByRole("tab", {
        name: "managedSiteModelSync:execution.tabs.manual",
      }),
    )

    expect(await screen.findByDisplayValue("Beta")).toBeInTheDocument()
    expect(screen.getByText("Manual Beta#202")).toBeInTheDocument()
    expect(screen.queryByText("Manual Alpha#201")).not.toBeInTheDocument()
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SelectManagedSiteModelSyncTab,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
        },
      }),
    )
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      manualPanelAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SearchManagedSiteModelSyncChannels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
        },
      }),
    )
  })

  it("shows the manual empty-state error when channel loading fails and recovers on reload", async () => {
    let channelLoadAttempt = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 1_700_000_000_000,
                  endedAt: 1_700_000_000_000,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: false, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            channelLoadAttempt += 1
            if (channelLoadAttempt === 1) {
              return {
                success: false,
                error: "Runtime request failed",
              }
            }
            return {
              success: true,
              data: {
                items: [{ ref: pageRef(301), name: "Recovered Channel" }],
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(
      await screen.findByText("Runtime request failed"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("settings:messages.runtimeRequestFailed"),
    ).not.toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith(
      "managedSiteModelSync:messages.error.loadFailed",
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.manual.reload",
      }),
    )

    expect(await screen.findByText("Recovered Channel#301")).toBeInTheDocument()
  })

  it("supports selecting all visible history rows and clearing them again", async () => {
    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: /managedSiteModelSync:execution.filters.failed/,
      }),
    )

    await waitFor(() => {
      expect(screen.queryByText("Beta#102")).not.toBeInTheDocument()
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.FilterManagedSiteModelSyncResults,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.History,
          statusKind: "error",
          itemCount: 1,
        },
      }),
    )

    const selectAllCheckbox = atIndex(screen.getAllByRole("checkbox"), 0)
    fireEvent.click(selectAllCheckbox)

    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeEnabled()

    const alphaRow = screen.getByText("Alpha#101").closest("tr")
    expect(alphaRow).toBeTruthy()

    fireEvent.click(within(alphaRow!).getByRole("checkbox"))
    expectRunSelectedHidden()

    fireEvent.click(selectAllCheckbox)
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeEnabled()

    fireEvent.click(selectAllCheckbox)
    expectRunSelectedHidden()

    fireEvent.click(selectAllCheckbox)
    clearSelectionFromDock()

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SelectAllManagedSiteModelSyncChannels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.History,
          mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
          selectedCount: 1,
          itemCount: 1,
        },
      }),
    )
  })

  it("filters history rows by channel id and failure message and shows a no-results state", async () => {
    render(<ManagedSiteModelSync />)

    const searchInput = (await screen.findByPlaceholderText(
      "managedSiteModelSync:execution.filters.searchPlaceholder",
    )) as HTMLInputElement

    fireEvent.change(searchInput, { target: { value: "102" } })
    await waitFor(() => {
      expect(screen.getByText("Beta#102")).toBeInTheDocument()
      expect(screen.queryByText("Alpha#101")).not.toBeInTheDocument()
    })

    fireEvent.change(searchInput, { target: { value: "failed" } })
    await waitFor(() => {
      expect(screen.getByText("Alpha#101")).toBeInTheDocument()
      expect(screen.queryByText("Beta#102")).not.toBeInTheDocument()
    })

    fireEvent.change(searchInput, { target: { value: "zzz" } })
    expect(
      await screen.findByText("managedSiteModelSync:execution.empty.noResults"),
    ).toBeInTheDocument()

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SearchManagedSiteModelSyncChannels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.History,
          itemCount: 0,
        },
      }),
    )
    expect(mockCompleteProductAnalyticsAction.mock.calls.flat()).not.toContain(
      "zzz",
    )
  })

  it("tracks history search again when a different keyword has the same result count", async () => {
    render(<ManagedSiteModelSync />)

    const searchInput = (await screen.findByPlaceholderText(
      "managedSiteModelSync:execution.filters.searchPlaceholder",
    )) as HTMLInputElement

    fireEvent.change(searchInput, { target: { value: "102" } })
    await waitFor(() => {
      expect(screen.getByText("Beta#102")).toBeInTheDocument()
      expect(screen.queryByText("Alpha#101")).not.toBeInTheDocument()
    })

    fireEvent.change(searchInput, { target: { value: "failed" } })
    await waitFor(() => {
      expect(screen.getByText("Alpha#101")).toBeInTheDocument()
      expect(screen.queryByText("Beta#102")).not.toBeInTheDocument()
    })

    await waitFor(() => {
      const searchCompletions = mockCompleteProductAnalyticsAction.mock.calls
        .map(([, options]) => options)
        .filter(
          (options: any) =>
            options?.insights?.sourceKind ===
              PRODUCT_ANALYTICS_SOURCE_KINDS.History &&
            options.insights.itemCount === 1,
        )

      expect(searchCompletions).toHaveLength(2)
    })
  })

  it("updates a single channel row with an inline failure result", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_001_000,
                  },
                ],
                statistics: {
                  total: 1,
                  successCount: 1,
                  failureCount: 0,
                  durationMs: 1000,
                  startedAt: 1_700_000_000_000,
                  endedAt: 1_700_000_001_000,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return {
              success: true,
              data: { nextScheduledAt: "2026-03-28T10:00:00.000Z" },
            }
          case ModelSyncMessageTypes.GetPreferences:
            return {
              success: true,
              data: { enableSync: true, intervalMs: 2 * 60 * 60 * 1000 },
            }
          case ModelSyncMessageTypes.TriggerSelected:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: false,
                    message: "rate limited",
                    attempts: 2,
                    finishedAt: 1_700_000_002_000,
                  },
                ],
                statistics: {
                  total: 1,
                  successCount: 0,
                  failureCount: 1,
                  durationMs: 1000,
                  startedAt: 1_700_000_001_000,
                  endedAt: 1_700_000_002_000,
                },
              },
            }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: { items: [] },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    fireEvent.click(
      screen.getByTitle("managedSiteModelSync:execution.table.syncChannel"),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.error.syncFailed",
      )
      expect(screen.getByText("rate limited")).toBeInTheDocument()
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncSingleManagedSiteModel,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
          },
          outcome: expect.objectContaining({
            itemCount: 1,
            successCount: 0,
            failureCount: 1,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
          selectedCount: 1,
          itemCount: 1,
          successCount: 0,
          failureCount: 1,
        },
      }),
    )
  })

  it("supports selecting and clearing all manual rows", async () => {
    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    expect(screen.getByText("Manual Beta#202")).toBeInTheDocument()

    fireEvent.change(
      screen.getByPlaceholderText(
        "managedSiteModelSync:execution.manual.searchPlaceholder",
      ),
      { target: { value: "Beta" } },
    )
    expect(screen.queryByText("Manual Alpha#201")).not.toBeInTheDocument()
    expect(screen.getByText("Manual Beta#202")).toBeInTheDocument()

    fireEvent.change(
      screen.getByPlaceholderText(
        "managedSiteModelSync:execution.manual.searchPlaceholder",
      ),
      { target: { value: "" } },
    )
    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()

    const listChannelCallsBeforeRefresh =
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.ListChannels,
      ).length
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.manual.refresh",
      }),
    )
    await waitFor(() => {
      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.ListChannels,
        ).length,
      ).toBeGreaterThan(listChannelCallsBeforeRefresh)
    })

    const selectAllCheckbox = atIndex(screen.getAllByRole("checkbox"), 0)
    fireEvent.click(selectAllCheckbox)

    const runSelectedButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runSelected (2)",
    })
    expect(runSelectedButton).toBeEnabled()
    expect(runSelectedButton).not.toHaveAttribute("data-analytics-action")

    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.manual.refresh",
      }),
    ).not.toHaveAttribute("data-analytics-action")

    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()

    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeEnabled()

    fireEvent.click(selectAllCheckbox)
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (2)",
      }),
    ).toBeEnabled()

    fireEvent.click(selectAllCheckbox)
    expectRunSelectedHidden()

    fireEvent.click(selectAllCheckbox)
    clearSelectionFromDock()

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SelectAllManagedSiteModelSyncChannels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        insights: {
          managedSiteType: "new-api",
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
          selectedCount: 2,
          itemCount: 2,
        },
      }),
    )
  })

  it("disables manual selected sync while progress is running", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 0,
                  endedAt: 0,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: true,
                completed: 1,
                total: 2,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: true, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [{ ref: pageRef(201), name: "Manual Alpha" }],
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()

    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()

    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))

    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeDisabled()
  })

  it("allows manual selected sync when progress loading is unavailable", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 0,
                  endedAt: 0,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            throw new Error("progress unavailable")
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: true, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [{ ref: pageRef(201), name: "Manual Alpha" }],
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()

    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()

    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))

    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeEnabled()
    expect(loggerMocks.error).toHaveBeenCalledWith(
      "Failed to load progress",
      expect.any(Error),
    )
  })

  it("runs selected manual channels and clears the manual selection after success", async () => {
    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()

    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()

    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    ).toBeEnabled()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        {
          resourceRefs: [pageRef(201)],
          protectionBypassExecution: modelSyncExecution,
        },
      )
    })

    expect(toast.success).toHaveBeenCalled()
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      manualPanelAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncSelectedManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          },
          outcome: expect.objectContaining({
            itemCount: 1,
            successCount: 1,
            failureCount: 0,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Selected,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Manual,
          selectedCount: 1,
          itemCount: 1,
          successCount: 1,
          failureCount: 0,
        },
      }),
    )
    expectRunSelectedHidden()
  })

  it("keeps manual run-selected busy through rejection cleanup and permits retry", async () => {
    const deferred = createDeferred<{ success: boolean }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    let actionAttempts = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerSelected) {
          actionAttempts += 1
          if (actionAttempts === 1) return await deferred.promise
        }
        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()
    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    )

    const pendingButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runningSelected",
    })
    expect(pendingButton).toBeDisabled()
    expect(pendingButton).toHaveAttribute("aria-busy", "true")
    const refreshButton = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.manual.refresh",
    })
    expect(refreshButton).toBeDisabled()
    expect(refreshButton).not.toHaveAttribute("aria-busy")
    fireEvent.click(pendingButton)
    expect(actionAttempts).toBe(1)

    deferred.reject(new Error("manual sync failed"))
    const restoredButton = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.actions.runSelected (1)",
    })
    expect(restoredButton).toBeEnabled()

    fireEvent.click(restoredButton)
    await waitFor(() => expect(actionAttempts).toBe(2))
  })

  it("distinguishes automatic channel loading from manual toolbar refresh", async () => {
    const automaticLoad = createDeferred<{ success: boolean; data: any }>()
    const manualRefresh = createDeferred<{ success: boolean; data: any }>()
    const originalImplementation =
      mockSendRuntimeMessage.getMockImplementation()!
    let channelLoadAttempts = 0

    mockSendRuntimeMessage.mockImplementation(
      async (type: string, data?: any) => {
        if (type === ModelSyncMessageTypes.ListChannels) {
          channelLoadAttempts += 1
          if (channelLoadAttempts === 1) return await automaticLoad.promise
          if (channelLoadAttempts === 2) return await manualRefresh.promise
        }
        return await originalImplementation(type, data)
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    const automaticallyLockedRefresh = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.manual.refresh",
    })
    expect(automaticallyLockedRefresh).toBeDisabled()
    expect(automaticallyLockedRefresh).not.toHaveAttribute("aria-busy")

    automaticLoad.resolve({
      success: true,
      data: { items: [{ ref: pageRef(201), name: "Manual Alpha" }] },
    })
    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    const manualAlphaRow = screen.getByText("Manual Alpha#201").closest("tr")
    expect(manualAlphaRow).toBeTruthy()
    fireEvent.click(within(manualAlphaRow!).getByRole("checkbox"))

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.manual.refresh",
      }),
    )

    const manuallyBusyRefresh = screen.getByRole("button", {
      name: "common:status.refreshing",
    })
    expect(manuallyBusyRefresh).toBeDisabled()
    expect(manuallyBusyRefresh).toHaveAttribute("aria-busy", "true")
    const lockedRunSelected = screen.getByRole("button", {
      name: "managedSiteModelSync:execution.actions.runSelected (1)",
    })
    expect(lockedRunSelected).toBeDisabled()
    expect(lockedRunSelected).not.toHaveAttribute("aria-busy")
    fireEvent.click(lockedRunSelected)
    expect(
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.TriggerSelected,
      ),
    ).toHaveLength(0)
    fireEvent.click(manuallyBusyRefresh)
    expect(channelLoadAttempts).toBe(2)

    manualRefresh.reject(new Error("refresh failed"))
    const restoredRefresh = await screen.findByRole("button", {
      name: "managedSiteModelSync:execution.manual.refresh",
    })
    expect(restoredRefresh).toBeEnabled()

    fireEvent.click(restoredRefresh)
    await waitFor(() => expect(channelLoadAttempts).toBe(3))
  })

  it("declares manual empty-state reload analytics metadata", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 0,
                  endedAt: 0,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return {
              success: true,
              data: { enableSync: true, intervalMs: 2 * 60 * 60 * 1000 },
            }
          case ModelSyncMessageTypes.ListChannels:
            return { success: true, data: { items: [] } }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(
      await screen.findByRole("button", {
        name: "managedSiteModelSync:execution.manual.reload",
      }),
    ).not.toHaveAttribute("data-analytics-action")
  })

  it("completes manual channel reload analytics without leaking backend error text", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            return {
              success: true,
              data: {
                items: [],
                statistics: {
                  total: 0,
                  successCount: 0,
                  failureCount: 0,
                  durationMs: 0,
                  startedAt: 0,
                  endedAt: 0,
                },
              },
            }
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: false, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: false,
              error: "raw backend channel load failure",
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(
      await screen.findByText("raw backend channel load failure"),
    ).toBeInTheDocument()
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      manualPanelAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.ReloadManagedSiteModelSyncChannels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      expect.objectContaining({
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: {
          managedSiteType: "new-api",
          itemCount: 0,
        },
      }),
    )
    expect(mockCompleteProductAnalyticsAction.mock.calls.flat()).not.toContain(
      "raw backend channel load failure",
    )
  })

  it.each([true, false])(
    "delegates all-channel inventory validation to the background even when page listing fails (success: %s)",
    async (success) => {
      const user = userEvent.setup()
      const defaultResponse = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation(
        async (type: string, data?: any) => {
          if (type === ModelSyncMessageTypes.ListChannels) {
            return { success: false, error: "Page inventory unavailable" }
          }
          if (type === ModelSyncMessageTypes.TriggerAll) {
            return success
              ? defaultResponse(ModelSyncMessageTypes.TriggerSelected, data)
              : { success: false, error: "Background inventory unavailable" }
          }
          return defaultResponse(type, data)
        },
      )
      render(<ManagedSiteModelSync />)
      await screen.findByText("Alpha#101")
      const listCallsBefore = mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.ListChannels,
      ).length
      await user.click(
        screen.getByRole("button", {
          name: "managedSiteModelSync:execution.actions.runAll",
        }),
      )
      await waitFor(() =>
        expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
          ModelSyncMessageTypes.TriggerAll,
          { protectionBypassExecution: modelSyncExecution },
        ),
      )
      if (success) {
        await waitFor(() => expect(toast.success).toHaveBeenCalled())
        expect(screen.queryByText("failed")).not.toBeInTheDocument()
      } else {
        await waitFor(() =>
          expect(toast.error).toHaveBeenCalledWith(
            "managedSiteModelSync:messages.error.syncFailed",
          ),
        )
        expect(screen.getByText("failed")).toBeInTheDocument()
      }
      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.ListChannels,
        ),
      ).toHaveLength(listCallsBefore)
    },
  )

  it("replaces the last execution snapshot when running all channels succeeds", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.TriggerAll:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(101),
                    channelName: "Alpha",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_006_000,
                  },
                  {
                    resourceRef: pageRef(102),
                    channelName: "Beta",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_006_500,
                  },
                ],
                statistics: {
                  total: 2,
                  successCount: 2,
                  failureCount: 0,
                  durationMs: 1500,
                  startedAt: 1_700_000_005_000,
                  endedAt: 1_700_000_006_500,
                },
              },
            }
          default:
            return {
              success: true,
              data:
                type === ModelSyncMessageTypes.GetLastExecution
                  ? {
                      items: [
                        {
                          resourceRef: pageRef(101),
                          channelName: "Alpha",
                          ok: false,
                          message: "failed",
                          attempts: 2,
                          finishedAt: 1_700_000_000_000,
                          httpStatus: 500,
                        },
                        {
                          resourceRef: pageRef(102),
                          channelName: "Beta",
                          ok: true,
                          attempts: 1,
                          finishedAt: 1_700_000_001_000,
                        },
                      ],
                      statistics: {
                        total: 2,
                        successCount: 1,
                        failureCount: 1,
                        durationMs: 4000,
                        startedAt: 1_700_000_000_000,
                        endedAt: 1_700_000_004_000,
                      },
                    }
                  : type === ModelSyncMessageTypes.GetProgress
                    ? { isRunning: false, completed: 0, total: 0, failed: 0 }
                    : type === ModelSyncMessageTypes.GetNextRun
                      ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                      : type === ModelSyncMessageTypes.GetPreferences
                        ? {
                            enableSync: true,
                            intervalMs: 2 * 60 * 60 * 1000,
                          }
                        : type === ModelSyncMessageTypes.ListChannels
                          ? {
                              items: [
                                { ref: pageRef(201), name: "Manual Alpha" },
                                { ref: pageRef(202), name: "Manual Beta" },
                              ],
                            }
                          : undefined,
            }
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("failed")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerAll,
        { protectionBypassExecution: modelSyncExecution },
      )
    })

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncAllManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          },
          outcome: expect.objectContaining({
            itemCount: 2,
            successCount: 2,
            failureCount: 0,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          itemCount: 2,
          successCount: 2,
          failureCount: 0,
        },
      }),
    )
    expect(toast.success).toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.queryByText("failed")).not.toBeInTheDocument()
    })
    expect(screen.getByText("Alpha#101")).toBeInTheDocument()
    expect(screen.getByText("Beta#102")).toBeInTheDocument()
  })

  it("reports skipped analytics when running all channels has no executable work", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerAll) {
          return {
            success: true,
            data: {
              items: [],
              statistics: {
                total: 0,
                successCount: 0,
                failureCount: 0,
                durationMs: 0,
                startedAt: 1_700_000_010_000,
                endedAt: 1_700_000_010_000,
              },
            },
          }
        }

        return {
          success: true,
          data:
            type === ModelSyncMessageTypes.GetLastExecution
              ? {
                  items: [
                    {
                      resourceRef: pageRef(101),
                      channelName: "Alpha",
                      ok: true,
                      attempts: 1,
                      finishedAt: 1_700_000_001_000,
                    },
                  ],
                  statistics: {
                    total: 1,
                    successCount: 1,
                    failureCount: 0,
                    durationMs: 1000,
                    startedAt: 1_700_000_000_000,
                    endedAt: 1_700_000_001_000,
                  },
                }
              : type === ModelSyncMessageTypes.GetProgress
                ? { isRunning: false, completed: 0, total: 0, failed: 0 }
                : type === ModelSyncMessageTypes.GetNextRun
                  ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                  : type === ModelSyncMessageTypes.GetPreferences
                    ? {
                        enableSync: true,
                        intervalMs: 2 * 60 * 60 * 1000,
                      }
                    : type === ModelSyncMessageTypes.ListChannels
                      ? {
                          items: [
                            { ref: pageRef(201), name: "Manual Alpha" },
                            { ref: pageRef(202), name: "Manual Beta" },
                          ],
                        }
                      : undefined,
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerAll,
        { protectionBypassExecution: modelSyncExecution },
      )
    })

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncAllManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
      expect.objectContaining({
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          },
          outcome: expect.objectContaining({
            itemCount: 0,
            successCount: 0,
            failureCount: 0,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.All,
          itemCount: 0,
          successCount: 0,
          failureCount: 0,
        },
      }),
    )
  })

  it("keeps the current execution snapshot when running all channels fails", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerAll) {
          return {
            success: false,
            error: "Runtime request failed",
          }
        }

        return {
          success: true,
          data:
            type === ModelSyncMessageTypes.GetLastExecution
              ? {
                  items: [
                    {
                      resourceRef: pageRef(101),
                      channelName: "Alpha",
                      ok: false,
                      message: "failed",
                      attempts: 2,
                      finishedAt: 1_700_000_000_000,
                      httpStatus: 500,
                    },
                    {
                      resourceRef: pageRef(102),
                      channelName: "Beta",
                      ok: true,
                      attempts: 1,
                      finishedAt: 1_700_000_001_000,
                    },
                  ],
                  statistics: {
                    total: 2,
                    successCount: 1,
                    failureCount: 1,
                    durationMs: 4000,
                    startedAt: 1_700_000_000_000,
                    endedAt: 1_700_000_004_000,
                  },
                }
              : type === ModelSyncMessageTypes.GetProgress
                ? { isRunning: false, completed: 0, total: 0, failed: 0 }
                : type === ModelSyncMessageTypes.GetNextRun
                  ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                  : type === ModelSyncMessageTypes.GetPreferences
                    ? {
                        enableSync: true,
                        intervalMs: 2 * 60 * 60 * 1000,
                      }
                    : type === ModelSyncMessageTypes.ListChannels
                      ? {
                          items: [
                            { ref: pageRef(201), name: "Manual Alpha" },
                            { ref: pageRef(202), name: "Manual Beta" },
                          ],
                        }
                      : undefined,
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("failed")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerAll,
        { protectionBypassExecution: modelSyncExecution },
      )
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.error.syncFailed",
      )
    })
    expect(toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("settings:messages.runtimeRequestFailed"),
    )

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncAllManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: {
          managedSiteType: "new-api",
        },
      },
    )
    expect(screen.getByText("failed")).toBeInTheDocument()
    expect(screen.getByText("Alpha#101")).toBeInTheDocument()
  })

  it("keeps selected history rows checked when a targeted sync fails", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerSelected) {
          return {
            success: false,
            error: "Runtime request failed",
          }
        }

        return {
          success: true,
          data:
            type === ModelSyncMessageTypes.GetLastExecution
              ? {
                  items: [
                    {
                      resourceRef: pageRef(101),
                      channelName: "Alpha",
                      ok: false,
                      message: "failed",
                      attempts: 2,
                      finishedAt: 1_700_000_000_000,
                      httpStatus: 500,
                    },
                    {
                      resourceRef: pageRef(102),
                      channelName: "Beta",
                      ok: true,
                      attempts: 1,
                      finishedAt: 1_700_000_001_000,
                    },
                  ],
                  statistics: {
                    total: 2,
                    successCount: 1,
                    failureCount: 1,
                    durationMs: 4000,
                    startedAt: 1_700_000_000_000,
                    endedAt: 1_700_000_004_000,
                  },
                }
              : type === ModelSyncMessageTypes.GetProgress
                ? { isRunning: false, completed: 0, total: 0, failed: 0 }
                : type === ModelSyncMessageTypes.GetNextRun
                  ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                  : type === ModelSyncMessageTypes.GetPreferences
                    ? {
                        enableSync: true,
                        intervalMs: 2 * 60 * 60 * 1000,
                      }
                    : type === ModelSyncMessageTypes.ListChannels
                      ? {
                          items: [
                            { ref: pageRef(201), name: "Manual Alpha" },
                            { ref: pageRef(202), name: "Manual Beta" },
                          ],
                        }
                      : undefined,
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const alphaRow = screen.getByText("Alpha#101").closest("tr")
    expect(alphaRow).toBeTruthy()

    fireEvent.click(within(alphaRow!).getByRole("checkbox"))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (1)",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        {
          resourceRefs: [pageRef(101)],
          protectionBypassExecution: modelSyncExecution,
        },
      )
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.error.syncFailed",
      )
    })
    expect(toast.error).not.toHaveBeenCalledWith(
      expect.stringContaining("settings:messages.runtimeRequestFailed"),
    )

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncSelectedManagedSiteModels,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: {
          managedSiteType: "new-api",
        },
      },
    )
    expect(within(alphaRow!).getByRole("checkbox")).toBeChecked()
    expect(screen.getByText("failed")).toBeInTheDocument()
  })

  it("retries failed rows and replaces them with the successful result", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        if (type === ModelSyncMessageTypes.TriggerSelected) {
          return {
            success: true,
            data: {
              items: [
                {
                  resourceRef: pageRef(101),
                  channelName: "Alpha",
                  ok: true,
                  attempts: 3,
                  finishedAt: 1_700_000_006_000,
                },
                {
                  resourceRef: pageRef(102),
                  channelName: "Beta",
                  ok: true,
                  attempts: 1,
                  finishedAt: 1_700_000_001_000,
                },
              ],
              statistics: {
                total: 2,
                successCount: 2,
                failureCount: 0,
                durationMs: 2000,
                startedAt: 1_700_000_004_000,
                endedAt: 1_700_000_006_000,
              },
            },
          }
        }

        return {
          success: true,
          data:
            type === ModelSyncMessageTypes.GetLastExecution
              ? {
                  items: [
                    {
                      resourceRef: pageRef(101),
                      channelName: "Alpha",
                      ok: false,
                      message: "failed",
                      attempts: 2,
                      finishedAt: 1_700_000_000_000,
                      httpStatus: 500,
                    },
                    {
                      resourceRef: pageRef(102),
                      channelName: "Beta",
                      ok: true,
                      attempts: 1,
                      finishedAt: 1_700_000_001_000,
                    },
                  ],
                  statistics: {
                    total: 2,
                    successCount: 1,
                    failureCount: 1,
                    durationMs: 4000,
                    startedAt: 1_700_000_000_000,
                    endedAt: 1_700_000_004_000,
                  },
                }
              : type === ModelSyncMessageTypes.GetProgress
                ? { isRunning: false, completed: 0, total: 0, failed: 0 }
                : type === ModelSyncMessageTypes.GetNextRun
                  ? { nextScheduledAt: "2026-03-28T10:00:00.000Z" }
                  : type === ModelSyncMessageTypes.GetPreferences
                    ? {
                        enableSync: true,
                        intervalMs: 2 * 60 * 60 * 1000,
                      }
                    : type === ModelSyncMessageTypes.ListChannels
                      ? {
                          items: [
                            { ref: pageRef(201), name: "Manual Alpha" },
                            { ref: pageRef(202), name: "Manual Beta" },
                          ],
                        }
                      : undefined,
        }
      },
    )

    render(<ManagedSiteModelSync />)

    expect(await screen.findByText("failed")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        {
          resourceRefs: [pageRef(101)],
          protectionBypassExecution: modelSyncExecution,
        },
      )
    })

    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      actionBarAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.RetryFailedManagedSiteModelSync,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.RetryFailed,
          },
          execution: expect.objectContaining({
            retryAttempted: true,
            retryCount: 2,
          }),
          outcome: expect.objectContaining({
            itemCount: 2,
            successCount: 2,
            failureCount: 0,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.RetryFailed,
          itemCount: 2,
          successCount: 2,
          failureCount: 0,
        },
      }),
    )
    expect(toast.success).toHaveBeenCalled()
    await waitFor(() => {
      expect(screen.queryByText("failed")).not.toBeInTheDocument()
    })
    expect(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    ).toBeDisabled()
  })

  it("creates the first execution snapshot from a manual single-channel sync", async () => {
    mockSendRuntimeMessage.mockImplementation(
      async (type: string, _data?: any) => {
        switch (type) {
          case ModelSyncMessageTypes.GetLastExecution:
            throw new Error("history unavailable")
          case ModelSyncMessageTypes.GetProgress:
            return {
              success: true,
              data: {
                configFingerprint: currentConfigFingerprint(),
                isRunning: false,
                completed: 0,
                total: 0,
                failed: 0,
              },
            }
          case ModelSyncMessageTypes.GetNextRun:
            return { success: true, data: { nextScheduledAt: null } }
          case ModelSyncMessageTypes.GetPreferences:
            return { success: true, data: { enableSync: false, intervalMs: 0 } }
          case ModelSyncMessageTypes.ListChannels:
            return {
              success: true,
              data: {
                items: [{ ref: pageRef(201), name: "Manual Alpha" }],
              },
            }
          case ModelSyncMessageTypes.TriggerSelected:
            return {
              success: true,
              data: {
                items: [
                  {
                    resourceRef: pageRef(201),
                    channelName: "Manual Alpha",
                    ok: true,
                    attempts: 1,
                    finishedAt: 1_700_000_005_000,
                  },
                ],
                statistics: {
                  total: 1,
                  successCount: 1,
                  failureCount: 0,
                  durationMs: 1000,
                  startedAt: 1_700_000_004_000,
                  endedAt: 1_700_000_005_000,
                },
              },
            }
          default:
            return { success: true }
        }
      },
    )

    render(<ManagedSiteModelSync routeParams={{ tab: TAB_VALUE.manual }} />)

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    expect(loggerMocks.error).toHaveBeenCalledWith(
      "Failed to load last execution",
      expect.any(Error),
    )

    fireEvent.click(
      screen.getByTitle("managedSiteModelSync:execution.table.syncChannel"),
    )

    await waitFor(() => {
      expect(mockSendRuntimeMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        {
          resourceRefs: [pageRef(201)],
          protectionBypassExecution: modelSyncExecution,
        },
      )
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith(
      resultsTableAnalyticsContext(
        PRODUCT_ANALYTICS_ACTION_IDS.SyncSingleManagedSiteModel,
      ),
    )
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      expect.objectContaining({
        diagnostics: expect.objectContaining({
          context: {
            managedSiteType: "new-api",
            mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
            sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
          },
          outcome: expect.objectContaining({
            itemCount: 1,
            successCount: 1,
            failureCount: 0,
            skippedCount: 0,
          }),
        }),
        insights: {
          managedSiteType: "new-api",
          mode: PRODUCT_ANALYTICS_MODE_IDS.Single,
          sourceKind: PRODUCT_ANALYTICS_SOURCE_KINDS.Row,
          selectedCount: 1,
          itemCount: 1,
          successCount: 1,
          failureCount: 0,
        },
      }),
    )
    expect(toast.success).toHaveBeenCalled()

    const user = userEvent.setup()

    await user.click(
      screen.getByRole("tab", {
        name: "managedSiteModelSync:execution.tabs.history",
      }),
    )

    expect(await screen.findByText("Manual Alpha#201")).toBeInTheDocument()
    expect(
      screen.queryByText("managedSiteModelSync:execution.empty.title"),
    ).not.toBeInTheDocument()
  })

  it("reacts to runtime progress events and reloads execution data when a sync completes", async () => {
    const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
    const removeListener = vi.spyOn(browser.runtime.onMessage, "removeListener")

    const { unmount } = render(<ManagedSiteModelSync />)

    expect(await screen.findByText("Alpha#101")).toBeInTheDocument()

    const listener = addListener.mock.calls.at(-1)?.[0] as (
      message: any,
    ) => void
    expect(listener).toBeTypeOf("function")

    const getLastExecutionCallsBefore =
      mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.GetLastExecution,
      ).length
    const getNextRunCallsBefore = mockSendRuntimeMessage.mock.calls.filter(
      ([type]) => type === ModelSyncMessageTypes.GetNextRun,
    ).length

    await act(async () => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: true,
          completed: 1,
          total: 2,
          failed: 0,
          currentChannel: "Manual Alpha",
        },
      })
    })

    expect(
      await screen.findByText("managedSiteModelSync:execution.status.running"),
    ).toBeInTheDocument()
    expect(screen.getByText(/Manual Alpha/)).toBeInTheDocument()

    await act(async () => {
      listener({
        type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
        payload: {
          configFingerprint: currentConfigFingerprint(),
          isRunning: false,
          completed: 2,
          total: 2,
          failed: 0,
        },
      })
    })

    await waitFor(() => {
      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.GetLastExecution,
        ).length,
      ).toBeGreaterThan(getLastExecutionCallsBefore)
      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.GetNextRun,
        ).length,
      ).toBeGreaterThan(getNextRunCallsBefore)
    })

    await waitFor(() => {
      expect(
        screen.queryByText("managedSiteModelSync:execution.status.running"),
      ).not.toBeInTheDocument()
    })

    unmount()
    expect(removeListener).toHaveBeenCalledWith(listener)
  })

  describe("progress snapshot acceptance", () => {
    const options = () => ({
      isConfigMissing: false,
      isModelSyncUnsupported: false,
      managedSiteConfigFingerprint: currentConfigFingerprint(),
      managedSiteType: "new-api" as const,
      refreshKey: 0,
    })
    const snapshot = (isRunning: boolean, completed: number) => ({
      configFingerprint: currentConfigFingerprint(),
      isRunning,
      completed,
      total: 2,
      failed: 0,
    })

    it.each(["running", "empty"])(
      "keeps a completed broadcast when an older %s query returns",
      async (kind) => {
        const pending = createDeferred<{ success: boolean; data: any }>()
        const original = mockSendRuntimeMessage.getMockImplementation()!
        mockSendRuntimeMessage.mockImplementation((type: string, data?: any) =>
          type === ModelSyncMessageTypes.GetProgress
            ? pending.promise
            : original(type, data),
        )
        const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
        const { result } = renderHook(() =>
          useManagedSiteModelSyncData(options()),
        )
        const listener = addListener.mock.calls.at(-1)![0]
        await act(async () => {
          listener(
            {
              type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
              payload: snapshot(true, 1),
            },
            {} as any,
            vi.fn(),
          )
          listener(
            {
              type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
              payload: snapshot(false, 2),
            },
            {} as any,
            vi.fn(),
          )
        })
        expect(result.current.progress).toEqual(snapshot(false, 2))
        await act(async () =>
          pending.resolve({
            success: true,
            data: kind === "running" ? snapshot(true, 0) : null,
          }),
        )
        expect(result.current.progress).toEqual(snapshot(false, 2))
        expect(result.current.requestGate.tryStart()).not.toBeNull()
      },
    )

    it("keeps the newest query result when earlier progress queries return later", async () => {
      const older = createDeferred<{ success: boolean; data: any }>()
      const newer = createDeferred<{ success: boolean; data: any }>()
      let attempt = 0
      const original = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation((type: string, data?: any) =>
        type === ModelSyncMessageTypes.GetProgress
          ? ++attempt === 1
            ? older.promise
            : newer.promise
          : original(type, data),
      )
      const { result, rerender } = renderHook(
        (props) => useManagedSiteModelSyncData(props),
        { initialProps: options() },
      )
      rerender({ ...options(), refreshKey: 1 })
      await act(async () =>
        newer.resolve({ success: true, data: snapshot(false, 2) }),
      )
      await act(async () =>
        older.resolve({ success: true, data: snapshot(true, 0) }),
      )
      expect(result.current.progress).toEqual(snapshot(false, 2))
    })

    it("does not invalidate a current query for an unrelated configuration broadcast", async () => {
      const pending = createDeferred<{ success: boolean; data: any }>()
      const original = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation((type: string, data?: any) =>
        type === ModelSyncMessageTypes.GetProgress
          ? pending.promise
          : original(type, data),
      )
      const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
      const { result } = renderHook(() =>
        useManagedSiteModelSyncData(options()),
      )
      await act(async () => {
        addListener.mock.calls.at(-1)![0](
          {
            type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
            payload: { ...snapshot(false, 2), configFingerprint: "other" },
          },
          {} as any,
          vi.fn(),
        )
        pending.resolve({ success: true, data: snapshot(true, 1) })
      })
      expect(result.current.progress).toEqual(snapshot(true, 1))
    })

    it("drops progress query failures after a current broadcast supersedes them", async () => {
      const pending = createDeferred<{ success: boolean; data: any }>()
      const original = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation((type: string, data?: any) =>
        type === ModelSyncMessageTypes.GetProgress
          ? pending.promise
          : original(type, data),
      )
      const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
      const { result } = renderHook(() =>
        useManagedSiteModelSyncData(options()),
      )
      await act(async () => {
        addListener.mock.calls.at(-1)![0](
          {
            type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
            payload: snapshot(false, 2),
          },
          {} as any,
          vi.fn(),
        )
        pending.reject(new Error("obsolete progress read"))
      })
      expect(result.current.progress).toEqual(snapshot(false, 2))
      expect(loggerMocks.error).not.toHaveBeenCalled()
    })

    it("invalidates pending progress queries and foreground request tokens on unmount", async () => {
      const pending = createDeferred<{ success: boolean; data: any }>()
      const original = mockSendRuntimeMessage.getMockImplementation()!
      mockSendRuntimeMessage.mockImplementation((type: string, data?: any) =>
        type === ModelSyncMessageTypes.GetProgress
          ? pending.promise
          : original(type, data),
      )
      const { result, unmount } = renderHook(() =>
        useManagedSiteModelSyncData(options()),
      )
      const gate = result.current.requestGate
      const token = gate.tryStart()!
      unmount()
      await act(async () =>
        pending.reject(new Error("unmounted progress read")),
      )
      expect(gate.isCurrent(token)).toBe(false)
      expect(loggerMocks.error).not.toHaveBeenCalled()
    })
  })

  it.each([
    [TAB_VALUE.history, PRODUCT_ANALYTICS_SOURCE_KINDS.History],
    [TAB_VALUE.manual, PRODUCT_ANALYTICS_SOURCE_KINDS.Manual],
  ])(
    "skips an out-of-date %s selection without sending a sync request",
    async (source, sourceKind) => {
      const config = {
        isConfigMissing: false,
        isModelSyncUnsupported: false,
        managedSiteConfigFingerprint: currentConfigFingerprint(),
        managedSiteType: "new-api" as const,
      }
      const selection = {
        historySelectedKeys: new Set(["stale-channel"]),
        manualSelectedKeys: new Set(["stale-channel"]),
        setHistorySelectedKeys: vi.fn(),
        setManualSelectedKeys: vi.fn(),
      }
      const { result } = renderHook(() =>
        useManagedSiteModelSyncCommands({
          ...config,
          data: useManagedSiteModelSyncData({ ...config, refreshKey: 0 }),
          canUseResource: () => true,
          selection,
        }),
      )

      await act(async () => result.current.handleRunSelected(source))

      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.error.noSelection",
      )
      expect(mockSendRuntimeMessage).not.toHaveBeenCalledWith(
        ModelSyncMessageTypes.TriggerSelected,
        expect.anything(),
      )
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        PRODUCT_ANALYTICS_RESULTS.Skipped,
        expect.objectContaining({
          insights: expect.objectContaining({ sourceKind, selectedCount: 0 }),
        }),
      )
    },
  )

  it("polls background progress while a sync is still running", async () => {
    vi.useFakeTimers()
    try {
      const addListener = vi.spyOn(browser.runtime.onMessage, "addListener")
      let progressSnapshot = {
        configFingerprint: currentConfigFingerprint(),
        isRunning: false,
        completed: 0,
        total: 0,
        failed: 0,
      }
      mockSendRuntimeMessage.mockImplementation(
        async (type: string, _data?: any) => {
          switch (type) {
            case ModelSyncMessageTypes.GetLastExecution:
              return {
                success: true,
                data: {
                  items: [],
                  statistics: {
                    total: 0,
                    successCount: 0,
                    failureCount: 0,
                    durationMs: 0,
                    startedAt: 0,
                    endedAt: 0,
                  },
                },
              }
            case ModelSyncMessageTypes.GetProgress:
              return {
                success: true,
                data: progressSnapshot,
              }
            case ModelSyncMessageTypes.GetNextRun:
              return { success: true, data: { nextScheduledAt: null } }
            case ModelSyncMessageTypes.GetPreferences:
              return {
                success: true,
                data: { enableSync: false, intervalMs: 0 },
              }
            case ModelSyncMessageTypes.ListChannels:
              return { success: true, data: { items: [] } }
            default:
              return { success: true }
          }
        },
      )

      render(<ManagedSiteModelSync />)

      await act(async () => {
        await vi.runOnlyPendingTimersAsync()
      })

      expect(addListener).toHaveBeenCalled()

      const listener = addListener.mock.calls.at(-1)?.[0] as (
        message: any,
      ) => void

      await act(async () => {
        listener({
          type: "MANAGED_SITE_MODEL_SYNC_PROGRESS",
          payload: {
            configFingerprint: currentConfigFingerprint(),
            isRunning: true,
            completed: 0,
            total: 361,
            failed: 0,
          },
        })
      })

      const getProgressCallsBefore = mockSendRuntimeMessage.mock.calls.filter(
        ([type]) => type === ModelSyncMessageTypes.GetProgress,
      ).length

      progressSnapshot = {
        configFingerprint: currentConfigFingerprint(),
        isRunning: true,
        completed: 5,
        total: 361,
        failed: 1,
      }

      await act(async () => {
        vi.advanceTimersByTime(5_000)
        await vi.runOnlyPendingTimersAsync()
      })

      expect(
        mockSendRuntimeMessage.mock.calls.filter(
          ([type]) => type === ModelSyncMessageTypes.GetProgress,
        ).length,
      ).toBeGreaterThan(getProgressCallsBefore)
    } finally {
      vi.useRealTimers()
    }
  })
})
