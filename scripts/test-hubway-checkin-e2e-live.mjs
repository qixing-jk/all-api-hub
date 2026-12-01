#!/usr/bin/env node
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "../src/features/AccountManagement/testIds.ts"
import { connectWorktreeExtension } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { createCdpRunDirectory } from "./cdp/run-directory.mjs"
import { configureExtensionPage } from "./cdp/ui-driver.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
  openAccountAddDialog,
  settleAccountSaveForCleanup,
} from "./flows/auto-detect.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

/**
 * Requires an origin-scoped website session in an isolated development browser.
 * Normal extension onboarding only: never seeds accounts or detection results.
 * Default is read-only website/draft inspection; --execute permits one real
 * grant and an owned extension account save/delete. --expect-completed requires
 * today's rewards to be complete and asserts that no claim is dispatched.
 * Raw protocol responses and UI evidence remain local in a unique run directory.
 */
await loadLocalEnv()
applyIsolateFlag(process.argv)
const execute = process.argv.includes("--execute")
const expectCompleted = process.argv.includes("--expect-completed")
const origin = new URL(process.env.HUBWAY_ORIGIN || "https://hubway.cc").origin
const output = await createCdpRunDirectory(
  "hubway-checkin",
  expectCompleted ? "cdp-completed" : execute ? "cdp-checkin" : "cdp-inspect",
)
const methodId = "hubway:daily-checkin"
const report = {
  origin,
  execute,
  expectCompleted,
  scenarios: Object.fromEntries(
    [
      "websiteIdentity",
      "automaticOnboarding",
      "methodDiscovery",
      "save",
      "reopen",
      "manualSelectionAndDisabled",
      "restoreAutomaticAndRedetect",
      "refresh",
      "claimAndReadback",
      "resultDisplay",
      "runNowAlreadyCompleted",
      "nativePageNavigation",
    ].map((name) => [name, "not-run"]),
  ),
  errors: [],
  cleanup: "pending",
}
const extensionPath = path.resolve(
  process.argv.includes("--prod")
    ? ".output/chrome-mv3"
    : ".output/chrome-mv3-dev",
)
let dev
let site
let page
let ownedId
let saveSubmitted = false
let identity
let openedNativePage
let claimCount = 0
const responses = []
const responseTasks = []
const onRequest = (request) => {
  const url = new URL(request.url())
  if (
    url.origin === origin &&
    url.pathname === "/api/v1/checkins/claim" &&
    request.method() === "POST"
  )
    claimCount++
}
const listener = (response) => {
  const url = new URL(response.url())
  if (url.origin !== origin || !url.pathname.startsWith("/api/v1/checkins/"))
    return
  const method = response.request().method()
  responseTasks.push(
    response
      .body()
      .then((body) =>
        responses.push({
          path: url.pathname,
          method,
          status: response.status(),
          body: body.toString(),
        }),
      )
      .catch((error) =>
        responses.push({ path: url.pathname, error: error.message }),
      ),
  )
}
const read = async (endpoint) => {
  const result = await site.evaluate(async (endpoint) => {
    const response = await fetch(endpoint, {
      headers: {
        Authorization: `Bearer ${localStorage.getItem("auth_token")}`,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    })
    return { status: response.status, body: await response.json() }
  }, endpoint)
  assert.equal(result.status, 200)
  assert.equal(result.body.code, 0)
  return result.body.data
}
const readAccounts = () =>
  page.evaluate(async () => {
    const raw = (await browser.storage.local.get("site_accounts")).site_accounts
    return (typeof raw === "string" ? JSON.parse(raw) : raw)?.accounts ?? []
  })
const readAccount = async () =>
  (await readAccounts()).find(
    (a) =>
      a.site_url === origin &&
      String(a.account_info.id) === String(identity.id),
  )
const readRunResult = () =>
  page.evaluate(async (id) => {
    const raw = (await browser.storage.local.get("autoCheckin_status"))
      .autoCheckin_status
    const status = typeof raw === "string" ? JSON.parse(raw) : raw
    return status?.perAccount?.[id]
  }, ownedId)
try {
  dev = await connectWorktreeExtension({ extensionPath })
  report.extensionPath = extensionPath
  report.extensionId = dev.extensionId
  report.browserVersion = dev.context.browser().version()
  dev.context.on("request", onRequest)
  dev.context.on("response", listener)
  site = await dev.context.newPage()
  page = await dev.context.newPage()
  await page.bringToFront()
  await site.goto(origin + "/daily-benefits", {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  })
  identity = await read("/api/v1/auth/me")
  const initial = await read("/api/v1/checkins/overview")
  assert.equal(initial.sandbox, false)
  if (expectCompleted) {
    const ids = new Set(initial.state.grants.map((grant) => grant.id))
    assert(initial.state.checkins.some((entry) => entry.date === initial.today))
    assert(ids.has(`daily:${initial.today}`))
    assert(ids.has(`visit:${initial.today}`))
    const month = initial.today.slice(0, 7)
    const days = new Set(
      initial.state.checkins
        .filter((entry) => entry.date.startsWith(month))
        .map((entry) => entry.date),
    ).size
    for (const milestone of initial.portal.rules.milestones)
      if (days >= milestone.days)
        assert(ids.has(`milestone:${month}:${milestone.days}`))
  }
  await fs.writeFile(
    path.join(output, "initial.json"),
    JSON.stringify(
      {
        identity: { id: identity.id, balance: identity.balance },
        overview: initial,
      },
      null,
      2,
    ),
  )
  report.scenarios.websiteIdentity = "passed"
  await configureExtensionPage(page, {
    language: "en",
    viewport: { width: 1440, height: 1100 },
    dismissUpdateLog: true,
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${dev.extensionId}/options.html#account`,
    { waitUntil: "domcontentloaded", timeout: 120000 },
  )
  await page
    .getByTestId(ids.addAccountButton)
    .or(page.getByTestId(ids.emptyStateAddAccountButton))
    .first()
    .waitFor({ timeout: 120000 })
  assert.equal(
    (await readAccounts()).length,
    0,
    "Use an empty isolated extension profile",
  )
  await openAccountAddDialog({ page, targetUrl: origin })
  await detectAccountSiteType({
    page,
    expectedType: "sub2api",
    timeoutMs: 90000,
  })
  const dialog = await assertAccountDetectionOutcome({
    page,
    expectedType: "sub2api",
    fields: {
      userIdInput: String(identity.id),
      usernameInput: identity.username || identity.email?.split("@")[0],
    },
    saveState: "enabled",
  })
  await expect(
    dialog.getByTestId(ids.sub2apiBrowserSessionOption).getByRole("radio"),
  ).toBeChecked()
  report.scenarios.automaticOnboarding = "passed"
  const section = dialog.getByTestId(ids.accountFormSectionCheckIn)
  await section.scrollIntoViewIfNeeded()
  await section.screenshot({
    path: path.join(output, "01-detected.png"),
    animations: "disabled",
  })
  await fs.writeFile(
    path.join(output, "detected-checkin.txt"),
    await section.innerText(),
  )
  assert.equal(claimCount, 0, "Discovery must not submit a claim")
  if (execute) {
    saveSubmitted = true
    await dialog.getByTestId(ids.confirmAddButton).click()
    await dialog.waitFor({ state: "hidden", timeout: 90000 })
    await expect
      .poll(async () => Boolean(await readAccount()), { timeout: 60000 })
      .toBe(true)
    ownedId = (await readAccount()).id
    assert(!(await readAccount()).sub2apiAuth?.refreshToken)
    const prompt = page.getByRole("dialog", {
      name: /^(Create API Key|创建 API Key|创建 API 密钥)$/,
    })
    if (await prompt.isVisible())
      await prompt.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
    await expect
      .poll(async () => (await readAccount())?.checkIn?.selection?.methodId, {
        timeout: 90000,
      })
      .toBe(methodId)
    report.scenarios.methodDiscovery = "passed"
    report.scenarios.save = "passed"
    const row = page.getByTestId(getAccountManagementListItemTestId(ownedId))
    await row.hover()
    await row.getByTestId(ids.rowEditButton).click()
    await expect(dialog.getByTestId(ids.userIdInput)).toHaveValue(
      String(identity.id),
    )
    await expect(section.getByText(/HUBWAY/).first()).toBeVisible()
    await section.screenshot({
      path: path.join(output, "02-saved-method.png"),
      animations: "disabled",
    })
    await fs.writeFile(
      path.join(output, "saved-checkin.txt"),
      await section.innerText(),
    )
    report.scenarios.reopen = "passed"
    const reopen = async () => {
      await row.hover()
      await row.getByTestId(ids.rowEditButton).click()
      await expect(section.getByRole("combobox")).toBeVisible()
    }
    const save = async () => {
      await dialog.getByTestId(ids.confirmAddButton).click()
      await dialog.waitFor({ state: "hidden", timeout: 60000 })
      // Accounts without a key may offer key creation after every save.
      await settleAccountSaveForCleanup(page)
      if (await prompt.isVisible())
        await prompt.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
    }
    const automatic = section.getByRole("switch", {
      name: "Enable daily automatic check-in",
      exact: true,
    })
    await section.getByRole("combobox", { name: "Check-in method" }).click()
    await page
      .getByRole("option", { name: "HUBWAY daily check-in", exact: true })
      .click()
    await automatic.uncheck()
    await save()
    await expect
      .poll(async () => (await readAccount()).checkIn)
      .toMatchObject({
        selection: { mode: "manual", methodId },
        automaticExecutionEnabled: false,
      })
    await reopen()
    await expect(automatic).not.toBeChecked()
    await expect(section.getByRole("combobox")).toHaveText(
      "HUBWAY daily check-in",
    )
    await section.screenshot({
      path: path.join(output, "06-manual-disabled.png"),
      animations: "disabled",
    })
    report.scenarios.manualSelectionAndDisabled = "passed"
    await section
      .getByRole("button", { name: "Restore automatic selection" })
      .click()
    await automatic.check()
    const detect = section.getByRole("button", {
      name: "Detect method",
      exact: true,
    })
    await detect.click()
    await expect(detect).toBeEnabled({ timeout: 90000 })
    await expect(section.getByRole("combobox")).toHaveText(
      /Automatic selection: HUBWAY/,
    )
    await save()
    await expect
      .poll(async () => (await readAccount()).checkIn)
      .toMatchObject({
        selection: { mode: "automatic", methodId },
        automaticExecutionEnabled: true,
      })
    await reopen()
    await expect(automatic).toBeChecked()
    await expect(section.getByRole("combobox")).toHaveText(
      /Automatic selection: HUBWAY/,
    )
    await dialog.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
    report.scenarios.restoreAutomaticAndRedetect = "passed"
    const syncBefore = (await readAccount()).last_sync_time
    await row.hover()
    await row.getByTestId(ids.rowMoreActionsButton).click()
    await page.getByTestId(ids.rowRefreshMenuItem).click()
    await expect
      .poll(async () => (await readAccount()).last_sync_time, {
        timeout: 60000,
      })
      .not.toBe(syncBefore)
    assert.equal(
      claimCount,
      0,
      "Editing, re-detecting and refreshing must not claim",
    )
    report.scenarios.refresh = "passed"
    const beforeQuickRun = (await readRunResult())?.timestamp
    await row.hover()
    await row.getByTestId(ids.rowMoreActionsButton).click()
    await page.getByTestId(ids.rowQuickCheckinMenuItem).click()
    await expect
      .poll(async () => (await readRunResult())?.timestamp, { timeout: 90000 })
      .not.toBe(beforeQuickRun)
    await expect
      .poll(
        async () => {
          const status = (await readAccount())?.checkIn?.methodKnowledge
            ?.methods?.[methodId]?.status
          return status?.today
        },
        { timeout: 90000 },
      )
      .toBe("checked")
    const after = await read("/api/v1/checkins/overview")
    const afterIdentity = await read("/api/v1/auth/me")
    assert.equal(afterIdentity.id, identity.id)
    assert(after.state.checkins.some((entry) => entry.date === after.today))
    assert(
      after.state.grants.some((entry) => entry.id === `visit:${after.today}`),
    )
    assert(claimCount <= 1, "A single execution must not replay a claim")
    if (expectCompleted) assert.equal(claimCount, 0)
    await fs.writeFile(
      path.join(output, "after.json"),
      JSON.stringify(
        {
          identity: { id: afterIdentity.id, balance: afterIdentity.balance },
          overview: after,
        },
        null,
        2,
      ),
    )
    report.scenarios.claimAndReadback =
      claimCount === 1 ? "passed-fresh-grant" : "passed-already-completed"
    report.balanceDelta = afterIdentity.balance - identity.balance
    await row.screenshot({
      path: path.join(output, "03-result.png"),
      animations: "disabled",
    })
    // Opening the native calendar/rules is a separate read-only user action.
    await site.close()
    const nativePagePromise = dev.context.waitForEvent("page", {
      timeout: 30000,
    })
    await row.getByTestId(ids.siteCheckInStatusButton).click()
    openedNativePage = await nativePagePromise
    await openedNativePage.waitForURL(origin + "/daily-benefits", {
      timeout: 30000,
    })
    await openedNativePage.bringToFront()
    await expect(
      openedNativePage.getByRole("heading", { name: /Daily rewards/i }),
    ).toBeVisible({ timeout: 30000 })
    await openedNativePage.screenshot({
      path: path.join(output, "07-native-page.png"),
      animations: "disabled",
    })
    report.scenarios.nativePageNavigation = "passed"
    await openedNativePage.close()
    await page.bringToFront()
    await page.evaluate(() => {
      location.hash = "autoCheckin"
    })
    await page
      .getByTestId("auto-checkin-run-now-button")
      .waitFor({ timeout: 30000 })
    const resultRow = page
      .getByRole("row")
      .filter({ has: page.getByText("HUBWAY", { exact: true }) })
    await expect(resultRow).toContainText(
      claimCount ? "Checked in this run" : "Already checked today",
    )
    const result = await readRunResult()
    await Promise.allSettled(responseTasks)
    if (claimCount) {
      const receipt = responses
        .filter(
          (response) =>
            response.path === "/api/v1/checkins/claim" &&
            response.method === "POST" &&
            response.status === 200 &&
            typeof response.body === "string",
        )
        .map((response) => {
          try {
            const body = JSON.parse(response.body)
            return body.code === 0 &&
              body.message === "success" &&
              body.data?.alreadyClaimed === false &&
              body.data?.sandbox === false
              ? body.data
              : undefined
          } catch {
            return undefined
          }
        })
        .find(Boolean)
      if (
        receipt &&
        Number.isSafeInteger(receipt.awardedCents) &&
        receipt.awardedCents >= 0
      )
        await expect(resultRow).toContainText(
          `+USD ${receipt.awardedCents / 100}`,
        )
    }
    report.scenarios.resultDisplay = "passed"
    report.quickRunResult = result
    await page.screenshot({
      path: path.join(output, "04-status.png"),
      animations: "disabled",
    })
    const claimsBeforeRepeat = claimCount
    await page.getByTestId("auto-checkin-run-now-button").click()
    await expect
      .poll(async () => (await readRunResult())?.timestamp, { timeout: 90000 })
      .not.toBe(result.timestamp)
    await expect(resultRow).toContainText("Already checked today")
    assert.equal(
      claimCount,
      claimsBeforeRepeat,
      "Completed rewards must not be claimed again",
    )
    report.scenarios.runNowAlreadyCompleted = "passed"
    report.repeatRunResult = await readRunResult()
    await page.screenshot({
      path: path.join(output, "05-repeat-result.png"),
      animations: "disabled",
    })
  } else {
    report.scenarios.save = "not-run-read-only"
    report.scenarios.claimAndReadback = "not-run-read-only"
    await dialog.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
  }
} catch (error) {
  report.errors.push(error.message)
  await page
    ?.screenshot({
      path: path.join(output, "failure.png"),
      animations: "disabled",
    })
    .catch(() => {})
  await fs.writeFile(
    path.join(output, "failure.txt"),
    (await page
      ?.locator("body")
      .innerText()
      .catch(() => "unavailable")) ?? "unavailable",
  )
} finally {
  try {
    await page
      ?.evaluate(() => {
        location.hash = "account"
      })
      .catch(() => {})
    if (saveSubmitted) {
      await settleAccountSaveForCleanup(page)
      ownedId ??= (await readAccount())?.id
    }
    if (ownedId) {
      await page.keyboard.press("Escape")
      const row = page.getByTestId(getAccountManagementListItemTestId(ownedId))
      await row.waitFor({ timeout: 30000 })
      await row.hover()
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await page.getByTestId(ids.rowDeleteMenuItem).click()
      await page.getByTestId(ids.deleteConfirmButton).click()
      await expect.poll(async () => Boolean(await readAccount())).toBe(false)
    }
    if (saveSubmitted && !ownedId) {
      report.cleanup = "failed"
      report.errors.push(
        "Submitted account could not be identified for cleanup",
      )
    } else {
      report.cleanup = ownedId
        ? "owned extension account removed; website session retained"
        : "no owned extension account created"
    }
  } catch (error) {
    report.cleanup = "failed"
    report.errors.push(error.message)
  }
  await Promise.allSettled(responseTasks)
  dev?.context.off("response", listener)
  dev?.context.off("request", onRequest)
  await fs.writeFile(
    path.join(output, "responses.json"),
    JSON.stringify(responses, null, 2),
  )
  await fs.writeFile(
    path.join(output, "report.json"),
    JSON.stringify({ ...report, claimCount }, null, 2),
  )
  await page?.close().catch(() => {})
  await site?.close().catch(() => {})
  await openedNativePage?.close().catch(() => {})
  await dev?.close()
  console.log(
    JSON.stringify({ ...report, claimCount, evidence: output }, null, 2),
  )
  if (report.errors.length) process.exitCode = 1
}
