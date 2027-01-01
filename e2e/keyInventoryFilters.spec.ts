import type { Page, TestInfo } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as ids } from "~/features/KeyManagement/testIds"
import { MIDCODE_WEB_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"

const accounts = {
  two: createStoredAccount({ id: "two", site_name: "New API" }),
  mixed: createStoredAccount({
    id: "mixed",
    site_type: SITE_TYPES.MIDCODE,
    site_url: MIDCODE_WEB_ORIGIN,
    site_name: "MidCode",
    account_info: { access_token: "a".repeat(64) },
  }),
  service: createStoredAccount({
    id: "service",
    site_type: SITE_TYPES.SHAREDCHAT,
    site_url: "https://new.sharedchat.cc",
    site_name: "SharedChat",
    authType: AuthTypeEnum.Cookie,
    account_info: { id: "fixture-user", access_token: "fixture-session" },
  }),
}

const baseline = process.env.KEY_FILTER_BASELINE === "1"

test.use({ isolatedProfile: true })

test.beforeEach(async ({ context, page }) => {
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "zh-CN")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedStoredAccounts(worker, Object.values(accounts))
  await seedUserPreferences(worker, { autoRefresh: false, themeMode: "light" })
  await stubNewApiSiteRoutes(context, {
    initialTokens: [
      createStubApiToken({ id: 1, name: "Alpha", key: "sk-fixture-alpha" }),
      createStubApiToken({ id: 2, name: "Beta", key: "sk-fixture-beta" }),
    ],
  })
  await context.route(MIDCODE_WEB_ORIGIN + "/api/user/profile", (route) =>
    route.fulfill({ json: { id: 1, username: "e2e-user" } }),
  )
  await context.route(MIDCODE_WEB_ORIGIN + "/api/user/apikeys", (route) =>
    route.fulfill({
      json: {
        api_keys: [
          "Alpha One",
          "Alpha Two",
          "Beta",
          "Alpha Paused",
          "Restricted",
        ].map((name, i) => ({
          id: i + 1,
          name,
          key_prefix: "sk-example",
          viewable: i !== 4,
          raw_key: i !== 4 ? "sk-example-" + (i + 1) : "",
          is_active: i < 3,
        })),
      },
    }),
  )
  await context.route("https://new.sharedchat.cc/**", (route) => {
    const path = new URL(route.request().url()).pathname
    if (path === "/frontend-api/vibe-code/quota") {
      return route.fulfill({
        json: {
          code: 1,
          msg: "ok",
          data: {
            codex: {
              isAuth: true,
              apiKey: "sk-example-codex",
              subscriptions: { remainingAmount: 12.5 },
            },
          },
        },
      })
    }
    if (path === "/codex/v1/models")
      return route.fulfill({ json: { object: "list", data: [] } })
    return route.fulfill({ status: 404 })
  })
})

async function openKeys(page: Page, extensionId: string, accountId: string) {
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#keys?accountId=${accountId}`,
  )
  await expectPermissionOnboardingHidden(page)
}

async function capture(page: Page, testInfo: TestInfo, id: string) {
  await page.evaluate(async () => {
    await document.fonts.ready
    window.scrollTo(0, 0)
  })
  await page.screenshot({
    path: testInfo.outputPath(id + ".png"),
    animations: "disabled",
  })
}

const search = (page: Page) =>
  page.getByPlaceholder("搜索名称、完整密钥或密钥片段…")
const nativeRows = (page: Page) => page.getByTestId(ids.nativeKeyRow)
const row = (page: Page, title: string) =>
  nativeRows(page).filter({ has: page.getByText(title, { exact: true }) })
const selectAll = (page: Page, count: number, mixed = false) =>
  page.getByRole("checkbox", {
    name: baseline
      ? `已选 0/${count} 个可批量操作的密钥`
      : mixed
        ? `全选当前可批量操作结果 (${count})`
        : `全选当前结果 (${count})`,
  })
const status = (page: Page, label: string, count: number) =>
  page.getByRole("button", { name: new RegExp(`^${label}\\s*${count}$`) })
const dock = (page: Page, count: number) =>
  page.getByRole("group", { name: `已选择 ${count} 个密钥` })

async function chooseStatus(page: Page, label: string, count: number) {
  if (baseline) {
    await page.getByTestId(ids.nativeStatusFilter).click()
    await page.getByRole("option", { name: label, exact: true }).click()
  } else {
    await status(page, label, count).click()
  }
}

test("shows counts and an action above two keys at desktop and 390px", async ({
  page,
  extensionId,
}, testInfo) => {
  await openKeys(page, extensionId, accounts.two.id)
  await expect(nativeRows(page)).toHaveCount(2)
  await capture(page, testInfo, "two-desktop")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, testInfo, "two-narrow")
  if (baseline) return
  await expect(status(page, "全部", 2)).toHaveAttribute("aria-pressed", "true")
  await expect(status(page, "已启用", 2)).toBeVisible()
  await expect(status(page, "已停用", 0)).toBeVisible()
  await expect(status(page, "已过期", 0)).toBeVisible()
  await expect(status(page, "未知", 0)).toBeVisible()
  await expect(selectAll(page, 2)).not.toBeChecked()
  const enabled = await status(page, "已启用", 2).boundingBox()
  const unknown = await status(page, "未知", 0).boundingBox()
  expect(unknown!.y).toBeGreaterThan(enabled!.y)
  expect(unknown!.x + unknown!.width).toBeLessThanOrEqual(390)
})

test("selects only eligible keys and retains selection across status and search", async ({
  page,
  extensionId,
}, testInfo) => {
  await openKeys(page, extensionId, accounts.mixed.id)
  await expect(nativeRows(page)).toHaveCount(5)
  await expect(row(page, "Restricted").getByRole("checkbox")).toBeDisabled()
  await capture(page, testInfo, "five-mixed")
  if (!baseline) {
    await expect(status(page, "全部", 5)).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await expect(status(page, "已启用", 3)).toBeVisible()
    await expect(status(page, "已停用", 2)).toBeVisible()
    await selectAll(page, 4, true).click()
    await expect(dock(page, 4)).toBeVisible()
    await expect(
      row(page, "Restricted").getByRole("checkbox"),
    ).not.toBeChecked()
    await selectAll(page, 4, true).click()
  }
  await row(page, "Alpha One").getByRole("checkbox").check()
  await chooseStatus(page, "已停用", 2)
  await expect(nativeRows(page)).toHaveCount(2)
  await expect(dock(page, 1)).toBeVisible()
  await capture(page, testInfo, "cross-filter")
  if (!baseline) {
    await expect(dock(page, 1)).toContainText(
      "其中 1 个已选密钥不在当前筛选内，仍会包含在批量操作中",
    )
  }
  await search(page).fill("Alpha")
  await expect(nativeRows(page)).toHaveCount(1)
  await expect(row(page, "Alpha Paused")).toBeVisible()
  await capture(page, testInfo, "cross-filter-search")
  if (!baseline) {
    await expect(status(page, "全部", 3)).toBeVisible()
    await expect(status(page, "已启用", 2)).toBeVisible()
    await expect(status(page, "已停用", 1)).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    await expect(page.getByText("共 5 个密钥", { exact: true })).toBeVisible()
  }
  await search(page).fill("No such key")
  await expect(
    page.getByText("没有找到匹配的密钥", { exact: true }),
  ).toBeVisible()
  await capture(page, testInfo, "cross-filter-empty")
  if (baseline) {
    await expect(dock(page, 1)).toBeHidden()
    return
  }
  await expect(dock(page, 1)).toBeVisible()
  await expect(selectAll(page, 0)).toHaveCount(0)
  await page.getByRole("button", { name: "清除筛选", exact: true }).click()
  await expect(nativeRows(page)).toHaveCount(5)
  await expect(row(page, "Alpha One").getByRole("checkbox")).toBeChecked()
  await expect(selectAll(page, 4, true)).toHaveAttribute(
    "aria-checked",
    "mixed",
  )

  // Reach the same state by entering the search before changing status.
  await search(page).fill("Alpha")
  await chooseStatus(page, "已停用", 1)
  await expect(nativeRows(page)).toHaveCount(1)
  await expect(row(page, "Alpha Paused")).toBeVisible()
  await expect(status(page, "全部", 3)).toBeVisible()
  await expect(status(page, "已启用", 2)).toBeVisible()
  await expect(status(page, "已停用", 1)).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await expect(dock(page, 1)).toContainText(
    "其中 1 个已选密钥不在当前筛选内，仍会包含在批量操作中",
  )
  await capture(page, testInfo, "search-then-filter")
  await selectAll(page, 1).check()
  await expect(dock(page, 2)).toBeVisible()
  await selectAll(page, 1).uncheck()
  await expect(dock(page, 1)).toBeVisible()
  await dock(page, 1).getByRole("button", { name: "清空选择" }).click()
  await expect(dock(page, 1)).toBeHidden()
})

test("falls back to search and a result count for a service credential", async ({
  page,
  extensionId,
}, testInfo) => {
  await openKeys(page, extensionId, accounts.service.id)
  await expect(page.getByTestId(ids.serviceCredentialCard)).toBeVisible()
  await capture(page, testInfo, "service")
  if (baseline) return
  await expect(status(page, "全部", 1)).toHaveCount(0)
  await expect(page.getByText("总计 1 个密钥", { exact: true })).toBeVisible()
  await expect(selectAll(page, 1)).toBeVisible()
  await search(page).fill("No such key")
  await expect(
    page.getByText("显示 0 个 / 共 1 个密钥", { exact: true }),
  ).toBeVisible()
})
