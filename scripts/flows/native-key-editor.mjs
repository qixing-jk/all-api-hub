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
