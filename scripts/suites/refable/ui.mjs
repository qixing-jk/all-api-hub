import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import { expect } from "@playwright/test"

import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "../../../src/features/TokenProvisioning/testIds.ts"
import {
  REFABLE_ENDPOINTS,
  REFABLE_KEY_STATUSES,
} from "../../../src/services/apiService/refable/constants.ts"
import { withTemporaryAccount } from "../../cdp/sandbox.mjs"
import {
  createUiCapture,
  dismissModals,
  openExtensionPage,
} from "../../cdp/ui-driver.mjs"
import { readModelCatalog } from "../../flows/model-catalog.mjs"
import {
  openNativeKeyEditor,
  submitNativeKeyEditor,
} from "../../flows/native-key-editor.mjs"
import { throwRefableErrors, withRefableCleanup } from "./cleanup.mjs"
import {
  readRefableKeys,
  refableConsoleRequest,
  withDisposableRefableKey,
} from "./keys.mjs"
import { REFABLE_SITE_ORIGIN } from "./session.mjs"

/**
 * Refable live UI suites.
 *
 * Refable's only console credential is the ambient HttpOnly refresh cookie, so
 * the extension mints one short-lived access token per operation. Each suite
 * therefore runs against the signed-in console the profile already holds, and
 * saves a sandbox account through the shared fixture helper so the operator's
 * saved accounts are never touched.
 *
 * The key suite mutates only a run-owned disposable key and asserts the
 * pre-existing ids remain and the run-owned id is absent after cleanup.
 */

/** Fixture account body for suites that only need a saved Refable account. */
const accountFixture = (identity) => ({
  site_type: "refable",
  site_name: "Refable validation",
  site_url: REFABLE_SITE_ORIGIN,
  authType: "cookie",
  account_info: {
    id: String(identity),
    username: "refable validation",
    access_token: "",
    quota: 0,
    today_prompt_tokens: 0,
    today_completion_tokens: 0,
    today_quota_consumption: 0,
    today_requests_count: 0,
    today_income: 0,
  },
})

const keyPageUrl = (extensionId, accountId) =>
  `chrome-extension://${extensionId}/options.html?accountId=${encodeURIComponent(accountId)}#keys`

/**
 * Read-only suite: account card, balance refresh, invite copy, model catalog.
 */
export async function runRefableReadOnlyUi({
  context,
  extensionId,
  serviceWorker,
  identity,
  evidenceDir,
}) {
  const screenshots = []
  await fs.mkdir(evidenceDir, { recursive: true })
  await withRefableTemporaryAccount(
    serviceWorker,
    accountFixture(identity),
    async (account) => {
      const page = await openExtensionPage({
        context,
        extensionId,
        route: "options.html#account",
        language: "en",
        viewport: { width: 1440, height: 1000 },
      })
      await withRefableCleanup(
        async () => {
          await dismissModals(page)
          const capture = createUiCapture({
            page,
            directory: evidenceDir,
            screenshots,
          })
          const row = page.getByTestId(
            getAccountManagementListItemTestId(account.id),
          )
          await row.waitFor({ state: "visible", timeout: 30000 })

          // A refresh mints its own access token from the ambient session cookie.
          await row.getByTitle(/Click to refresh balance|点击刷新余额/).click()
          await row
            .getByRole("button", {
              name: /Allowance details|额度明细/,
              exact: true,
            })
            .waitFor({ state: "visible", timeout: 45000 })
          await capture("account-row", row)

          await copyInviteLink(page, row, capture)
          await readModelCatalogWithCapture(page, extensionId, account, capture)
        },
        () => page.close(),
      )
    },
  )
  return { ok: true, screenshots }
}

/**
 * Mutating suite: the native key lifecycle on one run-owned disposable key.
 */
export async function runRefableKeyLifecycle({
  context,
  extensionId,
  serviceWorker,
  identity,
  evidenceDir,
  groupId,
}) {
  const screenshots = []
  const createdName = `aah-cdp-${randomUUID()}`
  const renamedName = `${createdName}-renamed`
  await fs.mkdir(evidenceDir, { recursive: true })
  await withRefableTemporaryAccount(
    serviceWorker,
    accountFixture(identity),
    async (account) => {
      const page = await openExtensionPage({
        context,
        extensionId,
        route: "options.html#account",
        language: "en",
        viewport: { width: 1440, height: 1000 },
      })
      let consolePage
      await withRefableCleanup(
        async () => {
          consolePage = await context.newPage()
          await consolePage.goto(`${REFABLE_SITE_ORIGIN}/user`, {
            waitUntil: "domcontentloaded",
            timeout: 30000,
          })
          const request = refableConsoleRequest(consolePage, identity)
          const readKeys = () => readRefableKeys(request)
          const options = await request(REFABLE_ENDPOINTS.KeyOptions)
          const group = groupId
            ? options.groups.find(
                (entry) => String(entry.id) === String(groupId),
              )
            : options.groups[0]
          assert.ok(group, "A selectable Refable billing group is required")
          await dismissModals(page)
          const capture = createUiCapture({
            page,
            directory: evidenceDir,
            screenshots,
          })
          await page.goto(keyPageUrl(extensionId, account.id), {
            waitUntil: "domcontentloaded",
            timeout: 90000,
          })
          await dismissModals(page)

          // Empty inventories are valid; the ordinary create action establishes
          // readiness without waiting for a pre-existing key.
          await page
            .getByTestId(keys.addTokenButton)
            .waitFor({ state: "visible", timeout: 45000 })
          await capture("native-keys-list")
          await withDisposableRefableKey(
            {
              name: createdName,
              renamedName,
              readKeys,
              deleteKey: (id) =>
                request(`${REFABLE_ENDPOINTS.Keys}/${id}`, "DELETE"),
            },
            async ({ markCreateAttempted, readCreated }) => {
              await createDisposableKey(page, {
                capture,
                name: createdName,
                group,
                markCreateAttempted,
              })
              const created = await readCreated()
              assert.equal(
                created.group_id,
                group.id,
                "selected group must persist",
              )
              const row = page.locator(
                `[data-testid="${keys.nativeKeyRow}"][data-resource-id="${created.id}"]`,
              )
              const readKey = async () => {
                const key = (await readKeys()).find(
                  (key) => key.id === created.id,
                )
                assert.ok(key, `Refable key ${created.id} disappeared`)
                return key
              }
              await renameDisposableKey(page, {
                capture,
                row,
                name: renamedName,
                readKey,
              })
              await toggleKeyStatus(page, { capture, row, readKey })
              await deleteDisposableKey(page, { row })
              assert.ok(
                !(await readKeys()).some((key) => key.id === created.id),
                "UI deletion must remove the disposable key",
              )
            },
          )
          await capture("native-keys-restored")
        },
        () => page.close(),
        () => consolePage?.close(),
      )
    },
  )
  return { ok: true, screenshots }
}

/** Preserve execution failure if temporary-account restoration also fails. */
async function withRefableTemporaryAccount(worker, fixture, work) {
  const errors = []
  let result
  try {
    await withTemporaryAccount(worker, fixture, async (account) => {
      try {
        result = await work(account)
      } catch (error) {
        errors.push(error)
      }
    })
  } catch (error) {
    errors.push(error)
  }
  throwRefableErrors(errors)
  return result
}

/** Create one key through the native editor and read back its one-time secret. */
async function createDisposableKey(
  page,
  { capture, name, group, markCreateAttempted },
) {
  const editor = await openNativeKeyEditor(page, {
    trigger: page.getByTestId(keys.addTokenButton),
    readyField: page.locator("#resource-editor-name"),
  })
  await editor.locator("#resource-editor-name").fill(name)
  await editor.locator("#resource-editor-groupId").click()
  await page
    .getByRole("option")
    .filter({ has: page.getByText(group.name, { exact: true }) })
    .click()
  await capture("native-key-create-editor", editor)
  markCreateAttempted()
  await submitNativeKeyEditor(page, { waitForClose: false })

  // The create response is the only copy of the plaintext secret, so the
  // adapter must surface it for explicit acknowledgement.
  const secretDialog = page
    .getByRole("dialog")
    .filter({ has: page.getByTestId(provisioning.oneTimeKeyInput) })
  await secretDialog.waitFor({ state: "visible", timeout: 45000 })
  const secretInput = secretDialog.getByTestId(provisioning.oneTimeKeyInput)
  const secret = await secretInput.inputValue()
  assert.match(secret.trim(), /^sk-/, "creation must expose its sk- secret")
  await capture("native-key-secret", secretDialog, { mask: [secretInput] })
  await page.getByTestId(provisioning.oneTimeKeyCloseButton).click()
  const discard = page.getByTestId(provisioning.oneTimeKeyConfirmCloseButton)
  if (await discard.isVisible().catch(() => false)) await discard.click()

  const row = page.getByTestId(keys.nativeKeyRow).filter({ hasText: name })
  await row.waitFor({ state: "visible", timeout: 90000 })
  await capture("native-key-created", row)
}

/**
 * Rename and reopen: the console treats `PUT` as a partial update, so fields the
 * editor did not change must survive the write.
 */
async function renameDisposableKey(page, { capture, row, name, readKey }) {
  const before = await readKey()
  const nameField = page.locator("#resource-editor-name")
  await row.getByRole("button", { name: /edit/i }).click()
  await nameField.waitFor({ state: "visible", timeout: 45000 })
  await nameField.fill(name)
  await capture("native-key-edit-editor")
  await submitNativeKeyEditor(page)

  await expect(row).toContainText(name)
  const after = await readKey()
  assert.equal(after.name, name, "rename must persist upstream")
  for (const field of [
    "group_id",
    "quota_limit",
    "models",
    "rpm_limit",
    "concurrency_limit",
    "ip_whitelist",
    "expires_at",
  ])
    assert.deepEqual(
      after[field],
      before[field],
      `untouched ${field} must survive rename`,
    )
  await row.getByRole("button", { name: /edit/i }).click()
  await nameField.waitFor({ state: "visible", timeout: 45000 })
  assert.equal(await nameField.inputValue(), name, "rename must persist")
  await capture("native-key-reopened")
  await page.keyboard.press("Escape")
  await nameField.waitFor({ state: "hidden", timeout: 30000 })
}

/** Disable then re-enable, both directions of the reversible lifecycle action. */
async function toggleKeyStatus(page, { capture, row, readKey }) {
  for (const [enabled, status, checkpoint] of [
    [false, REFABLE_KEY_STATUSES.Disabled, "native-key-disabled"],
    [true, REFABLE_KEY_STATUSES.Active, "native-key-reenabled"],
  ]) {
    const editor = await openNativeKeyEditor(page, {
      trigger: row.getByRole("button", { name: /edit/i }),
      readyField: page.locator("#resource-editor-enabled"),
    })
    const toggle = editor.locator("#resource-editor-enabled")
    await expect(toggle).toHaveAttribute("aria-checked", String(!enabled))
    await toggle.click()
    await expect(toggle).toHaveAttribute("aria-checked", String(enabled))
    await submitNativeKeyEditor(page)
    assert.equal(
      (await readKey()).status,
      status,
      "key status must persist upstream",
    )
    await capture(checkpoint, row)
  }
}

/** Delete and confirm the credential warning when the card shows one. */
async function deleteDisposableKey(page, { row }) {
  await row.getByRole("button", { name: /delete/i }).click()
  const acknowledge = page.getByTestId(keys.nativeDeleteCredentialAcknowledge)
  if (await acknowledge.isVisible().catch(() => false))
    await acknowledge.click()
  await page.getByTestId(keys.nativeDeleteConfirmButton).click()
  await row.waitFor({ state: "detached", timeout: 90000 }).catch(async () => {
    // A stale detached row check must not hide a failed delete.
    const stillListed = await row.count()
    assert.equal(stillListed, 0, "the disposable key must be gone after delete")
  })
}

/** Copy the account invite link and verify it is the console's own share URL. */
async function copyInviteLink(page, row, capture) {
  await row.getByTestId(accounts.rowMoreActionsButton).click()
  // The copy action lives under the row's Share submenu.
  const share = page.getByRole("menuitem", { name: /^(Share|分享)$/ })
  await share.first().hover()
  const copy = page.getByTestId(accounts.rowCopyInviteLinkMenuItem)
  await copy.waitFor({ state: "visible", timeout: 15000 })
  // The copy workflow falls back to a manual dialog only when the clipboard
  // cannot be written. Ignore stale clipboard contents and prior toast results.
  const manualDialog = page.getByTestId(accounts.inviteLinkManualCopyDialog)
  const success = page.getByText(
    /^(Invite link copied to clipboard|邀请链接已复制到剪贴板)$/,
  )
  await manualDialog.waitFor({ state: "hidden", timeout: 15000 })
  await success.waitFor({ state: "hidden", timeout: 15000 })
  const responsePromise = page
    .waitForResponse(
      (response) =>
        response.url() ===
          `${REFABLE_SITE_ORIGIN}${REFABLE_ENDPOINTS.Invite}` &&
        response.request().method() === "GET",
      { timeout: 30000 },
    )
    .catch((error) => error)
  await copy.click()
  const response = await responsePromise
  if (response instanceof Error) throw response
  const body = await response.json()
  assert.equal(
    response.status(),
    200,
    "the current invite request must succeed",
  )
  assert.equal(body.code, 1, "the current invite request must succeed")
  const expectedUrl = body.data?.invite_url
  assert.equal(
    typeof expectedUrl,
    "string",
    "the current invite URL must be available",
  )
  assert.ok(expectedUrl.startsWith(`${REFABLE_SITE_ORIGIN}/signup?ref=`))
  await expect
    .poll(
      async () =>
        (await manualDialog.isVisible().catch(() => false)) ||
        (await success.isVisible()),
      { timeout: 30000 },
    )
    .toBeTruthy()
  const value = (await manualDialog.isVisible().catch(() => false))
    ? await page.getByTestId(accounts.inviteLinkManualCopyTextarea).inputValue()
    : await readClipboard(page)
  assert.equal(
    value,
    expectedUrl,
    "the copied link must match this account's completed invite request",
  )
  await capture("invite-link")
}

/** Read the clipboard text, tolerating a denied read permission. */
async function readClipboard(page) {
  return await page
    .evaluate(() => navigator.clipboard.readText())
    .catch(() => "")
}

/** Render the account model catalog and require its published prices. */
async function readModelCatalogWithCapture(
  page,
  extensionId,
  account,
  capture,
) {
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=${encodeURIComponent(account.id)}#models`,
    { waitUntil: "domcontentloaded", timeout: 90000 },
  )
  await dismissModals(page)
  await readModelCatalog({
    page,
    accountId: account.id,
    timeoutMs: 45000,
    requirePrices: true,
  })
  await capture("model-catalog")
}
