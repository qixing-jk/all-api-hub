import { writeFile } from "node:fs/promises"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { MODEL_LIST_BASE_URL } from "~~/e2e/fixtures/modelListAccount"
import {
  openFavoriteSources,
  seedFavorites,
} from "~~/e2e/fixtures/modelListFavorites"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test.use({ isolatedProfile: true })
for (const scenario of [
  "empty",
  "no-match",
  "saved",
  "cache",
  "switch-first",
  "reply-first",
  "catalog-first",
  "price-first",
]) {
  const compareOrder = scenario === "switch-first" || scenario === "reply-first"
  const catalogOrder =
    scenario === "catalog-first" || scenario === "price-first"
  const saved = scenario === "saved"
  test(
    "favorite actions without a catalog " + scenario,
    async ({ context, page, extensionId }, info) => {
      const id = "gpt-5.6-terra"
      const worker = await getServiceWorker(context)
      await stubLlmMetadataIndex(context)
      await seedStoredAccounts(worker, [
        createStoredAccount({
          id: "north",
          site_name: "Northstar",
          site_url: MODEL_LIST_BASE_URL,
        }),
      ])
      await stubNewApiSiteRoutes(context, {
        baseUrl: MODEL_LIST_BASE_URL,
        models: scenario === "no-match" ? ["other-model"] : [id],
        initialTokens: [createStubApiToken({ name: "Terra Key" })],
        groups: { default: { desc: "Default", ratio: 1 } },
      })
      if (scenario === "cache") {
        await forceExtensionLanguage(page, "zh-CN")
        await page.goto(
          `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
        )
        await waitForExtensionRoot(page)
        await page.getByRole("button", { name: /我的收藏/ }).click()
        await seedFavorites(worker, {
          favorites: [{ id: "second", name: "Second" }],
          snapshots: [],
        })
        await openFavoriteSources(
          page.getByRole("region", { name: "我的收藏" }),
        )
        await page.getByRole("button", { name: "加载所有账号" }).click()
        await expect(page.getByText(/总计 1 个模型/).first()).toBeVisible()
        await page.goto("about:blank")
      }
      await seedFavorites(worker, {
        favorites: [
          { id, name: "GPT-5.6 Terra", vendor: "OpenAI" },
          { id: "second", name: "Second" },
        ],
        snapshots:
          saved || scenario === "no-match"
            ? [
                {
                  modelId: id,
                  capturedAt: Date.now() - 180_000,
                  ...(scenario === "no-match"
                    ? { notFoundAt: Date.now() - 180_000 }
                    : {}),
                  sources: saved
                    ? [
                        {
                          id: "north:default",
                          accountId: "north",
                          name: "Northstar",
                          group: "default",
                          price: {
                            amount: 0.8,
                            currency: "USD",
                            unit: "per-million",
                          },
                        },
                      ]
                    : [],
                },
              ]
            : [],
      })
      let requests = 0
      const order: string[] = []
      async function recordOrder() {
        const path = info.outputPath("order.json")
        await writeFile(path, JSON.stringify({ scenario, order, requests }))
        await info.attach("observed order", { path })
      }
      const holds = new Map<string, () => void>()
      const pending = new Map<import("@playwright/test").Request, string>()
      let resume!: () => void
      const gate = new Promise<void>((resolve) => {
        resume = resolve
      })
      await context.route(
        MODEL_LIST_BASE_URL + "/api/pricing**",
        async (route) => {
          requests++
          if (catalogOrder) {
            const label = requests === 1 ? "catalog" : "price"
            await new Promise<void>((resolve) => holds.set(label, resolve))
            pending.set(route.request(), label)
          }
          if (compareOrder) await gate
          return route.fallback()
        },
      )
      context.on("response", (response) => {
        if (response.url().startsWith(MODEL_LIST_BASE_URL + "/api/pricing"))
          order.push(pending.get(response.request()) ?? "response")
      })
      await forceExtensionLanguage(page, "zh-CN")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.MODELS}`,
      )
      await waitForExtensionRoot(page)
      await page.getByRole("button", { name: /我的收藏/ }).click()
      const wb = page.getByRole("region", { name: "我的收藏" })
      const refresh = wb.getByRole("button", { name: /重新比价|获取最新报价/ })
      const verify = wb.getByRole("button", { name: "测试此模型" })
      const checkUnavailableHint = async () => {
        const noPricesYet = "还没有获取过此模型的报价。"
        const noMatchingQuote = "没有找到 gpt-5.6-terra 的报价。"
        const reason = scenario === "no-match" ? noMatchingQuote : noPricesYet
        const excluded = scenario === "no-match" ? noPricesYet : noMatchingQuote
        await expect(verify).toHaveAttribute("title", reason)
        await expect(verify).toHaveAttribute("aria-describedby")
        const note = wb.getByRole("note")
        await expect(note).toHaveCount(1)
        const hint = note.getByText(reason, { exact: true })
        await expect(hint).toBeVisible()
        await expect(wb.getByText(reason, { exact: true })).toHaveCount(1)
        await expect(wb.getByText(excluded, { exact: true })).toHaveCount(0)
        const reasonId = await hint.getAttribute("id")
        expect(reasonId).toBeTruthy()
        await expect(verify).toHaveAttribute("aria-describedby", reasonId ?? "")
        await expect(note.getByText(reason, { exact: true })).toHaveCount(1)
        await expect(wb.getByRole("tooltip")).toHaveCount(0)
      }
      await expect(
        wb.getByRole("heading", { name: "GPT-5.6 Terra" }),
      ).toBeVisible()
      await expect(wb.getByText("目录来源", { exact: true })).toHaveCount(0)
      const capture = async (name: string) => {
        if (!process.env.AAH_VISUAL_CAPTURE_DIR) return
        await page.evaluate(() => document.fonts.ready)
        await page.screenshot({
          path: info.outputPath(name + ".png"),
          animations: "disabled",
        })
      }
      if (scenario === "empty" || scenario === "no-match") {
        for (const colorScheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme })
          for (const width of [390, 1280]) {
            await page.setViewportSize({ width, height: 900 })
            await capture(`${scenario}-${colorScheme}-${width}`)
          }
        }
        await page.emulateMedia({ colorScheme: "light" })
      }
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        if (scenario === "cache") await expect(verify).toBeEnabled()
        await capture("initial-" + width)
      }
      expect(requests).toBe(0)
      await expect(refresh).toBeEnabled()
      await expect(wb.getByText(/仅查看全部模型时选择/)).toHaveCount(0)
      if (saved || scenario === "cache") await expect(verify).toBeEnabled()
      else {
        await expect(
          wb.getByRole("button", { name: "切换到所有账号" }),
        ).toHaveCount(0)
        await expect(verify).toBeDisabled()
        await checkUnavailableHint()
      }
      const dialog = page.getByRole("dialog")
      if (catalogOrder) {
        const first = scenario === "catalog-first" ? "catalog" : "price"
        const next = first === "catalog" ? "price" : "catalog"
        try {
          await openFavoriteSources(wb)
          await wb.getByRole("button", { name: "加载所有账号" }).click()
          await expect.poll(() => holds.size).toBe(1)
          await refresh.click()
          await dialog.getByRole("button", { name: "开始比价" }).click()
          await expect.poll(() => holds.size).toBe(2)
          holds.get(first)!()
          await expect.poll(() => order).toEqual([first])
          if (first === "price") {
            await expect(refresh).toBeEnabled()
            await expect(verify).toBeEnabled()
            await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
          }
          holds.get(next)!()
          await expect.poll(() => order).toEqual([first, next])
          await expect(refresh).toBeEnabled()
          await expect(verify).toBeEnabled()
          await expect(wb.getByText(/总计 1 个模型/)).toBeVisible()
          await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
          await capture("settled")
          await page.reload()
          await page.getByRole("button", { name: /我的收藏/ }).click()
          await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
          await expect(verify).toBeEnabled()
          expect(requests).toBe(2)
          await recordOrder()
        } finally {
          for (const release of holds.values()) release()
        }
        return
      }
      const checkTarget = async (name: string) => {
        await expect(verify).toBeEnabled()
        await expect
          .soft(wb.getByRole("region", { name: "报价来源" }))
          .toContainText("测试时确认可用密钥", { timeout: 1000 })
        await verify.click()
        await expect(dialog).toContainText("Northstar")
        await expect(dialog).toContainText("default")
        await expect(dialog).toContainText("Terra Key")
        await capture(name)
        if (saved) {
          await page.setViewportSize({ width: 390, height: 900 })
          await expect(
            dialog.getByRole("button", { name: "开始批量测试" }),
          ).toBeInViewport()
          await capture(name + "-390")
          await page.setViewportSize({ width: 1280, height: 900 })
        }
        await page.keyboard.press("Escape")
        await expect(dialog).toBeHidden()
      }
      if (saved || scenario === "cache") {
        await checkTarget(scenario + "-target")
      } else {
        await wb
          .getByRole("button", {
            name: scenario === "no-match" ? "重新比价" : "获取最新报价",
            exact: true,
          })
          .click({ timeout: 3000 })
        await dialog.getByRole("button", { name: "取消" }).click()
        await expect(
          wb.getByRole("button", {
            name:
              scenario === "no-match" ? "在目录搜索相似模型" : "浏览全部模型",
          }),
        ).toBeVisible()
      }
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 900 })
        const offers = wb.getByRole("region", { name: "报价来源" })
        const top = (await offers.boundingBox())!.y
        await refresh.click()
        await expect(dialog).toContainText("全部 1 个可用账号")
        expect((await offers.boundingBox())!.y).toBeCloseTo(top)
        await capture("confirm-" + width)
        await page.keyboard.press("Escape")
        await expect(refresh).toBeFocused()
      }
      await refresh.click()
      await wb.getByRole("heading", { name: "GPT-5.6 Terra" }).click()
      await expect(dialog).toBeHidden()
      expect(requests).toBe(0)
      if (scenario === "cache") {
        await context.route(
          MODEL_LIST_BASE_URL + "/api/pricing**",
          (route) => route.fulfill({ status: 503, json: {} }),
          { times: 1 },
        )
        await refresh.click()
        await dialog.getByRole("button", { name: "开始比价" }).click()
        await expect(wb.getByText("刷新失败", { exact: true })).toBeVisible()
        await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
        await capture("failed-cache")
      }
      await refresh.click()
      await dialog.getByRole("button", { name: "开始比价" }).click()
      if (scenario === "no-match") {
        await expect(refresh).toBeEnabled()
        await expect(verify).toBeDisabled()
        await checkUnavailableHint()
        await page.setViewportSize({ width: 390, height: 900 })
        await capture("no-match-initial-390")
        await capture("no-match")
        await page.reload()
        await page.getByRole("button", { name: /我的收藏/ }).click()
        await expect(verify).toBeDisabled()
        await checkUnavailableHint()
        await page.setViewportSize({ width: 390, height: 900 })
        await capture("no-match-reopened-390")
        await capture("no-match-reopened")
        expect(requests).toBe(1)
        return
      }
      if (compareOrder) {
        const second = wb.getByRole("button", { name: /Second/ })
        const switchModel = async () => {
          await second.click()
          await expect(
            wb.getByRole("heading", { name: "Second" }),
          ).toBeVisible()
          order.push("switch")
        }
        await expect.poll(() => requests).toBe(1)
        if (scenario === "switch-first") await switchModel()
        resume()
        await expect(refresh).toBeEnabled()
        if (scenario === "reply-first") await switchModel()
        expect(order).toEqual(
          scenario === "switch-first"
            ? ["switch", "response"]
            : ["response", "switch"],
        )
        await recordOrder()
        await expect(
          wb.getByRole("region", { name: "报价来源" }),
        ).not.toContainText("Northstar")
        await expect(verify).toBeDisabled()
        await wb.getByRole("button", { name: /GPT-5.6 Terra/ }).click()
      }
      await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
      await expect(refresh).toBeEnabled()
      await expect(wb.getByText("刷新失败", { exact: true })).toHaveCount(0)
      await expect(wb.getByText("目录来源", { exact: true })).toHaveCount(0)
      expect(requests).toBe(1)
      await capture("refreshed")
      await checkTarget("fresh-target")
      const tested: string[] = []
      await context.route(MODEL_LIST_BASE_URL + "/v1/**", async (route) => {
        const req = route.request()
        if (req.method() === "POST") {
          expect(req.headers().authorization).toBe("Bearer sk-existing-token")
          tested.push(req.postDataJSON().model)
        }
        await route.fulfill({
          contentType: "text/event-stream",
          body: 'data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        })
      })
      await verify.click()
      await expect(dialog).toContainText("Terra Key")
      expect(tested).toEqual([])
      await dialog.getByRole("button", { name: "开始批量测试" }).click()
      await expect(
        dialog.getByRole("button", { name: "重新批量测试" }),
      ).toBeVisible()
      expect(tested).toEqual([id])
      await capture("result")
      await page.keyboard.press("Escape")
      await page.reload()
      await page.getByRole("button", { name: /我的收藏/ }).click()
      await expect(wb.getByText(/USD 2.0000/).first()).toBeVisible()
      await expect(verify).toBeEnabled()
      if (compareOrder) {
        await wb.getByRole("button", { name: /Second/ }).click()
        await expect(verify).toBeDisabled()
        await expect(
          wb.getByRole("region", { name: "报价来源" }),
        ).not.toContainText("Northstar")
      }
      expect(requests).toBe(1)
    },
  )
}
