import type { Locator } from "@playwright/test"

import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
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

test.use({ isolatedProfile: true })

// Public calendar contract replay. The deployment itself has paused claims.
test("OmniAi detects a paused calendar, saves the choice and checks in once after resumption", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const origin = "https://calendar.example"
  let now = Date.parse("2026-12-17T10:00:00+08:00")
  const day = getDayKeyFromUnixSeconds(now / 1000, "Asia/Shanghai")
  const calls: string[] = []
  let enabled = false
  let claimedAt: string | undefined
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === "/api/checkin/status" || path === "/api/checkin") {
      calls.push(request.method())
      expect(await request.headerValue("authorization")).toBe(
        "Bearer e2e-token",
      )
      if (path === "/api/checkin") {
        expect(request.method()).toBe("POST")
        expect(request.postData()).toBeNull()
        expect(enabled).toBe(true)
        expect(claimedAt).toBeUndefined()
        claimedAt = new Date(now).toISOString()
        return route.fulfill({ json: { code: 0, data: { amount: "37.50" } } })
      }
      expect(request.method()).toBe("GET")
      return route.fulfill({
        json: {
          code: 0,
          data: {
            enabled,
            checked_in: !!claimedAt,
            can_checkin: enabled && !claimedAt,
            month: day.slice(0, 7),
            period_key: day,
            next_reset_at: new Date(
              Date.parse(day + "T00:00:00+08:00") + 86400000,
            ).toISOString(),
            amount: 37.5,
            tomorrow_amount: 47.5,
            history: claimedAt
              ? [{ date: day, at: claimedAt, amount: 37.5 }]
              : [],
          },
        },
      })
    }
    return route.fulfill({ status: 404, body: "404 page not found" })
  })
  const worker = await getServiceWorker(context)
  // Detection runs in the page, while execution and history use the worker.
  await worker.evaluate(() => {
    globalThis.Date = new Proxy(Date, {
      construct: (target, args) =>
        Reflect.construct(target, args.length ? args : [Date.now()]),
    })
  })
  // Give each run a distinct observation time within the same Beijing day.
  const setTime = async (time: number) => {
    now = time
    await page.clock.setFixedTime(time)
    await worker.evaluate((timestamp) => {
      Date.now = () => timestamp
    }, time)
  }
  await setTime(now)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const id = "calendar"
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id,
      site_name: "OmniAi",
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: "automatic" },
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
      id: "omniai-" + name,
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
  await detect.click()
  await expect(detect).toBeEnabled()
  const warning = dialog.getByText("检测完成：站点当前未启用签到功能。", {
    exact: true,
  })
  await expect(warning).toBeVisible()
  await expect(method).toContainText("OmniAi")
  await capture("paused", warning)
  expect(calls).toEqual(["GET"])
  const save = async () => {
    await dialog.getByRole("button", { name: "保存更改", exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  await save()
  await expect
    .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn)
    .toMatchObject({
      automaticExecutionEnabled: true,
      selection: {
        mode: "automatic",
        methodId: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
      },
    })
  await open()
  await expect(method).toContainText("OmniAi")
  await expect(
    dialog.locator("#account-check-in-automatic-execution"),
  ).toBeChecked()
  await capture("saved", method)
  await save()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "立即执行", exact: true })
  await run.click()
  await expect(run).toBeEnabled()
  await expect(
    page.getByText("该站点当前未开启签到功能。").first(),
  ).toBeVisible()
  await capture(
    "disabled",
    page.getByText("该站点当前未开启签到功能。").first(),
  )
  expect(calls).not.toContain("POST")
  await setTime(now + 60000)
  enabled = true
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.ACCOUNT)
  await open()
  await detect.click()
  await expect(
    dialog.getByText("已检测到可用的签到方式。", { exact: true }),
  ).toBeVisible()
  await expect(method).toContainText("OmniAi")
  await capture("available", method)
  await save()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  for (const message of ["签到成功", "今日已签到"]) {
    await setTime(now + 60000)
    await run.click()
    const result = page.getByText(message, { exact: true }).first()
    await expect(result).toBeVisible()
    await expect(run).toBeEnabled()
    await expect(page.getByText(/37\.5 credits/).first()).toBeVisible()
    await capture(message === "签到成功" ? "success" : "repeat", result)
    if (message === "签到成功") {
      const details = page.locator("summary").filter({ hasText: "奖励详情" })
      await details.click()
      await expect(page.locator("details[open]")).toContainText("37.5 credits")
      await capture("credit", details)
    }
  }
  expect(calls.filter((method) => method === "POST")).toHaveLength(1)
  expect(calls.at(-1)).toBe("GET")
})
