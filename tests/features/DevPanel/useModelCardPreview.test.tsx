import { act } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { MODEL_CARD_SCENARIO_IDS } from "~/features/DevPanel/modelCardScenarios"
import type { DevPanelSection } from "~/features/DevPanel/types"
import { useModelCardPreview } from "~/features/DevPanel/useModelCardPreview"
import { render, screen } from "~~/tests/test-utils/render"

const register = vi.hoisted(() =>
  vi.fn<(section: DevPanelSection | null) => void>(),
)
vi.mock("~/features/DevPanel/DevPanelSectionsContext", () => ({
  useRegisterDevPanelSection: register,
}))
vi.mock("~/utils/core/devMode", () => ({ useDevUnlocked: () => true }))
vi.mock("~/features/DevPanel/ModelCardSamples", () => {
  throw new Error("Chunk unavailable")
})

function Models() {
  return useModelCardPreview() ?? <p>Real models</p>
}

it("keeps both exit controls available after a preview load failure", async () => {
  const user = userEvent.setup()
  const action = (id: string) =>
    register.mock.calls.at(-1)![0]!.actions!.find((item) => item.id === id)!
  render(<Models />, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
  expect(action("exit").disabled).toBe(true)
  await act(async () => {
    await action(MODEL_CARD_SCENARIO_IDS.CHANNELS).run()
  })
  expect(await screen.findByText(/could not load/i)).toBeVisible()
  await user.click(screen.getByRole("button", { name: "Exit preview" }))
  expect(screen.getByText("Real models")).toBeVisible()
  await act(async () => {
    await action(MODEL_CARD_SCENARIO_IDS.MIXED).run()
  })
  await act(async () => {
    await action("exit").run()
  })
  expect(screen.getByText("Real models")).toBeVisible()
})
