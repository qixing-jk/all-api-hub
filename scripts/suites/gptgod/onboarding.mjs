import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import {
  GPTGOD_DISPLAY_NAME,
  SITE_TYPES,
} from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import { getAccounts, withUiCreatedAccount } from "../../cdp/sandbox.mjs"
import {
  createUiCapture,
  dismissModals,
  openExtensionPage,
} from "../../cdp/ui-driver.mjs"
import {
  assertAccountDetectionOutcome,
  closeAccountDraft,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"
import {
  assertGptGodIdentity,
  getGptGodTestConsoleOrigin,
  withGptGodPage,
} from "./resources.mjs"

/**
 * Live onboarding acceptance for GPT-GOD.
 *
 * GPT-GOD's only console credential is the HttpOnly `EGG_SESS` pair, so the
 * ordinary fresh form must detect the site *and* save a usable account from
 * that session — there is no manual credential-completion branch to fall back
 * on. The suite therefore drives the normal entrypoint end to end (detection →
 * save → reopen → refresh) and reports an explicit blocker when no
 * authenticated console session is present instead of faking one.
 */

const EXPECTED_SITE_TYPE = SITE_TYPES.GPTGOD

async function openOptions(options, route = "options.html#account") {
  const page = await openExtensionPage({
    ...options,
    route,
    language: "en",
    viewport: { width: 1280, height: 960 },
    dismissUpdateLog: true,
  })
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page
      .getByTestId("options-app")
      .waitFor({ state: "visible", timeout: 90_000 })
    return page
  } catch (error) {
    return withGptGodPage(page, async () => {
      throw error
    })
  }
}

/**
 * Read the console identity from the authenticated browser session. This is the
 * independent expected value; a saved extension account must never be the source
 * of the expectation it is checked against.
 */
async function readNativeIdentity(options) {
  const origin = getGptGodTestConsoleOrigin()
  const page = await options.context.newPage()
  return withGptGodPage(page, async () => {
    await page.goto(`${origin}/keys`, {
      waitUntil: "domcontentloaded",
      timeout: 60_000,
    })
    const identity = await page.evaluate(async () => {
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
        inviteCode:
          typeof data.invite_code === "string" ? data.invite_code : "",
        checkedInToday: data.checkin === true,
      }
    })
    if (!identity?.email) return null
    assertGptGodIdentity(identity.userId, options.expectedUserId)
    await fs.writeFile(
      path.join(options.evidenceDir, "native-identity.json"),
      JSON.stringify(identity, null, 2),
    )
    return identity
  })
}

/** Detection through the session Cookie, asserting the intended outcome. */
async function detectDraft({ page, context, identity, capture, evidenceDir }) {
  const origin = getGptGodTestConsoleOrigin()
  const events = []
  const record = (event) => events.push({ event, at: new Date().toISOString() })
  // GPT-GOD's content-session extractor runs on the selected console page, so the
  // ordinary flow needs the console open in this browser, like a real user.
  const consolePage = await context.newPage()
  try {
    return await withGptGodPage(consolePage, async () => {
      await consolePage.goto(`${origin}/keys`, {
        waitUntil: "domcontentloaded",
        timeout: 60_000,
      })
      const dialog = await openAccountAddDialog({
        page,
        targetUrl: `${origin}/profile/profile`,
      })
      await capture("00-account-add", dialog)
      record("draft-opened")
      // Cookie reads need the optional permission; grant it the way the banner does.
      const grant = dialog.getByTestId(accounts.cookiePermissionGrantButton)
      await grant
        .waitFor({ state: "visible", timeout: 8_000 })
        .then(async () => {
          await grant.click()
          record("cookie-permission-grant-clicked")
        })
        .catch(() => {})
      // The grant applies asynchronously; retry detection once when the first
      // attempt raced it and surfaced an error.
      for (let attempt = 0; attempt < 2; attempt += 1) {
        await dialog.getByTestId(accounts.autoDetectButton).click()
        record("auto-detect-clicked")
        const error = dialog.getByTestId(accounts.autoDetectErrorMessage)
        try {
          await expect(error).toBeVisible({ timeout: 30_000 })
          record("confirmation-error-visible")
          await expect(
            dialog.getByTestId(accounts.autoDetectButton),
          ).toBeEnabled({
            timeout: 30_000,
          })
          continue
        } catch {
          // No visible error: detection proceeded.
        }
        break
      }
      await capture("01-detection-outcome", dialog, {
        mask: [
          dialog.getByTestId(accounts.usernameInput),
          dialog.getByTestId(accounts.userIdInput),
        ],
      })
      if (await dialog.getByTestId(accounts.autoDetectErrorMessage).isVisible())
        throw new Error(
          await dialog.getByTestId(accounts.autoDetectErrorMessage).innerText(),
        )
      await expect(
        dialog.getByTestId(accounts.authTypeTrigger),
      ).toHaveAttribute("data-auth-type", "cookie")
      await assertAccountDetectionOutcome({
        page,
        expectedType: EXPECTED_SITE_TYPE,
        // A Cookie-only site renders no access-token field; the session is the
        // credential, so it must not be expected as an empty token input.
        fields: {
          siteUrlInput: origin,
          siteNameInput: GPTGOD_DISPLAY_NAME,
          userIdInput: identity.userId,
        },
        saveState: "enabled",
        guidance: undefined,
        timeoutMs: 90_000,
      })
      await expect(dialog.getByTestId(accounts.accessTokenInput)).toHaveCount(0)
      await capture("01-detected-draft", dialog)
      record("signed-in-identity-confirmed")
      return dialog
    })
  } finally {
    await fs.writeFile(
      path.join(evidenceDir, "detection-events.json"),
      JSON.stringify({ origin, events }, null, 2),
    )
  }
}

/** Existing GPT-GOD account ids, so a run can prove what it did and did not save. */
async function savedGptGodAccounts(serviceWorker) {
  return (await getAccounts(serviceWorker))
    .filter((account) => account.site_type === EXPECTED_SITE_TYPE)
    .map((account) => account.id)
    .sort()
}

/** Detection and the resulting draft only; no account is saved. */
export async function runGptGodDetection(options) {
  const origin = getGptGodTestConsoleOrigin()
  const draftSaved = await savedGptGodAccounts(options.serviceWorker)
  const identity = await readNativeIdentity(options)
  if (!identity)
    return {
      skipped: true,
      reason: `missing_authenticated_console_session; sign in to ${origin} in this profile or authorize a session transfer`,
    }
  const page = await openOptions(options)
  const capture = createUiCapture({
    page,
    directory: options.evidenceDir,
    mask: [
      page.getByText(identity.userId, { exact: true }),
      page.getByText(identity.email, { exact: true }),
      page.getByTestId(accounts.usernameInput),
      page.getByTestId(accounts.userIdInput),
      page.locator("#account-session-cookie"),
    ],
    fallbackToPage: true,
  })
  return withGptGodPage(page, async () => {
    const dialog = await detectDraft({
      page,
      context: options.context,
      identity,
      capture,
      evidenceDir: options.evidenceDir,
    })
    await expect(dialog.getByTestId(accounts.siteNameInput)).toHaveValue(
      GPTGOD_DISPLAY_NAME,
    )
    await closeAccountDraft(page)
    assert.deepEqual(
      await savedGptGodAccounts(options.serviceWorker),
      draftSaved,
      "Detection must not save an account",
    )
    return { ok: true }
  })
}

/**
 * One uninterrupted normal-entrypoint run: detect → save → reopen → refresh.
 * The Cookie credential class and identity are asserted at every boundary.
 */
export async function runGptGodOnboarding(options) {
  const origin = getGptGodTestConsoleOrigin()
  const identity = await readNativeIdentity(options)
  if (!identity)
    return {
      skipped: true,
      reason: `missing_authenticated_console_session; sign in to ${origin} in this profile or authorize a session transfer`,
    }
  const page = await openOptions(options)
  const capture = createUiCapture({
    page,
    directory: options.evidenceDir,
    mask: [
      page.getByText(identity.userId, { exact: true }),
      page.getByText(identity.email, { exact: true }),
      page.getByTestId(accounts.usernameInput),
      page.getByTestId(accounts.userIdInput),
      page.locator("#account-session-cookie"),
    ],
    fallbackToPage: true,
  })
  let accountName
  let savedId
  let primaryError
  let savedAccountRemoved = false
  return runScenarioWithCleanup({
    run: async () => {
      try {
        const dialog = await detectDraft({
          page,
          context: options.context,
          identity,
          capture,
          evidenceDir: options.evidenceDir,
        })
        await withUiCreatedAccount(
          options.serviceWorker,
          async (name) => {
            accountName = name
            await dialog.getByTestId(accounts.siteNameInput).fill(name)
            // This temporary saved account must never become a scheduled grant.
            await dialog
              .locator("#account-check-in-automatic-execution")
              .setChecked(false)
            await dialog.getByTestId(accounts.confirmAddButton).click()
            let duplicateConfirmed = false
            await expect
              .poll(
                async () => {
                  const duplicate = page.getByTestId(
                    accounts.duplicateWarningContinueButton,
                  )
                  if (!duplicateConfirmed && (await duplicate.isVisible())) {
                    // This confirms the pending save; never replay the original action.
                    duplicateConfirmed = true
                    await duplicate.click()
                  }
                  return !(await dialog.isVisible())
                },
                { timeout: 90_000 },
              )
              .toBe(true)
          },
          async (saved) => {
            savedId = saved.id
            assert.equal(saved.site_type, EXPECTED_SITE_TYPE)
            assert.equal(saved.site_url, origin)
            assert.equal(saved.authType, "cookie")
            assert.equal(saved.account_info.id, identity.userId)
            assert.equal(saved.account_info.username, identity.email)
            assert.equal(saved.checkIn.automaticExecutionEnabled, false)

            // The accepted provider balance must land as the native credit asset.
            await expect
              .poll(
                async () =>
                  (await getAccounts(options.serviceWorker))
                    .find((account) => account.id === savedId)
                    ?.account_info.balance?.positions.find(
                      (position) =>
                        position.asset.id === "https://gptgod.online/credits",
                    )?.amount.value,
                { timeout: 90_000 },
              )
              .toBe(String(identity.credits))
            const row = page.getByTestId(
              getAccountManagementListItemTestId(savedId),
            )
            await expect(row).toBeVisible({ timeout: 60_000 })
            await capture("02-saved-account", row)

            // Reopen: identity is retained and the Cookie credential is in place.
            await dismissModals(page)
            await row.hover()
            await row.getByTestId(accounts.rowEditButton).click()
            const editor = page.getByTestId(accounts.accountDialog)
            await expect(editor.getByTestId(accounts.userIdInput)).toHaveValue(
              identity.userId,
            )
            // The saved identity is the console email; assert the field, not page text.
            await expect(
              editor.getByTestId(accounts.usernameInput),
            ).toHaveValue(identity.email)
            await capture("03-reopened-account", editor)
            await closeAccountDraft(page)

            // Tab-free refresh: no console tab may be open when the refresh runs.
            assert.ok(
              options.context
                .pages()
                .every((tab) => !tab.url().startsWith(`${origin}/`)),
              "A console tab remains open; tab-free refresh was not established",
            )
            const before = (await getAccounts(options.serviceWorker)).find(
              (account) => account.id === savedId,
            ).last_sync_time
            await row.hover()
            await row.getByTestId(accounts.rowMoreActionsButton).click()
            await page.getByTestId(accounts.rowRefreshMenuItem).click()
            await expect
              .poll(
                async () =>
                  (await getAccounts(options.serviceWorker)).find(
                    (account) => account.id === savedId,
                  )?.last_sync_time,
                { timeout: 90_000 },
              )
              .toBeGreaterThan(before)
            const refreshed = (await getAccounts(options.serviceWorker)).find(
              (account) => account.id === savedId,
            )
            assert.equal(refreshed.account_info.id, identity.userId)
            assert.equal(
              refreshed.account_info.balance.positions.find(
                (position) =>
                  position.asset.id === "https://gptgod.online/credits",
              )?.amount.value,
              String(identity.credits),
            )
            await capture("04-refreshed-account", row)

            const modelPage = await openOptions(
              options,
              `options.html#models?accountId=${encodeURIComponent(savedId)}`,
            )
            await withGptGodPage(modelPage, async () => {
              const display = modelPage.getByTestId("model-list-display")
              const card = display.locator('[data-slot="card"]').first()
              await expect(card).toBeVisible({ timeout: 90_000 })
              await expect(card).toContainText(/credits/i)
              await expect(
                card.getByTestId("model-list-model-key-dialog-button"),
              ).toBeVisible()
              await modelPage.screenshot({
                path: path.join(options.evidenceDir, "06-model-pricing.png"),
              })
              await fs.writeFile(
                path.join(options.evidenceDir, "model-pricing.json"),
                JSON.stringify(
                  {
                    origin: getGptGodTestConsoleOrigin(),
                    accountBoundActions: true,
                    visibleCard: await card.innerText(),
                    catalogOrigin: "https://gptgod.online",
                    catalogAuthentication: "none",
                  },
                  null,
                  2,
                ),
              )
            })

            // Invite link is the account's own register URL, copied through the UI.
            await page.keyboard.press("Escape")
            await row.hover()
            await row.getByTestId(accounts.rowMoreActionsButton).click()
            await page
              .getByRole("menuitem", { name: "Share", exact: true })
              .hover()
            const copyInvite = page.getByTestId(
              accounts.rowCopyInviteLinkMenuItem,
            )
            await expect(copyInvite).toBeEnabled()
            await options.context.grantPermissions(["clipboard-read"])
            await runScenarioWithCleanup({
              run: async () => {
                await copyInvite.click()
                const expected = `https://gptgod.online/register/${encodeURIComponent(identity.inviteCode)}`
                await expect
                  .poll(
                    async () => {
                      try {
                        return await page.evaluate(() =>
                          navigator.clipboard.readText(),
                        )
                      } catch {
                        return ""
                      }
                    },
                    { timeout: 30_000 },
                  )
                  .toBe(expected)
              },
              finalizers: [() => options.context.clearPermissions()],
              cleanupMessage: "GPT-GOD clipboard permission cleanup failed",
              failureMessage:
                "GPT-GOD invitation and permission cleanup failed",
            })
            await capture("05-invitation", row)
          },
          { timeoutMs: 90_000 },
        )
        return { ok: true }
      } catch (error) {
        primaryError = error
        throw error
      }
    },
    finalizers: [
      async () => {
        if (!accountName) return
        savedAccountRemoved = !(await getAccounts(options.serviceWorker)).some(
          (account) =>
            account.id === savedId || account.site_name === accountName,
        )
        assert.ok(
          savedAccountRemoved,
          "The owned GPT-GOD account is still saved after cleanup",
        )
      },
      async () => {
        await fs.writeFile(
          path.join(options.evidenceDir, "onboarding.json"),
          JSON.stringify(
            {
              capturedAt: new Date().toISOString(),
              accountName,
              savedAccountRemoved,
              failure: primaryError ? String(primaryError) : undefined,
            },
            null,
            2,
          ),
        )
      },
      () => page.close(),
    ],
    cleanupMessage: "GPT-GOD onboarding evidence and page cleanup failed",
    failureMessage: "GPT-GOD onboarding and cleanup failed",
  })
}
