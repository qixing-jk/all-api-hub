import userEvent from "@testing-library/user-event"
import type { InputHTMLAttributes, ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import ManagedSiteModelSyncSettings from "~/features/BasicSettings/components/tabs/ManagedSite/modelSync/managedSiteModelSyncSettings"
import toast from "~/lib/notify"
import { modelMetadataService } from "~/services/models/modelMetadata"
import { sendModelSyncMessage } from "~/services/models/modelSync/messaging"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { ModelSyncMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import { pushWithinOptionsPage } from "~/utils/navigation/optionsPage"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "~~/tests/test-utils/render"

const {
  mockedUseUserPreferencesContext,
  mockUpdateNewApiModelSync,
  mockResetNewApiModelSyncConfig,
  mockStartProductAnalyticsAction,
  mockCompleteProductAnalyticsAction,
} = vi.hoisted(() => ({
  mockedUseUserPreferencesContext: vi.fn(),
  mockUpdateNewApiModelSync: vi.fn(),
  mockResetNewApiModelSyncConfig: vi.fn(),
  mockStartProductAnalyticsAction: vi.fn(),
  mockCompleteProductAnalyticsAction: vi.fn(),
}))

const TEST_IDS = vi.hoisted(() => ({
  filterViewMode: "filter-view-mode",
  filterCount: "filter-count",
  probeRulesSupported: "probe-rules-supported",
  allowedModelOptions: "allowed-model-options",
  allowedModelSelected: "allowed-model-selected",
}))

vi.mock("~/contexts/UserPreferencesContext", async (importOriginal) => {
  const actual =
    (await importOriginal()) as typeof import("~/contexts/UserPreferencesContext")

  return {
    ...actual,
    UserPreferencesProvider: ({ children }: { children: ReactNode }) =>
      children,
    useUserPreferencesContext: () => mockedUseUserPreferencesContext(),
  }
})

vi.mock("~/services/models/modelSync/messaging", async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import("~/services/models/modelSync/messaging")
    >()

  return {
    ...actual,
    sendModelSyncMessage: vi.fn(),
  }
})

vi.mock("~/services/models/modelMetadata", () => ({
  modelMetadataService: {
    initialize: vi.fn(),
    getAllMetadata: vi.fn(),
  },
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: mockStartProductAnalyticsAction,
}))

vi.mock("~/utils/navigation/optionsPage", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/utils/navigation/optionsPage")>()

  return { ...actual, pushWithinOptionsPage: vi.fn() }
})

vi.mock("~/utils/core/identifier", () => ({
  safeRandomUUID: vi.fn(() => "generated-filter-id"),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

vi.mock("~/components/SettingSection", () => ({
  SettingSection: ({
    children,
    title,
    description,
    onReset,
  }: {
    children: ReactNode
    title: string
    description: string
    onReset?: () => Promise<boolean>
  }) => (
    <section>
      <h2>{title}</h2>
      <p>{description}</p>
      <button onClick={() => void onReset?.()}>common:actions.reset</button>
      {children}
    </section>
  ),
}))

vi.mock("~/features/ManagedSiteModelSync/filters/ChannelFiltersEditor", () => ({
  default: ({
    filters,
    viewMode,
    jsonText,
    probeRulesSupported,
    onAddFilter,
    onMoveFilter,
    onRemoveFilter,
    onFieldChange,
    onChangeJsonText,
    onClickViewJson,
    onClickViewVisual,
  }: any) => (
    <div>
      <div data-testid={TEST_IDS.filterViewMode}>{viewMode}</div>
      <div data-testid={TEST_IDS.filterCount}>{filters.length}</div>
      <div data-testid={TEST_IDS.probeRulesSupported}>
        {String(Boolean(probeRulesSupported))}
      </div>
      <button onClick={onAddFilter}>add-filter</button>
      <button onClick={() => onAddFilter("probe")}>add-probe-filter</button>
      <button onClick={() => filters[0] && onMoveFilter(filters[0].id, "down")}>
        move-first-down
      </button>
      <button onClick={() => filters[0] && onRemoveFilter(filters[0].id)}>
        remove-filter
      </button>
      <button
        onClick={() =>
          filters[0] && onFieldChange(filters[0].id, "name", "Rule")
        }
      >
        set-first-name
      </button>
      <button
        onClick={() =>
          filters[0] && onFieldChange(filters[0].id, "pattern", "[")
        }
      >
        set-invalid-pattern
      </button>
      <button
        onClick={() =>
          filters[0] && onFieldChange(filters[0].id, "pattern", "^gpt")
        }
      >
        set-valid-pattern
      </button>
      <button
        onClick={() =>
          filters[0] && onFieldChange(filters[0].id, "isRegex", true)
        }
      >
        enable-regex
      </button>
      <button onClick={onClickViewJson}>view-json</button>
      <button onClick={onClickViewVisual}>view-visual</button>
      <textarea
        aria-label="json-text"
        value={jsonText}
        onChange={(event) => onChangeJsonText(event.target.value)}
      />
    </div>
  ),
}))

vi.mock("~/components/ui", async () => ({
  ...(await vi.importActual("~/components/ui/ActionGroup")),
  Button: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode
    onClick?: () => void
    disabled?: boolean
  }) => (
    <button disabled={disabled} onClick={() => onClick?.()}>
      {children}
    </button>
  ),
  WorkflowTransitionButton: ({
    children,
    onClick,
    disabled,
  }: {
    children: ReactNode
    onClick?: () => void
    disabled?: boolean
  }) => (
    <button disabled={disabled} onClick={() => onClick?.()}>
      {children}
    </button>
  ),
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CardItem: ({
    id,
    title,
    description,
    rightContent,
    children,
  }: {
    id?: string
    title?: ReactNode
    description?: ReactNode
    rightContent?: ReactNode
    children?: ReactNode
  }) => (
    <div data-card-id={id}>
      {title ? <div>{title}</div> : null}
      {description ? <div>{description}</div> : null}
      {rightContent}
      {children}
    </div>
  ),
  CardList: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  CompactMultiSelect: ({
    options,
    selected,
    onChange,
    disabled,
    loading,
  }: {
    options: Array<{ label: string }>
    selected: string[]
    onChange?: (value: string[]) => void
    disabled?: boolean
    loading?: boolean
  }) => (
    <div>
      <div data-testid={TEST_IDS.allowedModelOptions}>
        {options.map((option) => option.label).join(",")}
      </div>
      <div data-testid={TEST_IDS.allowedModelSelected}>
        {selected.join(",")}
      </div>
      <button
        disabled={disabled}
        aria-busy={loading}
        onClick={() => onChange?.(["gpt-4o", "claude-3-7-sonnet"])}
      >
        select-allowed-models
      </button>
    </div>
  ),
  Input: (props: InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  Modal: ({
    isOpen,
    children,
    footer,
    header,
    onClose,
  }: {
    isOpen: boolean
    children: ReactNode
    footer?: ReactNode
    header?: ReactNode
    onClose?: () => void
  }) =>
    isOpen ? (
      <div role="dialog">
        <button onClick={() => onClose?.()}>modal-close</button>
        {header}
        {children}
        {footer}
      </div>
    ) : null,
  Switch: ({
    checked,
    onChange,
  }: {
    checked: boolean
    onChange?: (checked: boolean) => void
  }) => (
    <input
      aria-label="managed-site-sync-enabled"
      checked={checked}
      onChange={(event) => onChange?.(event.currentTarget.checked)}
      type="checkbox"
    />
  ),
}))

const mockedSendModelSyncMessage =
  sendModelSyncMessage as unknown as ReturnType<typeof vi.fn>
const mockedModelMetadataService = modelMetadataService as unknown as {
  initialize: ReturnType<typeof vi.fn>
  getAllMetadata: ReturnType<typeof vi.fn>
}
const mockedPushWithinOptionsPage =
  pushWithinOptionsPage as unknown as ReturnType<typeof vi.fn>

const createContextValue = (overrides: Record<string, unknown> = {}) => ({
  preferences: {
    managedSiteModelSync: {
      enabled: true,
      interval: 24 * 60 * 60 * 1000,
      concurrency: 2,
      maxRetries: 2,
      channelProcessingTimeout: 0,
      rateLimit: { requestsPerMinute: 20, burst: 5 },
      allowedModels: ["existing-model"],
      globalChannelModelFilters: [],
    },
  },
  updateNewApiModelSync: mockUpdateNewApiModelSync,
  resetNewApiModelSyncConfig: mockResetNewApiModelSyncConfig,
  ...overrides,
})

const createDeferred = <T,>() => {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })

  return { promise, resolve, reject }
}

const preferenceWriteSuccess = () => ({
  ok: true,
  preferences: {},
})

const preferenceWriteFailure = () => ({
  ok: false,
  reason: { type: "storage-error", error: new Error("save failed") },
})

describe("ManagedSiteModelSyncSettings", () => {
  beforeEach(() => {
    vi.clearAllMocks()

    mockUpdateNewApiModelSync.mockResolvedValue(preferenceWriteSuccess())
    mockResetNewApiModelSyncConfig.mockResolvedValue(preferenceWriteSuccess())
    mockedUseUserPreferencesContext.mockReturnValue(createContextValue())

    mockedSendModelSyncMessage.mockResolvedValue({
      success: true,
      data: ["z-model", "a-model"],
    })

    mockedModelMetadataService.initialize.mockResolvedValue(undefined)
    mockedModelMetadataService.getAllMetadata.mockReturnValue([])
    mockStartProductAnalyticsAction.mockReturnValue({
      complete: mockCompleteProductAnalyticsAction,
    })
  })

  it("announces model loading and clears the status after retaining the selected models", async () => {
    const options = createDeferred<{ success: boolean; data: string[] }>()
    mockedSendModelSyncMessage.mockReturnValueOnce(options.promise)
    render(<ManagedSiteModelSyncSettings />)

    const status = screen.getByRole("status")
    expect(status).toHaveTextContent(
      "managedSiteModelSync:settings.allowedModelsLoading",
    )
    expect(status).toHaveAttribute("aria-live", "polite")
    expect(status).toHaveClass("sr-only")
    const selector = screen.getByRole("button", {
      name: "select-allowed-models",
    })
    expect(selector).toBeDisabled()
    expect(selector).toHaveAttribute("aria-busy", "true")

    await act(async () => options.resolve({ success: true, data: ["model-a"] }))
    expect(status).toBeEmptyDOMElement()
    expect(screen.getByTestId(TEST_IDS.allowedModelSelected)).toHaveTextContent(
      "existing-model",
    )
    expect(selector).toBeEnabled()
    expect(selector).not.toHaveAttribute("aria-busy", "true")
  })

  it("loads runtime model options and persists toggles, intervals, and allowed models", async () => {
    const options = createDeferred<{ success: boolean; data: string[] }>()
    mockedSendModelSyncMessage.mockReturnValueOnce(options.promise)
    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalledWith(
        ModelSyncMessageTypes.GetChannelUpstreamModelOptions,
      )
    })

    options.resolve({ success: true, data: ["z-model", "a-model"] })
    await waitFor(() => {
      expect(
        screen.getByTestId(TEST_IDS.allowedModelOptions),
      ).toHaveTextContent("a-model,z-model")
    })
    expect(screen.getByTestId(TEST_IDS.allowedModelSelected)).toHaveTextContent(
      "existing-model",
    )

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "select-allowed-models" }),
      ).not.toBeDisabled()
    })

    fireEvent.click(
      screen.getByRole("checkbox", { name: "managed-site-sync-enabled" }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({ enabled: false })
    })

    fireEvent.click(
      screen.getByRole("button", { name: "select-allowed-models" }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        allowedModels: ["gpt-4o", "claude-3-7-sonnet"],
      })
    })

    const intervalInput = screen.getByDisplayValue("24")
    fireEvent.change(intervalInput, { target: { value: "12" } })
    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalledWith({
      interval: 12 * 60 * 60 * 1000,
    })
    fireEvent.blur(intervalInput)

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        interval: 12 * 60 * 60 * 1000,
      })
    })

    expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
      enabled: false,
    })
    expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.UpdateManagedSiteModelSyncSettings,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteModelSync:messages.success.settingsSaved",
    )
  })

  it("saves numeric drafts on blur or Enter and restores invalid values", async () => {
    const user = userEvent.setup()
    render(<ManagedSiteModelSyncSettings />)

    const concurrencyInput = screen.getByRole("spinbutton", {
      name: "managedSiteModelSync:settings.concurrency",
    })
    fireEvent.change(concurrencyInput, { target: { value: "4" } })
    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalledWith({
      concurrency: 4,
    })

    await user.click(concurrencyInput)
    await user.keyboard("{Enter}")
    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        concurrency: 4,
      })
    })

    const maxRetriesInput = screen.getByRole("spinbutton", {
      name: "managedSiteModelSync:settings.maxRetries",
    })
    fireEvent.change(maxRetriesInput, { target: { value: "6" } })
    expect(toast.error).not.toHaveBeenCalled()
    fireEvent.blur(maxRetriesInput)

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteModelSync:messages.error.invalidSettingValue",
      )
      expect(maxRetriesInput).toHaveValue(2)
    })
    expect(maxRetriesInput).toHaveAttribute("placeholder", "2")
  })

  it("normalizes an unchanged numeric draft without saving", async () => {
    render(<ManagedSiteModelSyncSettings />)
    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })
    vi.clearAllMocks()

    const concurrencyInput = screen.getByRole("spinbutton", {
      name: "managedSiteModelSync:settings.concurrency",
    })
    fireEvent.change(concurrencyInput, { target: { value: "02" } })
    fireEvent.blur(concurrencyInput)

    await waitFor(() => expect(concurrencyInput).toHaveValue(2))
    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("persists concurrent rate-limit edits as independent nested patches", async () => {
    const requestsSave =
      createDeferred<ReturnType<typeof preferenceWriteSuccess>>()
    const burstSave =
      createDeferred<ReturnType<typeof preferenceWriteSuccess>>()
    mockUpdateNewApiModelSync
      .mockReturnValueOnce(requestsSave.promise)
      .mockReturnValueOnce(burstSave.promise)

    render(<ManagedSiteModelSyncSettings />)

    const requestsPerMinuteInput = screen.getByRole("spinbutton", {
      name: "managedSiteModelSync:settings.requestsPerMinute",
    })
    const burstInput = screen.getByRole("spinbutton", {
      name: "managedSiteModelSync:settings.burst",
    })

    fireEvent.change(requestsPerMinuteInput, { target: { value: "40" } })
    fireEvent.blur(requestsPerMinuteInput)

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenNthCalledWith(1, {
        rateLimit: { requestsPerMinute: 40 },
      })
    })

    fireEvent.change(burstInput, { target: { value: "8" } })
    fireEvent.blur(burstInput)

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenNthCalledWith(2, {
        rateLimit: { burst: 8 },
      })
    })

    requestsSave.resolve(preferenceWriteSuccess())
    burstSave.resolve(preferenceWriteSuccess())

    await waitFor(() => {
      expect(requestsPerMinuteInput).toBeEnabled()
      expect(burstInput).toBeEnabled()
    })
  })

  it("renders defaults when model-sync preferences have not been saved", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({ preferences: {} }),
    )

    render(<ManagedSiteModelSyncSettings />)
    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    expect(
      screen.getByRole("checkbox", { name: "managed-site-sync-enabled" }),
    ).not.toBeChecked()
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.interval",
      }),
    ).toHaveValue(24)
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.concurrency",
      }),
    ).toHaveValue(2)
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.maxRetries",
      }),
    ).toHaveValue(2)
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.channelProcessingTimeout",
      }),
    ).toHaveValue(0)
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.requestsPerMinute",
      }),
    ).toHaveValue(20)
    expect(
      screen.getByRole("spinbutton", {
        name: "managedSiteModelSync:settings.burst",
      }),
    ).toHaveValue(5)
  })

  it("honors an empty successful runtime model option list", async () => {
    mockedSendModelSyncMessage.mockResolvedValue({
      success: true,
      data: [],
    })
    mockedModelMetadataService.getAllMetadata.mockReturnValue([
      { id: "zeta-model" },
      { id: "alpha-model" },
    ])

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(
        screen.getByText("managedSiteModelSync:settings.allowedModelsHint"),
      ).toBeInTheDocument()
    })

    expect(mockedModelMetadataService.initialize).not.toHaveBeenCalled()
    expect(screen.getByTestId(TEST_IDS.allowedModelOptions)).toHaveTextContent(
      "",
    )
  })

  it("falls back to legacy newApiModelSync preferences when managedSiteModelSync is absent", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          newApiModelSync: {
            enabled: false,
            interval: 6 * 60 * 60 * 1000,
            concurrency: 4,
            maxRetries: 1,
            channelProcessingTimeout: 600,
            rateLimit: { requestsPerMinute: 35, burst: 9 },
            allowedModels: ["legacy-model"],
            globalChannelModelFilters: [
              {
                id: "legacy-filter",
                name: "Legacy",
                pattern: "^legacy",
                isRegex: true,
                action: "include",
                enabled: true,
                createdAt: 1,
                updatedAt: 1,
              },
            ],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    expect(
      screen.getByRole("checkbox", { name: "managed-site-sync-enabled" }),
    ).not.toBeChecked()
    expect(screen.getByDisplayValue("6")).toBeInTheDocument()
    expect(screen.getByDisplayValue("4")).toBeInTheDocument()
    expect(screen.getByDisplayValue("1")).toBeInTheDocument()
    expect(screen.getByDisplayValue("600")).toBeInTheDocument()
    expect(screen.getByDisplayValue("35")).toBeInTheDocument()
    expect(screen.getByDisplayValue("9")).toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.allowedModelSelected)).toHaveTextContent(
      "legacy-model",
    )
  })

  it("falls back to the default timeout when legacy preferences omit it", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          newApiModelSync: {
            enabled: true,
            interval: 6 * 60 * 60 * 1000,
            concurrency: 4,
            maxRetries: 1,
            rateLimit: { requestsPerMinute: 35, burst: 9 },
            allowedModels: [],
            globalChannelModelFilters: [],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    expect(screen.getByDisplayValue("0")).toBeInTheDocument()
  })

  it("falls back to model metadata when the runtime response is unsuccessful", async () => {
    mockedSendModelSyncMessage.mockResolvedValue({
      success: false,
      error: "runtime unavailable",
    })
    mockedModelMetadataService.getAllMetadata.mockReturnValue([
      { id: "zeta-model" },
      { id: "alpha-model" },
    ])

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedModelMetadataService.initialize).toHaveBeenCalledTimes(1)
    })

    expect(screen.getByTestId(TEST_IDS.allowedModelOptions)).toHaveTextContent(
      "alpha-model,zeta-model",
    )
    expect(
      screen.queryByText(
        "managedSiteModelSync:settings.allowedModelsLoadFailed",
      ),
    ).not.toBeInTheDocument()
  })

  it("shows a load error when both runtime and metadata fallback fail", async () => {
    mockedSendModelSyncMessage.mockRejectedValue(new Error("runtime down"))

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(
        screen.getByText(
          "managedSiteModelSync:settings.allowedModelsLoadFailed",
        ),
      ).toBeInTheDocument()
    })

    expect(screen.getByTestId(TEST_IDS.allowedModelOptions)).toHaveTextContent(
      "",
    )
  })

  it("ignores invalid numeric values outside the supported ranges", async () => {
    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    vi.clearAllMocks()

    const inputs = screen.getAllByRole("spinbutton")
    const [
      intervalInput,
      concurrencyInput,
      retriesInput,
      channelTimeoutInput,
      rpmInput,
      burstInput,
    ] = [
      atIndex(inputs, 0),
      atIndex(inputs, 1),
      atIndex(inputs, 2),
      atIndex(inputs, 3),
      atIndex(inputs, 4),
      atIndex(inputs, 5),
    ]

    fireEvent.change(intervalInput, { target: { value: "0" } })
    fireEvent.blur(intervalInput)
    await waitFor(() => expect(intervalInput).toHaveValue(24))
    fireEvent.change(concurrencyInput, { target: { value: "11" } })
    fireEvent.blur(concurrencyInput)
    await waitFor(() => expect(concurrencyInput).toHaveValue(2))
    fireEvent.change(retriesInput, { target: { value: "6" } })
    fireEvent.blur(retriesInput)
    await waitFor(() => expect(retriesInput).toHaveValue(2))
    fireEvent.change(channelTimeoutInput, { target: { value: "-1" } })
    fireEvent.blur(channelTimeoutInput)
    await waitFor(() => expect(channelTimeoutInput).toHaveValue(0))
    fireEvent.change(channelTimeoutInput, { target: { value: "43201" } })
    fireEvent.blur(channelTimeoutInput)
    await waitFor(() => expect(channelTimeoutInput).toHaveValue(0))
    fireEvent.change(rpmInput, { target: { value: "4" } })
    fireEvent.blur(rpmInput)
    await waitFor(() => expect(rpmInput).toHaveValue(20))
    fireEvent.change(burstInput, { target: { value: "21" } })
    fireEvent.blur(burstInput)
    await waitFor(() => expect(burstInput).toHaveValue(5))

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("persists valid numeric updates for concurrency, retries, timeout, and rate limits", async () => {
    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    vi.clearAllMocks()

    const inputs = screen.getAllByRole("spinbutton")
    const concurrencyInput = atIndex(inputs, 1)
    const retriesInput = atIndex(inputs, 2)
    const channelTimeoutInput = atIndex(inputs, 3)
    const rpmInput = atIndex(inputs, 4)
    const burstInput = atIndex(inputs, 5)

    fireEvent.change(concurrencyInput, { target: { value: "4" } })
    fireEvent.blur(concurrencyInput)
    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        concurrency: 4,
      })
    })

    fireEvent.change(retriesInput, { target: { value: "3" } })
    fireEvent.blur(retriesInput)
    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        maxRetries: 3,
      })
    })

    fireEvent.change(channelTimeoutInput, { target: { value: "15" } })
    fireEvent.blur(channelTimeoutInput)
    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        channelProcessingTimeout: 15,
      })
    })

    fireEvent.change(rpmInput, { target: { value: "30" } })
    fireEvent.blur(rpmInput)
    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        rateLimit: {
          requestsPerMinute: 30,
        },
      })
    })

    fireEvent.change(burstInput, { target: { value: "8" } })
    fireEvent.blur(burstInput)

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        rateLimit: {
          burst: 8,
        },
      })
    })
  })

  it("accepts zero as the no-limit timeout value", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            channelProcessingTimeout: 15,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: [],
            globalChannelModelFilters: [],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    vi.clearAllMocks()

    const channelTimeoutInput = atIndex(screen.getAllByRole("spinbutton"), 3)
    fireEvent.change(channelTimeoutInput, { target: { value: "0" } })
    fireEvent.blur(channelTimeoutInput)

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        channelProcessingTimeout: 0,
      })
    })
  })

  it("uses the shared anchor id for the timeout setting control", async () => {
    const { container } = render(<ManagedSiteModelSyncSettings />)

    await waitFor(() => {
      expect(mockedSendModelSyncMessage).toHaveBeenCalled()
    })

    expect(
      container.querySelector(
        '[data-card-id="managed-site-model-sync-channel-processing-timeout"]',
      ),
    ).toBeInTheDocument()
  })

  it("shows a save error when preference updates return false", async () => {
    mockUpdateNewApiModelSync.mockResolvedValue(preferenceWriteFailure())

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("checkbox", { name: "managed-site-sync-enabled" }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "settings:messages.saveSettingsFailed",
      )
    })

    expect(toast.success).not.toHaveBeenCalled()
  })

  it("shows a save error when preference updates throw", async () => {
    mockUpdateNewApiModelSync.mockRejectedValue(new Error("write failed"))

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("checkbox", { name: "managed-site-sync-enabled" }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "settings:messages.saveSettingsFailed",
      )
    })

    expect(toast.success).not.toHaveBeenCalled()
  })

  it("validates regex errors in the visual global filters editor before saving", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    fireEvent.click(screen.getByRole("button", { name: "add-filter" }))
    fireEvent.click(screen.getByRole("button", { name: "set-first-name" }))
    fireEvent.click(screen.getByRole("button", { name: "set-invalid-pattern" }))
    fireEvent.click(screen.getByRole("button", { name: "enable-regex" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.validationRegex",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("validates missing visual filter fields before saving", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    fireEvent.click(screen.getByRole("button", { name: "add-filter" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.validationName",
      )
    })

    fireEvent.click(screen.getByRole("button", { name: "set-first-name" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.validationPattern",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("validates and saves global channel filters from the JSON editor", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: '[{"pattern":"^gpt","isRegex":true}]',
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.jsonInvalid",
      )
    })

    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: JSON.stringify([
          {
            name: "  GPT include  ",
            description: "  keep chat models  ",
            pattern: "  ^gpt  ",
            isRegex: true,
            action: "exclude",
            enabled: false,
          },
        ]),
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [
          expect.objectContaining({
            id: "generated-filter-id",
            name: "GPT include",
            description: "keep chat models",
            pattern: "^gpt",
            isRegex: true,
            action: "exclude",
            enabled: false,
          }),
        ],
      })
    })

    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteChannels:modelRules.messages.saved",
    )
  })

  it("normalizes visual global probe filters before saving", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "add-probe-filter" }))
    fireEvent.click(screen.getByRole("button", { name: "set-first-name" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [
          expect.objectContaining({
            kind: "probe",
            name: "Rule",
            probeIds: ["text-generation"],
          }),
        ],
      })
    })

    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteChannels:modelRules.messages.saved",
    )
  })

  it("validates missing name for visual probe filters before saving", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "add-probe-filter" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.validationName",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
    expect(toast.success).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("keeps the global filters dialog open when saving preferences fails", async () => {
    mockUpdateNewApiModelSync.mockResolvedValue(preferenceWriteFailure())

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: JSON.stringify([
          {
            name: "Rule",
            pattern: "^gpt",
          },
        ]),
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "settings:messages.saveSettingsFailed",
      )
    })

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(toast.success).not.toHaveBeenCalledWith(
      "managedSiteChannels:modelRules.messages.saved",
    )
  })

  it("keeps JSON mode active when switching back with invalid JSON", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: "{invalid json",
      },
    })
    fireEvent.click(screen.getByRole("button", { name: "view-visual" }))

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.jsonInvalid",
      )
    })

    expect(screen.getByTestId(TEST_IDS.filterViewMode)).toHaveTextContent(
      "json",
    )
  })

  it("closes the global filters dialog when cancel is clicked outside a save", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "common:actions.cancel",
      }),
    )

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("falls back to empty JSON text when existing filters cannot be stringified", async () => {
    const circularFilter: any = {
      id: "circular-filter",
      name: "Rule",
      pattern: "^gpt",
      isRegex: true,
      action: "include",
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      description: "keep",
    }
    circularFilter.self = circularFilter

    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [circularFilter],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    expect(screen.getByLabelText("json-text")).toHaveValue("")
    expect(screen.getByTestId(TEST_IDS.filterCount)).toHaveTextContent("1")
  })

  it("falls back to empty JSON text when switching the dialog draft to JSON fails to stringify", async () => {
    const circularFilter: any = {
      id: "circular-filter",
      name: "Rule",
      pattern: "^gpt",
      isRegex: true,
      action: "include",
      enabled: true,
      createdAt: 1,
      updatedAt: 1,
      description: "keep",
    }
    circularFilter.self = circularFilter

    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [circularFilter],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))

    expect(screen.getByTestId(TEST_IDS.filterViewMode)).toHaveTextContent(
      "json",
    )
    expect(screen.getByLabelText("json-text")).toHaveValue("")
  })

  it("removes an existing visual filter and persists an empty filter set", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [
              {
                id: "existing-filter",
                name: "Rule",
                pattern: "^gpt",
                isRegex: true,
                action: "include",
                enabled: true,
                createdAt: 1,
                updatedAt: 1,
                description: "keep",
              },
            ],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.filterCount)).toHaveTextContent("1")

    fireEvent.click(screen.getByRole("button", { name: "remove-filter" }))

    expect(screen.getByTestId(TEST_IDS.filterCount)).toHaveTextContent("0")

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [],
      })
    })

    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteChannels:modelRules.messages.saved",
    )
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("persists reordered global visual filters in user-defined order", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [
              {
                id: "rule-1",
                name: "First",
                pattern: "^first",
                isRegex: true,
                action: "include",
                enabled: true,
                createdAt: 1,
                updatedAt: 1,
              },
              {
                id: "rule-2",
                name: "Second",
                pattern: "^second",
                isRegex: true,
                action: "exclude",
                enabled: true,
                createdAt: 2,
                updatedAt: 2,
              },
            ],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()
    expect(screen.getByTestId(TEST_IDS.filterCount)).toHaveTextContent("2")

    fireEvent.click(screen.getByRole("button", { name: "move-first-down" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [
          expect.objectContaining({
            id: "rule-2",
            name: "Second",
            pattern: "^second",
          }),
          expect.objectContaining({
            id: "rule-1",
            name: "First",
            pattern: "^first",
          }),
        ],
      })
    })

    expect(toast.success).toHaveBeenCalledWith(
      "managedSiteChannels:modelRules.messages.saved",
    )
  })

  it("keeps the dialog open when close is requested during an in-flight save", async () => {
    const deferredSave =
      createDeferred<ReturnType<typeof preferenceWriteSuccess>>()
    mockUpdateNewApiModelSync.mockReturnValue(deferredSave.promise)

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "add-filter" }))
    fireEvent.click(screen.getByRole("button", { name: "set-first-name" }))
    fireEvent.click(screen.getByRole("button", { name: "set-valid-pattern" }))
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByRole("button", {
          name: "common:actions.cancel",
        }),
      ).toBeDisabled()
    })

    fireEvent.click(screen.getByRole("button", { name: "modal-close" }))

    expect(screen.getByRole("dialog")).toBeInTheDocument()

    deferredSave.resolve(preferenceWriteSuccess())

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    })
  })

  it("switches blank JSON back to visual mode as an empty filter set", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [
              {
                id: "existing-filter",
                name: "Rule",
                pattern: "^gpt",
                isRegex: true,
                action: "include",
                enabled: true,
                createdAt: 1,
                updatedAt: 1,
                description: "keep",
              },
            ],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: "   ",
      },
    })
    fireEvent.click(screen.getByRole("button", { name: "view-visual" }))

    expect(screen.getByTestId(TEST_IDS.filterViewMode)).toHaveTextContent(
      "visual",
    )
    expect(screen.getByTestId(TEST_IDS.filterCount)).toHaveTextContent("0")

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [],
      })
    })
  })

  it("saves an empty filter set when the JSON editor contains only whitespace", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: "   ",
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(mockUpdateNewApiModelSync).toHaveBeenCalledWith({
        globalChannelModelFilters: [],
      })
    })
  })

  it("shows a save-failed toast when malformed persisted filter data breaks payload serialization", async () => {
    mockedUseUserPreferencesContext.mockReturnValue(
      createContextValue({
        preferences: {
          managedSiteModelSync: {
            enabled: true,
            interval: 24 * 60 * 60 * 1000,
            concurrency: 2,
            maxRetries: 2,
            rateLimit: { requestsPerMinute: 20, burst: 5 },
            allowedModels: ["existing-model"],
            globalChannelModelFilters: [
              {
                id: "broken-filter",
                name: "Rule",
                pattern: "^gpt",
                isRegex: true,
                action: "include",
                enabled: true,
                createdAt: 1,
                updatedAt: 1,
                description: {
                  trim: () => {
                    throw new Error("description exploded")
                  },
                },
              },
            ],
          },
        },
      }),
    )

    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.saveFailed",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
    expect(screen.getByRole("dialog")).toBeInTheDocument()
  })

  it("rejects JSON arrays that contain non-object items", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: "[null]",
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.jsonInvalid",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("rejects JSON items that omit the pattern field", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    expect(await screen.findByRole("dialog")).toBeInTheDocument()

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: '[{"name":"Rule"}]',
      },
    })

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.jsonInvalid",
      )
    })

    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it("rejects non-array JSON filter payloads before saving", async () => {
    render(<ManagedSiteModelSyncSettings />)

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:settings.globalChannelModelFiltersButton",
      }),
    )

    fireEvent.click(screen.getByRole("button", { name: "view-json" }))
    fireEvent.change(screen.getByLabelText("json-text"), {
      target: {
        value: '{"name":"Rule","pattern":"^gpt"}',
      },
    })
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteChannels:modelRules.actions.save",
      }),
    )

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "managedSiteChannels:modelRules.messages.jsonInvalid",
      )
    })

    expect(screen.getByRole("dialog")).toBeInTheDocument()
    expect(mockUpdateNewApiModelSync).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    "navigates to execution and reports settings reset success: %s",
    async (ok) => {
      if (!ok)
        mockResetNewApiModelSyncConfig.mockResolvedValueOnce({
          ok: false,
          error: new Error("Storage unavailable"),
        })
      render(<ManagedSiteModelSyncSettings />)

      fireEvent.click(
        screen.getByRole("button", {
          name: "managedSiteModelSync:settings.viewExecutionButton",
        }),
      )
      fireEvent.click(
        screen.getByRole("button", { name: "common:actions.reset" }),
      )

      await waitFor(() => {
        expect(mockResetNewApiModelSyncConfig).toHaveBeenCalledTimes(1)
      })

      expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenManagedSiteChannelModelSync,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(mockStartProductAnalyticsAction).toHaveBeenCalledWith({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
        actionId:
          PRODUCT_ANALYTICS_ACTION_IDS.UpdateManagedSiteModelSyncSettings,
        surfaceId:
          PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      })
      expect(mockCompleteProductAnalyticsAction).toHaveBeenCalledWith(
        ok
          ? PRODUCT_ANALYTICS_RESULTS.Success
          : PRODUCT_ANALYTICS_RESULTS.Failure,
      )
      expect(mockedPushWithinOptionsPage).toHaveBeenCalledWith(
        `#${MENU_ITEM_IDS.MANAGED_SITE_MODEL_SYNC}`,
      )
    },
  )
})
