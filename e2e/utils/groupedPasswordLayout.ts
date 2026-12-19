import { expect, type Locator } from "@playwright/test"

/** Exercise weak, medium and strong labels in the same order on both forms. */
export const PASSWORD_STRENGTH_SAMPLES = [
  "a",
  "testWord1234",
  "ABC0837XYZ_4bsevy5",
] as const

/** Resetting extra-large text can recenter the dialog between boundingBox calls. */
async function expectVerticallyCentered(
  first: Locator,
  second: Locator,
  width: number,
) {
  const centers = await first.or(second).evaluateAll((elements) =>
    elements.map((element) => {
      const { y, height } = element.getBoundingClientRect()
      return y + height / 2
    }),
  )
  const message = `${second} at ${width}px`
  expect(centers, message).toHaveLength(2)
  expect(centers[0]!, message).toBeCloseTo(centers[1]!, 0)
}

/** Check all five groups and all four inline actions at actual field widths. */
export async function expectGroupedPasswordToFit(
  panel: Locator,
  password: Locator,
) {
  const page = panel.page()
  await panel.getByRole("button", { name: /随机串/ }).click()
  await page.getByRole("button", { name: /易输入/ }).click()
  const group = panel
    .locator('[data-slot="input-group"]')
    .filter({ has: page.locator("input[autocomplete=new-password]") })
  const generate = group.getByRole("button", { name: "生成", exact: true })
  const tooltip = page.getByRole("tooltip")
  await generate.hover()
  await expect(tooltip).toHaveText("生成")
  await generate.click()
  await expect(password).toHaveValue(/^(?:[a-z0-9]{4}-){4}[a-z0-9]{4}$/)
  await expect(tooltip).toBeHidden()
  // Manual reveal cancels the temporary preview before the layout checks.
  await group.getByTitle("隐藏密码", { exact: true }).click()
  await group.getByTitle("显示密码", { exact: true }).click()
  const strength = panel.getByText("24 · 强", { exact: true })
  await page.mouse.move(0, 0)
  await generate.hover()
  await expect(tooltip).toHaveText("生成")
  expect
    .soft((await tooltip.boundingBox())!.y)
    .toBeGreaterThan((await generate.boundingBox())!.y)
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect.soft(tooltip).toBeHidden({ timeout: 1000 })
  await page.mouse.move(0, 0)
  await generate.press("Tab")
  await page.keyboard.press("Shift+Tab")
  await expect(generate).toBeFocused()
  await expect.soft(tooltip).toBeHidden({ timeout: 1000 })
  await generate.blur()
  expect
    .soft(await generate.evaluate((button) => getComputedStyle(button).color))
    .toBe(await password.evaluate((input) => getComputedStyle(input).color))
  const label = panel
    .locator("label")
    .filter({ hasText: /新访问口令|加密密码/ })
  const value = await password.inputValue()
  const display = group.getByText(value, { exact: true })
  // The dialog and the backup card reach 22rem at different viewport widths.
  for (const width of [340, 360, 375, 400, 420, 432, 433, 472, 473, 1280]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(password).toHaveAttribute("type", "text")
    const field = (await password.boundingBox())!
    const bounds = (await group.boundingBox())!
    expect(await group.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(
      0,
    )
    const meter = (await strength.boundingBox())!
    expect(meter.x + meter.width).toBeCloseTo(bounds.x + bounds.width, 0)
    await expectVerticallyCentered(label, strength, width)
    await expect(generate.getByText("生成")).toBeVisible({
      visible: bounds.width >= 352,
    })
    let right = field.x + field.width
    for (const action of [
      group.getByTitle("隐藏密码", { exact: true }),
      group.getByTitle("复制密码", { exact: true }),
      generate,
      group.getByRole("button", { name: /易输入/ }),
    ]) {
      await expect(action).toBeVisible()
      const box = (await action.boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(right)
      right = box.x + box.width
      expect(right).toBeLessThanOrEqual(bounds.x + bounds.width)
      expect(box.width).toBeGreaterThanOrEqual(24)
      await expectVerticallyCentered(password, action, width)
    }
    const checkExtraLargeText = width === 340 || width === 375
    if (checkExtraLargeText) {
      await page.evaluate(() => {
        document.documentElement.dataset.themeTextSize = "extra-large"
      })
    }
    // Check the readable surface, including any wrapped preview, before editing.
    await expect(display).toBeVisible()
    for (const font of ["DejaVu Sans Mono", "Courier New", ""]) {
      const result = await display.evaluate((el, family) => {
        el.style.fontFamily = family ? `"${family}", monospace` : ""
        const style = getComputedStyle(el)
        return {
          overflow: el.scrollWidth - el.clientWidth,
          spacing: style.letterSpacing,
          scale: style.scale,
        }
      }, font)
      expect(result, `${font || "default"} at ${width}px`).toEqual({
        overflow: 0,
        spacing: "normal",
        scale: "none",
      })
    }
    if (checkExtraLargeText) {
      await page.evaluate(() => {
        document.documentElement.dataset.themeTextSize = "default"
      })
    }
  }
  await page.setViewportSize({ width: 340, height: 900 })
  await password.focus()
  await expect(password).toHaveValue(value)
  await expect(display).toBeHidden()
  await group.getByTitle("隐藏密码", { exact: true }).click()
  await expect(password).toHaveAttribute("type", "password")
  await expect(display).toHaveCount(0)
}
