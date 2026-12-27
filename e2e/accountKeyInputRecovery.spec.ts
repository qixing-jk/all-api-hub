import type { Page, Worker } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import type { AddJob } from "~/services/accounts/accountKeyAutoProvisioning/addJobs"
import {
  accountRequestIdentityFingerprint,
  savedReadFingerprint,
} from "~/services/accounts/identity/accountIdentity"
import { WEIWAN_ORIGINS } from "~/services/accountSiteDefinitions/identifiers"
import { STORAGE_KEYS, STORAGE_LOCKS } from "~/services/core/storageKeys"
import { AuthTypeEnum } from "~/types"
import {
  ACCOUNT_KEY_AUTO_PROVISION_MODES,
  ADD_JOB_STATUSES as Status,
} from "~/types/accountKeyAutoProvisioning"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubIsolatedPreviewNetwork,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
  requestAndExpectOptionalPermissions,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { createDeferred } from "~~/tests/test-utils/deferred"

test.use({
  isolatedProfile: true,
  contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
  locale: "zh-CN",
})

const origin = WEIWAN_ORIGINS[0]
const name = "合成测试"
const account = createStoredAccount({
  site_name: "合成站点",
  site_type: SITE_TYPES.WEIWAN,
  site_url: origin,
  authType: AuthTypeEnum.Cookie,
  cookieAuth: { sessionCookie: "storefront_qiyu_customer=fixture-only" },
  account_info: { id: "101", username: "示例101", access_token: "" },
})

async function submit(page: Page) {
  const input = page.locator(`[data-provisioning-status="${Status.Input}"]`)
  await input.getByRole("button", { name: "继续处理", exact: true }).click()
  const dialog = page.getByRole("dialog").last()
  await dialog.getByRole("textbox").first().fill(name)
  await dialog.getByRole("button", { name: "保存密钥" }).click()
}

async function preventFirstDelivery(worker: Worker, missing: boolean) {
  // Use real Chrome delivery errors and the real content origin check.
  // Only interfere with the first creation, including its tab retries.
  await worker.evaluate(
    ({ action, missing }) => {
      let first: string | undefined
      let attempts = 0
      chrome.tabs.sendMessage = new Proxy(chrome.tabs.sendMessage, {
        apply(send, target, args) {
          const message = args[1]
          if (
            message?.action === action &&
            message.fetchOptions?.method === "POST"
          ) {
            first ??= message.requestId
            if (message.requestId === first) {
              Object.assign(globalThis, { failedRepairAttempts: ++attempts })
              if (missing) args.splice(2, 0, { frameId: 999999 })
              else
                args[1] = {
                  ...message,
                  expectedOrigin: "https://other.invalid",
                }
            }
          }
          return Reflect.apply(send, target, args)
        },
      })
    },
    { action: RuntimeActionIds.ContentPerformTempWindowFetch, missing },
  )
  return () =>
    worker.evaluate(() => Reflect.get(globalThis, "failedRepairAttempts"))
}

const Pause = {
  Document: "document",
  Post: "POST",
  MissingReceiver: "missing receiver",
  OriginMismatch: "origin mismatch",
} as const

for (const pause of Object.values(Pause)) {
  test(`recovers without duplicate creation after closing the account page (${pause})`, async ({
    page,
    context,
    extensionId,
  }) => {
    await stubIsolatedPreviewNetwork(context)
    const worker = await getServiceWorker(context)
    const unsent =
      pause === Pause.MissingReceiver || pause === Pause.OriginMismatch
    const attempts = unsent
      ? await preventFirstDelivery(worker, pause === Pause.MissingReceiver)
      : undefined
    const job: AddJob = {
      accountId: account.id,
      fingerprint: await savedReadFingerprint(account, "account-key-add", 0),
      identityFingerprint: await accountRequestIdentityFingerprint(account),
      mode: ACCOUNT_KEY_AUTO_PROVISION_MODES.Default,
      status: Status.Input,
      completed: [],
      profileIds: [],
      updatedAt: 1,
    }
    const read = async () =>
      (
        await getPlasmoStorageJsonValue<AddJob[]>(worker, STORAGE_KEYS.ADD_JOBS)
      )?.[0]
    await seedUserPreferences(worker, {
      themeMode: "light",
      tempWindowFallback: { enabled: true },
      autoCheckin: { globalEnabled: false },
    })
    await seedStoredAccounts(worker, [account])
    await setPlasmoStorageValue(worker, STORAGE_KEYS.ADD_JOBS, [job], {
      lock: STORAGE_LOCKS.ACCOUNT_STORAGE,
    })
    const posts: { id?: string; name: string; source: string }[] = []
    const gate = createDeferred<void>()
    let held = false
    let sessions = 0
    let visible = false
    const token = createStubApiToken({
      id: 21,
      user_id: 101,
      name,
      group: "",
      remain_quota: 0,
      cross_group_retry: false,
    })
    await context.route(origin + "/**", async (route) => {
      const req = route.request()
      const path = new URL(req.url()).pathname
      const reply = (data: unknown) =>
        route.fulfill({ json: { success: true, data } })
      if (req.resourceType() === "document") {
        if (pause !== Pause.Post && !held) {
          held = true
          await gate.promise
        }
        return route.fulfill({
          contentType: "text/html",
          body: "<html><head><title>Fixture</title></head><body>Local synthetic console</body></html>",
        })
      }
      if (path === "/api/storefront/session") {
        sessions++
        return reply({
          authenticated: true,
          user: { id: 101, username: "fixture" },
        })
      }
      if (path === "/api/token/") {
        if (req.method() === "POST") {
          posts.push({
            id: req.headers()["new-api-user"],
            name: req.postDataJSON().name,
            source: new URL(req.frame().url()).origin,
          })
          if (pause === Pause.Post && !held) {
            held = true
            await gate.promise
          }
          return reply(token)
        }
        // Keep inventory stale until the user explicitly requests verification.
        return reply({
          page: 1,
          page_size: 100,
          total: visible ? 1 : 0,
          items: visible ? [token] : [],
        })
      }
      if (path.endsWith("user/self/groups"))
        return reply({ default: { desc: "default", ratio: 1 } })
      return route.fulfill({ status: 404, body: "fixture" })
    })
    const open = async (view: Page) => {
      installExtensionPageGuards(view)
      await view.setViewportSize({ width: 1100, height: 730 })
      await view.emulateMedia({ reducedMotion: "reduce" })
      await forceExtensionLanguage(view, "zh-CN")
      await view.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
      )
      await expect(view.locator("[data-provisioning-status]")).toBeVisible()
    }
    await open(page)
    await requestAndExpectOptionalPermissions(page, ["cookies"])
    await submit(page)
    const reopened = await context.newPage()
    const resubmit = pause === Pause.Document
    try {
      await expect.poll(() => held).toBe(true)
      await page.close()
      await open(reopened)
      expect((await read())?.status).toBe(
        pause === Pause.Post ? Status.Uncertain : Status.Input,
      )
      if (resubmit) {
        await submit(reopened)
        await expect.poll(() => sessions).toBe(2)
      }
    } finally {
      gate.resolve()
    }
    const notice = reopened.locator("[data-provisioning-status]")
    if (attempts) {
      await expect
        .poll(attempts, { timeout: 15000 })
        .toBe(pause === Pause.MissingReceiver ? 5 : 1)
      await expect(notice).toHaveAttribute(
        "data-provisioning-status",
        Status.Input,
        { timeout: 15000 },
      )
      const restored = await read()
      expect(restored).toMatchObject({ status: Status.Input, completed: [] })
      expect(restored?.updatedAt).toBeGreaterThan(job.updatedAt)
      expect(restored?.pending).toBeUndefined()
      expect(restored?.repairClaim).toBeUndefined()
      expect(posts).toHaveLength(0)
      await submit(reopened)
      await expect(reopened.getByText(/账号密钥补全完成/).first()).toBeVisible({
        timeout: 20000,
      })
      await expect(notice).toHaveCount(0)
      expect(await read()).toBeUndefined()
      expect(posts).toEqual([{ id: "101", name, source: origin }])
      return
    }
    await expect.poll(() => posts.length).toBeGreaterThan(0)
    if (resubmit) {
      const result = reopened
        .getByRole("dialog")
        .filter({ hasText: "部分密钥需要核实" })
      await expect(result).toBeVisible({ timeout: 20000 })
      await result
        .getByRole("button", { name: "关闭", exact: true })
        .last()
        .click()
    }
    expect(posts).toEqual([{ id: "101", name, source: origin }])
    await expect(notice).toHaveAttribute(
      "data-provisioning-status",
      Status.Uncertain,
    )
    expect(await read()).toMatchObject({
      status: Status.Uncertain,
      pending: "default",
    })
    await expect(notice.getByRole("button", { name: "继续处理" })).toHaveCount(
      0,
    )
    // The first check may race inventory replication. Never authorize a new
    // create solely because the previously submitted key is still absent.
    const check = notice.getByRole("button", { name: "重新检查" })
    await check.click()
    await expect
      .poll(read)
      .toMatchObject({ attempt: 1, status: Status.Uncertain })
    await expect(notice).toHaveAttribute(
      "data-provisioning-status",
      Status.Uncertain,
    )
    visible = true
    await check.click()
    await expect(notice).toHaveAttribute(
      "data-provisioning-status",
      Status.Verified,
    )
    expect(posts).toHaveLength(1)
  })
}
