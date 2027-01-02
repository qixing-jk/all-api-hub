import type { Page } from "@playwright/test"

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
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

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
  openRouter: createStoredAccount({
    id: "openrouter",
    site_type: SITE_TYPES.OPENROUTER,
    site_url: "https://openrouter.ai",
    site_name: "OpenRouter",
    authType: AuthTypeEnum.AccessToken,
    account_info: { access_token: "sk-or-management-example" },
  }),
}

const baseline = process.env.KEY_FILTER_BASELINE === "1"

test.use({ isolatedProfile: true })

test.beforeEach(async ({ context, page }) => {
  await stubLlmMetadataIndex(context)
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "zh-CN")
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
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

async function capture(page: Page, extensionDir: string, id: string) {
  await captureVisualViews({
    page,
    ready: page.locator("body"),
    id,
    extensionDir,
    assertView: async () => {
      await page.evaluate(() => window.scrollTo(0, 0))
    },
  })
}

const search = (page: Page) =>
  page.getByPlaceholder(
    /搜索名称、完整密钥或密钥片段…|Search names, full keys, or key fragments…/,
  )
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
  extensionDir,
}) => {
  await openKeys(page, extensionId, accounts.two.id)
  await expect(nativeRows(page)).toHaveCount(2)
  await capture(page, extensionDir, "two-desktop")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "two-narrow")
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
  extensionDir,
}) => {
  await openKeys(page, extensionId, accounts.mixed.id)
  await expect(nativeRows(page)).toHaveCount(5)
  await expect(row(page, "Restricted").getByRole("checkbox")).toBeDisabled()
  await capture(page, extensionDir, "five-mixed")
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
  await capture(page, extensionDir, "current-results-selected-1440")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "current-results-selected-390")
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(
    page.getByText("当前结果已选 1 个", { exact: true }),
  ).toBeVisible()
  const currentResultsCount = page.getByText("当前结果已选 1 个", {
    exact: true,
  })
  await expect(currentResultsCount).toHaveAttribute("role", "status")
  const eligibilityHelp = page.getByRole("button", { name: "批量选择说明" })
  expect((await eligibilityHelp.boundingBox())!.x).toBeLessThan(
    (await currentResultsCount.boundingBox())!.x,
  )
  await chooseStatus(page, "已停用", 2)
  await expect(nativeRows(page)).toHaveCount(2)
  await expect(dock(page, 1)).toBeVisible()
  await capture(page, extensionDir, "cross-filter")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "cross-filter-390")
  await page.setViewportSize({ width: 1440, height: 900 })
  if (!baseline) {
    await expect(dock(page, 1)).toContainText(
      "其中 1 个已选密钥不在当前筛选内，仍会包含在批量操作中",
    )
  }
  await search(page).fill("Alpha")
  await expect(nativeRows(page)).toHaveCount(1)
  await expect(row(page, "Alpha Paused")).toBeVisible()
  await capture(page, extensionDir, "cross-filter-search")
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
  await capture(page, extensionDir, "cross-filter-empty")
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
  await expect(page.locator('[data-slot="selection-dock-hint"]')).toHaveCount(0)
  await expect(
    page.getByText("当前结果已选 1 个", { exact: true }),
  ).toBeVisible()
  await capture(page, extensionDir, "cleared-filters-selection-restored")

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
  await capture(page, extensionDir, "search-then-filter")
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
  extensionDir,
}) => {
  await openKeys(page, extensionId, accounts.service.id)
  await expect(page.getByTestId(ids.serviceCredentialCard)).toBeVisible()
  await capture(page, extensionDir, "service")
  if (baseline) return
  await expect(status(page, "全部", 1)).toHaveCount(0)
  await expect(
    page.getByText("共 1 个密钥 · 启用 1 个", { exact: true }),
  ).toBeVisible()
  await expect(selectAll(page, 1)).toBeVisible()
  await search(page).fill("No such key")
  await expect(
    page.getByText("显示 0 个 / 共 1 个密钥 · 启用 1 个", { exact: true }),
  ).toBeVisible()
})

test("localizes selected-result counts and keeps the cross-filter hint readable at 390px", async ({
  page,
  extensionId,
  extensionDir,
}) => {
  await forceExtensionLanguage(page, "en")
  await openKeys(page, extensionId, accounts.mixed.id)
  await expect(nativeRows(page)).toHaveCount(5)
  await row(page, "Alpha One").getByRole("checkbox").check()
  await capture(page, extensionDir, "current-results-english-1440")
  const selectionLabel = page
    .getByRole("checkbox", {
      name: "Select all current results eligible for batch actions (4)",
    })
    .locator("..")
  const explanation = page.getByRole("button", {
    name: "About batch selection",
  })
  const selectedCount = page.getByText(
    "1 key selected in the current results",
    { exact: true },
  )
  await expect(selectedCount).toHaveAttribute("role", "status")
  const wideExplanationBounds = (await explanation.boundingBox())!
  const wideSelectedCountBounds = (await selectedCount.boundingBox())!
  const labelTextRight = await selectionLabel.evaluate((node) => {
    const range = document.createRange()
    range.selectNodeContents(node)
    return Math.max(
      ...Array.from(range.getClientRects(), (bounds) => bounds.right),
    )
  })
  expect(wideExplanationBounds.x - labelTextRight).toBeLessThanOrEqual(20)
  expect(wideExplanationBounds.x).toBeLessThan(wideSelectedCountBounds.x)
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "current-results-english-390")
  const labelBounds = (await selectionLabel.boundingBox())!
  const narrowExplanationBounds = (await explanation.boundingBox())!
  expect(narrowExplanationBounds.y).toBeLessThanOrEqual(labelBounds.y + 4)
  const narrowSelectedCount = page.getByText(
    "1 key selected in the current results",
    { exact: true },
  )
  const narrowCountBounds = (await narrowSelectedCount.boundingBox())!
  expect(narrowCountBounds.y).toBeGreaterThanOrEqual(
    labelBounds.y + labelBounds.height,
  )
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(
    page.getByText("1 key selected in the current results", { exact: true }),
  ).toBeVisible()
  await page
    .getByRole("checkbox", {
      name: "Select all current results eligible for batch actions (4)",
    })
    .check()
  await expect(
    page.getByText("4 keys selected in the current results", { exact: true }),
  ).toHaveAttribute("role", "status")
  await search(page).fill("Alpha")
  await chooseStatus(page, "Disabled", 1)
  await expect(nativeRows(page)).toHaveCount(1)
  const hint = page.locator('[data-slot="selection-dock-hint"]')
  await capture(page, extensionDir, "cross-filter-english-1440")
  await expect(hint).toHaveClass(/bg-warning-soft/)
  await expect(hint).toHaveClass(/border-warning-border/)
  await page.setViewportSize({ width: 390, height: 900 })
  await expect(hint).toBeVisible()
  await capture(page, extensionDir, "cross-filter-english-390")
  await expect(hint).toHaveAttribute("role", "status")
  const hintLayout = await hint.evaluate((node) => {
    const bounds = node.getBoundingClientRect()
    const style = getComputedStyle(node)
    return {
      left: bounds.left,
      right: bounds.right,
      width: bounds.width,
      maxWidth: style.maxWidth,
      dockWidth: node.parentElement?.getBoundingClientRect().width ?? 0,
    }
  })
  expect(hintLayout.left).toBeGreaterThanOrEqual(0)
  expect(hintLayout.right).toBeLessThanOrEqual(390)
  expect(hintLayout.width).toBeLessThanOrEqual(390)
  expect(hintLayout.width).toBeGreaterThan(hintLayout.dockWidth)
})

test("does not call an in-flight service credential inventory empty", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  let finishRequest!: () => void
  const requestGate = new Promise<void>((resolve) => {
    finishRequest = resolve
  })
  await context.route(
    "https://new.sharedchat.cc/frontend-api/vibe-code/quota",
    async (route) => {
      await requestGate
      await route.fulfill({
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
    },
  )
  try {
    await openKeys(page, extensionId, accounts.service.id)
    await expect(page.locator("[data-options-page-pending]")).toBeVisible()
    await capture(page, extensionDir, "service-loading")
    await expect(page.getByText("共 0 个密钥", { exact: false })).toHaveCount(0)
  } finally {
    finishRequest()
  }
  await expect(
    page.getByText("共 1 个密钥 · 启用 1 个", { exact: true }),
  ).toBeVisible()
})

test("keeps a failed service credential inventory count unknown", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await context.route(
    "https://new.sharedchat.cc/frontend-api/vibe-code/quota",
    (route) => route.fulfill({ json: { code: 0, msg: "fixture failure" } }),
  )
  await openKeys(page, extensionId, accounts.service.id)
  await expect(
    page.getByRole("button", { name: "刷新密钥列表", exact: true }),
  ).toBeVisible()
  await capture(page, extensionDir, "service-failed")
  await expect(page.getByText("共 0 个密钥", { exact: false })).toHaveCount(0)
  await search(page).fill("Alpha")
  await expect(page.getByText("显示 0 个", { exact: true })).toBeVisible()
  await expect(
    page.getByText("显示 0 个 / 共 0 个密钥", { exact: true }),
  ).toHaveCount(0)
  await capture(page, extensionDir, "service-failed-search")
})

test("does not show a complete native inventory count when loading fails during search", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await context.route(MIDCODE_WEB_ORIGIN + "/api/user/apikeys", (route) =>
    route.fulfill({ json: { api_keys: "invalid fixture response" } }),
  )
  await openKeys(page, extensionId, accounts.mixed.id)
  await expect(
    page.getByText("暂时无法加载密钥", { exact: true }),
  ).toBeVisible()
  await search(page).fill("Alpha")
  await capture(page, extensionDir, "native-failed-search")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "native-failed-search-390")
  await expect(page.getByText("共 0 个密钥", { exact: true })).toHaveCount(0)
  const statusChips = page.getByTestId("key-management-status-chips")
  for (const label of ["全部", "已启用", "已停用", "已过期", "未知"]) {
    const chip = statusChips.getByRole("button", { name: label, exact: true })
    await expect(chip).toHaveAttribute("aria-label", label)
    await expect(chip).toHaveText(label)
  }
})

test("does not show complete status counts after a partial native workspace inventory", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  const defaultWorkspace = {
    id: "workspace-default",
    default_guardrail_id: "guardrail-default",
    name: "Default workspace",
    slug: "default",
    description: null,
    default_text_model: null,
    default_image_model: null,
    default_provider_sort: null,
    is_observability_io_logging_enabled: false,
    is_observability_broadcast_enabled: false,
    is_data_discount_logging_enabled: false,
    io_logging_sampling_rate: 0,
    io_logging_api_key_ids: null,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: null,
    created_by: null,
    include_byok_in_budgets: false,
  }
  await context.route("https://openrouter.ai/api/v1/**", async (route) => {
    const { pathname } = new URL(route.request().url())
    if (pathname === "/api/v1/workspaces/default") {
      await route.fulfill({ json: { data: defaultWorkspace } })
      return
    }
    if (pathname === "/api/v1/workspaces") {
      await route.fulfill({
        json: { data: [], total_count: "unavailable" },
      })
      return
    }
    if (pathname === "/api/v1/keys") {
      await route.fulfill({ json: { data: [], total_count: 0 } })
      return
    }
    await route.fulfill({
      status: 404,
      json: { error: { code: "unexpected_fixture_request" } },
    })
  })

  await openKeys(page, extensionId, accounts.openRouter.id)
  await expect(
    page.getByText("部分工作区未能加载。", { exact: true }),
  ).toBeVisible()
  await search(page).fill("Alpha")
  await page.setViewportSize({ width: 390, height: 900 })
  await capture(page, extensionDir, "native-partial-search-390")
  await expect(page.getByText("显示 0 个", { exact: true })).toHaveCount(0)
  await expect(page.getByText("共 0 个密钥", { exact: true })).toHaveCount(0)

  const statusChips = page.getByTestId("key-management-status-chips")
  for (const label of ["全部", "已启用", "已停用", "已过期", "未知"]) {
    const chip = statusChips.getByRole("button", { name: label, exact: true })
    await expect(chip).toBeEnabled()
    await expect(chip).toHaveAttribute("aria-label", label)
    await expect(chip).toHaveText(label)
  }
})
