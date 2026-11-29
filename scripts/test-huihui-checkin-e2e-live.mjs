#!/usr/bin/env node
/* global chrome */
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
import { getAccounts, withUiCreatedAccount } from "./cdp/sandbox.mjs"
import { configureExtensionPage } from "./cdp/ui-driver.mjs"
import {
  assertAccountDetectionOutcome,
  closeAccountDraft,
  detectAccountSiteType,
  openAccountAddDialog,
} from "./flows/auto-detect.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

/**
 * Live locked-account acceptance for #1875. Prepare an origin-scoped website
 * session in the isolated browser first; never seed extension accounts.
 * Runs normal detection → save → reopen → refresh → account-scoped check-in,
 * and cleans up only its UI-created account. No eligible grant is claimed.
 * node scripts/test-huihui-checkin-e2e-live.mjs --isolate [--prod]
 */
await loadLocalEnv()
applyIsolateFlag(process.argv)
const origin = "https://api.huihuiyun.top"
const methodId = "huihui:daily-checkin"
const evidenceRoot = path.resolve(
  process.env.HUIHUI_EVIDENCE_DIR ||
    ".scratch/issue-1875-huihui-checkin/evidence/live",
)
const extensionPath = path.resolve(
  process.argv.includes("--prod")
    ? ".output/chrome-mv3"
    : ".output/chrome-mv3-dev",
)
await fs.mkdir(evidenceRoot, { recursive: true })
const directory = await fs.mkdtemp(path.join(evidenceRoot, "run-"))
console.log("Evidence directory", directory)
const dev = await connectWorktreeExtension({ extensionPath })
let probe
let page
let posts = 0
let reads = 0
const observe = (request) => {
  const url = new URL(request.url())
  if (url.origin !== origin) return
  if (url.pathname === "/api/v1/user/checkin" && request.method() === "POST")
    posts++
  if (url.pathname === "/api/v1/user/checkin/status") reads++
}
const report = {
  extensionPath,
  extensionId: dev.extensionId,
  scenarios: {},
  freshGrant: "blocked: native account is locked",
}
const errors = []
try {
  probe = await dev.context.newPage()
  page = await dev.context.newPage()
  dev.context.on("request", observe)
  await probe.goto(`${origin}/affiliate`, { waitUntil: "domcontentloaded" })
  const native = await probe.evaluate(async () => {
    const token = localStorage.getItem("auth_token")
    if (!token) throw new Error("Prepare the website session first")
    const read = async (endpoint) => {
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      })
      const body = await response.json()
      if (!response.ok || body.code !== 0)
        throw new Error(`Native preflight failed: ${response.status}`)
      return body.data
    }
    const user = await read("/api/v1/auth/me")
    const status = await read("/api/v1/user/checkin/status")
    return {
      id: String(user.id),
      username: user.username?.trim() || user.email?.split("@")[0] || "",
      status,
    }
  })
  assert.equal(
    native.status.unlocked,
    false,
    "This runner covers locked accounts only",
  )
  assert(
    native.status.locked_message?.trim(),
    "Native unlock instructions are required",
  )
  report.native = { identityId: native.id, status: native.status }
  await configureExtensionPage(page, {
    language: "zh-CN",
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  const keyDialog = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "创建 API 密钥", exact: true }),
  })
  await page.addLocatorHandler(keyDialog, () =>
    keyDialog.getByRole("button", { name: "取消", exact: true }).click(),
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${dev.extensionId}/options.html#account`,
    { waitUntil: "domcontentloaded", timeout: 120000 },
  )
  const dialog = await openAccountAddDialog({
    page,
    targetUrl: origin,
    timeoutMs: 120000,
  })
  await detectAccountSiteType({
    page,
    expectedType: "sub2api",
    timeoutMs: 120000,
  })
  await assertAccountDetectionOutcome({
    page,
    expectedType: "sub2api",
    fields: {
      userIdInput: native.id,
      usernameInput: native.username,
      siteUrlInput: origin,
    },
    saveState: "enabled",
    timeoutMs: 120000,
  })
  const credential = await dialog.getByTestId(ids.accessTokenInput).inputValue()
  assert(credential, "Automatic detection must acquire a credential")
  // Node fetch is independent of the browser's cookies and rejects redirects.
  const verified = await fetch(`${origin}/api/v1/auth/me`, {
    headers: { Authorization: `Bearer ${credential}` },
    redirect: "error",
  })
  const verifiedBody = await verified.json()
  assert.equal(verified.status, 200)
  assert.equal(verifiedBody.code, 0)
  assert.equal(String(verifiedBody.data.id), native.id)
  report.scenarios.automaticOnboarding =
    "passed: identity and bearer credential verified independently"
  await dialog.locator("#account-check-in-redetect").click()
  const section = dialog.getByTestId(ids.accountFormSectionCheckIn)
  await expect(section.locator("#account-check-in-method")).toHaveText(
    /自动选择：慧慧云 签到/,
    { timeout: 120000 },
  )
  await expect(section).toContainText(native.status.locked_message.trim())
  const automatic = section.locator("#account-check-in-automatic-execution")
  await automatic.setChecked(false)
  await section.screenshot({
    path: path.join(directory, "locked-settings.png"),
    animations: "disabled",
  })
  const accountRow = (id) =>
    page.getByTestId(getAccountManagementListItemTestId(id))
  const readAccount = async (id) =>
    (await getAccounts(dev.serviceWorker)).find((account) => account.id === id)
  const assertSaved = (account, automaticExecutionEnabled) => {
    assert.equal(account.site_type, "sub2api")
    assert.equal(String(account.account_info.id), native.id)
    assert.equal(account.account_info.username, native.username)
    assert.equal(account.checkIn.selection.mode, "automatic")
    assert.equal(account.checkIn.selection.methodId, methodId)
    assert.equal(
      account.checkIn.automaticExecutionEnabled,
      automaticExecutionEnabled,
    )
    assert.equal(
      account.checkIn.methodKnowledge.methods[methodId].status
        .availabilityMessage,
      native.status.locked_message.trim(),
    )
  }
  await withUiCreatedAccount(
    dev.serviceWorker,
    async (name) => {
      await dialog.getByTestId(ids.siteNameInput).fill(name)
      await dialog.getByTestId(ids.confirmAddButton).click()
      await expect(dialog).toBeHidden({ timeout: 60000 })
    },
    async (account) => {
      assertSaved(account, false)
      const row = accountRow(account.id)
      await row.getByTestId(ids.rowEditButton).click()
      await expect(dialog.getByTestId(ids.userIdInput)).toHaveValue(native.id)
      await expect(section.locator("#account-check-in-method")).toHaveText(
        /自动选择：慧慧云 签到/,
      )
      await expect(section).toContainText(native.status.locked_message.trim())
      await section.screenshot({
        path: path.join(directory, "saved-settings.png"),
        animations: "disabled",
      })
      await automatic.setChecked(true)
      await dialog.getByTestId(ids.confirmAddButton).click()
      await expect(dialog).toBeHidden({ timeout: 60000 })
      await expect
        .poll(
          async () =>
            (await readAccount(account.id))?.checkIn.automaticExecutionEnabled,
        )
        .toBe(true)
      assertSaved(await readAccount(account.id), true)
      report.scenarios.persistenceAndAutomaticToggle = "passed"
      const beforeRefresh = (await readAccount(account.id)).last_sync_time
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await page.getByTestId(ids.rowRefreshMenuItem).click()
      await expect
        .poll(async () => (await readAccount(account.id))?.last_sync_time, {
          timeout: 60000,
        })
        .toBeGreaterThan(beforeRefresh)
      assertSaved(await readAccount(account.id), true)
      report.scenarios.refresh = "passed"
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await page.getByTestId(ids.rowQuickCheckinMenuItem).click()
      const readResult = () =>
        dev.serviceWorker.evaluate(async (id) => {
          const result = await chrome.storage.local.get("autoCheckin_status")
          const value =
            typeof result.autoCheckin_status === "string"
              ? JSON.parse(result.autoCheckin_status)
              : result.autoCheckin_status
          return value?.perAccount?.[id]
        }, account.id)
      await expect
        .poll(async () => (await readResult())?.status, { timeout: 60000 })
        .toBe("skipped")
      report.execution = await readResult()
      assert.equal(
        (await readResult()).rawMessage,
        native.status.locked_message.trim(),
      )
      report.scenarios.lockedExecution =
        "passed: skipped with native explanation"
      await page.evaluate(() => {
        location.hash = "autoCheckin"
      })
      await page
        .getByPlaceholder("搜索账号名称、ID 或结果信息...")
        .fill(account.site_name)
      const resultRow = page
        .getByRole("row")
        .filter({ hasText: account.site_name })
      await expect(resultRow).toContainText(
        native.status.locked_message.trim(),
        { timeout: 30000 },
      )
      await expect(
        page.getByRole("button", { name: "关闭", exact: true }),
      ).toHaveCount(0, { timeout: 15000 })
      await page.getByRole("table").screenshot({
        path: path.join(directory, "locked-result.png"),
        animations: "disabled",
      })
      assert.equal(posts, 0, "Locked flow must never submit a claim")
      report.scenarios.noCheckinMutation = "passed"
    },
  )
  report.result = "passed for locked-account scope; fresh grant remains blocked"
} catch (error) {
  errors.push(error)
  report.error = error?.message ?? String(error)
  if (page) {
    try {
      const body = await page
        .locator("body")
        .innerText()
        .catch(() => "Page unavailable")
      await fs.writeFile(path.join(directory, "failure-dom.txt"), body)
    } catch (error) {
      errors.push(error)
    }
  }
} finally {
  try {
    report.requests = { checkinPosts: posts, statusReads: reads }
    await fs.writeFile(
      path.join(directory, "report.json"),
      JSON.stringify(report, null, 2),
    )
  } catch (error) {
    errors.push(error)
  } finally {
    dev.context.off("request", observe)
    if (
      await page
        ?.getByTestId(ids.accountDialog)
        .isVisible()
        .catch(() => false)
    )
      await closeAccountDraft(page).catch(() => {})
    await page?.close().catch((error) => errors.push(error))
    await probe?.close().catch((error) => errors.push(error))
    await dev.close().catch((error) => errors.push(error))
  }
}
if (errors.length === 1) throw errors[0]
if (errors.length > 1)
  throw new AggregateError(errors, "Huihui live check-in run failed")
console.log(report.result)
