import type { Locator } from "@playwright/test"

import { expect } from "~~/e2e/fixtures/extensionTest"

/** Radix restores focus after unmount, which can blur the next control or dismiss its menu. */
export async function closeSelectAndWaitForFocus(
  trigger: Locator,
  close: () => Promise<void>,
) {
  // aria-controls disappears as soon as closing starts, before the popup exits.
  await expect(trigger).toHaveAttribute("aria-controls", /.+/)
  const popupId = await trigger.getAttribute("aria-controls")
  const popup = trigger.page().locator(`[id="${popupId}"]`)
  await close()
  await expect(popup).toHaveCount(0)
  await expect(trigger).toBeFocused()
}
