import type { BrowserContext, Locator, Page } from "@playwright/test"

import { CHECK_IN_SELECTION_MODES } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import type { CheckInMethodId } from "~/types/checkIn"
import { expect } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Allow the full 15-second discovery budget plus time for the editor to settle.
export const DISCOVERY_SETTLE_TIMEOUT_MS = 20_000

// Pin the wire contract independently of the production route constants.
const routes = { status: "/api/checkin/status", claim: "/api/checkin" } as const

/** Public widget shape with synthetic values for discovery and claim replay. */
export function hqbWidgetStatus(checked: boolean) {
  return {
    enabled: true,
    checked,
    config: { enabled: true, mode: "daily" },
    streak: checked ? 2 : 1,
    today_amount: checked ? 3.5 : 9,
    balance: checked ? 20 : 16.5,
    month_count: checked ? 2 : 1,
    total_days: checked ? 3 : 2,
  }
}

/** Replay the shared transport while each deployment owns its status and receipt. */
export async function stubStandaloneCheckin(
  context: BrowserContext,
  origin: string,
  fixture: {
    status: () => Record<string, unknown>
    claim: () => Record<string, unknown>
  },
) {
  const calls: string[] = []
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path !== routes.status && path !== routes.claim)
      return route.fulfill({ status: 404, body: "404 page not found" })

    calls.push(request.method())
    expect(await request.headerValue("authorization")).toBe("Bearer e2e-token")
    const submitting = path === routes.claim
    expect(request.method()).toBe(submitting ? "POST" : "GET")
    if (submitting) expect(request.postData()).toBeNull()
    const data = submitting ? fixture.claim() : fixture.status()
    return route.fulfill({ json: { code: 0, data } })
  })
  return calls
}

/** Common saved-account workflow for standalone Sub2API check-in endpoints. */
export async function openStandaloneCheckin({
  context,
  extensionDir,
  extensionId,
  page,
  origin,
  id,
  name,
  methodId,
  prefix,
}: {
  context: BrowserContext
  extensionDir: string
  extensionId: string
  page: Page
  origin: string
  id: string
  name: string
  methodId: CheckInMethodId
  prefix: string
}) {
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      site_name: name,
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
        methodKnowledge: { methods: {} },
      },
    }),
  ])
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  const dialog = page.getByRole("dialog")
  const method = dialog.locator("#account-check-in-method")
  const detect = dialog.getByRole("button", { name: "检测方式", exact: true })
  const open = async () => {
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    await expect(dialog).toBeVisible()
  }
  const capture = (name: string, ready: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      ready,
      id: prefix + "-" + name,
      views: [
        { id: "wide", width: 1280, height: 960, theme: "light" },
        { id: "narrow", width: 390, height: 844, theme: "light" },
      ],
      assertView: async () => {
        await expect(ready).toBeVisible()
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        ).toBe(true)
      },
      beforeCapture: async () => {
        // On mobile, the completion toast temporarily covers the last row.
        await expect(
          page.getByText(/自动签到已完成。|账号更新成功/).first(),
        ).toBeHidden()
        await ready.evaluate((el) => el.scrollIntoView({ block: "center" }))
      },
    })
  await open()
  const detectMethod = async () => {
    await detect.click()
    await expect(detect).toBeEnabled({ timeout: DISCOVERY_SETTLE_TIMEOUT_MS })
  }
  await detectMethod()
  const save = async () => {
    await dialog.getByRole("button", { name: "保存更改", exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  const saveAndReopen = async () => {
    await save()
    await expect
      .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn)
      .toMatchObject({
        automaticExecutionEnabled: true,
        selection: {
          mode: "automatic",
          methodId,
        },
      })
    await open()
    await expect(method).toContainText(name)
    await expect(
      dialog.locator("#account-check-in-automatic-execution"),
    ).toBeChecked()
    await capture("saved", method)
    await save()
    await page.evaluate((hash) => {
      location.hash = hash
    }, MENU_ITEM_IDS.AUTO_CHECKIN)
  }
  const run = page.getByRole("button", { name: "立即执行", exact: true })
  async function verifyClaimAndRepeat(
    calls: string[],
    credit: string,
    beforeRun?: () => Promise<void>,
  ) {
    for (const [checkpoint, message] of [
      ["success", "签到成功"],
      ["repeat", "今日已签到"],
    ] as const) {
      await beforeRun?.()
      await run.click()
      const result = page.getByText(message, { exact: true }).first()
      await expect(result).toBeVisible()
      await expect(run).toBeEnabled()
      await expect(page.getByText(credit).first()).toBeVisible()
      await capture(checkpoint, result)
      if (checkpoint === "success") {
        const details = page.locator("summary").filter({ hasText: "奖励详情" })
        await details.click()
        await expect(page.locator("details[open]")).toContainText(credit)
        await capture("credit", details)
      }
    }
    expect(calls.filter((method) => method === "POST")).toHaveLength(1)
    expect(calls.at(-1)).toBe("GET")
  }
  return {
    dialog,
    method,
    capture,
    saveAndReopen,
    run,
    open,
    detectMethod,
    save,
    verifyClaimAndRepeat,
  }
}
