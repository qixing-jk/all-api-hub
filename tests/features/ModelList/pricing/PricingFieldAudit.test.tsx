import { render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { PRICING_SAMPLES } from "~/features/DevPanel/modelCardPricingPackets"
import { SamplePricingAudit } from "~/features/DevPanel/SamplePricingAudit"
import { PricingFieldAudit } from "~/features/ModelList/pricing/PricingFieldAudit"
import modelList from "~/locales/en/modelList.json"
import {
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  FIELD_CODES,
  type AuditRow,
} from "~/services/modelPricing/audit/report"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

const i18n = await createResourceTestI18n({ en: { modelList } })
const row = {
  v: AUDIT_VERSION,
  site: SITE_TYPES.SUB2API,
  source: AUDIT_SOURCES.Plaza,
  kind: AUDIT_KINDS.Response,
  count: 1,
  path: "",
  code: AUDIT_STATUS.Scanned,
} as const satisfies AuditRow

it("explains a selection without samples and removes the empty export", async () => {
  const user = userEvent.setup()
  const copy = vi.spyOn(navigator.clipboard, "writeText")
  const { rerender } = render(
    <I18nextProvider i18n={i18n}>
      <SamplePricingAudit samples={[PRICING_SAMPLES.Route]} />
    </I18nextProvider>,
  )
  await user.click(screen.getByRole("button", { name: /Pricing fields/ }))
  expect(screen.getByRole("button", { name: "Copy JSONL" })).toBeVisible()
  rerender(
    <I18nextProvider i18n={i18n}>
      <SamplePricingAudit samples={[]} />
    </I18nextProvider>,
  )
  expect(
    screen.queryByRole("button", { name: "Copy JSONL" }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByText("No pricing samples for this selection."),
  ).toBeVisible()
  expect(copy).not.toHaveBeenCalled()
})

it("announces invalid values and failures before expansion and places review rows first", async () => {
  const user = userEvent.setup()
  const rows: AuditRow[] = [
    row,
    {
      ...row,
      kind: "number",
      path: "groups[].rate_multiplier",
      code: FIELD_CODES.Invalid,
      count: 2,
    },
    { ...row, code: AUDIT_STATUS.Failed },
  ]
  render(
    <I18nextProvider i18n={i18n}>
      <PricingFieldAudit rows={rows} />
    </I18nextProvider>,
  )
  const panel = within(screen.getByRole("region", { name: "Pricing fields" }))
  const toggle = panel.getByRole("button", {
    name: /Pricing fields/,
    expanded: false,
  })
  expect(toggle).toHaveTextContent("invalid-value × 2")
  expect(toggle).toHaveTextContent("failed × 1")
  expect(panel.queryByRole("list")).not.toBeInTheDocument()
  await user.click(toggle)
  expect(toggle).toHaveAttribute("aria-expanded", "true")
  const items = panel.getAllByRole("listitem")
  expect(items[0]).toHaveTextContent("invalid-value")
  expect(items[1]).toHaveTextContent("failed")
  expect(items[2]).toHaveTextContent("scanned")
  expect(panel.getByText("groups[].rate_multiplier")).toBeVisible()
  await user.keyboard("{Enter}")
  expect(toggle).toHaveAttribute("aria-expanded", "false")
})
