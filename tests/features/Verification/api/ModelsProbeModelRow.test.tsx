import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { I18nextProvider } from "react-i18next"
import { expect, it, vi } from "vitest"

import { ModelsProbeModelRow } from "~/features/Verification/api/ModelsProbeModelRow"
import aiApiVerification from "~/locales/en/aiApiVerification.json"
import modelList from "~/locales/en/modelList.json"
import type { ModelMetadata } from "~/services/models/modelMetadata/types"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

const metadata: ModelMetadata = {
  id: "fixture-model",
  name: "Fixture Model",
  provider_id: "fixture-provider",
  modalities: { input: ["text"], output: ["text", "image"] },
  limits: { context: 128_000 },
  capabilities: { reasoning: true, toolCall: true },
}

it("shows upstream fields, local references, copied feedback, and row actions", async () => {
  const user = userEvent.setup()
  const i18n = await createResourceTestI18n({
    en: { aiApiVerification, modelList },
  })
  const onCopy = vi.fn()
  const onSelect = vi.fn()
  const rowRef = vi.fn()

  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeModelRow
        model={{
          id: "fixture-model",
          displayName: "Fixture Display Name",
          ownedBy: "fixture-owner",
          created: 1_700_000_000,
          description: "A fixture description",
          outputTokenLimit: 16_000,
          supportedMethods: ["generateContent", "embedContent"],
        }}
        metadata={metadata}
        modalityLabel="Image"
        vendor="Fixture Vendor"
        vendorMark={<span>Fixture mark</span>}
        showModality
        copied
        located
        rowRef={rowRef}
        expanded
        selected={false}
        onToggle={vi.fn()}
        onCopy={onCopy}
        onSelect={onSelect}
      />
    </I18nextProvider>,
  )

  const row = screen.getAllByText("fixture-model")[0]!.closest("article")
  expect(row).toHaveAttribute("data-located", "true")
  expect(row).toHaveAttribute("data-expanded", "true")
  expect(screen.getAllByText("Fixture Display Name")[0]).toBeInTheDocument()
  expect(screen.getByText("Image")).toBeInTheDocument()
  expect(screen.getByText("fixture-owner")).toBeInTheDocument()
  expect(screen.getByText("A fixture description")).toBeInTheDocument()
  expect(screen.getByText("generateContent, embedContent")).toBeInTheDocument()
  expect(
    screen.getByText(/Input: text · Output: text \/ image/),
  ).toBeInTheDocument()
  expect(screen.getByText("Local reference data")).toBeInTheDocument()
  expect(
    screen.getAllByText("Fixture Display Name")[0]!.closest("article"),
  ).toBe(row)

  await user.click(screen.getByRole("button", { name: "Copy fixture-model" }))
  await user.click(screen.getByRole("button", { name: "Use for testing" }))
  expect(onCopy).toHaveBeenCalledOnce()
  expect(onSelect).toHaveBeenCalledOnce()
})

it("preserves millisecond timestamps and explains unavailable local references", async () => {
  const i18n = await createResourceTestI18n({
    en: { aiApiVerification, modelList },
  })

  render(
    <I18nextProvider i18n={i18n}>
      <ModelsProbeModelRow
        model={{ id: "fixture-model", created: 1_700_000_000_000 }}
        metadata={{
          id: "fixture-model",
          name: "Fixture Model",
          provider_id: "fixture-provider",
        }}
        modalityLabel="Text"
        vendor="Fixture Vendor"
        vendorMark={<span>Fixture mark</span>}
        showModality={false}
        copied={false}
        located={false}
        rowRef={null}
        expanded
        selected
        onToggle={vi.fn()}
        onCopy={vi.fn()}
        onSelect={vi.fn()}
      />
    </I18nextProvider>,
  )

  expect(screen.getAllByText("Current")[0]).toBeVisible()
  expect(
    screen.getByText("No local reference data is available for this model."),
  ).toBeVisible()
  expect(
    screen.getByText(new Date(1_700_000_000_000).toLocaleString()),
  ).toBeInTheDocument()
})
