import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { collectCleanupError } from "../e2e/utils/scenarioErrors.ts"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "../src/features/AccountManagement/testIds.ts"
import { connectWorktreeExtension } from "./cdp/client.mjs"
import { applyIsolateFlag } from "./cdp/dev-profile.mjs"
import { captureEvidenceProvenance } from "./cdp/evidence-provenance.mjs"
import { runLiveSuites } from "./cdp/live-suites.mjs"
import { configureExtensionPage, createUiCapture } from "./cdp/ui-driver.mjs"
import { UI_SCENARIO_STATUSES as statuses } from "./cdp/ui-scenarios.mjs"
import {
  assertAccountDetectionOutcome,
  detectAccountSiteType,
  openAccountAddDialog,
} from "./flows/auto-detect.mjs"
import { cleanupVcAccount } from "./suites/vc/accountCleanup.mjs"
import { runVcExecutionAcceptance } from "./suites/vc/execution.mjs"
import {
  VC_ACCEPTANCE_CASES as cases,
  getVcAcceptanceCases,
  summarizeVcAcceptanceCoverage,
} from "./suites/vcCoverage.ts"
import { loadLocalEnv } from "./utils/local-env.mjs"

loadLocalEnv()
applyIsolateFlag(process.argv)
for (const arg of process.argv.slice(2))
  assert(
    ["--isolate", "--execute"].includes(arg) || arg.startsWith("--suite="),
    `Unknown argument: ${arg}`,
  )
const execute = process.argv.includes("--execute")
const expectedId = process.env.VC_EXPECTED_USER_ID
const target = "https://sub.vcnovb.cn"
const method = "vc:daily-checkin"
const extensionPath = path.resolve(".output/chrome-mv3-dev")
const environment = { targetUrl: target, execute, extensionPath }

/** Keep case evidence and resources inside the shared harness's run directory. */
async function runAcceptance({ evidenceDir }) {
  const output = path.join(evidenceDir, "vc")
  await fs.mkdir(output, { recursive: true })
  const result = {
    target,
    execute,
    coverage: {},
    screenshots: [],
    cleanupErrors: [],
  }
  let dev, page
  try {
    dev = await connectWorktreeExtension({ extensionPath })
    environment.extensionId = dev.extensionId
    page = await dev.context.newPage()
    await runAcceptanceOnPage(dev, page, output, result)
  } catch (error) {
    result.error ??= error.message
  }
  const browserCleanupError = await collectCleanupError(
    [
      async () => {
        await page?.close()
      },
      async () => {
        await dev?.browser.close()
      },
    ],
    "VC browser cleanup failed",
  )
  if (browserCleanupError)
    result.cleanupErrors.push(browserCleanupError.message)
  result.coverage[cases.Cleanup] = result.cleanupErrors.length
    ? {
        status: statuses.Failed,
        reason: "Resource cleanup failed; see vc/report.json",
      }
    : dev
      ? { status: statuses.Passed }
      : { status: statuses.NotRun, reason: "No browser connection opened" }
  try {
    result.coverage[cases.Evidence] = { status: statuses.Passed }
    await fs.writeFile(
      path.join(output, "report.json"),
      JSON.stringify(result, null, 2),
    )
  } catch {
    result.coverage[cases.Evidence] = {
      status: statuses.Failed,
      reason: "Could not write VC evidence",
    }
  }
  return {
    coverage: summarizeVcAcceptanceCoverage(
      execute,
      result.coverage,
      result.error ? "VC acceptance failed; see vc/report.json" : undefined,
    ),
  }
}

/** Exercise VC through the ordinary extension and retain protocol corroboration. */
async function runAcceptanceOnPage(dev, page, output, result) {
  const runName = `VC acceptance ${randomUUID()}`
  const passed = (id) => {
    result.coverage[id] = { status: statuses.Passed }
  }
  const blocked = (id, reason) => {
    result.coverage[id] = { status: statuses.Blocked, reason }
  }
  const capture = createUiCapture({
    page,
    directory: output,
    screenshots: result.screenshots,
  })
  const requests = [],
    responses = [],
    pending = []
  const expectStatusRequest = (from) =>
    expect
      .poll(
        () => requests.slice(from).some((request) => request.method === "GET"),
        {
          message:
            "Observe a VC status GET before interpreting the request trace",
        },
      )
      .toBe(true)
  let savedId,
    saveSubmitted = false,
    readAccount
  const onRequest = (request) => {
    const url = new URL(request.url())
    if (url.origin === target && url.pathname === "/api/v1/user/checkin")
      requests.push({
        method: request.method(),
        path: url.pathname,
        at: Date.now(),
      })
  }
  const onResponse = (response) => {
    const url = new URL(response.url())
    if (url.origin === target && url.pathname === "/api/v1/user/checkin")
      pending.push(
        response
          .json()
          .then((body) =>
            responses.push({
              method: response.request().method(),
              status: response.status(),
              body,
            }),
          )
          .catch(() => {}),
      )
  }
  dev.context.on("request", onRequest)
  dev.context.on("response", onResponse)
  try {
    result.browser = dev.browser.version()
    result.extensionId = dev.extensionId
    const site = dev.context
      .pages()
      .find((p) => p.url().startsWith(target + "/"))
    assert(
      site,
      "Prepare an authenticated VC website tab in the verified development profile",
    )
    const identity = await site.evaluate(async () => {
      const r = await fetch("/api/v1/auth/me", {
        credentials: "omit",
        redirect: "error",
        headers: {
          Authorization: "Bearer " + localStorage.getItem("auth_token"),
        },
      })
      const b = await r.json()
      return { status: r.status, id: String(b.data?.id ?? b.data?.user?.id) }
    })
    assert.equal(identity.status, 200)
    assert.equal(identity.id, expectedId)
    await configureExtensionPage(page, {
      language: "en",
      viewport: { width: 1500, height: 1150 },
      dismissUpdateLog: true,
    })
    await page.goto(
      `chrome-extension://${dev.extensionId}/options.html#account`,
      { waitUntil: "domcontentloaded", timeout: 120000 },
    )
    await page
      .getByTestId(ids.addAccountButton)
      .or(page.getByTestId(ids.emptyStateAddAccountButton))
      .first()
      .waitFor({ timeout: 120000 })
    readAccount = (ownedOnly = true, accountPage = page) =>
      accountPage.evaluate(
        async ({ target, expectedId, name }) => {
          const raw = (await browser.storage.local.get("site_accounts"))
            .site_accounts
          const accounts =
            (typeof raw === "string" ? JSON.parse(raw) : raw)?.accounts ?? []
          const account = accounts.find(
            (a) =>
              a.site_url === target &&
              String(a.account_info.id) === expectedId &&
              (!name || a.site_name === name),
          )
          return account
            ? {
                id: account.id,
                siteType: account.site_type,
                checkIn: account.checkIn,
                health: account.health,
              }
            : undefined
        },
        { target, expectedId, name: ownedOnly ? runName : undefined },
      )
    assert(
      !(await readAccount(false)),
      "Use a clean profile; do not overwrite an existing VC account",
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
    result.detectedCredential = await page.evaluate(
      async ({ target, inputId }) => {
        const token = document.querySelector(
          `[data-testid="${inputId}"]`,
        )?.value
        if (!token) return { valid: false }
        const response = await fetch(`${target}/api/v1/auth/me`, {
          credentials: "omit",
          redirect: "error",
          headers: { Authorization: `Bearer ${token}` },
        })
        const body = await response.json()
        return {
          status: response.status,
          id: String(body.data?.id ?? body.data?.user?.id),
        }
      },
      { target, inputId: ids.accessTokenInput },
    )
    assert.equal(result.detectedCredential.status, 200)
    assert.equal(result.detectedCredential.id, expectedId)
    passed(cases.Onboarding)
    const section = dialog.getByTestId(ids.accountFormSectionCheckIn)
    await section.scrollIntoViewIfNeeded()
    const detect = section.getByRole("button", {
      name: /^(Detect method|Re-detect check-in method)$/,
    })
    const firstDetection = requests.length
    await detect.click()
    await expect(detect).not.toHaveAttribute("aria-busy", "true", {
      timeout: 90000,
    })
    await expect(section).toContainText(
      "Automatic selection: VC daily check-in",
      { timeout: 90000 },
    )
    await expect(section).toContainText("gift wallet")
    await capture("detected-method", section)
    await expectStatusRequest(firstDetection)
    assert.equal(requests.filter((r) => r.method === "POST").length, 0)
    passed(cases.Discovery)
    const automatic = section.locator("#account-check-in-automatic-execution")
    if ((await automatic.getAttribute("aria-checked")) !== String(execute))
      await automatic.click()
    await dialog.getByTestId(ids.siteNameInput).fill(runName)
    saveSubmitted = true
    await dialog.getByTestId(ids.confirmAddButton).click()
    await dialog.waitFor({ state: "hidden", timeout: 60000 })
    await expect.poll(async () => Boolean(await readAccount())).toBe(true)
    savedId = (await readAccount()).id
    assert.equal((await readAccount()).siteType, "sub2api")
    result.persistedCredential = await page.evaluate(
      async ({ target, savedId }) => {
        const raw = (await browser.storage.local.get("site_accounts"))
          .site_accounts
        const account = (
          typeof raw === "string" ? JSON.parse(raw) : raw
        )?.accounts?.find((a) => a.id === savedId)
        const token = account?.account_info?.access_token
        if (!token) return { valid: false }
        const response = await fetch(`${target}/api/v1/auth/me`, {
          credentials: "omit",
          redirect: "error",
          headers: { Authorization: `Bearer ${token}` },
        })
        const body = await response.json()
        return {
          status: response.status,
          id: String(body.data?.id ?? body.data?.user?.id),
          authType: account.authType,
        }
      },
      { target, savedId },
    )
    assert.equal(result.persistedCredential.status, 200)
    assert.equal(result.persistedCredential.id, expectedId)
    assert.equal(result.persistedCredential.authType, "access_token")
    const keyPrompt = page.getByRole("dialog", {
      name: /^(Create API Key|创建 API Key|创建 API 密钥)$/,
    })
    await page.addLocatorHandler(keyPrompt, () =>
      keyPrompt.getByRole("button", { name: /^(Cancel|取消)$/ }).click(),
    )
    const row = page.getByTestId(getAccountManagementListItemTestId(savedId))
    await row.hover()
    await row.getByTestId(ids.rowEditButton).click()
    await dialog.waitFor({ state: "visible" })
    await section.scrollIntoViewIfNeeded()
    await expect(section).toContainText(
      "Automatic selection: VC daily check-in",
    )
    await expect(automatic).toHaveAttribute("aria-checked", String(execute))
    assert.equal((await readAccount()).checkIn.selection.methodId, method)
    await capture("saved-method", section)
    passed(cases.SaveReopen)
    const redetection = requests.length
    await detect.click()
    await expect(detect).not.toHaveAttribute("aria-busy", "true", {
      timeout: 90000,
    })
    await expect(
      section.getByText("An available check-in method was detected.", {
        exact: true,
      }),
    ).toBeVisible()
    await expect(section).toContainText(
      "Automatic selection: VC daily check-in",
    )
    await expect(automatic).toHaveAttribute("aria-checked", String(execute))
    await expectStatusRequest(redetection)
    await dialog.getByTestId(ids.confirmAddButton).click()
    await dialog.waitFor({ state: "hidden", timeout: 60000 })
    passed(cases.Redetection)
    if (execute)
      await runVcExecutionAcceptance({
        page,
        site,
        savedId,
        row,
        trace: { requests, responses, pending, expectStatusRequest },
        result,
        passed,
        blocked,
        capture,
      })
  } catch (error) {
    result.error = error.message
    await capture("failure").catch(() => {})
  } finally {
    try {
      if (saveSubmitted) {
        await cleanupVcAccount({ dev, page, savedId, readAccount })
      }
    } catch (error) {
      result.cleanupErrors.push(error.message)
    }
    await Promise.allSettled(pending)
    dev.context.off("request", onRequest)
    dev.context.off("response", onResponse)
    if (!execute) {
      if (requests.some((r) => r.method === "POST"))
        result.coverage[cases.ReadOnly] = {
          status: statuses.Failed,
          reason: "Read-only acceptance submitted a claim",
        }
      else if (!result.error) passed(cases.ReadOnly)
    }
    await fs.writeFile(
      path.join(output, "network.json"),
      JSON.stringify({ requests, responses }, null, 2),
    )
  }
}

await runLiveSuites({
  suite:
    process.argv.find((arg) => arg.startsWith("--suite="))?.slice(8) ?? "all",
  evidenceDir: path.resolve(".scratch/vc-checkin/artifacts"),
  environment,
  prepareRunDirectory: async () => {
    environment.provenance = await captureEvidenceProvenance({ extensionPath })
  },
  suites: [
    {
      id: "vc",
      covers: getVcAcceptanceCases(execute),
      prerequisite: () =>
        expectedId
          ? undefined
          : "Set VC_EXPECTED_USER_ID from an independently verified native session",
      run: runAcceptance,
    },
  ],
})
