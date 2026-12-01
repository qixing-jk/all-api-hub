import { act, fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createProfileSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { ModelSourceUrlActions } from "~/features/ModelList/catalog/ModelSourceUrlActions"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { createTab } from "~/utils/browser/tabs"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"
import { render, screen, waitFor, within } from "~~/tests/test-utils/render"

vi.mock("~/utils/browser/tabs", () => ({
  createTab: vi.fn().mockResolvedValue(undefined),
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
    act(() => vi.advanceTimersByTime(120))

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
})
