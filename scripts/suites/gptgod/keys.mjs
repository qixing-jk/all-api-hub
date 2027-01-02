import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "../../../src/features/KeyManagement/testIds.ts"
import { TOKEN_PROVISIONING_TEST_IDS as secretIds } from "../../../src/features/TokenProvisioning/testIds.ts"
import {
  createUiCapture,
  dismissModals,
  navigateExtensionPage,
  openExtensionPage,
} from "../../cdp/ui-driver.mjs"
import {
  clearNativeKeyMultiSelect,
  selectNativeKeyMultiSelectValues,
  submitNativeKeyEditor,
  waitForNativeKeyEditor,
} from "../../flows/native-key-editor.mjs"
import { ensureCookiePermission } from "./permissions.mjs"
import {
  assertGptGodIdentity,
  getGptGodTestConsoleOrigin,
  withGptGodOwnedKeys,
  withGptGodTestAccount,
} from "./resources.mjs"

const origin = () => getGptGodTestConsoleOrigin()

/**
 * Live native-key acceptance for GPT-GOD.
 *
 * Every mutation is driven through the extension's own key inventory and native
 * editor against the real console; assertions then read the console back
 * directly, so a UI acknowledgement alone cannot pass. The inventory is read
 * again at the end to prove the run removed its own resources.
 *
 * Coverage (one disposable key unless stated otherwise):
 *   create (defaults) → one-time secret → metadata-only inventory → rename + credit
 *   budget + model allow-list + IP allow-list + admin permission → readback,
 *   including untouched fields → zero budget → clear restrictions + unlimited
 *   budget → group change when available → delete → console inventory restored.
 *
 * The deployment gates a *second* key behind a ≥100k credit balance, so the
 * rejection envelope is asserted live when the account cannot mint another.
 * Validation rejects the same class of bad input client-side (no request).
 */

const READY_FIELD = /^Token Name/
const KEY_NAME_PREFIX = "AAH GPT-GOD key"
const FORBIDDEN_IP = "not-an-ip"
class IncompleteKeyInventoryError extends Error {}

const keyApi = async (context, endpoint, body, method = "POST") => {
  const response = await context.request.fetch(`${origin()}${endpoint}`, {
    method,
    data: JSON.stringify(body),
    headers: { "content-type": "application/json" },
    timeout: 30_000,
  })
  const text = await response.text()
  let parsed
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  return { status: response.status(), body: parsed }
}

/** The console's own inventory, independent of the extension's projection. */
async function readConsoleKeys(context) {
  const result = await keyApi(context, "/api/user/api/list", {
    current: 0,
    pageSize: 50,
  })
  assert.equal(result.status, 200, "Console key list is unavailable")
  assert.equal(result.body?.code, 0, "Console key list failed its envelope")
  const rows = result.body.data?.rows ?? []
  if (Number(result.body.data?.total) > rows.length)
    throw new IncompleteKeyInventoryError(
      "The console inventory extends beyond the verified first page",
    )
  return rows
}

const findConsoleKey = async (context, id) =>
  (await readConsoleKeys(context)).find((key) => key.id === id)

async function readConsoleIdentity(context) {
  const result = await keyApi(
    context,
    "/api/user/info?lite=1",
    undefined,
    "GET",
  )
  assert.equal(result.status, 200, "Console identity is unavailable")
  assert.equal(result.body?.code, 0, "Console identity failed its envelope")
  return result.body.data
}

/**
 * Two real model ids from the account's own catalogue. Hard-coded ids drift:
 * this deployment serves `claude-opus-5` but not `claude-sonnet-5`, and a
 * missing option would look like an editor defect rather than a stale fixture.
 */
async function readConsoleModelIds(context) {
  const response = await context.request.fetch(`${origin()}/api/user/models`, {
    timeout: 30_000,
  })
  const body = await response.json()
  assert.equal(body?.code, 0, "Console model catalogue failed its envelope")
  const ids = (body.data ?? [])
    .map((entry) => entry?.model)
    .filter((id) => typeof id === "string" && id.trim())
  return [...new Set(ids)]
}

/** Open the account's key workspace and wait for the canonicalized route. */
async function openKeyPage({ page, extensionId, accountId }) {
  await navigateExtensionPage(
    page,
    `chrome-extension://${extensionId}/options.html#keys?accountId=${encodeURIComponent(accountId)}`,
  )
  await dismissModals(page)
  await expect
    .poll(() => new URL(page.url()).searchParams.has("workspace"), {
      timeout: 60_000,
    })
    .toBe(true)
}

const keyRow = (page, id) =>
  page
    .getByTestId(keys.nativeKeyRow)
    .and(page.locator(`[data-resource-id="${id}"]`))

/**
 * Wait for the inventory to stop reloading. `#keys` canonicalizes its route and
 * starts one further reload; opening the editor mid-reload loses the write.
 */
async function waitForInventorySettled(context) {
  let lastRequestAt = Date.now()
  const observe = (request) => {
    if (request.url().startsWith(`${origin()}/api/`)) lastRequestAt = Date.now()
  }
  context.on("request", observe)
  try {
    await expect
      .poll(() => Date.now() - lastRequestAt >= 2500, {
        timeout: 90_000,
        intervals: [250],
      })
      .toBe(true)
  } finally {
    context.off("request", observe)
  }
}

async function createKeyThroughUi({
  page,
  name,
  capture,
  owned,
  markCreateAttempt,
}) {
  const before = await readConsoleKeys(page.context())
  const addButton = page.getByTestId(
    before.length ? keys.addTokenButton : keys.emptyStateAddTokenButton,
  )
  await addButton.click()
  const editor = await waitForNativeKeyEditor(page, { readyField: READY_FIELD })
  await editor.getByLabel(READY_FIELD).fill(name)
  // The console's own create defaults: unlimited budget, no restrictions.
  await expect(
    editor.getByLabel("Unlimited Quota", { exact: true }),
  ).toBeChecked()
  await expect(editor.getByLabel("IP Limits")).toHaveValue("")
  await capture("01-create-editor", editor)
  markCreateAttempt()
  const [response] = await Promise.all([
    page.context().waitForEvent("response", {
      predicate: (r) =>
        r.url() === `${origin()}/api/user/api/create` &&
        r.request().method() === "POST",
      timeout: 30_000,
    }),
    submitNativeKeyEditor(page, { waitForClose: false }),
  ])
  const created = await response.json()
  assert.equal(created.code, 0, "Create was rejected")
  const createdId = created.data?.id
  if (
    typeof createdId === "number" &&
    Number.isSafeInteger(createdId) &&
    createdId > 0
  )
    owned.add(createdId)
  const secret = page.getByTestId(secretIds.oneTimeKeyInput)
  assert.ok(
    typeof created.data.secret === "string" && created.data.secret.trim(),
  )
  // A failed matcher must never print either the expected or rendered secret.
  await expect
    .poll(async () => (await secret.inputValue()) === created.data.secret, {
      message: "One-time secret must match the create response",
      timeout: 30_000,
    })
    .toBe(true)
  await capture("01b-created-secret", page.getByRole("dialog").last())
  await page.getByTestId(secretIds.oneTimeKeyCloseButton).click()
  const confirm = page.getByTestId(secretIds.oneTimeKeyConfirmCloseButton)
  if (await confirm.isVisible()) await confirm.click()
  await secret.waitFor({ state: "hidden" })
  // `expect.poll` resolves to void; poll a boxed value so the created row is
  // the authoritative console record, not a UI acknowledgement.
  const box = { key: undefined }
  await expect
    .poll(
      async () => {
        box.key = (await readConsoleKeys(page.context())).find(
          (key) => key.title === name,
        )
        return box.key !== undefined
      },
      { timeout: 60_000 },
    )
    .toBe(true)
  const key = box.key
  assert.ok(key, "The console never showed the created key")
  owned.add(key.id)
  assert.equal(key.tokens, null, "Console default budget is unlimited")
  assert.equal(key.models, "", "Console default model list is unrestricted")
  assert.equal(key.ip_whitelist, "", "Console default IP list is unrestricted")
  assert.equal(key.is_admin, 0, "Console default permission is a regular key")
  if (createdId !== undefined && createdId !== null)
    assert.equal(
      key.id,
      createdId,
      "Create and inventory identities must match",
    )
  assert.ok(!key.secret, "Inventory must not expose the one-time plaintext")
  assert.equal(
    typeof key.secret_hint,
    "string",
    "Inventory must provide a safe key hint",
  )
  return key
}

async function editKeyThroughUi({ page, id, apply, capture, label }) {
  const row = keyRow(page, id)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await row.getByRole("button", { name: /^edit key$/i }).click()
  const editor = await waitForNativeKeyEditor(page, { readyField: READY_FIELD })
  await apply(editor)
  await capture(label, editor)
  // Submit includes fresh detail, identity verification, write and readback.
  // Keep one dispatch while allowing the bounded requests to finish.
  await submitNativeKeyEditor(page, { timeoutMs: 90_000 })
}

const setRestrictedBudget = async (editor, credits) => {
  const unlimited = editor.getByLabel("Unlimited Quota", { exact: true })
  if (await unlimited.isChecked()) await unlimited.click()
  await editor.getByLabel("Remaining credits").fill(String(credits))
}

/** Assign explicit model ids through the editor's own option picker. */
const setModels = (editor, values) =>
  selectNativeKeyMultiSelectValues(editor, {
    field: "Available Models",
    values,
  })

/** Exercise the upstream balance gate through a real create submission. */
async function assertSecondKeyRejected({
  page,
  name,
  markCreateAttempt,
  capture,
}) {
  const rejectedName = `${name} second`
  const before = await readConsoleKeys(page.context())
  await page.getByTestId(keys.addTokenButton).click()
  const editor = await waitForNativeKeyEditor(page, { readyField: READY_FIELD })
  await editor.getByLabel(READY_FIELD).fill(rejectedName)
  markCreateAttempt(rejectedName)
  const [response] = await Promise.all([
    page.context().waitForEvent("response", {
      predicate: (r) =>
        r.url() === `${origin()}/api/user/api/create` &&
        r.request().method() === "POST",
      timeout: 30_000,
    }),
    submitNativeKeyEditor(page, { waitForClose: false }),
  ])
  const body = await response.json()
  assert.ok(
    typeof body.code === "number" && body.code !== 0,
    "A low-balance second create must be rejected by the server",
  )
  assert.match(
    String(body.message ?? body.msg ?? ""),
    /100[,.]?000|10万|余额|balance/i,
    "The rejection must describe the balance gate",
  )
  await expect(editor).toBeVisible()
  assert.deepEqual(
    (await readConsoleKeys(page.context())).map((key) => key.id).sort(),
    before.map((key) => key.id).sort(),
    "A rejected create must preserve the inventory",
  )
  await capture("08-second-key-rejected", editor)
  // Leaving the editor by navigation avoids accidentally replaying the write.
  await page.reload({ waitUntil: "domcontentloaded" })
}

export async function runGptGodKeyLifecycle(options) {
  if (!options.mutate)
    return { skipped: true, reason: "explicit_mutation_mode_required" }
  const identity = await readConsoleIdentity(options.context)
  assert.equal(
    typeof identity?.uid,
    "number",
    "No authenticated console session; authorize one before running this suite",
  )
  assertGptGodIdentity(identity.uid, options.expectedUserId)
  assert.ok(
    typeof identity.tokens === "number" && Number.isFinite(identity.tokens),
    "Console credit balance is unavailable",
  )
  let startedWith
  try {
    startedWith = await readConsoleKeys(options.context)
  } catch (error) {
    if (error instanceof IncompleteKeyInventoryError)
      return {
        skipped: true,
        reason: "complete_key_inventory_required_before_mutation",
      }
    throw error
  }
  const groupsResponse = await keyApi(
    options.context,
    "/api/user/groups",
    undefined,
    "GET",
  )
  assert.equal(groupsResponse.body?.code, 0, "Console group catalogue failed")
  const groups = groupsResponse.body.data
  assert.ok(Array.isArray(groups), "Console group catalogue must be a list")
  const needsFirstKey = startedWith.length > 0 && identity.tokens < 100000
  const defaultGroup =
    groups.find((group) => group.is_default === 1) ?? groups[0]
  const scopedModels = Array.isArray(defaultGroup?.models)
    ? defaultGroup.models
    : []
  const availableModels = needsFirstKey
    ? []
    : scopedModels.includes("*")
      ? await readConsoleModelIds(options.context)
      : scopedModels
  const modelIds = [
    ...new Set(
      availableModels.filter((id) => typeof id === "string" && id.trim()),
    ),
  ].slice(0, 2)
  if (!needsFirstKey && modelIds.length < 2)
    return {
      skipped: true,
      reason: "lifecycle_requires_two_models_in_default_group",
    }
  await fs.mkdir(options.evidenceDir, { recursive: true })
  const page = await openExtensionPage({
    context: options.context,
    extensionId: options.extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  const name = `${KEY_NAME_PREFIX} ${randomUUID().slice(0, 8)}`
  const renamed = `${name} edited`
  const result = {
    mode: "live-native-key-lifecycle",
    evidenceClass: "live_ui_with_console_readback",
    capturedAt: new Date().toISOString(),
    created: false,
    edited: false,
    zeroBudget: false,
    groupChange: "not-reached",
    restrictionsCleared: false,
    validationRejected: false,
    secondKeyGate: "not-reached",
    deleted: false,
    cleanup: false,
    requests: [],
  }
  const pendingRequests = new Map()
  const observeRequest = (request) => {
    if (request.url().startsWith(`${origin()}/api/`)) {
      const entry = {
        method: request.method(),
        path: new URL(request.url()).pathname,
        startedAt: new Date().toISOString(),
      }
      pendingRequests.set(request, entry)
      result.requests.push(entry)
    }
  }
  const observeResponse = (response) => {
    const entry = pendingRequests.get(response.request())
    if (entry) {
      entry.status = response.status()
      entry.finishedAt = new Date().toISOString()
    }
  }
  const observeFailure = (request) => {
    const entry = pendingRequests.get(request)
    if (entry) {
      entry.failed = true
      entry.finishedAt = new Date().toISOString()
    }
  }
  return runScenarioWithCleanup({
    run: async () => {
      try {
        return await runScenario()
      } catch (error) {
        result.failure = String(error?.stack || error)
        await page
          .screenshot({
            path: path.join(options.evidenceDir, "failure.png"),
            animations: "disabled",
            mask: [page.getByTestId(secretIds.oneTimeKeyInput)],
          })
          .catch(() => {})
        throw error
      }
    },
    finalizers: [
      async () => options.context.off("request", observeRequest),
      async () => options.context.off("response", observeResponse),
      async () => options.context.off("requestfailed", observeFailure),
      () =>
        fs.writeFile(
          path.join(options.evidenceDir, "key-lifecycle.json"),
          JSON.stringify(result, null, 2),
        ),
      () => page.close(),
    ],
    cleanupMessage: "GPT-GOD key-lifecycle evidence and cleanup failed",
    failureMessage: "GPT-GOD key-lifecycle scenario and cleanup failed",
  })
  async function runScenario() {
    options.context.on("request", observeRequest)
    options.context.on("response", observeResponse)
    options.context.on("requestfailed", observeFailure)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page
      .getByTestId("options-app")
      .waitFor({ state: "visible", timeout: 90_000 })
    await ensureCookiePermission(page)
    const capture = createUiCapture({
      page,
      directory: options.evidenceDir,
      mask: [page.getByTestId(secretIds.oneTimeKeyInput)],
    })
    result.startedWithKeyCount = startedWith.length
    await withGptGodTestAccount(
      options,
      { userId: String(identity.uid), email: identity.email },
      async (accountId) => {
        await withGptGodOwnedKeys({
          name,
          onCleanup: (succeeded) => {
            result.keyCleanup = succeeded
          },
          list: () => readConsoleKeys(options.context),
          remove: async (id) => {
            const deleted = await keyApi(
              options.context,
              "/api/user/api/delete",
              { id },
              "DELETE",
            )
            assert.equal(deleted.body?.code, 0, "Owned key delete was rejected")
          },
          run: async ({ owned, markCreateAttempt }) => {
            result.accountMode = "run-created-account"
            await openKeyPage({
              page,
              extensionId: options.extensionId,
              accountId,
            })
            await waitForInventorySettled(options.context)
            if (needsFirstKey) {
              await assertSecondKeyRejected({
                page,
                name,
                markCreateAttempt,
                capture,
              })
              result.secondKeyGate = "server-rejected"
              return
            }
            await runLifecycle(accountId, owned, markCreateAttempt)
          },
        })
      },
      {
        onCleanup: (succeeded) => {
          result.accountCleanup = succeeded
          result.cleanup = succeeded && result.keyCleanup === true
        },
      },
    )
    if (needsFirstKey)
      return {
        skipped: true,
        reason:
          "lifecycle_requires_first_key_or_100000_credits; second_key_rejection_verified",
        detail: result,
      }
    return { ok: true, detail: result }

    async function runLifecycle(accountId, owned, markCreateAttempt) {
      assert.ok(accountId, "Key lifecycle needs a saved account id")

      // ---- Create through the extension; read the console back ----
      const created = await createKeyThroughUi({
        page,
        name,
        capture,
        owned,
        markCreateAttempt,
      })
      owned.add(created.id)
      result.created = true
      assert.equal(
        created.group_code,
        defaultGroup.code,
        "The created key must use the preflight model group's default",
      )
      const row = keyRow(page, created.id)
      await expect(row).toContainText(name, { timeout: 60_000 })
      // The console hint was checked above. The shared inventory presents the
      // provider's one-time-only disclosure policy after the secret is closed.
      await expect(row).toContainText(
        "This site shows the full key only when it is created.",
      )
      await expect(
        row.getByRole("button", { name: /^(Copy Key|Show Key)$/i }),
      ).toHaveCount(0)
      await capture("02-key-inventory", row)

      // ---- Edit: every editable field with a distinguishing value ----
      await editKeyThroughUi({
        page,
        id: created.id,
        capture,
        label: "03-edit-editor",
        apply: async (editor) => {
          await editor.getByLabel(READY_FIELD).fill(renamed)
          await setRestrictedBudget(editor, 4242)
          await setModels(editor, modelIds)
          await editor.getByLabel("IP Limits").fill("192.0.2.1\n198.51.100.7")
          await editor.getByLabel("Admin permission", { exact: true }).click()
        },
      })
      await expect
        .poll(
          async () =>
            (await findConsoleKey(options.context, created.id))?.title,
          { timeout: 60_000 },
        )
        .toBe(renamed)
      const edited = await findConsoleKey(options.context, created.id)
      assert.equal(edited.tokens, 4242, "Credit budget was not applied")
      assert.equal(
        edited.models,
        modelIds.join("|"),
        "The model allow-list must use the console's own pipe separator",
      )
      assert.equal(
        edited.ip_whitelist,
        "192.0.2.1,198.51.100.7",
        "The IP allow-list must reach the console as separate entries",
      )
      assert.equal(edited.is_admin, 1, "Admin permission was not applied")
      assert.equal(
        created.group_code,
        edited.group_code,
        "An untouched group must survive the edit",
      )
      assert.equal(
        created.secret_hint,
        edited.secret_hint,
        "Editing must not rotate the key",
      )
      result.edited = true
      await capture("04-edited-key", row)

      // ---- Reopen: retained non-default values ----
      await row.getByRole("button", { name: /^edit key$/i }).click()
      const reopened = await waitForNativeKeyEditor(page, {
        readyField: READY_FIELD,
      })
      await expect(reopened.getByLabel(READY_FIELD)).toHaveValue(renamed)
      await expect(reopened.getByLabel("Remaining credits")).toHaveValue("4242")
      // The console normalizes the IP list to comma-separated on save, so the
      // reopened editor shows the stored form rather than the typed one.
      await expect(reopened.getByLabel("IP Limits")).toHaveValue(
        "192.0.2.1,198.51.100.7",
      )
      await expect(
        reopened.getByLabel("Admin permission", { exact: true }),
      ).toBeChecked()
      await capture("05-reopened-editor", reopened)

      // ---- Client-side validation rejects an unusable IP list ----
      let updateRequests = 0
      const observeUpdate = (request) => {
        if (
          request.url() === `${origin()}/api/user/api/update` &&
          request.method() === "POST"
        )
          updateRequests += 1
      }
      await reopened.getByLabel("IP Limits").fill(FORBIDDEN_IP)
      options.context.on("request", observeUpdate)
      try {
        await submitNativeKeyEditor(page, { waitForClose: false })
        await expect(reopened.getByLabel("IP Limits")).toHaveAttribute(
          "aria-invalid",
          "true",
        )
        assert.equal(
          updateRequests,
          0,
          "Invalid IPs must be rejected before dispatch",
        )
      } finally {
        options.context.off("request", observeUpdate)
      }
      result.validationRejected = true
      await capture("06-validation-rejected", reopened)
      await reopened.getByLabel("IP Limits").fill("192.0.2.1,198.51.100.7")
      await setRestrictedBudget(reopened, 0)
      await submitNativeKeyEditor(page, { timeoutMs: 90_000 })
      await expect
        .poll(
          async () =>
            (await findConsoleKey(options.context, created.id))?.tokens,
          { timeout: 60_000 },
        )
        .toBe(0)
      result.zeroBudget = true
      await capture("06b-zero-budget", row)
      await row.getByRole("button", { name: /^edit key$/i }).click()
      const clearing = await waitForNativeKeyEditor(page, {
        readyField: READY_FIELD,
      })
      await expect(
        clearing.getByLabel("Unlimited Quota", { exact: true }),
      ).not.toBeChecked()
      await expect(clearing.getByLabel("Remaining credits")).toHaveValue("0")
      // Restore a valid list, clear the restrictions and the budget.
      await clearing.getByLabel("IP Limits").fill("")
      await clearing.getByLabel("Unlimited Quota", { exact: true }).click()
      await clearNativeKeyMultiSelect(clearing, {
        field: "Available Models",
        values: modelIds,
      })
      await expect(clearing.getByLabel("Available Models")).toHaveValue("")
      await submitNativeKeyEditor(page, { timeoutMs: 90_000 })
      await expect
        .poll(
          async () =>
            (await findConsoleKey(options.context, created.id))?.tokens,
          { timeout: 60_000 },
        )
        .toBe(null)
      const cleared = await findConsoleKey(options.context, created.id)
      assert.equal(
        cleared.tokens,
        null,
        "Clearing the budget must restore unlimited",
      )
      assert.equal(
        cleared.ip_whitelist,
        "",
        "The IP allow-list was not cleared",
      )
      assert.equal(cleared.models, "", "The model allow-list was not cleared")
      assert.equal(cleared.is_admin, 1, "Permission must survive the clear")
      result.restrictionsCleared = true
      await capture("07-cleared-key", row)

      const alternativeGroup = groups.find(
        (group) => group.code !== created.group_code,
      )
      if (alternativeGroup) {
        await editKeyThroughUi({
          page,
          id: created.id,
          capture,
          label: "07b-group-change",
          apply: async (editor) => {
            await editor.getByLabel(/^Group/).click()
            await page
              .getByRole("option", {
                name: `${alternativeGroup.name || alternativeGroup.code} (${alternativeGroup.code})`,
                exact: true,
              })
              .click()
          },
        })
        await expect
          .poll(
            async () =>
              (await findConsoleKey(options.context, created.id))?.group_code,
            { timeout: 60_000 },
          )
          .toBe(alternativeGroup.code)
        result.groupChange = "verified"
      } else {
        result.groupChange = "unavailable_single_group"
      }

      const balance = (await readConsoleIdentity(options.context)).tokens
      if (typeof balance === "number" && balance < 100000) {
        await assertSecondKeyRejected({
          page,
          name,
          markCreateAttempt,
          capture,
        })
        result.secondKeyGate = "server-rejected"
      } else {
        result.secondKeyGate = "not_applicable_balance_at_least_100000"
      }

      // ---- Delete through the extension; inventory restored ----
      await row.getByRole("button", { name: /^delete key$/i }).click()
      await page.getByTestId(keys.nativeDeleteConfirmButton).click()
      await expect
        .poll(
          async () =>
            (await readConsoleKeys(options.context)).some(
              (key) => key.id === created.id,
            ),
          { timeout: 60_000 },
        )
        .toBe(false)
      owned.delete(created.id)
      result.deleted = true
      await capture("08-inventory-restored", page.locator("body"))
    }
  }
}
