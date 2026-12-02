import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { DateTimePicker } from "~/components/ui/DateTimePicker"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

afterEach(() => {
  vi.useRealTimers()
})

it("selects a date, preserves local time, and returns focus to the picker", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="expire"
      label="Expiration"
      value="2030-01-10T09:45"
      placeholder="No expiration"
      onChange={onChange}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const picker = screen.getByRole("button", { name: /Expiration/ })
  await user.click(picker)
  await user.click(screen.getByRole("button", { name: /January 18th, 2030/ }))
  expect(onChange).toHaveBeenLastCalledWith("2030-01-18T09:45")
  const time = screen.getByLabelText("common:datePicker.time")
  expect(time).toHaveValue("09:45")
  fireEvent.change(time, { target: { value: "17:20" } })
  expect(onChange).toHaveBeenLastCalledWith("2030-01-10T17:20")
  await user.keyboard("{Escape}")
  expect(picker).toHaveFocus()
})

it("passes date-time presets through exactly, including a null reset", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="expire"
      label="Expiration"
      value=""
      placeholder="No expiration"
      onChange={onChange}
      presets={[
        { label: "Known date", value: () => "2030-01-10T09:45" },
        { label: "Never", value: () => null },
      ]}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  const picker = screen.getByRole("button", { name: /Expiration/ })
  await user.click(picker)
  await user.click(screen.getByRole("button", { name: "Known date" }))
  expect(onChange).toHaveBeenLastCalledWith("2030-01-10T09:45")
  expect(picker).toHaveAttribute("aria-expanded", "false")
  await user.click(picker)
  await user.click(screen.getByRole("button", { name: "Never" }))
  expect(onChange).toHaveBeenLastCalledWith(null)
})

it("commits date and time drafts when the picker closes", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="expire"
      label="Expiration"
      value="2030-01-10T09:45"
      placeholder="No expiration"
      onChange={onChange}
      commitOnClose
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const picker = screen.getByRole("button", { name: /Expiration/ })
  await user.click(picker)
  const time = screen.getByLabelText("common:datePicker.time")
  fireEvent.change(time, { target: { value: "" } })
  expect(onChange).not.toHaveBeenCalled()

  fireEvent.change(time, { target: { value: "17:20" } })
  expect(onChange).not.toHaveBeenCalled()
  await user.keyboard("{Escape}")
  expect(onChange).toHaveBeenCalledWith("2030-01-10T17:20")
})

it("uses the current local time when selecting a date without a time", async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2030-01-01T12:34:00"))
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="empty-time"
      label="Expiration"
      value="2030-01-10"
      placeholder="No expiration"
      onChange={onChange}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  fireEvent.click(screen.getByRole("button", { name: /Expiration/ }))
  fireEvent.click(screen.getByRole("button", { name: /January 18th, 2030/ }))
  const selectedValue = onChange.mock.calls[0]?.[0]
  expect(selectedValue).toBe("2030-01-18T12:34")
})

it("does not commit an unchanged draft when the picker closes", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="unchanged-draft"
      label="Expiration"
      value="2030-01-10T09:45"
      placeholder="No expiration"
      onChange={onChange}
      commitOnClose
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const picker = screen.getByRole("button", { name: /Expiration/ })
  await user.click(picker)
  await user.keyboard("{Escape}")
  expect(onChange).not.toHaveBeenCalled()
})

it("does not notify when a draft is changed and restored to the committed time", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <DateTimePicker
      id="restored-draft"
      label="Expiration"
      value="2030-01-10T09:45"
      placeholder="No expiration"
      onChange={onChange}
      commitOnClose
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  const picker = screen.getByRole("button", { name: /Expiration/ })
  await user.click(picker)
  const time = screen.getByLabelText("common:datePicker.time")
  fireEvent.change(time, { target: { value: "17:20" } })
  fireEvent.change(time, { target: { value: "09:45" } })
  await user.keyboard("{Escape}")

  expect(onChange).not.toHaveBeenCalled()
})

it("renders the placeholder for an invalid date without enabling time entry", () => {
  render(
    <DateTimePicker
      id="invalid-date"
      label="Expiration"
      value="2030-02-30T09:45"
      placeholder="No expiration"
      onChange={vi.fn()}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )

  expect(screen.getByRole("button", { name: /Expiration/ })).toHaveTextContent(
    "No expiration",
  )
})
