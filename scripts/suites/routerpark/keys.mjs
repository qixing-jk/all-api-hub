import assert from "node:assert/strict"
import { expect } from "@playwright/test"

import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { dismissModals, openExtensionPage } from "../../cdp/ui-driver.mjs"
import {
  openNativeKeyEditor,
  submitNativeKeyEditor,
} from "../../flows/native-key-editor.mjs"

/**
 * Native key lifecycle on disposable resources: create (site defaults), edit
 * each writable field, both directions of enable/disable, validation boundary,
 * cancel, untouched-field preservation, reopen readback and delete.
 *
 * Requires --mutate; otherwise every row is blocked with that reason.
 */
export async function runRouterParkKeys({
  config,
  context,
  extensionId,
  accountId,
  site,
  inventory,
  runName,
  capture,
}) {
  if (!config.mutate)
    return {
      blocked: "Pass --mutate to exercise disposable key create/edit/delete",
    }
  const page = await openExtensionPage({
    context,
    extensionId,
    route: `options.html#keys?accountId=${encodeURIComponent(accountId)}`,
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  const rows = {}
  const before = (await inventory()).map((key) => key.id)
  const byName = async (name) =>
    (await inventory()).find(
      (key) => key.name === name && !before.includes(key.id),
    )
  const rowFor = (id) =>
    page
      .getByTestId(keys.nativeKeyRow)
      .and(page.locator(`[data-resource-id="${id}"]`))
  const nameField = () => page.getByLabel(/^Token Name/)
  try {
    await page.reload()
    await dismissModals(page)
    await page
      .getByTestId(
        before.length ? keys.addTokenButton : keys.emptyStateAddTokenButton,
      )
      .waitFor({ state: "visible", timeout: 60000 })

    // 1. Create with the site's own defaults: the native dialog opens at a
    // finite $100 cap, so the extension must submit the same shape.
    await openNativeKeyEditor(page, {
      trigger: page.getByTestId(
        before.length ? keys.addTokenButton : keys.emptyStateAddTokenButton,
      ),
      readyField: nameField(),
    })
    await expect(nameField()).toBeEditable({ timeout: 30000 })
    await expect(
      page.getByLabel("Unlimited Quota", { exact: true }),
    ).not.toBeChecked()
    await expect(page.getByLabel("Quota (USD)", { exact: true })).toHaveValue(
      "100",
    )
    rows["keys.create.defaults"] = "passed"
    if (capture) await capture("keys-create")

    // 2. Cancel leaves no resource behind.
    await page.keyboard.press("Escape")
    await expect(page.getByTestId(keys.nativeEditor)).toHaveCount(0)
    assert.equal((await inventory()).length, before.length)
    rows["keys.create.cancel"] = "passed"

    // 3. Validation boundary: above the site's $100 cap is refused locally.
    await openNativeKeyEditor(page, {
      trigger: page.getByTestId(
        before.length ? keys.addTokenButton : keys.emptyStateAddTokenButton,
      ),
      readyField: nameField(),
    })
    await nameField().fill(`${runName} cap`)
    await page.getByLabel("Unlimited Quota", { exact: true }).uncheck()
    await page.getByLabel("Quota (USD)", { exact: true }).fill("100.01")
    // Validation runs on submit: the editor stays open with the field issue
    // and no request reaches the console.
    await page.getByTestId(keys.nativeEditorSubmitButton).click()
    await expect(
      page.getByText("Enter a value within the allowed range.").first(),
    ).toBeVisible({ timeout: 30000 })
    await expect(page.getByTestId(keys.nativeEditor)).toBeVisible()
    assert.equal(
      (await inventory()).length,
      before.length,
      "an out-of-range quota must not create a key",
    )
    rows["keys.create.validation-boundary"] = "passed"
    // 4. Create for real with a distinguishing finite quota.
    const createdName = `${runName} key`
    await nameField().fill(createdName)
    await page.getByLabel("Quota (USD)", { exact: true }).fill("12.34")
    await submitNativeKeyEditor(page, { waitForClose: false })
    await expect
      .poll(async () => (await byName(createdName))?.id, { timeout: 60000 })
      .toBeTruthy()
    const created = await byName(createdName)
    assert.equal(created.unlimitedQuota, false)
    assert.equal(created.quota, 1234)
    assert.match(created.key, /^sk-/, "the inventory keeps the plaintext")
    rows["keys.create"] = "passed"
    if (capture) await capture("keys-created")

    await rowFor(created.id).waitFor({ state: "visible", timeout: 60000 })
    await expect(rowFor(created.id)).toContainText(createdName)

    // 5. Edit: name + quota; the untouched secret must survive.
    await rowFor(created.id)
      .getByRole("button", { name: "Edit Key", exact: true })
      .click()
    await expect(nameField()).toHaveValue(createdName, { timeout: 30000 })
    await expect(page.getByLabel("Quota (USD)", { exact: true })).toHaveValue(
      "12.34",
    )
    const editedName = `${runName} edited`
    await nameField().fill(editedName)
    await page.getByLabel("Quota (USD)", { exact: true }).fill("7.50")
    await submitNativeKeyEditor(page, { waitForClose: false })
    await expect(page.getByTestId(keys.nativeEditor)).toHaveCount(0, {
      timeout: 60000,
    })
    const edited = (await inventory()).find((key) => key.id === created.id)
    assert.equal(edited.name, editedName)
    assert.equal(edited.quota, 750)
    assert.equal(edited.key, created.key, "editing must not rotate the secret")
    rows["keys.edit"] = "passed"
    rows["keys.edit.preserve-secret"] = "passed"

    // 6. Disable, then enable again: both directions of the reversible state.
    await rowFor(created.id)
      .getByRole("button", { name: "Edit Key", exact: true })
      .click()
    await expect(nameField()).toHaveValue(editedName, { timeout: 30000 })
    const enabled = page.getByRole("switch", { name: "Enabled", exact: true })
    await expect(enabled).toBeChecked()
    await enabled.uncheck()
    await submitNativeKeyEditor(page, { waitForClose: false })
    await expect(page.getByTestId(keys.nativeEditor)).toHaveCount(0, {
      timeout: 60000,
    })
    await expect
      .poll(
        async () =>
          (await inventory()).find((key) => key.id === created.id)?.status,
        { timeout: 60000 },
      )
      .toBe("inactive")
    rows["keys.disable"] = "passed"

    await rowFor(created.id)
      .getByRole("button", { name: "Edit Key", exact: true })
      .click()
    await expect(nameField()).toHaveValue(editedName, { timeout: 30000 })
    await expect(
      page.getByRole("switch", { name: "Enabled", exact: true }),
    ).not.toBeChecked()
    await page.getByRole("switch", { name: "Enabled", exact: true }).check()
    await submitNativeKeyEditor(page, { waitForClose: false })
    await expect(page.getByTestId(keys.nativeEditor)).toHaveCount(0, {
      timeout: 60000,
    })
    await expect
      .poll(
        async () =>
          (await inventory()).find((key) => key.id === created.id)?.status,
        { timeout: 60000 },
      )
      .toBe("active")
    rows["keys.enable"] = "passed"

    // 7. Reopen: every stored value round-trips.
    await rowFor(created.id)
      .getByRole("button", { name: "Edit Key", exact: true })
      .click()
    await expect(nameField()).toHaveValue(editedName, { timeout: 30000 })
    await expect(page.getByLabel("Quota (USD)", { exact: true })).toHaveValue(
      "7.5",
    )
    await expect(
      page.getByRole("switch", { name: "Enabled", exact: true }),
    ).toBeChecked()
    rows["keys.reopen"] = "passed"
    if (capture) await capture("keys-reopen")
    await page.keyboard.press("Escape")
    await expect(page.getByTestId(keys.nativeEditor)).toHaveCount(0)

    // 8. Delete and confirm against the console's inventory.
    await rowFor(created.id)
      .getByRole("button", { name: "Delete Key", exact: true })
      .click()
    await page.getByTestId(keys.nativeDeleteConfirmButton).click()
    await expect
      .poll(
        async () => (await inventory()).some((key) => key.id === created.id),
        { timeout: 60000 },
      )
      .toBe(false)
    rows["keys.delete"] = "passed"
  } finally {
    await page.close().catch(() => {})
    // Clean up anything this run created even after an assertion failure.
    const leftovers = (await inventory()).filter(
      (key) =>
        !before.includes(key.id) && String(key.name ?? "").startsWith(runName),
    )
    for (const key of leftovers)
      await site.evaluate(async (id) => {
        await fetch(`/api/user/api-keys/${id}`, {
          method: "DELETE",
          credentials: "include",
        })
      }, key.id)
    assert.deepEqual(
      (await inventory()).map((key) => key.id).sort(),
      [...before].sort(),
      "the console key inventory must be restored",
    )
  }
  return rows
}
