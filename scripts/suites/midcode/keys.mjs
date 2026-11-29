import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../../../src/features/TokenProvisioning/testIds.ts"
import { MIDCODE_ENDPOINTS } from "../../../src/services/apiService/midcode/constants.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { dismissModals, navigateExtensionPage } from "../../cdp/ui-driver.mjs"
import { UI_SCENARIO_STATUSES } from "../../cdp/ui-scenarios.mjs"
import { submitNativeKeyEditor } from "../../flows/native-key-editor.mjs"
import { MIDCODE_KEY_CASES as cases } from "./coverage.mjs"
import {
  captureStep,
  MIDCODE_SITE_ORIGIN,
  midcodeKeyRow,
  openMidcodeKeyPage,
  readMidcodeAccounts,
  readMidcodeRoute,
  writeMidcodeRoute,
} from "./helpers.mjs"

/** The editor's discard confirmation, shown only when a draft was changed. */
const DISCARDS = {
  dialog: /Discard changes\?/,
  keepEditing: /Keep editing/,
  discard: /Discard changes/,
}

/**
 * Account and native-key acceptance for the saved MidCode account.
 *
 * Every key write goes through the extension's own editor; the console is used
 * for the authoritative readback and to stage the one concurrent ordering the
 * stale-write branch needs (no UI path can produce it). All run-owned keys are
 * deleted in `finally`.
 */
export async function runMidcodeKeysSuite({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
  accountId,
}) {
  const account = (await readMidcodeAccounts(serviceWorker)).find(
    (entry) => entry.id === accountId,
  )
  if (!account)
    return {
      skipped: true,
      reason: "The UI-created MidCode account is unavailable",
    }

  const readKeys = async () => {
    const response = await readMidcodeRoute({
      serviceWorker,
      account,
      endpoint: MIDCODE_ENDPOINTS.Keys,
    })
    return { status: response.status, keys: response.body?.api_keys }
  }

  const preflight = await readMidcodeRoute({
    serviceWorker,
    account,
    endpoint: MIDCODE_ENDPOINTS.Profile,
  })
  if (preflight.status === 401)
    return {
      skipped: true,
      reason:
        "Saved MidCode credential is expired (401); sign in to the console in the debug browser first",
    }
  if (preflight.status !== 200)
    throw new Error(`MidCode profile preflight answered ${preflight.status}`)
  const baselineResult = await readKeys()
  if (!Array.isArray(baselineResult.keys))
    throw new Error(
      `MidCode key inventory preflight answered ${baselineResult.status}`,
    )
  const baseline = baselineResult.keys
  const baselineIds = new Set(baseline.map((key) => key.id))
  const publishedGroups = (
    await readMidcodeRoute({
      serviceWorker,
      account,
      endpoint: MIDCODE_ENDPOINTS.ModelGroups,
    })
  ).body?.groups
  const groups = Array.isArray(publishedGroups)
    ? publishedGroups.filter(
        (group) =>
          group.is_active !== false && group.model_provider_active !== false,
      )
    : []
  if (!groups.length)
    throw new Error("MidCode deployment publishes no routing groups")

  const runName = `aah-cdp-${Date.now()}`
  const ownedIds = new Set()
  const isOwnedKey = (key) =>
    !baselineIds.has(key.id) && (ownedIds.has(key.id) || key.name === runName)
  const page = await openMidcodeKeyPage({
    context,
    extensionId,
    accountId: account.id,
  })
  const cleanup = async () => {
    const current = await readKeys()
    if (current.status !== 200 || !Array.isArray(current.keys))
      throw new Error(
        `Cannot confirm owned key cleanup: inventory ${current.status}`,
      )
    for (const key of current.keys.filter(isOwnedKey)) {
      const response = await writeMidcodeRoute({
        serviceWorker,
        account,
        endpoint: `${MIDCODE_ENDPOINTS.Keys}/${key.id}`,
        method: "DELETE",
      })
      if (response.status !== 200)
        throw new Error(
          `Owned key cleanup failed for ${key.id}: ${response.status}`,
        )
    }
    const after = await readKeys()
    if (after.status !== 200 || !Array.isArray(after.keys))
      throw new Error(
        `Cannot confirm owned key cleanup: inventory ${after.status}`,
      )
    const leftover = after.keys.filter(isOwnedKey)
    if (leftover.length)
      throw new Error(
        `Owned key cleanup is unconfirmed: ${leftover.map((key) => key.id).join(",")}`,
      )
  }

  const editorEl = page.getByTestId(keys.nativeEditor)
  const submit = page.getByTestId(keys.nativeEditorSubmitButton)
  const nameField = editorEl.getByLabel(/^(Token Name|名称|密钥名称)$/).first()
  const groupSelect = editorEl.getByRole("checkbox").first()
  const groupCheckbox = async (group) => {
    const providerName = group.model_provider?.trim() || "Unassigned provider"
    const tabs = editorEl.getByRole("tablist")
    if (await tabs.count())
      await tabs.getByRole("tab").filter({ hasText: providerName }).click()
    return editorEl.getByRole("checkbox", { name: group.name, exact: true })
  }
  const toggleGroup = async (group) => {
    const checkbox = await groupCheckbox(group)
    await checkbox.setChecked(!(await checkbox.isChecked()))
  }
  const addTrigger = () =>
    page.getByTestId(
      baseline.length ? keys.addTokenButton : keys.emptyStateAddTokenButton,
    )
  const openEditor = async (trigger) => {
    await trigger.click()
    await editorEl.waitFor({ state: "visible", timeout: 30_000 })
    await page
      .getByTestId(keys.nativeEditorLoading)
      .waitFor({ state: "hidden", timeout: 30_000 })
    await nameField.waitFor({ state: "visible", timeout: 30_000 })
  }

  return runScenarioWithCleanup({
    run: async () => {
      // --- Inventory parity and rendered native facts -----------------------
      // Zero mounted rows also describes the loading shell; wait for the
      // inventory's actual action before asserting or capturing an empty list.
      await expect(addTrigger()).toBeEnabled({ timeout: 60_000 })
      await expect(page.getByTestId(keys.nativeKeyRow)).toHaveCount(
        baseline.length,
        { timeout: 60_000 },
      )
      await captureStep(page, evidenceDir, "keys-inventory")

      // --- Create editor: defaults and validation boundaries ----------------
      await openEditor(addTrigger())
      await expect(nameField).not.toHaveValue("", { timeout: 15_000 })
      await groupSelect.waitFor({
        state: "visible",
        timeout: 30_000,
      })

      // Invalid drafts surface field issues after the one submit attempt and do
      // not write anything; the draft is retained for correction.
      await nameField.fill("")
      await submit.click()
      await expect(editorEl.getByText(/required/i).first()).toBeVisible({
        timeout: 15_000,
      })
      expect(await readKeys().then((r) => r.keys.length)).toBe(baseline.length)
      await captureStep(page, evidenceDir, "key-editor-validation", editorEl)

      // Correct the name and cancel: the discard confirmation must keep the
      // key uncreated, and "Keep editing" preserves the draft.
      await nameField.fill(runName)
      await editorEl
        .getByRole("button", { name: /^(Cancel|取消)$/ })
        .last()
        .click()
      const discardDialog = page.getByRole("dialog", { name: DISCARDS.dialog })
      await discardDialog.waitFor({ state: "visible", timeout: 15_000 })
      await discardDialog
        .getByRole("button", { name: DISCARDS.keepEditing })
        .click()
      await expect(editorEl).toBeVisible()
      await expect(nameField).toHaveValue(runName)

      await editorEl
        .getByRole("button", { name: /^(Cancel|取消)$/ })
        .last()
        .click()
      await discardDialog
        .getByRole("button", { name: DISCARDS.discard })
        .click()
      await editorEl.waitFor({ state: "hidden", timeout: 15_000 })
      const afterCancel = await readKeys()
      expect(afterCancel.keys.map((key) => key.id)).toEqual(
        baseline.map((key) => key.id),
      )

      // --- Create: disposable key through the editor -----------------------
      await openEditor(addTrigger())
      await nameField.fill(runName)
      await toggleGroup(groups[0])
      await captureStep(page, evidenceDir, "key-editor-create", editorEl)
      await submitNativeKeyEditor(page, { timeoutMs: 30_000 })
      await expect(page.getByTestId(provisioning.oneTimeKeyInput)).toHaveCount(
        0,
      )

      let created
      await expect
        .poll(
          async () => {
            created = (await readKeys()).keys.find(
              (key) => key.name === runName,
            )
            return created?.id
          },
          { timeout: 30_000 },
        )
        .toBeTruthy()
      ownedIds.add(created.id)
      expect(
        typeof created.raw_key === "string" &&
          /^[0-9a-f]{64}$/i.test(created.raw_key),
      ).toBe(true)
      expect(created.model_groups).toHaveLength(1)
      expect(created.model_groups[0].group_id).toBe(groups[0].id)
      const createdRow = midcodeKeyRow(page, created.id)
      await expect(createdRow).toBeVisible({ timeout: 60_000 })
      await expect(page.getByTestId(keys.nativeKeyRow)).toHaveCount(
        baseline.length + 1,
        { timeout: 60_000 },
      )
      // The plaintext is recoverable from the inventory the row renders.
      const rowText = await createdRow.innerText()
      expect(rowText).toContain(groups[0].name)
      await captureStep(page, evidenceDir, "keys-created-row")
      const second = groups.find((group) => group.id !== groups[0].id)

      // --- Edit: reopen, add a group, read the order back -------------------
      if (second) {
        await createdRow
          .getByRole("button", { name: /edit key|编辑密钥/i })
          .click()
        await editorEl.waitFor({ state: "visible", timeout: 30_000 })
        await page
          .getByTestId(keys.nativeEditorLoading)
          .waitFor({ state: "hidden", timeout: 30_000 })
        await groupSelect.waitFor({
          state: "visible",
          timeout: 30_000,
        })
        // The reopened editor hydrates the saved list and has no name field.
        await expect(await groupCheckbox(groups[0])).toBeChecked()
        await expect(nameField).toHaveCount(0)
        await toggleGroup(second)
        await captureStep(page, evidenceDir, "key-editor-groups", editorEl)
        await submitNativeKeyEditor(page, { timeoutMs: 30_000 })
        await dismissModals(page)
        await expect
          .poll(
            async () =>
              (await readKeys()).keys
                .find((key) => key.id === created.id)
                ?.model_groups?.map((entry) => entry.group_id)
                .join(",") ?? "",
            { timeout: 30_000 },
          )
          .toBe([groups[0].id, second.id].join(","))
        expect(
          (await readKeys()).keys.find((key) => key.id === created.id).name,
        ).toBe(runName)
      }

      // --- Edit: a concurrent ordering must be refused, not clobbered -------
      if (second) {
        await createdRow
          .getByRole("button", { name: /edit key|编辑密钥/i })
          .click()
        await editorEl.waitFor({ state: "visible", timeout: 30_000 })
        await page
          .getByTestId(keys.nativeEditorLoading)
          .waitFor({ state: "hidden", timeout: 30_000 })
        await groupSelect.waitFor({
          state: "visible",
          timeout: 30_000,
        })
        const concurrent = await writeMidcodeRoute({
          serviceWorker,
          account,
          endpoint: `${MIDCODE_ENDPOINTS.Keys}/${created.id}/model-groups`,
          method: "PUT",
          body: { group_ids: [second.id, groups[0].id] },
        })
        expect(concurrent.status).toBe(200)
        await toggleGroup(second)
        const writes = []
        const readStatuses = []
        const observeRequest = (request) => {
          const url = new URL(request.url())
          if (
            url.origin === MIDCODE_SITE_ORIGIN &&
            url.pathname ===
              `${MIDCODE_ENDPOINTS.Keys}/${created.id}/model-groups` &&
            request.method() === "PUT"
          )
            writes.push(request.method())
        }
        const observeResponse = (response) => {
          const url = new URL(response.url())
          if (
            url.origin === MIDCODE_SITE_ORIGIN &&
            url.pathname === MIDCODE_ENDPOINTS.Keys &&
            response.request().method() === "GET"
          )
            readStatuses.push(response.status())
        }
        context.on("request", observeRequest)
        context.on("response", observeResponse)
        await runScenarioWithCleanup({
          run: async () => {
            await submit.click()
            await expect(
              editorEl.getByText("Could not save key", { exact: true }),
            ).toBeVisible({ timeout: 30_000 })
            await expect(submit).not.toHaveAttribute("aria-busy", "true")
            // The current UI has a generic rejection message. A successful fresh
            // inventory read, zero submitted PUTs and unchanged backend ordering
            // establish a refused stale draft without claiming a specific message.
            expect(readStatuses).toContain(200)
            expect(writes).toHaveLength(0)
          },
          finalizers: [
            async () => {
              context.off("request", observeRequest)
              context.off("response", observeResponse)
            },
          ],
          cleanupMessage: "MidCode conflict observer cleanup failed",
          failureMessage: "MidCode conflict check and cleanup failed",
        })
        await captureStep(page, evidenceDir, "key-editor-stale-conflict")
        // The concurrently set order survives the refused dialog write.
        expect(
          (await readKeys()).keys
            .find((key) => key.id === created.id)
            .model_groups.map((entry) => entry.group_id),
        ).toEqual([second.id, groups[0].id])
        await dismissModals(page)
        await editorEl
          .getByRole("button", { name: /^(Cancel|取消)$/ })
          .last()
          .click()
          .catch(() => undefined)
        if (await discardDialog.isVisible().catch(() => false))
          await discardDialog
            .getByRole("button", { name: DISCARDS.discard })
            .click()
        await dismissModals(page)
      }

      // --- Delete: cancel keeps the key, confirm removes it -----------------
      await createdRow
        .getByRole("button", { name: /delete key|删除密钥/i })
        .click()
      const confirm = page.getByTestId(keys.nativeDeleteConfirmButton)
      await confirm.waitFor({ state: "visible", timeout: 15_000 })
      await page
        .getByRole("dialog")
        .getByRole("button", {
          name: /^(Cancel|取消)$/,
        })
        .click()
      await dismissModals(page)
      expect((await readKeys()).keys.some((key) => key.id === created.id)).toBe(
        true,
      )

      await createdRow
        .getByRole("button", { name: /delete key|删除密钥/i })
        .click()
      await confirm.click()
      await expect
        .poll(
          async () =>
            (await readKeys()).keys.some((key) => key.id === created.id),
          { timeout: 30_000 },
        )
        .toBe(false)
      await expect(createdRow).toHaveCount(0, { timeout: 30_000 })
      ownedIds.delete(created.id)

      // --- Account refresh: identity retained, health not an error ----------
      await navigateExtensionPage(
        page,
        `chrome-extension://${extensionId}/options.html#account`,
      )
      const beforeRefresh = (await getAccounts(serviceWorker)).find(
        (entry) => entry.id === account.id,
      )
      await page.locator("main").waitFor({ state: "visible" })
      await dismissModals(page)
      const row = page.getByTestId(
        getAccountManagementListItemTestId(account.id),
      )
      await expect(row).toBeVisible({ timeout: 30_000 })
      await row.getByTestId(accounts.rowMoreActionsButton).click({
        timeout: 15_000,
      })
      await page
        .getByTestId(accounts.rowRefreshMenuItem)
        .click({ timeout: 15_000 })
      await dismissModals(page)
      let refreshed
      await expect
        .poll(
          async () => {
            refreshed = (await getAccounts(serviceWorker)).find(
              (entry) => entry.id === account.id,
            )
            return refreshed?.last_sync_time ?? 0
          },
          { timeout: 60_000 },
        )
        .toBeGreaterThan(beforeRefresh.last_sync_time ?? 0)
      expect(refreshed?.health?.status).toBe("healthy")
      expect(String(refreshed?.account_info?.id)).toBe(account.userId)
      await captureStep(page, evidenceDir, "account-refreshed")

      const restored = await readKeys()
      expect(restored.keys.map((key) => key.id).sort()).toEqual(
        baseline.map((key) => key.id).sort(),
      )
      return {
        coverage: [
          cases.Refresh,
          cases.Inventory,
          cases.CreateDefaults,
          cases.CreateValidation,
          cases.CreateCancel,
          cases.CreateSuccess,
          cases.DeleteCancel,
          cases.DeleteConfirm,
        ]
          .map((id) => ({ id, status: UI_SCENARIO_STATUSES.Passed }))
          .concat(
            [cases.EditGroups, cases.EditStaleConflict].map((id) => ({
              id,
              status: second
                ? UI_SCENARIO_STATUSES.Passed
                : UI_SCENARIO_STATUSES.Blocked,
              ...(second
                ? {}
                : { reason: "Deployment exposes only one routing group" }),
            })),
          ),
        detail: { createdKeyId: created.id, groups: groups.length },
      }
    },
    finalizers: [cleanup, () => page.close()],
    cleanupMessage: "MidCode key cleanup failed",
    failureMessage: "MidCode keys scenario and cleanup failed",
  })
}
