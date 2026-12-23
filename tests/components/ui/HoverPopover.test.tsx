import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { FieldHelpPopover } from "~/components/FieldHelpPopover"
import { HoverPopover } from "~/components/ui/HoverPopover"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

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

  it("keeps a keyboard-focused trigger open after pointer entry and leave", async () => {
    const user = userEvent.setup()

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
    await user.tab()
    expect(trigger).toHaveFocus()

    vi.useFakeTimers()
    fireEvent.pointerEnter(trigger)
    fireEvent.pointerLeave(trigger)
    await act(() => vi.advanceTimersByTimeAsync(120))

    expect(screen.getByRole("dialog", { name: "Details" })).toBeVisible()
    expect(trigger).toHaveFocus()
  })

  it("does not schedule closure when focus moves within the trigger", () => {
    vi.useFakeTimers()

    render(
      <HoverPopover
        closeDelayMs={120}
        contentAriaLabel="Details"
        renderTrigger={(triggerProps) => (
          <button type="button" {...triggerProps}>
            <span>Info</span>
          </button>
        )}
      >
        <div>Popover body</div>
      </HoverPopover>,
    )

    const trigger = screen.getByRole("button", { name: "Info" })
    const label = screen.getByText("Info")
    fireEvent.focus(trigger)
    fireEvent.blur(trigger, { relatedTarget: label })
    act(() => vi.advanceTimersByTime(120))

    expect(screen.getByRole("dialog")).toBeVisible()
  })

  it("stays open while focus moves inside the content and closes after focus leaves it", () => {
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
        <>
          <button type="button">Open details</button>
          <button type="button">More details</button>
        </>
      </HoverPopover>,
    )

    const trigger = screen.getByRole("button", { name: "Info" })
    fireEvent.focus(trigger)
    const content = screen.getByRole("dialog")
    const action = screen.getByRole("button", { name: "Open details" })
    const nextAction = screen.getByRole("button", { name: "More details" })

    fireEvent.focus(action)
    fireEvent.blur(trigger, { relatedTarget: action })
    fireEvent.blur(action, { relatedTarget: nextAction })
    act(() => vi.advanceTimersByTime(120))
    expect(content).toBeVisible()

    fireEvent.focus(nextAction)
    fireEvent.blur(nextAction, { relatedTarget: document.body })
    act(() => vi.advanceTimersByTime(120))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

  it("keeps content open while pinned and prevents an outside dismissal on the trigger", () => {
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
    fireEvent.pointerDown(trigger)
    fireEvent.click(trigger)
    const content = screen.getByRole("dialog")
    fireEvent.blur(trigger, { relatedTarget: document.body })
    fireEvent.pointerDown(trigger)
    fireEvent.blur(content, { relatedTarget: document.body })
    act(() => vi.advanceTimersByTime(120))

    expect(content).toBeVisible()
  })

  it("closes through the popover dismissal path when Escape is pressed", async () => {
    const user = userEvent.setup()

    render(
      <HoverPopover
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
    expect(screen.getByRole("dialog")).toBeVisible()

    await user.keyboard("{Escape}")

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })
})

describe("FieldHelpPopover", () => {
  it("keeps a hover preview open when tabbing onto its trigger, then dismisses on outside focus", async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <>
        <button type="button">Previous</button>
        <FieldHelpPopover label="Details" content="Explanation" />
        <button type="button">Next</button>
      </>,
    )
    const trigger = await screen.findByRole("button", { name: "Details" })
    await user.click(screen.getByRole("button", { name: "Previous" }))
    await user.hover(trigger)
    expect(screen.getByRole("dialog")).toBeVisible()
    await user.tab()
    expect(trigger).toHaveFocus()
    expect(screen.getByRole("dialog")).toBeVisible()
    await user.tab()
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus()
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
  })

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
