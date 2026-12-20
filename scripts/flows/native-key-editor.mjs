import { expect } from "@playwright/test"

import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../src/features/KeyManagement/testIds.ts"

/** Wait for an accepted native editor and a provider-selected field. */
export async function waitForNativeKeyEditor(
  page,
  { readyField, timeoutMs = 30_000 },
) {
  const editor = page.getByTestId(keys.nativeEditor)
  await editor.waitFor({ state: "visible", timeout: timeoutMs })
  await page
    .getByTestId(keys.nativeEditorLoading)
    .waitFor({ state: "hidden", timeout: timeoutMs })
  const field =
    typeof readyField === "string" || readyField instanceof RegExp
      ? editor.getByLabel(readyField)
      : readyField
  await field.waitFor({
    state: "visible",
    timeout: timeoutMs,
  })
  return editor
}

/** Open create/edit using the caller's actual action and accepted field. */
export async function openNativeKeyEditor(
  page,
  { trigger, readyField, timeoutMs = 30_000 },
) {
  await trigger.click({ timeout: timeoutMs })
  return waitForNativeKeyEditor(page, { readyField, timeoutMs })
}

/**
 * Select values in a native editor's multi-select field through its own option
 * list. Typing a value and pressing Enter would take the "add custom" item,
 * which silently accepts an id the provider may not serve, so the shared
 * picker's option (`role="option"`) is the control under test.
 *
 * The popover closes when an option is chosen. Escape is deliberately not sent:
 * it also reaches the enclosing editor dialog and arms its discard confirmation.
 */
export async function selectNativeKeyMultiSelectValues(
  editor,
  { field, values, timeoutMs = 30_000 },
) {
  const control = editor.getByLabel(field)
  await control.waitFor({ state: "visible", timeout: timeoutMs })
  for (const value of values) {
    await control.click()
    await control.fill(value)
    const listbox = editor.page().getByRole("listbox")
    const option = listbox
      .getByRole("option", { name: value, exact: true })
      .first()
    await option.waitFor({ state: "visible", timeout: timeoutMs })
    await option.click()
    await listbox.waitFor({ state: "hidden", timeout: timeoutMs })
  }
}

/**
 * Clear a native editor's multi-select through the chips control's own remove
 * buttons, then its "Clear all selected values" control as a backstop.
 * Backspace loops race the chips input's focus handling and can leave the form
 * value stale.
 */
export async function clearNativeKeyMultiSelect(
  editor,
  { field, values = [] },
) {
  const control = editor.getByLabel(field)
  await control.waitFor({ state: "visible" })
  // A dependent option loader (e.g. group → models) disables the control until
  // it settles; clearing while loading silently leaves the previous selection.
  await expect(control).toBeEnabled({ timeout: 60_000 })
  const chips = editor.locator('[data-slot="combobox-chip"]')
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const count = await chips.count()
    if (count === 0) break
    await chips
      .first()
      .locator('[data-slot="combobox-chip-remove"]')
      .click({ timeout: 5_000 })
  }
  const clear = editor.getByRole("button", {
    name: /^Clear all selected values$/i,
  })
  if (await clear.isVisible().catch(() => false)) await clear.click()
  if ((await chips.count()) === 0) return
  for (const value of values) {
    await control.click()
    const option = editor
      .page()
      .getByRole("listbox")
      .getByRole("option", { name: value, exact: true })
      .first()
    if (await option.isVisible().catch(() => false)) await option.click()
  }
  await control.fill("")
}

/** Select a local date and time through the native editor's English test UI. */
export async function setNativeKeyEditorDateTime(page, trigger, value) {
  const target = new Date(value)
  await trigger.click()
  const popup = page.locator(
    `[id="${await trigger.getAttribute("aria-controls")}"]`,
  )
  const grid = popup.getByRole("grid")
  await grid.waitFor({ state: "visible" })
  const current = new Date(await grid.getAttribute("aria-label"))
  const monthOffset =
    (target.getFullYear() - current.getFullYear()) * 12 +
    target.getMonth() -
    current.getMonth()
  const monthButton = popup.getByRole("button", {
    name: monthOffset < 0 ? /previous month/i : /next month/i,
  })
  for (let step = 0; step < Math.abs(monthOffset); step += 1) {
    await monthButton.click()
  }
  const dayLabel = await page.evaluate(
    (localValue) => new Date(localValue).toLocaleDateString(),
    value,
  )
  await grid.locator(`button[data-day="${dayLabel}"]`).click()
  const time = popup.getByLabel("Time", { exact: true })
  await time.fill(value.slice(11, 16))
  await time.press("Escape")
  await popup.waitFor({ state: "hidden", timeout: 10_000 })
}

/** Submit once; the caller owns provider readback and uncertain-write recovery. */
export async function submitNativeKeyEditor(
  page,
  { timeoutMs = 30_000, waitForClose = true } = {},
) {
  const submit = page.getByTestId(keys.nativeEditorSubmitButton)
  await page.getByTestId(keys.nativeEditor).waitFor({
    state: "visible",
    timeout: timeoutMs,
  })
  // Playwright waits for enabled/actionable state before the one dispatch.
  await submit.click({ timeout: timeoutMs })
  // Some suites must retain an upstream ID before any later UI assertion fails.
  if (!waitForClose) return
  try {
    await submit.waitFor({ state: "hidden", timeout: timeoutMs })
  } catch (cause) {
    throw new Error(
      "Native editor did not close after submit; do not replay a dispatched write. Read back the provider result before recovery.",
      { cause },
    )
  }
}
