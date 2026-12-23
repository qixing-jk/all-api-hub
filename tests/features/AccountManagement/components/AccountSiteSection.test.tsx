import { fireEvent } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { ACCOUNT_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { AccountSiteSection } from "~/features/AccountManagement/components/AccountDialog/form/AccountSiteSection"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementSiteTypeOptionTestId,
} from "~/features/AccountManagement/testIds"
import enAccountDialog from "~/locales/en/accountDialog.json"
import enCommon from "~/locales/en/common.json"
import zhCnAccountDialog from "~/locales/zh-CN/accountDialog.json"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

testI18n.addResourceBundle("en", "accountDialog", enAccountDialog)
testI18n.addResourceBundle("en", "common", enCommon)
testI18n.addResourceBundle("zh-CN", "accountDialog", zhCnAccountDialog)

function renderSection(
  overrides: Partial<Parameters<typeof AccountSiteSection>[0]> = {},
) {
  const onSiteTypeChange = vi.fn()
  const onRestoreDetectedType = vi.fn()
  const result = render(
    <AccountSiteSection
      continuous
      siteName="example.com"
      siteType={SITE_TYPES.NEW_API}
      onSiteNameChange={vi.fn()}
      onSiteTypeChange={onSiteTypeChange}
      validation={{ "data-account-validation-field": "siteName" }}
      feedback={null}
      detectedSiteType={SITE_TYPES.NEW_API}
      onRestoreDetectedType={onRestoreDetectedType}
      {...overrides}
    />,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  return { ...result, onSiteTypeChange, onRestoreDetectedType }
}

describe("AccountSiteSection site type selection", () => {
  it("shows one suggested type in a searchable flat list", async () => {
    const user = userEvent.setup()
    renderSection()

    expect(screen.getByText("Identified as New API")).toBeInTheDocument()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )

    expect(screen.getAllByRole("option")).toHaveLength(
      ACCOUNT_SITE_TYPES.length,
    )
    expect(screen.getByRole("option", { name: /BananaRouter/ })).toBeVisible()
    expect(
      screen.getByRole("option", { name: /New API.*Suggested/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText("New API / One API compatible")).toBeNull()
    expect(screen.queryByText("Other compatible gateways")).toBeNull()
    expect(screen.queryByText("Native platforms")).toBeNull()

    const search = screen.getByPlaceholderText(
      "Search site types by name or ID",
    )
    expect(search).toHaveAttribute("aria-label", "Search site types")
    expect(search).toHaveClass("placeholder:text-xs", "sm:placeholder:text-sm")
    await user.type(search, "Veloera")
    expect(
      screen.getByRole("option", { name: /Veloera.*Veloera/ }),
    ).toBeInTheDocument()

    await user.clear(search)
    await user.type(search, "One API")
    expect(
      screen.getByRole("option", { name: /One API.*one-api/ }),
    ).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, "one-api")
    expect(
      screen.getByRole("option", { name: /One API.*one-api/ }),
    ).toBeInTheDocument()
    await user.clear(search)
    await user.type(search, "api.laozhang.ai")
    expect(
      screen.getByRole("option", { name: /LaoZhang API.*laozhang/ }),
    ).toBeInTheDocument()
    expect(screen.queryByText("Automatic check-in")).not.toBeInTheDocument()
    expect(screen.queryByText("Channel management")).not.toBeInTheDocument()
  })

  it("provides recoverable empty results and restores the detected type after a manual choice", async () => {
    const user = userEvent.setup()
    const { onSiteTypeChange, onRestoreDetectedType } = renderSection({
      siteType: SITE_TYPES.VELOERA,
      detectedSiteType: SITE_TYPES.NEW_API,
    })

    expect(
      screen.getByText("Manual selection differs from detected type"),
    ).toBeInTheDocument()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )
    await user.type(
      screen.getByPlaceholderText("Search site types by name or ID"),
      "zzzz-no-match-zzzz",
    )
    expect(
      screen.getByText("No site types match this search."),
    ).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Clear search" }))

    const newApiOption = screen.getByRole("option", {
      name: /New API.*new-api/,
    })
    await user.click(newApiOption)
    expect(onSiteTypeChange).toHaveBeenCalledWith(SITE_TYPES.NEW_API)

    await user.click(
      screen.getByRole("button", { name: "Restore detected type" }),
    )
    expect(onRestoreDetectedType).toHaveBeenCalledOnce()
  })

  it("keeps both restore and re-detect available after choosing compatibility mode", async () => {
    const onAutoDetect = vi.fn()
    renderSection({
      siteType: SITE_TYPES.UNKNOWN,
      detectedSiteType: SITE_TYPES.NEW_API,
      detection: { onAutoDetect, siteUrl: "https://example.com" },
    })

    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toHaveTextContent("Detected New API while unknown is selected")
    expect(
      screen.getByRole("button", { name: "Restore detected type" }),
    ).toBeEnabled()
    await userEvent
      .setup()
      .click(screen.getByRole("button", { name: "Re-detect" }))
    expect(onAutoDetect).toHaveBeenCalledOnce()
  })

  it("replaces restore with progress while checking a previously detected type", () => {
    renderSection({
      siteType: SITE_TYPES.UNKNOWN,
      highlightSiteType: true,
      detection: {
        onAutoDetect: vi.fn(),
        siteUrl: "https://example.com",
        isDetecting: true,
      },
    })
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).toHaveTextContent(enAccountDialog.reDetect.detectingAnnouncement)
    expect(
      screen.queryByRole("button", { name: "Restore detected type" }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    ).toHaveClass("focus:outline-2")
  })

  it("presents re-detection as progress without a warning or competing actions", () => {
    renderSection({
      siteType: SITE_TYPES.UNKNOWN,
      detectedSiteType: SITE_TYPES.UNKNOWN,
      detection: {
        onAutoDetect: vi.fn(),
        siteUrl: "https://example.com",
        isDetecting: true,
      },
    })
    const trigger = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger,
    )
    expect(trigger).toBeDisabled()
    expect(trigger).toHaveAttribute("aria-busy", "true")
    const progress = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeGuidance,
    )
    expect(progress).toHaveTextContent(
      enAccountDialog.reDetect.detectingAnnouncement,
    )
    expect(progress).toHaveAttribute("data-tone", "info")
    expect(
      screen.queryByRole("button", { name: "Re-detect" }),
    ).not.toBeInTheDocument()
  })

  it("offers recovery without suggesting an unknown detected type", async () => {
    const user = userEvent.setup()
    const onAutoDetect = vi.fn()
    renderSection({
      detection: { onAutoDetect, siteUrl: "https://example.com" },
      siteType: SITE_TYPES.UNKNOWN,
      detectedSiteType: SITE_TYPES.UNKNOWN,
    })

    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    ).toHaveAccessibleName(/unrecognized/i)
    expect(screen.getByText(/could not identify/i)).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Re-detect" }))
    expect(onAutoDetect).toHaveBeenCalledOnce()
    await user.click(screen.getByRole("button", { name: "Select manually" }))
    expect(
      screen.getByRole("option", { name: /compatibility mode/i }),
    ).toBeVisible()
    expect(
      screen.queryByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Restore detected type" }),
    ).not.toBeInTheDocument()
  })

  it("lets users undo a manual type selection by returning to compatibility mode", async () => {
    const user = userEvent.setup()
    const { onSiteTypeChange } = renderSection()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )
    const option = screen.getAllByRole("option").at(-1)!
    expect(option).toHaveAccessibleName(/compatibility mode.*unknown/i)
    await user.type(screen.getByRole("combobox"), "unknown")
    await user.click(screen.getByRole("option"))
    expect(onSiteTypeChange).toHaveBeenCalledWith(SITE_TYPES.UNKNOWN)
  })

  it("keeps the search prompt localized", async () => {
    const user = userEvent.setup()
    await testI18n.changeLanguage("zh-CN")
    try {
      renderSection({ detectedSiteType: undefined })

      await user.click(
        screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
      )
      await user.type(
        screen.getByPlaceholderText("按站点名称或 ID 搜索"),
        "Veloera",
      )

      expect(
        screen.getByRole("option", { name: /Veloera.*Veloera/ }),
      ).toBeInTheDocument()
    } finally {
      await testI18n.changeLanguage("en")
    }
  })

  it("clears an empty search with Enter and returns focus to the search field", async () => {
    const user = userEvent.setup()
    renderSection({ detectedSiteType: undefined })
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )
    const search = screen.getByPlaceholderText(
      "Search site types by name or ID",
    )
    await user.type(search, "no-such-site")
    const clearSearch = screen.getByRole("button", { name: "Clear search" })
    clearSearch.focus()
    await user.keyboard("{Enter}")

    expect(search).toHaveValue("")
    await waitFor(() => expect(search).toHaveFocus())
    expect(
      screen.queryByText("No site types match this search."),
    ).not.toBeInTheDocument()
  })

  it("exposes the current type in the trigger and option accessible name", async () => {
    const user = userEvent.setup()
    renderSection({ siteType: SITE_TYPES.ROUTERPARK })
    const trigger = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger,
    )

    expect(trigger).toHaveAccessibleName("Site Type: Router Park")
    await user.click(trigger)

    const selectedOption = screen.getByRole("option", {
      name: /Router Park.*routerpark/,
    })
    expect(selectedOption).toHaveAccessibleName(/Current selection/)
    expect(
      selectedOption.querySelectorAll('[data-slot="command-check"]'),
    ).toHaveLength(1)
  })

  it("resets the query when closed and allows clearing while results are present", async () => {
    const user = userEvent.setup()
    renderSection({ detectedSiteType: undefined })
    const trigger = screen.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger,
    )
    await user.click(trigger)
    const search = screen.getByPlaceholderText(
      "Search site types by name or ID",
    )
    await user.type(search, "Veloera")
    await user.click(screen.getByRole("button", { name: "Clear search" }))

    expect(search).toHaveValue("")
    expect(screen.getAllByRole("option").length).toBeGreaterThan(1)

    await user.type(search, "Veloera")
    screen.getByRole("button", { name: "Clear search" }).focus()
    await user.keyboard("{Escape}")
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    await user.click(trigger)

    expect(
      screen.getByPlaceholderText("Search site types by name or ID"),
    ).toHaveValue("")
  })

  it("returns focus to the type trigger after restoring the detected type", async () => {
    const user = userEvent.setup()
    const { onRestoreDetectedType } = renderSection({
      siteType: SITE_TYPES.VELOERA,
      detectedSiteType: SITE_TYPES.NEW_API,
    })
    const restoreButton = screen.getByRole("button", {
      name: "Restore detected type",
    })

    await user.click(restoreButton)

    expect(onRestoreDetectedType).toHaveBeenCalledOnce()
    await waitFor(() =>
      expect(
        screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
      ).toHaveFocus(),
    )
  })

  it("supports selecting an option with the keyboard and keeps the saved site type value", async () => {
    const user = userEvent.setup()
    const { onSiteTypeChange } = renderSection({
      siteType: SITE_TYPES.SHAREDCHAT,
      detectedSiteType: undefined,
    })

    expect(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    ).toHaveAttribute("data-site-type", SITE_TYPES.SHAREDCHAT)
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )
    const search = screen.getByPlaceholderText(
      "Search site types by name or ID",
    )
    await user.type(search, "routerpark")
    await user.keyboard("{ArrowDown}{Enter}")

    await waitFor(() =>
      expect(onSiteTypeChange).toHaveBeenCalledWith(SITE_TYPES.ROUTERPARK),
    )
  })

  it("uses the semantic link color for the suggested-type hint", async () => {
    const user = userEvent.setup()
    renderSection()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )

    const suggestion = screen.getByText("Suggested by site detection")
    expect(suggestion).toHaveClass("text-link")
    expect(suggestion).not.toHaveClass("text-theme-600")
  })

  it.each([
    ["matching", SITE_TYPES.NEW_API],
    ["mismatched", SITE_TYPES.VELOERA],
  ])(
    "renders the %s detection banner with valid vertical padding",
    (_label, siteType) => {
      renderSection({ siteType })

      const banner = screen.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeDetection,
      )
      expect(banner).toHaveClass("py-density-2-5")
      expect(banner).not.toHaveClass("py-density-2.5")
    },
  )

  it("keeps the search input and list flexible inside a constrained popover", async () => {
    const user = userEvent.setup()
    renderSection()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )

    expect(
      document.querySelector('[data-slot="command-input-wrapper"]'),
    ).toHaveClass("shrink-0")
    expect(document.querySelector('[data-slot="command-list"]')).toHaveClass(
      "min-h-0",
      "flex-1",
    )
  })

  it("labels the search input without a dangling label element", async () => {
    const user = userEvent.setup()
    renderSection()
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )

    expect(
      screen.getByPlaceholderText("Search site types by name or ID"),
    ).toHaveAttribute("aria-label", "Search site types")
    expect(
      document.querySelector('label[for="account-site-type-search"]'),
    ).toBeNull()
  })

  it("selects the exact match after a query is replaced in one input event", async () => {
    const user = userEvent.setup()
    const { onSiteTypeChange } = renderSection({
      siteType: SITE_TYPES.SHAREDCHAT,
      detectedSiteType: undefined,
    })
    await user.click(
      screen.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteTypeTrigger),
    )
    const search = screen.getByPlaceholderText(
      "Search site types by name or ID",
    )
    fireEvent.change(search, { target: { value: "laozhang" } })
    expect(
      screen.getByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.LAOZHANG),
      ),
    ).toBeInTheDocument()

    fireEvent.change(search, { target: { value: "kimi" } })
    await waitFor(() =>
      expect(
        screen.queryByTestId(
          getAccountManagementSiteTypeOptionTestId(SITE_TYPES.KRILL),
        ),
      ).toBeNull(),
    )

    const options = screen.getAllByRole("option")
    expect(
      options.find((option) => option.getAttribute("data-selected") === "true"),
    ).toBe(
      screen.getByTestId(
        getAccountManagementSiteTypeOptionTestId(SITE_TYPES.KIMI),
      ),
    )

    await user.keyboard("{Enter}")
    await waitFor(() =>
      expect(onSiteTypeChange).toHaveBeenCalledWith(SITE_TYPES.KIMI),
    )
  })
})
