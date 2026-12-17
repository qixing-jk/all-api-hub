import { expect, type Locator } from "@playwright/test"

/** Generate a grouped password and check that all five groups fit next to both actions. */
export async function expectGroupedPasswordToFit(
  panel: Locator,
  password: Locator,
) {
  const page = panel.page()
  await panel.getByRole("button", { name: /随机串/ }).click()
  await page.getByRole("button", { name: /易输入/ }).click()
  await panel.getByRole("button", { name: "生成", exact: true }).click()
  await expect(password).toHaveValue(/^(?:[a-z0-9]{4}-){4}[a-z0-9]{4}$/)
  // 360 and 400 also exercise the return to full padding in the dialog and card.
  for (const width of [340, 360, 375, 400, 420]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(password).toHaveAttribute("type", "text")
    const field = (await password.boundingBox())!
    for (const name of ["隐藏密码", "复制密码"]) {
      const action = panel.getByTitle(name, { exact: true })
      await expect(action).toBeVisible()
      const box = (await action.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(field.x + field.width)
      expect(box.y + box.height / 2).toBeCloseTo(field.y + field.height / 2, 0)
    }
    // Exercise the platform default and wider monospace fallbacks on Windows and Linux.
    for (const font of ["DejaVu Sans Mono", "Courier New", ""]) {
      const overflow = await password.evaluate((input, family) => {
        input.style.fontFamily = family ? `"${family}", monospace` : ""
        return input.scrollWidth - input.clientWidth
      }, font)
      expect.soft(overflow, `${font || "default"} at ${width}px`).toBe(0)
    }
  }
}
