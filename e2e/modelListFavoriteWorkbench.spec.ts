import type { Locator } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import {
  MODEL_LIST_WORKBENCH_STORAGE_KEY,
  STORAGE_LOCKS,
} from "~/services/core/storageKeys"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { seedFavorites } from "~~/e2e/fixtures/modelListFavorites"
import {
  forceExtensionLanguage,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.beforeEach(async ({ context }) => {
  await stubLlmMetadataIndex(context)
})

for (const language of ["en", "zh-CN"] as const) {
  test(`compares saved offers while switching favorites in ${language}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const favorites = [
      "GPT-4o",
      "Claude Sonnet",
      "Gemini Flash",
      "DeepSeek V3",
      "Qwen Plus",
    ].map((name) => ({ id: name.toLowerCase().replaceAll(" ", "-"), name }))
    await seedFavorites(await getServiceWorker(context), {
      favorites,
      snapshots: [
        {
          modelId: "gpt-4o",
          capturedAt: 1_799_999_000_000,
          sources: ["Northstar", "Meridian", "Harbor"].map((name, index) => ({
            name,
            id: `account:${name}:`,
            group: index === 0 ? "standard" : "default",
            price: {
              amount: [0.4, 0.6, 0.65][index]!,
              currency: "USD",
              unit: "per-million",
            },
            stale: false,
          })),
        },
      ],
    })
    await forceExtensionLanguage(page, language)
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
    )
    await waitForExtensionRoot(page)
    const name = /Favorite models|我的收藏/
    await page.getByRole("button", { name }).click()
    const workbench = page.getByRole("region", { name })
    const offers = workbench.getByRole("region", { name: /Offers|报价来源/ })
    await expect(offers).toContainText("USD 0.6000")
    await captureVisualViews({
      page,
      extensionDir,
      ready: offers,
      captureTarget: workbench,
      id: `favorite-comparison-${language}`,
      views: [
        { id: "desktop", width: 1280, height: 900, theme: "light" },
        { id: "desktop-dark", width: 1366, height: 768, theme: "dark" },
        { id: "narrow", width: 390, height: 1050, theme: "dark" },
      ],
      assertView: async () => {
        const current = workbench
          .getByRole("navigation")
          .getByRole("button")
          .first()
        await expect(current).toHaveAttribute("aria-current", "true")
        await expect(current).toHaveCSS("border-inline-start-width", "1px")
        await expect(current).toHaveCSS("border-bottom-width", "1px")
        await expect(current).not.toHaveCSS("border-radius", "0px")
        const heading = offers.getByRole("heading")
        const stamp = offers.getByText(/Local snapshot ·|本地快照 ·/)
        await expect(stamp).toContainText(
          language === "en" ? "Change: Updated" : "较上次：已更新",
        )
        const [left, right, section] = await Promise.all([
          heading.boundingBox(),
          stamp.boundingBox(),
          offers.boundingBox(),
        ])
        expect(Math.abs(left!.y - right!.y)).toBeLessThan(6)
        expect(right!.x).toBeGreaterThan(left!.x + left!.width)
        expect(right!.x + right!.width).toBeCloseTo(
          section!.x + section!.width,
          0,
        )
        expect(
          await workbench.evaluate((el) => el.scrollWidth <= el.clientWidth),
        ).toBe(true)
      },
    })
    const navigation = workbench.getByRole("navigation")
    const choices = navigation.getByRole("button")
    const filter = navigation.getByRole("searchbox")
    await choices.first().focus()
    await page.keyboard.press("Shift+Tab")
    await expect(filter).toBeFocused()
    await captureVisualViews({
      page,
      extensionDir,
      ready: filter,
      captureTarget: workbench,
      id: `favorite-filter-focus-${language}`,
    })
    await page.setViewportSize({ width: 390, height: 1050 })
    const label = offers.getByText(
      language === "en" ? "+50% vs. lowest price" : "相对最低价 +50%",
    )
    await expect(label).toBeVisible()
    const price = offers.getByText(/USD 0\.6000/)
    const amountBounds = await price.boundingBox()
    const labelBounds = await label.boundingBox()
    expect(labelBounds!.width).toBeGreaterThan(60)
    expect(labelBounds!.x).toBeCloseTo(amountBounds!.x)
    expect(
      labelBounds!.y - amountBounds!.y - amountBounds!.height,
    ).toBeLessThan(8)
    await expect(filter).toHaveCSS("box-shadow", /3px/)
    await expect(choices.nth(2)).toBeInViewport({ ratio: 0.1 })
    const refresh = workbench.getByRole("button", {
      name: /Refresh prices|重新比价/,
    })
    const testModel = workbench.getByRole("button", {
      name: /Test model|测试此模型/,
    })
    await expect(refresh).toHaveCount(0)
    await expect(testModel).toHaveCount(0)
    const titles = await navigation
      .getByText(/^(GPT-4o|Claude Sonnet)$/)
      .evaluateAll((items) => items.map((el) => el.getBoundingClientRect().top))
    expect(titles[0]).toBe(titles[1])
    await page.keyboard.press("Tab")
    await expect(choices.first()).toBeFocused()
    await workbench.getByRole("button", { name: /Claude Sonnet/ }).click()
    await expect(offers).not.toContainText("+50%")
  })
}

test("shows a retry action when favorite storage cannot be read", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const worker = await getServiceWorker(context)
  await setPlasmoStorageValue(
    worker,
    MODEL_LIST_WORKBENCH_STORAGE_KEY,
    { schemaVersion: 999 },
    { lock: STORAGE_LOCKS.MODEL_LIST_WORKBENCH },
  )
  await forceExtensionLanguage(page, "en")
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: /Favorite models/ }).click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  const retry = workbench.getByRole("alert").getByRole("button")
  await expect(retry).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: retry,
    captureTarget: workbench,
    id: "favorite-storage-failure",
  })
  await expect(retry).toHaveAttribute("data-variant", "outline")
})

test("renders the saved favorite snapshot in the workbench while offline", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedFavorites(serviceWorker, {
    favorites: [{ id: "gpt-4o", name: "gpt-4o", vendor: "OpenAI" }],
    snapshots: [
      {
        modelId: "gpt-4o",
        capturedAt: 1_799_999_000_000,
        lowestPrice: {
          amount: 0.38,
          currency: "USD",
          unit: "per-million",
        },
        sources: [
          {
            id: "account:model-list-e2e:default",
            name: "Saved Catalog",
            price: {
              amount: 0.38,
              currency: "USD",
              unit: "per-million",
            },
            stale: true,
          },
        ],
        testSummary: "Passed",
      },
    ],
  })

  await forceExtensionLanguage(page, "en")
  await context.setOffline(true)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)

  await page.getByRole("button", { name: /Favorite models/ }).click()

  await expect(
    page.getByRole("heading", { name: "GPT-4o", exact: true }),
  ).toBeVisible()
  await expect(page.getByText("Saved Catalog")).toBeVisible()
  await expect(
    page.getByText("Comparable sources").locator(".."),
  ).toContainText("0")
  await expect(
    page.getByText("Last saved minimum", { exact: true }).locator(".."),
  ).toContainText("USD 0.3800 / million tokens")
  await expect(page.getByRole("region", { name: "Offers" })).toContainText(
    "Not updated",
  )
  await expect(page.getByText(/per-million/)).toHaveCount(0)
  await expect(page.getByText("Passed", { exact: true })).toBeVisible()
  await expect(page.getByText("Offline · local data")).toBeVisible()
  // A saved quote alone does not supply an account to reload.
  await expect(page.getByRole("button", { name: "Retry online" })).toHaveCount(
    0,
  )
  await expect(
    page.getByRole("button", { name: /Refresh prices|Test model/ }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.getByRole("heading", { name: "GPT-4o" }),
    captureTarget: page.getByRole("region", { name: "Favorite models" }),
    id: "favorite-workbench-offline-snapshot",
    extensionDir,
  })
})

test("keeps a named legacy favorite visible offline without a snapshot", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedFavorites(serviceWorker, {
    favorites: [{ id: "gpt-4o", name: "gpt-4o", vendor: "OpenAI" }],
    snapshots: [],
  })

  await forceExtensionLanguage(page, "en")
  await context.setOffline(true)
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: /Favorite models/ }).click()

  await expect(
    page.getByRole("heading", { name: "GPT-4o", exact: true }),
  ).toBeVisible()
  await expect(page.getByText("No local snapshot")).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Catalog", exact: true }),
  ).toHaveCount(1)
  await expect(
    page.getByRole("button", { name: /Refresh prices|Test model/ }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.getByRole("heading", { name: "GPT-4o" }),
    captureTarget: page.getByRole("region", { name: "Favorite models" }),
    id: "favorite-workbench-offline-no-snapshot",
    extensionDir,
  })
})

test("keeps test-only history readable without reporting a price capture", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const serviceWorker = await getServiceWorker(context)
  await seedFavorites(serviceWorker, {
    favorites: [{ id: "gpt-4o", name: "GPT-4o", vendor: "OpenAI" }],
    snapshots: [
      {
        modelId: "gpt-4o",
        sources: [],
        testSummary: "1 passed",
        testCapturedAt: 200,
      },
    ],
  })

  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: /Favorite models/ }).click()
  const workbench = page.getByRole("region", { name: "Favorite models" })
  await expect(workbench.getByText("No model sources yet")).toBeVisible()
  await expect(
    workbench.getByRole("button", { name: /Refresh prices|Test model/ }),
  ).toHaveCount(0)
  await expect(workbench.getByText("Change: First record")).toHaveCount(0)
  await expect(workbench.getByText("1 passed", { exact: true })).toBeVisible()
  await expect(
    workbench.getByText(/Change: Updated|Local snapshot ·|Invalid Date/),
  ).toHaveCount(0)
  await expect(workbench.getByText("Latest test").locator("..")).toContainText(
    /\d{2}:\d{2}/,
  )
  await captureVisualViews({
    page,
    ready: workbench.getByRole("region", { name: "Offers" }),
    captureTarget: workbench,
    id: "favorite-workbench-test-only-online",
    extensionDir,
  })

  await expect(
    workbench.getByRole("button", { name: "Account Management" }),
  ).toBeEnabled()
  await expect(
    workbench.getByRole("button", { name: "API credential library" }),
  ).toBeEnabled()
  await context.setOffline(true)
  await expect(workbench.getByText("Offline · local data")).toBeVisible()
  await expect(workbench.getByText("No local snapshot")).toBeVisible()
  await expect(
    workbench.getByText(/Change: Updated|Local snapshot ·|Invalid Date/),
  ).toHaveCount(0)
  await expect(workbench.getByText("1 passed")).toBeVisible()
  await expect(
    workbench.getByText("Changes are not calculated offline."),
  ).toHaveCount(0)
  await expect(
    workbench.getByRole("button", { name: /Refresh prices|Test model/ }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: workbench.getByRole("region", { name: "Offers" }),
    captureTarget: workbench,
    id: "favorite-workbench-test-only-offline",
    extensionDir,
  })
  const saved = await serviceWorker.evaluate(async (key) => {
    const stored = await chrome.storage.local.get(key)
    return JSON.parse(stored[key])
  }, MODEL_LIST_WORKBENCH_STORAGE_KEY)
  expect(saved.snapshots).toEqual([
    {
      modelId: "gpt-4o",
      sources: [],
      testSummary: "1 passed",
      testCapturedAt: 200,
    },
  ])
})

async function expectActionOnLastLine(text: Locator, action: Locator) {
  const lastLine = await text.evaluate((element) => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const line = Array.from(range.getClientRects()).at(-1)!
    return { top: line.top, bottom: line.bottom, right: line.right }
  })
  const button = await action.boundingBox()
  const center = button!.y + button!.height / 2
  expect.soft(center, String(action)).toBeGreaterThanOrEqual(lastLine.top)
  expect.soft(center, String(action)).toBeLessThanOrEqual(lastLine.bottom)
  expect.soft(button!.x, String(action)).toBeGreaterThanOrEqual(lastLine.right)
}

for (const variant of ["plain", "alias"] as const) {
  test(`keeps favorite title actions beside the last line of text (${variant})`, async ({
    context,
    extensionId,
    extensionDir,
    page,
  }) => {
    const model = "qwen3-coder-480b-a35b-instruct"
    const id = variant === "plain" ? model : `openrouter/qwen/${model}:free`
    const name = variant === "plain" ? id : "Qwen3 Coder 480B A35B Instruct V2"
    await seedFavorites(await getServiceWorker(context), {
      favorites: [{ id, name }],
      snapshots: [],
    })
    await forceExtensionLanguage(page, "zh-CN")
    await context.setOffline(true)
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: /我的收藏/ }).click()
    const workbench = page.getByRole("region", { name: /我的收藏/ })
    const title = workbench.getByRole("heading", { name, exact: true })
    const identifier =
      variant === "plain"
        ? title
        : workbench.getByRole("paragraph").getByText(id, { exact: true })
    const edit = workbench.getByRole("button", { name: "编辑显示名" })
    const copy = workbench.getByRole("button", { name: `复制模型 ID（${id}）` })
    await expect(title).toBeVisible()
    await expect(copy).toBeVisible()
    await page.evaluate(async () => {
      await document.fonts.ready
    })
    await captureVisualViews({
      page,
      extensionDir,
      ready: title,
      captureTarget: workbench,
      id: `favorite-title-${variant}`,
      views: [390, 400, 412].map((width) => ({
        id: String(width),
        width,
        height: 844,
        theme: "light",
      })),
      useConfiguredViews: false,
      assertView: async () => {
        await expectActionOnLastLine(title, edit)
        await expectActionOnLastLine(identifier, copy)
        expect
          .soft(
            await workbench.evaluate(
              (node) => node.scrollWidth <= node.clientWidth,
            ),
          )
          .toBe(true)
      },
    })
  })
}

test("wraps long favorite IDs, source names and groups in a narrow offline workbench", async ({
  context,
  extensionId,
  extensionDir,
  page,
}) => {
  const worker = await getServiceWorker(context)
  const id = "model-" + "x".repeat(116)
  const name = "provider-" + "y".repeat(100)
  const group = "group-" + "z".repeat(75)
  const price = { amount: 0.38, currency: "USD", unit: "per-million" }
  await seedFavorites(worker, {
    favorites: [{ id, name: "长标识符测试模型" }],
    snapshots: [
      {
        modelId: id,
        capturedAt: Date.now(),
        lowestPrice: price,
        sources: [{ id: "account:long:" + group, name, group, price }],
      },
    ],
  })

  await forceExtensionLanguage(page, "zh-CN")
  await context.setOffline(true)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
  )
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: /我的收藏/ }).click()
  const workbench = page.getByRole("region", { name: /我的收藏/ })
  const offers = workbench.getByRole("region", { name: "报价来源" })
  await expect(offers).toContainText(name)
  await expect(offers).toContainText(group)
  await expect(offers).toContainText("USD 0.3800 / 百万 Token")
  await expect(offers.getByText("最低", { exact: true })).toHaveCount(0)
  await expect(workbench.getByText("可比较来源").locator("..")).toContainText(
    "0",
  )
  await expect(
    workbench.getByText("上次保存的最低价", { exact: true }),
  ).toBeVisible()
  const identifier = workbench
    .getByRole("paragraph")
    .getByText(id, { exact: true })
  await expect(identifier).toBeVisible()
  await expectActionOnLastLine(
    identifier,
    workbench.getByRole("button", { name: `复制模型 ID（${id}）` }),
  )
  expect(
    await workbench.evaluate(
      (node) =>
        node.scrollWidth <= node.clientWidth &&
        node.getBoundingClientRect().right <= innerWidth,
    ),
  ).toBe(true)
  await captureVisualViews({
    page,
    extensionDir,
    ready: offers,
    captureTarget: workbench,
    id: "favorite-long-offline",
    views: [{ id: "narrow", width: 390, height: 1050, theme: "light" }],
    useConfiguredViews: false,
  })
})

for (const failure of ["partial", "total"] as const) {
  test(`shows saved favorite quotes after a ${failure} refresh failure`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    const worker = await getServiceWorker(context)
    const total = failure === "total"
    const price = (amount: number) => ({
      amount,
      currency: "USD",
      unit: "per-million",
    })
    const now = Date.now()
    await seedFavorites(worker, {
      favorites: [{ id: "gpt-4o", name: "GPT-4o" }],
      snapshots: [
        {
          modelId: "gpt-4o",
          capturedAt: total ? now - 1000 : now,
          refreshFailedAt: now,
          lowestPrice: price(total ? 0.1 : 0.5),
          // Older snapshots can retain a mixed set of flags after a total failure.
          sources: [
            {
              id: "account:failed:",
              name: "Failed source",
              price: price(0.1),
              stale: true,
            },
            {
              id: "account:current:",
              name: total ? "Previously updated source" : "Updated source",
              price: price(0.5),
              stale: false,
            },
          ],
        },
      ],
    })

    await forceExtensionLanguage(page, "en")
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: /Favorite models/ }).click()
    const workbench = page.getByRole("region", { name: "Favorite models" })
    const favorite = workbench.getByRole("button", { name: /GPT-4o/ })
    await expect(favorite.getByText("GPT-4o", { exact: true })).toBeVisible()
    expect(
      await favorite.evaluate((row) => row.scrollWidth <= row.clientWidth),
    ).toBe(true)
    const summary = workbench
      .getByText(total ? "Last saved minimum" : "Lowest price", { exact: true })
      .first()
    await expect(
      workbench.getByText("Comparable sources").locator(".."),
    ).toContainText(total ? "0" : "1")
    await expect(summary.locator("..")).toContainText(
      total ? "USD 0.1000" : "USD 0.5000",
    )
    const panel = workbench.getByRole("region", { name: "Offers" })
    await expect(panel.getByText("Failed source").locator("..")).toContainText(
      "Not updated",
    )
    await expect(
      panel.getByText(total ? "Change: Not updated" : "Change: Updated"),
    ).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: panel,
      captureTarget: workbench,
      id: `favorite-${failure}-offers`,
    })
  })
}

for (const [language, title, manual, short, submit] of [
  ["zh-CN", "我的收藏", "手动添加模型", "添加", "加入收藏"],
  ["en", "Favorite models", "Add model manually", "Add", "Add to favorites"],
  ["ja", "お気に入りモデル", "モデルを手動で追加", "追加", "お気に入りに追加"],
] as const) {
  test(`shows the full empty and short populated favorite add labels in ${language}`, async ({
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: "reduce" })
    await forceExtensionLanguage(page, language)
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: title }).click()
    const add = page.getByRole("button", { name: manual, exact: true })
    const check = async (state: string, label: string) => {
      await expect(add).toHaveText(label, { useInnerText: true })
      await captureVisualViews({
        page,
        extensionDir,
        ready: add,
        captureTarget: page.getByTestId(MODEL_LIST_TEST_IDS.page),
        id: `favorite-add-${state}-${language}`,
      })
    }
    await check("empty", manual)
    await add.click()
    const dialog = page.getByRole("dialog")
    await dialog.locator("textarea").fill("square-chat")
    await dialog.getByRole("button", { name: submit }).click()
    await expect(dialog).toBeHidden()
    await check("saved", short)
  })
}
