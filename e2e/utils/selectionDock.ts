import type { Locator } from "@playwright/test"

import { POPUP_PAGE_PATH } from "~/constants/extensionPages"
import { expect } from "~~/e2e/fixtures/extensionTest"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Allow one row of controls and the gap below the floating dock.
export const DOCK_BOTTOM_TOLERANCE_PX = 72

/** Check selection actions with room for the sidebar and on a narrow screen. */
export async function checkSelectionDock(
  ready: Locator,
  extensionDir: string,
  id: string,
  row?: Locator,
) {
  const page = ready.page()
  await page.emulateMedia({ reducedMotion: "reduce" })
  await captureVisualViews({
    page,
    ready: row ?? ready,
    extensionDir,
    id,
    assertView: async () => {
      await row?.evaluate((item) =>
        item.scrollIntoView({ block: "center", inline: "nearest" }),
      )
      await expect(ready).toBeVisible()
      await expect
        .poll(
          () =>
            ready.evaluate((node, tolerance) => {
              const bounds = node.getBoundingClientRect()
              return (
                bounds.x >= 0 &&
                bounds.right <= innerWidth &&
                bounds.bottom <= innerHeight &&
                bounds.bottom >= innerHeight - tolerance
              )
            }, DOCK_BOTTOM_TOLERANCE_PX),
          { message: id + " actions reachable at the bottom" },
        )
        .toBe(true)
      // Transient feedback must leave the selected action clickable.
      expect(
        await ready.evaluate((node) => {
          const bounds = node.getBoundingClientRect()
          return node.contains(
            document.elementFromPoint(
              bounds.x + bounds.width / 2,
              bounds.y + bounds.height / 2,
            ),
          )
        }),
      ).toBe(true)
    },
    views:
      new URL(page.url()).pathname === `/${POPUP_PAGE_PATH}`
        ? [
            { id: "desktop", width: 410, height: 600, theme: "light" },
            { id: "narrow", width: 360, height: 600, theme: "dark" },
          ]
        : [
            { id: "desktop", width: 1280, height: 800, theme: "light" },
            { id: "narrow", width: 360, height: 740, theme: "dark" },
          ],
  })
}
