import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { PRICING_SAMPLES } from "~/features/DevPanel/modelCardPricingPackets"
import { SamplePricingAudit } from "~/features/DevPanel/SamplePricingAudit"
import {
  LivePricingFieldAudit,
  PricingFieldAudit,
} from "~/features/ModelList/pricing/PricingFieldAudit"
import toast from "~/lib/notify"
import modelList from "~/locales/en/modelList.json"
import spanish from "~/locales/es-419/modelList.json"
import portuguese from "~/locales/pt-BR/modelList.json"
import {
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  FIELD_CODES,
  type AuditRow,
} from "~/services/modelPricing/audit/report"
import { notePricingCacheHit } from "~/services/modelPricing/audit/session"
import { toggleDevUnlocked } from "~/utils/core/devMode"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { act, render, screen, within } from "~~/tests/test-utils/render"

vi.mock("~/lib/notify", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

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

it.each([
  ["es-419", spanish, "1 analizada", "2 analizadas"],
  ["pt-BR", portuguese, "1 analisada", "2 analisadas"],
] as const)(
  "uses the scanned response count for %s grammar",
  async (locale, messages, single, plural) => {
    const language = await createResourceTestI18n(
      { [locale]: { modelList: messages } },
      locale,
    )
    const panel = (count: number) => (
      <I18nextProvider i18n={language}>
        <PricingFieldAudit rows={[{ ...row, count }]} />
      </I18nextProvider>
    )
    const { rerender } = render(panel(1))
    expect(await screen.findByText(single)).toBeVisible()
    rerender(panel(2))
    expect(screen.getByText(plural)).toBeVisible()
  },
)

it("shows live observations only while unlocked and lets the user retry a failed copy", async () => {
  const user = userEvent.setup()
  const copy = vi
    .spyOn(navigator.clipboard, "writeText")
    .mockRejectedValueOnce(new Error("denied"))
  render(
    <I18nextProvider i18n={i18n}>
      <LivePricingFieldAudit />
    </I18nextProvider>,
  )
  act(() => notePricingCacheHit(SITE_TYPES.SUB2API))
  expect(screen.queryByRole("region")).not.toBeInTheDocument()
  act(() => {
    toggleDevUnlocked()
  })
  try {
    await user.click(
      await screen.findByRole("button", { name: /cache-only × 1/ }),
    )
    const button = screen.getByRole("button", { name: "Copy JSONL" })
    await user.click(button)
    expect(toast.error).toHaveBeenCalledWith("Copy failed. Try again.")
    expect(toast.success).not.toHaveBeenCalled()
    await user.click(button)
    expect(toast.success).toHaveBeenCalledWith("Diagnostic report copied")
    expect(JSON.parse(copy.mock.calls[1]![0])).toMatchObject({
      site: SITE_TYPES.SUB2API,
      code: "cache-only",
      count: 1,
    })
  } finally {
    act(() => {
      toggleDevUnlocked()
    })
    copy.mockRestore()
  }
  expect(screen.queryByRole("region")).not.toBeInTheDocument()
})

it("explains a selection without samples and removes the empty export", async () => {
  const user = userEvent.setup()
  const copy = vi.spyOn(navigator.clipboard, "writeText")
  const { rerender } = render(
    <I18nextProvider i18n={i18n}>
      <SamplePricingAudit samples={[PRICING_SAMPLES.Route]} />
    </I18nextProvider>,
  )
  await user.click(
    await screen.findByRole("button", { name: /Pricing fields/ }),
  )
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
  const panel = within(
    await screen.findByRole("region", { name: "Pricing fields" }),
  )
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
