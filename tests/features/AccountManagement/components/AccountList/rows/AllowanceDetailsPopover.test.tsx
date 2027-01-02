import { fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it } from "vitest"

import { AllowanceDetailsPopover } from "~/features/AccountManagement/components/AccountList/rows/AllowanceDetailsPopover"
import { render } from "~~/tests/test-utils/render"

describe("AllowanceDetailsPopover", () => {
  it("tabs into interactive details and back to the trigger without moving hover focus", async () => {
    const user = userEvent.setup()
    render(
      <>
        <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
          <button>Open check-in page</button>
        </AllowanceDetailsPopover>
        <button>Next account</button>
      </>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Check-in details",
    })
    const nextAccount = screen.getByRole("button", { name: "Next account" })
    nextAccount.focus()
    await user.hover(trigger)
    expect(screen.getByRole("dialog")).toBeVisible()
    expect(nextAccount).toHaveFocus()
    await user.unhover(trigger)
    await user.tab({ shift: true })
    expect(trigger).toHaveFocus()
    await user.tab()
    const close = screen.getByRole("button", { name: "common:actions.close" })
    expect(close).toHaveFocus()
    await user.tab({ shift: true })
    expect(trigger).toHaveFocus()
    await user.tab()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "Open check-in page" }),
    ).toHaveFocus()
    await user.tab()
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(nextAccount).toHaveFocus()
    })
  })

  it("lets forward Tab leave a details panel with no action button", async () => {
    const user = userEvent.setup()
    render(
      <>
        <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
          <p>Unavailable account details</p>
        </AllowanceDetailsPopover>
        <button>Next account</button>
      </>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Check-in details",
    })
    const nextAccount = screen.getByRole("button", { name: "Next account" })
    trigger.focus()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "common:actions.close" }),
    ).toHaveFocus()
    await user.tab()
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(nextAccount).toHaveFocus()
    })
  })

  it.each([
    {
      name: "display-none ancestor",
      unavailable: (
        <div style={{ display: "none" }}>
          <button>Unavailable action</button>
        </div>
      ),
    },
    {
      name: "visibility-hidden ancestor",
      unavailable: (
        <div style={{ visibility: "hidden" }}>
          <button>Unavailable action</button>
        </div>
      ),
    },
    {
      name: "inert ancestor",
      unavailable: (
        <div inert>
          <button>Unavailable action</button>
        </div>
      ),
    },
    {
      name: "aria-hidden ancestor",
      unavailable: (
        <div aria-hidden="true">
          <button>Unavailable action</button>
        </div>
      ),
    },
  ])(
    "skips a successor with a $name when tabbing out",
    async ({ unavailable }) => {
      const user = userEvent.setup()
      render(
        <>
          <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
            <p>Account details</p>
          </AllowanceDetailsPopover>
          {unavailable}
          <button>Next available action</button>
        </>,
      )
      const trigger = await screen.findByRole("button", {
        name: "Check-in details",
      })
      await user.tab()
      expect(trigger).toHaveFocus()
      await user.tab()
      expect(
        screen.getByRole("button", { name: "common:actions.close" }),
      ).toHaveFocus()
      await user.tab()
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
        expect(
          screen.getByRole("button", { name: "Next available action" }),
        ).toHaveFocus()
      })
    },
  )

  it("closes on forward Tab when the details trigger is the last page control", async () => {
    const user = userEvent.setup()
    render(
      <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
        <p>Account details</p>
      </AllowanceDetailsPopover>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Check-in details",
    })
    await user.tab()
    expect(trigger).toHaveFocus()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "common:actions.close" }),
    ).toHaveFocus()
    await user.tab()
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      expect(trigger).not.toHaveFocus()
      expect(document.body).toHaveFocus()
    })
  })

  it("closes on forward Tab when a shadow-root trigger has no following control", async () => {
    const user = userEvent.setup()
    const host = document.createElement("div")
    document.body.append(host)
    const root = host.attachShadow({ mode: "open" })
    const container = document.createElement("div")
    root.append(container)
    try {
      render(
        <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
          <p>Account details</p>
        </AllowanceDetailsPopover>,
        { container },
      )
      const trigger = await within(container).findByRole("button", {
        name: "Check-in details",
      })
      await user.click(trigger)
      fireEvent.keyDown(trigger, { key: "Tab" })
      expect(
        screen.getByRole("button", { name: "common:actions.close" }),
      ).toHaveFocus()
      await user.tab()
      await waitFor(() => {
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
        expect(root.activeElement).toBeNull()
        expect(document.body).toHaveFocus()
      })
    } finally {
      host.remove()
    }
  })

  it("closes safely when the open panel anchor container is detached", async () => {
    const user = userEvent.setup()
    const { container } = render(
      <AllowanceDetailsPopover label="Check-in details" focusContentOnTab>
        <p>Account details</p>
      </AllowanceDetailsPopover>,
    )
    render(<button>Next available action</button>)
    const trigger = await screen.findByRole("button", {
      name: "Check-in details",
    })
    await user.tab()
    expect(trigger).toHaveFocus()
    await user.tab()
    expect(
      screen.getByRole("button", { name: "common:actions.close" }),
    ).toHaveFocus()
    container.remove()
    await user.tab()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
      // Radix's first document tab stop is a temporary focus guard removed on close.
      expect(document.body).toHaveFocus()
    })
  })

  it("returns focus to its trigger when Escape closes the panel from inside", async () => {
    const user = userEvent.setup()
    render(
      <AllowanceDetailsPopover label="Allowance details">
        <button>Inside details</button>
      </AllowanceDetailsPopover>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Allowance details",
    })
    await user.click(trigger)
    await user.click(screen.getByRole("button", { name: "Inside details" }))
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
  })
  it("closes a pinned detail panel with its close button and returns focus to the amount details trigger", async () => {
    const user = userEvent.setup()
    render(
      <AllowanceDetailsPopover label="Allowance details">
        <p>Daily plan: $8 remaining</p>
      </AllowanceDetailsPopover>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Allowance details",
    })
    await user.click(trigger)
    await user.click(
      screen.getByRole("button", { name: "common:actions.close" }),
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()
    expect(trigger).toHaveAttribute("aria-expanded", "false")
  })

  it("ignores touch previews and dismisses a pinned panel on outside interaction", async () => {
    const user = userEvent.setup()
    render(
      <>
        <AllowanceDetailsPopover label="Allowance details">
          $2 remaining
        </AllowanceDetailsPopover>
        <button>Next account</button>
      </>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Allowance details",
    })
    fireEvent.pointerEnter(trigger, { pointerType: "touch" })
    fireEvent.pointerLeave(trigger, { pointerType: "touch" })
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    await user.click(trigger)
    const panel = screen.getByRole("dialog")
    fireEvent.pointerEnter(panel, { pointerType: "touch" })
    fireEvent.pointerLeave(panel, { pointerType: "touch" })
    expect(panel).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Next account" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
  it("describes the allowance to keyboard users while retaining focus on the trigger", async () => {
    const user = userEvent.setup()
    render(
      <>
        <AllowanceDetailsPopover label="Allowance details">
          <p>Premium models: $2 remaining</p>
        </AllowanceDetailsPopover>
        <button>Next account</button>
      </>,
    )
    const trigger = await screen.findByRole("button", {
      name: "Allowance details",
    })
    expect(trigger).not.toHaveAccessibleDescription()
    await user.tab()
    expect(trigger).toHaveFocus()
    expect(
      screen.getByRole("dialog", { name: "Allowance details" }),
    ).toBeVisible()
    expect(trigger).toHaveAccessibleDescription("Premium models: $2 remaining")
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(trigger).not.toHaveAccessibleDescription()
    await user.tab()
    await user.tab({ shift: true })
    expect(screen.getByRole("dialog")).toBeVisible()
    await user.tab()
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    )
  })
})
