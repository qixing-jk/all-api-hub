/* global chrome */
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import {
  createUiCapture,
  dismissModals,
  navigateExtensionPage,
  openExtensionPage,
} from "../../cdp/ui-driver.mjs"
import { ensureCookiePermission } from "./permissions.mjs"
import {
  assertGptGodIdentity,
  getGptGodTestConsoleOrigin,
  withGptGodPage,
  withGptGodTestAccount,
} from "./resources.mjs"

const origin = () => getGptGodTestConsoleOrigin()

/**
 * Live check-in acceptance for GPT-GOD.
 *
 * Read-only by default: it proves the detected method, the console's own status
 * flag and the account's check-in section. `--execute` additionally runs the
 * extension's automatic check-in once through the real UI and asserts the
 * authoritative flag flipped, the native credit reward and the result UI. A
 * daily grant cannot be rolled back, so the suite records the real change
 * instead of claiming cleanup restored it.
 *
 * The status read-only path is available without any grant remaining; `--execute`
 * reports `already_checked` as a passed reconciliation rather than a failure.
 */

const METHOD_ID = "gptgod:daily-checkin"
const DETECT_BUTTON =
  /([Rr]e-)?[Dd]etect (?:check-in )?method|重新检测签到方式|重新偵測簽到方式/

async function openConsoleIdentity(context) {
  const page = await context.newPage()
  return withGptGodPage(page, async () => {
    await page.goto(`${origin()}/keys`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    })
    return await page.evaluate(async () => {
      const response = await fetch("/api/user/info?lite=1", {
        credentials: "include",
        cache: "no-store",
      })
      if (!response.ok) return null
      const body = await response.json()
      const data = body?.data
      if (body?.code !== 0 || typeof data?.uid !== "number") return null
      return {
        userId: String(data.uid),
        email: typeof data.email === "string" ? data.email : "",
        credits: typeof data.tokens === "number" ? data.tokens : null,
        checkedInToday: data.checkin === true,
        checkInCredits:
          typeof data.checkin_credits?.web === "number"
            ? data.checkin_credits.web
            : null,
      }
    })
  })
}

/** Read the console's own status flag without going through the extension. */
async function readConsoleStatus(context) {
  const page = await context.newPage()
  return withGptGodPage(page, async () => {
    await page.goto(`${origin()}/keys`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    })
    return await page.evaluate(async () => {
      const response = await fetch("/api/user/info?lite=1", {
        credentials: "include",
        cache: "no-store",
      })
      const body = await response.json()
      return {
        checkedInToday: body?.data?.checkin === true,
        credits:
          typeof body?.data?.tokens === "number" ? body.data.tokens : null,
      }
    })
  })
}

async function assertEventually(check, timeoutMs = 150_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await check()) return
    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
  throw new Error("Condition was not met within the timeout")
}

/**
 * Detect the method from the account dialog and assert the stored knowledge.
 *
 * The fixture account is written to storage *after* the options document has
 * already rendered its list, and a hash-only navigation is an intra-document
 * change that does not re-read storage. Reload the document so the list shows
 * the account this run inserted instead of waiting on a row that never mounts.
 */
async function discoverMethod({
  page,
  extensionId,
  accountId,
  serviceWorker,
  capture,
}) {
  await navigateExtensionPage(
    page,
    `chrome-extension://${extensionId}/options.html#account`,
  )
  await page.reload({ waitUntil: "domcontentloaded" })
  await page
    .getByTestId("options-app")
    .waitFor({ state: "visible", timeout: 90_000 })
  await dismissModals(page)
  const card = page.getByTestId(
    `account-management-account-list-item-${accountId}`,
  )
  await card.waitFor({ state: "visible", timeout: 60_000 })
  await card.hover()
  await card.getByTestId(accounts.rowEditButton).click()
  const dialog = page.getByTestId(accounts.accountDialog)
  await dialog.waitFor({ state: "visible", timeout: 60_000 })
  const section = dialog.getByTestId(accounts.accountFormSectionCheckIn)
  await section.waitFor({ state: "attached", timeout: 60_000 })
  await section.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {})
  await capture("01-checkin-section", dialog)
  const detect = section.getByRole("button").filter({ hasText: DETECT_BUTTON })
  await detect.first().click()
  await detect.first().waitFor({ state: "visible", timeout: 150_000 })
  // Discovery can enable a newly matched method in this draft. Keep read-only
  // acceptance disabled before saving; --execute enables it in a later step.
  await section
    .locator("#account-check-in-automatic-execution")
    .setChecked(false)
  await dialog.getByTestId(accounts.confirmAddButton).click()
  await dialog.waitFor({ state: "hidden", timeout: 60_000 })
  const withMethod = (await getAccounts(serviceWorker)).find(
    (account) => account.id === accountId,
  )
  assert.equal(
    withMethod?.checkIn?.selection?.methodId,
    METHOD_ID,
    "The detected check-in method must be GPT-GOD's daily check-in",
  )
  assert.equal(
    withMethod?.checkIn?.methodKnowledge?.methods?.[METHOD_ID]?.detection
      ?.outcome,
    "matched",
    "Discovery must match the console's own status flag",
  )
  assert.equal(
    withMethod?.checkIn?.automaticExecutionEnabled,
    false,
    "Discovery must keep the temporary account's automatic execution disabled",
  )
  return withMethod
}

export async function runGptGodCheckIn(options) {
  const identity = await openConsoleIdentity(options.context)
  if (!identity)
    return {
      skipped: true,
      reason: `missing_authenticated_console_session; sign in to ${origin()} in this profile`,
    }
  assertGptGodIdentity(identity.userId, options.expectedUserId)
  await fs.mkdir(options.evidenceDir, { recursive: true })
  const page = await openExtensionPage({
    context: options.context,
    extensionId: options.extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  const result = {
    mode: "live-checkin",
    evidenceClass: "live_ui_with_console_readback",
    capturedAt: new Date().toISOString(),
    execute: options.execute,
    beforeClaim: identity.checkedInToday,
    creditsBefore: identity.credits,
    discovery: false,
    grant: "not-requested",
  }
  return runScenarioWithCleanup({
    run: runScenario,
    finalizers: [
      () =>
        fs.writeFile(
          path.join(options.evidenceDir, "checkin.json"),
          JSON.stringify(result, null, 2),
        ),
      () => page.close(),
    ],
    cleanupMessage: "GPT-GOD checkin evidence and cleanup failed",
    failureMessage: "GPT-GOD checkin scenario and cleanup failed",
  })
  async function runScenario() {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page
      .getByTestId("options-app")
      .waitFor({ state: "visible", timeout: 90_000 })
    await ensureCookiePermission(page)
    const capture = createUiCapture({
      page,
      directory: options.evidenceDir,
      mask: [
        page.locator("#account-session-cookie"),
        page.getByTestId(accounts.usernameInput),
        page.getByTestId(accounts.userIdInput),
      ],
    })
    await withGptGodTestAccount(options, identity, async (accountId, mode) => {
      result.accountMode = mode
      await discoverMethod({
        page,
        extensionId: options.extensionId,
        accountId,
        serviceWorker: options.serviceWorker,
        capture,
      })
      result.discovery = true

      if (!options.execute) {
        await capture("02-method-detected", page.locator("body"))
        return
      }

      // ---- Execute once through the extension's automatic check-in UI ----
      const before = await readConsoleStatus(options.context)
      assert.ok(
        (await getAccounts(options.serviceWorker)).every(
          (account) =>
            account.id === accountId ||
            account.disabled ||
            !account.checkIn?.automaticExecutionEnabled,
        ),
        "--execute requires no other runnable account; existing settings are preserved",
      )

      // Enable only the run-owned account through the ordinary editor.
      const card = page.getByTestId(
        `account-management-account-list-item-${accountId}`,
      )
      await card.hover()
      await card.getByTestId(accounts.rowEditButton).click()
      const editor = page.getByTestId(accounts.accountDialog)
      const section = editor.getByTestId(accounts.accountFormSectionCheckIn)
      const toggle = section.locator("#account-check-in-automatic-execution")
      await toggle.setChecked(true)
      await editor.getByTestId(accounts.confirmAddButton).click()
      await editor.waitFor({ state: "hidden" })
      assert.equal(
        (await getAccounts(options.serviceWorker)).find(
          (account) => account.id === accountId,
        )?.checkIn?.automaticExecutionEnabled,
        true,
        "The ordinary account editor must enable the run-owned account",
      )

      const checkInPage = await openExtensionPage({
        context: options.context,
        extensionId: options.extensionId,
        route: "options.html#autoCheckin",
        language: "en",
        viewport: { width: 1440, height: 1000 },
        dismissUpdateLog: true,
      })
      return withGptGodPage(checkInPage, async () => {
        await checkInPage.getByTestId("auto-checkin-run-now-button").click()
        let outcome
        await assertEventually(async () => {
          outcome = await options.serviceWorker.evaluate(async (id) => {
            const stored = (
              await chrome.storage.local.get("autoCheckin_status")
            ).autoCheckin_status
            const status =
              typeof stored === "string" ? JSON.parse(stored) : stored
            return status?.perAccount?.[id]
          }, accountId)
          return (
            outcome &&
            ["skipped", "already_checked", "success"].includes(outcome.status)
          )
        })
        const after = await readConsoleStatus(options.context)
        if (!before.checkedInToday) {
          assert.equal(outcome.status, "success", "A fresh grant must succeed")
          assert.equal(
            outcome.awards?.[0]?.asset?.id,
            "https://gptgod.online/credits",
            "The reward must stay the native credit asset",
          )
          assert.equal(
            outcome.awards?.[0]?.amount?.value,
            String(identity.checkInCredits ?? 2000),
            "The reward amount must be the console's own published award",
          )
          assert.equal(
            outcome.reward,
            undefined,
            "Credits must not be converted to monetary quota",
          )
          result.grant = "executed"
        } else {
          assert.ok(
            outcome.status === "already_checked" ||
              (outcome.status === "skipped" &&
                outcome.reasonCode === "already_checked_today"),
            "An already-taken grant must reconcile as already checked",
          )
          result.grant = "reconciled-already-checked"
        }
        assert.equal(
          after.checkedInToday,
          true,
          "The console's own flag must be taken after the run",
        )
        result.afterClaim = after.checkedInToday
        result.creditsAfter = after.credits
        result.outcome = {
          status: outcome.status,
          reasonCode: outcome.reasonCode,
          amount: outcome.awards?.[0]?.amount?.value,
          asset: outcome.awards?.[0]?.asset?.id,
        }
        await checkInPage
          .getByText(/^GPT-GOD acceptance \[.+\]$/)
          .first()
          .waitFor({ timeout: 30_000 })
        await capture("03-checkin-result", checkInPage)
      })
    })
    return { ok: true, detail: result }
  }
}
