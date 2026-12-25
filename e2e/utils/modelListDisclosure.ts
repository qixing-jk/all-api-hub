import { expect, type Locator, type Page } from "@playwright/test"

import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/** Measure inside the card so scrolling the virtual list cannot hide a layout shift. */
export function disclosureOffset(card: Locator) {
  return card
    .getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    .evaluate(
      (button) =>
        button.getBoundingClientRect().top -
        button.closest('[data-slot="card"]')!.getBoundingClientRect().top,
    )
}

/** Checks that the full-width control stays above its panel at this width. */
export async function assertModelDisclosure(card: Locator, expanded: boolean) {
  const toggle = card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await expect(toggle).toHaveAttribute("aria-expanded", String(expanded))
  const panelId = await toggle.getAttribute("aria-controls")
  expect(panelId).toBeTruthy()
  const panel = card.locator(`[id="${panelId}"]`)
  await expect(panel).toHaveCount(1)
  if (expanded) await expect(panel).toBeVisible()
  else await expect(panel).toBeHidden()
  expect(
    await toggle.evaluate((button) => {
      const card = button.parentElement!
      return (
        button.nextElementSibling?.id ===
          button.getAttribute("aria-controls") &&
        Math.abs(card.clientWidth - button.getBoundingClientRect().width) < 1 &&
        card.scrollWidth <= card.clientWidth + 1
      )
    }),
  ).toBe(true)
  if (expanded) {
    expect((await panel.boundingBox())!.y).toBeGreaterThan(
      (await toggle.boundingBox())!.y,
    )
  }
  return panel
}

/** Captures both content types in the same responsive, theme and density states. */
export async function captureModelDisclosure({
  page,
  card,
  id,
  expanded,
  extensionDir,
  desktopWidth,
  desktopHeight = 1200,
  narrowHeight = 1800,
  beforeCapture,
}: {
  page: Page
  card: Locator
  id: string
  expanded: boolean
  extensionDir: string
  desktopWidth: number
  desktopHeight?: number
  narrowHeight?: number
  beforeCapture?: () => Promise<void>
}) {
  if (!process.env.AAH_VISUAL_CAPTURE_DIR) return
  const assertReady = async () => {
    await beforeCapture?.()
    await assertModelDisclosure(card, expanded)
    await card.scrollIntoViewIfNeeded()
    await expect(card).toBeInViewport({ ratio: 0.99 })
  }
  const options = {
    page,
    ready: card,
    captureTarget: card,
    id,
    extensionDir,
    beforeCapture: assertReady,
    useConfiguredViews: false,
  }
  await captureVisualViews({
    ...options,
    views: [
      {
        id: "light-wide",
        width: desktopWidth,
        height: desktopHeight,
        theme: "light",
      },
      {
        id: "dark-wide",
        width: desktopWidth,
        height: desktopHeight,
        theme: "dark",
      },
      { id: "light-narrow", width: 390, height: narrowHeight, theme: "light" },
    ],
  })
  const root = page.locator("html")
  const previousDensity = await root.getAttribute("data-theme-density")
  await root.evaluate((element) =>
    element.setAttribute("data-theme-density", "compact"),
  )
  try {
    await captureVisualViews({
      ...options,
      views: [
        {
          id: "compact-dark-narrow",
          width: 390,
          height: narrowHeight,
          theme: "dark",
        },
      ],
    })
  } finally {
    await root.evaluate((element, density) => {
      if (density === null) element.removeAttribute("data-theme-density")
      else element.setAttribute("data-theme-density", density)
    }, previousDensity)
  }
}

export const MODEL_LIST_EDITOR_NAMES = {
  filters: "Filters",
  view: "View & actions",
  scenario: /^Adjust comparison ·/,
} as const

/** Open the model list editor through the same button on desktop and narrow screens. */
export async function openModelListEditor(
  page: Page,
  editor: keyof typeof MODEL_LIST_EDITOR_NAMES,
) {
  const trigger = page
    .getByTestId(MODEL_LIST_TEST_IDS.controlPanel)
    .getByRole("button", { name: MODEL_LIST_EDITOR_NAMES[editor], exact: true })
  await trigger.click()
  await expect(page.getByRole("dialog").last()).toBeVisible()
}

/** Close the active editor after a nested selector has committed. */
export async function closeModelListEditor(page: Page) {
  await expect(page.getByRole("dialog")).toHaveCount(1)
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toHaveCount(0)
}

/** The slider shares the input's accessible label. Limit edits to the time field. */
export async function openPreviewTime(controls: Locator) {
  await controls
    .getByRole("button", { name: "Adjust time", expanded: false })
    .click()
  return controls.locator('input[type="time"]')
}
