import { render, screen } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import { RequestStatusHistory } from "~/components/ui/request-status-history"
import enUi from "~/locales/en/ui.json"
import { REQUEST_OUTCOMES } from "~/types/requestHistory"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

describe("request status history", () => {
  it("describes only actual samples and their chronological order", async () => {
    const i18n = await createResourceTestI18n({ en: { ui: enUi } })
    render(
      <I18nextProvider i18n={i18n}>
        <RequestStatusHistory
          outcomes={[
            REQUEST_OUTCOMES.Success,
            REQUEST_OUTCOMES.CallerError,
            REQUEST_OUTCOMES.UpstreamError,
            REQUEST_OUTCOMES.Unknown,
          ]}
        />
      </I18nextProvider>,
    )
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Recent requests (oldest to newest). Total: 4. Success: 1. Caller error: 1. Upstream failure: 1. Unknown: 1.",
    )
    expect(screen.getByTitle("1. Successful request")).toBeInTheDocument()
    expect(screen.getByTitle("4. Unknown outcome")).toBeInTheDocument()
  })
  it("uses the same labels for a single request", async () => {
    const i18n = await createResourceTestI18n({ en: { ui: enUi } })
    render(
      <I18nextProvider i18n={i18n}>
        <RequestStatusHistory outcomes={[REQUEST_OUTCOMES.CallerError]} />
      </I18nextProvider>,
    )
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Recent requests (oldest to newest). Total: 1. Success: 0. Caller error: 1. Upstream failure: 0. Unknown: 0.",
    )
  })
  it("shows an explicit empty state instead of invented successful requests", async () => {
    const i18n = await createResourceTestI18n({ en: { ui: enUi } })
    render(
      <I18nextProvider i18n={i18n}>
        <RequestStatusHistory outcomes={[]} />
      </I18nextProvider>,
    )
    expect(screen.getByText("No recent requests")).toBeVisible()
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })
})
