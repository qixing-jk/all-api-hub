/* global chrome */
import { mkdtemp, realpath, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"

import { runScenarioWithCleanup } from "../../e2e/utils/scenarioErrors.ts"
import { getAccountManagementListItemTestId } from "../../src/features/AccountManagement/testIds.ts"
import {
  STORAGE_LOCKS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "../../src/services/core/storageKeys.ts"
import { findInstalledDevExtension } from "../cdp/browser-runtime.mjs"
import { waitForUserDataDirRelease } from "../cdp/dev-browser-identity.mjs"
import { getAccounts, withTemporaryAccount } from "../cdp/sandbox.mjs"
import { testAccountCardFlow } from "../flows/account-card.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
const extensionDir = path.join(root, ".output", "chrome-mv3")
const preferencesKey = USER_PREFERENCES_STORAGE_KEYS.USER_PREFERENCES
const SERVICE_WORKER_TIMEOUT_MS = 10_000
// The fixture has v7 check-in fields. Legacy migration would re-enable automation.
const FIXTURE_CONFIG_VERSION = 7

/** Disable automation before any account exists. Keep it disabled until destruction. */
async function disableAutomation(worker) {
  if ((await getAccounts(worker)).length) throw new Error("Non-empty profile")
  await worker.evaluate(
    ({ lock, key }) =>
      navigator.locks.request(lock, async () => {
        const { [key]: raw } = await chrome.storage.local.get(key)
        const prefs = typeof raw === "string" ? JSON.parse(raw) : raw
        await chrome.storage.local.set({
          [key]: JSON.stringify({
            ...prefs,
            autoCheckin: {
              ...prefs?.autoCheckin,
              globalEnabled: false,
              pretriggerDailyOnUiOpen: false,
            },
            accountAutoRefresh: {
              ...prefs?.accountAutoRefresh,
              enabled: false,
              refreshOnOpen: false,
            },
          }),
        })
      }),
    { lock: STORAGE_LOCKS.USER_PREFERENCES, key: preferencesKey },
  )
}

/** Verify what survived storage, including the selected credential and both automation gates. */
async function verifyStorage(worker, fixture) {
  const accounts = await getAccounts(worker)
  const [saved] = accounts
  const automationDisabled = await worker.evaluate(async (key) => {
    const { [key]: raw } = await chrome.storage.local.get(key)
    const prefs = typeof raw === "string" ? JSON.parse(raw) : raw
    return (
      prefs?.autoCheckin?.globalEnabled === false &&
      prefs.autoCheckin.pretriggerDailyOnUiOpen === false &&
      prefs?.accountAutoRefresh?.enabled === false &&
      prefs.accountAutoRefresh.refreshOnOpen === false
    )
  }, preferencesKey)
  if (
    !automationDisabled ||
    accounts.length !== 1 ||
    saved.id !== fixture.id ||
    saved.site_url !== fixture.site_url ||
    saved.site_type !== fixture.site_type ||
    saved.authType !== fixture.authType ||
    saved.disabled !== fixture.disabled ||
    saved.account_info.id !== fixture.account_info.id ||
    saved.account_info.access_token !== fixture.account_info.access_token ||
    saved.cookieAuth?.sessionCookie !== fixture.cookieAuth?.sessionCookie ||
    saved.login ||
    saved.passwordAuth ||
    saved.sub2apiAuth ||
    saved.kimiOpenPlatformAuth ||
    saved.checkIn?.automaticExecutionEnabled !== false
  )
    throw new Error("Unexpected saved account or automation state")
}

async function verifyCard(context, extensionId, worker, fixture, report) {
  await verifyStorage(worker, fixture)
  report.readback = true
  report.stage = "account-card"
  const page = await context.newPage()
  await testAccountCardFlow({
    page,
    extensionId,
    accountName: fixture.site_name,
    accountId: fixture.id,
  })
  await verifyStorage(worker, fixture)
  report.accountCard = true
  const card = page.getByTestId(getAccountManagementListItemTestId(fixture.id))
  report.siteMatched =
    (await card.getAttribute("data-site-url")) === fixture.site_url &&
    (await card.getAttribute("data-site-type")) === fixture.site_type &&
    (await card.getAttribute("data-disabled")) ===
      (fixture.disabled ? "true" : null)
  if (!report.siteMatched) throw new Error("Rendered account mismatch")
  report.stage = "remove-account"
}

async function checkAccount(context, account, report) {
  report.stage = "extension"
  const extensionId = await findInstalledDevExtension(
    context.browser(),
    extensionDir,
  )
  const matches = (worker) =>
    worker.url().startsWith(`chrome-extension://${extensionId}/`)
  const worker =
    context.serviceWorkers().find(matches) ??
    (await context.waitForEvent("serviceworker", {
      predicate: matches,
      timeout: SERVICE_WORKER_TIMEOUT_MS,
    }))
  report.stage = "preferences"
  await disableAutomation(worker)
  report.stage = "import"
  if (report.interrupted) throw new Error("Interrupted")
  await runScenarioWithCleanup({
    run: () =>
      withTemporaryAccount(
        worker,
        { ...account, configVersion: FIXTURE_CONFIG_VERSION },
        (fixture) => verifyCard(context, extensionId, worker, fixture, report),
      ),
    finalizers: [
      async () => {
        report.accountRemoved = false
        report.accountRemoved = (await getAccounts(worker)).length === 0
        if (!report.accountRemoved) throw new Error("Account removal failed")
      },
    ],
    cleanupMessage: "Account removal check failed",
    failureMessage: "Account check and cleanup failed",
  })
}

/** Use Playwright's private CDP pipe. Never attach to a listening browser. */
export async function verifyAccount(account, report) {
  const temp = await realpath(os.tmpdir())
  const relative = path.relative(await realpath(root), temp)
  if (
    !path.isAbsolute(relative) &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`)
  )
    throw new Error("Temporary directory must be outside the checkout")
  const profile = await mkdtemp(path.join(temp, "aah-bridge-profile-"))
  let context
  report.browserClosed = false
  report.profileRemoved = false
  await runScenarioWithCleanup({
    run: async () => {
      context = await chromium.launchPersistentContext(profile, {
        channel: "chromium",
        headless: true,
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
        offline: true,
        args: [
          `--disable-extensions-except=${extensionDir}`,
          `--load-extension=${extensionDir}`,
          "--proxy-server=http://127.0.0.1:1",
          "--proxy-bypass-list=<-loopback>",
        ],
      })
      await checkAccount(context, account, report)
      report.stage = "cleanup"
    },
    finalizers: [
      async () => {
        await context?.close()
        report.browserClosed = true
      },
      async () => {
        if (!(await waitForUserDataDirRelease(profile)))
          throw new Error("Profile in use")
        await rm(profile, { recursive: true, force: true, maxRetries: 5 })
        report.profileRemoved = true
      },
    ],
    cleanupMessage: "Browser cleanup failed",
    failureMessage: "Verification and cleanup failed",
  }).finally(() => {
    if (!report.profileRemoved) report.remainingProfile = path.basename(profile)
  })
}
