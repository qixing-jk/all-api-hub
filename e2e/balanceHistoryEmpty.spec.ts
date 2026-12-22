import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { createBalanceHistoryPreview } from "~/features/BalanceHistory/data/createBalanceHistoryPreview"
import { BALANCE_HISTORY_TEST_IDS } from "~/features/BalanceHistory/testIds"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import type { DailyBalanceHistoryStore } from "~/types/dailyBalanceHistory"
import { subtractDaysFromDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedTagStore,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("balance history guidance across account and report states", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  test.slow()
  installExtensionPageGuards(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  const main = page.getByRole("main")
  const overview = main.getByTestId(BALANCE_HISTORY_TEST_IDS.overview)
  const dialog = page.getByRole("dialog")
  const filter = main.getByRole("button", { name: "筛选", exact: true })
  const prune = main.getByRole("button", { name: "清理过期记录" })
  const expectFilterHint = async (hover = false) => {
    if (hover) {
      await filter.hover()
      await expect(filter).not.toBeFocused()
    } else {
      await expect(filter).toBeFocused()
    }
    const tooltip = page.getByRole("tooltip", { name: "筛选" })
    await expect(tooltip).toBeVisible()
    await expect
      .poll(async () => {
        const button = await filter.boundingBox()
        const hint = await tooltip.boundingBox()
        if (!button || !hint) return
        const gap = button.x - (hint.x + hint.width)
        const center = hint.y + hint.height / 2
        return {
          besideFunnel: gap >= 0 && gap <= 16,
          aligned: center > button.y && center < button.y + button.height,
        }
      })
      .toEqual({ besideFunnel: true, aligned: true })
  }
  const refresh = main.getByRole("button", { name: "刷新全部账户" })
  const failedSite = "https://balance-refresh.example.invalid"
  const capture = async (id: string, ready = overview) => {
    await expect(ready).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      preserveHover: id === "activeHover",
      views: [
        { id: "light", width: 1280, height: 800, theme: "light" },
        { id: "dark", width: 1280, height: 800, theme: "dark" },
        { id: "narrow", width: 390, height: 844, theme: "light" },
        { id: "compact", width: 340, height: 780, theme: "dark" },
      ],
      assertView: async () => {
        if (id === "activeHover") await expectFilterHint(true)
        if (["active", "filtered", "range", "pausedTag"].includes(id))
          await expectFilterHint()
        await expect
          .poll(() =>
            page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          )
          .toBe(true)
      },
    })
  }
  const scenes = [
    { id: "absent", empty: true, title: "还没有账户" },
    { id: "absentPaused", paused: true, title: "还没有账户" },
    {
      id: "disabled",
      empty: true,
      disableAll: true,
      title: "暂无已启用的账户",
    },
    { id: "new", empty: true, title: "还没有余额记录" },
    { id: "off", empty: true, paused: true, title: "余额历史已关闭" },
    { id: "savedDisabled", disableAll: true, title: "暂无已启用的账户" },
    { id: "unrecorded" },
    { id: "deleted", deleted: true },
    { id: "deletedPaused", deleted: true, paused: true },
    {
      id: "deletedDisabled",
      deleted: true,
      disableAll: true,
      title: "暂无已启用的账户",
    },
    {
      id: "deletedDisabledPaused",
      deleted: true,
      disableAll: true,
      paused: true,
      title: "暂无已启用的账户",
    },
    { id: "paused", paused: true },
    { id: "cash" },
    { id: "report" },
  ]
  for (const {
    id: scene,
    empty,
    deleted,
    disableAll,
    paused,
    title,
  } of scenes) {
    // A hash change reuses the options page and can retain the previous
    // accounts and preferences. Boot it only after the next scene is seeded.
    if (scene !== "absent")
      await page.goto(`chrome-extension://${extensionId}/manifest.json`)
    const { accounts, store } = createBalanceHistoryPreview(
      empty ? "empty" : "mixed",
    )
    for (const account of accounts) account.disabled = Boolean(disableAll)
    const unrecorded = accounts.at(-1)!
    unrecorded.tagIds = ["work"]
    delete store.financialSnapshotsByAccountId![unrecorded.id]
    if (scene === "unrecorded")
      for (const account of accounts) account.disabled = account !== unrecorded
    await seedStoredAccounts(
      worker,
      scene === "absent" || scene === "absentPaused"
        ? []
        : scene === "new"
          ? [createStoredAccount({ site_url: failedSite })]
          : deleted
            ? [unrecorded]
            : accounts,
    )
    await seedTagStore(worker, [{ id: "work", name: "工作" }])
    await seedUserPreferences(worker, {
      autoRefresh: false,
      showTodayCashflow:
        scene === "report" || scene === "unrecorded" || Boolean(deleted),
      balanceHistory: {
        enabled: !paused,
        endOfDayCapture: { enabled: false },
        retentionDays: 365,
      },
    })
    await setPlasmoStorageValue(
      worker,
      STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
      store,
    )
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.BALANCE_HISTORY}`,
    )
    if (deleted && !disableAll) {
      await capture(scene, main.getByText("已启用的账户暂无记录"))
      await expect(
        main.getByRole("button", { name: "前往账户管理" }),
      ).toHaveCount(0)
      await expect(prune).toBeEnabled()
      if (paused) {
        await expect(refresh).toBeDisabled()
        await main.getByRole("button", { name: "前往设置" }).click()
        await expect(page.locator("#balance-history-enabled")).toBeVisible()
      } else {
        await expect(refresh).toBeEnabled()
        await expect(
          main.getByText("账户刷新成功后，会自动记录当天的余额和额度。"),
        ).toBeVisible()
      }
      continue
    }
    if (scene === "unrecorded") {
      await capture(scene, main.getByText("已启用的账户暂无记录"))
      await expect(
        main.getByRole("button", { name: "查看近 90 天" }),
      ).toHaveCount(0)
      await expect(refresh).toBeEnabled()
      await main.getByRole("button", { name: "前往账户管理" }).click()
      await expect(page).toHaveURL(/#account$/)
      continue
    }
    await capture(
      scene,
      title ? main.getByText(title, { exact: true }) : overview,
    )
    if (title) {
      await expect(filter).toHaveCount(0)
      await expect(prune).toHaveCount(empty ? 0 : 1)
      await expect(refresh).toHaveCount(scene === "new" ? 1 : 0)
      await expect(main.getByText(/余额照常记录/)).toHaveCount(0)
    }
    if (scene === "absent") {
      await main.getByRole("button", { name: "添加账户", exact: true }).click()
      await expect(page.getByRole("dialog").first()).toBeVisible()
    }
    if (scene === "absentPaused") {
      await expect(main.getByText(/在设置中开启「记录余额历史」/)).toBeVisible()
      await main.getByRole("button", { name: "设置", exact: true }).click()
      await expect(page.locator("#balance-history-enabled")).toBeVisible()
    }
    if (disableAll && (empty || deleted)) {
      await expect(
        main.getByText(
          paused ? /在设置中开启「记录余额历史」/ : /启用任意账户或添加新账户/,
        ),
      ).toBeVisible()
      await main.getByRole("button", { name: "前往账户管理" }).click()
      await expect(page).toHaveURL(/#account$/)
    }
    if (scene === "new") {
      await main.getByRole("button", { name: "如何记录？" }).click()
      await expect(
        dialog.getByRole("heading", { name: "如何记录？" }),
      ).toBeFocused()
      await capture("help", dialog)
      await page.keyboard.press("Escape")
      await context.route(failedSite + "/**", (route) => route.abort())
      await refresh.click()
      await capture("failure", page.getByText("刷新失败，请检查网络后重试。"))
      await expect(refresh).toBeEnabled()
      const history = () =>
        getPlasmoStorageJsonValue<DailyBalanceHistoryStore>(
          worker,
          STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
        )
      await expect(main.getByText("还没有余额记录")).toBeVisible()
      await stubNewApiSiteRoutes(context, {
        baseUrl: failedSite,
        userId: "1",
        username: "e2e-user",
        accessToken: "e2e-token",
        initialQuota: 500000,
        todayQuotaConsumption: 0,
      })
      await refresh.click()
      await expect(overview).toBeVisible()
      await expect
        .poll(async () => {
          const data = await history()
          return data?.financialSnapshotsByAccountId?.["e2e-account-1"]?.some(
            (snapshot) =>
              snapshot.balance?.positions.some(
                (position) =>
                  position.amount.status === "known" &&
                  position.amount.value === "1",
              ),
          )
        })
        .toBe(true)
      await main.getByRole("button", { name: "如何记录？" }).click()
      await dialog.getByRole("button", { name: "前往设置" }).click()
      await expect(page.locator("#balance-history-enabled")).toBeVisible()
    }
    if (scene === "paused") {
      await expect(refresh).toBeDisabled()
      await filter.click()
      await dialog.getByRole("button", { name: "工作" }).click()
      await page.keyboard.press("Escape")
      await capture("pausedTag", main.getByText("没有符合筛选条件的记录"))
      await expect(main.getByText(/标签仅影响报表/)).toHaveCount(0)
      await expect(refresh).toBeDisabled()
    }
    if (scene === "off") {
      await main.getByRole("button", { name: "前往设置" }).click()
      await capture("settings", page.locator("#balance-history-enabled"))
    }
  }
  await filter.click()
  await dialog.getByRole("button", { name: "工作" }).click()
  await capture("sheet", dialog)
  await page.keyboard.press("Escape")
  await expectFilterHint()
  await capture(
    "filtered",
    main.getByText("没有符合筛选条件的记录", { exact: true }),
  )
  await expect(main.getByText(/标签仅影响报表/)).toBeVisible()
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: 390, height: 844 })
  await expectFilterHint()
  await prune.click({ trial: true })
  if (originalViewport) await page.setViewportSize(originalViewport)
  await main.getByRole("button", { name: "重置筛选" }).click()
  await expect(overview).toBeVisible()
  await page.reload()
  await expect(overview).toBeVisible()
  await filter.click()
  await dialog.getByRole("button", { name: "近7天", exact: true }).click()
  await page.keyboard.press("Escape")
  await expectFilterHint()
  await capture("active")
  await main.getByRole("button", { name: "重置筛选" }).click({ trial: true })
  await prune.hover()
  await expect(
    page.getByRole("tooltip").filter({ hasText: "365 天" }),
  ).toBeVisible()
  await main.getByRole("heading", { name: "余额历史", exact: true }).click()
  await expectFilterHint(true)
  await capture("activeHover", page.getByRole("tooltip", { name: "筛选" }))
  await filter.click()
  const start = dialog.getByLabel("开始时间", { exact: true })
  const end = dialog.getByLabel("结束时间", { exact: true })
  const outsideReport = subtractDaysFromDayKey(await end.inputValue(), 31)
  await start.fill(outsideReport)
  await start.blur()
  await end.fill(outsideReport)
  await end.blur()
  await page.keyboard.press("Escape")
  await capture("range", main.getByText("这段时间没有记录"))
  await main.getByRole("button", { name: "查看近 90 天" }).click()
  await expect(overview).toBeVisible()
})

test("wrapped balance history filters keep reset clear of the filter hint", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  installExtensionPageGuards(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  const { accounts, store } = createBalanceHistoryPreview("mixed")
  const tag = { id: "company", name: "公司正式环境测试账户" }
  accounts[0]!.tagIds = [tag.id]
  await seedStoredAccounts(worker, accounts)
  await seedTagStore(worker, [tag])
  await seedUserPreferences(worker, { autoRefresh: false })
  await setPlasmoStorageValue(
    worker,
    STORAGE_KEYS.DAILY_BALANCE_HISTORY_STORE,
    store,
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.BALANCE_HISTORY}`,
  )

  const main = page.getByRole("main")
  const filter = main.getByRole("button", { name: "筛选", exact: true })
  const reset = main.getByRole("button", { name: "重置筛选" })
  const hint = page.getByRole("tooltip", { name: "筛选" })
  const dialog = page.getByRole("dialog")
  for (const scene of ["date", "tag", "dateTag"]) {
    await page.setViewportSize({ width: 340, height: 780 })
    await filter.click()
    if (scene === "tag") {
      await dialog.getByRole("button", { name: "近7天", exact: true }).click()
    } else {
      const start = dialog.getByLabel("开始时间", { exact: true })
      const end = dialog.getByLabel("结束时间", { exact: true })
      await start.fill(subtractDaysFromDayKey(await end.inputValue(), 3))
      await start.blur()
    }
    if (scene !== "date")
      await dialog.getByRole("button", { name: tag.name }).click()
    await page.keyboard.press("Escape")
    await expect(filter).toBeFocused()
    await expect(reset).toBeVisible()
    const coverage = main.getByRole("button", { name: /今日已更新/ })
    await expect(coverage).toBeVisible()
    for (const mode of ["focus", "hover"]) {
      if (mode === "hover")
        await main
          .getByRole("heading", { name: "余额历史", exact: true })
          .click()
      for (const width of scene === "dateTag" ? [340, 360, 375, 390] : [340]) {
        await page.setViewportSize({ width, height: 780 })
        if (mode === "hover") {
          await filter.hover()
          await expect(filter).not.toBeFocused()
        }
        await expect(hint).toBeVisible()
        const id = `${scene}-${mode}-${width}`
        // A trial click alone passes through the hint even when it hides reset.
        await expect
          .poll(
            async () => {
              const tooltip = await hint.boundingBox()
              const button = await reset.boundingBox()
              if (tooltip && button)
                return button.x - (tooltip.x + tooltip.width)
            },
            { message: `${id}: filter hint must end before reset` },
          )
          .toBeGreaterThanOrEqual(0)
        await captureVisualViews({
          page,
          extensionDir,
          ready: hint,
          id,
          preserveHover: mode === "hover",
        })
      }
    }
    await main
      .getByRole("button", { name: "清理过期记录" })
      .click({ trial: true })
    await coverage.click({ trial: true })
    await reset.click()
    await expect(main.getByText("近30天 · 4 个账户")).toBeVisible()
  }
})
