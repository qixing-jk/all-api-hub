import userEvent from "@testing-library/user-event"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import { useApiCredentialProfilesController } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfilesController"
import toast from "~/lib/notify"
import { TelemetryRefreshSupersededError } from "~/services/apiCredentialProfiles/telemetry/contracts"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_API_TYPES,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_MODE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SOURCE_KINDS,
  PRODUCT_ANALYTICS_STATUS_KINDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
  PRODUCT_ANALYTICS_TELEMETRY_SOURCES,
  type ProductAnalyticsEntrypoint,
} from "~/services/productAnalytics/contracts"
import { SiteHealthStatus } from "~/types"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { act, render, renderHook, waitFor } from "~~/tests/test-utils/render"

const {
  completeProductAnalyticsActionMock,
  createProfileMock,
  deleteProfileMock,
  openInCherryStudioMock,
  openWithCredentialsMock,
  markGatewayGuidanceOnboardingCompletedMock,
  refreshTelemetryMock,
  startProductAnalyticsActionMock,
  tagStorageListTagsMock,
  trackProductAnalyticsActionCompletedMock,
  toastPromiseMock,
  updateProfileMock,
} = vi.hoisted(() => ({
  completeProductAnalyticsActionMock: vi.fn(),
  createProfileMock: vi.fn(),
  deleteProfileMock: vi.fn(),
  openInCherryStudioMock: vi.fn(),
  openWithCredentialsMock: vi.fn(),
  markGatewayGuidanceOnboardingCompletedMock: vi.fn(),
  refreshTelemetryMock: vi.fn(),
  startProductAnalyticsActionMock: vi.fn(),
  tagStorageListTagsMock: vi.fn(),
  trackProductAnalyticsActionCompletedMock: vi.fn(),
  toastPromiseMock: vi.fn(),
  updateProfileMock: vi.fn(),
}))

vi.mock("~/lib/notify", () => ({
  default: {
    error: vi.fn(),
    promise: (...args: unknown[]) => toastPromiseMock(...args),
    success: vi.fn(),
  },
}))

vi.mock("~/features/ManagedSiteChannels/editor/ChannelDialog", () => ({
  ChannelDialogProvider: ({ children }: { children: ReactNode }) => children,
  useChannelDialog: () => ({ openWithCredentials: openWithCredentialsMock }),
}))

vi.mock("~/contexts/UserPreferencesContext", () => ({
  useUserPreferencesContext: () => ({
    claudeCodeRouterApiKey: "",
    claudeCodeRouterBaseUrl: "",
    cliProxyApiBaseUrl: "",
    cliProxyApiManagementKey: "",
    markGatewayGuidanceOnboardingCompleted:
      markGatewayGuidanceOnboardingCompletedMock,
    managedSiteType: "new-api",
  }),
}))

vi.mock("~/contexts/FeatureGuidanceContext", () => ({
  useFeatureGuidanceContext: () => ({
    markGatewayGuidanceOnboardingCompleted:
      markGatewayGuidanceOnboardingCompletedMock,
  }),
}))

vi.mock("~/services/apiCredentialProfiles/telemetry", () => ({
  refreshApiCredentialProfileTelemetry: (...args: unknown[]) =>
    refreshTelemetryMock(...args),
}))

vi.mock("~/services/integrations/cherryStudio", () => ({
  OpenInCherryStudio: (...args: unknown[]) => openInCherryStudioMock(...args),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  startProductAnalyticsAction: (...args: unknown[]) =>
    startProductAnalyticsActionMock(...args),
  trackProductAnalyticsActionCompleted: (...args: unknown[]) =>
    trackProductAnalyticsActionCompletedMock(...args),
}))

vi.mock("~/services/managedSites/utils/managedSite", () => ({
  getManagedSiteLabel: () => "New API",
}))

vi.mock("~/services/tags/tagStorage", () => ({
  tagStorage: {
    listTags: () => tagStorageListTagsMock(),
  },
}))

vi.mock("~/hooks/verification/useVerificationResultHistorySummaries", () => ({
  useLatestProfileVerificationSummaries: () => ({ summariesByKey: {} }),
}))

vi.mock("~/utils/browser/runtimeMessages", async () => {
  const actual = await vi.importActual<
    typeof import("~/utils/browser/runtimeMessages")
  >("~/utils/browser/runtimeMessages")

  return { ...actual, onRuntimeMessage: () => () => {} }
})

vi.mock("~/utils/navigation", () => ({
  openModelsPage: vi.fn(),
}))

vi.mock(
  "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfiles",
  () => ({
    useApiCredentialProfiles: () => ({
      createProfile: createProfileMock,
      deleteProfile: deleteProfileMock,
      isLoading: false,
      profiles: [],
      updateProfile: updateProfileMock,
    }),
  }),
)

function buildProfile(): ApiCredentialProfile {
  return {
    id: "profile-1",
    name: "Profile",
    apiType: "openai-compatible",
    baseUrl: "https://api.example.com",
    apiKey: "sk-profile",
    tagIds: [],
    notes: "",
    telemetryConfig: { mode: "auto" },
    createdAt: 1,
    updatedAt: 1,
  }
}

function renderController() {
  return renderHook(() => useApiCredentialProfilesController(), {
    withReleaseUpdateStatusProvider: false,
    withThemeProvider: false,
    withUserPreferencesProvider: false,
  })
}

function renderScopedController(entrypoint: ProductAnalyticsEntrypoint) {
  let controller: ReturnType<typeof useApiCredentialProfilesController>

  function ControllerProbe({ children }: { children?: ReactNode }) {
    controller = useApiCredentialProfilesController()
    return <>{children}</>
  }

  render(
    <ProductAnalyticsScope entrypoint={entrypoint}>
      <ControllerProbe />
    </ProductAnalyticsScope>,
    {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    },
  )

  return {
    get current() {
      return controller
    },
  }
}

describe("useApiCredentialProfilesController", () => {
  it("reports a superseded refresh as skipped without a refreshed notification", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    refreshTelemetryMock.mockRejectedValueOnce(
      new TelemetryRefreshSupersededError(),
    )
    toastPromiseMock.mockImplementation(
      async (
        promise: Promise<unknown>,
        options: { error: (error: unknown) => string },
      ) => {
        try {
          await promise
        } catch (error) {
          expect(options.error(error)).toBe(
            "apiCredentialProfiles:telemetry.messages.refreshSuperseded",
          )
          throw error
        }
      },
    )
    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })
    await act(async () => {
      await result.current.handleRefreshTelemetry(buildProfile())
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
    )
    expect(result.current.refreshingTelemetryProfileIds).toEqual([])
  })
  beforeEach(() => {
    completeProductAnalyticsActionMock.mockReset()
    createProfileMock.mockReset()
    deleteProfileMock.mockReset()
    markGatewayGuidanceOnboardingCompletedMock.mockReset()
    openInCherryStudioMock.mockReset()
    openWithCredentialsMock.mockReset()
    refreshTelemetryMock.mockReset()
    startProductAnalyticsActionMock.mockReset()
    startProductAnalyticsActionMock.mockReturnValue({
      complete: completeProductAnalyticsActionMock,
    })
    tagStorageListTagsMock.mockReset()
    trackProductAnalyticsActionCompletedMock.mockReset()
    toastPromiseMock.mockReset()
    updateProfileMock.mockReset()
  })

  it("shows shared copy feedback when the clipboard rejects a profile API key", async () => {
    userEvent.setup()
    const writeText = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("Clipboard unavailable"))
    tagStorageListTagsMock.mockResolvedValue([])
    const { result } = renderController()
    const profile = buildProfile()

    try {
      act(() => result.current.handleCopyApiKey(profile))

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("common:feedback.copyFailed"),
      )
      expect(writeText).toHaveBeenCalledWith(profile.apiKey)
      expect(toast.success).not.toHaveBeenCalled()
    } finally {
      writeText.mockRestore()
    }
  })

  it("passes telemetry config through create and update flows", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    createProfileMock.mockResolvedValue(buildProfile())
    updateProfileMock.mockResolvedValue(buildProfile())

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    await act(async () => {
      await result.current.handleSave({
        name: "Custom",
        apiType: "openai-compatible",
        baseUrl: "https://custom.example.com",
        apiKey: "sk-custom",
        tagIds: [],
        notes: "",
        expiresAt: 1796083200000,
        telemetryConfig: {
          mode: "customReadOnlyEndpoint",
          customEndpoint: {
            endpoint: "/usage",
            jsonPaths: {
              balanceUsd: "data.balance",
            },
          },
        },
      })
    })

    expect(createProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        expiresAt: 1796083200000,
        telemetryConfig: {
          mode: "customReadOnlyEndpoint",
          customEndpoint: {
            endpoint: "/usage",
            jsonPaths: {
              balanceUsd: "data.balance",
            },
          },
        },
      }),
    )

    await act(async () => {
      await result.current.handleSave({
        id: "profile-1",
        name: "Disabled",
        apiType: "openai-compatible",
        baseUrl: "https://disabled.example.com",
        apiKey: "sk-disabled",
        tagIds: [],
        notes: "",
        telemetryConfig: { mode: "disabled" },
      })
    })

    expect(updateProfileMock).toHaveBeenCalledWith(
      "profile-1",
      expect.objectContaining({
        telemetryConfig: { mode: "disabled" },
      }),
    )
  })

  it("forwards the source page URL on create and update", async () => {
    createProfileMock.mockResolvedValue(buildProfile())
    tagStorageListTagsMock.mockResolvedValue([])
    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    const common = {
      name: "Shared",
      apiType: "openai-compatible" as const,
      baseUrl: "https://shared.example.com",
      apiKey: "sk-shared",
      tagIds: [] as string[],
      notes: "",
      sourceUrl: "https://forum.example.com/t/9?p=2",
    }

    await act(async () => {
      await result.current.handleSave(common)
    })
    expect(createProfileMock).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceUrl: "https://forum.example.com/t/9?p=2",
      }),
    )

    await act(async () => {
      await result.current.handleSave({ ...common, id: "profile-1" })
    })
    expect(updateProfileMock).toHaveBeenCalledWith(
      "profile-1",
      expect.objectContaining({
        sourceUrl: "https://forum.example.com/t/9?p=2",
      }),
    )
  })

  it("completes create profile analytics after profile persistence succeeds", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    createProfileMock.mockResolvedValue(buildProfile())

    const { result } = renderController()

    await act(async () => {
      await result.current.handleSave({
        name: "Custom",
        apiType: "openai-compatible",
        baseUrl: "https://custom.example.com",
        apiKey: "sk-custom",
        tagIds: [],
        notes: "",
        telemetryConfig: { mode: "auto" },
      })
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateApiCredentialProfile,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      durationMs: expect.any(Number),
      insights: {
        sourceKind:
          PRODUCT_ANALYTICS_SOURCE_KINDS.ApiCredentialProfileManualOptions,
        apiType: PRODUCT_ANALYTICS_API_TYPES.OpenAiCompatible,
        mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
        selectedCount: 0,
        usageDataPresent: false,
      },
    })
    expect(createProfileMock).toHaveBeenCalledTimes(1)
  })

  it("completes update profile analytics after profile persistence succeeds", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    updateProfileMock.mockResolvedValue(buildProfile())

    const { result } = renderController()

    await act(async () => {
      await result.current.handleSave({
        id: "profile-1",
        name: "Custom",
        apiType: "openai-compatible",
        baseUrl: "https://custom.example.com",
        apiKey: "sk-custom",
        tagIds: [],
        notes: "",
        telemetryConfig: { mode: "disabled" },
      })
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.UpdateApiCredentialProfile,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      durationMs: expect.any(Number),
      insights: {
        sourceKind:
          PRODUCT_ANALYTICS_SOURCE_KINDS.ApiCredentialProfileManualOptions,
        apiType: PRODUCT_ANALYTICS_API_TYPES.OpenAiCompatible,
        mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryDisabled,
        selectedCount: 0,
        usageDataPresent: false,
      },
    })
    expect(updateProfileMock).toHaveBeenCalledTimes(1)
  })

  it("completes delete profile analytics after delete persistence succeeds", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    deleteProfileMock.mockResolvedValue(true)

    const { result } = renderController()

    act(() => {
      result.current.handleRequestDelete(buildProfile())
    })

    await act(async () => {
      await result.current.handleConfirmDelete()
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteApiCredentialProfile,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Success,
      durationMs: expect.any(Number),
    })
    expect(deleteProfileMock).toHaveBeenCalledWith("profile-1")
  })

  it("completes profile persistence analytics as unknown failure when save throws", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    createProfileMock.mockRejectedValue(new Error("storage failure"))

    const { result } = renderController()

    await act(async () => {
      await expect(
        result.current.handleSave({
          name: "Custom",
          apiType: "openai-compatible",
          baseUrl: "https://custom.example.com",
          apiKey: "sk-custom",
          tagIds: [],
          notes: "",
          telemetryConfig: { mode: "auto" },
        }),
      ).rejects.toThrow("storage failure")
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateApiCredentialProfile,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesDialog,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      durationMs: expect.any(Number),
      insights: {
        sourceKind:
          PRODUCT_ANALYTICS_SOURCE_KINDS.ApiCredentialProfileManualOptions,
        apiType: PRODUCT_ANALYTICS_API_TYPES.OpenAiCompatible,
        mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
        selectedCount: 0,
        usageDataPresent: false,
      },
    })
  })

  it("opens profile dialogs without double-emitting button analytics", async () => {
    tagStorageListTagsMock.mockResolvedValue([])

    const { result } = renderController()
    const profile = buildProfile()

    await act(async () => {
      result.current.openAddDialog()
      result.current.openEditDialog(profile)
      await Promise.resolve()
    })

    expect(result.current.isEditorOpen).toBe(true)
    expect(result.current.editingProfile).toEqual(profile)
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("normalizes add-prefill values before storing dialog state", async () => {
    tagStorageListTagsMock.mockResolvedValue([])

    const { result } = renderController()

    await act(async () => {
      result.current.openAddDialog({
        name: "  Sponsor Provider  ",
        baseUrl: "  https://api.example.com/v1  ",
        apiKeyCreateUrl: "javascript:alert(1)",
        apiKeyCreateHint: 42,
      })
      await Promise.resolve()
    })

    expect(result.current.addPrefill).toEqual({
      name: "Sponsor Provider",
      baseUrl: "https://api.example.com/v1",
    })

    await act(async () => {
      result.current.openAddDialog({
        baseUrl: "   ",
        isGroupBaseUrl: true,
      })
      await Promise.resolve()
    })

    expect(result.current.addPrefill).toBeNull()
  })

  it("completes profile save analytics with the scoped entrypoint", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    createProfileMock.mockResolvedValue(buildProfile())

    const controller = renderScopedController(
      PRODUCT_ANALYTICS_ENTRYPOINTS.Popup,
    )

    await act(async () => {
      await controller.current.handleSave({
        name: "Popup profile",
        apiType: "openai-compatible",
        baseUrl: "https://api.example.com",
        apiKey: "sk-profile",
        tagIds: [],
        notes: "",
        telemetryConfig: { mode: "auto" },
      })
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.CreateApiCredentialProfile,
        entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Popup,
        result: PRODUCT_ANALYTICS_RESULTS.Success,
        insights: expect.objectContaining({
          sourceKind:
            PRODUCT_ANALYTICS_SOURCE_KINDS.ApiCredentialProfileManualPopup,
        }),
      }),
    )
  })

  it("completes delete profile analytics as unknown failure when storage reports no delete", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    deleteProfileMock.mockResolvedValue(false)

    const { result } = renderController()

    act(() => {
      result.current.handleRequestDelete(buildProfile())
    })

    await act(async () => {
      await result.current.handleConfirmDelete()
    })

    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteApiCredentialProfile,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
      result: PRODUCT_ANALYTICS_RESULTS.Failure,
      errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
      durationMs: expect.any(Number),
    })
    expect(result.current.deletingProfile).toBeNull()
    expect(result.current.isDeleting).toBe(false)
  })

  it("keeps the delete dialog available for retry after storage throws", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    deleteProfileMock.mockRejectedValue(new Error("storage unavailable"))
    const profile = buildProfile()
    const { result } = renderController()

    act(() => {
      result.current.handleRequestDelete(profile)
    })
    await act(async () => {
      await result.current.handleConfirmDelete()
    })

    expect(result.current.deletingProfile).toEqual(profile)
    expect(result.current.isDeleting).toBe(false)
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledTimes(1)
    expect(trackProductAnalyticsActionCompletedMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actionId: PRODUCT_ANALYTICS_ACTION_IDS.DeleteApiCredentialProfile,
        result: PRODUCT_ANALYTICS_RESULTS.Failure,
      }),
    )
  })

  it("tracks Cherry Studio export success after opening a profile", async () => {
    tagStorageListTagsMock.mockResolvedValue([])

    const { result } = renderController()
    await act(async () => {
      await Promise.resolve()
    })

    act(() => {
      result.current.handleExport(buildProfile(), "cherryStudio")
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId:
        PRODUCT_ANALYTICS_ACTION_IDS.ExportApiCredentialProfileToCherryStudio,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(openInCherryStudioMock).toHaveBeenCalledTimes(1)
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
    )
  })

  it("opens the editable Kelivo export dialog for a profile", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    const profile = buildProfile()

    const { result } = renderController()
    await act(async () => {
      result.current.handleExport(profile, "kelivo")
    })

    expect(result.current.kelivoProfile).toEqual(profile)
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("opens the Cursor++ export dialog for a profile", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    const profile = buildProfile()

    const { result } = renderController()
    await act(async () => {
      result.current.handleExport(profile, "cursorPlus")
    })

    expect(result.current.cursorPlusProfile).toMatchObject({ id: profile.id })
    expect(startProductAnalyticsActionMock).not.toHaveBeenCalled()
  })

  it("tracks managed-site profile import as skipped when preparation does not open", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    openWithCredentialsMock.mockResolvedValueOnce({ opened: false })

    const { result } = renderController()

    await act(async () => {
      result.current.handleExport(buildProfile(), "managedSite")
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteChannels,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.ImportManagedSiteSingleToken,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(openWithCredentialsMock).toHaveBeenCalledWith(
      {
        name: "Profile",
        baseUrl: "https://api.example.com",
        apiKey: "sk-profile",
        apiType: "openai-compatible",
      },
      expect.any(Function),
    )
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
    )
  })

  it("marks gateway guidance complete after a managed-site profile import succeeds", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    openWithCredentialsMock.mockResolvedValueOnce({ opened: true })

    const { result } = renderController()

    await act(async () => {
      result.current.handleExport(buildProfile(), "managedSite")
    })

    const onSuccess = openWithCredentialsMock.mock.calls[0]?.[1]
    expect(onSuccess).toEqual(expect.any(Function))

    await act(async () => {
      await onSuccess?.({ success: true })
    })

    expect(markGatewayGuidanceOnboardingCompletedMock).toHaveBeenCalledTimes(1)
  })

  it("keeps a successful managed-site import usable when recording guidance completion fails", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    openWithCredentialsMock.mockResolvedValueOnce({ opened: true })
    markGatewayGuidanceOnboardingCompletedMock.mockRejectedValueOnce(
      new Error("preferences unavailable"),
    )

    const { result } = renderController()

    await act(async () => {
      result.current.handleExport(buildProfile(), "managedSite")
    })

    const onSuccess = openWithCredentialsMock.mock.calls[0]?.[1]
    expect(onSuccess).toEqual(expect.any(Function))

    await act(async () => {
      onSuccess?.({ success: true })
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(markGatewayGuidanceOnboardingCompletedMock).toHaveBeenCalledTimes(1)
  })

  it("allows concurrent refreshes for different profiles and localizes errors", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    let resolveFirstRefresh: (() => void) | undefined
    let resolveSecondRefresh: (() => void) | undefined
    const firstRefreshPromise = new Promise<void>((resolve) => {
      resolveFirstRefresh = resolve
    }).then(() => ({
      health: { status: SiteHealthStatus.Healthy },
      lastSyncTime: 1,
    }))
    const secondRefreshPromise = new Promise<void>((resolve) => {
      resolveSecondRefresh = resolve
    }).then(() => ({
      health: { status: SiteHealthStatus.Healthy },
      lastSyncTime: 1,
    }))
    refreshTelemetryMock
      .mockReturnValueOnce(firstRefreshPromise)
      .mockReturnValueOnce(secondRefreshPromise)
    toastPromiseMock.mockImplementation(
      async (
        promise: Promise<unknown>,
        options: { error: (error: unknown) => string },
      ) => {
        expect(options.error(new Error("Profile not found."))).toBe(
          "apiCredentialProfiles:telemetry.messages.refreshFailed",
        )
        await promise
      },
    )

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })
    const firstProfile = buildProfile()
    const secondProfile = buildProfile()
    secondProfile.id = "profile-2"

    let firstRefresh!: Promise<void>
    let duplicateRefresh!: Promise<void>
    let secondRefresh!: Promise<void>
    await act(async () => {
      firstRefresh = result.current.handleRefreshTelemetry(firstProfile)
      duplicateRefresh = result.current.handleRefreshTelemetry(firstProfile)
      secondRefresh = result.current.handleRefreshTelemetry(secondProfile)
    })

    expect(refreshTelemetryMock).toHaveBeenCalledTimes(2)
    expect(refreshTelemetryMock).toHaveBeenNthCalledWith(1, "profile-1")
    expect(refreshTelemetryMock).toHaveBeenNthCalledWith(2, "profile-2")
    expect(result.current.refreshingTelemetryProfileIds).toEqual([
      "profile-1",
      "profile-2",
    ])

    await act(async () => {
      resolveFirstRefresh?.()
      await firstRefresh
      await duplicateRefresh
    })

    expect(result.current.refreshingTelemetryProfileIds).toEqual(["profile-2"])

    await act(async () => {
      resolveSecondRefresh?.()
      await secondRefresh
    })

    expect(result.current.refreshingTelemetryProfileIds).toEqual([])
  })

  it("completes telemetry refresh analytics from the async refresh outcome", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    refreshTelemetryMock.mockResolvedValue({
      health: { status: SiteHealthStatus.Healthy },
      lastSyncTime: 1,
      source: "newApiTokenUsage",
      facts: { models: { count: 14, preview: [] } },
      attempts: [
        { source: "models", endpoint: "/v1/models", status: "success" },
        {
          source: "newApiTokenUsage",
          endpoint: "/api/usage/token/",
          status: "success",
        },
      ],
      balanceUsd: 12,
    })
    toastPromiseMock.mockImplementation(async (promise: Promise<unknown>) => {
      await promise
    })

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    await act(async () => {
      await result.current.handleRefreshTelemetry(buildProfile())
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ApiCredentialProfiles,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.RefreshApiCredentialTelemetry,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsApiCredentialProfilesRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Success,
      {
        insights: {
          telemetrySource: PRODUCT_ANALYTICS_TELEMETRY_SOURCES.NewApiTokenUsage,
          mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
          statusKind: PRODUCT_ANALYTICS_STATUS_KINDS.Healthy,
          itemCount: 2,
          successCount: 2,
          failureCount: 0,
          modelCount: 14,
          usageDataPresent: true,
        },
      },
    )
  })

  it("completes telemetry refresh analytics as unknown failure when refresh fails", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    refreshTelemetryMock.mockRejectedValue(new Error("Profile not found."))
    toastPromiseMock.mockImplementation(async (promise: Promise<unknown>) => {
      await promise
    })

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    await act(async () => {
      await expect(
        result.current.handleRefreshTelemetry(buildProfile()),
      ).rejects.toThrow("Profile not found.")
    })

    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      { errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown },
    )
  })

  it("reports a persisted telemetry error as a refresh failure", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    refreshTelemetryMock.mockResolvedValue({
      health: { status: SiteHealthStatus.Warning },
      lastSyncTime: 1,
      lastError: "The sandbox was not found",
    })
    toastPromiseMock.mockImplementation(
      async (
        promise: Promise<unknown>,
        options: { error: (error: unknown) => string },
      ) => {
        let rejection: unknown
        try {
          await promise
        } catch (error) {
          rejection = error
        }
        expect(rejection).toMatchObject({
          name: "TelemetryRefreshSnapshotError",
        })
        expect(options.error(rejection)).toBe(
          "apiCredentialProfiles:telemetry.messages.refreshFailed",
        )
        throw rejection
      },
    )

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })

    await act(async () => {
      await result.current.handleRefreshTelemetry(buildProfile())
    })

    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Failure,
      {
        errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        insights: {
          mode: PRODUCT_ANALYTICS_MODE_IDS.TelemetryAuto,
          statusKind: PRODUCT_ANALYTICS_STATUS_KINDS.Warning,
          usageDataPresent: false,
        },
      },
    )
    expect(toastPromiseMock).toHaveBeenCalledTimes(1)
  })

  it("skips telemetry refresh analytics for duplicate refreshes after starting a span", async () => {
    tagStorageListTagsMock.mockResolvedValue([])
    let resolveRefresh: (() => void) | undefined
    const refreshPromise = new Promise<void>((resolve) => {
      resolveRefresh = resolve
    }).then(() => {
      return {
        health: { status: SiteHealthStatus.Healthy },
        lastSyncTime: 1,
      }
    })
    refreshTelemetryMock.mockReturnValue(refreshPromise)
    toastPromiseMock.mockImplementation(async (promise: Promise<unknown>) => {
      await promise
    })

    const { result } = renderHook(() => useApiCredentialProfilesController(), {
      withReleaseUpdateStatusProvider: false,
      withThemeProvider: false,
      withUserPreferencesProvider: false,
    })
    const profile = buildProfile()

    let firstRefresh!: Promise<void>
    let duplicateRefresh!: Promise<void>
    await act(async () => {
      firstRefresh = result.current.handleRefreshTelemetry(profile)
      duplicateRefresh = result.current.handleRefreshTelemetry(profile)
    })

    expect(startProductAnalyticsActionMock).toHaveBeenCalledTimes(2)
    expect(completeProductAnalyticsActionMock).toHaveBeenCalledWith(
      PRODUCT_ANALYTICS_RESULTS.Skipped,
    )
    expect(refreshTelemetryMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolveRefresh?.()
      await firstRefresh
      await duplicateRefresh
    })
  })
})
