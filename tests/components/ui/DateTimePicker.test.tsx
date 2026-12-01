import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { DateTimePicker } from "~/components/ui/DateTimePicker"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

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
