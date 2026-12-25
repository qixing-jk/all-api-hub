#!/usr/bin/env node
// Run with --isolate against the current dev build, or add --prod for release-like
// acceptance. Uses synthetic saved accounts and does not invoke check-in execution.
// Add --zh to capture the same workflow in Simplified Chinese.
import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { createExtensionWorkerEvaluator } from "../e2e/utils/extensionWorkerEvaluator.ts"
import { ACCOUNT_LOGIN_PROVIDERS } from "../src/constants/accountLogin.ts"
import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "../src/constants/checkIn.ts"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "../src/features/AccountManagement/testIds.ts"
import { SITE_TYPES } from "../src/services/accountSiteDefinitions/identifiers.ts"
import { AUTO_CHECKIN_STORAGE_KEYS } from "../src/services/core/storageKeys.ts"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
} from "../src/types/autoCheckin.ts"
import { connectWorktreeExtension } from "./cdp/client.mjs"
import { applyIsolateFlag, isIsolatedDevProfile } from "./cdp/dev-profile.mjs"
import { createCdpRunDirectory } from "./cdp/run-directory.mjs"
import {
  getAccounts,
  withStoredValue,
  withTemporaryAccount,
} from "./cdp/sandbox.mjs"
import { openExtensionPage } from "./cdp/ui-driver.mjs"
import { loadLocalEnv } from "./utils/local-env.mjs"

loadLocalEnv()
applyIsolateFlag(process.argv)
assert.ok(isIsolatedDevProfile(), "Use a worktree-local profile")
const evidenceDir = await createCdpRunDirectory(
  "account-login-guidance",
  "cdp-login-guidance",
)
const language = process.argv.includes("--zh") ? "zh-CN" : "en"
const production = process.argv.includes("--prod")
const { login: loginCopy } = JSON.parse(
  await fs.readFile(
    new URL(`../src/locales/${language}/accountDialog.json`, import.meta.url),
    "utf8",
  ),
)
const extensionPath = path.resolve(
  production ? ".output/chrome-mv3" : ".output/chrome-mv3-dev",
)
const dev = await connectWorktreeExtension({ extensionPath })
const cases = [
  {
    origin: "https://xingya.site",
    methodId: AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn,
    title: loginCopy.sessionCheckInTitle,
  },
  {
    origin: "https://runanytime.hxi.me",
    methodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
    title: loginCopy.nativeCheckInTitle,
  },
]
/** A confirmed method with scheduling disabled throughout the UI check. */
function detectedCheckIn(methodId) {
  return {
    automaticExecutionEnabled: false,
    selection: { mode: CHECK_IN_SELECTION_MODES.Manual, methodId },
    methodKnowledge: {
      methods: {
        [methodId]: {
          detection: {
            outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
            evidence: {
              source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
              observedAt: Date.now(),
            },
          },
        },
      },
    },
  }
}

const results = []
let page
try {
  page = await openExtensionPage({
    context: dev.context,
    extensionId: dev.extensionId,
    route: "options.html#account",
    language,
    viewport: { width: 1440, height: 1000 },
    dismissUpdateLog: true,
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await createExtensionWorkerEvaluator(
    dev.context,
    dev.extensionId,
  )
  const openEditor = async (accountId) => {
    const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
    await row.waitFor({ state: "visible", timeout: 30000 })
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    return dialog
  }
  const closeEditor = (dialog) =>
    dialog
      .getByRole("button", {
        name: language === "zh-CN" ? "关闭" : "Close",
        exact: true,
      })
      .click()

  for (const scenario of cases) {
    const [site] = scenario.methodId.split(":")
    const capture = (section, state) =>
      section.screenshot({
        path: path.join(evidenceDir, `${site}-${state}.png`),
        animations: "disabled",
      })
    await withTemporaryAccount(
      worker,
      {
        configVersion: 8,
        site_name: `Login guidance ${scenario.methodId}`,
        site_url: scenario.origin,
        site_type: SITE_TYPES.NEW_API,
        authType: "access_token",
        account_info: {
          id: "811",
          username: "guidance-fixture",
          access_token: "guidance-fixture-not-a-credential",
        },
        checkIn: detectedCheckIn(scenario.methodId),
      },
      async (fixture) => {
        await page.setViewportSize({ width: 1440, height: 1000 })
        await page.reload({ waitUntil: "domcontentloaded" })
        const dialog = await openEditor(fixture.id)
        const section = dialog.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
        )
        const loginSection = dialog.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
        )
        await expect(
          section.getByText(scenario.title, { exact: true }),
        ).toBeVisible({ timeout: 60000 })
        const method = loginSection.getByRole("combobox", {
          name: loginCopy.method,
          exact: true,
        })
        await expect(method).toHaveText(loginCopy.notConfigured)
        await expect(
          loginSection.getByRole("button", { name: loginCopy.viewEvidence }),
        ).toHaveCount(0)
        await capture(loginSection, "login-unconfigured")
        await capture(section, "missing")
        await section
          .getByRole("button", { name: loginCopy.configure, exact: true })
          .click()
        await expect(method).toBeFocused()
        await method.click()
        await page
          .getByRole("option", { name: "Linux DO", exact: true })
          .click()
        await dialog
          .getByRole("button", {
            name: language === "zh-CN" ? "保存更改" : "Save Changes",
            exact: true,
          })
          .click()
        await expect(dialog).toBeHidden()
        await expect
          .poll(
            async () =>
              (await getAccounts(worker)).find((a) => a.id === fixture.id)
                ?.login?.methodId,
          )
          .toBe("linuxdo")
        await openEditor(fixture.id)
        await expect(method).toHaveText("Linux DO")
        await expect(
          section.getByRole("button", {
            name: loginCopy.change,
            exact: true,
          }),
        ).toBeVisible()
        await capture(section, "configured")
        await capture(loginSection, "login-saved")
        await page.setViewportSize({ width: 390, height: 844 })
        await section
          .getByRole("button", { name: loginCopy.change, exact: true })
          .click()
        await expect(method).toBeFocused()
        await page.bringToFront()
        await expect(loginSection).not.toHaveClass(/ring-theme-500/)
        await capture(loginSection, "mobile")
        await closeEditor(dialog)
        results.push({
          methodId: scenario.methodId,
          configurationSavedAndReopened: true,
          desktopAndMobileFocus: true,
        })
      },
    )
  }

  const resultScenario = {
    configVersion: 9,
    site_name: "Login guidance check-in result",
    site_url: "https://agentrouter.org",
    site_type: SITE_TYPES.NEW_API,
    login: { methodId: ACCOUNT_LOGIN_PROVIDERS.LinuxDo },
    checkIn: detectedCheckIn(AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn),
    authType: "cookie",
    account_info: { id: "guidance-result" },
  }
  await withTemporaryAccount(worker, resultScenario, async (fixture) => {
    const result = {
      accountId: fixture.id,
      accountName: fixture.site_name,
      status: CHECKIN_RESULT_STATUS.FAILED,
      reasonCode: AUTO_CHECKIN_SKIP_REASON.AUTHENTICATION_REQUIRED,
      rawMessage: "Synthetic acceptance result",
      timestamp: Date.now(),
    }
    await withStoredValue(
      worker,
      AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      { perAccount: { [fixture.id]: result } },
      async () => {
        await page.reload({ waitUntil: "domcontentloaded" })
        const dialog = await openEditor(fixture.id)
        const loginSection = dialog.getByTestId(
          ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
        )
        await expect(
          loginSection.getByText("Synthetic acceptance result", {
            exact: true,
          }),
        ).toBeVisible()
        await loginSection
          .getByRole("button", { name: loginCopy.change, exact: true })
          .click()
        await expect(
          loginSection.getByRole("combobox", { name: loginCopy.method }),
        ).toBeFocused()
        await loginSection
          .getByRole("button", { name: loginCopy.viewEvidence })
          .click()
        await expect(
          loginSection.getByText(loginCopy.evidenceExplanation),
        ).toBeVisible()
        await loginSection.screenshot({
          path: path.join(evidenceDir, "check-in-result.png"),
          animations: "disabled",
        })
        await closeEditor(dialog)
      },
    )
  })

  results.push({ persistedCheckInResult: true })
  await fs.writeFile(
    path.join(evidenceDir, "result.json"),
    JSON.stringify(
      {
        extensionId: dev.extensionId,
        browserVersion: await dev.browser.version(),
        language,
        buildMode: production ? "production" : "development",
        extensionPath,
        fixture:
          "Configuration UI only; synthetic credentials; no check-in execution invoked",
        results,
        cleanup: "Temporary accounts removed by shared storage-lock helper",
      },
      null,
      2,
    ),
  )
  console.log(JSON.stringify({ evidenceDir, results }))
} finally {
  await page?.close().catch(() => {})
  await dev.close()
}
