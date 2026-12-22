import { writeFile } from "node:fs/promises"
import type { Locator } from "@playwright/test"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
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
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  autoDetectAccountFromAddDialog,
  openAccountManagementPage,
  waitForSavedAccount,
} from "~~/e2e/utils/realSite/accountAdd"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { assertAccountDetectionOutcome } from "~~/scripts/flows/auto-detect.mjs"

const origin = "https://panel.hanhegufei.online"
const methodId = AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn

function capture(extensionDir: string, name: string, ready: Locator) {
  return captureVisualViews({
    page: ready.page(),
    ready,
    extensionDir,
    id: `hanhegufei-${name}`,
  })
}

/** Pin each mocked member flow to one Shanghai day and refresh rule. */
function memberDay() {
  const timezone = "Asia/Shanghai"
  const day = getDayKeyFromUnixSeconds(Date.now() / 1000, timezone)
  const next = new Date(
    Date.parse(day + "T00:00:00+08:00") + 86400000,
  ).toISOString()
  return { day, timezone, next_refresh_at: next, history: [] }
}

test("Hanhegufei saves the signed-in account after an anonymous 401 and completes pending discovery", async ({
  context,
  extensionId,
  page,
}) => {
  const period = memberDay()
  const user = { id: 123, username: "member", balance: 2 }
  const token = "e2e-member-session"
  const identityReads: number[] = []
  let saving = false
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    expect(request.method()).toBe("GET")
    if (path === "/check-in") {
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Member</title><script>
          localStorage.setItem("auth_token", ${JSON.stringify(token)})
          localStorage.setItem("auth_user", JSON.stringify(${JSON.stringify(user)}))
        </script>`,
      })
    }
    const authorization = await request.headerValue("authorization")
    if (path === "/api/v1/auth/me") {
      if (!authorization) {
        identityReads.push(401)
        return route.fulfill({
          status: 401,
          json: {
            code: "UNAUTHORIZED",
            message: "Authorization header is required",
          },
        })
      }
      expect(authorization).toBe(`Bearer ${token}`)
      identityReads.push(200)
      return route.fulfill({ json: { code: 0, message: "ok", data: user } })
    }
    if (path === "/api/v1/settings/public")
      return route.fulfill({
        json: { code: 0, message: "", data: { site_name: "寒鹤的小破站" } },
      })
    if (path === "/api/v1/user/checkin") {
      expect(authorization).toBe(`Bearer ${token}`)
      // Model the short onboarding budget without waiting for the production limiter.
      if (!saving) return route.abort("timedout")
      return route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: { ...period, eligible: true, reason: "available" },
        },
      })
    }
    return route.fulfill({ status: 404 })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
  })
  const site = await context.newPage()
  await site.goto(origin + "/check-in")
  await forceExtensionLanguage(page, "en")
  await openAccountManagementPage({ page, extensionId })
  const dialog = await autoDetectAccountFromAddDialog(page, origin)
  await assertAccountDetectionOutcome({
    page,
    expectedType: SITE_TYPES.SUB2API,
    fields: { userIdInput: String(user.id), accessTokenInput: token },
    saveState: "enabled",
  })
  expect(identityReads[0]).toBe(401)
  await expect(dialog.dialog.locator("#account-check-in-method")).toContainText(
    "Waiting to confirm an available method",
  )
  saving = true
  await dialog.confirmAddButton.click()
  await expect(dialog.dialog).toBeHidden()
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    baseUrl: origin,
    siteType: SITE_TYPES.SUB2API,
    predicate: (account) => account.checkIn.selection.methodId === methodId,
  })
  expect(identityReads).toContain(200)
  expect(saved.account_info.id).toBe(String(user.id))
  expect(saved.checkIn.automaticExecutionEnabled).toBe(true)
  expect(saved.checkIn.selection.mode).toBe(CHECK_IN_SELECTION_MODES.Automatic)
})

// The public MemberCheckinView defines the wire fields. Every site response here is synthetic.
test("Hanhegufei detects, saves, claims the server day and skips a repeat", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  const id = "hanhe"
  const period = memberDay()
  const { day, timezone } = period
  let checked = false
  let onHold = false
  const calls: string[] = []
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === "/api/v1/user/checkin") {
      const post = req.method() === "POST"
      const headers = await req.allHeaders()
      if (post || headers["x-user-ui-request"] === "1") {
        calls.push(req.method())
        expect(Boolean(headers.authorization)).toBe(true)
        expect(headers["x-user-ui-request"]).toBe("1")
        if (post) {
          expect(checked).toBe(false)
          expect(req.postDataJSON()).toEqual({ day })
          expect(url.search).toBe("")
          checked = true
        } else expect(url.searchParams.get("timezone")).toBeTruthy()
      }
      return route.fulfill({
        json: {
          code: 0,
          message: "ok",
          data: {
            eligible: !checked && !onHold,
            reason: onHold
              ? "account_on_hold"
              : checked
                ? "claimed"
                : "available",
            ...period,
            granted: post,
            receipt: checked ? { day, amount: 0.37 } : null,
          },
        },
      })
    }
    if (url.pathname === "/checkin/api/status")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Login</title>",
      })
    if (url.pathname === "/api/v1/settings/public")
      return route.fulfill({
        json: { code: 0, message: "", data: { site_name: "寒鹤的小破站" } },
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
      site_name: "寒鹤的小破站",
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: false,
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
  await method.scrollIntoViewIfNeeded()
  const selected = "Automatic selection: Hanhegufei daily check-in"
  await expect(method).toContainText(selected)
  await capture(extensionDir, "detected", method)
  const toggle = dialog.locator("#account-check-in-automatic-execution")
  await expect(toggle).not.toBeChecked()
  await toggle.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await capture(extensionDir, "off", toggle)
  await toggle.click()
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn)
    .toMatchObject({
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
    })
  await open()
  await expect(method).toContainText(selected)
  await expect(toggle).toBeChecked()
  await toggle.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await capture(extensionDir, "saved", toggle)
  onHold = true
  await detect.click()
  await expect(detect).toBeEnabled()
  const held = dialog
    .locator("#check-in-method-status")
    .getByText(
      "Your previous check-in is under review. Try again once the site confirms it.",
      { exact: true },
    )
  await expect(held).toBeVisible()
  await held.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await capture(extensionDir, "hold", held)
  await expect(
    dialog.getByText(/Your previous check-in is under review/),
  ).toHaveCount(1)
  await expect(
    dialog.getByText("Save changes to apply this detection result."),
  ).toBeVisible()
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker))[0]?.checkIn.methodKnowledge.methods[
          methodId
        ]?.status,
    )
    .toMatchObject({ availability: "disabled" })
  onHold = false
  expect(calls).toContain("GET")
  expect(calls).not.toContain("POST")
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  for (const expected of [
    CHECKIN_RESULT_STATUS.SUCCESS,
    CHECKIN_RESULT_STATUS.SKIPPED,
  ]) {
    await run.click()
    await expect
      .poll(
        async () => {
          const raw = await getPlasmoStorageRawValue<string>(
            worker,
            AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
          )
          return (
            raw &&
            (JSON.parse(raw) as AutoCheckinStatus).perAccount?.[id]?.status
          )
        },
        { timeout: 15000 },
      )
      .toBe(expected)
    await expect(run).toBeEnabled()
    await expect(page.getByText("寒鹤的小破站").first()).toBeVisible()
    await expect(
      page
        .getByText(
          expected === CHECKIN_RESULT_STATUS.SUCCESS
            ? "Check-in successful"
            : "Already checked today",
          { exact: true },
        )
        .first(),
    ).toBeVisible()
    await expect(page.getByText(/0\.37/).first()).toBeVisible()
    await capture(extensionDir, expected, run)
  }
  expect(calls.filter((x) => x === "POST")).toHaveLength(1)
  // The repeat can skip from cached evidence. Explicit redetection must perform a fresh GET.
  const previous = calls.length
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.ACCOUNT)
  await open()
  await detect.click()
  await expect(detect).toBeEnabled()
  await expect(method).toContainText(selected)
  expect(calls.slice(previous)).toEqual(["GET"])
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker))[0]?.checkIn.methodKnowledge.methods[
          methodId
        ]?.status,
    )
    .toMatchObject({
      outcome: "known",
      today: "checked",
      resetTimeZone: timezone,
    })
  await capture(extensionDir, "readback", row)
  const path = testInfo.outputPath("calls.json")
  await writeFile(path, JSON.stringify({ extensionId, day, calls }))
  await testInfo.attach("check-in calls", {
    path,
    contentType: "application/json",
  })
})

test("Hanhegufei explains skipped claims in the current language without another probe", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const period = memberDay()
  const reasons = [
    ["account_on_hold", "原签到记录待核对，请在站点确认后重试。"],
    ["migration_pending", "站点正在迁移原签到记录，迁移完成后才能签到。"],
    ["account_ineligible", "当前账号暂不符合签到条件，详情请联系站点管理员。"],
  ] as const
  const calls: string[] = []
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const req = route.request()
    if (new URL(req.url()).pathname !== "/api/v1/user/checkin")
      return route.fulfill({ status: 404 })
    const { authorization } = await req.allHeaders()
    const reason = reasons.find(([id]) => authorization === `Bearer ${id}`)?.[0]
    expect(reason).toBeDefined()
    calls.push(req.method())
    return route.fulfill({
      json: {
        code: 0,
        message: "ok",
        data: {
          ...period,
          eligible: false,
          reason,
        },
      },
    })
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: true, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(
    worker,
    reasons.map(([id], index) =>
      createStoredAccount({
        id,
        site_name: `Hanhegufei ${index + 1}`,
        site_url: origin,
        site_type: SITE_TYPES.SUB2API,
        account_info: { id: String(index + 1), access_token: id },
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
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
        },
      }),
    ),
  )
  const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#`
  await forceExtensionLanguage(page, "en")
  await page.goto(options + MENU_ITEM_IDS.AUTO_CHECKIN)
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: "Run now", exact: true }).click()
  await expect(
    page.getByText(/Your previous check-in is under review/).first(),
  ).toBeVisible({ timeout: 15000 })
  const translated = await context.newPage()
  await forceExtensionLanguage(translated, "zh-CN")
  await translated.emulateMedia({ reducedMotion: "reduce" })
  await translated.setViewportSize({ width: 1280, height: 960 })
  await translated.goto(options + MENU_ITEM_IDS.AUTO_CHECKIN)
  await waitForExtensionRoot(translated)
  for (const view of ["results", "readiness"]) {
    if (view === "readiness")
      await translated.getByRole("tab", { name: /账号准备状态/ }).click()
    const panel = translated.getByRole("tabpanel")
    await expect(panel.getByText("Hanhegufei 3").first()).toBeVisible()
    for (const [index, [, message]] of reasons.entries()) {
      await expect(
        panel.getByRole("row").filter({ hasText: "Hanhegufei " + (index + 1) }),
      ).toContainText(message)
    }
    if (view === "readiness") {
      // Explanations should wrap before the short account toggle label.
      const enabled = panel.getByText("已启用", { exact: true }).first()
      expect(
        await enabled.evaluate((el) => {
          const range = document.createRange()
          range.selectNodeContents(el)
          return range.getClientRects().length
        }),
      ).toBe(1)
    }
    await capture(extensionDir, view, panel)
  }
  await translated.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.ACCOUNT)
  const row = translated.getByTestId(
    getAccountManagementListItemTestId(reasons[0][0]),
  )
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  const status = translated.locator("#check-in-method-status")
  await status.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await expect(status).toContainText(reasons[0][1])
  await capture(extensionDir, "editor", status)
  expect(calls).toEqual(["GET", "GET", "GET"])
})
