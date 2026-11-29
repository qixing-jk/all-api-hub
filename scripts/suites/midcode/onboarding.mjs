import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import {
  isMidcodeApiKey,
  isMidcodeConsoleJwt,
  MIDCODE_ENDPOINTS,
  MIDCODE_TOKEN_STORAGE_KEY,
  parseMidcodeCredentials,
} from "../../../src/services/apiService/midcode/constants.ts"
import { withUiCreatedAccount } from "../../cdp/sandbox.mjs"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"
import { UI_SCENARIO_STATUSES } from "../../cdp/ui-scenarios.mjs"
import {
  closeAccountDraft,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"
import {
  captureStep,
  MIDCODE_SITE_ORIGIN,
  readMidcodeRoute,
} from "./helpers.mjs"

const CASES = {
  Guide: "onboarding.detect.guide",
  Identity: "onboarding.detect.identity",
  Save: "onboarding.save",
  Reopen: "onboarding.reopen",
}

export const ONBOARDING_CASES = Object.values(CASES)

/** Temporarily remove only this isolated profile's site token, preserving it in memory. */
export async function withMidcodeConsoleSessionAbsent(sitePage, work) {
  const original = await sitePage.evaluate(
    (storageKey) => localStorage.getItem(storageKey),
    MIDCODE_TOKEN_STORAGE_KEY,
  )
  await sitePage.evaluate(
    (storageKey) => localStorage.removeItem(storageKey),
    MIDCODE_TOKEN_STORAGE_KEY,
  )
  return runScenarioWithCleanup({
    run: work,
    finalizers: [
      async () => {
        await sitePage.evaluate(
          ({ storageKey, token }) => {
            const current = localStorage.getItem(storageKey)
            if (current !== null && current !== token)
              throw new Error(
                "MidCode session changed concurrently; newer login preserved",
              )
            if (token === null) localStorage.removeItem(storageKey)
            else localStorage.setItem(storageKey, token)
          },
          { storageKey: MIDCODE_TOKEN_STORAGE_KEY, token: original },
        )
      },
    ],
    cleanupMessage: "MidCode site session restoration failed",
    failureMessage: "MidCode guide check and session restoration failed",
  })
}

/** Return only verified identity; never export the website token. */
async function readConsoleSessionIdentity(sitePage) {
  return sitePage.evaluate(
    async ({ storageKey, endpoint }) => {
      const token = localStorage.getItem(storageKey)
      if (!token) return null
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
        signal: AbortSignal.timeout(15_000),
      })
      if (response.status === 401) return null
      if (!response.ok)
        throw new Error(
          `MidCode console identity probe failed (${response.status})`,
        )
      const profile = await response.json()
      if (
        !profile ||
        !Number.isSafeInteger(profile.id) ||
        profile.id <= 0 ||
        typeof profile.username !== "string" ||
        !profile.username.trim()
      )
        throw new Error("Invalid MidCode console identity")
      return { userId: String(profile.id), username: profile.username }
    },
    {
      storageKey: MIDCODE_TOKEN_STORAGE_KEY,
      endpoint: MIDCODE_ENDPOINTS.Profile,
    },
  )
}

/** Keep the ordinary UI-created account alive through all dependent suites. */
export async function withMidcodeUiAccount(options, work) {
  const { context, extensionId, serviceWorker, evidenceDir } = options
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    viewport: { width: 1440, height: 1100 },
    dismissUpdateLog: true,
  })
  return runScenarioWithCleanup({
    run: async () => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.addLocatorHandler(
        page.getByTestId(accounts.duplicateWarningContinueButton),
        (button) => button.click(),
      )
      let guideOutcome
      let originalIdentity
      if (!options.guideOnly) {
        const sitePage = await context.newPage()
        guideOutcome = await runScenarioWithCleanup({
          run: async () => {
            await sitePage.goto(MIDCODE_SITE_ORIGIN, {
              waitUntil: "domcontentloaded",
              timeout: 30_000,
            })
            originalIdentity = await readConsoleSessionIdentity(sitePage)
            const outcome = await withMidcodeConsoleSessionAbsent(
              sitePage,
              () =>
                withMidcodeUiAccount(
                  { ...options, guideOnly: true },
                  async (_account, result) => result,
                ),
            )
            expect(await readConsoleSessionIdentity(sitePage)).toEqual(
              originalIdentity,
            )
            return outcome
          },
          finalizers: [() => sitePage.close()],
          cleanupMessage: "MidCode website page cleanup failed",
          failureMessage: "MidCode session setup and cleanup failed",
        })
        if (!originalIdentity) return work(undefined, guideOutcome)
      }
      const dialog = await openAccountAddDialog({
        page,
        targetUrl: MIDCODE_SITE_ORIGIN,
      })
      await dialog.getByTestId(accounts.autoDetectButton).click()
      // Successful detection replaces the initial detect button. Wait for its
      // outcome fields or terminal error instead of requiring that button.
      await expect
        .poll(
          async () => {
            if (
              (
                await dialog
                  .getByTestId(accounts.usernameInput)
                  .inputValue()
                  .catch(() => "")
              ).trim()
            )
              return true
            return dialog
              .getByTestId(accounts.autoDetectErrorMessage)
              .isVisible()
          },
          { timeout: 120_000 },
        )
        .toBe(true)
      const username = await dialog
        .getByTestId(accounts.usernameInput)
        .inputValue()
        .catch(() => "")
      if (!username) {
        if (originalIdentity)
          throw new Error(
            "MidCode detection failed despite a verified console session",
          )
        await expect(
          dialog.getByTestId(accounts.autoDetectErrorMessage),
        ).toBeVisible()
        await expect(dialog.getByTestId(accounts.siteUrlInput)).toHaveValue(
          MIDCODE_SITE_ORIGIN,
        )
        await expect(
          dialog.getByTestId(accounts.accountFormSectionAuth),
        ).toContainText(/API key/i)
        // Manual mode permits submit so validation explains what is missing.
        await dialog.getByTestId(accounts.confirmAddButton).click()
        await expect(dialog).toBeVisible()
        await expect(dialog.getByTestId(accounts.userIdInput)).toHaveAttribute(
          "aria-invalid",
          "true",
        )
        await captureStep(page, evidenceDir, "onboarding-guide", dialog)
        await closeAccountDraft(page)
        return work(undefined, {
          coverage: ONBOARDING_CASES.map((id) => ({
            id,
            status:
              id === CASES.Guide
                ? UI_SCENARIO_STATUSES.Passed
                : UI_SCENARIO_STATUSES.Blocked,
            ...(id === CASES.Guide
              ? {}
              : { reason: "No usable MidCode console session" }),
          })),
        })
      }
      if (options.guideOnly)
        throw new Error(
          "Detection found an identity after removing the isolated console session",
        )
      await expect(
        dialog.getByTestId(accounts.siteTypeTrigger),
      ).toHaveAttribute("data-site-type", "midcode")
      const userId = await dialog.getByTestId(accounts.userIdInput).inputValue()
      expect(userId).toMatch(/^\d+$/)
      const credential = await dialog
        .getByTestId(accounts.accessTokenInput)
        .inputValue()
      const parsed = parseMidcodeCredentials(credential)
      expect(
        isMidcodeApiKey(parsed.apiKey) ||
          isMidcodeConsoleJwt(parsed.consoleToken) ||
          isMidcodeConsoleJwt(parsed.apiKey),
      ).toBe(true)
      const profile = await readMidcodeRoute({
        serviceWorker,
        account: { accessToken: credential },
        endpoint: MIDCODE_ENDPOINTS.Profile,
      })
      expect(profile.status).toBe(200)
      expect(String(profile.body.id)).toBe(userId)
      expect(profile.body.username).toBe(username)
      expect({ userId, username }).toEqual(originalIdentity)
      await captureStep(page, evidenceDir, "onboarding-detected", dialog)
      return withUiCreatedAccount(
        serviceWorker,
        async (name) => {
          await dialog.getByTestId(accounts.siteNameInput).fill(name)
          await dialog.getByTestId(accounts.confirmAddButton).click()
          await expect(dialog).toBeHidden({ timeout: 90_000 })
        },
        async (account) => {
          expect(String(account.account_info.id)).toBe(userId)
          expect(account.account_info.username).toBe(username)
          expect(account.account_info.access_token === credential).toBe(true)
          expect(account.site_type).toBe("midcode")
          const row = page.getByTestId(
            getAccountManagementListItemTestId(account.id),
          )
          await expect(row).toBeVisible({ timeout: 30_000 })
          await row.getByTestId(accounts.rowEditButton).click()
          await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue(
            userId,
          )
          await expect
            .poll(
              async () =>
                (await dialog
                  .getByTestId(accounts.accessTokenInput)
                  .inputValue()) === credential,
            )
            .toBe(true)
          await captureStep(page, evidenceDir, "onboarding-reopened", dialog)
          await closeAccountDraft(page)
          return work(account, {
            coverage: ONBOARDING_CASES.map((id) => ({
              id,
              status: UI_SCENARIO_STATUSES.Passed,
            })),
          })
        },
        { timeoutMs: 90_000 },
      )
    },
    finalizers: [() => page.close()],
    cleanupMessage: "MidCode onboarding page cleanup failed",
    failureMessage: "MidCode onboarding and cleanup failed",
  })
}

export async function runMidcodeDetectSuite(options) {
  return (
    options.onboardingOutcome ??
    withMidcodeUiAccount(options, async (_account, outcome) => outcome)
  )
}
