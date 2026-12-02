import userEvent from "@testing-library/user-event"
import dayjs from "dayjs"
import { afterEach, describe, expect, it, vi } from "vitest"

import { Calendar } from "~/components/ui/calendar"
import { DatePicker } from "~/components/ui/DatePicker"
import { parseDatePickerValue } from "~/components/ui/datePickerValue"
import { render, screen, within } from "~~/tests/test-utils/render"

const expiryPresets = {
  noExpiration: "No expiration",
  in7Days: "+7 days",
  in30Days: "+30 days",
  in90Days: "+90 days",
  in1Year: "+1 year",
}

const labels = {
  trigger: "Expiration date",
  placeholder: "Select expiration date",
  expiryPresets,
  naturalInput: {
    invalid: "Enter a recognizable date",
    label: "Natural date",
    openCalendar: "Open calendar",
    placeholder: "Try 7 days later",
    preview: "Will set to {{date}}",
  },
}

const appendedPortalContainers: HTMLElement[] = []

afterEach(() => {
  for (const portalContainer of appendedPortalContainers.splice(0)) {
    portalContainer.remove()
  }
})

describe("DatePicker", () => {
  it("offers only report dates and rejects a typed date outside that range", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DatePicker
        value="2026-07-11"
        onChange={onChange}
        labels={{
          trigger: "Report date",
          placeholder: "Select date",
          naturalInput: labels.naturalInput,
        }}
        range={{
          min: "2026-07-10",
          max: "2026-07-12",
          invalidMessage: "Outside report range",
        }}
        naturalInput
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.type(input, "2026-07-09")
    await user.keyboard("{Enter}")
    expect(screen.getByText("Outside report range")).toBeVisible()
    expect(onChange).not.toHaveBeenCalled()
    await user.click(
      screen.getByRole("button", { name: "Report date: Open calendar" }),
    )
    expect(
      screen.getByRole("button", { name: /July 9th, 2026/ }),
    ).toBeDisabled()
    expect(
      screen.queryByRole("button", { name: expiryPresets.noExpiration }),
    ).not.toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /July 12th, 2026/ }))
    expect(onChange).toHaveBeenCalledWith("2026-07-12")
  })

  it("applies quick expiry presets as canonical YYYY-MM-DD values", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<DatePicker value="" onChange={onChange} labels={labels} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: ${labels.placeholder}`,
      }),
    )
    await user.click(
      screen.getByRole("button", { name: expiryPresets.in7Days }),
    )

    expect(onChange).toHaveBeenCalledWith(
      dayjs().add(7, "day").format("YYYY-MM-DD"),
    )
  })

  it("applies every quick expiry preset from the popover", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(<DatePicker value="" onChange={onChange} labels={labels} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: ${labels.placeholder}`,
      }),
    )
    await user.click(
      screen.getByRole("button", { name: expiryPresets.in30Days }),
    )
    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: ${labels.placeholder}`,
      }),
    )
    await user.click(
      screen.getByRole("button", { name: expiryPresets.in90Days }),
    )
    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: ${labels.placeholder}`,
      }),
    )
    await user.click(
      screen.getByRole("button", { name: expiryPresets.in1Year }),
    )

    expect(onChange).toHaveBeenNthCalledWith(
      1,
      dayjs().add(30, "day").format("YYYY-MM-DD"),
    )
    expect(onChange).toHaveBeenNthCalledWith(
      2,
      dayjs().add(90, "day").format("YYYY-MM-DD"),
    )
    expect(onChange).toHaveBeenNthCalledWith(
      3,
      dayjs().add(1, "year").format("YYYY-MM-DD"),
    )
  })

  it("renders popover content inside the provided portal container and clears values", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const portalContainer = document.createElement("div")
    document.body.appendChild(portalContainer)
    appendedPortalContainers.push(portalContainer)

    render(
      <DatePicker
        value="2026-07-31"
        onChange={onChange}
        labels={labels}
        portalContainer={portalContainer}
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: 2026-07-31`,
      }),
    )
    expect(portalContainer).toContainElement(
      within(portalContainer).getByRole("button", {
        name: expiryPresets.in7Days,
      }),
    )
    expect(
      within(portalContainer).queryByRole("button", {
        name: "End of month",
      }),
    ).not.toBeInTheDocument()
    await user.click(
      within(portalContainer).getByRole("button", {
        name: expiryPresets.noExpiration,
      }),
    )

    expect(onChange).toHaveBeenCalledWith("")
  })

  it("selects a calendar day as a canonical YYYY-MM-DD value", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker value="2026-07-01" onChange={onChange} labels={labels} />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: 2026-07-01`,
      }),
    )
    await user.click(
      screen.getByRole("button", {
        name: /July 15th, 2026/i,
      }),
    )

    expect(onChange).toHaveBeenCalledWith("2026-07-15")
  })

  it("loads calendar copy for the active app language", async () => {
    const user = userEvent.setup()

    render(
      <DatePicker
        value="2026-07-01"
        onChange={vi.fn()}
        labels={labels}
        language="de-DE"
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: 2026-07-01`,
      }),
    )

    expect(await screen.findByText("Juli 2026")).toBeVisible()
  })

  it("includes the selected value in the trigger accessible name", () => {
    render(
      <DatePicker value="2026-07-31" onChange={vi.fn()} labels={labels} />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    expect(
      screen.getByRole("button", {
        name: `${labels.trigger}: 2026-07-31`,
      }),
    ).toBeVisible()
  })

  it("previews natural input without committing until Enter is pressed", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker value="" onChange={onChange} labels={labels} naturalInput />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.type(screen.getByLabelText(labels.naturalInput.label), "7天后")
    const expectedDate = dayjs().add(7, "day").format("YYYY-MM-DD")

    expect(onChange).not.toHaveBeenCalled()
    expect(
      screen.getByText(
        labels.naturalInput.preview.replace("{{date}}", expectedDate),
      ),
    ).toBeVisible()

    await user.keyboard("{Enter}")

    expect(onChange).toHaveBeenCalledWith(expectedDate)
  })

  it("commits valid natural input when focus leaves the field", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <div>
        <DatePicker value="" onChange={onChange} labels={labels} naturalInput />
        <button type="button">Save</button>
      </div>,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.type(screen.getByLabelText(labels.naturalInput.label), "7天后")
    await user.click(screen.getByRole("button", { name: "Save" }))

    expect(onChange).toHaveBeenCalledWith(
      dayjs().add(7, "day").format("YYYY-MM-DD"),
    )
  })

  it("commits an empty natural input as no expiration", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker
        value="2026-07-31"
        onChange={onChange}
        labels={labels}
        naturalInput
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.keyboard("{Enter}")

    expect(onChange).toHaveBeenCalledWith("")
  })

  it("recognizes explicit natural no-expiration input", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker
        value="2026-07-31"
        onChange={onChange}
        labels={labels}
        naturalInput
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.type(input, "不过期")

    expect(
      screen.getByText(
        labels.naturalInput.preview.replace(
          "{{date}}",
          expiryPresets.noExpiration,
        ),
      ),
    ).toBeVisible()

    await user.keyboard("{Enter}")

    expect(onChange).toHaveBeenCalledWith("")
  })

  it("uses the ordinary placeholder for natural no-expiration feedback without expiry presets", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const labelsWithoutPresets = {
      trigger: labels.trigger,
      placeholder: labels.placeholder,
      naturalInput: labels.naturalInput,
    }

    render(
      <DatePicker
        value=""
        onChange={onChange}
        labels={labelsWithoutPresets}
        naturalInput
      />,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.type(input, "不过期")

    expect(
      screen.getByText(
        labels.naturalInput.preview.replace("{{date}}", labels.placeholder),
      ),
    ).toBeVisible()
    await user.keyboard("{Enter}")
    expect(onChange).toHaveBeenCalledWith("")
  })

  it("opens the calendar from a visible button alongside natural input", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker value="" onChange={onChange} labels={labels} naturalInput />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    expect(screen.queryByRole("grid")).not.toBeInTheDocument()

    const openCalendar = screen.getByRole("button", {
      name: `${labels.trigger}: ${labels.naturalInput.openCalendar}`,
    })
    expect(openCalendar).toHaveTextContent(labels.naturalInput.openCalendar)
    await user.click(openCalendar)

    expect(screen.getByRole("grid")).toBeVisible()
  })

  it("keeps natural input while moving focus inside the input wrapper", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker
        value="2026-07-31"
        onChange={onChange}
        labels={labels}
        naturalInput
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.type(input, "2026-08-01")
    await user.click(
      screen.getByRole("button", {
        name: `${labels.trigger}: ${labels.naturalInput.openCalendar}`,
      }),
    )

    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveValue("2026-08-01")
  })

  it("does not commit natural input when focus moves into the portal container", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    const portalContainer = document.createElement("div")
    const externalPortalButton = document.createElement("button")
    externalPortalButton.type = "button"
    externalPortalButton.textContent = "Portal action"
    portalContainer.appendChild(externalPortalButton)
    document.body.appendChild(portalContainer)
    appendedPortalContainers.push(portalContainer)

    render(
      <DatePicker
        value="2026-07-31"
        onChange={onChange}
        labels={labels}
        naturalInput
        portalContainer={portalContainer}
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.type(input, "2026-08-01")
    await user.click(externalPortalButton)

    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveValue("2026-08-01")
  })

  it("resets invalid natural input when focus leaves the picker", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <div>
        <DatePicker
          value="2026-07-31"
          onChange={onChange}
          labels={labels}
          naturalInput
        />
        <button type="button">Save</button>
      </div>,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    const input = screen.getByLabelText(labels.naturalInput.label)
    await user.clear(input)
    await user.type(input, "not a date")
    await user.click(screen.getByRole("button", { name: "Save" }))

    expect(onChange).not.toHaveBeenCalled()
    expect(input).toHaveValue("2026-07-31")
  })

  it("shows an inline error instead of accepting unrecognized natural input", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <DatePicker value="" onChange={onChange} labels={labels} naturalInput />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    await user.type(
      screen.getByLabelText(labels.naturalInput.label),
      "202607-01-01",
    )

    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByText(labels.naturalInput.invalid)).toBeVisible()
  })
})

describe("Calendar", () => {
  it("keeps calendar columns fixed while navigation height follows density", () => {
    render(<Calendar mode="single" month={new Date(2026, 6, 1)} />, {
      withUserPreferencesProvider: false,
      withThemeProvider: false,
    })

    const previousMonthButton = screen.getByRole("button", {
      name: /previous month/i,
    })
    const nextMonthButton = screen.getByRole("button", {
      name: /next month/i,
    })

    for (const button of [previousMonthButton, nextMonthButton]) {
      expect(button).toHaveClass("w-(--cell-size)", "h-(--density-control-sm)")
      expect(button).toHaveClass("max-w-none")
      expect(button).toHaveClass("shrink-0")
      expect(button).toHaveClass("whitespace-nowrap")
      expect(button).not.toHaveClass("min-h-9")
      expect(button).not.toHaveClass("max-w-full")
      expect(button).not.toHaveClass("shrink")
      expect(button).not.toHaveClass("whitespace-normal")
    }
  })

  it("renders dropdown captions with week numbers", () => {
    render(
      <Calendar
        mode="single"
        month={new Date(2026, 6, 1)}
        captionLayout="dropdown"
        showWeekNumber
      />,
      {
        withUserPreferencesProvider: false,
        withThemeProvider: false,
      },
    )

    expect(screen.getByRole("grid")).toBeVisible()
    expect(screen.getAllByRole("combobox")).toHaveLength(2)
  })
})

describe("datePickerValue", () => {
  it("returns null for canonical dates with missing month or day parts", () => {
    expect(parseDatePickerValue("2026-00-01")).toBeNull()
    expect(parseDatePickerValue("2026-01-00")).toBeNull()
    expect(parseDatePickerValue("2026-02-30")).toBeNull()
  })
})
