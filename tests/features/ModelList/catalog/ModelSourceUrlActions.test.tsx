import { act, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AccountScopeBar } from "~/components/AccountScopeBar"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { ProductAnalyticsScope } from "~/contexts/ProductAnalyticsScopeContext"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ModelSourceUrlActions } from "~/features/ModelList/catalog/ModelSourceUrlActions"
import toast from "~/lib/notify"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { createTab } from "~/utils/browser/tabs"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"
import { render, screen, waitFor, within } from "~~/tests/test-utils/render"

const { trackProductAnalyticsActionStartedMock } = vi.hoisted(() => ({
  trackProductAnalyticsActionStartedMock: vi.fn(),
}))

vi.mock("~/utils/browser/tabs", () => ({
  createTab: vi.fn().mockResolvedValue(undefined),
}))

vi.mock("~/lib/notify", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("~/services/productAnalytics/actions", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/productAnalytics/actions")
  >()),
  trackProductAnalyticsActionStarted: trackProductAnalyticsActionStartedMock,
}))

const profileSource = createProfileSource({
  id: "profile-1",
  name: "Reusable Key",
  apiType: API_TYPES.OPENAI_COMPATIBLE,
  baseUrl: "https://profile.example.com",
  apiKey: "test-key",
  tagIds: [],
  notes: "",
  createdAt: 1,
  updatedAt: 2,
})

const renderOptions = {
  withUserPreferencesProvider: false,
  withThemeProvider: false,
}

function advanceHoverCloseDelay() {
  act(() => vi.advanceTimersByTime(120))
}

function renderAccountPicker(source: ReturnType<typeof createAccountSource>) {
  return render(
    <AccountScopeBar
      view={MENU_ITEM_IDS.MODELS}
      label="Source"
      selector={{
        "data-testid": "picker",
        value: source.value,
        options: [{ value: source.value, label: source.account.name }],
        onChange: vi.fn(),
      }}
      siteUrl={source.account.baseUrl}
      switchTestId="keys"
      onSwitchView={vi.fn()}
    />,
    renderOptions,
  )
}

describe("ModelSourceUrlActions", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("keeps command focus after keyboard-opened menus lose pointer hover", async () => {
    const user = userEvent.setup()
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    render(
      <ModelSourceUrlActions
        source={source}
        accountFilter={{
          label: "Example Account",
          active: false,
          onToggle: vi.fn(),
        }}
      />,
      renderOptions,
    )

    const trigger = screen.getByRole("button", { name: "Example Account" })
    await user.tab()
    await user.keyboard("{Enter}")
    const command = within(screen.getByRole("dialog")).getByRole("button", {
      name: "Example Account",
    })
    expect(command).toHaveFocus()
    vi.useFakeTimers()
    fireEvent.mouseLeave(trigger)
    fireEvent.mouseLeave(screen.getByRole("dialog"))
    advanceHoverCloseDelay()

    expect(command).toBeVisible()
    expect(command).toHaveFocus()
  })

  it("does not move search focus when a source capsule opens by hover", async () => {
    const user = userEvent.setup()
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    render(
      <>
        <input aria-label="Search models" />
        <ModelSourceUrlActions
          source={source}
          accountFilter={{
            label: "Example Account",
            active: false,
            onToggle: vi.fn(),
          }}
        />
      </>,
      renderOptions,
    )

    const search = screen.getByRole("textbox", { name: "Search models" })
    await user.click(search)
    await user.hover(screen.getByRole("button", { name: "Example Account" }))

    expect(search).toHaveFocus()
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    ).toBeVisible()
  })

  it.each(["{Enter}", " "])(
    "opens desktop account commands with %j and lets the keyboard copy, open, and filter",
    async (key) => {
      const user = userEvent.setup()
      const writeText = vi.spyOn(navigator.clipboard, "writeText")
      const onToggle = vi.fn()
      const source = createAccountSource(
        buildModelListAccountFixture(SITE_TYPES.NEW_API),
      )
      render(
        <ModelSourceUrlActions
          source={source}
          accountFilter={{ label: "Example Account", active: false, onToggle }}
        />,
        renderOptions,
      )

      await user.tab()
      const trigger = screen.getByRole("button", { name: "Example Account" })
      expect(trigger).toHaveFocus()
      await user.keyboard(key)
      expect(onToggle).not.toHaveBeenCalled()
      expect(
        within(screen.getByRole("dialog")).getByRole("button", {
          name: "Example Account",
        }),
      ).toHaveFocus()

      await user.tab()
      expect(
        screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
      ).toHaveFocus()
      await user.keyboard("{Enter}")
      await waitFor(() =>
        expect(writeText).toHaveBeenCalledWith(source.account.baseUrl),
      )
      await waitFor(() => expect(trigger).toHaveFocus())

      await user.keyboard(key)
      await user.tab()
      await user.tab()
      expect(
        screen.getByRole("button", { name: "modelList:actions.openSite" }),
      ).toHaveFocus()
      await user.keyboard("{Enter}")
      expect(createTab).toHaveBeenCalledWith(
        "https://account.example.invalid/",
        true,
      )
      await waitFor(() => expect(trigger).toHaveFocus())

      await user.keyboard(key)
      await user.keyboard("{Enter}")
      expect(onToggle).toHaveBeenCalledTimes(1)
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      await waitFor(() => expect(trigger).toHaveFocus())
    },
  )

  it("leaves an account filter unchanged for unrelated keyboard input", async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    render(
      <ModelSourceUrlActions
        source={source}
        accountFilter={{ label: "Example Account", active: true, onToggle }}
      />,
      renderOptions,
    )

    await user.tab()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "common:actions.clear" }),
    ).toHaveFocus()
    await user.keyboard("{ArrowDown}")

    expect(onToggle).not.toHaveBeenCalled()
  })

  it("opens a profile's source commands with the keyboard and returns focus on dismissal", async () => {
    const user = userEvent.setup()
    render(
      <ModelSourceUrlActions
        source={profileSource}
        sourceBadge={{ label: "Reusable Key" }}
      />,
      renderOptions,
    )

    await user.tab()
    const trigger = screen.getByRole("button", { name: "Reusable Key" })
    expect(trigger).toHaveFocus()
    await user.keyboard("{Enter}")
    const copy = screen.getByRole("button", {
      name: "modelList:actions.copySiteUrl",
    })
    expect(copy).toHaveFocus()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "modelList:actions.openSite" }),
    ).toHaveFocus()
    await user.keyboard("{Enter}")
    expect(createTab).toHaveBeenCalledWith("https://profile.example.com/", true)
    await waitFor(() => expect(trigger).toHaveFocus())

    await user.keyboard(" ")
    expect(screen.getByRole("dialog")).toBeVisible()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it.each(["click", "Tab"])(
    "keeps a hovered profile menu open after %s until the next click",
    async (activation) => {
      const user = userEvent.setup()
      render(
        <>
          <input aria-label="Search models" />
          <ModelSourceUrlActions
            source={profileSource}
            sourceBadge={{ label: "Reusable Key" }}
          />
        </>,
        renderOptions,
      )
      const trigger = screen.getByRole("button", { name: "Reusable Key" })
      await user.tab()
      await user.hover(trigger)
      expect(screen.getByRole("dialog")).toBeVisible()
      if (activation === "click") await user.click(trigger)
      else await user.tab()
      expect(trigger).toHaveFocus()
      vi.useFakeTimers()
      fireEvent.mouseLeave(trigger)
      advanceHoverCloseDelay()
      expect(screen.getByRole("dialog")).toBeVisible()
      vi.useRealTimers()
      await user.click(trigger)
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    },
  )

  it("opens profile source commands by pointer activation", () => {
    render(
      <ModelSourceUrlActions
        source={profileSource}
        sourceBadge={{ label: "Reusable Key" }}
      />,
      renderOptions,
    )

    fireEvent.click(screen.getByRole("button", { name: "Reusable Key" }), {
      detail: 1,
    })

    expect(screen.getByRole("dialog")).toBeVisible()
    vi.useFakeTimers()
    fireEvent.mouseLeave(screen.getByRole("button", { name: "Reusable Key" }))
    fireEvent.mouseLeave(screen.getByRole("dialog"))
    advanceHoverCloseDelay()
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
    ).toBeVisible()
  })

  it("tracks compact source copy and open actions while running both commands", async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, "writeText")
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    render(
      <ProductAnalyticsScope
        featureId={PRODUCT_ANALYTICS_FEATURE_IDS.ModelList}
        surfaceId={PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions}
        entrypoint={PRODUCT_ANALYTICS_ENTRYPOINTS.Options}
      >
        <ModelSourceUrlActions
          source={source}
          accountFilter={{
            label: "Example Account",
            active: false,
            onToggle: vi.fn(),
          }}
        />
      </ProductAnalyticsScope>,
      renderOptions,
    )

    const trigger = screen.getByRole("button", { name: "Example Account" })
    await user.tab()
    await user.keyboard("{Enter}")
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "modelList:actions.copySiteUrl",
      }),
    )
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith(source.account.baseUrl),
    )
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.CopyAccountSiteUrl,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })

    await user.keyboard("{Enter}")
    await user.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "modelList:actions.openSite",
      }),
    )
    expect(createTab).toHaveBeenCalledWith(
      "https://account.example.invalid/",
      true,
    )
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledWith({
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ModelList,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenAccountSite,
      surfaceId: PRODUCT_ANALYTICS_SURFACE_IDS.OptionsModelListRowActions,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    })
    expect(trackProductAnalyticsActionStartedMock).toHaveBeenCalledTimes(2)
    expect(trigger).toBeInTheDocument()
  })

  it("copies the trimmed account URL and opens it in a new tab from the selector", async () => {
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, "writeText")
    const source = createAccountSource({
      ...buildModelListAccountFixture(SITE_TYPES.NEW_API),
      baseUrl: "  http://account.example.invalid  ",
    })
    renderAccountPicker(source)

    await user.click(
      screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
    )
    await waitFor(() =>
      expect(writeText).toHaveBeenCalledWith("http://account.example.invalid"),
    )

    await user.click(
      screen.getByRole("button", { name: "modelList:actions.openSite" }),
    )
    expect(createTab).toHaveBeenCalledWith(
      "http://account.example.invalid/",
      true,
    )
  })

  it("allows retrying a failed copy from the same selector button", async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValueOnce(
      new Error("denied"),
    )
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    renderAccountPicker(source)
    const copy = screen.getByRole("button", {
      name: "modelList:actions.copySiteUrl",
    })

    await user.click(copy)
    expect(toast.error).toHaveBeenCalledWith("common:feedback.copyFailed")
    expect(toast.success).not.toHaveBeenCalled()
    await user.click(copy)
    expect(await navigator.clipboard.readText()).toBe(source.account.baseUrl)
    expect(toast.success).toHaveBeenCalledWith(
      "modelList:messages.siteUrlCopied",
    )
  })

  it.each([SITE_TYPES.NEW_API, SITE_TYPES.SUB2API])(
    "uses equal-size ghost icons for both %s account selector actions",
    (siteType) => {
      const source = createAccountSource(buildModelListAccountFixture(siteType))
      renderAccountPicker(source)

      for (const name of [
        "modelList:actions.copySiteUrl",
        "modelList:actions.openSite",
      ]) {
        const action = screen.getByRole("button", { name })
        expect(action).toHaveClass("size-8", "bg-transparent")
        expect(action.textContent).toBe("")
      }
    },
  )

  it.each([
    ["mailto:help@example.com", 1],
    ["invalid", 1],
    ["   ", 0],
  ] as const)(
    "hides open and shows the expected copy action count for account URL %j",
    (baseUrl, copyCount) => {
      const source = createAccountSource({
        ...buildModelListAccountFixture(SITE_TYPES.NEW_API),
        baseUrl,
      })
      renderAccountPicker(source)
      expect(
        screen.queryByRole("button", { name: "modelList:actions.openSite" }),
      ).not.toBeInTheDocument()
      expect(
        screen.queryAllByRole("button", {
          name: "modelList:actions.copySiteUrl",
        }),
      ).toHaveLength(copyCount)
    },
  )

  it("renders a source label without a URL as a non-interactive badge", () => {
    const source = createProfileSource({
      ...profileSource.profile,
      baseUrl: "",
    })
    render(
      <ModelSourceUrlActions
        source={source}
        sourceBadge={{ label: "Reusable Key", title: "Saved credential" }}
      />,
      renderOptions,
    )

    expect(
      screen.getByText("Reusable Key").closest('[data-slot="badge"]'),
    ).toHaveAttribute("title", "Saved credential")
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it.each(["{Enter}", " "])(
    "toggles an active account filter from its keyboard-accessible clear control with %s",
    async (key) => {
      const user = userEvent.setup()
      const onToggle = vi.fn()
      const source = createAccountSource(
        buildModelListAccountFixture(SITE_TYPES.NEW_API),
      )
      render(
        <ModelSourceUrlActions
          source={source}
          accountFilter={{ label: "Example Account", active: true, onToggle }}
        />,
        renderOptions,
      )

      await user.tab()
      await user.tab()
      const clear = screen.getByRole("button", { name: "common:actions.clear" })
      expect(clear).toHaveFocus()
      await user.keyboard(key)
      expect(onToggle).toHaveBeenCalledOnce()
    },
  )

  it("omits empty source actions when no label or filter is available", () => {
    const source = createProfileSource({
      ...profileSource.profile,
      baseUrl: "",
    })
    const { container } = render(
      <ModelSourceUrlActions source={source} />,
      renderOptions,
    )

    expect(container).toBeEmptyDOMElement()
  })

  it("uses the filter label as a title when an account has no address", () => {
    const source = createAccountSource({
      ...buildModelListAccountFixture(SITE_TYPES.NEW_API),
      baseUrl: "",
    })
    render(
      <ModelSourceUrlActions
        source={source}
        accountFilter={{
          label: "Address unavailable",
          active: false,
          onToggle: vi.fn(),
        }}
      />,
      renderOptions,
    )

    expect(
      screen.getByRole("button", { name: "Address unavailable" }),
    ).toHaveAttribute("title", "Address unavailable")
  })

  it("cancels the delayed hover close when the pointer returns and clears it on unmount", () => {
    vi.useFakeTimers()
    const source = createAccountSource(
      buildModelListAccountFixture(SITE_TYPES.NEW_API),
    )
    const view = render(
      <ModelSourceUrlActions
        source={source}
        sourceBadge={{ label: "Example Account" }}
      />,
      renderOptions,
    )
    const trigger = screen.getByRole("button", { name: "Example Account" })

    fireEvent.mouseEnter(trigger)
    expect(screen.getByRole("dialog")).toBeVisible()
    fireEvent.mouseLeave(trigger)
    fireEvent.mouseEnter(trigger)
    advanceHoverCloseDelay()
    expect(screen.getByRole("dialog")).toBeVisible()

    fireEvent.mouseLeave(trigger)
    view.unmount()
    advanceHoverCloseDelay()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("closes a hover preview after leaving and removes its pending close on dismissal", () => {
    vi.useFakeTimers()
    const source = createProfileSource(profileSource.profile)
    render(
      <ModelSourceUrlActions
        source={source}
        sourceBadge={{ label: "Reusable Key" }}
      />,
      renderOptions,
    )
    const trigger = screen.getByRole("button", { name: "Reusable Key" })

    fireEvent.mouseEnter(trigger)
    fireEvent.mouseLeave(trigger)
    advanceHoverCloseDelay()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    fireEvent.mouseEnter(trigger)
    fireEvent.mouseLeave(trigger)
    fireEvent.keyDown(trigger, { key: "Escape" })
    advanceHoverCloseDelay()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it.each(["inline", "popover"])(
    "keeps non-web URLs copy-only in %s actions",
    async (placement) => {
      const user = userEvent.setup()
      const source = createProfileSource({
        ...profileSource.profile,
        baseUrl: "mailto:help@example.com",
      })
      const sourceBadge =
        placement === "popover" ? { label: "Reusable Key" } : undefined
      render(
        <ModelSourceUrlActions source={source} sourceBadge={sourceBadge} />,
        renderOptions,
      )
      if (sourceBadge) {
        await user.tab()
        await user.keyboard("{Enter}")
      }

      expect(
        screen.queryByRole("button", { name: "modelList:actions.openSite" }),
      ).not.toBeInTheDocument()
      await user.click(
        screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
      )
      expect(await navigator.clipboard.readText()).toBe(source.profile.baseUrl)
      expect(createTab).not.toHaveBeenCalled()
    },
  )

  it("renders compact icon actions when no source badge is needed", () => {
    render(<ModelSourceUrlActions source={profileSource} />, renderOptions)

    expect(
      screen.getByRole("button", { name: "modelList:actions.copySiteUrl" }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "modelList:actions.openSite" }),
    ).toBeVisible()
  })
})
