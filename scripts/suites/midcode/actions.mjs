/* global chrome */
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../../../e2e/utils/scenarioErrors.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "../../../src/features/AccountManagement/testIds.ts"
import { MIDCODE_ENDPOINTS } from "../../../src/services/apiService/midcode/constants.ts"
import { STORAGE_KEYS } from "../../../src/services/core/storageKeys.ts"
import { dismissModals, navigateExtensionPage } from "../../cdp/ui-driver.mjs"
import { UI_SCENARIO_STATUSES } from "../../cdp/ui-scenarios.mjs"
import { MIDCODE_ACTION_CASES as cases } from "./coverage.mjs"
import {
  captureStep,
  MIDCODE_SITE_ORIGIN,
  readMidcodeAccounts,
  readMidcodeRoute,
} from "./helpers.mjs"

/** The two observable outcomes of the extension's invite-copy control. */
const MIDCODE_INVITE_COPY_METHODS = {
  NativeClipboardFulfilled: "native-clipboard-fulfilled",
  ManualCopyDialog: "manual-copy-dialog",
}

/** Arm the new-page listener before opening the route and own its teardown. */
export async function withMidcodeRelatedPage(
  context,
  open,
  verify,
  expectedUrl,
) {
  const { promise, resolve, reject } = Promise.withResolvers()
  const candidates = new Map()
  let target
  const onPage = (page) => {
    if (target) return
    const matchRoute = () => {
      if (target || page.url() !== expectedUrl) return
      target = page
      resolve(page)
    }
    candidates.set(page, matchRoute)
    page.on("framenavigated", matchRoute)
    matchRoute()
  }
  return runScenarioWithCleanup({
    async run() {
      context.on("page", onPage)
      const timeout = setTimeout(
        () => reject(new Error("Related page did not open")),
        15_000,
      )
      try {
        const [page] = await Promise.all([
          promise,
          Promise.resolve().then(open),
        ])
        return await verify(page)
      } finally {
        clearTimeout(timeout)
        context.off("page", onPage)
        for (const [page, listener] of candidates)
          page.off("framenavigated", listener)
      }
    },
    finalizers: [() => target?.close()],
    cleanupMessage: "Related page cleanup failed",
    failureMessage: "Related page check and cleanup failed",
  })
}

/**
 * Row actions promised for a MidCode account: invite-link copy, redemption and
 * the declared console routes. Redemption is exercised with an invalid code
 * only (no real card is available) and must surface the console's rejection
 * without granting credit or writing anything.
 */
export async function runMidcodeActionsSuite({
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
      reason: "No enabled saved midcode account in this profile",
    }
  const profile = await readMidcodeRoute({
    serviceWorker,
    account,
    endpoint: MIDCODE_ENDPOINTS.Profile,
  })
  if (profile.status === 401)
    return {
      skipped: true,
      reason:
        "Saved MidCode credential is expired (401); sign in to the console in the debug browser first",
    }

  expect(profile.status).toBe(200)
  expect(String(profile.body.id)).toBe(account.userId)

  const page = await context.newPage()
  return runScenarioWithCleanup({
    run: async () => {
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.addInitScript(
        ([key, value]) => window.localStorage.setItem(key, value),
        ["all-api-hub-i18nextLng", "en"],
      )
      await navigateExtensionPage(
        page,
        `chrome-extension://${extensionId}/options.html#account`,
      )
      await dismissModals(page)
      const row = page.getByTestId(
        getAccountManagementListItemTestId(account.id),
      )
      await expect(row).toBeVisible({ timeout: 30_000 })
      await captureStep(page, evidenceDir, "account-row")

      // --- Invite link copy (clipboard and manual fallback) -----------------
      await row.getByTestId(accounts.rowMoreActionsButton).click()
      await page.getByRole("menuitem", { name: "Share", exact: true }).hover()
      const copied = await copyMidcodeInviteLink({ page })
      const link = copied.link
      // The console's own link for this account must be the same code.
      const consoleInvite = await readMidcodeRoute({
        serviceWorker,
        account,
        endpoint: MIDCODE_ENDPOINTS.Invite,
      })
      expect(link).toBe(
        `${MIDCODE_SITE_ORIGIN}/register?ref=${encodeURIComponent(
          consoleInvite.body.invite_code,
        )}`,
      )
      await captureStep(page, evidenceDir, "account-invite-link")

      // --- Redemption: an invalid code is rejected without a grant ----------
      // Real-backend RPC evidence only: this does not establish content-script UI acceptance.
      const result = await checkMidcodeInvalidRedemption({
        context,
        page,
        serviceWorker,
        account,
      })

      // --- Related page actions must open the actual declared routes --------
      for (const [menuId, expectedPath] of [
        [accounts.rowUsageLogMenuItem, "/dashboard"],
        [accounts.rowRedeemMenuItem, "/billing"],
      ]) {
        await row.getByTestId(accounts.rowMoreActionsButton).click()
        await page
          .getByRole("menuitem", { name: "Related pages", exact: true })
          .hover()
        const expectedUrl = `${MIDCODE_SITE_ORIGIN}${expectedPath}`
        await withMidcodeRelatedPage(
          context,
          () => page.getByTestId(menuId).click({ timeout: 15_000 }),
          async (target) => {
            await target.waitForURL(expectedUrl, {
              waitUntil: "commit",
              timeout: 30_000,
            })
          },
          expectedUrl,
        )
      }

      // --- Check the announcement workspace and wait for a new successful scan.
      const settings = await readMidcodeRoute({
        serviceWorker,
        account,
        endpoint: MIDCODE_ENDPOINTS.PublicSettings,
      })
      expect(settings.status).toBe(200)
      await navigateExtensionPage(
        page,
        `chrome-extension://${extensionId}/options.html#siteAnnouncements`,
      )
      await expect(
        page.getByRole("heading", { name: "Site Announcements", exact: true }),
      ).toBeVisible({ timeout: 30_000 })
      const checkStarted = Date.now()
      await page
        .getByRole("button", { name: "Check now", exact: true })
        .first()
        .click()
      await expect
        .poll(
          async () =>
            serviceWorker.evaluate(
              async ({ key, origin }) => {
                const raw = (await chrome.storage.local.get(key))[key]
                const store = typeof raw === "string" ? JSON.parse(raw) : raw
                return Math.max(
                  0,
                  ...Object.values(store?.sites ?? {})
                    .filter(
                      (site) => site.baseUrl.replace(/\/$/, "") === origin,
                    )
                    .map((site) => site.lastSuccessAt ?? 0),
                )
              },
              {
                key: STORAGE_KEYS.SITE_ANNOUNCEMENTS_STORE,
                origin: MIDCODE_SITE_ORIGIN,
              },
            ),
          { timeout: 60_000 },
        )
        .toBeGreaterThanOrEqual(checkStarted)
      await expect(
        page.getByRole("button", { name: "Check now", exact: true }).first(),
      ).toBeEnabled({ timeout: 60_000 })
      const notice = settings.body.settings.notice_content?.trim()
      if (notice) {
        const title = settings.body.settings.notice_title?.trim() || "notice"
        await expect(page.locator("main")).toContainText(title)
      }
      await captureStep(page, evidenceDir, "site-announcements")
      return {
        coverage: [
          {
            id: cases.Invite,
            status: UI_SCENARIO_STATUSES.Passed,
            reason:
              copied.method ===
              MIDCODE_INVITE_COPY_METHODS.NativeClipboardFulfilled
                ? "UI copy dispatched and native clipboard write fulfilled"
                : "UI manual-copy dialog displayed the invite link",
          },
          {
            id: cases.RedemptionRejected,
            status: UI_SCENARIO_STATUSES.Passed,
          },
          { id: cases.Navigation, status: UI_SCENARIO_STATUSES.Passed },
          { id: cases.Announcements, status: UI_SCENARIO_STATUSES.Passed },
        ],
        detail: {
          inviteHost: new URL(link).origin,
          hasNotice: Boolean(notice),
          redemptionRejection: String(result.message || "").slice(0, 120),
        },
      }
    },
    finalizers: [() => page.close()],
    cleanupMessage: "MidCode action cleanup failed",
    failureMessage: "MidCode actions and cleanup failed",
  })
}

/** Exercise the invalid-card RPC once and require unchanged authoritative balance. */
export async function checkMidcodeInvalidRedemption({
  context,
  page,
  serviceWorker,
  account,
}) {
  const before = await readMidcodeRoute({
    serviceWorker,
    account,
    endpoint: MIDCODE_ENDPOINTS.Balance,
  })
  expect(before.status).toBe(200)
  expect(Number.isFinite(before.body?.balance_credits)).toBe(true)
  const matches = (request) =>
    request.url() === `${MIDCODE_SITE_ORIGIN}${MIDCODE_ENDPOINTS.Redeem}` &&
    request.method() === "POST"
  const requests = []
  const responses = []
  const onRequest = (request) => {
    if (matches(request)) requests.push(request.method())
  }
  const onResponse = (response) => {
    if (matches(response.request())) responses.push(response)
  }
  context.on("request", onRequest)
  context.on("response", onResponse)
  return runScenarioWithCleanup({
    run: async () => {
      const invalid = "AAH-INVALID-CODE"
      const redemption = await page.evaluate(
        async ({ accountId, code }) =>
          await new Promise((resolve, reject) => {
            const timer = setTimeout(
              () =>
                reject(new Error("Redemption RPC timed out; do not replay")),
              30_000,
            )
            chrome.runtime.sendMessage(
              {
                id: 1,
                type: "redemptionAssist:autoRedeem",
                timestamp: Date.now(),
                data: { accountId, code },
              },
              (response) => {
                clearTimeout(timer)
                resolve({ response, error: chrome.runtime.lastError?.message })
              },
            )
          }),
        { accountId: account.id, code: invalid },
      )
      expect(redemption.error).toBeUndefined()
      // Supported site type, failed redemption: the console's own message is
      // surfaced and no credit is granted.
      expect(redemption.response.res).toMatchObject({ success: true })
      const result = redemption.response.res.data
      expect(result.success).toBe(false)
      expect(requests).toHaveLength(1)
      expect(responses).toHaveLength(1)
      // The deployed console reports a missing card as 404; either native
      // rejection status still requires the specific business error below.
      expect([400, 404]).toContain(responses[0].status())
      const rejection = await responses[0].json()
      expect(
        typeof rejection.error === "string" &&
          rejection.error.includes("卡密不存在"),
      ).toBe(true)
      expect(result.message).toContain(rejection.error)
      const after = await readMidcodeRoute({
        serviceWorker,
        account,
        endpoint: MIDCODE_ENDPOINTS.Balance,
      })
      expect(after.status).toBe(200)
      expect(Number.isFinite(after.body?.balance_credits)).toBe(true)
      expect(after.body.balance_credits).toBe(before.body.balance_credits)
      return result
    },
    finalizers: [
      async () => {
        context.off("request", onRequest)
        context.off("response", onResponse)
      },
    ],
    cleanupMessage: "MidCode redemption observer cleanup failed",
    failureMessage: "MidCode redemption check and cleanup failed",
  })
}

/** Observe only this UI action's fulfilled clipboard write; preserve native behavior and permissions. */
export async function copyMidcodeInviteLink({ page, timeoutMs = 10_000 }) {
  const observer = await page.evaluateHandle(() => {
    const clipboard = navigator.clipboard
    if (!clipboard?.writeText) return { read: () => null, restore: () => {} }
    const descriptor = Object.getOwnPropertyDescriptor(clipboard, "writeText")
    const original = clipboard.writeText
    let copied = null
    const observed = async function (text) {
      await original.call(this, text)
      copied = String(text)
    }
    Object.defineProperty(clipboard, "writeText", {
      configurable: true,
      writable: true,
      value: observed,
    })
    return {
      read: () => copied,
      restore: () => {
        if (clipboard.writeText !== observed)
          throw new Error("Clipboard method changed during invite verification")
        if (descriptor)
          Object.defineProperty(clipboard, "writeText", descriptor)
        else delete clipboard.writeText
      },
    }
  })
  return runScenarioWithCleanup({
    run: async () => {
      await page
        .getByTestId(accounts.rowCopyInviteLinkMenuItem)
        .click({ timeout: timeoutMs })
      let result
      await expect
        .poll(
          async () => {
            const manual = page.getByTestId(accounts.inviteLinkManualCopyDialog)
            if (await manual.isVisible()) {
              result = {
                link: await page
                  .getByTestId(accounts.inviteLinkManualCopyTextarea)
                  .inputValue(),
                method: MIDCODE_INVITE_COPY_METHODS.ManualCopyDialog,
              }
            } else {
              result = {
                link: await observer.evaluate((state) => state.read()),
                method: MIDCODE_INVITE_COPY_METHODS.NativeClipboardFulfilled,
              }
            }
            return /^https:\/\/(www\.|ai\.)?midcode\.cc\/register\?ref=/.test(
              result.link ?? "",
            )
          },
          { timeout: timeoutMs, intervals: [250] },
        )
        .toBe(true)
      await dismissModals(page)
      return result
    },
    finalizers: [
      () => observer.evaluate((state) => state.restore()),
      () => observer.dispose(),
    ],
    cleanupMessage: "Clipboard observation cleanup failed",
    failureMessage: "Invite copy verification and cleanup failed",
  })
}
