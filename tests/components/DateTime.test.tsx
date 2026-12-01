import { act, fireEvent, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { DATE_TIME_DISCLOSURES, DateTime } from "~/components/DateTime"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"
import { render } from "~~/tests/test-utils/render"

const renderTime = (element: React.ReactElement) =>
  render(element, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })

afterEach(() => vi.useRealTimers())

describe("DateTime", () => {
  it.each([DATE_TIME_DISCLOSURES.Tooltip, DATE_TIME_DISCLOSURES.Inline])(
    "preserves contextual text and a noninteractive fallback with %s disclosure",
    (disclosure) => {
      vi.useFakeTimers({ toFake: ["Date"] })
      vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
      const { rerender } = renderTime(
        <DateTime
          value={new Date(2026, 10, 28, 14, 25)}
          disclosure={disclosure}
        >
          {(text) => `Updated: ${text}`}
        </DateTime>,
      )
      expect(screen.getByRole("time")).toHaveTextContent(
        "Updated: 5 minutes ago",
      )
      rerender(
        <DateTime value={null} fallback="Never" disclosure={disclosure}>
          {(text) => `Updated: ${text}`}
        </DateTime>,
      )
      expect(screen.getByText("Updated: Never")).toBeVisible()
      expect(screen.getByText("Updated: Never")).not.toHaveAttribute("tabindex")
      expect(screen.queryByRole("time")).not.toBeInTheDocument()
    },
  )

  it.each([TIME_DISPLAY_MODES.Auto, TIME_DISPLAY_MODES.Relative])(
    "uses the actual current time for new %s results between clock ticks",
    (mode) => {
      vi.useFakeTimers()
      vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
      const { rerender } = renderTime(
        <DateTime value={new Date(2026, 10, 28, 14, 25)} mode={mode} />,
      )
      act(() => vi.advanceTimersByTime(50_000))
      const finishedAt = new Date()
      rerender(<DateTime value={finishedAt} mode={mode} />)
      expect(screen.getByRole("time")).toHaveTextContent("a few seconds ago")
    },
  )

  it("uses the actual current time when a timestamp joins an already running clock", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    renderTime(<DateTime value={new Date(2026, 10, 28, 14, 25)} />)
    act(() => vi.advanceTimersByTime(50_000))
    renderTime(
      <DateTime value={new Date()} mode={TIME_DISPLAY_MODES.Relative} />,
    )
    expect(screen.getByText("a few seconds ago")).toBeVisible()
  })

  it("shows exact details inline inside an existing tooltip without adding an interaction", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    const onClick = vi.fn()
    const value = new Date(2026, 10, 28, 14, 25)
    renderTime(
      <button onClick={onClick}>
        <DateTime
          value={value}
          mode={TIME_DISPLAY_MODES.Relative}
          disclosure={DATE_TIME_DISCLOSURES.Inline}
        />
      </button>,
    )
    const time = screen.getByRole("time")
    expect(time).toHaveTextContent("5 minutes ago")
    expect(time).toHaveTextContent(value.toLocaleString("en"))
    expect(time).not.toHaveAttribute("tabindex")
    fireEvent.click(time)
    expect(onClick).toHaveBeenCalledOnce()
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument()
  })
  it("exposes exact time on keyboard focus and click", async () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    const user = userEvent.setup()
    renderTime(<DateTime value={new Date(2026, 10, 28, 14, 25)} />)
    const time = screen.getByText("5 minutes ago")
    expect(time).toHaveAttribute(
      "datetime",
      new Date(2026, 10, 28, 14, 25).toISOString(),
    )
    await user.tab()
    expect(time).toHaveFocus()
    expect(await screen.findByRole("tooltip")).toHaveTextContent("2026")
    await user.keyboard("{Escape}")
    await user.click(time)
    expect(await screen.findByRole("tooltip")).toBeVisible()
  })

  it.each(["{Enter}", " "])(
    "keeps %s on the focused timestamp from activating a surrounding row",
    async (key) => {
      const onRowKeyDown = vi.fn()
      const user = userEvent.setup()
      renderTime(
        <div onKeyDown={onRowKeyDown}>
          <DateTime value={new Date(2026, 10, 28, 14, 25)} />
        </div>,
      )

      await user.tab()
      expect(screen.getByRole("time")).toHaveFocus()
      expect(await screen.findByRole("tooltip")).toBeVisible()
      await user.keyboard(key)
      expect(onRowKeyDown).not.toHaveBeenCalled()
      await user.keyboard("{ArrowDown}")
      expect(onRowKeyDown).toHaveBeenCalledOnce()
    },
  )

  it("refreshes ages while mounted and catches up when the window regains focus", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    const { unmount } = renderTime(
      <DateTime value={new Date(2026, 10, 28, 14, 25)} />,
    )
    expect(screen.getByText("5 minutes ago")).toBeVisible()
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByText("6 minutes ago")).toBeVisible()
    vi.setSystemTime(new Date(2026, 10, 28, 15, 25))
    fireEvent.focus(window)
    expect(screen.getByText("an hour ago")).toBeVisible()
    unmount()
  })

  it("shows a noninteractive fallback for unavailable times", () => {
    renderTime(<DateTime value={NaN} fallback="Never synced" />)
    expect(screen.getByText("Never synced")).not.toHaveAttribute("tabindex")
    expect(screen.queryByRole("time")).not.toBeInTheDocument()
  })

  it("switches an open page to a calendar date at seven days and catches up after visibility changes", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2026, 10, 28, 14, 29))
    renderTime(<DateTime value={new Date(2026, 10, 21, 14, 30)} />)
    expect(screen.getByRole("time")).toHaveTextContent("7 days ago")
    act(() => vi.advanceTimersByTime(60_000))
    expect(screen.getByRole("time")).toHaveTextContent("11/21 14:30")
    vi.setSystemTime(new Date(2027, 0, 1))
    fireEvent(document, new Event("visibilitychange"))
    expect(screen.getByRole("time")).toHaveTextContent("2026/11/21 14:30")
  })
})
