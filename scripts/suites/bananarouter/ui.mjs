import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import path from "node:path"
import { expect } from "@playwright/test"
import { addDays, format } from "date-fns"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../../../src/features/TokenProvisioning/testIds.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { dismissModals } from "../../cdp/ui-driver.mjs"
import { assertAccountDetectionOutcome } from "../../flows/auto-detect.mjs"
import { readModelCatalog } from "../../flows/model-catalog.mjs"
import {
  openNativeKeyEditor,
  setNativeKeyEditorDateTime,
  submitNativeKeyEditor,
} from "../../flows/native-key-editor.mjs"
import {
  readBananarouterTokens,
  withBananarouterTokenCleanup,
} from "./token-cleanup.mjs"

const CONSOLE_ORIGIN = "https://bananarouter.com"
// Required native fields render a trailing marker in their labels.
const NAME_LABEL = /^(Token Name|密钥名称)\*?$/
const GROUP_LABEL = /^(Group|分组)\*?$/
const REMARK_LABEL = /^Note:$/
const EDIT_KEY_NAME = /edit key|编辑密钥/i
const DELETE_KEY_NAME = /delete key|删除密钥/i

/** Open a fresh account draft and run the ordinary automatic detection once. */
async function detectAccount(ui, extensionId, site, userId, consoleToken) {
  await ui.goto(`chrome-extension://${extensionId}/options.html#account`, {
    waitUntil: "domcontentloaded",
  })
  await dismissModals(ui)
  await ui.getByTestId(accounts.addAccountButton).click()
  await ui.getByTestId(accounts.siteUrlInput).fill(CONSOLE_ORIGIN)
  // Detection reads the current tab first, so the console tab must be active.
  await site.bringToFront()
  await ui.getByTestId(accounts.autoDetectButton).click()
  const dialog = await assertAccountDetectionOutcome({
    page: ui,
    expectedType: "bananarouter",
    fields: { userIdInput: userId },
    saveState: "enabled",
    timeoutMs: 60_000,
  })
  // Never hand a credential to Playwright's mismatch formatter.
  await expect
    .poll(
      async () =>
        (await dialog.getByTestId(accounts.accessTokenInput).inputValue()) ===
        consoleToken,
      {
        timeout: 60_000,
        message:
          "Detected console credential did not match the verified session",
      },
    )
    .toBe(true)
  return dialog
}

/** Open the key workspace for one saved account. */
async function openKeys(ui, extensionId, accountId) {
  await ui.goto(
    `chrome-extension://${extensionId}/options.html?accountId=${encodeURIComponent(accountId)}&workspace=account#keys`,
    { waitUntil: "domcontentloaded" },
  )
  await dismissModals(ui)
}

/** Bearer-authenticated readback and disposable-token cleanup for this run. */
export function createBananaRouterConsoleClient(request, consoleToken) {
  const headers = {
    Authorization: `Bearer ${consoleToken}`,
    Accept: "application/json",
  }
  // Playwright errors can contain outgoing headers, including in nested causes.
  // Preserve only the method, console path and (when available) HTTP status.
  async function send(method, endpoint, timeout) {
    try {
      return await request[method](`${CONSOLE_ORIGIN}${endpoint}`, {
        timeout,
        headers,
      })
    } catch {
      throw new Error(
        `BananaRouter ${method.toUpperCase()} ${endpoint} transport failed`,
      )
    }
  }
  return {
    async siteGet(endpoint, timeout) {
      const response = await send("get", endpoint, timeout)
      if (response.status() !== 200)
        throw new Error(
          `BananaRouter GET ${endpoint} failed: HTTP ${response.status()}`,
        )
      try {
        return await response.json()
      } catch {
        throw new Error(`BananaRouter GET ${endpoint} returned invalid JSON`)
      }
    },
    async deleteToken(id, timeout) {
      const response = await send("delete", `/api/tokens/${id}`, timeout)
      assert.ok(
        response.ok() || response.status() === 404,
        `Token cleanup failed: ${response.status()}`,
      )
    },
  }
}

/** Only the row action reports success for this run's unique account name. */
export async function refreshBananaRouterBalance(ui, row, readAccount) {
  const before = await readAccount()
  assert.ok(before?.site_name, "Missing BananaRouter account before refresh")
  const success = ui.getByText(`${before.site_name} refreshed successfully!`, {
    exact: true,
  })
  await success.waitFor({ state: "hidden" })
  await row.getByTestId(accounts.rowMoreActionsButton).click()
  await ui.getByTestId(accounts.rowRefreshMenuItem).click()
  await success.waitFor({ state: "visible", timeout: 60_000 })
  // The action persists the snapshot and reloads the list before the toast.
  const current = await readAccount()
  assert.ok(
    current?.last_sync_time > before.last_sync_time &&
      current.health?.status === "healthy",
    "Manual refresh did not produce a healthy account snapshot",
  )
  const balance = current.account_info.balance?.positions.find(
    (position) =>
      position.id === "balance" &&
      position.asset?.kind === "currency" &&
      position.asset.code === "CNY",
  )
  assert.ok(
    balance?.amount.status === "known" &&
      balance.amount.value?.trim() &&
      Number.isFinite(Number(balance.amount.value)),
    "Missing refreshed BananaRouter CNY balance",
  )
  return Number(balance.amount.value)
}

/**
 * Live UI acceptance for the BananaRouter integration against the current
 * worktree's built extension.
 *
 * Runs the ordinary onboarding path (fresh form → detection → verify → save →
 * refresh), then the reconciled scope: key inventory, create, reopen, edit with
 * untouched-field preservation, both lifecycle directions through the row
 * actions, cancel, delete with provider readback, and the model catalogue.
 *
 * The dev profile is shared, so the saved account is removed by the caller's
 * sandbox and every created token is deleted in a `finally`, asserted against
 * the provider's own inventory.
 */
export async function runBananarouterUiTest({
  context,
  serviceWorker,
  extensionId,
  ui,
  site,
  userId,
  consoleToken,
  ensureNoSavedAccount,
  withAccount,
  evidenceDir,
  capture,
  check,
}) {
  const { siteGet, deleteToken } = createBananaRouterConsoleClient(
    context.request,
    consoleToken,
  )
  const readTokens = (remainingMs) =>
    readBananarouterTokens(siteGet, remainingMs)

  await ensureNoSavedAccount()
  const dialog = await detectAccount(
    ui,
    extensionId,
    site,
    userId,
    consoleToken,
  )
  await capture("onboarding-detected", dialog)
  check("automatic detection resolves the site type, identity and credential", {
    siteType: "bananarouter",
  })

  return withBananarouterTokenCleanup({
    readTokens,
    deleteToken,
    run: async ({
      baselineIds,
      ownedTokenIds,
      ownedTokenNames,
      pendingTokenNames,
    }) => {
      await withAccount(dialog, async (saved) => {
        const accountId = saved.id
        assert.equal(saved.site_type, "bananarouter")
        assert.equal(String(saved.account_info?.id), userId)
        assert.equal(saved.authType, "access_token")
        assert.equal(saved.checkIn?.automaticExecutionEnabled, false)
        check("account saved through the UI with the console credential", {
          accountId,
        })

        // Refresh: the console's CNY credit appears on the account card. The
        // card preserves the native currency and amount.
        await ui.reload({ waitUntil: "domcontentloaded" })
        await dismissModals(ui)
        const row = ui.getByTestId(
          getAccountManagementListItemTestId(accountId),
        )
        await row.waitFor({ state: "visible", timeout: 30_000 })
        const readAccount = async () =>
          (await getAccounts(serviceWorker)).find(
            (account) => account.id === accountId,
          )
        const displayed = await refreshBananaRouterBalance(ui, row, readAccount)
        await row.screenshot({
          path: path.join(evidenceDir, "account-row.png"),
          animations: "disabled",
        })
        const expected = displayed.toLocaleString("en-US", {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        })
        await expect(row).toContainText(`¥${expected}`, { timeout: 30_000 })
        await capture("account-row-ready", row)
        check("refreshed CNY credit is displayed on the account card", {
          refreshedBalance: displayed,
          displayedCny: expected,
        })

        // Key scope: inventory readback, then the full lifecycle.
        await openKeys(ui, extensionId, accountId)
        await expect(ui.getByTestId(keys.nativeKeyRow)).toHaveCount(
          baselineIds.length,
          { timeout: 60_000 },
        )
        check("key inventory rows match the console token count", {
          count: baselineIds.length,
        })

        const runName = `aah-cdp-${randomUUID()}`
        ownedTokenNames.add(runName)
        ownedTokenNames.add(`${runName}-r`)
        const openCreate = () =>
          openNativeKeyEditor(ui, {
            trigger: ui.getByTestId(
              baselineIds.length
                ? keys.addTokenButton
                : keys.emptyStateAddTokenButton,
            ),
            readyField: NAME_LABEL,
          })
        const cancelled = await openCreate()
        // Cancel path: a dirty draft asks for confirmation, then discards without
        // creating a token.
        const cancelledName = `aah-cancelled-${randomUUID()}`
        ownedTokenNames.add(cancelledName)
        await cancelled.getByLabel(NAME_LABEL).fill(cancelledName)
        await cancelled.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
        await ui
          .getByRole("button", { name: /^(Discard changes|放弃更改)$/ })
          .click({ timeout: 15_000 })
        await expect(cancelled).toBeHidden({ timeout: 15_000 })
        assert.equal(
          (await readTokens()).some((item) => item.name === cancelledName),
          false,
          "cancelling the create dialog must not create a token",
        )
        check("cancelled key draft leaves no provider token behind")

        const editor = await openCreate()
        await editor.getByLabel(NAME_LABEL).fill(runName)
        await editor.getByLabel(GROUP_LABEL).first().click()
        await ui.getByRole("option").first().click()
        await editor.getByLabel(NAME_LABEL).click()
        await capture("key-editor-create", editor)
        pendingTokenNames.add(runName)
        await submitNativeKeyEditor(ui, {
          timeoutMs: 60_000,
          waitForClose: false,
        })

        let createdId
        await expect
          .poll(
            async () => {
              createdId = (await readTokens()).find(
                (item) => item.name === runName,
              )?.id
              return createdId
            },
            { timeout: 30_000 },
          )
          .toBeTruthy()
        ownedTokenIds.add(createdId)
        pendingTokenNames.delete(runName)
        await expect(editor).toBeHidden({ timeout: 60_000 })
        const secretClose = ui.getByTestId(provisioning.oneTimeKeyCloseButton)
        const secretDialog = ui.getByRole("dialog").filter({ has: secretClose })
        await expect(secretDialog).toContainText("reveal it again later")
        await expect(secretDialog).not.toContainText("can only be viewed once")
        await capture("recoverable-key-created", secretDialog)
        check("creation dialog correctly describes the recoverable secret")
        await secretClose.click({ timeout: 30_000 })
        const created = (await readTokens()).find(
          (item) => item.id === createdId,
        )
        assert.match(created.keyPrefix, /^sk-/)
        check("disposable token created through the extension editor", {
          id: createdId,
        })

        const createdRow = ui
          .getByTestId(keys.nativeKeyRow)
          .and(ui.locator(`[data-resource-id="${createdId}"]`))

        // Reopen an existing token and edit only its name.
        await createdRow.getByRole("button", { name: EDIT_KEY_NAME }).click()
        await expect(editor.getByLabel(NAME_LABEL)).toBeEditable({
          timeout: 60_000,
        })
        // The full-form editor has no lifecycle switch; the row actions own it.
        await expect(editor.getByLabel(/^(Enabled|启用)$/)).toHaveCount(0)
        await editor.getByLabel(NAME_LABEL).fill(`${runName}-r`)
        await capture("key-editor-edit", editor)
        await submitNativeKeyEditor(ui, { timeoutMs: 60_000 })
        await expect
          .poll(
            async () =>
              (await readTokens()).find((item) => item.id === createdId)?.name,
            { timeout: 30_000 },
          )
          .toBe(`${runName}-r`)
        const renamed = (await readTokens()).find(
          (item) => item.id === createdId,
        )
        assert.equal(renamed.maxRetries, created.maxRetries)
        assert.equal(renamed.quotaMode, created.quotaMode)
        assert.equal(renamed.quotaLimit, created.quotaLimit)
        check("token renamed through the editor; other fields preserved")

        // The immediate status action refuses to open while the inventory reloads,
        // so wait for the row itself to reflect the rename before clicking.
        await expect(createdRow).toContainText(`${runName}-r`, {
          timeout: 60_000,
        })

        // Both lifecycle directions, each read back from the provider.
        await createdRow
          .getByTestId("key-management-native-disable-button")
          .click()
        await expect
          .poll(
            async () =>
              (await readTokens()).find((item) => item.id === createdId)
                ?.status,
            { timeout: 30_000 },
          )
          .toBe(0)
        await expect(
          createdRow.getByTestId("key-management-native-enable-button"),
        ).toBeVisible({ timeout: 30_000 })
        check("row action disables the token; the enable action replaces it")

        await createdRow
          .getByTestId("key-management-native-enable-button")
          .click()
        await expect
          .poll(
            async () =>
              (await readTokens()).find((item) => item.id === createdId)
                ?.status,
            { timeout: 30_000 },
          )
          .toBe(1)
        await expect(
          createdRow.getByTestId("key-management-native-disable-button"),
        ).toBeVisible({ timeout: 30_000 })
        check("row action re-enables the token")

        // Delete with provider readback and exact inventory restoration.
        await createdRow.getByRole("button", { name: DELETE_KEY_NAME }).click()
        await ui.getByTestId(keys.nativeDeleteConfirmButton).click()
        await expect
          .poll(
            async () =>
              (await readTokens()).some((item) => item.id === createdId),
            { timeout: 30_000 },
          )
          .toBe(false)
        ownedTokenIds.delete(createdId)
        assert.deepEqual(
          (await readTokens())
            .map((item) => item.id)
            .sort((left, right) => left - right),
          baselineIds,
        )
        check(
          "disposable token deleted through the extension UI; inventory restored",
        )

        // Secret reveal: the console stores the plaintext and can reveal it.
        // A token just deleted cannot be revealed, so re-create a disposable one.
        const revealName = `aah-cdp-reveal-${randomUUID()}`
        ownedTokenNames.add(revealName)
        const editor2 = await openNativeKeyEditor(ui, {
          trigger: ui.getByTestId(
            baselineIds.length
              ? keys.addTokenButton
              : keys.emptyStateAddTokenButton,
          ),
          readyField: NAME_LABEL,
        })
        await editor2.getByLabel(NAME_LABEL).fill(revealName)
        await editor2.getByLabel(GROUP_LABEL).first().click()
        await ui.getByRole("option").first().click()
        await editor2.getByLabel(NAME_LABEL).click()
        await editor2.getByLabel(/^Quota mode\*?$/).click()
        await ui
          .getByRole("option", { name: "By stored credit", exact: true })
          .click()
        await editor2
          .getByLabel("Credit cap (CNY)", { exact: true })
          .fill("1.23")
        const advancedSettings = editor2.getByRole("button", {
          name: "Advanced Settings",
          exact: true,
        })
        await expect(advancedSettings).toHaveAttribute("aria-expanded", "false")
        await advancedSettings.click()
        await expect(advancedSettings).toHaveAttribute("aria-expanded", "true")
        await editor2.getByLabel("Max retries", { exact: true }).fill("5")
        await editor2
          .getByLabel(REMARK_LABEL)
          .fill("Live acceptance: finite CNY cap")
        pendingTokenNames.add(revealName)
        await submitNativeKeyEditor(ui, {
          timeoutMs: 60_000,
          waitForClose: false,
        })
        let revealId
        await expect
          .poll(
            async () => {
              revealId = (await readTokens()).find(
                (item) => item.name === revealName,
              )?.id
              return revealId
            },
            { timeout: 30_000 },
          )
          .toBeTruthy()
        ownedTokenIds.add(revealId)
        pendingTokenNames.delete(revealName)
        await expect(editor2).toBeHidden({ timeout: 60_000 })
        await secretClose.click({ timeout: 30_000 })
        const secret = await siteGet(`/api/tokens/${revealId}/secret`)
        assert.ok(
          typeof secret.key === "string" && secret.key.startsWith("sk-"),
          "Unexpected token format",
        )
        const revealRow = ui
          .getByTestId(keys.nativeKeyRow)
          .and(ui.locator(`[data-resource-id="${revealId}"]`))
        await revealRow.getByRole("button", { name: EDIT_KEY_NAME }).click()
        await expect(
          editor2.getByLabel("Credit cap (CNY)", { exact: true }),
        ).toHaveValue("1.23", { timeout: 60_000 })
        await expect(
          editor2.getByLabel("Max retries", { exact: true }),
        ).toHaveValue("5")
        await expect(editor2.getByLabel(REMARK_LABEL)).toHaveValue(
          "Live acceptance: finite CNY cap",
        )
        await capture("finite-credit-reopened", editor2)
        await editor2.getByLabel(/^Quota mode\*?$/).click()
        await ui
          .getByRole("option", { name: "By successful requests", exact: true })
          .click()
        await editor2.getByLabel("Request limit", { exact: true }).fill("7")
        const expiry = editor2.getByRole("button", {
          name: "Expiration Time",
          exact: true,
        })
        const localExpiry = `${format(addDays(new Date(), 2), "yyyy-MM-dd")}T03:04`
        await setNativeKeyEditorDateTime(ui, expiry, localExpiry)
        await editor2.getByLabel(GROUP_LABEL).first().click()
        await ui.getByRole("option").nth(1).click()
        await editor2.getByLabel(NAME_LABEL).click()
        await editor2
          .getByRole("button", { name: /^Move .* down$/ })
          .first()
          .click()
        await submitNativeKeyEditor(ui, { timeoutMs: 60_000 })
        const edited = (await readTokens()).find((item) => item.id === revealId)
        assert.equal(edited.quotaMode, "count")
        assert.equal(edited.quotaLimit, 7)
        assert.equal(edited.quotaAmountLimit, 0)
        const expectedExpiry = new Date(localExpiry).toISOString()
        assert.equal(new Date(edited.expiredAt).toISOString(), expectedExpiry)
        const nativeGroups = (await siteGet("/api/tokens/group-options")).groups
        const bindings = await siteGet(`/api/tokens/${revealId}/groups`)
        assert.deepEqual(
          bindings.map(({ groupId }) => groupId),
          [nativeGroups[1].id, nativeGroups[0].id],
        )
        await revealRow.getByRole("button", { name: EDIT_KEY_NAME }).click()
        await expect(
          editor2.getByLabel("Request limit", { exact: true }),
        ).toHaveValue("7", { timeout: 60_000 })
        await expect(expiry).toContainText(
          new Intl.DateTimeFormat("en", {
            dateStyle: "medium",
            timeStyle: "short",
          }).format(new Date(localExpiry)),
        )
        await capture("count-expiry-route-reopened", editor2)
        await editor2.getByLabel("Request limit", { exact: true }).fill("0")
        await expiry.click()
        await ui
          .getByRole("button", { name: "Never expires", exact: true })
          .click()
        await submitNativeKeyEditor(ui, { timeoutMs: 60_000 })
        const cleared = (await readTokens()).find(
          (item) => item.id === revealId,
        )
        assert.equal(cleared.quotaLimit, 0)
        assert.ok(!cleared.expiredAt)
        check(
          "finite CNY and request caps, expiry, route order and clearing persist through UI",
        )
        await revealRow
          .getByRole("button", { name: "Show Key", exact: true })
          .click()
        await expect
          .poll(
            async () =>
              (
                await revealRow
                  .getByTestId(keys.keyResourceSecretDisplay)
                  .innerText()
              ).includes(secret.key),
            { timeout: 60_000, message: "Recovered key matches native secret" },
          )
          .toBe(true)
        await revealRow
          .getByRole("button", { name: "Hide Key", exact: true })
          .click()
        await expect
          .poll(
            async () =>
              (
                await revealRow
                  .getByTestId(keys.keyResourceSecretDisplay)
                  .innerText()
              ).includes(secret.key),
            { message: "Recovered key is hidden" },
          )
          .toBe(false)
        check("extension shows and hides the recoverable token secret", {
          id: revealId,
        })

        await capture("recoverable-key-hidden", revealRow)

        // Model catalogue and its CNY prices.
        await ui.goto(
          `chrome-extension://${extensionId}/options.html?accountId=${encodeURIComponent(accountId)}#models`,
          { waitUntil: "domcontentloaded" },
        )
        await dismissModals(ui)
        const catalog = await readModelCatalog({
          page: ui,
          accountId,
          timeoutMs: 60_000,
        })
        await capture("model-catalog", ui)
        check("model catalog loaded", { renderedModels: catalog.names.length })
        const groups = (await siteGet("/api/tokens/group-options")).groups
        const selected = groups.find((group) => group.code === "gpt-image-2-3")
        assert.ok(
          selected?.pricePerCall > 0,
          "Expected native image group price",
        )
        await ui
          .getByRole("textbox", { name: "Search Models", exact: true })
          .fill("gpt-image-2")
        const display = ui.getByTestId("model-list-display")
        await expect(display).toContainText("gpt-image-2")
        await ui.getByRole("combobox").filter({ hasText: "All Groups" }).click()
        const option = ui.locator('[role="option"][data-value="gpt-image-2-3"]')
        await option.click()
        await expect(option).toHaveAttribute("data-checked", "true")
        await ui.keyboard.press("Escape")
        await expect(display).toContainText(
          (selected.pricePerCall / 7.2).toFixed(4),
          { timeout: 30_000 },
        )
        await capture("selected-group-price", ui)
        check("selected native group displays its own price", {
          group: selected.code,
          cnyPerCall: selected.pricePerCall,
        })

        // A mixed-shape model must use the chosen offer for billing filters in
        // All Accounts, including the separately expanded group offers.
        const mixedGroups = groups.filter(
          (group) => group.modelCode === "gpt-image-1.5",
        )
        const tokenGroups = mixedGroups.filter(
          (group) => group.pricingShape === "token",
        )
        const callGroups = mixedGroups.filter(
          (group) => group.pricingShape === "fixed_call",
        )
        assert.ok(
          tokenGroups.length && callGroups.length,
          "Expected native mixed-shape groups",
        )
        await ui.getByTestId("model-list-source-selector").click()
        await ui
          .getByRole("option", { name: "All accounts", exact: true })
          .click()
        await ui
          .getByRole("textbox", { name: "Search Models", exact: true })
          .fill("gpt-image-1.5")
        const mixedRows = display.getByRole("heading", {
          name: "gpt-image-1.5",
          exact: true,
        })
        await expect(mixedRows).toHaveCount(1, { timeout: 60_000 })
        await display
          .getByRole("combobox", { name: "Model group", exact: true })
          .click()
        await ui
          .locator(`[role="option"][data-value="group:${tokenGroups[0].code}"]`)
          .click()
        const billing = ui.getByRole("combobox").filter({
          hasText: /^(All Billing Modes|Token-based billing|Per-call billing)$/,
        })
        await billing.click()
        await ui
          .getByRole("option", { name: "Token-based billing", exact: true })
          .click()
        await expect(mixedRows).toHaveCount(1)
        await expect(display).toContainText(
          `$${(tokenGroups[0].priceInputTokens / 7.2).toFixed(2)}/M`,
        )
        await capture("all-accounts-token-override", ui)
        await billing.click()
        await ui
          .getByRole("option", { name: "Per-call billing", exact: true })
          .click()
        await expect(mixedRows).toHaveCount(0)
        await ui
          .getByRole("switch", { name: "Expand account groups", exact: true })
          .click()
        await expect(mixedRows).toHaveCount(callGroups.length)
        await capture("all-accounts-expanded-call", ui)
        await billing.click()
        await ui
          .getByRole("option", { name: "Token-based billing", exact: true })
          .click()
        await expect(mixedRows).toHaveCount(tokenGroups.length)
        await capture("all-accounts-expanded-token", ui)
        check(
          "billing filters honor all-account group overrides and expanded native offers",
          {
            callGroups: callGroups.length,
            tokenGroups: tokenGroups.length,
          },
        )

        const suffix = JSON.stringify([
          "gpt-image-1.5",
          tokenGroups[0].code,
        ]).slice(1)
        const route = display.locator(
          `[data-model-row-key$=${JSON.stringify(suffix)}]`,
        )
        await route.getByTestId("model-list-model-key-dialog-button").click()
        const compatibleEditor = await openNativeKeyEditor(ui, {
          trigger: ui.getByTestId("model-list-create-custom-key-button"),
          readyField: NAME_LABEL,
          timeoutMs: 60_000,
        })
        const compatibleName = `aah-cdp-compatible-${randomUUID()}`
        ownedTokenNames.add(compatibleName)
        await compatibleEditor.getByLabel(NAME_LABEL).fill(compatibleName)
        await compatibleEditor.getByLabel(GROUP_LABEL).first().click()
        const compatibleOptions = ui.getByRole("option")
        await expect(compatibleOptions).toHaveCount(1)
        await expect(compatibleOptions.first()).toHaveAttribute(
          "aria-selected",
          "true",
        )
        await expect(compatibleOptions.first()).toHaveAccessibleName(
          `${tokenGroups[0].modelDisplayName || tokenGroups[0].modelCode} ${tokenGroups[0].name || tokenGroups[0].code}`,
        )
        await ui.keyboard.press("Escape")
        await capture("compatible-key-prefilled", compatibleEditor)
        pendingTokenNames.add(compatibleName)
        await submitNativeKeyEditor(ui, {
          timeoutMs: 60_000,
          waitForClose: false,
        })
        let compatibleId
        await expect
          .poll(
            async () => {
              compatibleId = (await readTokens()).find(
                (token) => token.name === compatibleName,
              )?.id
              return compatibleId
            },
            { timeout: 30_000 },
          )
          .toBeTruthy()
        ownedTokenIds.add(compatibleId)
        pendingTokenNames.delete(compatibleName)
        await expect(compatibleEditor).toBeHidden({ timeout: 60_000 })
        const compatibleBindings = await siteGet(
          `/api/tokens/${compatibleId}/groups`,
        )
        assert.deepEqual(
          compatibleBindings.map(({ groupId }) => groupId),
          [tokenGroups[0].id],
        )
        check(
          "model-compatible key preselects and persists only the selected native route",
        )

        await ui.goto(
          `chrome-extension://${extensionId}/options.html?accountId=${encodeURIComponent(accountId)}#models`,
          { waitUntil: "domcontentloaded" },
        )
        await dismissModals(ui)
        await ui.getByTestId("model-list-source-selector").click()
        await ui
          .getByRole("option", { name: "All accounts", exact: true })
          .click()
        await billing.click()
        await ui
          .getByRole("option", { name: "All Billing Modes", exact: true })
          .click()
        const expand = ui.getByRole("switch", {
          name: "Expand account groups",
          exact: true,
        })
        if (await expand.isChecked()) await expand.click()
        await ui
          .getByRole("textbox", { name: "Search Models", exact: true })
          .fill("gpt-image-2.6-flare")
        const unpricedCard = display.locator('[data-slot="card"]').filter({
          has: ui.getByRole("heading", {
            name: "gpt-image-2.6-flare",
            exact: true,
          }),
        })
        await expect(unpricedCard).toHaveCount(1)
        await unpricedCard
          .getByRole("combobox", { name: "Model group", exact: true })
          .click()
        await ui
          .locator('[role="option"][data-value="group:gpt-image-2-6-flare-3"]')
          .click()
        await billing.click()
        await ui
          .getByRole("option", { name: "Token-based billing", exact: true })
          .click()
        await expect(
          display.getByRole("heading", {
            name: "gpt-image-2.6-flare",
            exact: true,
          }),
        ).toHaveCount(1)
        await expect(unpricedCard).toContainText("Token-based billing")
        await expect(unpricedCard).not.toContainText(/\$\s*\d/)
        await capture("unpriced-token-group", ui)
        check(
          "unmapped native token group retains billing classification without fabricated prices",
        )
      })
    },
  })
}
