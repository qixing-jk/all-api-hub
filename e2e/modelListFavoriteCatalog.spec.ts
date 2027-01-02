import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import {
  MODEL_LIST_PREFERENCES_STORAGE_KEY,
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
  STORAGE_KEYS,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import type { SiteAccount } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  MODEL_LIST_BASE_URL,
  PRICING_MODELS,
  seedModelListAccount,
} from "~~/e2e/fixtures/modelListAccount"
import {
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

/** Open the reported saved model without a preselected source. */
async function openFavorites(
  page: Page,
  context: BrowserContext,
  extensionId: string,
  language: "zh-CN" | "en",
  withAccount = true,
) {
  await stubLlmMetadataIndex(context)
  if (withAccount)
    await seedModelListAccount(
      context,
      [{ ...atIndex(PRICING_MODELS, 0), model_name: "gpt-5.6-terra" }],
      "Northstar",
    )
  await seedFavorites(await getServiceWorker(context), {
    favorites: [
      { name: "GPT-5.6 Terra", id: "gpt-5.6-terra", vendor: "OpenAI" },
      { name: "Other model", id: "other-model" },
    ],
    snapshots: [],
  })
  await forceExtensionLanguage(page, language)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  const name = /Favorite models|我的收藏/
  const entry = page.getByRole("button", { name })
  await entry.click()
  const wb = page.getByRole("region", { name })
  return wb
}

/** Keep the response pending until the UI has reached the intended checkpoint. */
async function pauseCatalog(
  context: BrowserContext,
  baseUrl = MODEL_LIST_BASE_URL,
) {
  let release!: () => void
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await context.route(baseUrl + "/api/pricing**", async (route) => {
    await pending
    await route.fallback()
  })
  return release
}

for (const language of ["zh-CN", "en"] as const) {
  test(
    "catalog source in favorites " + language,
    async ({ page, context, extensionId, extensionDir }) => {
      const wb = await openFavorites(page, context, extensionId, language)
      const heading = wb.getByRole("heading", { name: "GPT-5.6 Terra" })
      const refresh = wb.getByRole("button", {
        name: /Refresh prices|重新比价|获取最新报价|Get latest prices/,
      })
      const testModel = wb.getByRole("button", {
        name: /Test model|测试此模型/,
      })
      const panel = page.getByTestId(MODEL_LIST_TEST_IDS.page)
      const capture = (
        state: string,
        views?: {
          id: string
          width: number
          height: number
          theme: "dark" | "light"
        }[],
      ) =>
        captureVisualViews({
          page,
          extensionDir,
          ready:
            state === "open"
              ? page.getByRole("option", { name: /Northstar/ })
              : wb.getByRole("heading").first(),
          captureTarget: state === "open" ? undefined : panel,
          id: `${language}-${state}`,
          views,
          assertView: async () => {
            expect(
              await panel.evaluate((el) => el.scrollWidth <= el.clientWidth),
            ).toBe(true)
            if (state === "unselected") {
              await expect(wb.getByText(/Catalog source|目录来源/)).toHaveCount(
                0,
              )
              await expect(
                wb
                  .getByRole("region", { name: /Offers|报价来源/ })
                  .getByRole("button", {
                    name: /Get latest prices|获取最新报价/,
                  }),
              ).toBeVisible()
            }
          },
        })
      const views = [
        { id: "light", width: 1280, height: 800, theme: "light" as const },
        { id: "dark", width: 1280, height: 800, theme: "dark" as const },
        { id: "narrow", width: 390, height: 900, theme: "light" as const },
      ]
      await expect(heading).toBeVisible()
      const selector = wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
      const more = wb.getByRole("button", { name: /More|更多/ })
      await expect(selector).toHaveCount(0)
      await expect(refresh).toBeEnabled()
      await expect(testModel).toBeDisabled()
      await expect(more).toBeEnabled()
      await capture("unselected", views)
      await openFavoriteSources(wb)
      await expect(selector).toContainText(/Select Source|选择数据源/)
      await selector.click()
      await capture("open")
      await page.keyboard.press("Escape")
      await expect(selector).toBeFocused()
      await selector.click()
      const release = await pauseCatalog(context)
      await page.getByRole("option", { name: /Northstar/ }).click()
      await expect(panel).toHaveAttribute("aria-busy", "true")
      await expect(refresh).toBeEnabled()
      await expect(testModel).toBeDisabled()
      await expect(heading).toBeVisible()
      await capture("loading")
      release()
      await expect(testModel).toBeEnabled()
      await expect(refresh).toBeEnabled()
      await expect(selector).toContainText("Northstar")
      await expect(heading).toBeVisible()
      await capture("ready", views)
      await wb.getByRole("button", { name: /Other model/ }).click()
      await expect(testModel).toBeDisabled()
      // Keep the empty-state actions equally wide on narrow screens.
      await page.setViewportSize({ width: 390, height: 900 })
      expect((await refresh.boundingBox())!.width).toBeCloseTo(
        (await wb
          .getByRole("button", { name: /Find similar|搜索相似/ })
          .boundingBox())!.width,
        0,
      )
      await page.setViewportSize({ width: 1280, height: 800 })
      await capture("untestable")
      await context.setOffline(true)
      await expect(refresh).toHaveCount(0)
      await expect(testModel).toHaveCount(0)
      await expect(more).toBeEnabled()
      await capture("offline")
      await context.setOffline(false)
      await expect(selector).toContainText("Northstar")
      await expect(
        wb.getByRole("button", {
          name: /Switch to all accounts|切换到所有账号/,
        }),
      ).toHaveCount(0)
      await selector.click()
      await page.getByRole("option", { name: /All accounts|所有账号/ }).click()
      await expect(selector).toContainText(/All accounts|所有账号/)
      await expect(
        wb.getByRole("heading", { name: "Other model" }),
      ).toBeVisible()
      await expect(
        wb.getByText(/Switch to all accounts|切换到所有账号/),
      ).toHaveCount(0)
      await expect(testModel).toBeDisabled()
    },
  )
}

for (const order of ["switch first", "load first"] as const) {
  test(`loads all accounts without replacing a favorite selection (${order})`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    await stubLlmMetadataIndex(context)
    await seedModelListAccount(context)
    await seedFavorites(await getServiceWorker(context), {
      favorites: [
        { id: "other-model", name: "Other model" },
        { id: "gpt-4o-mini", name: "GPT model" },
      ],
      snapshots: [],
    })
    await forceExtensionLanguage(page, "en")
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: /Favorite models/ }).click()
    const wb = page.getByRole("region", { name: "Favorite models" })
    const filter = wb.getByRole("searchbox")
    await filter.fill("model")
    const resume = await pauseCatalog(context)
    await openFavoriteSources(wb)
    await wb.getByRole("button", { name: "Load all accounts" }).click()
    const pending = wb.getByText("Loading model data...")
    await expect(pending).toBeVisible()
    const load = async () => {
      resume()
      await expect(
        wb.getByRole("combobox", { name: "Select Source" }),
      ).toHaveText("All accounts")
    }
    const select = async () => {
      await wb.getByRole("button", { name: /GPT model/ }).click()
    }
    if (order === "switch first") {
      await select()
      await expect(pending).toBeVisible()
      await load()
    } else {
      await load()
      await expect(
        wb.getByRole("button", { name: "Test model" }),
      ).toBeDisabled()
      await select()
    }
    await expect(filter).toHaveValue("model")
    await expect(wb.getByRole("navigation").getByRole("button")).toHaveCount(2)
    await expect(wb.getByRole("heading", { name: "GPT model" })).toBeVisible()
    const testButton = wb.getByRole("button", { name: "Test model" })
    await expect(testButton).toBeEnabled()
    if (order === "switch first")
      await captureVisualViews({
        page,
        extensionDir,
        ready: testButton,
        captureTarget: wb,
        id: "en-all-accounts",
      })
    await testButton.click()
    await expect(page.getByRole("dialog")).toContainText("gpt-4o-mini")
    await expect(page.getByRole("dialog")).not.toContainText("other-model")
  })
}

const recoveryViews = [
  { id: "light", width: 1280, height: 800, theme: "light" as const },
  { id: "narrow", width: 390, height: 900, theme: "dark" as const },
]

/** Keep the target model exclusive to Northstar so a healthy account cannot hide its failure. */
async function openRecoveryFixture(
  page: Page,
  context: BrowserContext,
  extensionId: string,
  withOtherAccount: boolean,
) {
  if (!withOtherAccount) {
    return {
      wb: await openFavorites(page, context, extensionId, "zh-CN"),
      targetUrl: MODEL_LIST_BASE_URL,
    }
  }
  const targetUrl = "https://target.example.com"
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "a",
      site_name: "Other catalog",
      site_url: MODEL_LIST_BASE_URL,
    }),
    createStoredAccount({
      id: "b",
      site_name: "Northstar",
      site_url: targetUrl,
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    pricingModels: [atIndex(PRICING_MODELS, 0)],
  })
  await stubNewApiSiteRoutes(context, {
    baseUrl: targetUrl,
    pricingModels: [
      { ...atIndex(PRICING_MODELS, 0), model_name: "gpt-5.6-terra" },
    ],
  })
  return {
    wb: await openFavorites(page, context, extensionId, "zh-CN", false),
    targetUrl,
  }
}

for (const first of ["success", "failure"]) {
  test(`recovers only the missing favorite source (${first} first)`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    const { wb, targetUrl } = await openRecoveryFixture(
      page,
      context,
      extensionId,
      true,
    )
    let unavailable = true
    const responses: string[] = []
    context.on("response", (response) => {
      if (response.url() === MODEL_LIST_BASE_URL + "/api/pricing")
        responses.push("A " + response.status())
      if (response.url() === targetUrl + "/api/pricing")
        responses.push("B " + response.status())
    })
    await context.route(targetUrl + "/api/pricing", (route) =>
      unavailable
        ? route.fulfill({
            status: 503,
            json: { success: false, message: "Unavailable" },
          })
        : route.fallback(),
    )
    // Hold the other response through the first account's bounded retry.
    const resume = await pauseCatalog(
      context,
      first === "failure" ? MODEL_LIST_BASE_URL : targetUrl,
    )
    const firstResponses = first === "failure" ? ["B 503", "B 503"] : ["A 200"]
    try {
      await openFavoriteSources(wb)
      await wb.getByRole("button", { name: "加载所有账号" }).click()
      await expect.poll(() => responses).toEqual(firstResponses)
      await expect(wb.getByText("正在加载模型数据...")).toBeVisible()
    } finally {
      resume()
    }
    const testModel = wb.getByRole("button", { name: "测试此模型" })
    await expect(testModel).toBeDisabled()
    const settled =
      first === "failure"
        ? ["B 503", "B 503", "A 200"]
        : ["A 200", "B 503", "B 503"]
    await expect.poll(() => responses).toEqual(settled)
    await expect(wb.getByRole("alert")).toBeVisible()
    await expect(testModel).toBeDisabled()
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log("catalog settled", responses)
    await captureVisualViews({
      page,
      extensionDir,
      ready: testModel,
      captureTarget: wb,
      id: "partial-" + first,
      views: recoveryViews,
      assertView: async () =>
        expect(
          await wb.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true),
    })
    const warning = wb.getByRole("alert")
    await expect(warning).toBeVisible()
    await expect(warning).toContainText("模型目录不完整")
    await expect(warning).toContainText("Northstar")
    await expect(wb.getByRole("link", { name: /登录站点/ })).toHaveCount(0)
    unavailable = false
    await wb.getByRole("button", { name: "重试", exact: true }).click()
    await expect(testModel).toBeEnabled()
    await expect(warning).toHaveCount(0)
    await expect(
      wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
    ).toContainText("所有账号")
    expect(responses).toEqual([...settled, "B 200"])
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log("catalog recovered", responses)
    await captureVisualViews({
      page,
      extensionDir,
      ready: testModel,
      captureTarget: wb,
      id: "recovered-" + first,
    })
    await testModel.click()
    await expect(page.getByRole("dialog")).toContainText("gpt-5.6-terra")
    await expect(page.getByRole("dialog")).toContainText("Northstar")
    await expect(page.getByRole("dialog")).not.toContainText("Other catalog")
  })
}

for (const { scope, recovery } of [
  { scope: "selected", recovery: "login" },
  { scope: "all", recovery: "login" },
  { scope: "partial", recovery: "login" },
  { scope: "partial", recovery: "save first" },
  { scope: "partial", recovery: "retry first" },
  { scope: "selected", recovery: "save first" },
]) {
  test(`recovers an expired favorite source (${scope}, ${recovery})`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    const edit = recovery !== "login"
    const { wb, targetUrl } = await openRecoveryFixture(
      page,
      context,
      extensionId,
      scope === "partial" || edit,
    )
    const renewedToken = "renewed-e2e-token"
    let signedIn = false
    const responses: number[] = []
    let otherLoads = 0
    context.on("response", (response) => {
      if (response.url() === targetUrl + "/api/pricing")
        responses.push(response.status())
      else if (response.url() === MODEL_LIST_BASE_URL + "/api/pricing")
        otherLoads++
    })
    await context.route(targetUrl + "/api/pricing", (route) => {
      const valid = edit
        ? route.request().headers().authorization === `Bearer ${renewedToken}`
        : signedIn
      if (edit && process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log("pricing used saved replacement", valid)
      return valid
        ? route.fallback()
        : route.fulfill({
            status: 401,
            json: { success: false, message: "Unauthorized" },
          })
    })
    const selector = wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
    await openFavoriteSources(wb)
    if (scope === "selected") {
      await selector.click()
      await page.getByRole("option", { name: /Northstar/ }).click()
    } else {
      await wb.getByRole("button", { name: "加载所有账号" }).click()
    }
    const retry = wb.getByRole("button", { name: "重试", exact: true })
    const selected = scope === "selected" ? "Northstar" : "所有账号"
    await expect(selector).toContainText(selected)
    expect(responses).toEqual([401, 401])
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log(scope, "expired", responses)
    if (!edit)
      await captureVisualViews({
        page,
        extensionDir,
        ready: selector,
        captureTarget: wb,
        id: scope === "selected" ? "expired" : "expired-" + scope,
        views: recoveryViews,
        assertView: async () =>
          expect(
            await wb.evaluate((el) => el.scrollWidth <= el.clientWidth),
          ).toBe(true),
      })
    await expect(wb.getByRole("alert")).toContainText("需要重新登录")
    const login = wb.getByRole("link", { name: /登录站点/ })
    const loginUrl = targetUrl + "/login"
    await expect(login).toHaveAttribute("href", loginUrl)
    if (scope === "partial")
      await expect(wb.getByRole("alert")).toContainText("Northstar")
    const filter = wb.getByRole("searchbox")
    if (edit) await filter.fill("Terra")
    if (recovery !== "save first") {
      await retry.click()
      await expect.poll(() => responses).toEqual([401, 401, 401, 401])
      await expect(login).toBeVisible()
    }
    if (!edit) {
      await context.route(loginUrl, (route) =>
        route.fulfill({ contentType: "text/html", body: "Sign in" }),
      )
    }
    const action = edit ? wb.getByRole("link", { name: /编辑账号/ }) : login
    const [tab] = await Promise.all([
      context.waitForEvent("page"),
      action.click(),
    ])
    try {
      if (edit) {
        const ids = ACCOUNT_MANAGEMENT_TEST_IDS
        const dialog = tab.getByTestId(ids.accountDialog)
        await expect(dialog.getByTestId(ids.siteNameInput)).toHaveValue(
          "Northstar",
        )
        const auth = dialog.getByTestId(ids.accountFormSectionAuth)
        await expect(auth).toBeInViewport()
        if (scope === "partial" && recovery === "save first")
          await captureVisualViews({
            page: tab,
            extensionDir,
            ready: auth,
            id: "auth-editor",
          })
        await auth.getByTestId(ids.accessTokenInput).fill(renewedToken)
        await dialog.getByTestId(ids.confirmAddButton).click()
        await expect(dialog).toBeHidden()
        const stored = await getPlasmoStorageJsonValue<{
          accounts: SiteAccount[]
        }>(await getServiceWorker(context), STORAGE_KEYS.ACCOUNTS)
        const updated = stored?.accounts.find(
          (account) => account.site_url === targetUrl,
        )
        expect(updated?.account_info.access_token === renewedToken).toBe(true)
        if (process.env.AAH_VISUAL_CAPTURE_DIR)
          console.log("saved replacement for target")
      } else {
        await expect(tab).toHaveURL(loginUrl)
        await expect(tab.getByText("Sign in")).toBeVisible()
        signedIn = true
      }
    } finally {
      await tab.close()
    }
    await retry.click()
    const testModel = wb.getByRole("button", { name: "测试此模型" })
    await expect(testModel).toBeEnabled()
    await expect(login).toHaveCount(0)
    await expect(wb.getByRole("alert")).toHaveCount(0)
    expect(responses).toEqual(
      recovery === "save first" ? [401, 401, 200] : [401, 401, 401, 401, 200],
    )
    expect(otherLoads).toBe(scope === "partial" ? 1 : 0)
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.log(scope, recovery, "recovered", responses, { otherLoads })
    await expect(selector).toContainText(selected)
    if (edit) await expect(filter).toHaveValue("Terra")
    if (!edit || scope === "partial")
      await captureVisualViews({
        page,
        extensionDir,
        ready: selector,
        captureTarget: wb,
        id: edit ? "edited-" + recovery.split(" ")[0] : "signed-in-" + scope,
      })
    await testModel.click()
    await expect(page.getByRole("dialog")).toContainText("gpt-5.6-terra")
    await expect(page.getByRole("dialog")).toContainText("Northstar")
  })
}

test("distinguishes an empty catalog from an unsupported favorite source", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "empty",
      site_name: "Empty",
      site_url: MODEL_LIST_BASE_URL,
    }),
    createStoredAccount({
      id: "unsupported",
      site_name: "Unsupported",
      site_url: "https://unsupported.example.com",
      site_type: SITE_TYPES.VO_API_V2,
    }),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    pricingModels: [],
    models: [],
  })
  const wb = await openFavorites(page, context, extensionId, "zh-CN", false)
  await openFavoriteSources(wb)
  for (const [name, message] of [
    ["Empty", "目录中没有模型"],
    ["Unsupported", "该站点类型暂未适配模型列表"],
  ] as const) {
    await wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
    await page.getByRole("option", { name: new RegExp(name) }).click()
    const ready = wb.getByText(message)
    await expect(ready).toBeVisible()
    await expect(
      wb.getByRole("button", { name: "重试", exact: true }),
    ).toHaveCount(name === "Empty" ? 1 : 0)
    await captureVisualViews({
      page,
      extensionDir,
      ready,
      captureTarget: wb,
      id: name,
    })
  }
})

for (const setup of [true, false]) {
  test(
    setup
      ? "opens source management from favorites"
      : "retries a failed catalog in favorites without changing source",
    async ({ page, context, extensionId, extensionDir }) => {
      const wb = await openFavorites(
        page,
        context,
        extensionId,
        "zh-CN",
        !setup,
      )
      const capture = (id: string) =>
        captureVisualViews({
          page,
          extensionDir,
          ready: wb.getByRole("heading", { name: "GPT-5.6 Terra" }),
          captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
          id,
        })
      if (setup) {
        await expect(wb.getByText("暂无可用数据源")).toBeVisible()
        await expect(wb.getByRole("button", { name: "账户管理" })).toBeEnabled()
        await capture("zh-CN-setup")
        await wb.getByRole("button", { name: "API 凭据库" }).click()
        await expect(page).toHaveURL(
          new RegExp("#" + MENU_ITEM_IDS.API_CREDENTIAL_PROFILES),
        )
        return
      }
      // Keep the source unavailable through the catalog query's own retry.
      let unavailable = true
      await context.route(MODEL_LIST_BASE_URL + "/api/pricing**", (route) =>
        unavailable
          ? route.fulfill({
              json: { success: false, message: "Catalog unavailable" },
            })
          : route.fallback(),
      )
      await openFavoriteSources(wb)
      const selector = wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)
      await selector.click()
      await page.getByRole("option", { name: /Northstar/ }).click()
      await expect(wb.getByText("加载模型数据失败")).toBeVisible()
      await expect(selector).toContainText("Northstar")
      await capture("zh-CN-failed")
      unavailable = false
      await wb.getByRole("button", { name: "重试", exact: true }).click()
      await expect(wb.getByRole("button", { name: "测试此模型" })).toBeEnabled()
      await expect(selector).toContainText("Northstar")
      await expect(page.getByTestId(MODEL_LIST_TEST_IDS.page)).toHaveAttribute(
        "data-model-source",
        "account:model-list-account",
      )
    },
  )
}

test("uses only the chosen API credential when no accounts are available", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const profile = createStoredApiCredentialProfile({
    name: "Favorite profile",
    baseUrl: "https://favorite-profile.example.com",
  })
  await seedApiCredentialProfiles(await getServiceWorker(context), [profile])
  await context.route(profile.baseUrl + "/v1/models", (route) =>
    route.fulfill({ json: { data: [{ id: "gpt-5.6-terra" }] } }),
  )
  const wb = await openFavorites(page, context, extensionId, "en", false)
  await openFavoriteSources(wb)
  const selector = wb.getByRole("combobox", { name: "Select Source" })
  await expect(selector).toBeVisible()
  await expect(wb.getByText("Load all accounts")).toHaveCount(0)
  await selector.click()
  await expect(page.getByRole("option", { name: "All accounts" })).toHaveCount(
    0,
  )
  await page.getByRole("option", { name: /Favorite profile/ }).click()
  await expect(selector).toContainText("favorite-profile.example.com")
  const testButton = wb.getByRole("button", { name: "Test model" })
  await expect(testButton).toBeEnabled()
  await captureVisualViews({
    page,
    extensionDir,
    ready: testButton,
    captureTarget: wb,
    id: "en-profile",
    views: [{ id: "narrow", width: 390, height: 900, theme: "dark" }],
    assertView: async () => {
      expect(await wb.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
        true,
      )
    },
  })
  await testButton.click()
  await expect(page.getByRole("dialog")).toContainText("Favorite profile")
})

test("compares a missing ID, corrects it without moving quotes and can undo removal", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const wb = await openFavorites(page, context, extensionId, "en")
  await wb.getByRole("button", { name: /Other model/ }).click()
  const fetch = wb.getByRole("button", { name: "Get latest prices" })
  await fetch.click()
  await page.getByRole("button", { name: "Start comparison" }).click()
  await expect(wb.getByText("No quotes found for other-model.")).toBeVisible()
  await expect(wb.getByText(/Last refresh did not update/)).toHaveCount(0)
  await page.reload()
  await page.getByRole("button", { name: /Favorite models/ }).click()
  await wb.getByRole("button", { name: /Other model/ }).click()
  await wb.getByRole("button", { name: "Check or edit ID" }).click()
  const dialog = page.getByRole("dialog")
  const input = dialog.getByRole("textbox", { name: "Model ID" })
  await expect(input).toHaveValue("other-model")
  await input.fill("gpt-5.6-terra")
  await expect(dialog.getByRole("alert")).toHaveText("Already in favorites")
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled()
  await input.fill("other-revised")
  await captureVisualViews({
    page,
    extensionDir,
    ready: input,
    id: "correct-favorite-id",
  })
  await expect(dialog.getByRole("button", { name: "Save" })).toBeEnabled()
  await input.press("Enter")
  await expect(dialog).toBeHidden()
  await expect(wb.getByRole("heading", { name: "Other model" })).toBeVisible()
  await expect(
    wb.getByRole("button", { name: /Copy model ID .*other-revised/ }),
  ).toBeVisible()
  await expect(fetch).toBeEnabled()
  await page.reload()
  await page.getByRole("button", { name: /Favorite models/ }).click()
  await wb
    .getByRole("navigation")
    .getByRole("button", { name: /other-revised/ })
    .click()
  await fetch.click()
  await page.getByRole("button", { name: "Start comparison" }).click()
  await wb.getByRole("button", { name: "Remove from favorites" }).click()
  await expect(wb.getByRole("navigation")).not.toContainText("other-revised")
  await page.getByRole("button", { name: "Undo" }).click()
  await expect(wb.getByRole("navigation")).toContainText("other-revised")
  await wb
    .getByRole("button", { name: "Find similar models in catalog" })
    .click()
  await expect(
    page.getByRole("textbox", { name: "Search Models", exact: true }),
  ).toHaveValue("other")
})

test("searches the catalog from an unmatched favorite filter with no source selected", async ({
  page,
  context,
  extensionId,
}) => {
  const wb = await openFavorites(page, context, extensionId, "en")
  let reads = 0
  await context.route(MODEL_LIST_BASE_URL + "/api/pricing**", (route) => {
    reads++
    return route.fallback()
  })
  await wb.getByRole("searchbox").fill("test/new")
  const find = wb.getByRole("button", { name: "Find in catalog" })
  await expect(find).toBeVisible()
  expect(reads).toBe(0)
  await find.click()
  await expect(wb).toBeHidden()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
  ).toContainText("All accounts")
  await expect(
    page.getByRole("textbox", { name: "Search Models", exact: true }),
  ).toHaveValue("test/new")
  await expect.poll(() => reads).toBe(1)
})

test("favorites an unmatched search and browses all models only on request", async ({
  page,
  context,
  extensionId,
}) => {
  const wb = await openFavorites(page, context, extensionId, "en")
  let reads = 0
  await context.route(MODEL_LIST_BASE_URL + "/api/pricing**", (route) => {
    reads++
    return route.fallback()
  })
  const query = wb.getByRole("searchbox")
  await query.fill("test/new")
  await wb.getByRole("button", { name: "Clear filter" }).click()
  await expect(query).toHaveValue("")
  await query.fill("test/new")
  await wb.getByRole("button", { name: "Favorite “test/new”" }).click()
  await expect(wb.getByRole("heading", { name: "test/new" })).toBeVisible()
  await page.reload()
  await page.getByRole("button", { name: /Favorite models/ }).click()
  await wb
    .getByRole("navigation")
    .getByRole("button", { name: /test\/new/ })
    .click()
  await openFavoriteSources(wb)
  await wb.getByRole("button", { name: "Close", exact: true }).click()
  await expect(wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector)).toHaveCount(
    0,
  )
  expect(reads).toBe(0)
  await wb.getByRole("button", { name: "Browse all models" }).click()
  await expect(wb).toBeHidden()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
  ).toContainText("All accounts")
  await expect.poll(() => reads).toBe(1)
})

for (const action of ["direct favorite", "correct ID"] as const)
  test(
    "failed favorite write retains draft and retry: " + action,
    async ({ page, context, extensionId, extensionDir }) => {
      const wb = await openFavorites(page, context, extensionId, "en")
      const worker = await getServiceWorker(context)
      await seedFavorites(worker, {
        favorites: [
          { id: "first", name: "First model" },
          { id: "second", name: "Second model" },
        ],
        snapshots: [
          { modelId: "second", capturedAt: 1, notFoundAt: 1, sources: [] },
        ],
      })
      const filter = wb.getByRole("searchbox")
      await filter.fill(action === "correct ID" ? "Second" : "changed-id")
      if (action === "correct ID") {
        await wb
          .getByRole("navigation")
          .getByRole("button", { name: /Second/ })
          .click()
        await wb.getByRole("button", { name: "Check or edit ID" }).click()
        await page.getByRole("dialog").getByRole("textbox").fill("changed-id")
      }
      // Fail the same write boundary after it has entered a pending state.
      await page.evaluate((name) => {
        const original = navigator.locks.request.bind(navigator.locks)
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        ;(globalThis as any).__failedFavoriteWrite = {
          release,
          started: false,
          fail: true,
          original,
        }
        navigator.locks.request = (async (
          ...args: Parameters<typeof original>
        ) => {
          const state = (globalThis as any).__failedFavoriteWrite
          if (args[0] === name && state.fail) {
            state.started = true
            await pending
            throw new Error("Injected favorite write failure")
          }
          return (original as any)(...args)
        }) as typeof navigator.locks.request
      }, STORAGE_LOCKS.MODEL_LIST_WORKBENCH)
      const save = () =>
        action === "correct ID"
          ? page
              .getByRole("dialog")
              .getByRole("button", { name: "Save", exact: true })
              .click()
          : wb.getByRole("button", { name: "Favorite “changed-id”" }).click()
      await save()
      await expect
        .poll(() =>
          page.evaluate(
            () => (globalThis as any).__failedFavoriteWrite.started,
          ),
        )
        .toBe(true)
      const capture = async (state: string) =>
        captureVisualViews({
          page,
          extensionDir,
          ready:
            action === "correct ID" &&
            (await page.getByRole("dialog").isVisible())
              ? page.getByRole("dialog")
              : wb,
          id:
            "write-" +
            (action === "correct ID" ? "correct" : "direct") +
            "-" +
            state,
          views: [
            { id: "desktop", width: 1280, height: 900, theme: "light" },
            { id: "narrow", width: 390, height: 900, theme: "light" },
          ],
        })
      await capture("pending")
      await expect(filter).toHaveValue(
        action === "correct ID" ? "Second" : "changed-id",
      )
      if (action === "correct ID")
        await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(
          "changed-id",
        )
      await page.evaluate(() =>
        (globalThis as any).__failedFavoriteWrite.release(),
      )
      await expect(wb.getByRole("alert").first()).toBeVisible()
      await capture("failed")
      await expect(filter).toHaveValue(
        action === "correct ID" ? "Second" : "changed-id",
      )
      if (action === "correct ID") {
        await expect(page.getByRole("dialog").getByRole("textbox")).toHaveValue(
          "changed-id",
        )
        await expect(page.getByRole("dialog").getByRole("alert")).toContainText(
          "Could not save favorites",
        )
        await expect(
          wb.getByRole("heading", { name: "Second model" }),
        ).toBeVisible()
      } else
        await expect(
          wb.getByRole("button", { name: "Favorite “changed-id”" }),
        ).toBeEnabled()
      const read = () =>
        getPlasmoStorageJsonValue<{ favorites: { id: string }[] }>(
          worker,
          MODEL_LIST_WORKBENCH_STORAGE_KEY,
        )
      expect((await read())?.favorites.map(({ id }) => id)).toEqual([
        "first",
        "second",
      ])
      await page.evaluate(() => {
        ;(globalThis as any).__failedFavoriteWrite.fail = false
      })
      await save()
      await expect(
        wb.getByRole("button", { name: "Copy model ID (changed-id)" }),
      ).toBeVisible()
      await expect(filter).toHaveValue("")
      expect((await read())?.favorites.map(({ id }) => id)).toEqual(
        action === "correct ID"
          ? ["first", "changed-id"]
          : ["first", "second", "changed-id"],
      )
      await capture("recovered")
      await page.reload()
      await page.getByRole("button", { name: /Favorite models/ }).click()
      await expect(wb.getByRole("navigation")).toContainText("changed-id")
    },
  )

test("failed selected catalog keeps historical no-quote scope", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  const wb = await openFavorites(page, context, extensionId, "en")
  await seedFavorites(await getServiceWorker(context), {
    favorites: [{ id: "gpt-5.6-terra", name: "GPT-5.6 Terra" }],
    snapshots: [
      { modelId: "gpt-5.6-terra", capturedAt: 1, notFoundAt: 1, sources: [] },
    ],
  })
  let failCatalog = true
  await context.route(MODEL_LIST_BASE_URL + "/api/pricing**", (route) =>
    failCatalog
      ? route.fulfill({ status: 503, json: { message: "Catalog unavailable" } })
      : route.fallback(),
  )
  await openFavoriteSources(wb)
  await wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
  await page.getByRole("option", { name: /Northstar/ }).click()
  await expect(wb.getByRole("alert").first()).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: wb.getByRole("alert").first(),
    captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "historical-catalog-failure",
    views: [
      { id: "desktop", width: 1280, height: 900, theme: "light" },
      { id: "narrow", width: 390, height: 900, theme: "light" },
    ],
  })
  await expect(
    wb.getByText("No quotes found for gpt-5.6-terra from Northstar.", {
      exact: true,
    }),
  ).toHaveCount(0)
  await expect(
    wb.getByText("Last comparison found no quotes for gpt-5.6-terra.", {
      exact: true,
    }),
  ).toBeVisible()
  failCatalog = false
  await wb.getByRole("button", { name: "Retry", exact: true }).click()
  await expect(
    wb.getByRole("button", { name: "Test model", exact: true }),
  ).toBeEnabled()
  await expect(wb.getByRole("alert")).toHaveCount(0)
  await expect(
    wb.getByText("Last comparison found no quotes for gpt-5.6-terra.", {
      exact: true,
    }),
  ).toHaveCount(0)
})

for (const action of ["direct favorite", "correct ID"] as const)
  for (const order of ["save first", "selection first"] as const)
    test(
      "late favorite save keeps later intent: " + action + " / " + order,
      async ({ page, context, extensionId }, info) => {
        const wb = await openFavorites(page, context, extensionId, "en")
        const worker = await getServiceWorker(context)
        const events: string[] = []
        if (action === "correct ID") {
          await seedFavorites(worker, {
            favorites: [
              { name: "GPT-5.6 Terra", id: "gpt-5.6-terra" },
              { name: "Other model", id: "other-model" },
            ],
            snapshots: [
              { modelId: "gpt-5.6-terra", capturedAt: 1, sources: [] },
            ],
          })
          await expect(
            wb.getByRole("button", { name: "Check or edit ID" }),
          ).toBeVisible()
        }
        await worker.evaluate(async (lockName) => {
          let acquired!: () => void
          const ready = new Promise<void>((resolve) => {
            acquired = resolve
          })
          let release!: () => void
          const gate = new Promise<void>((resolve) => {
            release = resolve
          })
          const done = navigator.locks.request(lockName, async () => {
            acquired()
            await gate
          })
          ;(globalThis as any).__favoriteSaveGate = { release, done }
          await ready
        }, STORAGE_LOCKS.MODEL_LIST_WORKBENCH)
        const release = () =>
          worker.evaluate(async () => {
            const gate = (globalThis as any).__favoriteSaveGate
            gate.release()
            await gate.done
            delete (globalThis as any).__favoriteSaveGate
          })
        const target = "changed-id"
        const source = "gpt-5.6-terra"
        const filter = wb.getByRole("searchbox")
        const read = () =>
          getPlasmoStorageJsonValue<{
            favorites: { id: string }[]
          }>(worker, MODEL_LIST_WORKBENCH_STORAGE_KEY)
        try {
          if (action === "direct favorite") {
            await filter.fill(target)
            await wb
              .getByRole("button", { name: "Favorite “changed-id”" })
              .click()
          } else {
            await wb.getByRole("button", { name: "Check or edit ID" }).click()
            const dialog = page.getByRole("dialog")
            await dialog.getByRole("textbox", { name: "Model ID" }).fill(target)
            await dialog.getByRole("button", { name: "Save" }).click()
          }
          events.push("save requested")
          await expect
            .poll(() =>
              worker.evaluate(async (name) => {
                const state = await navigator.locks.query()
                return (
                  state.pending?.some((lock) => lock.name === name) ?? false
                )
              }, STORAGE_LOCKS.MODEL_LIST_WORKBENCH),
            )
            .toBe(true)
          if (action === "correct ID") {
            await page
              .getByRole("dialog")
              .getByRole("button", { name: "Close", exact: true })
              .click()
            await expect(page.getByRole("dialog")).toBeHidden()
          }
          const selectOther = async () => {
            await filter.fill("Other")
            await wb
              .getByRole("navigation")
              .getByRole("button", { name: /Other model/ })
              .click()
            events.push("filter and select Other")
          }
          const finishSave = async () => {
            await release()
            await expect
              .poll(async () => (await read())?.favorites.map(({ id }) => id))
              .toContain(target)
            events.push("save persisted")
          }
          if (order === "save first") {
            await finishSave()
            await expect(
              wb.getByRole("button", { name: "Copy model ID (changed-id)" }),
            ).toBeVisible()
            await selectOther()
          } else {
            await selectOther()
            await finishSave()
          }
          await expect(filter).toHaveValue("Other")
          await expect(
            wb.getByRole("heading", { name: "Other model" }),
          ).toBeVisible()
          const expected =
            action === "direct favorite"
              ? [source, "other-model", target]
              : [target, "other-model"]
          expect((await read())?.favorites.map(({ id }) => id)).toEqual(
            expected,
          )
          const preferences = await getPlasmoStorageJsonValue<{
            favoriteModelIds: string[]
          }>(worker, MODEL_LIST_PREFERENCES_STORAGE_KEY)
          expect(preferences?.favoriteModelIds).toEqual(expected)
          await info.attach("observed order and persisted result", {
            body: JSON.stringify({
              action,
              order,
              events,
              expected,
              filter: await filter.inputValue(),
            }),
            contentType: "application/json",
          })
          await page.reload()
          await page.getByRole("button", { name: /Favorite models/ }).click()
          await expect(wb.getByRole("navigation")).toContainText(target)
        } finally {
          await worker.evaluate(async () => {
            const gate = (globalThis as any).__favoriteSaveGate
            if (gate) {
              gate.release()
              await gate.done
            }
          })
        }
      },
    )
