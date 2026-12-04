import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { runScenarioWithCleanup } from "../e2e/utils/scenarioErrors.ts"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "../src/features/AccountManagement/testIds.ts"
import { connectWorktreeExtension } from "./cdp/client.mjs"
import { applyIsolateFlag, isIsolatedDevProfile } from "./cdp/dev-profile.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { configureExtensionPage, createUiCapture } from "./cdp/ui-driver.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
  openAccountAddDialog,
} from "./flows/auto-detect.mjs"
import {
  findOwnedAccount,
  guardCheckInPosts,
  observeCheckInRequests,
  summarizeCheckInEnvelope,
  walletMatchesGrant,
} from "./suites/tokenfuture/evidence.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

loadLocalEnv()
applyIsolateFlag(process.argv)
assert(
  isIsolatedDevProfile() || process.env.AAH_DEV_PROFILE_DIR,
  "Tokenfuture check-in requires the default worktree-local profile or an explicit AAH_DEV_PROFILE_DIR",
)
const args = process.argv.slice(2)
for (const arg of args)
  assert(
    ["--isolate", "--execute", "--expect-already-checked"].includes(arg) ||
      arg.startsWith("--suite="),
    `Unknown argument: ${arg}`,
  )
const execute = args.includes("--execute")
const expectAlready = args.includes("--expect-already-checked")
assert(!expectAlready || execute, "--expect-already-checked requires --execute")
const expectedId = process.env.TOKENFUTURE_EXPECTED_USER_ID
assert(
  expectedId,
  "Set TOKENFUTURE_EXPECTED_USER_ID to the independently verified website identity",
)
const target = "https://tokenfuture.si"
const nativePageUrl = `${target}/custom/public-benefits`
const checkInEndpoint = `${target}/api/v1/user/checkin`
const method = "tokenfuture:daily-checkin"
const extensionPath = path.resolve(".output/chrome-mv3-dev")
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim()

async function acceptance({ evidenceDir }) {
  const output = path.join(evidenceDir, "onboarding-checkin")
  await fs.mkdir(output)
  const report = {
    target,
    execute,
    expectedId,
    source: {
      gitHead: git("rev-parse", "HEAD"),
      dirty: Boolean(git("status", "--porcelain")),
      ...(!git("diff", "--name-only") &&
      !git("ls-files", "--others", "--exclude-standard")
        ? { tree: git("write-tree") }
        : {}),
      extensionPath,
    },
    screenshots: [],
    cleanupErrors: [],
    coverage: {
      onboarding: "pending",
      independentCredential: "pending",
      discovery: "pending",
      saveReopen: "pending",
      claim: "not-run",
      repeat: "not-run",
      readback: "not-run",
      cleanup: "pending",
    },
  }
  const dev = await connectWorktreeExtension({
    extensionPath,
  })
  report.browser = dev.browser.version()
  report.extensionId = dev.extensionId
  const network = observeCheckInRequests(dev.context, checkInEndpoint)
  const runName = `TokenFuture acceptance ${randomUUID()}`
  let page, nativePage, capture, removePostGuard
  let allowNextClaim = false
  let restoreAutomaticExecution = false
  const optionsUrl = `chrome-extension://${dev.extensionId}/options.html`
  const openAutomationSetting = async () => {
    await page.goto(`${optionsUrl}?tab=checkinRedeem#basic`, {
      waitUntil: "domcontentloaded",
    })
    const control = page.locator("#auto-checkin-enable").getByRole("switch")
    await expect(control).toBeVisible({ timeout: 30000 })
    return control
  }
  let savedId,
    submitted = false,
    readAccountIndex,
    readOwnedAccount
  const native = async (site, endpoint) =>
    site.evaluate(async (endpoint) => {
      const r = await fetch(endpoint, {
        redirect: "error",
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + localStorage.getItem("auth_token"),
        },
      })
      return { status: r.status, body: await r.json() }
    }, endpoint)
  async function runScenario() {
    try {
      removePostGuard = await guardCheckInPosts(
        dev.context,
        checkInEndpoint,
        () => {
          const allowed = allowNextClaim
          allowNextClaim = false
          return allowed
        },
      )
      page = await dev.context.newPage()
      capture = createUiCapture({
        page,
        directory: output,
        screenshots: report.screenshots,
      })
      const site = (nativePage = await dev.context.newPage())
      await site.goto(nativePageUrl, { waitUntil: "domcontentloaded" })
      assert(
        new URL(site.url()).origin === target,
        "The prepared native session must stay on the TokenFuture origin",
      )
      const nativeStatus = async () => {
        const status = await native(site, "/api/v1/user/checkin?history_page=1")
        return {
          status: status.status,
          body: summarizeCheckInEnvelope(status.body),
        }
      }
      const identity = await native(site, "/api/v1/auth/me")
      assert.equal(identity.status, 200)
      assert.equal(String(identity.body.data.id), expectedId)
      report.before = {
        balance: identity.body.data.balance,
        status: await nativeStatus(),
      }
      const assertAlreadyChecked = async () => {
        const state = await nativeStatus()
        assert.equal(
          state.body.data?.checked_in,
          true,
          "The no-POST check requires an already-checked day",
        )
      }
      if (expectAlready)
        assert.equal(
          report.before.status.body.data?.checked_in,
          true,
          "The configured account has no completed check-in today",
        )
      await configureExtensionPage(page, {
        language: "en",
        viewport: { width: 1500, height: 1100 },
        dismissUpdateLog: true,
      })
      await page.emulateMedia({ reducedMotion: "reduce" })
      if (execute) {
        const automatic = await openAutomationSetting()
        restoreAutomaticExecution =
          (await automatic.getAttribute("aria-checked")) === "true"
        if (restoreAutomaticExecution) await automatic.click()
        await expect(automatic).toHaveAttribute("aria-checked", "false")
      }
      await page.goto(`${optionsUrl}#account`, {
        waitUntil: "domcontentloaded",
        timeout: 120000,
      })
      readAccountIndex = () =>
        page.evaluate(async () => {
          const raw = (await browser.storage.local.get("site_accounts"))
            .site_accounts
          const accounts =
            (typeof raw === "string" ? JSON.parse(raw) : raw)?.accounts ?? []
          return accounts.map(
            ({
              id,
              site_name,
              site_url,
              site_type,
              account_info,
              checkIn,
            }) => ({
              id,
              site_name,
              site_url,
              site_type,
              account_info: { id: account_info.id },
              methodId: checkIn?.selection?.methodId,
            }),
          )
        })
      await page
        .getByTestId(ids.addAccountButton)
        .or(page.getByTestId(ids.emptyStateAddAccountButton))
        .first()
        .waitFor({ timeout: 120000 })
      const existingAccounts = await readAccountIndex()
      assert(
        !existingAccounts.some(
          (account) =>
            account.site_url === target &&
            String(account.account_info.id) === expectedId,
        ),
        "Preserve existing accounts; use a clean target profile",
      )
      const baselineIds = new Set(existingAccounts.map((account) => account.id))
      readOwnedAccount = async () =>
        findOwnedAccount(
          await readAccountIndex(),
          baselineIds,
          runName,
          target,
          expectedId,
        )
      const dialog = await openAccountAddDialog({ page, targetUrl: target })
      await detectAccountSiteType({
        page,
        expectedType: "sub2api",
        timeoutMs: 90000,
      })
      await assertAccountDetectionOutcome({
        page,
        expectedType: "sub2api",
        fields: { userIdInput: expectedId },
        saveState: "enabled",
      })
      // Node fetch uses an independent cookie-free context without header logs.
      const token = await dialog.getByTestId(ids.accessTokenInput).inputValue()
      assert(token, "Detection must supply the existing account credential")
      let independentIdentity
      try {
        const identityResponse = await fetch(`${target}/api/v1/auth/me`, {
          headers: { Authorization: `Bearer ${token}` },
          redirect: "error",
          signal: AbortSignal.timeout(30000),
        })
        if (identityResponse.ok)
          independentIdentity = String((await identityResponse.json()).data.id)
      } catch {
        throw new Error("Independent bearer identity request failed")
      }
      assert(
        independentIdentity === expectedId,
        "Detected bearer identity must match the prepared session",
      )
      report.coverage.independentCredential = "passed"
      report.coverage.onboarding = "passed"
      const section = dialog.getByTestId(ids.accountFormSectionCheckIn)
      await section.scrollIntoViewIfNeeded()
      const detect = section.getByRole("button", {
        name: /^(Detect method|Re-detect check-in method)$/,
      })
      await detect.click()
      await expect(detect).not.toHaveAttribute("aria-busy", "true", {
        timeout: 90000,
      })
      await expect(section).toContainText(
        "Automatic selection: TokenFuture daily check-in",
        { timeout: 90000 },
      )
      await capture("detected-method", section)
      report.coverage.discovery = "passed"
      assert.equal(network.posts().length, 0, "Discovery must be read-only")
      const automatic = section.locator("#account-check-in-automatic-execution")
      if ((await automatic.getAttribute("aria-checked")) !== String(execute))
        await automatic.click()
      await dialog.getByTestId(ids.siteNameInput).fill(runName)
      submitted = true
      await dialog.getByTestId(ids.confirmAddButton).click()
      await dialog.waitFor({ state: "hidden", timeout: 60000 })
      await expect
        .poll(async () => Boolean(await readOwnedAccount()), { timeout: 30000 })
        .toBe(true)
      const saved = await readOwnedAccount()
      savedId = saved.id
      assert.equal(saved.site_type, "sub2api")
      assert.equal(String(saved.account_info.id), expectedId)
      const keyPrompt = page.getByRole("dialog", {
        name: /^(Create API Key|创建 API Key|创建 API 密钥)$/,
      })
      await page.addLocatorHandler(keyPrompt, async () => {
        await keyPrompt.getByRole("button", { name: /^(Cancel|取消)$/ }).click()
      })
      assert.equal(saved.methodId, method)
      const row = page.getByTestId(getAccountManagementListItemTestId(savedId))
      await row.hover()
      await row.getByTestId(ids.rowEditButton).click()
      await section.scrollIntoViewIfNeeded()
      await expect(section).toContainText(
        "Automatic selection: TokenFuture daily check-in",
      )
      await expect(automatic).toHaveAttribute("aria-checked", String(execute))
      await capture("saved-method", section)
      report.coverage.saveReopen = "passed"
      await dialog.getByTestId(ids.confirmAddButton).click()
      await dialog.waitFor({ state: "hidden", timeout: 60000 })
      if (execute) {
        const readResult = () =>
          page.evaluate(async (id) => {
            const raw = (await browser.storage.local.get("autoCheckin_status"))
              .autoCheckin_status
            const result = (typeof raw === "string" ? JSON.parse(raw) : raw)
              ?.perAccount?.[id]
            if (result) {
              const { status, reasonCode, timestamp, awards } = result
              return { status, reasonCode, timestamp, awards }
            }
          }, savedId)
        const run = async (requiresCompletedDay) => {
          const before = JSON.stringify(await readResult())
          await page.evaluate(() => {
            location.hash = "account"
          })
          await page.reload({ waitUntil: "domcontentloaded" })
          await row.waitFor({ timeout: 60000 })
          await row.hover()
          await row.getByTestId(ids.rowMoreActionsButton).click()
          if (requiresCompletedDay) await assertAlreadyChecked()
          allowNextClaim = !requiresCompletedDay
          try {
            await page.getByTestId(ids.rowQuickCheckinMenuItem).click()
            await expect
              .poll(async () => JSON.stringify(await readResult()), {
                timeout: 120000,
              })
              .not.toBe(before)
            return await readResult()
          } finally {
            allowNextClaim = false
          }
        }
        const captureResult = async (name, alreadyChecked) => {
          await page.evaluate(() => {
            location.hash = "autoCheckin"
          })
          await expect(
            page.getByTestId("auto-checkin-run-now-button"),
          ).toBeEnabled({ timeout: 30000 })
          await expect(
            page
              .getByRole("row")
              .filter({ has: page.getByText(runName, { exact: true }) }),
          ).toContainText(
            alreadyChecked
              ? /Already checked (?:in )?today/
              : "Check-in successful",
            { timeout: 30000 },
          )
          await capture(name)
        }
        report.first = await run(expectAlready)
        await network.flush()
        const firstPosts = network.posts()
        if (expectAlready) {
          assert(
            report.first.status === "already_checked" ||
              report.first.reasonCode === "already_checked_today",
          )
          assert.equal(firstPosts.length, 0)
          report.coverage.claim = "already-checked-no-post"
        } else {
          assert.equal(report.first.status, "success")
          assert.equal(firstPosts.length, 1)
          assert.equal(firstPosts[0].emptyJsonBody, true)
          assert.equal(firstPosts[0].body?.data?.already_checked_in, false)
          report.coverage.claim = "fresh-grant"
        }
        await captureResult("first-result", expectAlready)
        report.repeat = await run(true)
        assert(
          report.repeat.status === "already_checked" ||
            report.repeat.reasonCode === "already_checked_today",
        )
        assert.equal(network.posts().length, firstPosts.length)
        report.coverage.repeat = "passed"
        const afterIdentity = await native(site, "/api/v1/auth/me")
        assert.equal(afterIdentity.status, 200)
        report.after = {
          status: await nativeStatus(),
          userId: String(afterIdentity.body.data.id),
          balance: afterIdentity.body.data.balance,
        }
        assert.equal(report.after.status.body.data.checked_in, true)
        assert.equal(report.after.userId, expectedId)
        if (!expectAlready) {
          const receipt = firstPosts[0].body.data.record
          assert(
            walletMatchesGrant(
              report.before.balance,
              report.after.balance,
              receipt.amount,
            ),
            "Native wallet change must match the grant",
          )
          assert(
            report.first.awards?.some(
              (a) => a.amount?.value === receipt.amount,
            ),
            "UI result must retain the granted amount",
          )
        }
        report.coverage.readback = "passed"
        await captureResult("checkin-results", true)
        await site.goto(nativePageUrl, {
          waitUntil: "domcontentloaded",
        })
        await site.getByText("Daily Check-in", { exact: true }).first().click()
        await site
          .getByText("Checked in today", { exact: true })
          .waitFor({ timeout: 30000 })
        await site.emulateMedia({ reducedMotion: "reduce" })
        await capture("native-checkin", site)
      }
      if (!execute)
        return {
          skipped: true,
          reason: "Read-only mode; fresh claim and repeat not selected",
        }
    } catch (error) {
      report.error = error.message
      await capture?.("failure").catch((failure) =>
        report.cleanupErrors.push("capture: " + failure.message),
      )
      throw error
    }
  }

  async function cleanupAccount() {
    report.coverage.cleanup = submitted ? "failed" : "not-needed"
    if (!savedId && submitted) {
      // A timed-out save may still complete; reconcile it without replaying.
      await expect
        .poll(
          async () => {
            savedId = (await readOwnedAccount())?.id
            return Boolean(savedId)
          },
          { timeout: 30000 },
        )
        .toBe(true)
    }
    if (savedId) {
      await page.keyboard.press("Escape")
      await page.evaluate(() => {
        location.hash = "account"
      })
      const row = page.getByTestId(getAccountManagementListItemTestId(savedId))
      await row.waitFor({ timeout: 30000 })
      await row.hover()
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await page.getByTestId(ids.rowDeleteMenuItem).click()
      await page.getByTestId(ids.deleteConfirmButton).click()
      await row.waitFor({ state: "hidden" })
      assert(
        !(await readAccountIndex()).some((account) => account.id === savedId),
        "Owned account cleanup failed",
      )
      report.coverage.cleanup = "passed"
    }
  }

  const recordCleanup = (finalizer) => async () => {
    try {
      await finalizer()
    } catch (error) {
      report.cleanupErrors.push(error.message)
      throw error
    }
  }
  return await runScenarioWithCleanup({
    run: runScenario,
    finalizers: [
      cleanupAccount,
      async () => {
        if (restoreAutomaticExecution && report.coverage.cleanup !== "failed") {
          const automatic = await openAutomationSetting()
          if ((await automatic.getAttribute("aria-checked")) !== "true")
            await automatic.click()
          await expect(automatic).toHaveAttribute("aria-checked", "true")
        }
      },
      async () => {
        await network.stop()
        const freshGrant = report.coverage.claim === "fresh-grant"
        if (!execute || expectAlready || freshGrant)
          assert.equal(
            network.posts().length,
            freshGrant ? 1 : 0,
            "Unexpected check-in POST count",
          )
      },
      async () => removePostGuard?.(),
      async () => page?.close(),
      async () => nativePage?.close(),
      async () => dev.close(),
      async () =>
        fs.writeFile(
          path.join(output, "network.json"),
          JSON.stringify(network.records, null, 2),
        ),
      async () => {
        await fs.writeFile(
          path.join(output, "report.json"),
          JSON.stringify(report, null, 2),
        )
        console.log(
          JSON.stringify({
            output,
            coverage: report.coverage,
            error: report.error,
            cleanupErrors: report.cleanupErrors,
          }),
        )
      },
    ].map(recordCleanup),
    cleanupMessage: "TokenFuture acceptance cleanup failed",
    failureMessage: "TokenFuture acceptance and cleanup failed",
  })
}

await runLiveSuites({
  suite: args.find((a) => a.startsWith("--suite="))?.slice(8) ?? "all",
  feature: "issue-1921-tokenfuture",
  scenario: expectAlready ? "cdp-completed" : "cdp-checkin",
  environment: { target, execute },
  suites: [
    {
      id: "onboarding-checkin",
      covers: [
        "normal-onboarding",
        "independent-credential-identity",
        "read-only-discovery",
        "save-reopen",
        expectAlready ? "already-checked-no-post" : "fresh-claim",
        "repeat-no-post",
        "native-readback",
        "owned-account-cleanup",
      ],
      run: acceptance,
    },
  ],
})
