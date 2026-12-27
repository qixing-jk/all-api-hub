import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { getChatflowsCheckInPeriodBounds } from "~/services/apiService/sub2api/checkin/chatflowsCheckInProtocol"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  DISCOVERY_SETTLE_TIMEOUT_MS,
  hqbWidgetStatus,
} from "~~/e2e/scenarios/standaloneCheckin"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { openAccountManagementPage } from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const fixtures = [
  {
    name: "Huaqiangbei AI",
    methodId: AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn,
    status: () => hqbWidgetStatus(false),
  },
  {
    name: "ChatflowsAI",
    methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    status() {
      const period = getChatflowsCheckInPeriodBounds(Date.now())
      return {
        can_checkin: true,
        period_key: period.periodKey,
        next_reset_at: new Date(period.nextResetAt).toISOString(),
      }
    },
  },
  {
    name: "OmniAi",
    methodId: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
    status() {
      const day = getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
      const dayMs = 24 * 60 * 60 * 1000
      return {
        enabled: false,
        checked_in: false,
        can_checkin: false,
        month: day.slice(0, 7),
        period_key: day,
        next_reset_at: new Date(
          Date.parse(day + "T00:00:00+08:00") + dayMs,
        ).toISOString(),
        history: [],
      }
    },
  },
] as const

for (const fixture of fixtures) {
  test(`Sub2API redetection selects ${fixture.name} only after the inconclusive sibling returns 404`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }, testInfo) => {
    const origin = "https://calendar.example"
    const statusPath = "/api/checkin/status"
    const sibling = "/api/v1/tbe-sponsor-checkin/status"
    const reads: string[] = []
    const selected = `Automatic selection: ${fixture.name}`
    let siblingStatus = 200
    await stubLlmMetadataIndex(context)
    await context.route(origin + "/**", (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      expect(request.method()).toBe("GET")
      reads.push(path)
      if (path === statusPath) {
        return route.fulfill({
          json: { code: 0, message: "ok", data: fixture.status() },
        })
      }
      return route.fulfill({
        status: path === sibling ? siblingStatus : 404,
        json: {},
      })
    })
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    const account = createStoredAccount({
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
    })
    await seedStoredAccounts(worker, [account])
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 960 })
    await openAccountManagementPage({ page, extensionId })
    const row = page.getByTestId(getAccountManagementListItemTestId(account.id))
    const dialog = page.getByRole("dialog")
    const method = dialog.locator("#account-check-in-method")
    const toggle = dialog.locator("#account-check-in-automatic-execution")
    const open = async () => {
      await row.hover()
      await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
      await expect(dialog).toBeVisible()
    }
    const capture = async (id: string) => {
      await method.evaluate((el) => el.scrollIntoView({ block: "center" }))
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: dialog,
        extensionDir,
        id: fixture.name.replaceAll(" ", "-") + "-" + id,
      })
    }
    const detect = dialog.getByRole("button", {
      name: "Detect method",
      exact: true,
    })
    await open()
    for (const status of [200, 404]) {
      siblingStatus = status
      reads.length = 0
      await detect.click()
      await expect(detect).toBeEnabled({ timeout: DISCOVERY_SETTLE_TIMEOUT_MS })
      expect(reads).toContain(sibling)
      expect(reads.filter((path) => path === statusPath)).toHaveLength(1)
      await testInfo.attach(`GETs with sibling HTTP ${status}`, {
        body: JSON.stringify(reads),
        contentType: "application/json",
      })
      await expect(toggle).not.toBeChecked()
      await capture(`sibling-${status}`)
      await expect(method).toContainText(
        status === 200 ? "Waiting to confirm an available method" : selected,
      )
    }
    await dialog
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(dialog).toBeHidden()
    await expect
      .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn)
      .toMatchObject({
        automaticExecutionEnabled: false,
        selection: {
          mode: CHECK_IN_SELECTION_MODES.Automatic,
          methodId: fixture.methodId,
        },
      })
    await open()
    await expect(method).toContainText(selected)
    await expect(toggle).not.toBeChecked()
    await capture("reopened")
  })
}
