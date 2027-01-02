import { act, fireEvent, screen, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { ManagedSiteChannelDetailView } from "~/features/ManagedSiteChannels/detail/ManagedSiteChannelDetailView"
import { DuplicateChannelWarningDialog } from "~/features/ManagedSiteChannels/editor/ChannelDialog/components/DuplicateChannelWarningDialog"
import { DuplicateChannelWarningDialogContainer } from "~/features/ManagedSiteChannels/editor/ChannelDialog/components/DuplicateChannelWarningDialogContainer"
import {
  toDuplicateChannelWarningDetails,
  useChannelDialogContext,
} from "~/features/ManagedSiteChannels/editor/ChannelDialog/context/ChannelDialogContext"
import * as accountSiteDefinitions from "~/services/accountSiteDefinitions/registry"
import type { ResourceDisplayFacts } from "~/services/apiAdapters/contracts/managedResourceNative"
import * as managedResourceRegistry from "~/services/apiAdapters/managedResources/registry"
import { toManagedResourceMatchCandidate } from "~/services/apiAdapters/managedResources/shared/matchingInputs"
import { matchingResourceRef } from "~~/tests/test-utils/managedResourceMatching"
import { render as appRender } from "~~/tests/test-utils/render"

const render = (ui: Parameters<typeof appRender>[0]) =>
  appRender(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

vi.mock("react-i18next", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-i18next")>()
  return {
    ...actual,
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) =>
        options ? JSON.stringify({ key, options }) : key,
    }),
  }
})

describe("DuplicateChannelWarningDialog", () => {
  it("renders empty display values using the configured missing label", () => {
    render(
      <ManagedSiteChannelDetailView
        fields={[
          { label: "Empty text", value: "" },
          {
            label: "Empty groups",
            value: { kind: "groups", values: [], sortValue: "" },
          },
        ]}
        missingValue="Unavailable"
      />,
    )

    expect(screen.getAllByText("Unavailable")).toHaveLength(2)
  })

  it("shows the replacement match while its native details are pending", async () => {
    const first = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(101),
      name: "First route",
      type: 1,
      base_url: "https://first.example/v1",
      models: "first-model",
    })!
    const second = {
      ...first,
      ref: matchingResourceRef(101, { scopeKey: "https://other.example" }),
      name: "Replacement route",
      baseUrl: "https://replacement.example/v1",
      models: ["replacement-model"],
    }
    let resolveReplacement!: (facts: ResourceDisplayFacts) => void
    const replacementRead = new Promise<ResourceDisplayFacts>((resolve) => {
      resolveReplacement = resolve
    })
    const firstFacts: ResourceDisplayFacts = {
      ref: first.ref,
      displayName: first.name,
      status: "enabled",
      fields: [
        {
          fieldId: "newApi.baseUrl",
          kind: "text",
          value: "https://loaded-first.example/v1",
        },
      ],
      actions: { canUpdate: false, canDelete: false },
    }
    const get = vi
      .fn()
      .mockResolvedValueOnce(firstFacts)
      .mockReturnValueOnce(replacementRead)
    const registration = managedResourceRegistry.getManagedResourceRegistration(
      SITE_TYPES.NEW_API,
      "channel",
    )!
    const open = vi.spyOn(registration, "open").mockResolvedValue({
      get,
      capabilities: {
        canSearch: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      list: vi.fn(),
      openCreateEditor: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    })
    const props = { isOpen: true, onCancel: vi.fn(), onContinue: vi.fn() }
    try {
      const { rerender } = render(
        <DuplicateChannelWarningDialog {...props} existingChannel={first} />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      expect(
        await screen.findByText("https://loaded-first.example/v1"),
      ).toBeInTheDocument()
      rerender(
        <DuplicateChannelWarningDialog {...props} existingChannel={second} />,
      )
      expect(
        screen.getByText("https://replacement.example/v1"),
      ).toBeInTheDocument()
      expect(
        screen.queryByText("https://loaded-first.example/v1"),
      ).not.toBeInTheDocument()
      resolveReplacement({
        ...firstFacts,
        ref: second.ref,
        fields: [
          {
            fieldId: "newApi.baseUrl",
            kind: "text",
            value: "https://loaded-replacement.example/v1",
          },
        ],
      })
      expect(
        await screen.findByText("https://loaded-replacement.example/v1"),
      ).toBeInTheDocument()
    } finally {
      open.mockRestore()
    }
  })

  it("uses safe native fields and excludes secret values", async () => {
    const channel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(102),
      name: "Native route",
      type: 1,
      status: 1,
      base_url: "https://fallback.example/v1",
      models: "fallback-model",
    })!
    const registration = managedResourceRegistry.getManagedResourceRegistration(
      SITE_TYPES.NEW_API,
      "channel",
    )!
    const open = vi.spyOn(registration, "open").mockResolvedValue({
      get: vi.fn().mockResolvedValue({
        ref: channel.ref,
        displayName: channel.name,
        status: "manually-disabled",
        fields: [
          {
            fieldId: "newApi.baseUrl",
            kind: "text",
            value: "https://native.example/v1",
          },
          { fieldId: "newApi.models", kind: "list", value: ["native-model"] },
          { fieldId: "newApi.key", kind: "secret", state: "available" },
        ],
        actions: { canUpdate: false, canDelete: false },
      }),
      capabilities: {
        canSearch: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      list: vi.fn(),
      openCreateEditor: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    })
    try {
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={channel}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      expect(
        await screen.findByText("https://native.example/v1"),
      ).toBeInTheDocument()
      expect(screen.getByText("native-model")).toBeInTheDocument()
      expect(
        screen.getByText("managedSiteChannels:statusLabels.manualPause"),
      ).toBeInTheDocument()
      expect(
        screen.getByText("channelDialog:warnings.channelExists.statusLabel"),
      ).toBeInTheDocument()
      expect(screen.queryByText("1")).not.toBeInTheDocument()
      expect(screen.queryByText("fallback-model")).not.toBeInTheDocument()
      expect(screen.queryByText("available")).not.toBeInTheDocument()
    } finally {
      open.mockRestore()
    }
  })

  it("does not append a status already projected by the native field policy", async () => {
    const channel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(104, { siteType: SITE_TYPES.SUB2API }),
      name: "Sub2API route",
      type: 1,
      status: 1,
      base_url: "https://sub2api.example/v1",
      models: "model",
    })!
    const registration = managedResourceRegistry.getManagedResourceRegistration(
      SITE_TYPES.SUB2API,
      "channel",
    )!
    const open = vi.spyOn(registration, "open").mockResolvedValue({
      get: vi.fn().mockResolvedValue({
        ref: channel.ref,
        displayName: channel.name,
        status: "enabled",
        fields: [{ fieldId: "status", kind: "text", value: "active" }],
        actions: { canUpdate: false, canDelete: false },
      }),
      capabilities: {
        canSearch: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      list: vi.fn(),
      openCreateEditor: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    })
    try {
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={channel}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      expect(
        await screen.findByText("channelDialog:fields.status.label"),
      ).toBeInTheDocument()
      expect(
        screen.queryByText("channelDialog:warnings.channelExists.statusLabel"),
      ).not.toBeInTheDocument()
      expect(
        screen.getAllByText(
          "managedSiteChannels:editor.options.status.enabled",
        ),
      ).toHaveLength(1)
    } finally {
      open.mockRestore()
    }
  })

  it("resets global duplicate details between cancel and continue requests", async () => {
    const settled = vi.fn()
    const channel = {
      ref: matchingResourceRef(105),
      name: "Empty models route",
      type: 1,
      base_url: "",
      models: "",
    }
    function RequestWarning() {
      const { requestDuplicateChannelWarning } = useChannelDialogContext()
      return (
        <button
          onClick={() => {
            void requestDuplicateChannelWarning({
              existingChannelName: channel.name,
              existingChannel: channel,
            }).then(settled)
          }}
        >
          Request warning
        </button>
      )
    }
    render(
      <>
        <RequestWarning />
        <DuplicateChannelWarningDialogContainer />
      </>,
    )
    for (const action of [
      { key: "common:actions.cancel", expected: false },
      {
        key: "channelDialog:warnings.channelExists.actions.continue",
        expected: true,
      },
    ]) {
      fireEvent.click(screen.getByRole("button", { name: "Request warning" }))
      const details = await screen.findByRole("button", {
        name: "channelDialog:warnings.channelExists.actions.viewDetails",
      })
      expect(
        screen.queryByText(
          "channelDialog:warnings.channelExists.detailsDescription",
        ),
      ).not.toBeInTheDocument()
      fireEvent.click(details)
      expect(
        await screen.findAllByText("common:labels.notAvailable"),
      ).toHaveLength(2)
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.backToConfirmation",
        }),
      )
      await waitFor(() => expect(details).toHaveFocus())
      fireEvent.click(
        screen.getByRole("button", {
          name: action.key,
        }),
      )
      await waitFor(() =>
        expect(settled).toHaveBeenLastCalledWith(action.expected),
      )
      await waitFor(() =>
        expect(
          screen.queryByRole("button", {
            name: "channelDialog:warnings.channelExists.actions.viewDetails",
          }),
        ).not.toBeInTheDocument(),
      )
    }
  })

  it.each(["resolve", "reject"] as const)(
    "ignores a native read that %ss after its details drawer closes",
    async (outcome) => {
      const channel = toDuplicateChannelWarningDetails({
        ref: matchingResourceRef(106),
        name: "Pending route",
        type: 1,
        base_url: "",
        models: "model",
      })!
      let resolve!: (value: ResourceDisplayFacts) => void
      let reject!: (reason: Error) => void
      const pending = new Promise<ResourceDisplayFacts>((yes, no) => {
        resolve = yes
        reject = no
      })
      const registration =
        managedResourceRegistry.getManagedResourceRegistration(
          SITE_TYPES.NEW_API,
          "channel",
        )!
      const get = vi.fn().mockReturnValue(pending)
      const open = vi.spyOn(registration, "open").mockResolvedValue({
        get,
        capabilities: {
          canSearch: true,
          canCreate: false,
          canUpdate: false,
          canDelete: false,
        },
        list: vi.fn(),
        openCreateEditor: vi.fn(),
        openEditEditor: vi.fn(),
        delete: vi.fn(),
      })
      try {
        const { rerender } = render(
          <DuplicateChannelWarningDialog
            isOpen
            existingChannel={channel}
            onCancel={vi.fn()}
            onContinue={vi.fn()}
          />,
        )
        fireEvent.click(
          screen.getByRole("button", {
            name: "channelDialog:warnings.channelExists.actions.viewDetails",
          }),
        )
        await waitFor(() => expect(get).toHaveBeenCalledOnce())
        const signal = get.mock.calls[0]?.[1].signal as AbortSignal
        rerender(
          <DuplicateChannelWarningDialog
            isOpen={false}
            existingChannel={channel}
            onCancel={vi.fn()}
            onContinue={vi.fn()}
          />,
        )
        await waitFor(() => expect(signal.aborted).toBe(true))
        await act(async () => {
          if (outcome === "resolve") {
            resolve({
              ref: channel.ref,
              displayName: channel.name,
              status: "enabled",
              fields: [],
              actions: { canUpdate: false, canDelete: false },
            })
          } else reject(new Error("late offline result"))
        })
        rerender(
          <DuplicateChannelWarningDialog
            isOpen
            existingChannel={channel}
            onCancel={vi.fn()}
            onContinue={vi.fn()}
          />,
        )
        expect(
          screen.queryByText(
            "channelDialog:warnings.channelExists.detailsDescription",
          ),
        ).not.toBeInTheDocument()
      } finally {
        open.mockRestore()
      }
    },
  )

  it("keeps match-time details when the native registration is unavailable", async () => {
    const channel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(107),
      name: "Unavailable registration",
      type: 1,
      base_url: "https://registration-fallback.example/v1",
      models: "model",
    })!
    const registration = vi
      .spyOn(managedResourceRegistry, "getManagedResourceRegistration")
      .mockReturnValue(null)
    try {
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={channel}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      expect(await screen.findByRole("status")).toHaveTextContent(
        "channelDialog:warnings.channelExists.detailsFallback",
      )
      expect(screen.getByText(channel.baseUrl)).toBeVisible()
    } finally {
      registration.mockRestore()
    }
  })

  it("keeps match-time details when no native presentation policy is available", async () => {
    const channel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(108),
      name: "Unavailable presentation",
      type: 1,
      base_url: "https://policy-fallback.example/v1",
      models: "model",
    })!
    const registration = managedResourceRegistry.getManagedResourceRegistration(
      SITE_TYPES.NEW_API,
      "channel",
    )!
    const open = vi.spyOn(registration, "open").mockResolvedValue({
      get: vi.fn().mockResolvedValue({
        ref: channel.ref,
        displayName: channel.name,
        status: "enabled",
        fields: [],
        actions: { canUpdate: false, canDelete: false },
      }),
      capabilities: {
        canSearch: true,
        canCreate: false,
        canUpdate: false,
        canDelete: false,
      },
      list: vi.fn(),
      openCreateEditor: vi.fn(),
      openEditEditor: vi.fn(),
      delete: vi.fn(),
    })
    const definition = vi
      .spyOn(accountSiteDefinitions, "getAccountSiteDefinition")
      .mockReturnValue(undefined)
    try {
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={channel}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      await waitFor(() =>
        expect(screen.queryByRole("status")).not.toBeInTheDocument(),
      )
      expect(screen.getByText(channel.baseUrl)).toBeVisible()
      expect(screen.getByText("model")).toBeVisible()
    } finally {
      definition.mockRestore()
      open.mockRestore()
    }
  })

  it("keeps fallback details and reports a native read failure", async () => {
    const channel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(103),
      name: "Unavailable route",
      type: 1,
      base_url: "https://fallback.example/v1",
      models: "fallback-model",
    })!
    const registration = managedResourceRegistry.getManagedResourceRegistration(
      SITE_TYPES.NEW_API,
      "channel",
    )!
    const open = vi
      .spyOn(registration, "open")
      .mockRejectedValue(new Error("offline"))
    try {
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={channel}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )
      expect(
        await screen.findByText("https://fallback.example/v1"),
      ).toBeInTheDocument()
      expect(await screen.findByRole("status")).toHaveTextContent(
        "channelDialog:warnings.channelExists.detailsFallback",
      )
    } finally {
      open.mockRestore()
    }
  })
  it("uses the owning site's type names and keeps unknown numeric types raw", () => {
    expect(toDuplicateChannelWarningDetails(null)).toBeNull()
    const doneHubChannel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(5, { siteType: SITE_TYPES.DONE_HUB }),
      name: "Gemini route",
      type: 25,
      base_url: "https://upstream.example/v1",
      models: "gemini-2.5",
    })
    const unknownChannel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(6, { siteType: SITE_TYPES.DONE_HUB }),
      name: "Future route",
      type: 999,
      base_url: "https://upstream.example/v1",
      models: "",
    })
    const veloeraChannel = toDuplicateChannelWarningDetails({
      ref: matchingResourceRef(7, { siteType: "Veloera" }),
      name: "Veloera route",
      type: 1,
      base_url: "https://upstream.example/v1",
      models: "model",
    })

    expect(doneHubChannel?.type).toBe("Google Gemini")
    expect(unknownChannel?.type).toBe("999")
    expect(veloeraChannel?.type).toBe("OpenAI")
  })

  it("distinguishes empty and non-empty New API model mappings in drawer details", () => {
    const channel = {
      id: 7,
      name: "Mapped route",
      type: 1,
      base_url: "https://upstream.example/v1",
      models: "gpt-4",
      key: "secret-value",
      param_override: { api_key: "override-secret" },
      header_override: { Authorization: "header-secret" },
    }
    const target = {
      siteType: SITE_TYPES.NEW_API,
      config: { baseUrl: "https://managed.example" },
    }
    const emptyCandidate = toManagedResourceMatchCandidate(
      { ...channel, model_mapping: "{}" },
      target,
    )
    const mappedCandidate = toManagedResourceMatchCandidate(
      { ...channel, model_mapping: '{"gpt-4":"gpt-4-mini"}' },
      target,
    )
    const emptyMapping = toDuplicateChannelWarningDetails(emptyCandidate)
    const mappedChannel = toDuplicateChannelWarningDetails(mappedCandidate)

    expect(emptyCandidate).not.toEqual(mappedCandidate)
    expect(mappedCandidate).not.toHaveProperty("param_override")
    expect(mappedCandidate).not.toHaveProperty("header_override")
    expect(emptyMapping?.modelMapping).toEqual([])
    expect(mappedChannel?.modelMapping).toEqual([
      { source: "gpt-4", target: "gpt-4-mini" },
    ])
    expect(emptyMapping).not.toEqual(mappedChannel)
    expect(mappedChannel).not.toHaveProperty("key")
    expect(mappedChannel).not.toHaveProperty("model_mapping")
  })

  it.each([undefined, "{}", "{invalid", "[]", "null", '"model-a"'])(
    "keeps existing details without a mapping row for %s",
    (model_mapping) => {
      const details = toDuplicateChannelWarningDetails({
        ref: matchingResourceRef(7),
        name: "Mapped route",
        type: 1,
        base_url: "https://upstream.example/v1",
        models: "gpt-4",
        model_mapping,
      })
      render(
        <DuplicateChannelWarningDialog
          isOpen
          existingChannel={details}
          onCancel={vi.fn()}
          onContinue={vi.fn()}
        />,
      )
      fireEvent.click(
        screen.getByRole("button", {
          name: "channelDialog:warnings.channelExists.actions.viewDetails",
        }),
      )

      expect(screen.getByText("OpenAI")).toBeInTheDocument()
      expect(
        screen.getByText("https://upstream.example/v1"),
      ).toBeInTheDocument()
      expect(
        screen.queryByText(
          "channelDialog:warnings.channelExists.modelMappingLabel",
        ),
      ).not.toBeInTheDocument()
    },
  )

  it("omits malformed mappings and mappings from other site types", () => {
    const channel = {
      name: "Mapped route",
      type: 1,
      base_url: "https://upstream.example/v1",
      models: "gpt-4",
      model_mapping: '{"gpt-4":4," ":"remote","gpt-4o":" "}',
    }

    expect(
      toDuplicateChannelWarningDetails({
        ...channel,
        ref: matchingResourceRef(7),
      })?.modelMapping,
    ).toEqual([])
    expect(
      toDuplicateChannelWarningDetails({
        ...channel,
        model_mapping:
          '{"gpt-4":"gpt-4-mini","invalid":{"key":"nested-secret"}}',
        ref: matchingResourceRef(7),
      })?.modelMapping,
    ).toEqual([{ source: "gpt-4", target: "gpt-4-mini" }])
    expect(
      toDuplicateChannelWarningDetails({
        ...channel,
        model_mapping: "{invalid",
        ref: matchingResourceRef(8),
      })?.modelMapping,
    ).toEqual([])
    expect(
      toDuplicateChannelWarningDetails({
        ...channel,
        model_mapping: '{"gpt-4":"gpt-4-mini"}',
        ref: matchingResourceRef(9, { siteType: SITE_TYPES.DONE_HUB }),
      })?.modelMapping,
    ).toEqual([])
  })

  it("renders the existing channel name and triggers both footer actions", () => {
    const onCancel = vi.fn()
    const onContinue = vi.fn()

    render(
      <DuplicateChannelWarningDialog
        isOpen
        existingChannelName="Primary Route"
        onCancel={onCancel}
        onContinue={onContinue}
      />,
    )

    expect(screen.getByText("Primary Route")).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "common:actions.cancel",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "channelDialog:warnings.channelExists.actions.continue",
      }),
    )

    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it("falls back to an empty channel name when no existing name is available", () => {
    render(
      <DuplicateChannelWarningDialog
        isOpen
        existingChannelName={null}
        onCancel={vi.fn()}
        onContinue={vi.fn()}
      />,
    )

    expect(
      screen.getByText("channelDialog:warnings.channelExists.subtitle"),
    ).toBeInTheDocument()
  })

  it("opens read-only details with a gateway link and never renders the secret", async () => {
    const onCancel = vi.fn()
    const onContinue = vi.fn()
    render(
      <DuplicateChannelWarningDialog
        isOpen
        existingChannelName="Primary Route"
        existingChannel={{
          ref: matchingResourceRef(101),
          id: "101",
          name: "Primary Route",
          type: "OpenAI",
          baseUrl: "https://upstream.example/v1",
          models: ["gpt-4.1", "gpt-4.1-mini"],
          modelMapping: [{ source: "gpt-4.1", target: "upstream-gpt-4.1" }],
          group: ["default", "example"],
          status: "1",
          priority: 3,
          weight: 2,
        }}
        consoleUrl="https://gateway.example/channels"
        onCancel={onCancel}
        onContinue={onContinue}
      />,
    )

    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    const detailsButton = screen.getByRole("button", {
      name: "channelDialog:warnings.channelExists.actions.viewDetails",
    })
    expect(detailsButton).toHaveAttribute("aria-haspopup", "dialog")
    expect(detailsButton).toHaveTextContent("Primary Route")
    expect(detailsButton).toHaveTextContent("#101")
    detailsButton.focus()
    fireEvent.click(detailsButton)

    expect(
      await screen.findByText(
        "channelDialog:warnings.channelExists.detailsDescription",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText("101")).toBeInTheDocument()
    expect(screen.getByText("OpenAI")).toBeInTheDocument()
    expect(screen.getByText("default, example")).toBeInTheDocument()
    expect(screen.getByText("1")).toBeInTheDocument()
    expect(screen.getByText("3")).toBeInTheDocument()
    expect(screen.getByText("2")).toBeInTheDocument()
    expect(
      screen.getByText(
        "channelDialog:warnings.channelExists.modelMappingLabel",
      ),
    ).toBeInTheDocument()
    expect(screen.getAllByText("gpt-4.1", { exact: true })).toHaveLength(2)
    expect(screen.getByText("upstream-gpt-4.1")).toBeInTheDocument()
    expect(
      screen.getByRole("listitem", {
        name: JSON.stringify({
          key: "channelDialog:warnings.channelExists.modelMappingDirection",
          options: {
            source: "gpt-4.1",
            target: "upstream-gpt-4.1",
          },
        }),
      }),
    ).toBeInTheDocument()
    expect(screen.getByText("→", { exact: true })).toBeInTheDocument()
    expect(screen.getByText("https://upstream.example/v1")).toBeInTheDocument()
    expect(screen.getByText("gpt-4.1-mini")).toBeInTheDocument()
    expect(
      screen.getByRole("link", {
        name: "channelDialog:warnings.channelExists.actions.openGateway",
      }),
    ).toHaveAttribute("href", "https://gateway.example/channels")
    expect(screen.queryByText("secret-value")).not.toBeInTheDocument()
    fireEvent.click(
      screen.getByRole("button", {
        name: "channelDialog:warnings.channelExists.actions.backToConfirmation",
      }),
    )
    await waitFor(() =>
      expect(
        screen.queryByText(
          "channelDialog:warnings.channelExists.detailsDescription",
        ),
      ).not.toBeInTheDocument(),
    )
    expect(onCancel).not.toHaveBeenCalled()
    expect(onContinue).not.toHaveBeenCalled()
    await waitFor(() => expect(detailsButton).toHaveFocus())
    expect(
      screen.getByRole("button", {
        name: "channelDialog:warnings.channelExists.actions.continue",
      }),
    ).toBeInTheDocument()
  })
})
