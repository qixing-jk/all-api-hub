import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS as accounts,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { AuthTypeEnum } from "~/types"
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
test("WorkBuddy personal Cookie onboarding, credits and recovery", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const worker = await getServiceWorker(context)
  await stubLlmMetadataIndex(context)
  await seedUserPreferences(worker, {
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
  await context.addCookies([
    {
      name: "session",
      value: "fixture-only",
      url: origin,
      sameSite: "None",
      secure: true,
      httpOnly: true,
    },
  ])
  let state: SessionState = sessionState.Expired
  let total = 120
  const expiry = Date.now() + 3 * 86_400_000
  const unexpected: string[] = []
  await context.route(origin + "/**", async (route) => {
    const req = route.request()
    const key = req.method() + " " + new URL(req.url()).pathname
    if (req.isNavigationRequest())
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>WorkBuddy</title>",
      })
    if (key === "GET /console/account") {
      if (state === sessionState.Expired)
        return route.fulfill({
          contentType: "text/html",
          body: "<!doctype html><title>Sign in</title>",
        })
      return route.fulfill({
        json: {
          code: 0,
          data: { uid: "009", nickname: "Sky", type: "personal" },
        },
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
  await expect
    .soft(dialog.getByTestId(accounts.siteTypeDetection))
    .toContainText("识别为 WorkBuddy", { timeout: 1000 })
  await expect(dialog.getByTestId(accounts.authTypeTrigger)).toHaveAttribute(
    "data-auth-type",
    "cookie",
  )
  await expect(dialog.getByTestId(accounts.accessTokenInput)).toHaveCount(0)
  await expect(dialog.getByTestId(accounts.autoConfigButton)).toHaveCount(0)
  await expect(
    dialog.getByTestId(accounts.accountFormSectionCheckIn),
  ).toHaveCount(0)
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
  await dialog.getByTestId(accounts.confirmAddButton).click()
  await expect(dialog).toBeHidden({ timeout: 30000 })
  await tab.close()
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    siteType: SITE_TYPES.WORKBUDDY,
    baseUrl: origin,
  })
  expect(saved.authType).toBe("cookie")
  expect(saved.account_info.id).toBe("009")
  expect(saved.account_info.access_token).toBe("")
  const row = page.getByTestId(getAccountManagementListItemTestId(saved.id))
  const capture = async (id: string) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: row,
      captureTarget: row,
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
    views: [{ id: "390", width: 390, height: 844, theme: "light" }],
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
    ).toHaveCount(0)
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
    views: lightAndDarkViews(1280, 900),
  })
  await expect.soft(menu).not.toContainText("签到", { timeout: 1000 })
  await page.keyboard.press("Escape")
  await row.getByTestId(accounts.rowEditButton).click()
  await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue("009")
  await expect(dialog.getByTestId(accounts.siteUrlInput)).toHaveValue(origin)
  await expect(
    dialog.getByTestId(accounts.accountFormSectionCheckIn),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: dialog,
    captureTarget: dialog,
    id: "edit",
    views: lightAndDarkViews(1280, 900),
  })
  await expect(dialog.getByTestId(accounts.siteUrlInput)).toBeDisabled()
  expect(unexpected).toEqual([])
})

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
