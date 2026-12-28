import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { createUnsupportedTodayStatsAvailability } from "~/services/accounts/metrics/accountTodayStats"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AuthTypeEnum } from "~/types"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  readStoredAccounts,
  refreshAccountRowsAndReadStorage,
} from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { waitForSavedAccount } from "~~/e2e/utils/realSite/accountAdd"
import {
  captureVisualViews,
  lightAndDarkViews,
} from "~~/e2e/utils/visualCapture"

const sessionState = { Expired: "expired", Failed: "failed", Ok: "ok" } as const
type SessionState = (typeof sessionState)[keyof typeof sessionState]
const origin = "https://www.workbuddy.cn"
const savedSession = "session=fixture-only; session_2=fixture-tail"
const loginCookies = [
  { name: "session", value: "fixture-only" },
  { name: "session_2", value: "fixture-tail" },
  { name: "cf_clearance", value: "browser-only" },
].map((cookie) => ({
  ...cookie,
  url: origin,
  sameSite: "None" as const,
  secure: true,
  httpOnly: true,
}))
const narrow = { id: "390", width: 390, height: 844, theme: "light" } as const
const manualOnly = {
  ...DEFAULT_PREFERENCES.autoCheckin!,
  globalEnabled: false,
  pretriggerDailyOnUiOpen: false,
}

test("WorkBuddy personal Cookie onboarding, credits and recovery", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  // Keep onboarding through feedback in one session. Four sequential toast
  // dismissals alone took 15s on CI. Keep each action's own deadline intact.
  if (testInfo.timeout > 0) testInfo.setTimeout(testInfo.timeout + 30_000)
  const worker = await getServiceWorker(context)
  await stubLlmMetadataIndex(context)
  await seedUserPreferences(worker, {
    autoCheckin: manualOnly,
    autoFillCurrentSiteUrlOnAccountAdd: false,
    tempWindowFallback: { enabled: false },
  })
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      message.location().url.startsWith(origin + "/") &&
      /401|503/.test(message.text()),
  })
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])
  await context.addCookies(loginCookies)
  let state: SessionState = sessionState.Expired
  let total = 120
  let claims = 0
  let reads = 0
  const expiry = Date.now() + 3 * 86_400_000
  const unexpected: string[] = []
  await context.route(origin + "/**", async (route) => {
    const req = route.request()
    const key = req.method() + " " + new URL(req.url()).pathname
    if (req.isNavigationRequest() || key === "GET /")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>WorkBuddy</title>",
      })
    if (key === "GET /console/account") {
      if (state === sessionState.Expired)
        return route.fulfill({
          status: 302,
          headers: { location: origin + "/login" },
        })
      return route.fulfill({
        json: {
          code: 0,
          data: { uid: "009", nickname: "Sky", type: "personal" },
        },
      })
    }
    if (key === "POST /v2/billing/meter/checkin-activity-status") {
      reads++
      return route.fulfill({
        json: {
          code: 0,
          data: {
            active: true,
            today_checked_in: claims > 0,
            today_credit: 100,
          },
        },
      })
    }
    if (key === "POST /v2/billing/meter/daily-checkin") {
      claims++
      total += 125
      return route.fulfill({
        json: { code: 0, data: { credit: 125, bonus_credit: 25 } },
      })
    }
    if (key === "POST /billing/meter/get-user-resource-summary") {
      if (state === sessionState.Failed)
        return route.fulfill({ status: 503, json: { code: 503 } })
      return route.fulfill({
        json: {
          code: 0,
          data: {
            TotalCredits: total,
            CreditGroups: [
              { Kind: "plan_base", CycleRemainCapacity: total - 20 },
              { Kind: "benefit", CycleRemainCapacity: 20 },
            ],
            Packages: [{ PackageCode: "demo" }],
          },
        },
      })
    }
    if (
      key === "POST /billing/meter/get-user-resource-paid-packages" ||
      key === "POST /billing/meter/get-user-resource-free-packages"
    )
      return route.fulfill({
        json: {
          code: 0,
          data: {
            Accounts: [
              key.endsWith("paid-packages")
                ? {
                    TotalCycles: 12,
                    CycleCapacityRemainPrecise: "5",
                    CycleEndTime: expiry,
                    CapacityRemain: 50,
                    DeductionEndTime: expiry + 180 * 86400000,
                  }
                : { CapacityRemain: 12, DeductionEndTime: expiry },
            ],
          },
        },
      })
    unexpected.push(key)
    return route.fulfill({ status: 404, json: { code: 404 } })
  })
  const tab = await context.newPage()
  await tab.goto(origin + "/profile/plans-usage")
  await page.bringToFront()
  await page.getByTestId(accounts.addAccountButton).click()
  const dialog = page.getByTestId(accounts.accountDialog)
  await dialog.getByTestId(accounts.siteUrlInput).fill(origin)
  await dialog.getByTestId(accounts.autoDetectButton).click()
  const error = dialog.getByTestId(accounts.autoDetectErrorMessage)
  await expect(error).toBeVisible({ timeout: 30000 })
  await expect(error).toContainText(/登录|登入/)
  await expect(
    dialog.getByTestId(accounts.accountFormSectionBalance),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: error,
    captureTarget: dialog,
    id: "signed-out",
  })
  expect(await readStoredAccounts(worker)).toHaveLength(0)
  state = sessionState.Ok
  await dialog.getByTestId(accounts.autoDetectButton).click()
  await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue("009", {
    timeout: 30000,
  })
  await expect(dialog.getByTestId(accounts.usernameInput)).toHaveValue("Sky")
  await expect(dialog.locator("#account-session-cookie")).toHaveValue(
    savedSession,
  )
  await expect
    .soft(dialog.getByTestId(accounts.siteTypeDetection))
    .toContainText("识别为 WorkBuddy", { timeout: 1000 })
  await expect(dialog.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
    "data-auth-type",
    "cookie",
  )
  await expect(dialog.getByTestId(accounts.accessTokenInput)).toHaveCount(0)
  await expect(dialog.getByTestId(accounts.autoConfigButton)).toHaveCount(0)
  const checkIn = dialog.getByTestId(accounts.accountFormSectionCheckIn)
  await expect(checkIn).toBeVisible()
  await expect(
    checkIn.locator("#account-check-in-automatic-execution"),
  ).toBeChecked()
  await expect(checkIn.locator("#account-custom-check-in-url")).toHaveCount(0)
  const checkInNav = dialog
    .getByRole("navigation")
    .getByRole("button", { name: "签到配置" })
  await checkInNav.click()
  await expect(checkInNav).toHaveAttribute("aria-current", "location")
  await captureVisualViews({
    page,
    extensionDir,
    ready: checkIn,
    captureTarget: checkIn,
    id: "checkin",
  })
  await expect(
    dialog.getByTestId(accounts.accountFormSectionBalance),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: dialog,
    captureTarget: dialog,
    id: "detected",
  })
  await captureVisualViews({
    page,
    extensionDir,
    ready: checkIn,
    captureTarget: dialog,
    id: "detected-checkin",
    views: [narrow],
    assertView: async () => {
      await checkIn.scrollIntoViewIfNeeded()
      await expect(
        checkIn.locator("#account-check-in-automatic-execution"),
      ).toBeInViewport()
    },
  })
  await dialog.getByTestId(accounts.confirmAddButton).click()
  await expect(dialog).toBeHidden({ timeout: 30000 })
  await tab.close()
  await context.clearCookies({ domain: "www.workbuddy.cn" })
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    siteType: SITE_TYPES.WORKBUDDY,
    baseUrl: origin,
  })
  expect(saved.checkIn).toMatchObject({
    automaticExecutionEnabled: true,
    selection: { mode: "automatic", methodId: "workbuddy:daily-checkin" },
  })
  expect(reads).toBeGreaterThan(0)
  expect(claims).toBe(0)
  expect(saved.authType).toBe("cookie")
  expect(saved.cookieAuth?.sessionCookie).toBe(savedSession)
  expect(saved.account_info.id).toBe("009")
  expect(saved.account_info.access_token).toBe("")
  const row = page.getByTestId(getAccountManagementListItemTestId(saved.id))
  const capture = async (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: row,
      captureTarget: row,
      beforeCapture: () =>
        row.getByTestId(accounts.rowMoreActionsButton).blur(),
      id,
    })
  await expect(row).toContainText("120 积分")
  await expect(row.getByTestId(accounts.rowCopyKeyButton)).toHaveCount(0)
  await capture("saved")
  async function refresh(value: number) {
    total = value
    const [updated] = await refreshAccountRowsAndReadStorage({
      page,
      serviceWorker: worker,
      accountIds: [saved.id],
      expectedBalances: [
        {
          value: String(value),
          asset: { kind: "quota", id: "workbuddy-credits" },
        },
      ],
    })
    expect(updated?.health.status).toBe("healthy")
    await expect(row).toContainText(String(value) + " 积分")
  }
  await refresh(85)
  await capture("refreshed")
  await row.getByRole("button", { name: "余额明细", exact: true }).click()
  const details = row.getByRole("region", { name: "余额明细" })
  await expect(details).toContainText("套餐基础积分")
  await expect(details).toContainText("65 积分")
  await expect(details).toContainText("平台奖励")
  await expect(details).toContainText("其中即将到期")
  await expect(page.getByText(/账号保存成功|WorkBuddy 刷新成功/)).toHaveCount(0)
  await capture("details")
  await expect.soft(details).toContainText("17 积分", { timeout: 1000 })
  await captureVisualViews({
    page,
    extensionDir,
    ready: row,
    captureTarget: row,
    id: "narrow",
    views: [narrow],
    assertView: async () => {
      await expect(details).toBeVisible()
      await expect
        .soft(page.getByPlaceholder("搜索站点或账号"))
        .toBeVisible({ timeout: 1000 })
      expect(
        await row.evaluate((el) => el.scrollWidth - el.clientWidth),
      ).toBeLessThanOrEqual(1)
    },
  })
  await row.getByRole("button", { name: /收起.*余额明细/ }).click()
  for (const failure of [sessionState.Failed, sessionState.Expired]) {
    state = failure
    await row.hover({ position: { x: 8, y: 8 } })
    await row.getByTestId(accounts.rowMoreActionsButton).press("Enter")
    await expect(page.getByTestId(accounts.rowRefreshMenuItem)).toBeVisible()
    await expect(
      page.getByTestId(accounts.rowKeyManagementMenuItem),
    ).toHaveCount(0)
    await expect(
      page.getByTestId(accounts.rowModelManagementMenuItem),
    ).toHaveCount(0)
    await expect(
      page.getByTestId(accounts.rowQuickCheckinMenuItem),
    ).toBeVisible()
    await page.getByTestId(accounts.rowRefreshMenuItem).click()
    await expect
      .poll(async () => {
        const account = (await readStoredAccounts(worker)).find(
          (a) => a.id === saved.id,
        )
        return failure === sessionState.Expired
          ? account?.health.code
          : account?.health.status
      })
      .toBe(
        failure === sessionState.Expired
          ? "authentication_required"
          : "warning",
      )
    await expect(row).toContainText("85 积分")
    const health = row.getByRole("button", { name: "点击刷新健康状态" })
    await health.focus()
    await health.hover()
    const reason = page
      .getByText(failure === sessionState.Expired ? /401/ : /503/)
      .first()
    await expect(reason).toBeVisible()
    if (failure === sessionState.Failed)
      await expect.soft(reason).not.toContainText(/503.*503/, { timeout: 1000 })
    const label = row.getByText("WorkBuddy", { exact: true }).first()
    const labelBox = await label.boundingBox()
    expect(labelBox).not.toBeNull()
    await expect.soft
      .poll(
        async () => {
          const box = await reason.boundingBox()
          return (
            box &&
            (box.y + box.height <= labelBox!.y ||
              box.y >= labelBox!.y + labelBox!.height)
          )
        },
        { timeout: 1000 },
      )
      .toBe(true)
    await captureVisualViews({
      page,
      extensionDir,
      ready: row,
      id: failure,
      preserveHover: true,
    })
    await page.mouse.move(1, 1)
    await health.blur()
  }
  state = sessionState.Ok
  await refresh(70)
  await capture("recovered")
  await expect(page.getByText(/WorkBuddy 刷新成功/)).toHaveCount(0)
  await row.getByTestId(accounts.rowMoreActionsButton).press("Enter")
  const menu = page.getByRole("menu")
  await expect(menu.getByTestId(accounts.rowRefreshMenuItem)).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: menu,
    captureTarget: menu,
    id: "more",
    views: [...lightAndDarkViews(1280, 900), narrow],
  })
  await expect(menu).toContainText("反馈签到问题")
  expect(claims).toBe(0)
  await menu.getByTestId(accounts.rowQuickCheckinMenuItem).click()
  const result = async () =>
    (
      await getPlasmoStorageJsonValue<AutoCheckinStatus>(
        worker,
        AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
      )
    )?.perAccount?.[saved.id]
  await expect.poll(result).toMatchObject({
    status: "success",
    methodId: "workbuddy:daily-checkin",
    awards: [{ amount: { value: "125" }, asset: { id: "workbuddy-credits" } }],
  })
  await expect(page.getByText(/WorkBuddy.*签到成功/).first()).toBeVisible()
  await expect(row).toContainText("195 积分")
  await row.getByTestId(accounts.rowMoreActionsButton).blur()
  await captureVisualViews({ page, extensionDir, ready: row, id: "claimed" })
  expect(claims).toBe(1)
  await expect(page.getByText(/WorkBuddy.*签到成功/).first()).toBeHidden()
  await row.getByTestId(accounts.rowMoreActionsButton).press("Enter")
  await menu.getByTestId(accounts.rowQuickCheckinMenuItem).click()
  await expect(page.getByText(/WorkBuddy.*已签到/).first()).toBeVisible()
  expect(claims).toBe(1)
  await row.getByTestId(accounts.rowMoreActionsButton).blur()
  await captureVisualViews({ page, extensionDir, ready: row, id: "repeat" })
  await expect(page.getByText(/WorkBuddy.*已签到/).first()).toBeHidden()
  await row.hover()
  await row.getByTestId(accounts.rowEditButton).click()
  await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue("009")
  await expect(dialog.getByTestId(accounts.siteUrlInput)).toHaveValue(origin)
  await expect(checkIn).toBeVisible()
  await expect(
    checkIn.locator("#account-check-in-automatic-execution"),
  ).toBeChecked()
  await captureVisualViews({
    page,
    extensionDir,
    ready: dialog,
    captureTarget: dialog,
    id: "edit",
    views: lightAndDarkViews(1280, 900),
  })
  await expect(dialog.getByTestId(accounts.siteUrlInput)).toBeDisabled()
  const beforeFeedback = reads
  await checkIn.getByRole("button", { name: "反馈签到问题" }).click()
  const feedback = page.getByRole("dialog", { name: "签到反馈", exact: true })
  await expect(
    feedback.getByText(/辅助信息已收集|未收集到辅助线索|已收集部分辅助信息/),
  ).toBeVisible()
  await feedback.getByText("查看并编辑提交内容", { exact: true }).click()
  const report = await feedback
    .getByLabel("完整提交内容（可选中复制）")
    .inputValue()
  expect(report).toContain("workbuddy:daily-checkin")
  expect(report).not.toContain("fixture-only")
  const preview = feedback.getByTestId("checkin-feedback-preview")
  const diagnostics = preview
    .locator("details")
    .filter({ hasText: "workbuddy:daily-checkin" })
  await diagnostics.locator("summary").click()
  const selection = "selectionStatus: selected (workbuddy:daily-checkin)"
  const selected = diagnostics.locator("code").filter({ hasText: selection })
  await expect(selected).toBeVisible()
  await expect(preview).not.toContainText("fixture-only")
  for (const views of [undefined, [narrow]]) {
    await captureVisualViews({
      page,
      extensionDir,
      ready: selected,
      captureTarget: feedback,
      id: views ? "feedback-focused" : "feedback",
      views,
      assertView: async () => {
        // The code block can exceed the dialog. Check both ends of every
        // wrapped line of the selected method, including on narrow screens.
        await selected.evaluate((el) => el.scrollIntoView({ block: "start" }))
        await expect
          .poll(() =>
            selected.evaluate((el, text) => {
              const node = el.firstChild
              if (!(node instanceof Text)) return false
              const start = node.data.indexOf(text)
              if (start < 0) return false
              const range = document.createRange()
              range.setStart(node, start)
              range.setEnd(node, start + text.length)
              const rects = Array.from(range.getClientRects())
              return (
                rects.length > 0 &&
                rects.every(
                  ({ left, top, right, bottom }) =>
                    el.contains(document.elementFromPoint(left + 1, top + 1)) &&
                    el.contains(
                      document.elementFromPoint(right - 1, bottom - 1),
                    ),
                )
              )
            }, selection),
          )
          .toBe(true)
      },
    })
  }
  expect(reads).toBe(beforeFeedback)
  expect(claims).toBe(1)
  expect(unexpected).toEqual([])
})

const claimScenarios = {
  Restricted: "restricted",
  Switched: "switched",
  Closed: "closed",
  Uncertain: "uncertain",
  Delayed: "delayed",
  Claim401: "claim-401",
  Empty401: "empty-401",
  Empty403: "empty-403",
} as const
type ClaimScenario = (typeof claimScenarios)[keyof typeof claimScenarios]

for (const language of ["zh-CN", "en"]) {
  test(
    "WorkBuddy saved accounts keep automation off until enabled and explain claim outcomes in " +
      language,
    async ({ context, extensionDir, extensionId, page }) => {
      const worker = await getServiceWorker(context)
      await stubLlmMetadataIndex(context)
      await seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: manualOnly,
      })
      await seedStoredAccounts(worker, [
        createStoredAccount({
          id: "existing",
          site_name: "WorkBuddy",
          site_type: SITE_TYPES.WORKBUDDY,
          site_url: origin,
          authType: AuthTypeEnum.Cookie,
          account_info: {
            id: "009",
            username: "Sky",
            access_token: "",
            quota: undefined,
            today_income: undefined,
            today_quota_consumption: undefined,
            todayStatsAvailability: createUnsupportedTodayStatsAvailability(),
          },
          cookieAuth: { sessionCookie: "session=fixture-only" },
        }),
      ])
      let claims = 0
      const english = language === "en"
      let scenario: ClaimScenario = claimScenarios.Restricted
      const unexpected: string[] = []
      await context.route(origin + "/**", async (route) => {
        const req = route.request()
        const key = req.method() + " " + new URL(req.url()).pathname
        switch (key) {
          case "GET /console/account":
            return route.fulfill({
              json: {
                code: 0,
                data: {
                  type: "personal",
                  uid: scenario === claimScenarios.Switched ? "010" : "009",
                  nickname: "Sky",
                },
              },
            })
          case "POST /billing/meter/get-user-resource-summary":
            return route.fulfill({
              json: { code: 0, data: { TotalCredits: "70" } },
            })
          case "POST /v2/billing/meter/checkin-activity-status":
            return route.fulfill({
              json: {
                code: 0,
                data: {
                  active: scenario !== claimScenarios.Closed,
                  today_checked_in: false,
                },
              },
            })
          case "POST /v2/billing/meter/daily-checkin":
            claims++
            if (scenario === claimScenarios.Uncertain)
              return route.fulfill({ json: { code: 0, data: {} } })
            if (scenario === claimScenarios.Delayed)
              return route.fulfill({
                json: { code: 0, data: { credit_delayed: true } },
              })
            if (scenario === claimScenarios.Claim401)
              return route.fulfill({ status: 401, json: { code: 401 } })
            if (
              scenario === claimScenarios.Empty401 ||
              scenario === claimScenarios.Empty403
            )
              return route.fulfill({
                status: scenario === claimScenarios.Empty401 ? 401 : 403,
              })
            return route.fulfill({ json: { code: 1002 } })
          default:
            unexpected.push(key)
            return route.fulfill({ status: 404 })
        }
      })
      await forceExtensionLanguage(page, language)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(`chrome-extension://${extensionId}/options.html#account`)
      await requestAndExpectOptionalPermissions(page, ["cookies"])
      const row = page.getByTestId(
        getAccountManagementListItemTestId("existing"),
      )
      await row.hover()
      await row.getByTestId(accounts.rowEditButton).click()
      const dialog = page.getByTestId(accounts.accountDialog)
      if (!english) {
        const field = dialog.locator("#account-session-cookie")
        await expect(field).toHaveValue("session=fixture-only")
        await context.addCookies(loginCookies)
        await dialog.getByRole("button", { name: "从当前登录导入" }).click()
        await expect(field).toHaveValue(savedSession)
        await context.clearCookies({ domain: "www.workbuddy.cn" })
      }
      const section = dialog.getByTestId(accounts.accountFormSectionCheckIn)
      const automatic = section.locator("#account-check-in-automatic-execution")
      await expect(automatic).not.toBeChecked()
      await section.locator("#account-check-in-redetect").click()
      await expect(section).toContainText(
        english ? /daily check-in/i : "每日签到",
      )
      await expect(automatic).not.toBeChecked()
      await captureVisualViews({
        page,
        extensionDir,
        ready: section,
        captureTarget: section,
        id: english ? "existing-en" : "existing",
        views: english ? [narrow] : undefined,
      })
      await automatic.click()
      await dialog.getByTestId(accounts.confirmAddButton).click()
      await expect(dialog).toBeHidden()
      const [updated] = await readStoredAccounts(worker)
      expect(updated?.id).toBe("existing")
      expect(updated?.cookieAuth?.sessionCookie).toBe(
        english ? "session=fixture-only" : savedSession,
      )
      await expect(
        page.getByText(/账号更新成功|Account updated successfully/),
      ).toBeHidden()
      expect(claims).toBe(0)
      const more = row.getByTestId(accounts.rowMoreActionsButton)
      async function quickCheckIn(
        id: ClaimScenario,
        message: RegExp,
        expectedClaims: number,
      ) {
        scenario = id
        await more.press("Enter")
        const quick = page.getByTestId(accounts.rowQuickCheckinMenuItem)
        if (english && id === claimScenarios.Restricted)
          await captureVisualViews({
            page,
            extensionDir,
            ready: quick,
            captureTarget: page.getByRole("menu"),
            id: "more-en",
            views: [narrow],
          })
        await quick.click()
        const notice = page.getByText(message).first()
        await expect(notice).toBeVisible()
        await expect(row).toContainText(english ? "70 Credits" : "70 积分")
        await expect(row).not.toContainText(/\$|·\s*\+1/)
        await more.blur()
        await captureVisualViews({
          page,
          extensionDir,
          ready: notice,
          id: english ? id + "-en" : id,
          views: english ? [narrow] : undefined,
        })
        expect(claims).toBe(expectedClaims)
        await expect(notice).toBeHidden()
      }
      if (english) {
        await quickCheckIn(
          claimScenarios.Restricted,
          /WorkBuddy.*official app/,
          1,
        )
        await quickCheckIn(
          claimScenarios.Empty403,
          /WorkBuddy.*official app/,
          2,
        )
        await quickCheckIn(
          claimScenarios.Delayed,
          /WorkBuddy.*Credits will arrive later/,
          3,
        )
      } else {
        await quickCheckIn(
          claimScenarios.Restricted,
          /WorkBuddy.*官方客户端/,
          1,
        )
        await quickCheckIn(
          claimScenarios.Claim401,
          /WorkBuddy.*重新登录.*Cookie.*重新导入/,
          2,
        )
        await quickCheckIn(
          claimScenarios.Empty401,
          /WorkBuddy.*重新登录.*Cookie.*重新导入/,
          3,
        )
        await quickCheckIn(claimScenarios.Switched, /WorkBuddy.*登录/, 3)
        await quickCheckIn(claimScenarios.Closed, /WorkBuddy.*未开启签到/, 3)
        await quickCheckIn(claimScenarios.Uncertain, /WorkBuddy.*无法确认/, 4)
        const stored = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
        )
        expect(stored?.pendingClaims).toMatchObject([
          { accountId: "existing", methodId: "workbuddy:daily-checkin" },
        ])
      }
      expect(unexpected).toEqual([])
    },
  )
}

for (const [route, trigger] of [
  ["keys", KEY_MANAGEMENT_TEST_IDS.accountScopeSelect],
  ["models", MODEL_LIST_TEST_IDS.sourceSelector],
] as const) {
  test(`WorkBuddy stays out of the ${route} account selector`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await stubLlmMetadataIndex(context)
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount(),
      createStoredAccount({
        id: "personal",
        site_name: "WorkBuddy",
        site_url: origin,
        site_type: SITE_TYPES.WORKBUDDY,
        authType: AuthTypeEnum.Cookie,
        account_info: { id: "009", username: "Sky", access_token: "" },
      }),
    ])
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(`chrome-extension://${extensionId}/options.html#${route}`)
    await page.getByTestId(trigger).click()
    const option = page.getByRole("option", { name: /E2E Example/ })
    await expect(option).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: option,
      captureTarget: page.getByRole("listbox"),
      id: route,
    })
    await expect(page.getByRole("option", { name: /WorkBuddy/ })).toHaveCount(0)
  })
}
