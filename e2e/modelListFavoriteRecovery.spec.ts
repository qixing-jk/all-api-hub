import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { OPENROUTER_WEB_ORIGIN, SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { OPENROUTER_API_BASE_URL } from "~/services/accountSiteDefinitions/identifiers"
import {
  ACCOUNT_STORAGE_KEYS,
  API_CREDENTIAL_PROFILES_STORAGE_KEYS,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
} from "~/services/core/storageKeys"
import type { ModelListWorkbenchData } from "~/services/modelList/workbench"
import type { SiteAccount } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  MODEL_LIST_BASE_URL,
  PRICING_MODELS,
} from "~~/e2e/fixtures/modelListAccount"
import {
  closeFavoriteSources,
  openFavoriteSources,
  seedFavorites,
} from "~~/e2e/fixtures/modelListFavorites"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  forceExtensionLanguage,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { atIndex } from "~~/tests/test-utils/indexedAccess"

// Each scenario uses a fresh extension context and local route state. Run the
// recovery matrix in parallel so one long file cannot consume the whole shard
// deadline while preserving every scenario and assertion.
test.describe.configure({ mode: "parallel" })

const terra = "gpt-5.6-terra"
const models = [{ ...atIndex(PRICING_MODELS, 0), model_name: terra }]
const views = [
  { id: "light", width: 1280, height: 800, theme: "light" as const },
  { id: "narrow", width: 390, height: 900, theme: "dark" as const },
]

test.beforeEach(async ({ context }) => {
  // The background worker can request metadata during account setup.
  await stubLlmMetadataIndex(context)
})

/** Start with a saved favorite and no source selected. */
async function openWorkbench(
  page: Page,
  context: BrowserContext,
  extensionId: string,
  extensionDir: string,
  snapshots: Parameters<typeof seedFavorites>[1]["snapshots"] = [],
) {
  await seedFavorites(await getServiceWorker(context), {
    favorites: [
      { id: terra, name: "GPT-5.6 Terra", vendor: "OpenAI" },
      { id: "other-model", name: "Other model" },
    ],
    snapshots,
  })
  await forceExtensionLanguage(page, "zh-CN")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  const enter = page.getByRole("button", { name: /我的收藏/ })
  await enter.click()
  const wb = page.getByRole("region", { name: "我的收藏" })
  await openFavoriteSources(wb)
  const selector = wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
  const retry = wb.getByRole("button", { name: "重试", exact: true })
  const verify = wb.getByRole("button", { name: "测试此模型" })
  const alert = wb.getByRole("alert")
  const select = async () => {
    await selector.click()
    await page.getByRole("option", { name: /Northstar/ }).click()
  }
  const capture = async (id: string) => {
    await captureVisualViews({
      page,
      extensionDir,
      ready: wb,
      captureTarget: wb,
      id,
      views,
      assertView: async () =>
        expect(
          await wb.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true),
    })
  }
  return { wb, enter, selector, retry, verify, alert, select, capture }
}

/** Fail all account reads in this extension page until storage recovers. */
function blockAccountReads(key: string) {
  const area = chrome.storage.local
  const get = area.get.bind(area)
  area.get = ((...args: Parameters<typeof get>) => {
    // The migration check can recover from a transient first read. Keep
    // account storage unavailable for the whole retry, not just one get.
    if (
      !document.documentElement?.dataset.restored &&
      JSON.stringify(args).includes(key)
    ) {
      throw new Error("Temporary storage error")
    }
    return get(...args)
  }) as typeof get
}

test("keeps the healthy catalog and retries after a failed account reread", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const target = "https://expired.example.com"
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "good",
      site_name: "Northstar",
      site_url: MODEL_LIST_BASE_URL,
    }),
    createStoredAccount({
      id: "expired",
      site_name: "Expired",
      site_url: target,
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    pricingModels: models,
  })
  await stubNewApiSiteRoutes(context, {
    baseUrl: target,
    pricingModels: [atIndex(PRICING_MODELS, 0)],
  })
  let expired = true
  const events: string[] = []
  await context.route(target + "/api/pricing", (route) =>
    expired
      ? route.fulfill({ status: 401, json: { message: "Unauthorized" } })
      : route.fallback(),
  )
  context.on("response", (response) => {
    for (const base of [MODEL_LIST_BASE_URL, target])
      if (response.url() === base + "/api/pricing")
        events.push((base === target ? "B" : "A") + response.status())
  })
  const { wb, selector, retry, verify, alert, capture } = await openWorkbench(
    page,
    context,
    extensionId,
    extensionDir,
  )
  await wb.getByRole("button", { name: "加载所有账号" }).click()
  await expect(alert).toContainText("需要重新登录")
  await expect(verify).toBeEnabled()
  await wb.getByRole("searchbox").fill("Terra")
  await page.evaluate(blockAccountReads, ACCOUNT_STORAGE_KEYS.ACCOUNTS)
  expired = false
  await retry.click()
  await expect(alert).toContainText("无法读取账号")
  await page.evaluate(() => {
    document.documentElement.dataset.restored = "yes"
  })
  await capture("read-fault")
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    console.log(
      "read fault",
      events,
      await selector.allTextContents(),
      await alert.count(),
    )
  await expect(selector).toContainText("所有账号")
  await expect(verify).toBeEnabled()
  expect(events.slice().sort()).toEqual(["A200", "B401", "B401"])
  await retry.click()
  await expect(alert).toHaveCount(0)
  await expect(selector).toContainText("所有账号")
  await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
  await expect(verify).toBeEnabled()
  if (process.env.AAH_VISUAL_CAPTURE_DIR) console.log("recovered", events)
  expect(events.slice().sort()).toEqual(["A200", "B200", "B401", "B401"])
})

for (const scenario of ["unsupported", "healthy", "partial-503", "total-503"]) {
  test(
    "directory retry after selecting all accounts in favorites: " + scenario,
    async ({ page, context, extensionId, extensionDir }) => {
      const healthy = scenario === "healthy" || scenario === "partial-503"
      const fails = scenario.endsWith("503")
      const unsupported = "https://voapi.example"
      const transient = "https://transient.example"
      const accounts = [
        createStoredAccount({
          id: "voapi",
          site_name: "VoAPI v2",
          site_url: unsupported,
          site_type: SITE_TYPES.VO_API_V2,
        }),
      ]
      const calls: string[] = []
      let recovered = false
      await context.route(unsupported + "/**", (route) => {
        calls.push("unsupported")
        return route.abort()
      })
      for (const [name, baseUrl, enabled] of [
        ["Northstar", MODEL_LIST_BASE_URL, healthy],
        ["Meridian", transient, fails],
      ] as const) {
        if (!enabled) continue
        accounts.push(
          createStoredAccount({ id: name, site_name: name, site_url: baseUrl }),
        )
        await stubNewApiSiteRoutes(context, { baseUrl, pricingModels: models })
        await context.route(baseUrl + "/api/pricing", (route) => {
          calls.push(name)
          return baseUrl === transient && !recovered
            ? route.fulfill({ status: 503, json: { message: "Unavailable" } })
            : route.fallback()
        })
      }
      await seedStoredAccounts(await getServiceWorker(context), accounts)
      const { selector, wb, retry } = await openWorkbench(
        page,
        context,
        extensionId,
        extensionDir,
      )
      await selector.click()
      await page.getByRole("option", { name: /所有账号/ }).click()
      if (fails) await expect(retry).toBeEnabled()
      else {
        await expect(
          wb.getByText(/该站点类型暂未适配模型列表/).first(),
        ).toBeVisible()
        await expect(retry).toHaveCount(0)
      }
      await page.getByRole("button", { name: "目录", exact: true }).click()
      const source = page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
      await expect(source).toContainText("所有账号")
      const failedOnly = page.getByRole("button", { name: "重试", exact: true })
      const reload = page.getByRole("button", {
        name: "重新尝试加载",
        exact: true,
      })
      const refresh = page.getByRole("button", {
        name: "刷新数据",
        exact: true,
      })
      const unavailable = page.getByRole("button", { name: /未能加载模型/ })
      const ready = page.getByTestId(MODEL_LIST_TEST_IDS.page)
      if (fails) {
        await expect(healthy ? reload : failedOnly).toHaveCount(0)
        await expect(healthy ? failedOnly : reload).toBeEnabled()
        expect(calls.filter((x) => x === "Meridian")).toHaveLength(2)
        if (healthy) await unavailable.click()
        await captureVisualViews({
          page,
          extensionDir,
          ready,
          captureTarget: ready,
          id: "failed-" + scenario,
          views,
        })
        const reason = healthy
          ? page.getByRole("group", { name: /未能加载模型/ })
          : page.getByRole("alert")
        await expect(reason).toContainText(/Unavailable|503/)
        await expect(ready).not.toContainText("model_pricing_unsupported")
        if (healthy) await unavailable.click()
        recovered = true
        await (healthy ? failedOnly : reload).click()
        await expect(
          page.getByRole("button", { name: /Meridian/ }).first(),
        ).toBeVisible()
      }
      if (healthy || fails) {
        await expect(refresh).toBeEnabled()
        await unavailable.click()
      }
      await expect(
        page.getByText(/该站点类型暂未适配模型列表/).first(),
      ).toBeVisible()
      await captureVisualViews({
        page,
        extensionDir,
        ready,
        captureTarget: ready,
        id: "directory-" + scenario,
      })
      await expect(failedOnly).toHaveCount(0)
      await expect(reload).toHaveCount(0)
      if (!healthy && !fails) await expect(refresh).toHaveCount(0)
      expect(calls.filter((x) => x === "Northstar")).toHaveLength(
        healthy ? 1 : 0,
      )
      expect(calls.filter((x) => x === "Meridian")).toHaveLength(fails ? 3 : 0)
      expect(calls).not.toContain("unsupported")
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("directory", scenario, calls)
      await source.click()
      await expect(page.getByRole("option", { name: /VoAPI v2/ })).toBeVisible()
    },
  )
}

for (const step of [
  "keys",
  "models",
  "empty-inventory",
  "directory-empty-inventory",
  "partial-empty-inventory",
]) {
  test(
    "retries the failed SharedChat step in favorites: " + step,
    async ({ page, context, extensionId, extensionDir }) => {
      const site = "https://new.sharedchat.cc"
      const partial = step === "partial-empty-inventory"
      if (partial)
        await stubNewApiSiteRoutes(context, {
          baseUrl: MODEL_LIST_BASE_URL,
          pricingModels: [atIndex(PRICING_MODELS, 0)],
        })
      await seedStoredAccounts(await getServiceWorker(context), [
        ...(partial
          ? [
              createStoredAccount({
                id: "good",
                site_name: "Meridian",
                site_url: MODEL_LIST_BASE_URL,
              }),
            ]
          : []),
        createStoredAccount({
          id: "codex",
          site_name: "Northstar",
          site_url: site,
          site_type: SITE_TYPES.SHAREDCHAT,
        }),
      ])
      const calls: string[] = []
      let failed = true
      await context.route(site + "/**", async (route) => {
        const path = new URL(route.request().url()).pathname
        const stage =
          path === "/frontend-api/vibe-code/quota"
            ? "keys"
            : path === "/codex/v1/models"
              ? "models"
              : null
        if (!stage) return route.fulfill({ status: 404 })
        calls.push(stage)
        if (failed && stage === step)
          return route.fulfill({
            status: 503,
            json: { message: "unavailable" },
          })
        return route.fulfill({
          json:
            stage === "keys"
              ? {
                  code: 1,
                  msg: "ok",
                  data: {
                    codex:
                      step.endsWith("empty-inventory") && failed
                        ? { isAuth: false, apiKey: "" }
                        : { isAuth: true, apiKey: "sk-e2e-codex" },
                  },
                }
              : {
                  object: "list",
                  data: [{ id: terra, object: "model", owned_by: "fixture" }],
                },
        })
      })
      const { wb, select, retry, alert, verify, capture, selector } =
        await openWorkbench(page, context, extensionId, extensionDir)
      if (step.endsWith("empty-inventory")) {
        await wb.getByRole("button", { name: "加载所有账号" }).click()
        await expect(retry).toBeVisible()
        if (step !== "empty-inventory") {
          await page.getByRole("button", { name: "目录", exact: true }).click()
          const ready = page.getByTestId(MODEL_LIST_TEST_IDS.page)
          if (partial)
            await page
              .getByRole("button", {
                name: /未能加载模型|Northstar · 加载失败/,
              })
              .click()
          const reason = partial
            ? page.getByRole("group", { name: /未能加载模型/ })
            : page.getByRole("alert")
          await expect(reason).toBeVisible()
          await captureVisualViews({
            page,
            extensionDir,
            ready,
            captureTarget: ready,
            id: step,
            views,
          })
          await expect(reason).toContainText("未找到可用密钥")
          await expect(ready).not.toContainText(
            /暂未适配|model_pricing_unsupported/,
          )
          expect(calls).toEqual(["keys"])
          failed = false
          await page
            .getByRole("button", {
              name: partial ? "重试" : "重新尝试加载",
              exact: true,
            })
            .click()
          await expect(
            page.getByText(terra, { exact: true }).first(),
          ).toBeVisible()
          expect(calls).toEqual(["keys", "keys", "models"])
          await expect(ready).not.toContainText("未找到可用密钥")
          await captureVisualViews({
            page,
            extensionDir,
            ready,
            captureTarget: ready,
            id: "recovered-" + step,
          })
          if (process.env.AAH_VISUAL_CAPTURE_DIR) console.log(step, calls)
          return
        }
        await capture("empty-inventory")
        failed = false
        await retry.click()
        await expect(verify).toBeEnabled()
        expect(calls).toEqual(["keys", "keys", "models"])
        await capture("inventory-recovered")
        return
      }
      await select()
      await expect(alert).toContainText(
        step === "keys" ? "加载账号密钥失败" : "使用密钥加载模型失败",
      )
      await expect(retry).toBeVisible()
      await capture("shared-" + step)
      failed = false
      await retry.click()
      await expect(verify).toBeEnabled()
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("SharedChat", step, calls)
      expect(calls).toEqual(
        step === "keys"
          ? ["keys", "keys", "models"]
          : ["keys", "models", "models"],
      )
      await expect(alert).toHaveCount(0)
      await expect(selector).toContainText("Northstar")
      await verify.click()
      await expect(page.getByRole("dialog")).toContainText(terra)
    },
  )
}

for (const source of ["account", "profile"]) {
  for (const order of ["enter first", "finish first"]) {
    test(`retains the ${source} catalog on refresh failure (${order})`, async ({
      page,
      context,
      extensionId,
      extensionDir,
    }) => {
      const worker = await getServiceWorker(context)
      const profile = source === "profile"
      const url =
        MODEL_LIST_BASE_URL + (profile ? "/v1/models" : "/api/pricing")
      if (profile) {
        await seedApiCredentialProfiles(worker, [
          createStoredApiCredentialProfile({
            name: "Northstar",
            baseUrl: MODEL_LIST_BASE_URL,
          }),
        ])
      } else {
        await seedStoredAccounts(worker, [
          createStoredAccount({
            id: "one",
            site_name: "Northstar",
            site_url: MODEL_LIST_BASE_URL,
          }),
        ])
        await stubNewApiSiteRoutes(context, {
          baseUrl: MODEL_LIST_BASE_URL,
          pricingModels: models,
        })
      }
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let fail = false
      const events: (number | string)[] = []
      context.on("response", (response) => {
        if (response.url() === url) events.push(response.status())
      })
      await context.route(url, async (route) => {
        if (fail) {
          await gate
          return route.fulfill({
            status: 503,
            json: { message: "Unavailable" },
          })
        }
        return profile
          ? route.fulfill({ json: { data: [{ id: terra }] } })
          : route.fallback()
      })
      const { wb, selector, select, enter, retry, verify, alert, capture } =
        await openWorkbench(page, context, extensionId, extensionDir)
      await select()
      await expect(verify).toBeEnabled()
      await wb.getByRole("searchbox").fill("Terra")
      await page.getByRole("button", { name: "目录", exact: true }).click()
      fail = true
      await page.getByRole("button", { name: "刷新数据", exact: true }).click()
      if (order === "finish first") {
        release()
        await expect(page.getByText(/刷新失败，仍显示/).first()).toBeVisible()
      }
      await enter.click()
      events.push("entered")
      if (order === "enter first") {
        await expect(wb.getByText(/正在加载|加载模型数据|刷新中/)).toBeVisible()
        release()
      }
      await expect(selector).toBeVisible()
      await expect(verify).toBeEnabled()
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log(
          source,
          order,
          events,
          "alerts",
          await alert.count(),
          "retry",
          await retry.count(),
        )
      if (order === "enter first") await capture("retained-" + source)
      expect(events).toEqual(
        order === "enter first"
          ? [200, "entered", 503, 503]
          : [200, 503, 503, "entered"],
      )
      await expect(alert).toContainText("刷新失败，仍显示")
      await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
      fail = false
      await retry.click()
      await expect.poll(() => events.length).toBe(5)
      expect(events.at(-1)).toBe(200)
      await expect(alert).toHaveCount(0)
      await openFavoriteSources(wb)
      await expect(selector).toBeVisible()
      await closeFavoriteSources(wb)
      await expect(selector).toHaveCount(0)
      await openFavoriteSources(wb)
      await expect(selector).toContainText("Northstar")
      await expect(alert).toHaveCount(0)
      await expect(retry).toHaveCount(0)
      await expect(verify).toBeEnabled()
      await verify.click()
      await expect(page.getByRole("dialog")).toContainText(terra)
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("recovered", source, order, events)
    })
  }
}

for (const step of [
  "switch",
  "plaza",
  "keys",
  "mismatch",
  "single-key",
  "quote-only",
  "public-openrouter",
  "additional-account",
]) {
  for (const order of ["enter first", "finish first"]) {
    test(`retries the failed Sub2API ${step} from favorites (${order})`, async ({
      page,
      context,
      extensionId,
      extensionDir,
    }) => {
      const quoteOnly = step === "quote-only"
      const publicOpenRouter = step === "public-openrouter"
      const additional = step === "additional-account"
      const singleKey =
        step === "single-key" || quoteOnly || publicOpenRouter || additional
      const mismatch = step === "mismatch" || singleKey
      const site = "https://sub2-plaza.example"
      await seedStoredAccounts(await getServiceWorker(context), [
        createStoredAccount({
          id: "one",
          site_type: SITE_TYPES.SUB2API,
          site_name: "Northstar",
          site_url: site,
        }),
        ...(quoteOnly
          ? [
              createStoredAccount({
                id: "quote",
                site_name: "Requesty",
                site_type: SITE_TYPES.REQUESTY,
                site_url: "https://app.requesty.ai",
              }),
            ]
          : []),
        ...(additional
          ? [
              createStoredAccount({
                id: "normal",
                site_name: "Meridian",
                site_url: MODEL_LIST_BASE_URL,
              }),
            ]
          : []),
        ...(publicOpenRouter
          ? [
              createStoredAccount({
                id: "openrouter-public",
                site_name: "OpenRouter",
                site_type: SITE_TYPES.OPENROUTER,
                site_url: OPENROUTER_WEB_ORIGIN,
                account_info: {
                  id: "fixture",
                  username: "fixture",
                  access_token: "",
                },
              }),
            ]
          : []),
      ])
      if (quoteOnly)
        await context.route("https://router.requesty.ai/v1/models", (route) =>
          route.fulfill({
            json: {
              data: [
                { id: terra, input_price: 0.000001, output_price: 0.000001 },
              ],
            },
          }),
        )
      if (additional)
        await stubNewApiSiteRoutes(context, {
          baseUrl: MODEL_LIST_BASE_URL,
          pricingModels: models,
        })
      const openRouterReads: string[] = []
      if (publicOpenRouter) {
        await context.route(OPENROUTER_API_BASE_URL + "/**", (route) => {
          const path = new URL(route.request().url()).pathname
          openRouterReads.push(path)
          if (
            path !== "/api/v1/models" ||
            route.request().headers().authorization
          )
            return route.abort()
          return route.fulfill({
            json: {
              data: [
                {
                  id: terra,
                  name: "Terra",
                  context_length: 64000,
                  pricing: { prompt: "0.000001", completion: "0.000001" },
                },
              ],
              total_count: 1,
              links: { next: null },
            },
          })
        })
      }
      const events: string[] = []
      const keys = (singleKey ? ["Alpha"] : ["Alpha", "Bravo"]).map(
        (name, i) => ({
          id: i + 1,
          user_id: 1,
          key: "sk-fixture-" + name,
          name,
          group_id: 1,
          status: 1,
          expired_time: -1,
        }),
      )
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let stage = "initial"
      await context.route(site + "/**", async (route) => {
        const request = route.request()
        const path = new URL(request.url()).pathname
        const send = (data: unknown) =>
          route.fulfill({ json: { code: 0, message: "success", data } })
        if (path === "/api/v1/keys") {
          if (step === "keys" && stage === "initial") {
            await gate
            events.push("keys failed")
            return route.fulfill({
              status: 503,
              json: { message: "Unavailable" },
            })
          }
          events.push("keys")
          return send(stage === "empty" ? [] : keys)
        }
        const plaza = path === "/api/v1/model-plaza"
        if (!plaza && path !== "/v1/models") return send([])
        const target = plaza
          ? "plaza"
          : keys.find(
              (k) => request.headers().authorization === "Bearer " + k.key,
            )?.name
        if (singleKey && plaza) {
          events.push("plaza 404")
          return route.fulfill({ status: 404, json: { message: "Not found" } })
        }
        if (
          stage === "pending" ||
          (mismatch && target === "Bravo") ||
          (singleKey && target === "Alpha")
        )
          await gate
        if (stage !== "recover" && target !== "Alpha") {
          events.push(target + " 503")
          return route.fulfill({
            status: 503,
            json: { message: "Unavailable" },
          })
        }
        events.push(target + " 200")
        return plaza
          ? send({
              groups: [{ id: 1, name: "Standard", models: [{ name: terra }] }],
            })
          : route.fulfill({
              json: {
                data: [
                  { id: mismatch && target === "Alpha" ? "unrelated" : terra },
                ],
              },
            })
      })
      const { wb, enter, select, selector, verify, alert, capture } =
        await openWorkbench(page, context, extensionId, extensionDir)
      await wb.getByRole("searchbox").fill("Terra")
      if (step === "keys") {
        await page.getByRole("button", { name: "目录", exact: true }).click()
        await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
        await page.getByRole("option", { name: /Northstar/ }).click()
        if (order === "finish first") {
          release()
          await expect(page.getByText(/加载账号密钥失败/).first()).toBeVisible()
        }
        await enter.click()
        events.push("entered")
        if (order === "enter first") {
          await expect(
            wb.getByText(/正在加载|加载模型数据|刷新中/),
          ).toBeVisible()
          release()
        }
        await expect(alert).toContainText("加载账号密钥失败")
        expect(events.indexOf("entered") < events.indexOf("keys failed")).toBe(
          order === "enter first",
        )
        const reload = wb.getByRole("button", { name: "重新加载密钥" })
        stage = "empty"
        if (order === "enter first") await capture("keys-error")
        await reload.click()
        await expect(alert).toContainText("未找到可用密钥")
        if (order === "enter first") await capture("keys-empty")
        stage = "choose"
        await reload.click()
        await expect(alert).toContainText("选择密钥读取可用模型")
        await wb.getByRole("combobox", { name: "切换密钥" }).click()
        await page.getByRole("option", { name: /Bravo/ }).click()
        await expect(alert).toContainText("使用密钥加载模型失败")
        if (order === "enter first") await capture("keys-model-error")
        stage = "recover"
        await wb.getByRole("button", { name: /重试.*Bravo/ }).click()
        await expect(verify).toBeEnabled()
        await expect(alert).toContainText("Bravo")
        expect(
          events.filter((x) => x.startsWith("Bravo") || x.startsWith("Alpha")),
        ).toEqual(["Bravo 503", "Bravo 200"])
        if (process.env.AAH_VISUAL_CAPTURE_DIR)
          console.log("keys", order, events)
        return
      }
      await select()
      await expect.poll(() => events.includes("keys")).toBe(true)
      await expect(alert).toBeVisible()
      if (step === "switch" && order === "enter first")
        await capture("first-key")
      await expect(alert).toContainText("选择密钥读取可用模型")
      await wb.getByRole("combobox", { name: "切换密钥" }).click()
      await page.getByRole("option", { name: /Alpha/ }).click()
      if (singleKey) {
        await page.getByRole("button", { name: "目录", exact: true }).click()
        if (order === "finish first") {
          release()
          await expect(page.getByText(/unrelated/).first()).toBeVisible()
        }
        await enter.click()
        await expect(wb).toBeVisible()
        events.push("entered")
        release()
        await expect(alert).toContainText("Alpha")
        await expect(verify).toBeDisabled()
        expect(events.indexOf("entered") < events.indexOf("Alpha 200")).toBe(
          order === "enter first",
        )
        const switchAll = wb.getByRole("button", { name: "切换到所有账号" })
        if (publicOpenRouter || additional)
          await capture(step + "-" + order.replace(" ", "-"))
        if (additional) {
          await switchAll.click()
          await expect(selector).toContainText("所有账号")
          await expect(verify).toBeEnabled()
          await capture(step + "-usable-" + order.replace(" ", "-"))
          await verify.click()
          await expect(page.getByRole("dialog")).toContainText(terra)
          return
        }
        if (publicOpenRouter) expect(openRouterReads).toEqual([])
        await expect(switchAll).toHaveCount(0)
        await expect(
          wb.getByRole("combobox", { name: "切换密钥" }),
        ).toHaveCount(0)
        await expect(
          wb.getByRole("button", { name: "重试模型广场" }),
        ).toBeEnabled()
        if (order === "enter first") await capture(step + "-mismatch")
        await selector.click()
        await page.getByRole("option", { name: /所有账号/ }).click()
        await expect(selector).toContainText("所有账号")
        await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
        await expect(
          wb.getByRole("button", { name: "重试", exact: true }),
        ).toBeVisible()
        if (quoteOnly || publicOpenRouter) {
          await expect(verify).toBeDisabled()
          await expect(wb.getByText(/USD 1.0000/).first()).toBeVisible()
          await expect(
            wb.getByRole("button", { name: "重新比价" }),
          ).toBeEnabled()
        }
        if (publicOpenRouter) {
          expect(openRouterReads).toEqual(["/api/v1/models"])
          await expect(switchAll).toHaveCount(0)
          await selector.click()
          await page.getByRole("option", { name: /所有账号/ }).click()
          await expect(selector).toContainText("所有账号")
          await expect(
            wb.getByRole("button", { name: "重新比价" }),
          ).toBeEnabled()
          await expect(wb.getByText(/USD 1.0000/).first()).toBeVisible()
          if (await verify.count()) await expect(verify).toBeDisabled()
          expect(
            openRouterReads.every((path) => path === "/api/v1/models"),
          ).toBe(true)
          expect(openRouterReads.length).toBeGreaterThan(0)
          await capture(step + "-manual-" + order.replace(" ", "-"))
        }
        expect(events.filter((event) => event === "Alpha 200")).toHaveLength(1)
        return
      }
      await expect(alert).toContainText("Alpha")
      if (mismatch) {
        await expect(verify).toBeDisabled()
        await expect(wb.getByText("切换到所有账号")).toHaveCount(0)
        const picker = wb.getByRole("combobox", { name: "切换密钥" })
        await expect(picker).toContainText("Alpha")
        if (order === "enter first") await capture("key-mismatch")
        stage = "recover"
        await picker.click()
        await page.getByRole("option", { name: /Bravo/ }).click()
        await page.getByRole("button", { name: "目录", exact: true }).click()
        if (order === "finish first") {
          release()
          await expect(
            page.getByRole("combobox", { name: "切换密钥" }),
          ).toContainText("Bravo")
          await expect(
            page.getByText(terra, { exact: true }).first(),
          ).toBeVisible()
        }
        await enter.click()
        await expect(wb).toBeVisible()
        events.push("entered")
        if (order === "enter first") release()
        await expect(verify).toBeEnabled()
        expect(events.indexOf("entered") < events.indexOf("Bravo 200")).toBe(
          order === "enter first",
        )
        if (process.env.AAH_VISUAL_CAPTURE_DIR)
          console.log("mismatch", order, events)
        await expect(picker).toContainText("Bravo")
        await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
        expect(events.filter((x) => /Alpha|Bravo/.test(x))).toEqual([
          "Alpha 200",
          "Bravo 200",
        ])
        if (order === "enter first") await capture("key-match")
        await verify.click()
        await expect(page.getByRole("dialog")).toContainText(terra)
        return
      }
      await expect(verify).toBeEnabled()
      await page.getByRole("button", { name: "目录", exact: true }).click()
      const switcher = page.getByRole("combobox", { name: "切换密钥" })
      await expect(switcher).toContainText("Alpha")
      stage = "pending"
      const isSwitch = step === "switch"
      if (isSwitch) {
        await switcher.click()
        await page.getByRole("option", { name: /Bravo/ }).click()
      } else await page.getByRole("button", { name: /模型广场.*重试/ }).click()
      if (order === "finish first") {
        release()
        await expect(
          page
            .getByText(isSwitch ? /使用密钥加载模型失败/ : /刷新失败，仍显示/)
            .first(),
        ).toBeVisible()
      }
      await enter.click()
      events.push("entered")
      if (order === "enter first") {
        await expect(wb.getByText(/正在加载|加载模型数据|刷新中/)).toBeVisible()
        release()
      }
      await expect(selector).toBeVisible()
      const retry = wb.getByRole("button", {
        name: isSwitch ? /重试.*Bravo/ : /重试模型广场/,
      })
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log(
          step,
          order,
          events,
          "alerts",
          await alert.count(),
          "retry",
          await retry.count(),
        )
      if (order === "enter first") await capture("sub-" + step)
      const failures = isSwitch ? ["Bravo 503"] : ["plaza 503", "plaza 503"]
      expect(events.slice(-failures.length - 1)).toEqual(
        order === "enter first"
          ? ["entered", ...failures]
          : [...failures, "entered"],
      )
      await expect(alert).toContainText("Alpha")
      if (isSwitch) await expect(alert).toContainText("Bravo")
      await expect(verify).toBeEnabled()
      if (isSwitch && order === "finish first") {
        const before = events.length
        await wb.getByRole("button", { name: "重试模型广场" }).click()
        await expect
          .poll(() => events.slice(before))
          .toEqual(["plaza 503", "plaza 503"])
        await expect(retry).toBeVisible()
        await expect(alert).toContainText("Alpha")
      }
      stage = "recover"
      const start = events.length
      await retry.click()
      await expect
        .poll(() => events.slice(start).filter((event) => event !== "keys"))
        .toEqual([isSwitch ? "Bravo 200" : "plaza 200"])
      if (!isSwitch) {
        await expect(alert).toHaveCount(0)
        await openFavoriteSources(wb)
        await closeFavoriteSources(wb)
        await expect(selector).toHaveCount(0)
        await openFavoriteSources(wb)
      }
      await expect(selector).toContainText("Northstar")
      await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
      await expect(wb.getByText(/Alpha/)).toHaveCount(0)
      if (isSwitch) {
        await expect(alert).toContainText("Bravo")
        await expect(retry).toHaveCount(0)
        await expect(
          wb.getByRole("button", { name: "重试模型广场" }),
        ).toBeVisible()
        await verify.click()
        await expect(page.getByRole("dialog")).toContainText(terra)
      } else {
        // A plaza advertises models but does not support batch verification.
        await expect(alert).toHaveCount(0)
        await expect(wb.getByText("总计 1 个模型")).toBeVisible()
        await expect(verify).toBeDisabled()
        await expect(
          wb.getByText("已加载的来源均无法测试此模型。"),
        ).toBeVisible()
      }
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("recovered", step, order, events)
    })
  }
}

/** Begin on the public fallback and allow the same account to recover. */
async function mockOpenRouterFallback(
  context: BrowserContext,
  gate?: Promise<void>,
) {
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "open",
      site_name: "Northstar",
      site_url: OPENROUTER_WEB_ORIGIN,
      site_type: SITE_TYPES.OPENROUTER,
    }),
  ])
  const events: string[] = []
  const site = {
    events,
    recovered: false,
    publicDown: false,
    personalModel: terra,
  }
  await context.route(OPENROUTER_API_BASE_URL + "/models**", async (route) => {
    const personal = new URL(route.request().url()).pathname.endsWith("/user")
    await gate
    if (personal && !site.recovered) {
      events.push("personal 403")
      return route.fulfill({
        status: 403,
        json: { message: "Permission denied" },
      })
    }
    if (!personal && site.publicDown) {
      events.push("public 503")
      return route.fulfill({ status: 503, json: { message: "Unavailable" } })
    }
    events.push(
      personal
        ? site.personalModel === terra
          ? "personal 200"
          : "personal 200 other"
        : "public 200",
    )
    return route.fulfill({
      json: {
        data: [
          {
            id: personal ? site.personalModel : terra,
            name: "Terra",
            context_length: 64000,
            pricing: {
              prompt: personal ? "0.000003" : "0.000001",
              completion: "0.000002",
            },
          },
        ],
        total_count: 1,
        links: { next: null },
      },
    })
  })
  return site
}

for (const order of ["enter first", "finish first"]) {
  test(`retries the personalized OpenRouter catalog in favorites (${order})`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const site = await mockOpenRouterFallback(context, gate)
    const { events } = site
    const { wb, enter, selector, alert, verify, capture } = await openWorkbench(
      page,
      context,
      extensionId,
      extensionDir,
    )
    await wb.getByRole("searchbox").fill("Terra")
    await page.getByRole("button", { name: "目录", exact: true }).click()
    await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
    await page.getByRole("option", { name: /Northstar/ }).click()
    if (order === "finish first") {
      release()
      await expect(
        page.getByTestId(MODEL_LIST_TEST_IDS.retryPersonalizedCatalogButton),
      ).toBeVisible()
    }
    await enter.click()
    events.push("entered")
    if (order === "enter first") {
      await expect(wb.getByText(/正在加载|加载模型数据|刷新中/)).toBeVisible()
      release()
    }
    await expect(selector).toContainText("Northstar")
    await expect(verify).toBeDisabled()
    const retry = wb.getByRole("button", { name: "重试个性化目录" })
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log(
        order,
        events,
        "alerts",
        await alert.count(),
        "retry",
        await retry.count(),
      )
    if (order === "enter first") await capture("personalized")
    expect(events).toEqual(
      order === "enter first"
        ? ["entered", "personal 403", "public 200"]
        : ["personal 403", "public 200", "entered"],
    )
    await expect(alert).toContainText("当前使用提供商级目录")
    await expect(alert).toContainText("无权访问个性化模型目录")
    if (order === "finish first") {
      await context.setOffline(true)
      await expect(wb.getByText("离线 · 本地数据")).toBeVisible()
      await expect(wb.getByRole("button", { name: "重试联网" })).toBeEnabled()
      await expect(retry).toHaveCount(0)
      await expect(verify).toHaveCount(0)
      await wb.getByRole("button", { name: "编辑显示名" }).click()
      await wb.getByRole("textbox", { name: "显示名" }).fill("Offline Terra")
      await wb.getByRole("button", { name: "保存", exact: true }).click()
      await expect(
        wb.getByRole("heading", { name: "Offline Terra" }),
      ).toBeVisible()
      // Saving reveals the renamed favorite. Filter again before reconnecting.
      await wb.getByRole("searchbox").fill("Terra")
      expect(events).toHaveLength(3)
      // The personalized catalog is immediately stale and refetches on reconnect.
      events.push("offline rename saved", "reconnect")
      await context.setOffline(false)
      await expect.poll(() => events.slice(5)).toEqual(["personal 403"])
      await expect(retry).toBeVisible()
    }
    const beforeRetry = events.length
    await retry.click()
    await expect.poll(() => events.slice(beforeRetry)).toEqual(["personal 403"])
    await expect(retry).toBeVisible()
    await expect(verify).toBeDisabled()
    site.recovered = true
    await retry.click()
    await expect(verify).toBeEnabled()
    await expect(alert).toHaveCount(0)
    await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
    await openFavoriteSources(wb)
    await closeFavoriteSources(wb)
    await expect(selector).toHaveCount(0)
    await openFavoriteSources(wb)
    await expect(selector).toContainText("Northstar")
    expect(events.at(-1)).toBe("personal 200")
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log("recovered", order, events)
    await verify.click()
    await expect(page.getByRole("dialog")).toContainText(terra)
  })
}

/** Start from a public fallback and observe each action through the stored quote. */
async function openFavoriteComparison(
  page: Page,
  context: BrowserContext,
  extensionId: string,
  extensionDir: string,
) {
  const site = await mockOpenRouterFallback(context)
  const { wb, enter, alert, retry, verify, capture } = await openWorkbench(
    page,
    context,
    extensionId,
    extensionDir,
  )
  const worker = await getServiceWorker(context)
  const read = async () => {
    const saved = await getPlasmoStorageJsonValue<ModelListWorkbenchData>(
      worker,
      MODEL_LIST_WORKBENCH_STORAGE_KEY,
    )
    return saved?.snapshots.find((snapshot) => snapshot.modelId === terra)
  }
  const search = wb.getByRole("searchbox")
  await search.fill("Terra")
  await wb.getByRole("button", { name: "加载所有账号" }).click()
  await expect(alert).toContainText("当前使用提供商级目录")
  await expect.poll(async () => (await read())?.sources.length).toBe(1)
  const publicQuote = (await read())?.sources[0]
  expect(publicQuote?.id).toMatch(/^provider-catalog:/)
  site.recovered = true
  expect(publicQuote?.price?.amount).toBeCloseTo(1.1546, 4)
  const retryCatalog = async () => {
    const previous = await read()
    if (!previous?.capturedAt)
      throw new Error("Expected a saved quote before retry")
    const before = site.events.length
    await retry.click()
    await expect.poll(() => site.events.length).toBe(before + 1)
    await expect(alert).toHaveCount(0)
    await expect(verify).toBeEnabled()
    await expect
      .poll(async () => (await read())?.capturedAt)
      .toBeGreaterThan(previous.capturedAt)
    await expect(wb.getByText("总计 1 个模型")).toBeVisible()
  }
  const compare = async () => {
    const price = wb.getByRole("button", { name: "重新比价", exact: true })
    await price.click()
    await page.getByRole("button", { name: "开始比价" }).click()
    await expect(price).toBeEnabled()
  }
  const reopenOffline = async (expectPersonal = true) => {
    // A remembered source may attempt to load even when Chromium is offline.
    await context.route(OPENROUTER_API_BASE_URL + "/models**", (route) =>
      route.abort("internetdisconnected"),
    )
    await context.setOffline(true)
    await page.reload()
    await waitForExtensionRoot(page)
    if (!(await wb.isVisible())) await enter.click()
    await expect(wb.getByText("离线 · 本地数据")).toBeVisible()
    await expect(wb).toContainText(expectPersonal ? "USD 2.8454" : "USD 1.1546")
  }
  return {
    site,
    read,
    verify,
    search,
    wb,
    publicQuote,
    retryCatalog,
    compare,
    reopenOffline,
    capture,
  }
}

for (const order of ["price first", "retry first"]) {
  test(`keeps the unused public quote out of personalized refresh failures (${order})`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    const {
      site,
      read,
      verify,
      search,
      wb,
      publicQuote,
      retryCatalog,
      compare,
      reopenOffline,
      capture,
    } = await openFavoriteComparison(page, context, extensionId, extensionDir)
    if (order === "retry first") await retryCatalog()
    await compare()
    await expect
      .poll(async () => (await read())?.sources.some((row) => row.stale))
      .toBe(true)
    if (order === "price first") await retryCatalog()
    expect(site.events).toEqual([
      "personal 403",
      "public 200",
      "personal 200",
      "personal 200",
    ])
    await expect(verify).toBeEnabled()
    await expect(search).toHaveValue("Terra")
    const id = order === "price first" ? "price" : "retry"
    await capture("personalized-" + id)
    await expect.soft(wb).not.toContainText("部分报价未能更新")
    const saved = await read()
    expect(saved?.refreshFailedAt).toBeUndefined()
    expect(saved?.sources).toHaveLength(2)
    expect(saved?.lowestPrice?.amount).toBeCloseTo(2.8454, 4)
    expect(saved?.sources).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: publicQuote?.id,
          stale: true,
          staleReason: "skipped",
          price: publicQuote?.price,
        }),
        expect.objectContaining({
          id: expect.stringMatching(/^personalized-catalog:/),
          stale: false,
        }),
      ]),
    )
    await reopenOffline()
    await capture("offline-personalized-" + id)
    expect(await read()).toEqual(saved)
    await expect(wb).toContainText("未参与本次刷新")
    await expect(wb).not.toContainText("部分报价未能更新")
  })
}

for (const order of ["failure first", "retry first"]) {
  for (const bothFail of [true, false]) {
    const scenario = bothFail
      ? "both requests fail"
      : "personalized model missing"
    test(`keeps quote failure identity when ${scenario} (${order})`, async ({
      page,
      context,
      extensionId,
      extensionDir,
    }) => {
      const {
        site,
        read,
        wb,
        retryCatalog,
        compare,
        reopenOffline,
        capture,
        publicQuote,
      } = await openFavoriteComparison(page, context, extensionId, extensionDir)
      // Recover the personal quote first. Only swap the next two actions.
      await compare()
      await expect
        .poll(async () => (await read())?.lowestPrice?.amount)
        .toBeCloseTo(2.8454, 4)
      if (order === "retry first") await retryCatalog()
      const before = await read()
      if (!before?.capturedAt)
        throw new Error("Expected a saved quote before comparison")
      const id = (bothFail ? "down-" : "other-") + order.split(" ")[0]
      await capture(id + "-before")
      const start = site.events.length
      site.recovered = !bothFail
      site.publicDown = bothFail
      site.personalModel = "other-web-model"
      await compare()
      if (bothFail) {
        await expect(wb).toContainText("上次刷新未能更新报价")
        await expect
          .poll(async () => (await read())?.refreshFailedAt)
          .toBeGreaterThan(before.capturedAt)
      } else {
        await expect(wb).not.toContainText("上次刷新未能更新报价")
        await expect
          .poll(async () => (await read())?.notFoundAt)
          .toBeGreaterThan(before.capturedAt)
      }
      const failed = await read()
      expect(site.events.slice(start)).toEqual(
        bothFail ? ["personal 403", "public 503"] : ["personal 200 other"],
      )
      if (bothFail) expect(failed?.capturedAt).toBe(before?.capturedAt)
      else expect(failed?.capturedAt).toEqual(expect.any(Number))
      if (bothFail) expect(failed?.lowestPrice).toEqual(before?.lowestPrice)
      else expect(failed?.lowestPrice).toBeUndefined()
      expect(failed?.sources).toHaveLength(bothFail ? 2 : 1)
      const retainedPublic = expect.objectContaining({
        id: publicQuote?.id,
        price: publicQuote?.price,
        stale: true,
        staleReason: bothFail ? "failed" : "skipped",
      })
      expect(failed?.sources).toEqual(
        expect.arrayContaining([
          ...(bothFail
            ? [
                expect.objectContaining({
                  id: expect.stringMatching(/^personalized-catalog:/),
                  price: expect.objectContaining({ amount: 2.8454 }),
                  stale: true,
                  staleReason: "failed",
                }),
              ]
            : []),
          retainedPublic,
        ]),
      )
      await capture(id)
      if (order === "failure first") {
        site.recovered = true
        site.publicDown = false
        site.personalModel = terra
        await retryCatalog()
        const retried = await read()
        expect(retried?.sources).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: expect.stringMatching(/^personalized-catalog:/),
              stale: false,
            }),
            retainedPublic,
          ]),
        )
        expect(retried?.refreshFailedAt).toBe(
          bothFail ? failed?.refreshFailedAt : undefined,
        )
      }
      const saved = await read()
      await reopenOffline(bothFail)
      await expect(wb.getByText("未参与本次刷新")).toHaveCount(bothFail ? 0 : 1)
      await expect(wb.getByText("刷新失败", { exact: true })).toHaveCount(
        bothFail ? (order === "retry first" ? 2 : 1) : 0,
      )
      expect(await read()).toEqual(saved)
      await capture(id + "-offline")
    })
  }
}

const savedPrice: Parameters<typeof seedFavorites>[1]["snapshots"] = [
  {
    modelId: terra,
    capturedAt: 1799999000000,
    sources: [
      {
        name: "Meridian",
        id: "account:meridian:",
        group: "default",
        price: { amount: 0.6, currency: "USD", unit: "per-million" },
        stale: false,
      },
    ],
  },
]

for (const kind of [
  "profile-only",
  "unsupported-account",
  "profile-read",
  "both-reads",
  "dual",
  "cold-profile",
  "accounts-first",
]) {
  test(
    "recovers favorite credential sources: " + kind,
    async ({ page, context, extensionId, extensionDir }) => {
      const worker = await getServiceWorker(context)
      const profile = createStoredApiCredentialProfile({
        name: "Profile",
        baseUrl: "https://profile.example.com",
      })
      await seedApiCredentialProfiles(worker, [profile])
      if (kind === "unsupported-account") {
        await seedStoredAccounts(worker, [
          createStoredAccount({
            id: "vo",
            site_name: "VoAPI v2",
            site_url: "https://vo.example.com",
            site_type: SITE_TYPES.VO_API_V2,
          }),
        ])
      }
      const accountFault = [
        "dual",
        "cold-profile",
        "both-reads",
        "accounts-first",
      ].includes(kind)
      if (accountFault) {
        await seedStoredAccounts(worker, [
          createStoredAccount({
            id: "saved",
            site_name: "Northstar",
            site_url: MODEL_LIST_BASE_URL,
          }),
        ])
        await page.addInitScript(
          blockAccountReads,
          ACCOUNT_STORAGE_KEYS.ACCOUNTS,
        )
      }
      const accountsFirst = kind === "accounts-first"
      let failed = kind === "dual" || accountsFirst
      const requests: string[] = []
      await context.route(profile.baseUrl + "/**", (route) => {
        requests.push(new URL(route.request().url()).pathname)
        return failed
          ? route.fulfill({ status: 503, json: { message: "unavailable" } })
          : route.fulfill({ json: { data: [{ id: terra }] } })
      })
      if (kind.includes("read"))
        await page.addInitScript(
          blockAccountReads,
          API_CREDENTIAL_PROFILES_STORAGE_KEYS.API_CREDENTIAL_PROFILES,
        )
      const { wb, selector, capture, verify, alert, retry } =
        await openWorkbench(
          page,
          context,
          extensionId,
          extensionDir,
          savedPrice,
        )
      const readAccounts = wb.getByRole("button", { name: "重新读取账号" })
      const readProfiles = wb.getByRole("button", { name: "重新读取凭据" })
      const refresh = wb.getByRole("button", { name: "重新比价" })
      const read = () =>
        getPlasmoStorageJsonValue<{ snapshots: unknown[] }>(
          worker,
          MODEL_LIST_WORKBENCH_STORAGE_KEY,
        )
      const before = await read()
      expect(before?.snapshots).toEqual(savedPrice)
      if (kind === "unsupported-account") {
        await expect(selector).toBeVisible()
        await expect(
          wb.getByRole("button", { name: "加载所有账号" }),
        ).toHaveCount(0)
        await selector.click()
        await page.getByRole("option", { name: /所有账号/ }).click()
        await expect(alert).toContainText("该站点类型暂未适配模型列表")
        await expect(retry).toHaveCount(0)
        expect(await read()).toEqual(before)
      }
      if (accountFault) await expect(readAccounts).toBeVisible()
      if (kind.includes("read")) {
        await expect(readProfiles).toBeVisible()
        await expect(wb.getByText("暂无可用数据源")).toHaveCount(0)
        await expect(
          wb.getByRole("button", { name: "API 凭据库" }),
        ).toHaveCount(0)
        await capture(kind)
        await page.evaluate(() => {
          document.documentElement.dataset.restored = "yes"
        })
        await readProfiles.click()
        await expect(readProfiles).toHaveCount(0)
        if (accountFault) await expect(readAccounts).toBeVisible()
      }
      await selector.click()
      await page.getByRole("option", { name: /Profile/ }).click()
      if (failed) {
        const retryCatalog = wb.getByRole("button", { name: "重试凭据目录" })
        await expect(retryCatalog).toBeVisible()
        await expect(readAccounts).toBeVisible()
        if (accountsFirst) {
          const count = requests.length
          await page.evaluate(() => {
            document.documentElement.dataset.restored = "yes"
          })
          await readAccounts.click()
          await expect(readAccounts).toHaveCount(0)
          await expect(retry).toBeVisible()
          expect(requests).toHaveLength(count)
        } else await capture(kind)
        failed = false
        await (accountsFirst ? retry : retryCatalog).click()
        if (!accountsFirst) await expect(readAccounts).toBeVisible()
      }
      await expect(verify).toBeEnabled()
      if (accountsFirst) await expect(refresh).toBeEnabled()
      else await expect(refresh).toHaveCount(0)
      await expect(page.getByText("开始比价")).toHaveCount(0)
      if (
        kind === "profile-only" ||
        kind === "cold-profile" ||
        kind === "unsupported-account"
      )
        await capture(kind)
      await expect(wb.getByText(/Meridian/)).toBeVisible()
      expect(await read()).toEqual(before)
      expect(requests).toEqual(
        Array(kind === "dual" || accountsFirst ? 3 : 1).fill("/v1/models"),
      )
      if (accountFault && !accountsFirst) {
        const count = requests.length
        await page.evaluate(() => {
          document.documentElement.dataset.restored = "yes"
        })
        await readAccounts.click()
        await expect(alert).toHaveCount(0)
        await expect(refresh).toBeEnabled()
        await expect(selector).toContainText("profile.example.com")
        await expect(verify).toBeEnabled()
        expect(requests).toHaveLength(count)
      }
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log(
          kind,
          requests,
          "saved price retained",
          JSON.stringify((await read())?.snapshots),
        )
    },
  )
}

for (const kind of ["no-route", "transient-pricing"]) {
  test(
    "recovers a selected favorite catalog only when actionable: " + kind,
    async ({ page, context, extensionId, extensionDir }) => {
      const unsupported = kind === "no-route"
      await seedStoredAccounts(await getServiceWorker(context), [
        createStoredAccount({
          site_name: "Northstar",
          site_url: MODEL_LIST_BASE_URL,
          site_type: unsupported ? SITE_TYPES.VO_API_V2 : SITE_TYPES.NEW_API,
        }),
      ])
      await stubNewApiSiteRoutes(context, {
        baseUrl: MODEL_LIST_BASE_URL,
        pricingModels: models,
      })
      const requests: string[] = []
      let recover = false
      await context.route(MODEL_LIST_BASE_URL + "/**", (route) => {
        const path = new URL(route.request().url()).pathname
        requests.push(path)
        if (unsupported) return route.abort()
        if (path === "/api/pricing" && !recover)
          return route.fulfill({
            status: 503,
            json: { message: "Unavailable" },
          })
        return route.fallback()
      })
      const { wb, selector, select, alert, retry, verify, capture } =
        await openWorkbench(
          page,
          context,
          extensionId,
          extensionDir,
          savedPrice,
        )
      await wb.getByRole("searchbox").fill("Terra")
      await select()
      await expect(alert).toContainText(
        unsupported ? "该站点类型暂未适配模型列表" : "加载模型数据失败",
      )
      if (unsupported) {
        await capture("no-route")
        await expect(
          wb.getByRole("button", { name: "重新加载密钥" }),
        ).toHaveCount(0)
        await expect(
          wb.getByRole("combobox", { name: "切换密钥" }),
        ).toHaveCount(0)
        await expect(retry).toHaveCount(0)
        expect(await verify.count()).toBe(0)
        await expect(selector).toBeVisible()
        expect(requests).toEqual([])
        return
      }

      await expect(retry).toBeEnabled()
      await capture("transient-pricing-failed")
      expect(requests.filter((path) => path === "/api/pricing")).toHaveLength(2)
      recover = true
      await retry.click()
      await expect(verify).toBeEnabled()
      await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
      expect(requests.filter((path) => path === "/api/pricing")).toHaveLength(3)
      await capture("transient-pricing-recovered")
      await verify.click()
      await expect(page.getByRole("dialog")).toContainText(terra)
    },
  )
}

test("rereads saved accounts after a cold storage failure in favorites", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "saved",
      site_name: "Northstar",
      site_url: MODEL_LIST_BASE_URL,
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    pricingModels: models,
  })
  await page.addInitScript(blockAccountReads, ACCOUNT_STORAGE_KEYS.ACCOUNTS)
  const { wb, alert, select, verify, capture } = await openWorkbench(
    page,
    context,
    extensionId,
    extensionDir,
  )
  await wb.getByRole("searchbox").fill("Terra")
  const retry = wb.getByRole("button", { name: "重新读取账号" })
  await capture("cold")
  await expect(alert).toContainText("无法读取账号")
  await retry.click()
  await expect(alert).toContainText("无法读取账号")
  await page.evaluate(() => {
    document.documentElement.dataset.restored = "yes"
  })
  await retry.click()
  await select()
  await expect(verify).toBeEnabled()
  await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
})

for (const scope of ["single", "all"]) {
  test(
    "identifies AIHubMix provider scope in favorites " + scope,
    async ({ page, context, extensionId, extensionDir }) => {
      const site = "https://aihubmix.com"
      await seedStoredAccounts(await getServiceWorker(context), [
        createStoredAccount({
          id: "one",
          site_name: "Northstar",
          site_type: SITE_TYPES.AIHUBMIX,
          site_url: site,
        }),
      ])
      let scoped = false
      await context.route(site + "/**", async (route) => {
        const path = new URL(route.request().url()).pathname
        if (path === "/api/v1/models")
          return route.fulfill({
            json: {
              success: true,
              data: [{ model_id: terra, pricing: { input: 1, output: 2 } }],
            },
          })
        if (
          path === "/api/user/available_models" ||
          path === "/call/usr/avail_mdls"
        )
          return route.fulfill({
            json: scoped
              ? { success: true, data: [{ model: terra }] }
              : { success: false, message: "Model scope unavailable" },
          })
        return route.fulfill({ json: { success: true, data: [] } })
      })
      const { wb, select, alert, capture, retry } = await openWorkbench(
        page,
        context,
        extensionId,
        extensionDir,
      )
      if (scope === "all")
        await wb.getByRole("button", { name: "加载所有账号" }).click()
      else await select()
      await expect(wb.getByText(/总计.*模型/)).toBeVisible()
      await capture("provider-" + scope)
      await expect(alert).toContainText("站点完整模型目录")
      await expect(alert).toContainText(
        scope === "all"
          ? "实际可用模型范围尚未确认"
          : "未能确认该账号的实际可用模型范围",
      )
      if (scope === "all") await expect(alert).toContainText("Northstar")
      scoped = true
      await retry.click()
      await expect(wb.getByText(/总计.*模型/)).toBeVisible()
      await expect(alert).toHaveCount(0)
    },
  )

  for (const order of ["save first", "retry first"])
    test(
      "uses the updated OpenRouter account in favorites " + scope + " " + order,
      async ({ page, context, extensionId, extensionDir }) => {
        const worker = await getServiceWorker(context)
        const all = scope === "all"
        const changed = "sk-or-v1-replacement-fixture"
        const accounts = [
          createStoredAccount({
            id: "open",
            site_name: "Northstar",
            site_type: SITE_TYPES.OPENROUTER,
            site_url: OPENROUTER_WEB_ORIGIN,
            account_info: {
              id: "1",
              username: "fixture",
              access_token: "sk-or-v1-prior-fixture",
            },
          }),
        ]
        if (all)
          accounts.push(
            createStoredAccount({
              id: "healthy",
              site_name: "Healthy",
              site_url: MODEL_LIST_BASE_URL,
            }),
          )
        await seedStoredAccounts(worker, accounts)
        await stubNewApiSiteRoutes(context, {
          baseUrl: MODEL_LIST_BASE_URL,
          pricingModels: [atIndex(PRICING_MODELS, 0)],
        })
        const events: string[] = []
        let healthy = 0
        context.on("response", (r) => {
          if (r.url() === MODEL_LIST_BASE_URL + "/api/pricing") healthy++
        })
        await context.route(OPENROUTER_API_BASE_URL + "/**", async (route) => {
          const path = new URL(route.request().url()).pathname
          if (path.endsWith("/key"))
            return route.fulfill({
              json: { data: { is_management_key: true } },
            })
          if (path.endsWith("/credits"))
            return route.fulfill({
              json: { data: { total_credits: 1, total_usage: 0 } },
            })
          if (!path.includes("/models"))
            return route.fulfill({ json: { data: [] } })
          const personal = path.endsWith("/user")
          const fresh =
            route.request().headers().authorization === "Bearer " + changed
          if (personal && !fresh) {
            events.push("old 401")
            return route.fulfill({
              status: 401,
              json: { message: "Unauthorized" },
            })
          }
          events.push(personal ? "new 200" : "public 200")
          return route.fulfill({
            json: {
              data: [
                {
                  id: terra,
                  name: "Terra",
                  context_length: 64000,
                  pricing: { prompt: "0.000001", completion: "0.000002" },
                },
              ],
              total_count: 1,
              links: { next: null },
            },
          })
        })
        const { wb, select, alert, verify, capture } = await openWorkbench(
          page,
          context,
          extensionId,
          extensionDir,
        )
        await wb.getByRole("searchbox").fill("Terra")
        if (all) await wb.getByRole("button", { name: "加载所有账号" }).click()
        else await select()
        await expect(alert).toBeVisible()
        if (order === "save first") await capture("rejected-" + scope)
        await expect(alert).toContainText("当前使用提供商级目录")
        await expect(alert).toContainText("管理密钥已被拒绝")
        const retry = wb.getByRole("button", {
          name: all ? "重试" : "重试个性化目录",
          exact: true,
        })
        if (order === "retry first") {
          await retry.click()
          await expect
            .poll(() => events.filter((x) => x === "old 401").length)
            .toBe(2)
          await expect(retry).toBeVisible()
        }
        await expect(wb.getByRole("link", { name: /编辑账号/ })).toBeVisible()
        const [tab] = await Promise.all([
          context.waitForEvent("page"),
          wb.getByRole("link", { name: /编辑账号/ }).click(),
        ])
        try {
          const ids = ACCOUNT_MANAGEMENT_TEST_IDS
          const dialog = tab.getByTestId(ids.accountDialog)
          await expect(dialog.getByTestId(ids.siteNameInput)).toHaveValue(
            "Northstar",
          )
          await dialog.getByTestId(ids.accessTokenInput).fill(changed)
          await dialog.getByTestId(ids.confirmAddButton).click()
          await expect(dialog).toBeHidden()
          const stored = await getPlasmoStorageJsonValue<{
            accounts: SiteAccount[]
          }>(worker, ACCOUNT_STORAGE_KEYS.ACCOUNTS)
          expect(
            stored?.accounts.find((a) => a.id === "open")?.account_info
              .access_token === changed,
          ).toBe(true)
          events.push("saved")
        } finally {
          await tab.close()
        }
        if (order === "retry first") {
          await page.evaluate(blockAccountReads, ACCOUNT_STORAGE_KEYS.ACCOUNTS)
          await retry.click()
          await expect(alert).toContainText("无法读取账号")
          expect(events.at(-1)).toBe("saved")
          await page.evaluate(() => {
            document.documentElement.dataset.restored = "yes"
          })
        }
        await retry.click()
        await expect.poll(() => events.at(-1)).not.toBe("saved")
        if (process.env.AAH_VISUAL_CAPTURE_DIR)
          console.log("account", scope, order, events, healthy)
        expect(events.at(-1)).toBe("new 200")
        await expect(alert).toHaveCount(0)
        await expect(verify).toBeEnabled()
        await expect(wb.getByRole("searchbox")).toHaveValue("Terra")
        expect(healthy).toBe(all ? 1 : 0)
        await verify.click()
        await expect(page.getByRole("dialog")).toContainText(terra)
      },
    )
}
