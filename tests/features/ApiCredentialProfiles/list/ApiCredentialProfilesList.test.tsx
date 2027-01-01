import userEvent from "@testing-library/user-event"
import type { ComponentProps } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { MANAGED_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { useUserPreferencesContext } from "~/contexts/UserPreferencesContext"
import {
  API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY,
  API_CREDENTIAL_PROFILE_ASSOCIATION_STATUSES,
  API_CREDENTIAL_PROFILES_VIEW_VARIANTS,
} from "~/features/ApiCredentialProfiles/contracts"
import type { ApiCredentialProfileListItem } from "~/features/ApiCredentialProfiles/list/ApiCredentialProfileListItem"
import { ApiCredentialProfilesList as ApiCredentialProfilesListComponent } from "~/features/ApiCredentialProfiles/list/ApiCredentialProfilesList"
import { API_CREDENTIAL_PROFILES_TEST_IDS } from "~/features/ApiCredentialProfiles/testIds"
import type { ApiCredentialProfilesController } from "~/features/ApiCredentialProfiles/workspace/useApiCredentialProfilesController"
import type { ManagedSiteTokenBatchExportDialog } from "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog"
import { ACCOUNT_RUNTIME_KEY_SOURCES } from "~/services/accounts/keys/accountRuntimeKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  PREFERENCE_WRITE_FAILURE_TYPES,
  type PreferenceWriteResult,
} from "~/services/preferences/preferencesStore"
import { userPreferences } from "~/services/preferences/userPreferences"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import {
  API_CREDENTIAL_PROFILE_LINK_STATES,
  type ApiCredentialProfile,
} from "~/types/apiCredentialProfiles"
import { createDeferred } from "~~/tests/test-utils/deferred"
import {
  act,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

const { useIsDesktopMock, fetchModels } = vi.hoisted(() => ({
  useIsDesktopMock: vi.fn(() => true),
  fetchModels: vi.fn(),
}))

vi.mock("~/services/aiApi/openaiCompatible", () => ({
  fetchOpenAICompatibleModelIds: fetchModels,
}))

function ApiCredentialProfilesList(
  props: Omit<
    ComponentProps<typeof ApiCredentialProfilesListComponent>,
    "associationAvailability" | "controller"
  > & { controller: Partial<ApiCredentialProfilesController> },
) {
  return (
    <ApiCredentialProfilesListComponent
      associationAvailability={
        API_CREDENTIAL_PROFILE_ASSOCIATION_AVAILABILITY.Known
      }
      {...props}
      controller={
        {
          ...props.controller,
          profiles: props.profiles,
        } as ApiCredentialProfilesController
      }
    />
  )
}

vi.mock(
  "~/features/KeyManagement/batchExport/ManagedSiteTokenBatchExportDialog",
  () => ({
    ManagedSiteTokenBatchExportDialog: function Preview({
      items,
      onClose,
    }: ComponentProps<typeof ManagedSiteTokenBatchExportDialog>) {
      const { managedSiteType } = useUserPreferencesContext()
      return (
        <div role="dialog" aria-label="Import preview">
          {managedSiteType} ({items.length})
          <button onClick={onClose}>Cancel preview</button>
        </div>
      )
    },
  }),
)

vi.mock("~/hooks/useMediaQuery", () => ({
  useIsDesktop: () => useIsDesktopMock(),
}))

vi.mock(
  "~/features/ApiCredentialProfiles/list/ApiCredentialProfileListItem",
  () => ({
    ApiCredentialProfileListItem: ({
      profile,
      onEdit,
      focusRequest,
      associatedKeyState,
      onOpenAssociatedKey,
    }: ComponentProps<typeof ApiCredentialProfileListItem>) => (
      <article
        aria-label={profile.name}
        data-focus-request={focusRequest}
        data-association-status={associatedKeyState?.status}
      >
        <span>{profile.name}</span>
        <button type="button" onClick={() => onEdit(profile)}>
          Edit {profile.name}
        </button>
        {associatedKeyState?.status ===
        API_CREDENTIAL_PROFILE_ASSOCIATION_STATUSES.Linked ? (
          <button
            type="button"
            onClick={() =>
              onOpenAssociatedKey?.(associatedKeyState.items[0]!.associationId)
            }
          >
            Open associated key {profile.name}
          </button>
        ) : null}
      </article>
    ),
  }),
)

function createProfile(
  id: string,
  name: string,
  baseUrl: string,
): ApiCredentialProfile {
  return {
    id,
    name,
    apiType: API_TYPES.OPENAI,
    baseUrl,
    apiKey: `sk-${id}`,
    tagIds: [],
    notes: "",
    createdAt: 1,
    updatedAt: 1,
  }
}

function createController(): Partial<ApiCredentialProfilesController> {
  return {
    getProfileVerificationSummary: vi.fn(() => null),
    tagNameById: new Map<string, string>(),
    visibleKeys: new Set<string>(),
    toggleKeyVisibility: vi.fn(),
    handleCopyBaseUrl: vi.fn(),
    openAddDialog: vi.fn(),
    handleCopyApiKey: vi.fn(),
    handleCopyBundle: vi.fn(),
    handleOpenModelManagement: vi.fn(),
    handleRefreshTelemetry: vi.fn(),
    handleExport: vi.fn(),
    refreshingTelemetryProfileIds: [],
    managedSiteType: SITE_TYPES.NEW_API,
    managedSiteLabel: "New API",
    setVerifyingProfile: vi.fn(),
    setCliVerifyingProfile: vi.fn(),
    openEditDialog: vi.fn(),
    handleRequestDelete: vi.fn(),
  }
}

async function openEndpointKiloExport(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(
    await screen.findByRole("checkbox", {
      name: "apiCredentialProfiles:grouping.selection",
    }),
  )
  await user.click(
    screen.getByRole("button", {
      name: "apiCredentialProfiles:grouping.batchKilo",
    }),
  )
  return within(await screen.findByRole("dialog"))
}

async function selectLegacyKiloTarget(
  user: ReturnType<typeof userEvent.setup>,
  dialog: ReturnType<typeof within>,
) {
  await user.click(
    dialog.getByRole("combobox", {
      name: "exportTools:kiloCode.labels.exportTarget",
    }),
  )
  await user.click(
    await screen.findByRole("option", {
      name: "exportTools:kiloCode.targets.legacy",
    }),
  )
}

describe("ApiCredentialProfilesList endpoint navigation", () => {
  beforeEach(() => {
    fetchModels.mockReset()
  })

  it("keeps duplicate names tied to the selected keys in both Kilo formats", async () => {
    const user = userEvent.setup()
    const first = createProfile("z", "Shared", "https://first.invalid")
    const second = createProfile("a", "Shared", first.baseUrl)
    const reserved = createProfile("b", "Shared #1", "https://other.invalid")
    fetchModels.mockResolvedValue(["one", "two"])
    render(
      <ApiCredentialProfilesList
        controller={createController()}
        profiles={[first, second, reserved]}
      />,
    )
    const dialog = await openEndpointKiloExport(user)
    expect(screen.getByRole("dialog")).toHaveAccessibleName(
      "exportTools:kiloCode.title",
    )
    const copy = dialog.getByRole("button", {
      name: "exportTools:kiloCode.actions.copyKiloV7Provider",
    })
    await waitFor(() => expect(copy).toBeEnabled())
    await user.click(
      dialog.getByRole("combobox", { name: /providerProtocol Shared #3/ }),
    )
    await user.click(
      await screen.findByRole("option", {
        name: "exportTools:kiloCode.protocols.openAIResponses",
      }),
    )
    await user.click(copy)
    const { provider } = JSON.parse(await navigator.clipboard.readText())
    expect(Object.values(provider)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          name: "Shared #3",
          npm: "@ai-sdk/openai",
          options: expect.objectContaining({ apiKey: first.apiKey }),
        }),
        expect.objectContaining({
          name: "Shared #2",
          npm: "@ai-sdk/openai-compatible",
          options: expect.objectContaining({ apiKey: second.apiKey }),
        }),
      ]),
    )
    expect(Object.keys(provider)).toHaveLength(2)
    await selectLegacyKiloTarget(user, dialog)
    await user.click(
      dialog.getByRole("combobox", { name: /modelId Shared #2/ }),
    )
    await user.click(await screen.findByRole("option", { name: "two" }))
    await user.click(
      dialog.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyLegacyApiConfigs",
      }),
    )
    const legacy = JSON.parse(await navigator.clipboard.readText())
    const unchanged = "Shared #3 - common:labels.apiKey"
    const edited = "Shared #2 - common:labels.apiKey"
    expect(Object.keys(legacy).sort()).toEqual([edited, unchanged])
    expect(legacy[unchanged]).toMatchObject({
      openAiApiKey: first.apiKey,
      openAiModelId: "one",
    })
    expect(legacy[edited]).toMatchObject({
      openAiApiKey: second.apiKey,
      openAiModelId: "two",
    })
    await user.click(
      dialog.getByRole("button", { name: "common:actions.cancel" }),
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("returns focus to the legacy model picker when a retry restores models", async () => {
    const user = userEvent.setup()
    fetchModels.mockResolvedValueOnce([]).mockResolvedValueOnce(["ready"])
    render(
      <ApiCredentialProfilesList
        controller={createController()}
        profiles={[createProfile("a", "Alpha", "https://one.invalid")]}
      />,
    )
    const dialog = await openEndpointKiloExport(user)
    await selectLegacyKiloTarget(user, dialog)
    const retry = await dialog.findByRole("button", {
      name: /retryModels Alpha/,
    })
    await waitFor(() => expect(retry).toBeEnabled())
    retry.focus()
    await user.keyboard("{Enter}")
    await waitFor(() => expect(retry).not.toBeInTheDocument())
    const model = dialog.getByRole("combobox", { name: /modelId Alpha/ })
    await waitFor(() => expect(model).toHaveTextContent("ready"))
    expect(model).toHaveFocus()
  })

  it("warns when the popup settings exceed Kilo's import limit and leaves copy available", async () => {
    const user = userEvent.setup()
    fetchModels.mockResolvedValue(["one"])
    const profile = createProfile("a", "Alpha", "https://one.invalid")
    render(
      <ApiCredentialProfilesList
        controller={createController()}
        variant={API_CREDENTIAL_PROFILES_VIEW_VARIANTS.Popup}
        profiles={[{ ...profile, apiKey: "x".repeat(1_048_577) }]}
      />,
    )
    const dialog = await openEndpointKiloExport(user)
    const download = dialog.getByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    await waitFor(() => expect(download).toBeEnabled())
    await user.click(download)
    expect(
      await dialog.findByText(
        "exportTools:kiloCode.messages.settingsFileTooLargeMultiple",
      ),
    ).toBeVisible()
    expect(
      dialog.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeEnabled()
  })

  it("recovers missing models and drops the open Kilo session if request headers change", async () => {
    const user = userEvent.setup()
    const profile = {
      ...createProfile("a", "Alpha", "https://one.invalid"),
      requestHeaders: { "X-Team": "a" },
    }
    fetchModels
      .mockRejectedValueOnce(new Error("discovery failed"))
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(["ready"])
    const controller = createController()
    const { rerender } = render(
      <ApiCredentialProfilesList
        controller={controller}
        profiles={[profile]}
      />,
    )
    const dialog = await openEndpointKiloExport(user)
    const download = dialog.getByRole("button", {
      name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
    })
    const retry = await dialog.findByRole("button", {
      name: /retryModels Alpha/,
    })
    await waitFor(() => expect(retry).toBeEnabled())
    expect(download).toBeDisabled()
    const addManualModel = async () => {
      await user.click(dialog.getByRole("combobox", { name: /modelId Alpha/ }))
      await user.type(
        await screen.findByPlaceholderText(
          "ui:searchableSelect.searchPlaceholder",
        ),
        "manual",
      )
      await user.click(
        screen.getByRole("option", { name: "ui:searchableSelect.useValue" }),
      )
    }
    await addManualModel()
    expect(download).toBeEnabled()
    await user.click(
      dialog.getByRole("combobox", {
        name: "exportTools:kiloCode.labels.defaultModel",
      }),
    )
    await user.click(
      await screen.findByRole("button", { name: "common:actions.retry" }),
    )
    await waitFor(() => expect(fetchModels).toHaveBeenCalledTimes(2))
    await user.keyboard("{Escape}")
    expect(download).toBeEnabled()
    dialog
      .getByRole("button", {
        name: "exportTools:kiloCode.actions.removeManualModel",
      })
      .focus()
    await user.keyboard("{Enter}")
    expect(
      dialog.getByRole("combobox", { name: /modelId Alpha/ }),
    ).toHaveFocus()
    expect(download).toBeDisabled()
    await addManualModel()
    await user.click(retry)
    await waitFor(() => expect(retry).not.toBeInTheDocument())
    await user.click(
      dialog.getByRole("button", {
        name: "exportTools:kiloCode.actions.removeManualModel",
      }),
    )
    expect(
      dialog.getByRole("combobox", { name: /providerProtocol Alpha/ }),
    ).toHaveFocus()
    expect(download).toBeEnabled()
    expect(fetchModels).toHaveBeenLastCalledWith({
      apiKey: profile.apiKey,
      baseUrl: profile.baseUrl,
      requestHeaders: profile.requestHeaders,
    })
    rerender(
      <ApiCredentialProfilesList
        controller={controller}
        profiles={[{ ...profile, requestHeaders: { "X-Team": "b" } }]}
      />,
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("keeps the gateway chooser open after a failed preference write and invalidates a retried preview on rotation", async ({
    onTestFinished,
  }) => {
    const user = userEvent.setup()
    const profile = createProfile("a", "Alpha", "https://one.invalid")
    const controller = createController()
    const write = vi
      .spyOn(userPreferences, "updateManagedSiteType")
      .mockResolvedValueOnce({
        ok: false,
        reason: {
          type: PREFERENCE_WRITE_FAILURE_TYPES.StorageError,
          error: new Error("write failed"),
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        preferences: {
          ...DEFAULT_PREFERENCES,
          managedSiteType: SITE_TYPES.DONE_HUB,
        },
      })
    onTestFinished(() => {
      write.mockRestore()
    })
    function ConnectedList({
      credential,
    }: {
      credential: ApiCredentialProfile
    }) {
      const { managedSiteType, updateManagedSiteType } =
        useUserPreferencesContext()
      return (
        <ApiCredentialProfilesList
          controller={{ ...controller, managedSiteType, updateManagedSiteType }}
          profiles={[credential]}
        />
      )
    }
    const { rerender } = render(<ConnectedList credential={profile} />)
    await user.click(
      await screen.findByRole("checkbox", {
        name: "apiCredentialProfiles:grouping.selection",
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.target.change",
      }),
    )
    const target = await screen.findByRole("button", {
      name: /settings:managedSite\.doneHub/,
    })
    await user.click(target)
    expect(target).toBeEnabled()
    expect(
      screen.queryByRole("dialog", { name: "Import preview" }),
    ).not.toBeInTheDocument()
    await user.click(target)
    expect(write.mock.calls).toEqual([
      [SITE_TYPES.DONE_HUB],
      [SITE_TYPES.DONE_HUB],
    ])
    expect(
      await screen.findByRole("dialog", { name: "Import preview" }),
    ).toHaveTextContent(SITE_TYPES.DONE_HUB + " (1)")
    await user.click(screen.getByRole("button", { name: "Cancel preview" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.open",
      }),
    )
    expect(
      await screen.findByRole("dialog", { name: "Import preview" }),
    ).toHaveTextContent(SITE_TYPES.DONE_HUB + " (1)")
    expect(write).toHaveBeenCalledTimes(2)
    rerender(<ConnectedList credential={{ ...profile, apiKey: "rotated" }} />)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("selects every endpoint in one step and keeps endpoint and detail changes in sync", async () => {
    const user = userEvent.setup()
    const profiles = [
      createProfile("a", "Alpha", "https://first.invalid"),
      createProfile("b", "Beta", "https://first.invalid"),
      createProfile("c", "Gamma", "https://second.invalid"),
      createProfile("d", "Delta", "https://third.invalid"),
    ]
    render(
      <ApiCredentialProfilesList
        profiles={profiles}
        controller={createController()}
      />,
    )
    const all = await screen.findByRole("checkbox", {
      name: "apiCredentialProfiles:grouping.selectAllEndpoints",
    })
    const current = screen.getByRole("checkbox", {
      name: "apiCredentialProfiles:grouping.selection",
    })
    const summary = () =>
      screen.getByRole("button", {
        name: /apiCredentialProfiles:grouping\.selectionSummary/,
      })

    await user.click(all)
    expect(all).toBeChecked()
    expect(current).toBeChecked()
    await user.click(summary())
    const details = within(await screen.findByRole("dialog"))
    for (const profile of profiles) {
      expect(details.getByText(profile.name)).toBeVisible()
    }
    await user.click(details.getByRole("button", { name: /Alpha/ }))
    await user.keyboard("{Escape}")
    expect(current).toBePartiallyChecked()
    expect(all).toBePartiallyChecked()

    await user.click(current)
    expect(all).toBeChecked()
    await user.click(current)
    expect(current).not.toBeChecked()
    expect(all).toBePartiallyChecked()
    await user.click(summary())
    const remaining = within(await screen.findByRole("dialog"))
    expect(remaining.queryByText(profiles[0]!.baseUrl)).not.toBeInTheDocument()
    expect(remaining.getByText("Gamma")).toBeVisible()
    expect(remaining.getByText("Delta")).toBeVisible()
    await user.keyboard("{Escape}")
    await user.click(all)
    expect(all).toBeChecked()
    await user.click(all)
    expect(current).not.toBeChecked()
    expect(all).not.toBeChecked()
    expect(
      screen.queryByRole("group", {
        name: /apiCredentialProfiles:grouping\.selectionSummary/,
      }),
    ).not.toBeInTheDocument()
    await user.click(all)
    await user.click(
      screen.getByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.clearSelection",
      }),
    )
    expect(all).not.toBeChecked()
    expect(current).not.toBeChecked()
  })

  it("drops a selected credential when it leaves the library", async () => {
    const user = userEvent.setup()
    const first = createProfile("one", "First", "https://one.invalid")
    const second = createProfile("two", "Second", "https://two.invalid")
    const controller = createController()
    const { rerender } = render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
      />,
    )
    const select = () =>
      screen.findByRole("checkbox", {
        name: "apiCredentialProfiles:grouping.selection",
      })
    const open = () =>
      screen.queryByRole("button", {
        name: "keyManagement:batchManagedSiteExport.actions.open",
      })
    expect(open()).not.toBeInTheDocument()
    await user.click(await select())
    expect(open()).toBeEnabled()
    rerender(
      <ApiCredentialProfilesList profiles={[second]} controller={controller} />,
    )
    expect(open()).not.toBeInTheDocument()
    expect(await select()).not.toBeChecked()
  })

  it.each(["clear", "escape"])(
    "discards a pending gateway preview after %s",
    async (cancel) => {
      const user = userEvent.setup()
      const profiles = ["one", "two"].map((id) =>
        createProfile(id, id, "https://shared.invalid"),
      )
      const controller = createController()
      const pending = createDeferred<PreferenceWriteResult>()
      controller.updateManagedSiteType = vi.fn(() => pending.promise)
      render(
        <ApiCredentialProfilesList
          profiles={profiles}
          controller={controller}
        />,
      )
      await user.click(
        await screen.findByRole("checkbox", {
          name: "apiCredentialProfiles:grouping.selection",
        }),
      )
      await user.click(
        screen.getByRole("button", {
          name: "keyManagement:batchManagedSiteExport.target.change",
        }),
      )
      const sites = within(await screen.findByRole("dialog"))
      const target = sites.getByRole("button", {
        name: /settings:managedSite\.doneHub/,
      })
      // A second activation can arrive before the disabled state renders.
      act(() => {
        target.click()
        target.click()
      })
      expect(controller.updateManagedSiteType).toHaveBeenCalledExactlyOnceWith(
        SITE_TYPES.DONE_HUB,
      )
      for (const choice of sites.getAllByRole("button")) {
        expect(choice).toBeDisabled()
      }
      await user.keyboard("{Escape}")
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      if (cancel === "clear") {
        await user.click(
          screen.getByRole("button", {
            name: "keyManagement:batchManagedSiteExport.actions.clearSelection",
          }),
        )
        expect(
          screen.queryByRole("button", {
            name: "apiCredentialProfiles:grouping.selectionSummary",
          }),
        ).not.toBeInTheDocument()
      }
      await act(async () => {
        pending.resolve({ ok: true, preferences: DEFAULT_PREFERENCES })
        await pending.promise
      })
      expect(
        screen.queryByRole("dialog", { name: "Import preview" }),
      ).not.toBeInTheDocument()
    },
  )

  it("offers one direct gateway chooser and a separate Kilo batch action", async () => {
    const user = userEvent.setup()
    const profile = createProfile("one", "First", "https://one.invalid")
    const controller = createController()
    controller.updateManagedSiteType = vi.fn()
    render(
      <ApiCredentialProfilesList
        profiles={[profile]}
        controller={controller}
      />,
    )
    await user.click(
      await screen.findByRole("checkbox", {
        name: "apiCredentialProfiles:grouping.selection",
      }),
    )
    const dock = within(
      screen.getByRole("group", {
        name: "apiCredentialProfiles:grouping.selectionSummary",
      }),
    )
    expect(
      dock.queryByRole("button", { name: "common:actions.export" }),
    ).not.toBeInTheDocument()
    expect(
      dock.getByRole("button", {
        name: "apiCredentialProfiles:grouping.batchKilo",
      }),
    ).toBeVisible()
    const change = dock.getByRole("button", {
      name: "keyManagement:batchManagedSiteExport.target.change",
    })
    await user.click(change)
    const sites = within(await screen.findByRole("dialog"))
    expect(
      sites.getByText("apiCredentialProfiles:grouping.gatewayHint"),
    ).toBeVisible()
    expect(sites.getAllByRole("button")).toHaveLength(MANAGED_SITE_TYPES.length)
    expect(sites.getByRole("button", { current: true })).toHaveAccessibleName(
      /settings:managedSite\.newApi/,
    )
    expect(
      sites.getByRole("button", { name: /settings:managedSite\.doneHub/ }),
    ).toBeVisible()
    await user.keyboard("{Escape}")
    expect(change).toHaveFocus()
    await user.click(change)
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", {
        current: true,
      }),
    )
    expect(
      await screen.findByRole("dialog", { name: "Import preview" }),
    ).toHaveTextContent(SITE_TYPES.NEW_API + " (1)")
    expect(controller.updateManagedSiteType).not.toHaveBeenCalled()
  })

  it("reviews and removes credentials from another endpoint without clearing the current one", async () => {
    const user = userEvent.setup()
    const first = createProfile("one", "First", "https://one.invalid")
    const second = createProfile("two", "Second", "https://two.invalid")
    render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={createController()}
      />,
    )
    const select = () =>
      screen.findByRole("checkbox", {
        name: "apiCredentialProfiles:grouping.selection",
      })
    await user.click(await select())
    const summary = () =>
      screen.getByRole("button", {
        name: /apiCredentialProfiles:grouping\.selectionSummary/,
      })
    expect(summary()).toHaveTextContent(
      "apiCredentialProfiles:grouping.selectedCount",
    )
    expect(summary()).not.toHaveTextContent(
      "apiCredentialProfiles:grouping.endpointScope",
    )
    await user.click(screen.getByRole("button", { name: second.baseUrl }))
    await user.click(await select())
    expect(summary()).toHaveTextContent(
      "apiCredentialProfiles:grouping.endpointScope",
    )
    await user.click(summary())
    const details = within(await screen.findByRole("dialog"))
    expect(details.getByText(first.baseUrl)).toBeVisible()
    expect(details.getByText(second.baseUrl)).toBeVisible()
    expect(details.queryByText(/sk-/)).not.toBeInTheDocument()
    await user.click(details.getByRole("button", { name: /First/ }))
    expect(details.queryByText(first.baseUrl)).not.toBeInTheDocument()
    expect(details.getByText(second.baseUrl)).toBeVisible()
    await user.keyboard("{Escape}")
    expect(summary()).not.toHaveTextContent(
      "apiCredentialProfiles:grouping.endpointScope",
    )
    expect(await select()).toBeChecked()
    await user.click(screen.getByRole("button", { name: first.baseUrl }))
    expect(await select()).not.toBeChecked()
  })

  it("uses the viewport space below the desktop list and updates on scroll and resize", async () => {
    vi.stubGlobal("innerHeight", 800)
    let top = 300
    const measure = vi
      .spyOn(HTMLElement.prototype, "getBoundingClientRect")
      .mockImplementation(() => ({ top }) as DOMRect)

    try {
      render(
        <div data-api-credential-page>
          <ApiCredentialProfilesList
            profiles={[
              createProfile(
                "first",
                "First key",
                "https://first.example.invalid",
              ),
              createProfile(
                "second",
                "Second key",
                "https://second.example.invalid",
              ),
            ]}
            controller={createController()}
          />
        </div>,
      )

      const navigation = await screen.findByRole("navigation", {
        name: "apiCredentialProfiles:grouping.navigationLabel",
      })
      const panel = navigation.parentElement!
      expect(
        panel.style.getPropertyValue("--api-credential-panel-max-height"),
      ).toBe("476px")

      top = 100
      panel
        .closest("[data-api-credential-page]")
        ?.dispatchEvent(new Event("scroll"))
      expect(
        panel.style.getPropertyValue("--api-credential-panel-max-height"),
      ).toBe("676px")

      top = 300
      window.dispatchEvent(new Event("scroll"))
      expect(
        panel.style.getPropertyValue("--api-credential-panel-max-height"),
      ).toBe("476px")

      vi.stubGlobal("innerHeight", 600)
      window.dispatchEvent(new Event("resize"))
      expect(
        panel.style.getPropertyValue("--api-credential-panel-max-height"),
      ).toBe("276px")

      vi.stubGlobal("innerHeight", 500)
      window.dispatchEvent(new Event("resize"))
      expect(
        panel.style.getPropertyValue("--api-credential-panel-max-height"),
      ).toBe("240px")
    } finally {
      measure.mockRestore()
      vi.unstubAllGlobals()
    }
  })

  it("measures the desktop list when profiles arrive after an empty render", async () => {
    const { rerender } = render(
      <ApiCredentialProfilesList
        profiles={[]}
        controller={createController()}
      />,
    )

    rerender(
      <ApiCredentialProfilesList
        profiles={[
          createProfile("first", "First key", "https://first.example.invalid"),
          createProfile(
            "second",
            "Second key",
            "https://second.example.invalid",
          ),
        ]}
        controller={createController()}
      />,
    )

    const navigation = await screen.findByRole("navigation", {
      name: "apiCredentialProfiles:grouping.navigationLabel",
    })
    expect(
      navigation.parentElement?.style.getPropertyValue(
        "--api-credential-panel-max-height",
      ),
    ).toMatch(/px$/)
  })

  it("keeps desktop endpoint navigation and credentials independently scrollable", async () => {
    const firstBaseUrl = "https://gateway-a.example.invalid"
    const secondBaseUrl = "https://gateway-b.example.invalid"

    render(
      <ApiCredentialProfilesList
        profiles={[
          createProfile("first", "First key", firstBaseUrl),
          createProfile("second", "Second key", secondBaseUrl),
        ]}
        controller={createController()}
      />,
    )

    const navigation = await screen.findByRole("navigation", {
      name: "apiCredentialProfiles:grouping.navigationLabel",
    })
    const credentials = screen.getByRole("region", {
      name: `apiCredentialProfiles:grouping.selectedEndpoint`,
    })

    expect(navigation).toHaveClass(
      "max-h-(--api-credential-list-height)",
      "overflow-y-auto",
    )
    expect(credentials).toHaveClass(
      "max-h-(--api-credential-list-height)",
      "overflow-y-auto",
    )
  })

  it("switches between Base URLs while keeping every credential action independent", async () => {
    const user = userEvent.setup()
    const controller = createController()
    const firstBaseUrl = "https://gateway-a.example.invalid"
    const secondBaseUrl = "https://gateway-b.example.invalid"

    render(
      <ApiCredentialProfilesList
        profiles={[
          createProfile("a-1", "Team primary", firstBaseUrl),
          createProfile("a-2", "Team fallback", firstBaseUrl),
          createProfile("b-1", "Other endpoint", secondBaseUrl),
        ]}
        controller={controller}
      />,
    )

    const navigation = await screen.findByRole("navigation", {
      name: "apiCredentialProfiles:grouping.navigationLabel",
    })
    expect(
      within(navigation).getByRole("button", { name: firstBaseUrl }),
    ).toHaveAttribute("aria-current", "true")
    expect(screen.getByText("Team primary")).toBeVisible()
    expect(screen.getByText("Team fallback")).toBeVisible()
    expect(screen.queryByText("Other endpoint")).not.toBeInTheDocument()
    await user.click(
      within(navigation).getByRole("button", {
        name: `apiCredentialProfiles:grouping.addCredential: ${secondBaseUrl}`,
      }),
    )
    expect(controller.openAddDialog).toHaveBeenLastCalledWith({
      isGroupBaseUrl: true,
      baseUrl: secondBaseUrl,
    })
    expect(screen.getByText("Team primary")).toBeVisible()
    expect(screen.queryByText("Other endpoint")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.copyBaseUrl",
      }),
    )
    expect(controller.handleCopyBaseUrl).toHaveBeenCalledWith(firstBaseUrl)
    await user.click(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.endpointAddCredentialButton,
      ),
    )
    expect(controller.openAddDialog).toHaveBeenLastCalledWith({
      isGroupBaseUrl: true,
      baseUrl: firstBaseUrl,
    })

    await user.click(
      within(navigation).getByRole("button", { name: secondBaseUrl }),
    )

    expect(screen.getByText("Other endpoint")).toBeVisible()
    expect(screen.queryByText("Team primary")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", { name: "Edit Other endpoint" }),
    )
    expect(controller.openEditDialog).toHaveBeenCalledWith(
      expect.objectContaining({ id: "b-1" }),
    )
    await user.click(
      screen.getByTestId(
        API_CREDENTIAL_PROFILES_TEST_IDS.endpointAddCredentialButton,
      ),
    )
    expect(controller.openAddDialog).toHaveBeenLastCalledWith({
      isGroupBaseUrl: true,
      baseUrl: secondBaseUrl,
    })
  })

  it("shows one shared Base URL header without endpoint navigation", async () => {
    const user = userEvent.setup()
    const baseUrl = "https://gateway.example.invalid"
    const controller = createController()

    render(
      <ApiCredentialProfilesList
        profiles={[
          createProfile("first", "First key", baseUrl),
          createProfile("second", "Second key", baseUrl),
        ]}
        controller={controller}
      />,
    )

    expect(await screen.findByText("First key")).toBeVisible()
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("checkbox", {
        name: "apiCredentialProfiles:grouping.selectAllEndpoints",
      }),
    ).not.toBeInTheDocument()
    const credentials = screen.getByRole("region", {
      name: "apiCredentialProfiles:grouping.selectedEndpoint",
    })
    expect(credentials).toHaveClass(
      "max-h-(--api-credential-list-height)",
      "overflow-y-auto",
    )
    expect(screen.getByText("Second key")).toBeVisible()
    expect(screen.getByText(baseUrl)).toBeVisible()

    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:actions.copyBaseUrl",
      }),
    )
    expect(controller.handleCopyBaseUrl).toHaveBeenCalledWith(baseUrl)
  })

  it("uses a compact Base URL selector in the popup and switches endpoints", async () => {
    const user = userEvent.setup()
    const controller = createController()
    const first = createProfile(
      "first",
      "Popup first",
      "https://first.example.invalid",
    )
    const second = createProfile(
      "second",
      "Popup second",
      "https://second.example.invalid",
    )

    render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
        variant="popup"
      />,
    )

    const selector = await screen.findByRole("combobox", {
      name: "apiCredentialProfiles:grouping.baseUrlSelector",
    })
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument()
    expect(
      screen.getByRole("region", {
        name: "apiCredentialProfiles:grouping.selectedEndpoint",
      }),
    ).not.toHaveClass("max-h-(--api-credential-list-height)")
    expect(screen.getByText("Popup first")).toBeVisible()
    expect(screen.queryByText("Popup second")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: "apiCredentialProfiles:grouping.addCredential",
      }),
    )
    expect(controller.openAddDialog).toHaveBeenLastCalledWith({
      isGroupBaseUrl: true,
      baseUrl: first.baseUrl,
    })

    await user.click(selector)
    await user.click(
      await screen.findByRole("option", { name: /second\.example/ }),
    )

    expect(screen.getByText("Popup second")).toBeVisible()
    expect(screen.queryByText("Popup first")).not.toBeInTheDocument()
  })

  it("falls back to an available Base URL after filtering removes the selection", async () => {
    const user = userEvent.setup()
    const controller = createController()
    const first = createProfile(
      "first",
      "First endpoint",
      "https://first.example.invalid",
    )
    const second = createProfile(
      "second",
      "Second endpoint",
      "https://second.example.invalid",
    )
    const { rerender } = render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
      />,
    )

    await user.click(
      await screen.findByRole("button", { name: second.baseUrl }),
    )
    expect(screen.getByText("Second endpoint")).toBeVisible()

    rerender(
      <ApiCredentialProfilesList profiles={[first]} controller={controller} />,
    )

    expect(screen.getByText("First endpoint")).toBeVisible()
    expect(screen.queryByText("Second endpoint")).not.toBeInTheDocument()
  })

  it("applies each guided import request once without overriding later user selection", async () => {
    const user = userEvent.setup()
    const controller = createController()
    const first = createProfile(
      "first",
      "First endpoint",
      "https://first.example.invalid",
    )
    const second = createProfile(
      "second",
      "Second endpoint",
      "https://second.example.invalid",
    )
    const { rerender } = render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
        guidedImportEntry={{ profileId: second.id, request: 1 }}
      />,
    )

    expect(await screen.findByText("Second endpoint")).toBeVisible()

    await user.click(screen.getByRole("button", { name: first.baseUrl }))
    expect(await screen.findByText("First endpoint")).toBeVisible()

    rerender(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
        guidedImportEntry={{ profileId: second.id, request: 1 }}
      />,
    )
    expect(screen.getByText("First endpoint")).toBeVisible()

    rerender(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={controller}
        guidedImportEntry={{ profileId: second.id, request: 2 }}
      />,
    )
    expect(await screen.findByText("Second endpoint")).toBeVisible()
  })

  it("selects the target profile endpoint and forwards the focus request", async () => {
    const first = createProfile(
      "first",
      "First endpoint",
      "https://first.example.invalid",
    )
    const second = createProfile(
      "second",
      "Target endpoint",
      "https://target.example.invalid",
    )

    render(
      <ApiCredentialProfilesList
        profiles={[first, second]}
        controller={createController()}
        targetProfile={{ profileId: second.id, request: 1 }}
      />,
    )

    const targetRow = await screen.findByRole("article", {
      name: second.name,
    })
    expect(targetRow).toHaveAttribute("data-focus-request", "1")
    expect(screen.queryByText(first.name)).not.toBeInTheDocument()
  })

  it("forwards one active association and its navigation callback", async () => {
    const user = userEvent.setup()
    const profile = createProfile(
      "linked",
      "Linked profile",
      "https://linked.example.invalid",
    )
    const onOpenAssociatedKey = vi.fn()

    render(
      <ApiCredentialProfilesList
        profiles={[profile]}
        controller={createController()}
        associatedKeyStateByProfileId={{
          [profile.id]: {
            status: API_CREDENTIAL_PROFILE_ASSOCIATION_STATUSES.Linked,
            items: [
              {
                associationId: "association-1",
                locator: {
                  source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountToken,
                  accountId: "account-example",
                  siteType: SITE_TYPES.NEW_API,
                  tokenId: 1,
                },
                state: API_CREDENTIAL_PROFILE_LINK_STATES.Active,
              },
            ],
          },
        }}
        onOpenAssociatedKey={onOpenAssociatedKey}
      />,
    )

    const row = await screen.findByRole("article", { name: profile.name })
    expect(row).toHaveAttribute("data-association-status", "linked")
    await user.click(
      screen.getByRole("button", {
        name: `Open associated key ${profile.name}`,
      }),
    )
    expect(onOpenAssociatedKey).toHaveBeenCalledWith("association-1")
  })

  it("keeps every matching endpoint visible while filters are active", async () => {
    render(
      <ApiCredentialProfilesList
        profiles={[
          createProfile(
            "first",
            "First matching key",
            "https://first.example.invalid",
          ),
          createProfile(
            "second",
            "Second matching key",
            "https://second.example.invalid",
          ),
        ]}
        controller={createController()}
        isFiltering
      />,
    )

    expect(await screen.findByText("First matching key")).toBeVisible()
    expect(screen.getByText("Second matching key")).toBeVisible()
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument()
    const firstGroup = screen.getAllByRole("region", {
      name: "apiCredentialProfiles:grouping.selectedEndpoint",
    })[0]!
    expect(firstGroup.parentElement).toHaveClass(
      "max-h-(--api-credential-list-height)",
      "overflow-y-auto",
    )
    expect(
      screen.queryByRole("button", {
        name: "apiCredentialProfiles:grouping.addCredential",
      }),
    ).not.toBeInTheDocument()
  })

  it("returns no endpoint content for an empty profile collection", () => {
    const { container } = render(
      <ApiCredentialProfilesList
        profiles={[]}
        controller={createController()}
      />,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("keeps invalid URLs selectable but prevents exporting them to Kilo", async () => {
    const user = userEvent.setup()
    fetchModels.mockResolvedValue(["one"])
    const invalidBaseUrl = "not a valid URL"
    render(
      <ApiCredentialProfilesList
        profiles={[
          createProfile("invalid", "Invalid endpoint", invalidBaseUrl),
          createProfile(
            "valid",
            "Valid endpoint",
            "https://valid.example.invalid/api",
          ),
        ]}
        controller={createController()}
      />,
    )

    expect(
      await screen.findByRole("button", { name: invalidBaseUrl }),
    ).toBeVisible()
    expect(screen.getByText("valid.example.invalid/api")).toBeVisible()
    const dialog = await openEndpointKiloExport(user)
    expect(
      await dialog.findByText("exportTools:kiloCode.messages.invalidProfile"),
    ).toBeVisible()
    expect(
      dialog.getByRole("button", {
        name: "exportTools:kiloCode.actions.copyKiloV7Provider",
      }),
    ).toBeDisabled()
    expect(
      dialog.getByRole("button", {
        name: "exportTools:kiloCode.actions.downloadKiloV7Settings",
      }),
    ).toBeDisabled()
  })
})
