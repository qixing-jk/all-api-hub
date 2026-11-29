import type { Page } from "@playwright/test"

/** Keep daily fixture facts and the UI on the same browser-local day. */
export async function freezeBrowserLocalDay(page: Page) {
  const window = await page.evaluate(() => {
    const day = new Date()
    return {
      start: day.setHours(0, 0, 0, 0),
      end: day.setHours(12, 0, 0, 0),
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    }
  })
  await page.clock.setFixedTime(window.end)
  return window
}
