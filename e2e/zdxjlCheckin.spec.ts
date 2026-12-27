import type { Worker } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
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
  getPlasmoStorageJsonValue,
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

// Synthetic account and intercepted HTTPS only. The deployment has no verified mirror.
const origin = "https://zdxjl.com"

const readResult = async (worker: Worker, id: string) =>
  (
    await getPlasmoStorageJsonValue<AutoCheckinStatus>(
      worker,
      AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
    )
  )?.perAccount?.[id]

const midnightTest = test.extend({ isolatedProfile: true })

midnightTest(
  "Zdxjl allows the next day's run after a duplicate crosses midnight",
  async ({ context, extensionDir, extensionId, page }, testInfo) => {
    const id = "zdxjl"
    const methodId = "zdxjl:daily-checkin"
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    // The page clock does not control the MV3 worker's batch or provider clocks.
    const start = await worker.evaluate(() => {
      globalThis.Date = new Proxy(Date, {
        construct: (target, args) =>
          Reflect.construct(target, args.length ? args : [Date.now()]),
      })
      return new Date(2026, 11, 26, 23, 59, 59).getTime()
    })
    const setTime = async (time: number) => {
      await page.clock.setFixedTime(time)
      await worker.evaluate((now) => {
        Date.now = () => now
      }, time)
    }
    await setTime(start)
    const calls: string[] = []
    let posts = 0
    let beforePublication: AutoCheckinStatus | null | undefined
    await context.route(origin + "/**", async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      if (path === "/api/v1/activity/state") {
        expect(req.method()).toBe("GET")
        calls.push("GET")
        return route.fulfill({ json: { checked_in_today: posts > 1 } })
      }
      if (path === "/api/v1/activity/checkin") {
        expect(req.method()).toBe("POST")
        calls.push("POST")
        posts += 1
        if (posts === 1) await setTime(start + 2000)
        else
          beforePublication =
            await getPlasmoStorageJsonValue<AutoCheckinStatus>(
              worker,
              AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
            )
        return route.fulfill({
          json: { already_checked_in: posts === 1, amount: 0.37 },
        })
      }
      return route.fulfill({ status: 404, body: "404 page not found" })
    })
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id,
        site_name: "绿萝中转站",
        site_url: origin,
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: {
                  outcome: "matched",
                  evidence: { source: "probe", observedAt: start },
                },
              },
            },
          },
        },
      }),
    ])
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 960 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    await waitForExtensionRoot(page)
    const run = page.getByRole("button", { name: "Run now", exact: true })
    await run.click()
    await expect
      .poll(() => readResult(worker, id))
      .toMatchObject({ status: "already_checked" })
    await expect(run).toBeEnabled()
    const first = await readResult(worker, id)
    const firstCalls = [...calls]
    const saved = (await readStoredAccounts(worker))[0]?.checkIn.methodKnowledge
      .methods[methodId]?.status
    const row = page.getByRole("row", { name: /绿萝中转站/ })
    // The status badge is already date-neutral. Check the message separately.
    const message = row.getByRole("cell").nth(2)
    await captureVisualViews({
      page,
      extensionDir,
      ready: message,
      captureTarget: row,
      id: "zdxjl-midnight-receipt",
    })
    await expect(message).toHaveText("Already checked in")
    await setTime(start + 61000)
    await run.click()
    await expect
      .poll(() => readResult(worker, id))
      .toMatchObject({ timestamp: start + 61000 })
    await expect(run).toBeEnabled()
    const second = await readResult(worker, id)
    await testInfo.attach("midnight", {
      body: JSON.stringify({ first, saved, firstCalls, second, calls }),
      contentType: "application/json",
    })
    await expect(message).toHaveText("Check-in successful")
    await captureVisualViews({
      page,
      extensionDir,
      ready: run,
      id: "zdxjl-midnight",
    })
    expect(firstCalls).toEqual(["GET", "POST", "GET"])
    expect(first?.siteDay).toBeNull()
    expect(saved).toMatchObject({ today: "not_checked" })
    expect(second).toMatchObject({ status: "success", siteDay: "2026-12-27" })
    expect(posts).toBe(2)

    // Replay an interrupted worker with yesterday's receipt still on screen.
    expect(beforePublication?.pendingClaims).toHaveLength(1)
    await seedAutoCheckinStatus(worker, beforePublication!)
    await setTime(start + 62000)
    await page.reload()
    await waitForExtensionRoot(page)
    const verify = row.getByRole("button", {
      name: "Verify status",
      exact: true,
    })
    await expect(verify).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: verify,
      captureTarget: row,
      id: "zdxjl-pending-verification",
    })
    const previous = calls.length
    await verify.click()
    await expect
      .poll(
        async () =>
          (
            await getPlasmoStorageJsonValue<AutoCheckinStatus>(
              worker,
              AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
            )
          )?.pendingClaims,
      )
      .toEqual([])
    await expect(verify).toBeHidden()
    expect(await readResult(worker, id)).toEqual(first)
    expect(calls.slice(previous)).toEqual(["GET"])
  },
)

test("Zdxjl detects an already checked member with standard Sub2API identity responses", async ({
  context,
  extensionId,
  page,
}) => {
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoFillCurrentSiteUrlOnAccountAdd: false,
    autoProvisionKeyOnAccountAdd: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const user = { id: 123, username: "member", balance: 2 }
  const token = "e2e-member-session"
  const identityReads: number[] = []
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    expect(request.method()).toBe("GET")
    if (path === "/activity")
      return route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><title>Activity - 绿萝中转站</title><script>
        localStorage.setItem("auth_token",${JSON.stringify(token)})
        localStorage.setItem("auth_user",JSON.stringify(${JSON.stringify(user)}))
      </script>`,
      })
    const ok = (data: unknown) =>
      route.fulfill({ json: { code: 0, message: "ok", data } })
    if (path === "/api/v1/settings/public")
      return ok({ site_name: "绿萝中转站" })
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
      expect(authorization).toBe("Bearer " + token)
      identityReads.push(200)
      return ok(user)
    }
    if (path === "/api/v1/activity/state") {
      expect(authorization).toBe("Bearer " + token)
      return ok({ checked_in_today: true })
    }
    return route.fulfill({ status: 404, body: "404 page not found" })
  })
  const site = await context.newPage()
  await site.goto(origin + "/activity")
  await forceExtensionLanguage(page, "en")
  await openAccountManagementPage({ page, extensionId })
  const dialog = await autoDetectAccountFromAddDialog(page, origin)
  await assertAccountDetectionOutcome({
    page,
    expectedType: SITE_TYPES.SUB2API,
    fields: { userIdInput: String(user.id), accessTokenInput: token },
    saveState: "enabled",
  })
  await dialog.confirmAddButton.click()
  await expect(dialog.dialog).toBeHidden()
  const saved = await waitForSavedAccount({
    serviceWorker: worker,
    baseUrl: origin,
    siteType: SITE_TYPES.SUB2API,
    predicate: (account) =>
      account.checkIn.selection.methodId === "zdxjl:daily-checkin",
  })
  expect(identityReads[0]).toBe(401)
  expect(identityReads).toContain(200)
  expect(saved.account_info.id).toBe(String(user.id))
  expect(
    saved.checkIn.methodKnowledge.methods["zdxjl:daily-checkin"]?.status,
  ).toMatchObject({ today: "checked" })
})

test("Zdxjl discovers ordinary check-in, saves, runs once and skips a repeat", async ({
  context,
  extensionDir,
  extensionId,
  page,
}, testInfo) => {
  const id = "zdxjl"
  const calls: string[] = []
  let checked = false
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname === "/api/v1/activity/state") {
      expect(req.method()).toBe("GET")
      expect(req.headers().authorization).toBe("Bearer e2e-token")
      expect(url.searchParams.get("timezone")).toBeTruthy()
      calls.push("GET")
      return route.fulfill({
        json: {
          code: 0,
          data: { checked_in_today: checked, tickets: { available: 0 } },
        },
      })
    }
    if (url.pathname === "/api/v1/activity/checkin") {
      expect(req.method()).toBe("POST")
      expect(req.headers().authorization).toBe("Bearer e2e-token")
      expect(req.postDataJSON()).toEqual({})
      expect(url.search).toBe("")
      calls.push("POST")
      checked = true
      return route.fulfill({
        json: { code: 0, data: { already_checked_in: false, amount: 0.37 } },
      })
    }
    expect(req.method()).toBe("GET")
    expect(url.pathname).not.toContain("/activity/")
    if (url.pathname === "/api/v1/settings/public")
      return route.fulfill({
        json: { code: 0, message: "", data: { site_name: "绿萝中转站" } },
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
      site_name: "绿萝中转站",
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: false,
        selection: { mode: "automatic" },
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
  await expect(detect).toBeEnabled({ timeout: 30000 })
  const toggle = dialog.locator("#account-check-in-automatic-execution")
  await expect(toggle).not.toBeChecked()
  await method.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await captureVisualViews({
    page,
    extensionDir,
    ready: method,
    captureTarget: dialog,
    id: "zdxjl-detected",
  })
  const selected = "Automatic selection: ZDXJL daily check-in"
  await expect(method).toContainText(selected)
  expect(calls).toEqual(["GET"])
  await toggle.click()
  await dialog
    .getByRole("button", { name: "Save Changes", exact: true })
    .click()
  await expect(dialog).toBeHidden()
  await expect
    .poll(async () => (await readStoredAccounts(worker))[0]?.checkIn)
    .toMatchObject({
      automaticExecutionEnabled: true,
      selection: { mode: "automatic", methodId: "zdxjl:daily-checkin" },
    })
  await open()
  await expect(method).toContainText(selected)
  await expect(toggle).toBeChecked()
  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  expect(calls).not.toContain("POST")
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.AUTO_CHECKIN)
  const run = page.getByRole("button", { name: "Run now", exact: true })
  for (const status of ["success", "skipped"]) {
    await run.click()
    await expect
      .poll(async () => (await readResult(worker, id))?.status, {
        timeout: 15000,
      })
      .toBe(status)
    await expect(run).toBeEnabled()
    await expect(
      page
        .getByText(
          status === "success"
            ? "Check-in successful"
            : "Already checked today",
          { exact: true },
        )
        .first(),
    ).toBeVisible()
    await expect(page.getByText(/0\.37/)).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: run,
      id: `zdxjl-${status}`,
    })
  }
  expect(calls.filter((call) => call === "POST")).toHaveLength(1)
  await page.evaluate((hash) => {
    location.hash = hash
  }, MENU_ITEM_IDS.ACCOUNT)
  await open()
  const previous = calls.length
  await detect.click()
  await expect(detect).toBeEnabled({ timeout: 30000 })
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
          "zdxjl:daily-checkin"
        ]?.status,
    )
    .toMatchObject({ today: "checked" })
  await testInfo.attach("requests", {
    body: JSON.stringify({ extensionId, calls }),
    contentType: "application/json",
  })
})
