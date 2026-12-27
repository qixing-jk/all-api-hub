import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  openStandaloneCheckin,
  stubStandaloneCheckin,
} from "~~/e2e/scenarios/standaloneCheckin"
import { getServiceWorker } from "~~/e2e/utils/extensionState"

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
  let enabled = false
  let claimedAt: string | undefined
  const calls = await stubStandaloneCheckin(context, origin, {
    status: () => ({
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
      history: claimedAt ? [{ date: day, at: claimedAt, amount: 37.5 }] : [],
    }),
    claim: () => {
      expect(enabled).toBe(true)
      expect(claimedAt).toBeUndefined()
      claimedAt = new Date(now).toISOString()
      return { amount: "37.50" }
    },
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
  const {
    dialog,
    method,
    capture,
    saveAndReopen,
    run,
    open,
    detectMethod,
    save,
    verifyClaimAndRepeat,
  } = await openStandaloneCheckin({
    context,
    extensionDir,
    extensionId,
    page,
    origin,
    id: "calendar",
    name: "OmniAi",
    methodId: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
    prefix: "omniai",
  })
  const warning = dialog.getByText("检测完成：站点当前未启用签到功能。", {
    exact: true,
  })
  await expect(warning).toBeVisible()
  await expect(method).toContainText("OmniAi")
  await capture("paused", warning)
  expect(calls).toEqual(["GET"])
  await saveAndReopen()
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
  await detectMethod()
  await expect(
    dialog.getByText("已检测到可用的签到方式。", { exact: true }),
  ).toBeVisible()
  await expect(method).toContainText("OmniAi")
  await capture("available", method)
  await save()
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  await verifyClaimAndRepeat(calls, "37.5 credits", () => setTime(now + 60000))
})
