import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { HoverPopover } from "~/components/ui/HoverPopover"

describe("HoverPopover", () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it("supports openDelayMs on hover, keeps open when entering content, and closes after closeDelayMs", () => {
    vi.useFakeTimers()

    render(
      <HoverPopover
        openDelayMs={150}
        closeDelayMs={120}
        contentAriaLabel="Details"
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Info
          </button>
        )}
      >
        <div>Popover body</div>
      </HoverPopover>,
    )

    const trigger = screen.getByRole("button", { name: "Info" })

    // Leaving before openDelayMs cancels opening
    fireEvent.pointerEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(screen.queryByText("Popover body")).not.toBeInTheDocument()

    fireEvent.pointerLeave(trigger)
    act(() => {
      vi.advanceTimersByTime(100)
    })
    expect(screen.queryByText("Popover body")).not.toBeInTheDocument()

    // Staying past openDelayMs opens the popover
    fireEvent.pointerEnter(trigger)
    act(() => {
      vi.advanceTimersByTime(150)
    })
    const body = screen.getByText("Popover body")
    expect(body).toBeVisible()

    // Moving pointer from trigger into content keeps it open
    fireEvent.pointerLeave(trigger)
    fireEvent.pointerEnter(body)
    act(() => {
      vi.advanceTimersByTime(200)
    })
    expect(screen.getByText("Popover body")).toBeVisible()

    // Leaving content closes after closeDelayMs
    fireEvent.pointerLeave(body)
    act(() => {
      vi.advanceTimersByTime(120)
    })
    expect(screen.queryByText("Popover body")).not.toBeInTheDocument()
  })

  it("pins open on click until clicked again or dismissed with Escape", async () => {
    const user = userEvent.setup()

    render(
      <HoverPopover
        openDelayMs={150}
        closeDelayMs={120}
        contentAriaLabel="Details"
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Info
          </button>
        )}
      >
        <div>Popover body</div>
      </HoverPopover>,
    )

    const trigger = screen.getByRole("button", { name: "Info" })

    await user.click(trigger)
    expect(screen.getByText("Popover body")).toBeVisible()

    // Leaving pointer while pinned should not close
    await user.unhover(trigger)
    expect(screen.getByText("Popover body")).toBeVisible()

    // Escape closes and resets pinned state
    await user.keyboard("{Escape}")
    expect(screen.queryByText("Popover body")).not.toBeInTheDocument()
    expect(trigger).toHaveFocus()

    // Re-click pins again, second click unpins and closes
    await user.click(trigger)
    expect(screen.getByText("Popover body")).toBeVisible()
    await user.click(trigger)
    expect(screen.queryByText("Popover body")).not.toBeInTheDocument()
  })

  it("stays open after the trigger loses pointer hover while it keeps focus", () => {
    vi.useFakeTimers()

    render(
      <HoverPopover
        closeDelayMs={120}
        contentAriaLabel="Details"
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            Info
          </button>
        )}
      >
        <div>Popover body</div>
      </HoverPopover>,
    )

    const trigger = screen.getByRole("button", { name: "Info" })
    fireEvent.focus(trigger)
    expect(screen.getByText("Popover body")).toBeVisible()

    fireEvent.pointerEnter(trigger)
    fireEvent.pointerLeave(trigger)
    act(() => vi.advanceTimersByTime(120))

    expect(screen.getByText("Popover body")).toBeVisible()
  })
})

describe("FieldHelpPopover", () => {
  it("opens on hover and click using the shared HoverPopover behavior", async () => {
    const user = userEvent.setup()

    render(
      <FieldHelpPopover label="API Endpoint Help" content="Enter base URL" />,
    )

    const trigger = screen.getByRole("button", { name: "API Endpoint Help" })
    await user.hover(trigger)
    expect(screen.getByText("Enter base URL")).toBeVisible()

    await user.click(trigger)
    expect(screen.getByText("Enter base URL")).toBeVisible()
  })
})
