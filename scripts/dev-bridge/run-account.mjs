/* global chrome */
import { mkdtemp, realpath, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"
import { chromium } from "@playwright/test"

import { runScenarioWithCleanup } from "../../e2e/utils/scenarioErrors.ts"
import { MENU_ITEM_IDS } from "../../src/constants/optionsMenuIds.ts"
import { getAccountManagementListItemTestId } from "../../src/features/AccountManagement/testIds.ts"
import { BASIC_SETTINGS_TEST_IDS } from "../../src/features/BasicSettings/testIds.ts"
import { resolveAccountLogin } from "../../src/services/accountLogin/configCodec.ts"
import {
  AUTO_CHECKIN_STORAGE_KEYS,
  STORAGE_KEYS,
  STORAGE_LOCKS,
  USER_PREFERENCES_STORAGE_KEYS,
} from "../../src/services/core/storageKeys.ts"
import { findInstalledDevExtension } from "../cdp/browser-runtime.mjs"
import { waitForUserDataDirRelease } from "../cdp/dev-browser-identity.mjs"
import { getAccounts, withTemporaryAccount } from "../cdp/sandbox.mjs"
import { testAccountCardFlow } from "../flows/account-card.mjs"
import { observeCheckIn } from "./checkInWait.ts"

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
              retryStrategy: {
                ...prefs?.autoCheckin?.retryStrategy,
                enabled: false,
              },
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
      prefs.autoCheckin.retryStrategy?.enabled === false &&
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
    !isDeepStrictEqual(saved.login, fixture.login) ||
    saved.passwordAuth ||
    saved.sub2apiAuth ||
    saved.kimiOpenPlatformAuth ||
    saved.checkIn?.automaticExecutionEnabled !==
      fixture.checkIn.automaticExecutionEnabled ||
    saved.checkIn?.selection?.methodId !== fixture.checkIn.selection.methodId
  )
    throw new Error("Unexpected saved account or automation state")
  return Boolean(resolveAccountLogin(saved))
}

async function runCheckIn(page, worker, fixture, report, options) {
  report.stage = "checkin-trigger"
  await page.evaluate((menuId) => {
    location.hash = menuId
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const button = page.getByTestId(
    BASIC_SETTINGS_TEST_IDS.autoCheckinRunNowButton,
  )
  await button.waitFor({ timeout: 15_000 })
  // Run now is a batch action. Confirm the sole account and automation gates again.
  await verifyStorage(worker, fixture)
  await page.context().setOffline(false)
  if (report.interrupted) throw new Error("Interrupted")
  await observeCheckIn({
    report,
    accountId: fixture.id,
    siteUrl: fixture.site_url,
    context: page.context(),
    worker,
    timeoutMs: options.checkinTimeoutMs,
    onProgress: options.checkinDiagnostics
      ? (checkInDiagnostics) =>
          process.stderr.write(
            JSON.stringify({ stage: report.stage, checkInDiagnostics }) + "\n",
          )
      : undefined,
    click: () => button.click({ timeout: 10_000 }),
    readState: () =>
      worker.evaluate(
        async ({ key, id, historyKey }) => {
          const stored = await chrome.storage.local.get(
            historyKey ? [key, historyKey] : key,
          )
          const raw = stored[key]
          const state = typeof raw === "string" ? JSON.parse(raw) : raw
          return {
            row: state?.perAccount?.[id],
            history: historyKey ? stored[historyKey] : undefined,
          }
        },
        {
          key: AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
          historyKey: options.checkinDiagnostics
            ? STORAGE_KEYS.PROTECTION_BYPASS_HISTORY
            : undefined,
          id: fixture.id,
        },
      ),
  })
}

async function verifyCard(context, extensionId, worker, fixture, report) {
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
  return page
}

async function checkAccount(context, account, report, options) {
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
        async (fixture) => {
          const configuredLogin = await verifyStorage(worker, fixture)
          report.readback = true
          if (options.preserveLogin) report.configuredLogin = configuredLogin
          const page = await verifyCard(
            context,
            extensionId,
            worker,
            fixture,
            report,
          )
          if (options.runCheckin)
            await runCheckIn(page, worker, fixture, report, options)
          report.stage = "remove-account"
        },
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

/** Leave Chromium's normal network settings intact only for an opted-in run. */
function proxyArgs(account, options) {
  if (options.runCheckin && options.allowNetwork === true) return []
  const bypass = ["<-loopback>"]
  if (options.runCheckin) {
    const site = new URL(account.site_url)
    const port = site.port || (site.protocol === "https:" ? "443" : "80")
    // Chromium interprets wildcards, leading dots and list delimiters in bypass rules.
    if (site.hostname.startsWith(".") || /[*;,]/.test(site.hostname))
      throw new Error("Invalid proxy target")
    bypass.push(`${site.protocol}//${site.hostname}:${port}`)
  }
  return [
    "--proxy-server=http://127.0.0.1:1",
    `--proxy-bypass-list=${bypass.join(";")}`,
  ]
}

/** Use Playwright's private CDP pipe. Never attach to a listening browser. */
export async function verifyAccount(account, report, options = {}) {
  const networkArgs = proxyArgs(account, options)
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
          ...networkArgs,
        ],
      })
      await checkAccount(context, account, report, options)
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
