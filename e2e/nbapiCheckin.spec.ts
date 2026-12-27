import { writeFile } from "node:fs/promises"
import type { Locator } from "@playwright/test"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Chrome can start an extension-created tab before Playwright attaches its routes.
// Block all external traffic, including any initial navigation that misses the mock.
test.use({
  isolatedProfile: true,
  contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
})

const origin = "https://nbapi.moyuhut.top"
const methodId = AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn

function capture(extensionDir: string, name: string, ready: Locator) {
  return captureVisualViews({
    page: ready.page(),
    ready,
    extensionDir,
    id: `nbapi-${name}`,
  })
}

// Synthetic member APIs. Only the extension's own claim changes the day's state.
test("NBAPI detects, saves, claims daily check-in and skips the same day repeat", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  const id = "nbapi"
  const reads: boolean[] = []
  const writes: string[] = []
  let claims = 0
  let checked = false
  const shanghaiDay = () =>
    getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
  const nextResetAt = () =>
    new Date(
      Date.parse(shanghaiDay() + "T00:00:00+08:00") + 86_400_000,
    ).toISOString()
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (
      request.method() === "POST" &&
      url.pathname === "/api/v1/user/daily-checkin/claim"
    ) {
      expect(request.postData()).toBeNull()
      expect(await request.headerValue("authorization")).toBe(
        "Bearer e2e-token",
      )
      expect(await request.headerValue("x-user-ui-request")).toBe("1")
      claims++
      checked = true
      return route.fulfill({
        json: {
          code: 0,
          message: "success",
          data: {
            claimed: true,
            already_checked_in: false,
            reward: 13,
            balance: 53,
            checked_in_at: new Date().toISOString(),
            next_reset_at: nextResetAt(),
            min_reward: 5,
            max_reward: 20,
          },
        },
      })
    }
    if (request.method() !== "GET") {
      writes.push(request.method() + " " + url.pathname)
      return route.fulfill({ status: 405 })
    }
    if (url.pathname === "/api/v1/user/daily-checkin") {
      expect(url.searchParams.get("timezone")).toBeTruthy()
      expect(await request.headerValue("x-user-ui-request")).toBe("1")
      expect(await request.headerValue("authorization")).toBe(
        "Bearer e2e-token",
      )
      reads.push(checked)
      return route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: {
            checked_in: checked,
            balance: checked ? 53 : 42,
            reward: checked ? 13 : null,
            checkin_date: checked ? shanghaiDay() : null,
            next_reset_at: nextResetAt(),
            min_reward: 5,
            max_reward: 20,
          },
        },
      })
    }
    if (url.pathname === "/api/v1/settings/public")
      return route.fulfill({
        json: { code: 0, message: "ok", data: { site_name: "NBAPI" } },
      })
    // #2188 also reports a 200 here without a body sample. An SPA fallback
    // must not select the unrelated 小白Code protocol.
    if (url.pathname === "/checkin/api/status")
      return route.fulfill({
        contentType: "text/html",
        body: "<main>NBAPI</main>",
      })
    return route.fulfill({ status: 404, body: "404 page not found" })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      site_name: "NBAPI",
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
        methodKnowledge: { methods: {} },
      },
    }),
  ])
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(id))
  const dialog = page.getByRole("dialog")
  const method = dialog.locator("#account-check-in-method")
  const open = async () => {
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    await expect(dialog).toBeVisible()
  }
  await open()
  const detect = dialog.getByRole("button", {
    name: "Detect method",
    exact: true,
  })
  await detect.click()
  await expect(detect).toBeEnabled()
  await method.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await capture(extensionDir, "detected", method)
  const selected = "Automatic selection: NBAPI daily check-in"
  await expect(method).toContainText(selected)
  await expect(
    dialog.getByText(
      "The extension checks your status. Check in yourself on NBAPI.",
    ),
  ).toHaveCount(0)
  await expect(
    dialog.locator("#account-check-in-automatic-execution"),
  ).toBeChecked()
  const save = dialog.getByRole("button", { name: "Save Changes", exact: true })
  await save.click()
  await expect(dialog).toBeHidden()
  const stored = async () => (await readStoredAccounts(worker))[0]?.checkIn
  await expect.poll(stored).toMatchObject({
    automaticExecutionEnabled: true,
    selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
    methodKnowledge: {
      methods: { [methodId]: { status: { today: "not_checked" } } },
    },
  })
  await open()
  await expect(method).toContainText(selected)
  await save.click()
  await expect(dialog).toBeHidden()
  await page
    .getByRole("button", { name: "Batch Check-in", exact: true })
    .click()
  const run = page.getByRole("button", { name: "Run now", exact: true })
  const result = async () => {
    const raw = await getPlasmoStorageRawValue<string>(
      worker,
      AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
    )
    return raw
      ? (JSON.parse(raw) as AutoCheckinStatus).perAccount?.[id]
      : undefined
  }
  await expect(run).toBeVisible()
  await run.click()
  await expect.poll(result, { timeout: 15000 }).toMatchObject({
    status: CHECKIN_RESULT_STATUS.SUCCESS,
  })
  const firstRun = await result()
  expect(firstRun?.awards).toMatchObject([
    {
      asset: { kind: "currency", code: "USD" },
      amount: { status: "known", value: "13" },
    },
  ])
  expect(claims).toBe(1)
  expect(reads).toContain(false)
  expect(reads).toContain(true)
  expect(writes).toEqual([])
  await expect.poll(stored).toMatchObject({
    methodKnowledge: {
      methods: { [methodId]: { status: { today: "checked" } } },
    },
  })
  const resultRow = page.getByRole("row").filter({ hasText: "NBAPI" }).first()
  await expect(resultRow).toContainText("Check-in successful")
  await capture(extensionDir, "success", resultRow)
  await expect(run).toBeEnabled()
  await run.click()
  await expect
    .poll(async () => (await result())?.timestamp)
    .not.toBe(firstRun?.timestamp)
  expect(await result()).toMatchObject({
    status: CHECKIN_RESULT_STATUS.SKIPPED,
    reasonCode: "already_checked_today",
  })
  expect(claims).toBe(1)
  await capture(
    extensionDir,
    "repeat",
    page.getByText("Already checked today", { exact: true }).first(),
  )
  const path = testInfo.outputPath("calls.json")
  await writeFile(path, JSON.stringify({ extensionId, reads, writes, claims }))
  await testInfo.attach("NBAPI calls", {
    path,
    contentType: "application/json",
  })
})

for (const scenario of ["switch-away", "switch-back", "stale-click"]) {
  test(`website check-in on the same results page: ${scenario}`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    const worker = await getServiceWorker(context)
    await stubLlmMetadataIndex(context)
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    const id = "edited-account"
    const saveAccount = (nbapi: boolean) => {
      const selected = nbapi
        ? methodId
        : AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
      return seedStoredAccounts(worker, [
        createStoredAccount({
          id,
          site_name: nbapi ? "NBAPI" : "Other site",
          site_url: nbapi ? origin : "https://other.example.invalid",
          site_type: nbapi ? SITE_TYPES.SUB2API : SITE_TYPES.NEW_API,
          checkIn: {
            automaticExecutionEnabled: true,
            selection: {
              mode: CHECK_IN_SELECTION_MODES.Manual,
              methodId: selected,
            },
            methodKnowledge: {
              methods: {
                [selected]: {
                  detection: {
                    outcome: "matched",
                    evidence: { source: "probe", observedAt: Date.now() },
                  },
                },
              },
            },
          },
        }),
      ])
    }
    const saveResult = (accountName: string) =>
      seedAutoCheckinStatus(worker, {
        lastRunAt: new Date().toISOString(),
        lastRunResult: "skipped",
        perAccount: {
          [id]: {
            accountId: id,
            accountName,
            methodId,
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            reasonCode: "manual_checkin_required",
            messageKey: "autoCheckin:skipReasons.manual_checkin_required",
            timestamp: Date.now() - 1000,
          },
        },
      })
    const returning = scenario === "switch-back"
    await saveAccount(!returning)
    await saveResult("NBAPI")
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 960 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    await waitForExtensionRoot(page)
    const row = page.getByRole("row").filter({ hasText: "NBAPI" }).first()
    const more = row.getByRole("button", { name: "More", exact: true })
    const manual = row.getByRole("button", {
      name: "Continue on check-in page",
    })
    const previous = "This result belongs to the previous method."
    const menu = page.getByRole("menu")
    const expectPrevious = async () => {
      await expect(row).toContainText(previous)
      await expect(manual).toHaveCount(0)
      await more.click()
      await expect(menu).toBeVisible()
      await expect(
        page.getByRole("menuitem", {
          name: /Verify status|Continue on check-in page|Manual sign-in/,
        }),
      ).toHaveCount(0)
    }
    if (returning) {
      await expectPrevious()
      await capture(extensionDir, "changed", menu)
      await page.keyboard.press("Escape")
      await expect(menu).toBeHidden()
    } else {
      await expect(manual).toBeVisible()
    }

    // Simulate another extension context editing the same saved account.
    await saveAccount(returning)
    if (scenario === "stale-click") {
      const pages = context.pages().length
      await manual.click()
      await expect(row).toContainText(previous)
      const notice = page.getByRole("status").filter({ hasText: previous })
      await capture(extensionDir, "after-click", more)
      await expect(notice).toBeVisible()
      expect(context.pages()).toHaveLength(pages)
      return
    }
    if (returning) await saveResult("NBAPI updated")
    const refresh = page.getByRole("button", { name: "Refresh", exact: true })
    await refresh.click()
    await expect(refresh).toBeEnabled()
    if (returning) await expect(row).toContainText("NBAPI updated")
    await capture(extensionDir, scenario, more)
    if (returning) {
      await expect(manual).toBeVisible()
      await more.click()
      await expect(
        page.getByRole("menuitem", { name: "Verify status" }),
      ).toBeVisible()
    } else {
      await expectPrevious()
    }
  })
}
