import type { Page } from "@playwright/test"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test.use({ viewport: { width: 1360, height: 950 }, colorScheme: "light" })

for (const order of [
  "run-first",
  "verify-first",
  "did-not-participate",
] as const) {
  test(`classifies read-only check-in verification after a skipped run (${order})`, async ({
    context,
    extensionId,
    page,
  }, testInfo) => {
    const worker = await getServiceWorker(context)
    const methodId = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
    const siteUrl = "https://checkin-classification.example.invalid"
    const accountName = "Saved New API account"
    const accountId = "checkin-classification"
    const checked = order !== "did-not-participate"
    const requests: string[] = []
    const timeline: Record<string, unknown>[] = []

    await stubLlmMetadataIndex(context)
    await context.route(`${siteUrl}/api/user/checkin**`, async (route) => {
      const method = route.request().method()
      requests.push(method)
      await route.fulfill({
        status: method === "GET" ? 200 : 500,
        json: {
          success: method === "GET",
          data: { enabled: true, stats: { checked_in_today: checked } },
        },
      })
    })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
        notifyUiOnCompletion: false,
      },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: accountId,
        site_name: accountName,
        site_url: siteUrl,
        checkIn: {
          automaticExecutionEnabled: checked,
          selection: { mode: "manual", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
                status: {
                  outcome: "known",
                  today: checked ? "checked" : "not_checked",
                  availability: "enabled",
                  evidence: { source: "probe", observedAt: Date.now() },
                },
              },
            },
          },
        },
      }),
    ])
    await seedAutoCheckinStatus(worker, {
      lastRunAt: new Date().toISOString(),
      perAccount: {
        [accountId]: {
          accountId,
          accountName,
          methodId,
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reconciliation: CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.MANUAL_VERIFICATION_REQUIRED,
          timestamp: Date.now() - 1000,
        },
      },
    })

    const url = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`
    const row = (target: Page) =>
      target.getByRole("row").filter({ hasText: accountName })
    const verify = (target: Page) =>
      row(target).getByRole("button", { name: "Verify status" })
    const open = async (target: Page) => {
      await forceExtensionLanguage(target, "en")
      await target.emulateMedia({ reducedMotion: "reduce" })
      await target.goto(url)
      await waitForExtensionRoot(target)
      await expect(verify(target)).toBeVisible()
    }
    const readStatus = () =>
      getPlasmoStorageJsonValue<AutoCheckinStatus>(worker, "autoCheckin_status")
    const record = async (event: string) => {
      const status = await readStatus()
      const result = status?.perAccount?.[accountId]
      timeline.push({
        event,
        status: result?.status,
        reason: result?.reasonCode,
        summary: status?.summary,
        requests: [...requests],
      })
    }
    const capture = async (target: Page, name: string) => {
      if (!process.env.AAH_VISUAL_CAPTURE_DIR) return
      await target.evaluate(async () => {
        await document.fonts.ready
      })
      await target.screenshot({
        animations: "disabled",
        path: testInfo.outputPath(`${name}.png`),
      })
    }

    await open(page)
    const oldPage = await context.newPage()
    await open(oldPage)

    try {
      if (order === "verify-first") {
        await verify(page).click()
        await expect.poll(() => requests.length).toBe(1)
        await expect(verify(page)).toHaveCount(0)
        await record("first verification finished")
      }

      const expectedSkip = checked
        ? AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY
        : AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED
      await page.getByRole("button", { name: "Run now" }).click()
      await expect
        .poll(async () => (await readStatus())?.perAccount?.[accountId])
        .toMatchObject({ status: "skipped", reasonCode: expectedSkip })
      await expect(row(page)).toContainText(
        checked ? "Already checked in" : "Not executed",
      )
      await record("run skipped")
      await capture(page, "run-skipped")
      await expect(verify(oldPage)).toBeVisible()
      await capture(oldPage, "old-page")
      await verify(oldPage).click()
      await expect
        .poll(() => requests.length)
        .toBe(order === "verify-first" ? 2 : 1)
      await expect(verify(oldPage)).toHaveCount(0)
      await record("old-page verification finished")

      await oldPage.reload()
      await waitForExtensionRoot(oldPage)
      await expect(row(oldPage)).toBeVisible()
      await expect(
        oldPage.getByText("Execution summary", { exact: true }),
      ).toBeVisible()
      await capture(oldPage, "result-reopened")

      const status = await readStatus()
      expect(requests).toEqual(
        order === "verify-first" ? ["GET", "GET"] : ["GET"],
      )
      expect(status?.perAccount?.[accountId]).toMatchObject(
        checked
          ? { status: "already_checked" }
          : { status: "skipped", reasonCode: expectedSkip },
      )
      expect(status?.summary).toMatchObject(
        checked
          ? {
              successCount: 1,
              alreadyCheckedCount: 1,
              skippedCount: 0,
              failedCount: 0,
            }
          : {
              successCount: 0,
              skippedCount: 1,
              failedCount: 0,
              executed: 0,
              needsRetry: false,
            },
      )
      await expect(row(oldPage)).toContainText(
        checked ? "Already checked in" : "Not executed",
      )
      const summary = oldPage.getByText("Execution summary", { exact: true })
      const counters = summary.locator("..")
      for (const [label, count] of [
        ["Checked in this run", 0],
        ["Already checked in", checked ? 1 : 0],
        ["Failed", 0],
        ["Not executed", checked ? 0 : 1],
      ] as const) {
        await expect(
          counters.getByText(label, { exact: true }).locator(".."),
        ).toHaveText(`${label}${count}`)
      }
    } finally {
      await testInfo.attach("ordered check-in observations", {
        body: JSON.stringify(timeline, null, 2),
        contentType: "application/json",
      })
      await oldPage.close()
    }
  })
}
