import { mkdir } from "node:fs/promises"
import path from "node:path"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { MODEL_LIST_BASE_URL } from "~~/e2e/fixtures/modelListAccount"
import { seedFavorites } from "~~/e2e/fixtures/modelListFavorites"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test.use({ isolatedProfile: true })
for (const lang of ["zh-CN", "en"] as const)
  for (const state of [
    "first",
    "absent",
    "filter",
    "zero",
    "offline",
    "setup",
    "unavailable",
    "ready",
  ]) {
    test(lang + " " + state, async ({ page, context, extensionId }) => {
      const worker = await getServiceWorker(context)
      const id = "gpt-5.6-terra"
      const before = process.env.STAGE === "before"
      const reviewBefore = process.env.STAGE === "review-before"
      await stubLlmMetadataIndex(context)
      if (state !== "setup")
        await seedStoredAccounts(worker, [
          createStoredAccount({
            id: "north",
            site_name: "Northstar",
            site_url: MODEL_LIST_BASE_URL,
          }),
        ])
      await stubNewApiSiteRoutes(context, {
        baseUrl: MODEL_LIST_BASE_URL,
        models: ["other-model"],
      })
      const accountId = state === "ready" ? "north" : "previous"
      await seedFavorites(worker, {
        favorites:
          state === "zero"
            ? []
            : [
                { id, name: "GPT-5.6 Terra", vendor: "OpenAI" },
                { id: "other-model", name: "Other model" },
              ],
        snapshots: ["unavailable", "ready", "absent"].includes(state)
          ? [
              {
                modelId: id,
                capturedAt: 1798707600000,
                ...(state === "absent" ? { notFoundAt: 1798707600000 } : {}),
                sources:
                  state === "absent"
                    ? []
                    : [
                        {
                          id: accountId + ":default",
                          accountId,
                          name:
                            state === "ready"
                              ? "Northstar"
                              : "Previous account",
                          group: "default",
                          price: {
                            currency: "USD",
                            amount: 0.8,
                            unit: "per-million",
                          },
                        },
                      ],
              },
            ]
          : [],
      })
      await forceExtensionLanguage(page, lang)
      await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
      if (state === "offline") await context.setOffline(true)
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/" +
          OPTIONS_PAGE_PATH +
          "#" +
          MENU_ITEM_IDS.MODELS,
      )
      await waitForExtensionRoot(page)
      await page
        .getByRole("button", { name: /我的收藏|Favorite models/ })
        .click()
      const wb = page.getByRole("region", { name: /我的收藏|Favorite models/ })
      await expect(wb).toBeVisible()
      if (state === "zero")
        await expect(
          wb.getByText(/还没有收藏模型|No favorite models yet/),
        ).toBeVisible()
      else
        await expect(
          wb.getByRole("heading", { name: "GPT-5.6 Terra" }),
        ).toBeVisible()
      if (state === "filter") {
        await wb.getByRole("searchbox").fill("gpt-6-mini")
        if (!before && !reviewBefore)
          await expect(
            wb.getByText(/No favorite matches|没有找到匹配/),
          ).toBeVisible()
        await expect(
          wb.getByRole("button", { name: /Favorite “gpt-6-mini”|直接收藏/ }),
        ).toBeVisible()
        await expect(
          wb.getByRole("button", { name: /Clear filter|清除筛选/ }),
        ).toBeVisible()
        if (!before && !reviewBefore)
          await expect(
            wb.getByRole("button", { name: /Find in catalog|在目录中查找/ }),
          ).toBeVisible()
      }
      if (!before && !reviewBefore && state === "absent")
        await expect(wb.getByText(/Last checked|上次查询/)).toBeVisible()
      if (state === "setup")
        await expect(
          wb.getByText(/暂无可用数据源|No model sources/i).first(),
        ).toBeVisible()
      if (["first", "absent", "ready", "unavailable"].includes(state))
        await expect(
          wb.getByRole("button", {
            name: /重新比价|获取最新报价|Refresh prices|Get latest prices/,
          }),
        ).toBeEnabled()
      if (state === "ready")
        await expect(
          wb.getByRole("button", { name: /测试此模型|Test model/ }),
        ).toBeEnabled()
      if (state === "offline")
        await expect(wb.getByText(/无本地快照|No local snapshot/)).toBeVisible()
      if (state === "filter")
        await expect(
          wb.getByRole("heading", { name: "GPT-5.6 Terra" }),
        ).toHaveCount(0)
      const panel = page.getByTestId(MODEL_LIST_TEST_IDS.page)
      const capture = async (key: string, full = false) => {
        await page.evaluate(() => document.fonts.ready)
        const shotsDir = path.resolve(
          process.env.SHOTS?.trim() ||
            test.info().outputPath("intent-evidence"),
        )
        await mkdir(shotsDir, { recursive: true })
        const prefix = path.join(shotsDir, lang + "-" + key)
        const geom = await panel.evaluate((el) => [
          el.clientWidth,
          el.scrollWidth,
        ])
        console.log(
          lang,
          key,
          geom,
          (await page.locator("body").innerText())
            .slice(-520)
            .replaceAll("\n", " | "),
        )
        expect(geom[1]).toBeLessThanOrEqual(geom[0]!)
        await (full ? page : panel).screenshot({
          path: prefix + ".png",
          animations: "disabled",
        })
      }
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 })
        await capture(state + "-" + width)
        if (state === "first") {
          await wb
            .getByRole("button", {
              name: /^获取(最新)?报价$|^Get (latest )?prices$/,
            })
            .click()
          await expect(page.getByRole("dialog")).toBeVisible()
          await capture("confirm-" + width, true)
          await page.keyboard.press("Escape")
          await expect(page.getByRole("dialog")).toBeHidden()
        }
      }
      if (!before && !reviewBefore && state === "filter") {
        await wb
          .getByRole("button", { name: /Find in catalog|在目录中查找/ })
          .click()
        await expect(wb).toBeHidden()
        await expect(
          page.getByRole("textbox", { name: /Search Models|搜索模型/ }),
        ).toHaveValue("gpt-6-mini")
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 })
          await capture("catalog-search-" + width, true)
        }
      }
      if (!before && state === "unavailable") {
        await wb
          .getByRole("button", { name: /Check available keys|检查可用密钥/ })
          .click()
        await expect(page).toHaveURL(/#keys/)
      }
      if (!before && state === "zero") {
        await wb
          .getByRole("button", { name: /Browse model catalog|浏览模型目录/ })
          .click()
        await expect(wb).toBeHidden()
        await expect(
          page.getByRole("button", { name: /^Catalog$|^目录$/ }),
        ).toHaveAttribute("aria-pressed", "true")
      }
      if (!before && state === "setup") {
        await wb
          .getByRole("button", { name: /Account Management|账户管理/ })
          .click()
        await expect(page).toHaveURL(new RegExp("#" + MENU_ITEM_IDS.ACCOUNT))
      }
      if (!before && state === "absent") {
        for (const width of [390, 1280]) {
          await page.setViewportSize({ width, height: 900 })
          await wb
            .getByRole("button", { name: /Check or edit ID|核对或修改 ID/ })
            .click()
          await expect(
            page.getByRole("dialog").getByRole("textbox"),
          ).toHaveValue(id)
          await capture("edit-" + width, true)
          await page.keyboard.press("Escape")
          await expect(page.getByRole("dialog")).toBeHidden()
        }
        await wb
          .getByRole("button", { name: /Refresh prices|重新比价/ })
          .click()
        await page
          .getByRole("button", { name: /Start comparison|开始比价/ })
          .click()
        if (!reviewBefore)
          await expect(
            wb.getByText(
              /没有找到 gpt-5.6-terra 的报价。|No quotes found for gpt-5.6-terra\./,
            ),
          ).toBeVisible()
        await expect(
          wb.getByText(/上次刷新未能更新报价|Last refresh did not update/),
        ).toHaveCount(0)
        await expect(
          wb.getByRole("button", { name: /Check or edit ID|核对或修改 ID/ }),
        ).toBeVisible()
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 900 })
          await capture("queried-" + width)
        }
        await seedFavorites(worker, {
          favorites: [
            { id, name: "GPT-5.6 Terra", vendor: "OpenAI" },
            { id: "other-model", name: "Other model" },
          ],
          snapshots: [
            { modelId: id, refreshFailedAt: 1798707600000, sources: [] },
          ],
        })
        const failureText = wb.getByText(
          /上次刷新未能更新报价|Last refresh did not update/,
        )
        if (reviewBefore) await expect(failureText).toHaveCount(0)
        else await expect(failureText).toBeVisible()
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 900 })
          await capture("pure-failure-" + width)
        }
      }
      if (state === "first") {
        await page.setViewportSize({ width: 1280, height: 900 })
        if (!before) {
          await wb.getByRole("button", { name: /More|更多/ }).click()
          await expect(page.getByRole("menu")).toBeVisible()
          await capture("more-1280", true)
          await page
            .getByRole("menuitem", { name: /按指定来源查看|View by source/ })
            .click()
        }
        await wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
        await expect(
          page.getByRole("option", { name: /Northstar/ }),
        ).toBeVisible()
        await capture("picker-1280", true)
        await page.getByRole("option", { name: /Northstar/ }).click()
        await expect(
          wb.getByText(/1 model|总计 1 个模型/i).first(),
        ).toBeVisible()
        await capture("selected-1280")
        if (before || reviewBefore) return
        await wb.getByRole("button", { name: /关闭|Close/ }).click()
        await expect(
          wb.getByText(/当前来源：Northstar|Viewing source: Northstar/),
        ).toBeVisible()
        await expect(
          wb.getByText(/Northstar.*报价|quotes found.*Northstar/),
        ).toBeVisible()
        for (const width of [1280, 390]) {
          await page.setViewportSize({ width, height: 900 })
          await capture("source-closed-" + width)
        }
        await wb.getByRole("button", { name: /更换来源|Change source/ }).click()
        await expect(
          wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
        ).toBeVisible()
        await expect(
          wb.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector),
        ).toContainText("Northstar")
      }
    })
  }
