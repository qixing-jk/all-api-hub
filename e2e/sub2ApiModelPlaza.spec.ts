import type { BrowserContext, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { SUB2API_PANEL_PROOF_REASONS } from "~/constants/sub2api"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { DEV_UNLOCK_KEY } from "~/services/devBridge/contracts"
import { LITELLM_MODEL_PRICE_TABLE_URL } from "~/services/modelPricing/modelPriceTable"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import { verifyAccountModelCatalog } from "~~/e2e/scenarios/modelListCatalog"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const origin = "https://sub2-plaza.example"
const catalogPaths = {
  plaza: "/api/v1/model-plaza",
  keys: "/api/v1/keys",
  models: "/v1/models",
} as const
const unavailableResponse = { status: 503, json: { message: "Unavailable" } }

function isKeyCatalogRequest(path: string) {
  return path === catalogPaths.keys || path === catalogPaths.models
}

async function seedPlazaAccount(
  context: BrowserContext,
  page: Page,
  language = "zh-CN",
) {
  const account = createStoredAccount({
    id: "plaza-account",
    site_type: SITE_TYPES.SUB2API,
    site_name: "Sub2API",
    site_url: origin,
  })
  await stubLlmMetadataIndex(context)
  await forceExtensionLanguage(page, language)

  await context.route(LITELLM_MODEL_PRICE_TABLE_URL, (route) =>
    route.fulfill({ json: {} }),
  )
  await seedStoredAccounts(await getServiceWorker(context), [account])
  return account
}

test("renews the saved session before reading the plaza and verifies the account", async ({
  context,
  page,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, [
    {
      ...account,
      sub2apiAuth: {
        refreshToken: "fixture-refresh",
        tokenExpiresAt: Date.now() - 1000,
      },
    },
  ])
  const refreshBodies: unknown[] = []
  const plazaAuth: string[] = []
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const send = (data: unknown) =>
      route.fulfill({ json: { code: 0, message: "success", data } })
    if (path === "/api/v1/auth/refresh") {
      refreshBodies.push(request.postDataJSON())
      return send({
        access_token: "renewed-access",
        refresh_token: "renewed-refresh",
        expires_in: 3600,
      })
    }
    if (path === "/api/v1/auth/me") {
      return send({
        id: 1,
        username: "e2e-user",
        email: "member@example.com",
        balance: 12,
      })
    }
    if (path === catalogPaths.plaza) {
      plazaAuth.push(request.headers().authorization ?? "")
      return send({
        groups: [
          { id: 1, name: "Standard", models: [{ name: "renewed-model" }] },
        ],
      })
    }
    return send([])
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", { name: "renewed-model" }),
  ).toBeVisible()
  expect(refreshBodies).toEqual([{ refresh_token: "fixture-refresh" }])
  expect(plazaAuth).toEqual(["Bearer renewed-access"])
  expect((await readStoredAccounts(worker))[0]).toMatchObject({
    account_info: { access_token: "renewed-access" },
    sub2apiAuth: { refreshToken: "renewed-refresh" },
  })
})

test("shows only the account-visible plaza models", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  const reads = new Map<string, number>()
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    reads.set(path, (reads.get(path) ?? 0) + 1)
    const data =
      path === catalogPaths.plaza
        ? {
            groups: [
              {
                id: 1,
                name: "Standard",
                rate_multiplier: 1,
                models: [{ name: "model-standard" }],
              },
              {
                id: 2,
                name: "Research",
                rate_multiplier: 1,
                models: [{ name: "model-research" }],
              },
            ],
          }
        : []
    await route.fulfill({ json: { code: 0, message: "success", data } })
  })
  await page.setViewportSize({ width: 1280, height: 960 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)

  await expect(
    page.getByRole("heading", { name: "model-research", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "model-standard", exact: true }),
  ).toBeVisible()
  expect(reads.get(catalogPaths.keys) ?? 0).toBe(0)
  expect(reads.get(catalogPaths.models) ?? 0).toBe(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-account-visible-plaza",
  })

  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-account-visible-plaza-mobile",
  })
})

test("distinguishes an empty plaza from filtered results", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    const data = path === catalogPaths.plaza ? { groups: [] } : []
    await route.fulfill({ json: { code: 0, message: "success", data } })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)

  await expect(page.getByText("此数据源暂无模型")).toBeVisible()
  await expect(page.getByText("当前数据源没有返回任何模型。")).toBeVisible()
  const models = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(models.getByRole("status").getByRole("button")).toHaveCount(0)
  await expect(
    models.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
  ).toHaveCount(0)
  const refresh = models
    .locator("header")
    .getByRole("button", { name: "刷新数据" })
  await Promise.all([
    page.waitForResponse(
      (response) => new URL(response.url()).pathname === catalogPaths.plaza,
    ),
    refresh.click(),
  ])
  await expect(refresh).toBeEnabled()
  await expect(page.getByText("此数据源暂无模型")).toBeVisible()
  await expect(page.getByRole("button", { name: "按密钥查看" })).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-empty-account-visible-plaza",
  })
})

test("keeps plaza retry available when automatic key recovery has no keys", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  let plazaReads = 0
  let keyReads = 0
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === catalogPaths.plaza) {
      plazaReads++
      await route.fulfill(unavailableResponse)
      return
    }
    if (isKeyCatalogRequest(path)) keyReads++
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)
  await expect.poll(() => keyReads).toBeGreaterThan(0)
  await expect(
    page
      .getByTestId(MODEL_LIST_TEST_IDS.page)
      .getByText("无法连接站点，请检查网络后重试。", { exact: true }),
  ).toHaveCount(0)
  await expect(page.getByText("加载模型数据失败", { exact: true })).toHaveCount(
    0,
  )
  await expect(page.getByRole("button", { name: "重试模型广场" })).toBeVisible()
  await expect(page.getByText("未找到可用密钥", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "重新加载密钥" })).toBeEnabled()
  const manageKeys = page
    .getByTestId(MODEL_LIST_TEST_IDS.page)
    .getByRole("button", { name: "管理账号密钥", exact: true })
    .filter({ hasText: "管理账号密钥" })
  await expect(manageKeys).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "模型广场加载失败" }),
  ).toBeVisible()
  await expect(page.getByText("503", { exact: true })).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.page).getByRole("alert").first(),
  ).not.toHaveClass(/bg-destructive-soft/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-failed-account-visible-plaza",
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-failed-account-visible-plaza-narrow",
  })
  await page.setViewportSize({ width: 1280, height: 960 })
  const previousReads = plazaReads
  await page.getByRole("button", { name: "重试模型广场" }).click()
  await expect.poll(() => plazaReads).toBeGreaterThan(previousReads)
  const previousKeyReads = keyReads
  await page.getByRole("button", { name: "重新加载密钥" }).click()
  await expect.poll(() => keyReads).toBeGreaterThan(previousKeyReads)
  await manageKeys.click()
  await expect(page).toHaveURL(new RegExp(`accountId=${account.id}#keys$`))
})

const runtimeKeyName = "AAH E2E Sub2API 123"

test("uses the available plaza without requesting the temporary key", async ({
  context,
  page,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page, "en")
  const keyReads: string[] = []
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (isKeyCatalogRequest(path)) keyReads.push(path)
    const data =
      path === catalogPaths.plaza
        ? {
            groups: [
              { id: 1, name: "Standard", models: [{ name: "plaza-model" }] },
            ],
          }
        : []
    return route.fulfill({ json: { code: 0, message: "success", data } })
  })
  await verifyAccountModelCatalog({
    page,
    extensionId,
    accountId: account.id,
    expectations: { runtimeKeyName },
  })
  await expect(page.getByRole("heading", { name: "plaza-model" })).toBeVisible()
  expect(keyReads).toEqual([])
})

for (const keyCount of [1, 4, 5]) {
  test(`loads the temporary key's catalog (available keys: ${keyCount})`, async ({
    context,
    page,
    extensionId,
  }) => {
    const account = await seedPlazaAccount(context, page, "en")
    // Put the target last so picking the first prefix match cannot pass.
    const temporaryKeyIndex = keyCount - 1
    const keys = Array.from({ length: keyCount }, (_, index) => ({
      id: index + 1,
      user_id: 1,
      key: `sk-fixture-key-${index}`,
      name:
        index === temporaryKeyIndex
          ? runtimeKeyName
          : `${runtimeKeyName}${index}`,
      group_id: 1,
      status: 1,
      expired_time: -1,
    }))
    const modelAuth: string[] = []
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      if (path === catalogPaths.plaza) {
        return route.fulfill(unavailableResponse)
      }
      if (path === catalogPaths.models) {
        modelAuth.push(request.headers().authorization ?? "")
        return route.fulfill({ json: { data: [{ id: "temporary-model" }] } })
      }
      const data = path === catalogPaths.keys ? keys : []
      return route.fulfill({ json: { code: 0, message: "success", data } })
    })

    await verifyAccountModelCatalog({
      page,
      extensionId,
      accountId: account.id,
      expectations: { runtimeKeyName },
    })
    await expect(
      page.getByRole("heading", { name: "temporary-model" }),
    ).toBeVisible()
    expect(modelAuth).toEqual([`Bearer sk-fixture-key-${temporaryKeyIndex}`])
  })
}

const malformedPlaza = {
  code: 0,
  message: "ok",
  data: { groups: [{ id: 1, models: [{ name: "incomplete-model" }] }] },
}

test("opens the site plaza from an initial format error without any keys", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/model-plaza") return route.fulfill({ body: "Fixture plaza" })
    return route.fulfill({
      json:
        path === catalogPaths.plaza
          ? malformedPlaza
          : { code: 0, message: "success", data: [] },
    })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)
  await expect(page.getByText("未找到可用密钥", { exact: true })).toBeVisible()
  await expect(page.getByText("数据格式不兼容", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "重试模型广场" })).toBeEnabled()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-malformed-no-keys",
  })
  const [site] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("link", { name: "前往站点查看定价信息" }).click(),
  ])
  await expect(site).toHaveURL(origin + "/model-plaza")
  await site.close()
  await expect(page.getByRole("button", { name: "重新加载密钥" })).toBeEnabled()
})

for (const failure of ["unavailable", "malformed"] as const) {
  test(`offers the key catalog without prices when the plaza is ${failure} and group reads fail`, async ({
    context,
    page,
    extensionDir,
    extensionId,
  }) => {
    const account = await seedPlazaAccount(context, page)
    let plazaReads = 0
    let modelReads = 0
    await context.route(origin + "/**", async (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === catalogPaths.plaza) {
        plazaReads++
        await route.fulfill(
          failure === "malformed"
            ? { json: malformedPlaza }
            : unavailableResponse,
        )
        return
      }
      if (path === catalogPaths.keys) {
        await route.fulfill({
          json: {
            code: 0,
            message: "success",
            data: [
              {
                id: 41,
                user_id: 1,
                key: "sk-fixture-key",
                name: "Recovery key",
                group_id: 1,
                status: 1,
                expired_time: -1,
              },
            ],
          },
        })
        return
      }
      if (path === "/api/v1/groups/available") {
        return route.fulfill({
          json: { code: 503, message: "Groups unavailable" },
        })
      }
      if (path === catalogPaths.models) {
        modelReads++
        await route.fulfill({ json: { data: [{ id: "recovered-model" }] } })
        return
      }
      await route.fulfill({ json: { code: 0, message: "success", data: [] } })
    })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
    )
    await waitForExtensionRoot(page)
    await expect(
      page.getByRole("button", { name: /Recovery key/, pressed: true }),
    ).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-fallback-key-selection-${failure}`,
    })
    const pricingLink = page.getByRole("link", { name: "前往站点查看定价信息" })
    const reason = page.getByText("数据格式不兼容", { exact: true })
    if (failure === "malformed") {
      await expect(reason).toBeVisible()
      await expect(pricingLink).toHaveAttribute("href", origin + "/model-plaza")
      await expect(pricingLink).toHaveAttribute("target", "_blank")
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(pricingLink).toBeVisible()
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(390)
      await captureVisualViews({
        page,
        extensionDir,
        ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
        id: "plaza-malformed-narrow",
      })
    } else {
      await expect(reason).toHaveCount(0)
      await expect(pricingLink).toHaveCount(0)
    }
    const plazaReadsBeforeRecovery = plazaReads
    expect(plazaReadsBeforeRecovery).toBeGreaterThan(0)
    expect(modelReads).toBe(0)
    await page.getByRole("button", { name: "使用所选密钥加载" }).click()
    await expect.poll(() => modelReads).toBeGreaterThan(0)
    await expect(
      page.getByRole("heading", { name: "recovered-model", exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText("密钥回退 · Recovery key", { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText("仅发现与验证 · 无定价", { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Sub2API / Recovery key" }),
    ).toBeVisible()
    await page.setViewportSize({ width: 1280, height: 960 })
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-recovered-runtime-key-source-notice-${failure}`,
    })
    await page
      .getByRole("button", { name: "Sub2API / Recovery key" })
      .scrollIntoViewIfNeeded()
    expect(plazaReads).toBe(plazaReadsBeforeRecovery)
    expect(modelReads).toBeGreaterThan(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-recovered-runtime-key-catalog-${failure}`,
    })
  })
}

test("keeps plaza retry available when automatic key inventory loading fails", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  let keyReads = 0
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === catalogPaths.plaza) {
      await route.fulfill(unavailableResponse)
      return
    }
    if (path === catalogPaths.keys) {
      keyReads++
      await route.fulfill(unavailableResponse)
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.page).getByText(/^加载账号密钥失败/),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "重试模型广场" })).toBeVisible()
  await expect(page.getByRole("button", { name: "重新加载密钥" })).toBeEnabled()
  const manageKeys = page
    .getByTestId(MODEL_LIST_TEST_IDS.page)
    .getByRole("button", { name: "管理账号密钥", exact: true })
    .filter({ hasText: "管理账号密钥" })
  await expect(manageKeys).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "模型广场加载失败" }),
  ).toBeVisible()
  await expect(page.getByText("503", { exact: true })).toBeVisible()
  await expect(
    page.getByTestId(MODEL_LIST_TEST_IDS.page).getByRole("alert").first(),
  ).not.toHaveClass(/bg-destructive-soft/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-failed-key-inventory-retryable",
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-failed-key-inventory-retryable-narrow",
  })
  await page.setViewportSize({ width: 1280, height: 960 })
  const previousKeyReads = keyReads
  await page.getByRole("button", { name: "重新加载密钥" }).click()
  await expect.poll(() => keyReads).toBeGreaterThan(previousKeyReads)
  await manageKeys.click()
  await expect(page).toHaveURL(new RegExp(`accountId=${account.id}#keys$`))
})

test("preserves proof recovery without adding key-catalog actions", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  await seedUserPreferences(await getServiceWorker(context), {
    themeMode: "light",
  })
  const proofResponses: { status: number; reason: string }[] = []
  let runtimeModelReads = 0
  let keyReads = 0
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === catalogPaths.plaza) {
      proofResponses.push({
        status: 401,
        reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
      })
      await route.fulfill({
        status: 401,
        json: {
          code: 401,
          message: "Invalid browser request proof",
          reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
        },
      })
      return
    }
    if (path === catalogPaths.keys) {
      keyReads++
      await route.fulfill({
        json: {
          code: 0,
          message: "success",
          data: [
            {
              id: 41,
              user_id: 1,
              key: "sk-proof-recovery-fixture",
              name: "Proof recovery key",
              status: 1,
              expired_time: -1,
            },
          ],
        },
      })
      return
    }
    if (path === catalogPaths.models) {
      runtimeModelReads++
      await route.fulfill({ json: { data: [{ id: "key-recovery-model" }] } })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)

  const pageContent = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  const proofCard = pageContent.getByRole("alert")
  await expect(proofCard).toContainText(
    "网站会话拒绝了请求签名。请检查网站会话状态；如果问题仍然存在，可以反馈站点兼容问题。",
  )
  await expect(proofCard.getByRole("button", { name: "打开站点" })).toHaveCount(
    0,
  )
  await expect(
    proofCard.getByRole("button", { name: "配置账号登录" }),
  ).toBeVisible()
  await expect(
    proofCard.getByRole("button", { name: "反馈站点兼容问题" }),
  ).toHaveAttribute("data-variant", "link")
  await expect(proofCard.getByRole("button", { name: /密钥管理/ })).toHaveCount(
    0,
  )
  await expect(
    proofCard.getByRole("button", { name: /重新加载密钥/ }),
  ).toHaveCount(0)
  expect(runtimeModelReads).toBe(0)
  await expect(page.getByRole("button", { name: "打开站点" })).toBeVisible()
  await expect(
    proofCard.getByRole("button", { name: "配置账号登录" }),
  ).toBeVisible()
  await expect(
    proofCard.getByRole("button", { name: "反馈站点兼容问题" }),
  ).toBeVisible()
  expect(proofResponses.length).toBeGreaterThan(0)
  expect(
    proofResponses.every(
      ({ status, reason }) =>
        status === 401 && reason === "PANEL_PROOF_INVALID",
    ),
  ).toBe(true)
  const initialRequestCount = proofResponses.length
  const retry = proofCard.getByRole("button", { name: "重新请求" })
  await expect(retry).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-website-proof-rejected",
  })
  await page.setViewportSize({ width: 390, height: 844 })
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390)
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-website-proof-rejected-narrow",
  })
  await page.evaluate(() => document.documentElement.classList.add("dark"))
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-website-proof-rejected-dark",
  })
  await page.evaluate(() => document.documentElement.classList.remove("dark"))
  await page.setViewportSize({ width: 1280, height: 720 })
  await retry.click()
  await expect
    .poll(() => proofResponses.length)
    .toBeGreaterThan(initialRequestCount)
  expect(
    proofResponses.every(
      ({ status, reason }) =>
        status === 401 && reason === "PANEL_PROOF_INVALID",
    ),
  ).toBe(true)
  expect(keyReads).toBe(0)
})

test("retains visible plaza models with proof recovery after refresh is rejected", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  const account = await seedPlazaAccount(context, page)
  let plazaReads = 0
  await context.route(origin + "/**", async (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === catalogPaths.plaza) {
      plazaReads += 1
      if (plazaReads === 1) {
        await route.fulfill({
          json: {
            code: 0,
            message: "success",
            data: {
              groups: [
                {
                  id: 1,
                  name: "Standard",
                  rate_multiplier: 1,
                  models: [{ name: "retained-model" }],
                },
              ],
            },
          },
        })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, 800))
      await route.fulfill({
        status: 401,
        json: {
          code: 401,
          message: "Invalid browser request proof",
          reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
        },
      })
      return
    }
    await route.fulfill({ json: { code: 0, message: "success", data: [] } })
  })
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  await waitForExtensionRoot(page)
  await expect(
    page.getByRole("heading", { name: "retained-model", exact: true }),
  ).toBeVisible()
  await page.getByRole("button", { name: "刷新数据" }).click()
  const pageContent = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  const proofCard = pageContent.getByRole("alert")
  await expect(proofCard).toContainText(
    "网站会话拒绝了请求签名。请检查网站会话状态；如果问题仍然存在，可以反馈站点兼容问题。",
  )
  await expect(
    pageContent.getByRole("heading", { name: "retained-model", exact: true }),
  ).toBeVisible()
  await expect(page.getByRole("button", { name: "打开站点" })).toBeVisible()
  await expect(proofCard).toContainText(
    "仍在显示上次加载的数据，价格和模型信息可能已经过期。",
  )
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-website-proof-rejected-retained-models",
  })
  const retry = proofCard.getByRole("button", { name: "重新请求" })
  await retry.click()
  await expect(retry).toBeDisabled()
  await expect(
    pageContent.getByRole("heading", { name: "retained-model", exact: true }),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
    id: "plaza-website-proof-retained-retrying",
  })
  await expect(
    proofCard.getByRole("button", { name: "重新请求" }),
  ).toBeEnabled()
})

for (const { language, width, label } of [
  { language: "de", width: 1024, label: "de-1024" },
  { language: "ru", width: 800, label: "ru-800" },
]) {
  test(`keeps proof recovery readable at ${label}`, async ({
    context,
    page,
    extensionDir,
    extensionId,
  }) => {
    const account = await seedPlazaAccount(context, page, language)
    await context.route(origin + "/**", async (route) => {
      if (new URL(route.request().url()).pathname === catalogPaths.plaza) {
        await route.fulfill({
          status: 401,
          json: {
            code: 401,
            message: "Invalid browser request proof",
            reason: SUB2API_PANEL_PROOF_REASONS.Invalid,
          },
        })
        return
      }
      await route.fulfill({ json: { code: 0, message: "success", data: [] } })
    })
    await page.setViewportSize({ width, height: 900 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
    )
    await waitForExtensionRoot(page)
    const proofDescription =
      language === "de"
        ? "Die Website-Sitzung hat die Anfragesignatur abgelehnt. Überprüfe den Sitzungsstatus."
        : "Сеанс сайта отклонил подпись запроса. Проверьте состояние сеанса сайта."
    const proofCard = page
      .getByRole("alert")
      .filter({ hasText: proofDescription })
    await expect(proofCard).toContainText(proofDescription)
    const proofActions =
      language === "de"
        ? [
            "Kontoanmeldung konfigurieren",
            "Anfrage erneut versuchen",
            "Kompatibilitätsproblem melden",
          ]
        : [
            "Настроить вход в учётную запись",
            "Повторить запрос",
            "Сообщить о проблеме совместимости",
          ]
    for (const action of proofActions) {
      await expect(
        proofCard.getByRole("button", { name: action }),
      ).toBeVisible()
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width)
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByTestId(MODEL_LIST_TEST_IDS.page),
      id: `plaza-website-proof-${label}`,
    })
  })
}

test("keeps pricing field drift visible across filters and distinguishes cache reads", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const account = await seedPlazaAccount(context, page, "en")
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(
    (key) => localStorage.setItem(key, "true"),
    DEV_UNLOCK_KEY,
  )
  let reads = 0
  const warnings: string[] = []
  page.on("console", (msg) => {
    if (msg.text().startsWith("[pricing-audit]")) warnings.push(msg.text())
  })
  await context.route(origin + "/**", (route) => {
    const plaza = new URL(route.request().url()).pathname === catalogPaths.plaza
    if (plaza) reads++
    return route.fulfill({
      json: {
        code: 0,
        message: "success",
        data: plaza
          ? {
              groups: [
                {
                  id: 1,
                  name: "standard",
                  rate_multiplier: 1,
                  models: [
                    {
                      name: "audit-model",
                      pricing: {
                        billing_mode: "token",
                        input_price: 0.000002,
                        output_price: 0.000005,
                        cache_write_12h_price: 1,
                        cache_write_24h_price: 0,
                      },
                    },
                  ],
                },
              ],
            }
          : [],
      },
    })
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  const heading = page.getByRole("heading", { name: "audit-model" })
  await expect(heading).toBeVisible()
  const audit = page.getByRole("region", { name: "Pricing fields" })
  const summary = audit.getByRole("button", { name: /Pricing fields/ })
  await expect(summary).toContainText("1 unmapped", { timeout: 4000 })
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    id: "audit-live",
  })
  await expect(summary).toBeInViewport({ ratio: 1 })
  expect(warnings.join("")).toContain("cache_write_24h_price")
  expect(warnings.join("")).not.toContain("audit-model")
  await summary.click()
  await expect(
    page.getByText(/groups\[\]\.models\[\]\.pricing\.cache_write_24h_price/),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    id: "audit-live-open",
  })
  await captureVisualViews({
    page,
    extensionDir,
    ready: audit,
    id: "audit-live",
    views: [
      { id: "dark", width: 1280, height: 850, theme: "dark" },
      { id: "mobile", width: 390, height: 844, theme: "dark" },
    ],
    beforeCapture: () =>
      audit.evaluate((panel) => panel.scrollIntoView({ block: "center" })),
  })
  await page
    .getByRole("textbox", { name: "Search Models", exact: true })
    .fill("no-results")
  await expect(heading).toHaveCount(0)
  await expect(summary).toContainText("1 unmapped")
  await page.reload()
  await expect(heading).toBeVisible()
  await expect(summary).toContainText("cache-only")
  expect(reads).toBe(1)
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    id: "audit-cache",
  })
})

test("shows invalid pricing and failed scans before opening the audit", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const account = await seedPlazaAccount(context, page, "en")
  await page.setViewportSize({ width: 1280, height: 850 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.addInitScript(
    (key) => localStorage.setItem(key, "true"),
    DEV_UNLOCK_KEY,
  )
  // One unparseable model makes this a failed scan. The preceding
  // invalid price still needs to surface in the same response.
  await context.route(origin + "/**", (route) =>
    route.fulfill({
      json: {
        code: 0,
        message: "success",
        data:
          new URL(route.request().url()).pathname === catalogPaths.plaza
            ? {
                groups: [
                  {
                    id: 1,
                    name: "standard",
                    models: [
                      {
                        name: "bad-rate",
                        pricing: { billing_mode: "token", input_price: -1 },
                      },
                      null,
                    ],
                  },
                ],
              }
            : [],
      },
    }),
  )
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}?accountId=${account.id}#models`,
  )
  const audit = page.getByRole("region", { name: "Pricing fields" })
  const toggle = audit.getByRole("button", { name: /Pricing fields/ })
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(toggle).toContainText(/invalid-value × [1-9]/)
  await expect(toggle).toContainText(/failed × [1-9]/)
  await expect(
    page.getByText("Loading model data...", { exact: true }),
  ).toBeHidden({ timeout: 15000 })
  await captureVisualViews({
    page,
    extensionDir,
    ready: toggle,
    id: "audit-error",
  })
  await toggle.click()
  await expect(
    audit.getByText("groups[].models[].pricing.input_price"),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: audit,
    id: "audit-error",
    views: [{ id: "mobile", width: 390, height: 844, theme: "dark" }],
    beforeCapture: () =>
      audit.evaluate((panel) => panel.scrollIntoView({ block: "center" })),
  })
})
