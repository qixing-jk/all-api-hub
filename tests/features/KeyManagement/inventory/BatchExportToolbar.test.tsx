import { afterAll, beforeAll, describe, expect, it, vi } from "vitest"

import { VisibleKeySelection } from "~/features/KeyManagement/inventory/BatchExportToolbar"
import enKeyManagement from "~/locales/en/keyManagement.json"
import { testI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

beforeAll(() => {
  testI18n.addResourceBundle("en", "keyManagement", enKeyManagement, true, true)
})

afterAll(() => {
  testI18n.removeResourceBundle("en", "keyManagement")
})

describe("VisibleKeySelection", () => {
  it("keeps the count-bearing label when no explicit action label is supplied", () => {
    render(
      <VisibleKeySelection
        visibleCount={3}
        selectedVisibleCount={1}
        visibleSelectionChecked={false}
        toggleFilteredSelection={vi.fn()}
        showEligibilityHint={false}
      />,
      { withThemeProvider: false, withUserPreferencesProvider: false },
    )

    expect(
      screen.getByRole("checkbox", { name: "1/3 eligible keys selected" }),
    ).toBeVisible()
    expect(screen.getByRole("status")).toHaveTextContent(
      "1 key selected in the current results",
    )
  })
})
