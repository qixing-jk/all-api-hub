import type { BrowserContext, Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  createStubApiToken,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({ isolatedProfile: true })

const ORIGIN = "https://cleanup-copy.example.invalid"
const KEY = "sk-existing-token"
const BASE = "https://example.com/v1"

const seedBase = async (
  context: BrowserContext,
  page: Page,
  pair: boolean,
  interactive: boolean,
) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [createStoredAccount()])
  const tokens = [createStubApiToken({ name: "Request count key", key: KEY })]
  if (pair)
    tokens.push(
      createStubApiToken({ id: 2, name: "Second key", key: "sk-second-token" }),
    )
  await stubNewApiSiteRoutes(context, { initialTokens: tokens })
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: {
      baseUrl: ORIGIN,
      adminToken: "fixture-admin",
      userId: "1",
      username: "fixture-user",
      email: "fixture@example.invalid",
      totpSecret: interactive ? "" : "JBSWY3DPEHPK3PXP",
      password: "fixture-password",
    },
  })
  return worker
}

const getPending = (worker: Awaited<ReturnType<typeof getServiceWorker>>) =>
  worker.evaluate(async () => {
    const raw = (await chrome.storage.local.get("linkedChannelCleanupTasks"))
      .linkedChannelCleanupTasks
    const list = typeof raw === "string" ? JSON.parse(raw) : (raw ?? [])
    return list.map((x: { sourceDeleted: boolean; targets: unknown[] }) => [
      x.sourceDeleted,
      x.targets.length,
    ])
  })

async function openKeys(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  extensionDir: string,
  pair = false,
  source: "qulink" | "dahl" | "mixed" | "new-api" = "new-api",
  interactive = false,
) {
  const pageErrors: string[] = []
  page.on("pageerror", (error) => pageErrors.push(error.message))
  const worker = await seedBase(context, page, pair, interactive)
  const events: string[] = []
  const qulink = source === "qulink"
  const mixed = source === "mixed"
  const dahl = source === "dahl" || mixed
  const dahlOrigin = "https://inference.dahl.global"
  if (dahl) {
    const id = "11111111-1111-4111-8111-111111111111"
    const account = createStoredAccount({
      site_url: dahlOrigin,
      site_type: SITE_TYPES.DAHL,
      account_info: { id },
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "dahl_session=fixture" },
    })
    await seedStoredAccounts(
      worker,
      mixed
        ? [
            account,
            createStoredAccount({ id: "ordinary", site_name: "Ordinary" }),
          ]
        : [account],
    )
    await context.route(dahlOrigin + "/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      if (
        pair &&
        path.endsWith("/keys/8") &&
        route.request().method() === "DELETE"
      ) {
        events.push("source revoke rejected")
        return route.fulfill({
          status: 403,
          json: { message: "permission denied" },
        })
      }
      if (path.endsWith("/keys/7") && route.request().method() === "DELETE") {
        events.push("source revoke")
        failChannel = 17
        return route.fulfill({ json: { ok: true } })
      }
      if (path.endsWith("/keys"))
        return route.fulfill({
          json: {
            keys: (pair ? [7, 8] : [7]).map((id) => ({
              id,
              token: "dahl_test" + id,
              masked: "dahl_•••",
              created_at: "2026-01-01T00:00:00Z",
              total_tokens: 10,
              available_tokens: 5,
              status:
                id === 7 && events.includes("source revoke")
                  ? "revoked"
                  : "active",
            })),
          },
        })
      return route.fulfill({ json: { user: { user_id: id, username: "E2E" } } })
    })
  }
  if (qulink) {
    const account = createStoredAccount({
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=fixture" },
      site_type: SITE_TYPES.QULINK,
      site_url: "https://qulink.cyou",
    })
    await seedStoredAccounts(worker, [account])
    const profile = createStoredApiCredentialProfile({
      apiKey: KEY,
      baseUrl: "https://qulink.cyou/v1",
    })
    const key = {
      id: "free:1",
      asset: "free",
      hint: "sk-…token",
      capScope: "unlimited",
      spentTotalMicro: 0,
      enabled: true,
      name: "Linked key",
      secretAvailable: false,
    }
    await seedApiCredentialProfiles(
      worker,
      [profile],
      [
        {
          id: "link",
          profileId: profile.id,
          locator: {
            source: "account_key_resource",
            ref: {
              accountId: account.id,
              scopeKey: "account",
              siteType: SITE_TYPES.QULINK,
              resourceId: key.id,
            },
          },
          state: "active",
          linkedBy: "user",
          createdAt: profile.createdAt,
          updatedAt: profile.updatedAt,
        },
      ],
    )
    await context.route("https://qulink.cyou/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path.endsWith("/key-delete")) events.push("source delete")
      const data = path.endsWith("/keys")
        ? {
            keys: events.includes("source delete") ? [] : [key],
            micro_per_point: 1000,
          }
        : path.endsWith("/wallets")
          ? { token: "preview" }
          : { result: { deleted: true } }
      return route.fulfill({ json: data })
    })
  }
  const deleted = new Set<number>()
  let failChannel: number | undefined = qulink ? 17 : undefined
  let rejectReadback = !pair && !dahl
  const channel = {
    id: 17,
    name: "Request count channel",
    type: 1,
    status: 1,
    key: dahl ? "dahl_test7" : KEY,
    base_url: dahl
      ? dahlOrigin + "/v1"
      : qulink
        ? "https://qulink.cyou/v1"
        : BASE,
    models: "model-a",
    group: "default",
  }
  const channels = [channel]
  if (mixed)
    channels.push({
      ...channel,
      id: 18,
      key: KEY,
      base_url: BASE,
      name: "Ordinary channel",
    })
  if (pair)
    channels.push({
      ...channel,
      id: 18,
      key: dahl ? "dahl_test8" : "sk-second-token",
      name: "Second channel",
    })
  await page.addInitScript(() => {
    if (location.protocol !== "chrome-extension:") return
    const read = chrome.storage.local.get.bind(chrome.storage.local)
    const state = Object.assign(window, {
      rejectCleanupReadback: false,
      rejectedCleanupReads: 0,
      pausePoll: false,
      rejectOnce: false,
    })
    // Keep storage notifications and locks intact while controlling the next tick.
    const interval = window.setInterval.bind(window)
    window.setInterval = ((
      fn: TimerHandler,
      delay?: number,
      ...args: unknown[]
    ) => {
      if (delay !== 1000 || typeof fn !== "function")
        return interval(fn, delay, ...args)
      return interval(() => {
        if (!state.pausePoll) fn(...args)
      }, delay)
    }) as typeof window.setInterval
    window.addEventListener(
      "click",
      () => {
        if (state.rejectOnce) state.rejectCleanupReadback = true
      },
      true,
    )
    chrome.storage.local.get = ((keys: unknown, ...args: unknown[]) => {
      if (
        state.rejectCleanupReadback &&
        Array.isArray(keys) &&
        keys.includes("linkedChannelCleanupTasks")
      ) {
        state.rejectedCleanupReads++
        if (state.rejectOnce) {
          state.rejectOnce = false
          state.rejectCleanupReadback = false
        }
        return Promise.reject(
          new Error("Controlled cleanup storage read failure"),
        )
      }
      return Reflect.apply(read, undefined, [keys, ...args])
    }) as typeof chrome.storage.local.get
  })
  const changeReadback = (reject: boolean) =>
    page.evaluate((reject) => {
      Object.assign(window, { rejectCleanupReadback: reject })
    }, reject)
  await context.route("https://example.com/api/token/*", async (route) => {
    if (route.request().method() === "DELETE") {
      const second = route.request().url().endsWith("/2")
      failChannel = mixed || second ? 18 : 17
      events.push("source DELETE " + (second ? 2 : 1))
    }
    await route.fallback()
  })
  await context.route(`${ORIGIN}/**`, async (route) => {
    const path = new URL(route.request().url()).pathname
    const item = channels.find(({ id }) => path.split("/").includes(String(id)))
    if (item && route.request().method() === "DELETE") {
      events.push("channel DELETE " + item.id)
      deleted.add(item.id)
      return route.fulfill({ json: { success: true, data: null } })
    }
    if (item && path.endsWith("/key")) {
      if (qulink) events.push("channel check")
      if (failChannel === item.id) {
        if (!qulink) events.push("channel read rejected " + item.id)
        if (rejectReadback && !qulink) await changeReadback(true)
        return route.fulfill({
          status: 403,
          json: { success: false, message: "permission denied", code: 403 },
        })
      }
      return route.fulfill({ json: { success: true, data: { key: item.key } } })
    }
    if (item) {
      return route.fulfill({ json: { success: true, data: item } })
    }
    if (path === "/api/channel/" || path === "/api/channel/search") {
      const items = channels.filter(({ id }) => !deleted.has(id))
      return route.fulfill({
        json: { success: true, data: { items, total: items.length } },
      })
    }
    if (path === "/api/verify") {
      return route.fulfill({
        json: {
          success: true,
          data: { expires_at: Math.floor(Date.now() / 1000) + 600 },
        },
      })
    }
    if (path.includes("status") || path.includes("passkey")) {
      return route.fulfill({
        json: { success: true, data: { enabled: path.includes("2fa") } },
      })
    }
    return route.fulfill({ json: { success: true, data: ["default"] } })
  })

  const rejectedReads = () =>
    page.evaluate(() => {
      const state: Window & { rejectedCleanupReads?: number } = window
      return state.rejectedCleanupReads ?? 0
    })
  const capture = (id: string, captureTarget?: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready: page.getByTestId("options-app"),
      captureTarget,
      views: [
        { id: "wide", width: 1440, height: 900, theme: "light" },
        { id: "narrow", width: 430, height: 820, theme: "light" },
      ],
    })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=e2e-account-1`,
  )
  await waitForExtensionRoot(page)
  const deleteKey = page.getByRole("button", { name: "删除密钥", exact: true })
  const retry = page.getByRole("button", { name: "重试清理", exact: true })
  const confirm = page.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton,
  )
  return {
    pageErrors,
    worker,
    retry,
    deleteKey,
    confirm,
    events,
    changeReadback,
    rejectedReads,
    capture,
    allowCleanup: () => {
      failChannel = undefined
    },
    rejectNextResult: () => {
      rejectReadback = true
    },
  }
}

test("source deletion and retry report an unreadable cleanup result and allow recovery", async ({
  context,
  page,
  extensionId,
  extensionDir,
}, testInfo) => {
  const {
    pageErrors,
    worker,
    retry,
    deleteKey,
    confirm,
    events,
    changeReadback,
    rejectedReads,
    allowCleanup,
    capture,
  } = await openKeys(context, page, extensionId, extensionDir)
  const success = page.getByText("密钥 Request count key 已删除", {
    exact: true,
  })
  await deleteKey.click()
  await confirm.click()
  await expect(deleteKey).toHaveCount(0)
  await expect.poll(rejectedReads).toBeGreaterThan(0)
  expect(await getPending(worker)).toEqual([[true, 1]])
  const showedSuccess = await success.isVisible()
  await expect
    .soft(page.getByText(/来源密钥已删除，但暂时无法确认清理状态/))
    .toBeVisible({ timeout: 1500 })
  await expect.soft(retry).toBeEnabled({ timeout: 1500 })
  expect.soft(showedSuccess).toBe(false)
  await capture("01-delete-readback-rejected")

  await changeReadback(false)
  await expect(page.getByText(/Request count channel/)).toBeVisible()
  const beforeRetry = await rejectedReads()
  await retry.click()
  await expect.poll(rejectedReads).toBeGreaterThan(beforeRetry)
  await expect.soft(retry).toBeEnabled({ timeout: 1500 })
  await expect
    .soft(page.getByText("重试后暂时无法确认清理状态，请再试一次。"))
    .toBeVisible({ timeout: 1500 })
  expect(await getPending(worker)).toEqual([[true, 1]])
  await capture("02-retry-readback-rejected")

  allowCleanup()
  await changeReadback(false)
  await expect(retry).toBeEnabled()
  await retry.click()
  await expect(page.getByText(/Request count channel/)).toHaveCount(0)
  await expect(retry).toHaveCount(0)
  expect(await getPending(worker)).toEqual([])
  await capture("03-recovered")
  expect(events).toEqual([
    "source DELETE 1",
    "channel read rejected 17",
    "channel read rejected 17",
    "channel DELETE 17",
  ])
  await testInfo.attach("events", {
    body: JSON.stringify(events),
    contentType: "application/json",
  })
  expect(pageErrors).toEqual([])
})

for (const order of [
  "direct",
  "poll",
  "fallback",
  "recovered direct",
  "recovered poll",
  "peer direct",
  "peer poll",
] as const) {
  test(
    "retry after deleting a second source: " + order,
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        pageErrors,
        worker,
        deleteKey,
        confirm,
        retry,
        events,
        allowCleanup,
        capture,
        rejectNextResult,
        changeReadback,
      } = await openKeys(context, page, extensionId, extensionDir, true)
      const first = page
        .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
        .filter({ hasText: "Request count key" })
      await first.getByRole("button", { name: "删除密钥", exact: true }).click()
      await confirm.click()
      await expect(page.getByText(/Request count channel/)).toBeVisible()
      allowCleanup()
      await page.evaluate(() => {
        Object.assign(window, { pausePoll: true })
      })
      const recovered = order.startsWith("recovered")
      if (recovered) rejectNextResult()
      await deleteKey.click()
      await confirm.click()
      const warning = page.getByText(/密钥 Second key 已删除，但/)
      const unknown = page.getByText(/来源密钥已删除，但暂时无法确认清理状态/)
      await expect(recovered ? unknown : warning).toBeVisible()
      if (order === "fallback") {
        await expect(
          page.getByText(/密钥 Request count key 已删除，但/),
        ).toBeVisible()
        await capture("pair-before-fallback")
      }
      expect(await getPending(worker)).toEqual([
        [true, 1],
        [true, 1],
      ])
      const second = page.getByText(/Second channel/)
      await expect(second).toHaveCount(0)
      events.push("A visible, B saved")
      if (recovered) await changeReadback(false)
      if (order.endsWith("poll")) {
        await page.evaluate(() => {
          Object.assign(window, { pausePoll: false })
        })
        await expect(second).toBeVisible()
        events.push("B visible")
      }
      if (order === "fallback")
        await page.evaluate(() => {
          Object.assign(window, { rejectOnce: true })
        })
      allowCleanup()
      const peer = order.startsWith("peer")
      if (peer) {
        // Hold the same original-page snapshot in both orders until the
        // other tab finishes. A rejected read cannot confirm completion.
        await changeReadback(true)
        const other = await context.newPage()
        try {
          await forceExtensionLanguage(other, "zh-CN")
          await other.goto(page.url())
          await expect(other.getByText(/Second channel/)).toBeVisible()
          events.push("peer retry")
          await other
            .getByRole("button", { name: "重试清理", exact: true })
            .click()
          await expect(other.getByText(/Second channel/)).toHaveCount(0)
          expect(await getPending(worker)).toEqual([])
          await expect(warning).toBeVisible()
          await expect(second).toHaveCount(order.endsWith("poll") ? 1 : 0)
          events.push("peer empty, B notice still present")
        } finally {
          await other.close()
        }
        await changeReadback(false)
        await page.evaluate(() => {
          Object.assign(window, { pausePoll: false })
        })
      } else {
        events.push("retry")
        await retry.click()
      }
      await expect(page.getByText(/Request count channel/)).toHaveCount(0)
      await expect(
        page.getByText(/密钥 Request count key 已删除，但/),
      ).toHaveCount(0)
      if (peer) {
        await expect(retry).toHaveCount(0)
        await expect.soft(warning).toHaveCount(0, { timeout: 3200 })
        events.push("original empty, B notices: " + (await warning.count()))
      } else if (order !== "fallback") await expect(warning).toHaveCount(0)
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log(order, events, await getPending(worker), {
          warning: await warning.isVisible(),
          failed: await page.getByText(/重试未完成/).isVisible(),
        })
      await capture("pair-" + order.replace(" ", "-"))
      await expect
        .soft(page.getByText(/重试未完成/))
        .toHaveCount(0, { timeout: 500 })
      if (order === "fallback") {
        expect(await getPending(worker)).toEqual([[true, 1]])
        await expect(second).toBeVisible()
        await expect(warning).toBeVisible()
        events.push("retry remaining")
        await retry.click()
      }
      // The button also loses its idle label while busy. Wait for the row itself.
      await expect(second).toHaveCount(0)
      await expect(retry).toHaveCount(0)
      expect(await getPending(worker)).toEqual([])
      await expect(warning).toHaveCount(0)
      await expect(unknown).toHaveCount(0)
      if (order === "fallback" && process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("fallback recovered", events, await getPending(worker))
      expect(events.filter((x) => x.includes("DELETE"))).toEqual([
        "source DELETE 1",
        "source DELETE 2",
        "channel DELETE 17",
        "channel DELETE 18",
      ])
      expect(pageErrors).toEqual([])
    },
  )
}

async function rejectNextCleanupSave(page: Page) {
  await page.evaluate(() => {
    const write = chrome.storage.local.set.bind(chrome.storage.local)
    chrome.storage.local.set = ((
      values: Record<string, unknown>,
      ...args: unknown[]
    ) => {
      if ("linkedChannelCleanupTasks" in values) {
        chrome.storage.local.set = write
        return Promise.reject(new Error("controlled local save failure"))
      }
      return Reflect.apply(write, undefined, [values, ...args])
    }) as typeof chrome.storage.local.set
  })
}

test("a local save failure keeps the source and allows retry", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const { worker, deleteKey, confirm, events, capture, pageErrors } =
    await openKeys(context, page, extensionId, extensionDir)
  await rejectNextCleanupSave(page)
  await deleteKey.click()
  await confirm.click()
  await expect(
    page.getByRole("alert").filter({ hasText: "来源密钥未删除" }),
  ).toBeVisible()
  expect(events).toEqual([])
  expect(await getPending(worker)).toEqual([])
  await capture("save")
  await expect(page.getByText(/无法在本地保存清理任务/)).toBeVisible({
    timeout: 1000,
  })
  await expect(page.getByText(/未能完整读取管理站点/)).toHaveCount(0)
  await confirm.click()
  await expect(deleteKey).toHaveCount(0)
  await expect(
    page.getByText(/来源密钥已删除，但暂时无法确认清理状态/),
  ).toBeVisible()
  expect(events).toEqual(["source DELETE 1", "channel read rejected 17"])
  expect(pageErrors).toEqual([])
})

async function leaveKeys(page: Page) {
  await page.evaluate(() => {
    location.hash = "account"
  })
  await expect(
    page.getByTestId("account-management-add-account-button"),
  ).toBeVisible()
  await expect(
    page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
  ).toHaveCount(0)
}

async function returnToKeys(page: Page) {
  await page.evaluate(() => {
    location.hash = "keys?accountId=e2e-account-1"
  })
  await expect(
    page.getByTestId(KEY_MANAGEMENT_TEST_IDS.addTokenButton),
  ).toBeVisible()
}

for (const order of ["before", "after"] as const) {
  test(
    "read access returns " + order + " returning to keys",
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        deleteKey,
        confirm,
        retry,
        events,
        worker,
        allowCleanup,
        changeReadback,
        capture,
        rejectedReads,
        pageErrors,
      } = await openKeys(context, page, extensionId, extensionDir)
      await deleteKey.click()
      await confirm.click()
      await expect(
        page.getByText(/来源密钥已删除，但暂时无法确认清理状态/),
      ).toBeVisible()
      await leaveKeys(page)
      events.push("left")
      const rejected = await rejectedReads()
      const restore = async () => {
        await changeReadback(false)
        events.push("readable")
      }
      if (order === "before") await restore()
      await returnToKeys(page)
      events.push("returned")
      if (order === "after") {
        await expect.poll(rejectedReads).toBeGreaterThan(rejected)
        await expect.soft(retry).toBeEnabled({ timeout: 1600 })
        await capture("return-unknown")
        await expect(page.getByText(/暂时无法确认清理状态/)).toBeVisible()
        await retry.click()
        await expect(page.getByText(/重试后暂时无法确认清理状态/)).toBeVisible()
        await expect(retry).toBeEnabled()
        await restore()
      }
      await expect(page.getByText(/Request count channel/)).toBeVisible()
      await expect(page.getByText(/暂时无法确认清理状态/)).toHaveCount(0)
      expect(await getPending(worker)).toEqual([[true, 1]])
      allowCleanup()
      await retry.click()
      await expect(page.getByText(/Request count channel/)).toHaveCount(0)
      await expect(retry).toHaveCount(0)
      expect(await getPending(worker)).toEqual([])
      expect(events.filter((x) => x.includes("DELETE"))).toEqual([
        "source DELETE 1",
        "channel DELETE 17",
      ])
      console.log(order, events, await getPending(worker))
      expect(pageErrors).toEqual([])
    },
  )
  test(
    "other tab clears cleanup " + order + " leaving keys",
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        deleteKey,
        confirm,
        retry,
        events,
        worker,
        allowCleanup,
        capture,
        pageErrors,
      } = await openKeys(context, page, extensionId, extensionDir, true)
      await deleteKey.first().click()
      await confirm.click()
      const notice = page.getByText(/密钥 Request count key 已删除，但/)
      await expect(notice).toBeVisible()
      await expect(retry).toBeEnabled()
      const other = await context.newPage()
      try {
        await forceExtensionLanguage(other, "zh-CN")
        await other.goto(page.url())
        const otherRetry = other.getByRole("button", {
          name: "重试清理",
          exact: true,
        })
        await expect(otherRetry).toBeEnabled()
        const leave = async () => {
          await leaveKeys(page)
          events.push("left")
        }
        if (order === "after") await leave()
        allowCleanup()
        await otherRetry.click()
        await expect(other.getByText(/Request count channel/)).toHaveCount(0)
        expect(await getPending(worker)).toEqual([])
        events.push("empty")
        if (order === "before") {
          await expect(retry).toHaveCount(0)
          await leave()
        }
        await expect.soft(notice).toHaveCount(0, { timeout: 1800 })
        if (order === "after") await capture("other-cleared")
        await returnToKeys(page)
        await expect(retry).toHaveCount(0)
        await expect(notice).toHaveCount(0)
        console.log(order, events, await getPending(worker))
        expect(events.filter((x) => x.includes("DELETE"))).toEqual([
          "source DELETE 1",
          "channel DELETE 17",
        ])
        expect(pageErrors).toEqual([])
      } finally {
        await other.close()
      }
    },
  )
}

for (const [fault, guidance] of [
  ["read", "无法读取管理站点配置"],
  ["second-read", "无法读取管理站点配置"],
  ["first-required", "管理站点配置不完整"],
  ["required", "管理站点配置不完整"],
  ["invalid", "管理站点配置无效"],
] as const)
  test(
    "configuration " + fault + " fails at checked confirmation",
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        deleteKey,
        confirm,
        events,
        worker,
        capture,
        pageErrors,
        retry,
        changeReadback,
        allowCleanup,
      } = await openKeys(context, page, extensionId, extensionDir)
      await deleteKey.click()
      const option = page.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      await expect(option).toBeChecked()
      await page.evaluate((fault) => {
        const read = chrome.storage.local.get.bind(chrome.storage.local)
        const state = Object.assign(window, {
          rejectConfig: true,
          preferencesReads: 0,
        })
        chrome.storage.local.get = ((keys: unknown, ...args: unknown[]) => {
          if (
            state.rejectConfig &&
            Array.isArray(keys) &&
            keys.includes("user_preferences")
          ) {
            const step = ++state.preferencesReads
            if (
              (fault === "read" && step === 1) ||
              (fault === "second-read" && step === 2)
            )
              return Promise.reject(
                new Error("Controlled configuration read failure"),
              )
            // Keep initial site selection valid. Change only the New API workspace read.
            if (step === (fault === "first-required" ? 1 : 2)) {
              return read("user_preferences").then((values) => {
                const raw = values.user_preferences
                const prefs = typeof raw === "string" ? JSON.parse(raw) : raw
                prefs.newApi.baseUrl =
                  fault === "invalid" ? "invalid-origin" : ""
                return {
                  user_preferences:
                    typeof raw === "string" ? JSON.stringify(prefs) : prefs,
                }
              })
            }
          }
          return Reflect.apply(read, undefined, [keys, ...args])
        }) as typeof chrome.storage.local.get
      }, fault)
      await confirm.click()
      const kept = page.getByRole("alert").filter({ hasText: "来源密钥未删除" })
      await expect(kept).toBeVisible()
      console.log(
        "checked confirmation",
        fault,
        events,
        await getPending(worker),
        await kept.textContent(),
      )
      await capture("config-" + fault)
      await expect(kept).toContainText(guidance)
      expect(events).toEqual([])
      expect(await getPending(worker)).toEqual([])
      await expect(option).toBeChecked()
      await page.evaluate(() => {
        Object.assign(window, { rejectConfig: false })
      })
      await confirm.click()
      await expect(
        page.getByText(/来源密钥已删除，但暂时无法确认清理状态/),
      ).toBeVisible()
      expect(events).toEqual(["source DELETE 1", "channel read rejected 17"])
      expect(await getPending(worker)).toEqual([[true, 1]])
      allowCleanup()
      await changeReadback(false)
      await retry.click()
      // An unknown result has no row yet, and the busy button changes label.
      await expect.poll(() => getPending(worker)).toEqual([])
      await expect(page.getByText(/Request count channel/)).toHaveCount(0)
      await expect(
        page.getByText(/来源密钥已删除，但暂时无法确认清理状态/),
      ).toHaveCount(0)
      await expect(retry).toHaveCount(0)
      await expect(deleteKey).toHaveCount(0)
      expect(events).toEqual([
        "source DELETE 1",
        "channel read rejected 17",
        "channel DELETE 17",
      ])
      expect(await getPending(worker)).toEqual([])
      console.log("recovered", fault, events, await getPending(worker))
      expect(pageErrors).toEqual([])
    },
  )

for (const [order, relink] of [
  ["before", false],
  ["after", false],
  ["before", true],
  ["after", true],
] as const)
  test(
    "unlink " +
      order +
      " retry, then " +
      (relink ? "restore profile" : "cancel cleanup"),
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        deleteKey,
        confirm,
        events,
        worker,
        capture,
        pageErrors,
        allowCleanup,
      } = await openKeys(
        context,
        page,
        extensionId,
        extensionDir,
        false,
        "qulink",
      )
      const other = await context.newPage()
      await other.goto(page.url())
      await deleteKey.click()
      const option = page.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      await expect(option).toBeChecked()
      await confirm.click()
      const kept = page.getByRole("alert").filter({ hasText: "来源密钥未删除" })
      await expect(kept).toBeVisible()
      const unlink = async () => {
        await other
          .getByTestId(KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton)
          .click()
        await other.getByRole("menuitem", { name: "移除关联" }).click()
        await expect(other.getByText("已移除密钥关联")).toBeVisible()
        events.push("unlink")
        await page.bringToFront()
      }
      if (order === "before") await unlink()
      if (!relink) await capture("unlink-" + order)
      await confirm.click()
      await expect(confirm).toBeEnabled()
      console.log(
        "retry",
        order,
        events,
        await option.count(),
        await kept.allTextContents(),
        await getPending(worker),
      )
      if (order === "after") {
        await expect(kept).toBeVisible()
        expect(events).toEqual(["channel check", "channel check"])
        await unlink()
        await confirm.click()
      }
      await expect(kept).toContainText("未能读取此来源密钥的明文")
      await expect(option).toBeChecked()
      expect(events).toEqual(
        order === "before"
          ? ["channel check", "unlink"]
          : ["channel check", "channel check", "unlink"],
      )
      if (relink) {
        await other
          .getByTestId(KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton)
          .click()
        await other
          .getByTestId(KEY_MANAGEMENT_TEST_IDS.associateCredentialProfileSelect)
          .click()
        await other.getByRole("option", { name: /E2E Profile/ }).click()
        await other
          .getByTestId(KEY_MANAGEMENT_TEST_IDS.associateCredentialConfirmButton)
          .click()
        await expect(other.getByText("已确认密钥关联")).toBeVisible()
        events.push("relink")
        await page.bringToFront()
        await expect(option).toBeChecked()
        allowCleanup()
        await confirm.click()
        await expect(deleteKey).toHaveCount(0)
        console.log("restored", events, await getPending(worker))
        expect(events.slice(-5)).toEqual([
          "relink",
          "channel check",
          "source delete",
          "channel check",
          "channel DELETE 17",
        ])
        expect(await getPending(worker)).toEqual([])
        expect(pageErrors).toEqual([])
        return
      }
      await capture("lost-" + order)
      await option.click()
      await expect(option).not.toBeChecked()
      await confirm.click()
      await expect(deleteKey).toHaveCount(0)
      console.log("explicit cancel", events, await getPending(worker))
      expect(events.slice(-2)).toEqual(["unlink", "source delete"])
      expect(await getPending(worker)).toEqual([])
      expect(pageErrors).toEqual([])
    },
  )

for (const order of [
  [7, 8],
  [8, 7],
] as const) {
  test(
    "mixed Dahl revocation order " + order.join("-"),
    async ({ context, page, extensionId, extensionDir }) => {
      const { confirm, capture, events, worker, allowCleanup, pageErrors } =
        await openKeys(context, page, extensionId, extensionDir, true, "dahl")
      const pending = page
        .getByRole("alert")
        .filter({ hasText: "个渠道待清理" })
      for (const id of order) {
        const row = page
          .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeKeyRow)
          .filter({ hasText: "Dahl #" + id })
        await row.getByRole("button", { name: "撤销密钥", exact: true }).click()
        await expect(
          page.getByRole("checkbox", {
            name: "同时清理当前管理站点中的关联渠道",
          }),
        ).toBeChecked()
        await confirm.click()
        if (id === 8) {
          await expect(
            page.getByRole("dialog").getByRole("alert"),
          ).toBeVisible()
          await page.getByRole("button", { name: "取消", exact: true }).click()
        }
        await expect(confirm).toHaveCount(0)
        await expect(pending).toContainText(
          id === 7 ? "Request count channel" : "Second channel",
        )
        allowCleanup()
      }
      const stored = await getPending(worker)
      expect(stored).toEqual(order.map((id) => [id === 7, 1]))
      expect(events).toEqual(
        order.flatMap((id) =>
          id === 7
            ? ["source revoke", "channel read rejected 17"]
            : ["source revoke rejected"],
        ),
      )
      await expect(pending).toContainText("2 个渠道待清理")
      console.log(
        "Dahl mixed",
        order,
        events,
        stored,
        await pending.innerText(),
      )
      await capture("dahl-mixed-" + order.join("-"), pending)
      await expect(pending).not.toContainText("来源密钥已撤销")
      await expect(pending).toContainText(
        "部分来源密钥已失效，其他密钥仍需确认状态。",
      )
      expect(pageErrors).toEqual([])
    },
  )
}

for (const order of [
  ["dahl", "ordinary"],
  ["ordinary", "dahl"],
] as const) {
  test(
    "confirmed Dahl and ordinary cleanup " + order.join("-"),
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        confirm,
        capture,
        events,
        worker,
        allowCleanup,
        pageErrors,
        retry,
      } = await openKeys(
        context,
        page,
        extensionId,
        extensionDir,
        false,
        "mixed",
      )
      const pending = page
        .getByRole("alert")
        .filter({ hasText: "个渠道待清理" })
      for (const source of order) {
        const dahl = source === "dahl"
        const account = dahl ? "e2e-account-1" : "ordinary"
        await page.goto(
          `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=${account}`,
        )
        await page
          .getByRole("button", {
            name: dahl ? "撤销密钥" : "删除密钥",
            exact: true,
          })
          .click()
        await expect(
          page.getByRole("checkbox", {
            name: "同时清理当前管理站点中的关联渠道",
          }),
        ).toBeChecked()
        await confirm.click()
        await expect(confirm).toHaveCount(0)
        await expect(pending).toContainText(
          dahl ? "Request count channel" : "Ordinary channel",
        )
        allowCleanup()
      }
      const stored = await getPending(worker)
      expect(stored).toEqual([
        [true, 1],
        [true, 1],
      ])
      expect(events).toEqual(
        order.flatMap((source) =>
          source === "dahl"
            ? ["source revoke", "channel read rejected 17"]
            : ["source DELETE 1", "channel read rejected 18"],
        ),
      )
      await expect(pending).toContainText(
        "所有来源密钥均已失效，以下关联渠道仍待清理。",
      )
      console.log("confirmed", order, events, stored, await pending.innerText())
      await capture("dahl-confirmed-" + order.join("-"), pending)
      await retry.click()
      await expect.poll(() => getPending(worker)).toEqual([])
      await expect(retry).toHaveCount(0)
      expect(events.slice(4).sort()).toEqual([
        "channel DELETE 17",
        "channel DELETE 18",
      ])
      console.log("confirmed recovered", events, await getPending(worker))
      expect(pageErrors).toEqual([])
    },
  )
}

for (const restore of ["before", "after"]) {
  test(
    "checked Dahl restore access " + restore + " retry in the same dialog",
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        confirm,
        capture,
        events,
        worker,
        allowCleanup,
        retry,
        pageErrors,
      } = await openKeys(
        context,
        page,
        extensionId,
        extensionDir,
        false,
        "dahl",
      )
      let blocked = true
      const denied: string[] = []
      await context.route(ORIGIN + "/api/channel/**", async (route) => {
        if (!blocked) {
          if (route.request().url().endsWith("/17/key"))
            events.push("channel check")
          return route.fallback()
        }
        expect(route.request().method()).not.toBe("DELETE")
        denied.push(new URL(route.request().url()).pathname)
        return route.fulfill({
          status: 403,
          json: { success: false, message: "permission denied" },
        })
      })
      await page.getByRole("button", { name: "撤销密钥", exact: true }).click()
      const dialog = page.getByRole("dialog")
      const option = dialog.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      const warning = dialog.getByRole("alert")
      await confirm.click()
      await expect(warning).toContainText("管理站点拒绝读取")
      await expect(option).toBeChecked()
      expect(denied.filter((path) => path === "/api/channel/")).toHaveLength(1)
      expect(events).toEqual([])
      expect(await getPending(worker)).toEqual([])
      if (restore === "after") {
        await confirm.click()
        await expect(confirm).toBeEnabled()
        await expect(option).toBeChecked()
        await expect(warning).toContainText("管理站点拒绝读取")
        expect(denied.filter((path) => path === "/api/channel/")).toHaveLength(
          2,
        )
        expect(events).toEqual([])
        expect(await getPending(worker)).toEqual([])
      }
      await capture("dahl-retry-" + restore, dialog)
      console.log(
        "before restore",
        denied,
        events,
        await warning.innerText(),
        await getPending(worker),
      )
      blocked = false
      events.push("access restored")
      await confirm.click()
      await expect(dialog).toHaveCount(0)
      const pending = page
        .getByRole("alert")
        .filter({ hasText: "个渠道待清理" })
      await expect(pending).toContainText("Request count channel")
      expect(events).toEqual([
        "access restored",
        "channel check",
        "source revoke",
        "channel check",
        "channel read rejected 17",
      ])
      expect(await getPending(worker)).toEqual([[true, 1]])
      console.log(
        "after restore",
        events,
        await pending.innerText(),
        await getPending(worker),
      )
      await capture("dahl-revoked-" + restore, pending)
      expect
        .soft(await pending.innerText())
        .toContain("来源密钥已撤销，以下关联渠道仍待清理。")
      allowCleanup()
      await retry.click()
      await expect.poll(() => getPending(worker)).toEqual([])
      await expect(retry).toHaveCount(0)
      expect(events.slice(-2)).toEqual(["channel check", "channel DELETE 17"])
      console.log("cleanup recovered", events, await getPending(worker))
      expect(pageErrors).toEqual([])
    },
  )
}

const dahlFailureMessages = {
  "permission-denied":
    "管理站点拒绝读取关联渠道或渠道密钥。请检查管理站点的读取权限后重试",
  "save-failed": "无法在本地保存清理任务。请检查浏览器存储空间后重试",
  "authentication-failed":
    "管理站点登录或凭据已失效，无法核对关联渠道。请更新管理站点凭据后重试",
  "interactive-verification":
    "New API 需要验证身份才能读取渠道密钥。请检查管理站点的登录和验证设置后重试",
}
for (const [reason, message] of Object.entries(dahlFailureMessages)) {
  test(
    "checked Dahl cleanup failure points to the managed site: " + reason,
    async ({ context, page, extensionId, extensionDir }, testInfo) => {
      const { capture, confirm, events, pageErrors, worker } = await openKeys(
        context,
        page,
        extensionId,
        extensionDir,
        false,
        "dahl",
        reason === "interactive-verification",
      )
      const channelReads: string[] = []
      await context.route(ORIGIN + "/api/channel/**", async (route) => {
        const request = route.request()
        channelReads.push(
          request.method() + " " + new URL(request.url()).pathname,
        )
        expect(request.method()).not.toBe("DELETE")
        if (reason === "save-failed" || reason === "interactive-verification")
          return route.fallback()
        if (reason === "authentication-failed")
          return route.fulfill({
            status: 401,
            json: { success: false, message: "unauthorized" },
          })
        return route.fulfill({
          status: 403,
          json: { success: false, message: "permission denied" },
        })
      })
      if (reason === "save-failed") await rejectNextCleanupSave(page)

      await page.getByRole("button", { name: "撤销密钥", exact: true }).click()
      const option = page.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      await expect(option).toBeChecked()
      await confirm.click()

      const warning = page.getByRole("dialog").getByRole("alert")
      await expect(warning).toBeVisible()
      await expect(option).toBeChecked()
      await expect(confirm).toBeEnabled()
      expect(channelReads.length).toBeGreaterThan(0)
      if (reason === "save-failed") {
        expect(
          channelReads.some((request) => request.endsWith("/17/key")),
        ).toBe(true)
      }
      expect(events).toEqual([])
      expect(await getPending(worker)).toEqual([])
      const warningText = await warning.innerText()
      expect.soft(warningText).toContain("来源密钥尚未撤销")
      expect.soft(warningText).toContain(message)
      await capture("dahl-checked-" + reason, page.getByRole("dialog"))

      expect
        .soft(warningText)
        .toContain(
          "取消勾选并再次确认，才会跳过清理、撤销来源密钥并保留 Dahl 官网记录。",
        )
      expect
        .soft(warningText)
        .toContain(
          "保持勾选点击「撤销密钥」会重新检查，清理准备成功后才会继续撤销。",
        )
      expect.soft(warningText).not.toContain("仅删除来源密钥")
      expect.soft(warningText).toContain("请在当前管理站点手动清理关联渠道。")
      expect.soft(warningText.match(/Dahl/g)).toHaveLength(1)

      const readsBeforeOptOut = [...channelReads]
      await option.click()
      await expect(option).not.toBeChecked()
      const note = page.getByText(/已取消勾选关联渠道清理/)
      await expect(note).toContainText(
        "「撤销密钥」会撤销来源密钥并保留其 Dahl 记录。",
      )
      const uncheckedText = await note.innerText()
      await capture("dahl-unchecked-" + reason, page.getByRole("dialog"))
      expect.soft(uncheckedText).toContain("请在当前管理站点手动清理关联渠道。")
      expect.soft(uncheckedText.match(/Dahl/g)).toHaveLength(1)
      expect(events).toEqual([])
      await confirm.click()
      await expect(confirm).toHaveCount(0)
      await expect(page.getByText(/已撤销/).first()).toBeVisible()
      expect(channelReads).toEqual(readsBeforeOptOut)
      expect(events).toEqual(["source revoke"])
      expect(await getPending(worker)).toEqual([])
      expect(pageErrors).toEqual([])
      await testInfo.attach("observed-cleanup-failure", {
        contentType: "application/json",
        body: JSON.stringify({
          warningText,
          uncheckedText,
          channelReads,
          events,
        }),
      })
    },
  )
}

for (const mode of ["unchecked", "pending", "unconfirmed"] as const)
  test(
    "Dahl revocation " + mode,
    async ({ context, page, extensionId, extensionDir }) => {
      const {
        confirm,
        events,
        capture,
        worker,
        allowCleanup,
        changeReadback,
        retry,
        rejectNextResult,
      } = await openKeys(
        context,
        page,
        extensionId,
        extensionDir,
        false,
        "dahl",
      )
      await page.getByRole("button", { name: "撤销密钥", exact: true }).click()
      const option = page.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      await expect(option).toBeChecked()
      await expect(confirm).toHaveText("撤销密钥")
      if (mode === "unchecked") {
        await context.route(ORIGIN + "/api/channel/**", (route) =>
          route.fulfill({
            status: 403,
            json: { success: false, message: "permission denied" },
          }),
        )
        await confirm.click()
        await page.getByRole("button", { name: /取消勾选/ }).click()
        expect(events).toEqual([])
        await capture("dahl-unchecked")
        await expect(page.getByText(/已取消勾选关联渠道清理/)).toContainText(
          "「撤销密钥」",
        )
      }
      if (mode === "unconfirmed") rejectNextResult()
      await confirm.click()
      await expect(confirm).toHaveCount(0)
      await expect
        .poll(() => getPending(worker))
        .toEqual(mode === "unchecked" ? [] : [[true, 1]])
      if (mode !== "unchecked") await expect(retry).toBeVisible()
      await expect(page.getByText(/已撤销/).first()).toBeVisible()
      await capture("dahl-" + mode + "-result")
      console.log(
        "Dahl",
        mode,
        events,
        await getPending(worker),
        (await page.locator("body").innerText())
          .split("\n")
          .filter((line) => /已删除|已撤销/.test(line)),
      )
      await expect(page.getByText(/已删除/)).toHaveCount(0)
      if (mode !== "unchecked") {
        allowCleanup()
        await changeReadback(false)
        await retry.click()
        await expect.poll(() => getPending(worker)).toEqual([])
        await expect(retry).toHaveCount(0)
      }
      expect(events).toEqual(
        mode === "unchecked"
          ? ["source revoke"]
          : ["source revoke", "channel read rejected 17", "channel DELETE 17"],
      )
    },
  )

for (const order of ["before", "after"] as const)
  test(
    "source disappears " + order + " retry",
    async ({ context, page, extensionId, extensionDir }) => {
      const { deleteKey, confirm, events, capture, worker, retry } =
        await openKeys(context, page, extensionId, extensionDir)
      let present = true
      await context.route("https://example.com/api/token/**", async (route) => {
        const url = new URL(route.request().url())
        if (url.pathname === "/api/token/") {
          if (Number(url.searchParams.get("p")) <= 1)
            events.push(present ? "present" : "absent")
          if (!present)
            return route.fulfill({ json: { success: true, data: [] } })
        }
        if (route.request().method() === "DELETE") {
          events.push("source rejected")
          return route.fulfill({
            status: 403,
            json: { success: false, message: "permission denied" },
          })
        }
        if (
          route.request().method() === "GET" &&
          route.request().url().endsWith("/1")
        ) {
          return route.fulfill(
            present
              ? {
                  json: {
                    success: true,
                    data: createStubApiToken({ id: 1, key: KEY }),
                  },
                }
              : { status: 404, json: { success: false, message: "not found" } },
          )
        }
        return route.fallback()
      })
      await deleteKey.click()
      await expect(
        page.getByRole("checkbox", {
          name: "同时清理当前管理站点中的关联渠道",
        }),
      ).toBeChecked()
      await confirm.click()
      await expect(page.getByRole("alert")).toBeVisible()
      await page.getByRole("button", { name: "取消", exact: true }).click()
      await expect(retry).toBeVisible()
      expect(await getPending(worker)).toEqual([[false, 1]])
      if (order === "after") {
        await retry.click()
        await expect(retry).toBeEnabled()
        await capture("source-present")
        console.log(
          "source remains",
          events,
          await getPending(worker),
          await page.getByText(/重试未完成/).allTextContents(),
        )
        await expect
          .soft(page.getByText(/重试未完成/))
          .toContainText("来源密钥", { timeout: 1000 })
        expect(await getPending(worker)).toEqual([[false, 1]])
        expect(events).toEqual(["present", "source rejected", "present"])
      }
      present = false
      await retry.click()
      await expect(retry).toBeEnabled()
      console.log("source absent", order, events, await getPending(worker))
      // New API classifies absence from the inventory alone as unconfirmed.
      // Until the adapter confirms removal the remaining action is on the source.
      await expect(page.getByText(/重试未完成/)).toContainText("来源密钥")
      await expect(page.getByText(/检查管理站点/)).toHaveCount(0)
      await expect(retry).toBeEnabled()
      expect(await getPending(worker)).toEqual([[false, 1]])
      expect(events.at(-1)).toBe("absent")
      expect(events).not.toContain("channel DELETE 17")
    },
  )
