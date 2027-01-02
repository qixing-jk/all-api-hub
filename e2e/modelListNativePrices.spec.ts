import { writeFile } from "node:fs/promises"
import type { BrowserContext, Locator } from "@playwright/test"

import { qulink } from "~/features/DevPanel/modelCardCatalogResponses"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import {
  MODEL_PRICE_PRECISION_KINDS,
  MODEL_PRICE_SOURCE_KINDS,
  type ModelPricing,
  type PublishedUnitPrice,
} from "~/services/modelList/pricingModel"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { verifyAccountModelCatalogUsage } from "~~/e2e/scenarios/accountUsage"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import {
  closeModelListEditor,
  openModelListEditor,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const MODEL_LIST_URL = "https://native-pricing.example.com"

test("keeps narrow route switches above five token rates and a single request price", async ({
  context,
  extensionId,
  page,
}) => {
  const origin = "https://qulink.cyou"
  const modelName = "mixed-billing"
  const quotes = [
    { ...qulink[0], model_name: modelName },
    {
      model_name: modelName,
      route_choice: "P93066",
      provider_name: "P93066",
      points_enabled: true,
      billing_type: "per_call",
      billing_mode: "fixed",
      price_currency: "POINTS",
      price_unit: "per_call",
      points_fixed_price: 0.432,
    },
  ]
  await stubLlmMetadataIndex(context)
  await context.route(origin + "/**", (route) => {
    const path = new URL(route.request().url()).pathname
    const data = path === "/api/dist/marketplace/models" ? quotes : []
    return route.fulfill({ json: { success: true, data } })
  })
  await seedStoredAccounts(await getServiceWorker(context), [
    createStoredAccount({
      id: "mixed-routes",
      site_url: origin,
      site_type: SITE_TYPES.QULINK,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=fixture" },
    }),
  ])
  await forceExtensionLanguage(page, "en")
  await page.setViewportSize({ width: 420, height: 1220 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/options.html?accountId=mixed-routes#models`,
  )
  await waitForExtensionRoot(page)
  const card = page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole("heading", { name: modelName }) })
  const request = card.getByRole("button", { name: /^P93066/ })
  const rates = card.locator('[data-slot="model-rate"]:visible')
  for (const count of [5, 1]) {
    await expect(rates).toHaveCount(count)
    const button = await request.boundingBox()
    const price = await rates.first().boundingBox()
    expect(button!.y + button!.height).toBeLessThan(price!.y)
    if (count === 5) await request.click()
  }
})

const DESKTOP = { width: 1440, height: 900 } as const
const MOBILE = { width: 390, height: 844 } as const
const DIRECTORY_VIEWPORTS = [DESKTOP, MOBILE]

for (const { width, height } of DIRECTORY_VIEWPORTS)
  test(
    "finds a distant Qulink route and keeps its own latency and zero hit rate when folded " +
      width,
    async ({ context, page, extensionId, extensionDir }, testInfo) => {
      const origin = "https://qulink.cyou"
      const modelName = "mixed-billing"
      const quotes = Array.from({ length: 18 }, (_, i) => ({
        ...qulink[i === 17 ? 1 : 0],
        model_name: modelName,
        route_choice: "route-identifier-" + String(i + 1).padStart(2, "0"),
        provider_name: "Path" + String(i + 1).padStart(2, "0"),
        median_ttft: i === 17 ? 85 : i % 4 < 2 ? 1111 + i : null,
        cache_hit_rate_available: i === 17 || i % 2 === 0,
        cache_hit_rate: i === 17 ? 0 : 75 + i,
      }))
      // Exercise the suffix and signed range together at the narrowest breakpoint.
      const wide = quotes[15]!
      wide.provider_name = "P62018 · 16efad"
      if ("public_pricing" in wide) {
        wide.public_pricing = structuredClone(wide.public_pricing)
        for (const item of wide.public_pricing.groups[0]!.items)
          if (item.amount !== undefined)
            item.amount *= item.key === "input" ? 36 : 471.6
      }
      // A two-meter route without an alias must not move the list or its columns.
      const shorter = quotes[16]!
      shorter.provider_name = shorter.route_choice
      if ("public_pricing" in shorter) {
        shorter.public_pricing = structuredClone(shorter.public_pricing)
        shorter.public_pricing.groups[0]!.items.length = 2
      }
      await stubLlmMetadataIndex(context)
      await context.route(origin + "/**", (route) => {
        const path = new URL(route.request().url()).pathname
        const data = path === "/api/dist/marketplace/models" ? quotes : []
        return route.fulfill({ json: { success: true, data } })
      })
      await seedStoredAccounts(await getServiceWorker(context), [
        createStoredAccount({
          id: "mixed-routes",
          site_url: origin,
          site_type: SITE_TYPES.QULINK,
          authType: AuthTypeEnum.Cookie,
          cookieAuth: { sessionCookie: "session=fixture" },
        }),
      ])

      await forceExtensionLanguage(page, "en")
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/options.html?accountId=mixed-routes#models",
      )
      const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
      const card = display
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole("heading", { name: modelName }) })
      const capture = (id: string, target = card) =>
        captureVisualViews({
          page,
          extensionDir,
          id: "routes-" + width + "-" + id,
          ready: target,
          captureTarget: target,
        })
      const extra = card.getByRole("button", { name: /Expand all.*18/ })
      await expect(extra).toBeVisible()
      await expect(
        page.getByText("Model data loaded successfully"),
      ).toBeHidden()
      await capture("folded")
      const quote = card.locator(".model-header-pricing")
      const metrics = () =>
        card.evaluate((el) => {
          const box = el.getBoundingClientRect()
          const price = el
            .querySelector(".model-header-pricing")!
            .getBoundingClientRect()
          return {
            height: box.height,
            price: [
              price.left - box.left,
              price.top - box.top,
              price.width,
              price.height,
            ],
            overflow: el.scrollWidth - el.clientWidth,
          }
        })
      const folded = await metrics()
      const dialog = page.getByRole("dialog", { name: "Compare routes" })
      const fullPanel = card.getByRole("button", { name: "Full panel" })
      await expect(fullPanel).toHaveCount(0)
      const coverage = card.getByRole("button", { name: "Coverage 14/18" })
      await expect(coverage).toBeVisible()
      await expect(
        card.getByRole("button", { name: /Channel info/ }),
      ).toHaveCount(0)
      expect(folded.overflow).toBeLessThanOrEqual(1)
      const fade = await card.locator("[inert]").boundingBox()
      const trigger = await extra.boundingBox()
      expect(trigger!.y).toBeGreaterThanOrEqual(fade!.y - 1)
      expect(trigger!.y + trigger!.height).toBeLessThanOrEqual(
        fade!.y + fade!.height + 1,
      )
      await expect(
        card.getByRole("group", { name: "Path01", exact: true }),
      ).toContainText("Cache hit rate 75%")
      await extra.click()
      const list = card.getByRole("region", { name: "All routes" })
      const search = card.getByRole("searchbox")
      await expect(list).toBeFocused()
      const open = await metrics()
      expect(open.price).toEqual(folded.price)
      expect(open.overflow).toBeLessThanOrEqual(1)
      await capture("open")
      await fullPanel.click()
      await expect(dialog.getByRole("searchbox")).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(fullPanel).toBeFocused()
      const longName = list.getByText(wide.provider_name, { exact: true })
      const range = list.getByText("+3500%~+47060%", { exact: true })
      for (const viewport of width === DESKTOP.width
        ? [1024, 1280, width]
        : [width]) {
        await page.setViewportSize({
          width: viewport,
          height,
        })
        await expect(longName).toBeVisible()
        expect(
          await longName.evaluate((el) => el.scrollWidth - el.clientWidth),
        ).toBe(0)
        expect(
          await range.evaluate(
            (el) =>
              el.getBoundingClientRect().height /
              parseFloat(getComputedStyle(el).lineHeight),
          ),
        ).toBeLessThanOrEqual(1)
      }
      const position = () => list.evaluate((el) => el.scrollTop)
      const popover = page.getByRole("dialog", { name: "Coverage 14/18" })
      const edge = (locator: Locator, side: "left" | "right") =>
        locator.evaluate((el, key) => el.getBoundingClientRect()[key], side)
      const expectRightAligned = async (anchor: Locator) => {
        // The fixed panel can extend into the stable scrollbar gutter on
        // older Chrome. Coverage keeps 12px clear of the visible edge.
        const right = await anchor.evaluate((el) =>
          Math.min(
            el.getBoundingClientRect().right,
            document.documentElement.getBoundingClientRect().right - 12,
          ),
        )
        await expect
          .poll(async () => Math.abs((await edge(popover, "right")) - right))
          .toBeLessThanOrEqual(1)
      }
      const locateSurfaces = {
        inline: { surface: card, offset: 330 },
        panel: { surface: dialog, offset: 250 },
      }
      const checkLocateReturn = async (mode: keyof typeof locateSurfaces) => {
        const { surface, offset } = locateSurfaces[mode]
        const rows = surface.getByRole("region", { name: "All routes" })
        const input = surface.getByRole("searchbox")
        const selected = rows.getByRole("button", {
          name: shorter.route_choice,
          exact: true,
          pressed: true,
        })
        await input.fill("Path")
        await expect(selected).toHaveCount(0)
        for (const viaInfo of [false, true]) {
          const id = mode + (viaInfo ? "-info" : "-direct")
          const before = await rows.evaluate((el, top) => {
            el.scrollTop = top
            return el.scrollTop
          }, offset)
          expect(before).toBeGreaterThan(0)
          if (viaInfo) {
            const anchor = surface.getByRole("button", {
              name: "Coverage 14/18",
            })
            await anchor.click()
            await expect(popover).toBeVisible()
            if (surface === dialog) await expectRightAligned(anchor)
            await page.keyboard.press("Escape")
            await expect(anchor).toBeFocused()
            await expect(input).toHaveValue("Path")
            expect(await rows.evaluate((el) => el.scrollTop)).toBe(before)
          }
          await surface.getByRole("button", { name: "Locate current" }).click()
          await expect(selected).toBeFocused()
          await expect(input).toHaveValue("")
          const located = await rows.evaluate((el) => el.scrollTop)
          await surface.getByRole("button", { name: "Go back" }).click()
          await expect(input).toHaveValue("Path")
          await expect(selected).toHaveCount(0)
          const restored = await rows.evaluate((el) => el.scrollTop)
          await capture(id + "-return", surface)
          await writeFile(
            testInfo.outputPath(id + ".json"),
            JSON.stringify({ width, before, located, restored }),
          )
          expect.soft(restored, id).toBe(before)
        }
      }
      await search.fill("identifier")
      const comparison = /Compare routes.*Path02/
      await list.getByRole("button", { name: comparison }).click()
      const preview = page.getByRole("dialog", { name: comparison })
      await expect(preview).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(preview).toBeHidden()
      await expect(search).toHaveValue("identifier")
      await list.getByRole("button", { name: "Path18", exact: true }).click()
      const previous = await position()
      expect(previous).toBeGreaterThan(0)
      await expect(card.getByRole("definition")).toHaveText(["85 ms", "0%"])
      await coverage.click()
      await expect(popover).toBeVisible()
      await expect(popover).toContainText("Both 6")
      await expect(popover).toContainText("No data 4")
      await expect(popover).toHaveCSS("border-left-width", "1px")
      if (width === MOBILE.width) {
        await expectRightAligned(coverage)
      } else {
        const collapse = page.getByRole("button", {
          name: "Collapse sidebar",
          exact: true,
        })
        await expect(collapse).toBeVisible()
        const cardLeft = await edge(card, "left")
        const sidebarRight = await edge(collapse, "right")
        await expect
          .poll(() => edge(popover, "left"))
          .toBeGreaterThanOrEqual(Math.max(cardLeft, sidebarRight))
      }
      await expect(list).toBeVisible()
      await page.keyboard.press("Escape")
      await expect(coverage).toBeFocused()
      await expect(search).toHaveValue("identifier")
      expect(await position()).toBe(previous)
      await page.keyboard.press("Escape")
      await expect(search).toHaveValue("")
      await page.keyboard.press("Escape")
      await expect(extra).toBeFocused()
      await extra.click()
      const header = list.getByText("Cache read", { exact: true }).first()
      const headerBox = await header.boundingBox()
      const cardBox = await card.boundingBox()
      await search.fill("identifier-17")
      await list
        .getByRole("button", { name: shorter.route_choice, exact: true })
        .click()
      expect.soft((await metrics()).height).toBe(open.height)
      if (width === DESKTOP.width) {
        const afterHeader = await header.boundingBox()
        const afterCard = await card.boundingBox()
        expect.soft(afterHeader).toMatchObject({
          x: headerBox!.x,
          width: headerBox!.width,
          height: headerBox!.height,
        })
        expect
          .soft(afterHeader!.y - afterCard!.y)
          .toBeCloseTo(headerBox!.y - cardBox!.y, 0)
      }
      await checkLocateReturn("inline")
      await search.fill("")
      await list.getByRole("button", { name: "Path01", exact: true }).click()
      await list.evaluate((el) => {
        el.scrollTop = el.scrollHeight
      })
      const end = await list.evaluate((el) => el.scrollTop)
      await card.getByRole("button", { name: "Locate current" }).click()
      await expect(list.getByRole("button", { pressed: true })).toBeFocused()
      const located = await list.evaluate((el) => el.scrollTop)
      expect(located).toBeLessThan(end)
      await card.getByRole("button", { name: "Go back" }).click()
      expect(await list.evaluate((el) => el.scrollTop)).toBe(end)
      await card.getByRole("button", { name: /Both 6/ }).click()
      await expect(list.getByRole("group")).toHaveCount(6)
      await search.fill("identifier-18")
      const late = list.getByRole("group", { name: "Path18", exact: true })
      await expect(late).toContainText("85 ms")
      await expect(late).toContainText("Cache hit rate 0%")
      await late.getByRole("button", { name: "Path18", exact: true }).click()
      await expect(quote).toContainText("201.168")
      await capture("zero")
      await search.fill("unknown")
      await expect(list.getByText("No results found")).toBeVisible()
      const empty = await metrics()
      if (width === DESKTOP.width) await expect(header).toBeVisible()
      await capture("empty")
      await list
        .getByRole("button", { name: "Clear filters and search" })
        .click()
      await card.getByRole("button", { name: /No data 4/ }).click()
      await list.getByRole("button", { name: "Path04", exact: true }).click()
      await expect(card.getByRole("definition")).toHaveText(["—", "—"])
      if (width === MOBILE.width) {
        const terms = card.getByRole("term")
        const latency = await terms.first().boundingBox()
        const hitRate = await terms.last().boundingBox()
        const value = await card.getByRole("definition").first().boundingBox()
        expect(latency!.y).toBe(hitRate!.y)
        expect(value!.x - latency!.x - latency!.width).toBeLessThan(
          hitRate!.x - value!.x - value!.width,
        )
      }
      await expect(coverage).toBeVisible()
      await capture("info")
      const missing = await metrics()
      const path = testInfo.outputPath("directory-geometry.json")
      await writeFile(
        path,
        JSON.stringify({
          listHeight: await list.evaluate((el) => el.clientHeight),
          width,
          folded,
          open,
          empty,
          missing,
          trigger,
          fade,
          end,
          located,
        }),
      )
      await testInfo.attach("directory-geometry", {
        path,
        contentType: "application/json",
      })
      expect(empty.height).toBe(open.height)
      expect(missing.height).toBe(open.height)
      await fullPanel.click()
      await expect(dialog).toBeVisible()
      await capture("panel", dialog)
      const stats = dialog.getByRole("region", { name: "Channel info" })
      if (width === MOBILE.width)
        await expect(stats).toHaveCSS("border-top-width", "1px")
      else
        await expect(
          stats.getByRole("heading", { name: /Path04/ }),
        ).toBeVisible()
      const panelList = dialog.getByRole("region", { name: "All routes" })
      const panelTop = () =>
        panelList.evaluate(
          (el) =>
            el.getBoundingClientRect().top -
            el.closest('[role="dialog"]')!.getBoundingClientRect().top,
        )
      const top = await panelTop()
      await dialog.getByRole("searchbox").fill("identifier-17")
      await panelList
        .getByRole("button", { name: shorter.route_choice, exact: true })
        .click()
      expect(await panelTop()).toBe(top)
      await checkLocateReturn("panel")
      await dialog.getByRole("searchbox").fill("path18")
      await dialog.getByRole("button", { name: "Path18", exact: true }).click()
      await expect(dialog).toContainText("85 ms")
      await capture("panel-zero", dialog)
      if (width === DESKTOP.width)
        await expect(
          stats.getByRole("heading", { name: /Path18/ }),
        ).toBeVisible()
      await expect(dialog.getByRole("definition")).toHaveText(["85 ms", "0%"])
      await page.keyboard.press("Escape")
      await expect(dialog.getByRole("searchbox")).toHaveValue("")
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      await card.getByRole("button", { name: "Collapse", exact: true }).click()
      await expect(extra).toBeFocused()
      await expect(
        card.getByRole("button", { name: "Path18", exact: true }),
      ).toHaveAttribute("aria-pressed", "true")
      await capture("selected")
      await card.getByRole("button", { name: "Search", exact: true }).click()
      await expect(search).toBeFocused()
      await search.fill("path01")
      await page.keyboard.press("Escape")
      await expect(search).toHaveValue("")
      await page.keyboard.press("Escape")
      await expect(extra).toBeVisible()
      await display.getByRole("combobox", { name: /Quote route/ }).click()
      await page.locator("input:visible").last().fill("Path01")
      await page.getByRole("option", { name: /Path01/ }).click()
      await expect(
        card.getByRole("button", { name: "Path01", exact: true }),
      ).toHaveAttribute("aria-pressed", "true")
    },
  )

for (const { width, height } of DIRECTORY_VIEWPORTS)
  test(
    "searches a named supply group within the account filter " + width,
    async ({ context, page, extensionId, extensionDir }) => {
      const modelName = "grouped-model"
      const id = "supply-f7294d1da5a0f7b311984c0f"
      const groups = Array.from({ length: 8 }, (_, i) => "tier-" + i).concat(id)
      const pricing = model(modelName, { enable_groups: groups })
      const options = Object.fromEntries(
        groups.map((name, index) => [
          name,
          { ratio: index + 1, desc: "Provider description" },
        ]),
      )
      await stubLlmMetadataIndex(context)
      const other = "https://other-pricing.example.com"
      await seedModelListAccount(context, [pricing], options, other)
      await stubNewApiSiteRoutes(context, {
        baseUrl: other,
        models: ["another-model"],
        pricingModels: [model("another-model")],
        groups: { default: { ratio: 1, desc: "Default" } },
      })
      await context.route(MODEL_LIST_URL + "/api/pricing**", (route) =>
        route.fulfill({
          json: {
            success: true,
            data: [pricing],
            group_names: { [id]: "AWS Bedrock-I" },
            group_ratio: Object.fromEntries(
              groups.map((name, index) => [name, index + 1]),
            ),
            usable_group: Object.fromEntries(
              groups.map((name) => [name, "Provider description"]),
            ),
          },
        }),
      )
      await forceExtensionLanguage(page, "en")
      await page.setViewportSize({ width, height })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/options.html?accountId=native-pricing-account#models",
      )
      const card = page
        .locator('[data-slot="card"]')
        .filter({ has: page.getByRole("heading", { name: modelName }) })
      const capture = (id: string, target = card) =>
        captureVisualViews({
          page,
          extensionDir,
          id: "groups-" + width + "-" + id,
          ready: target,
          captureTarget: target,
        })
      const expand = card.getByRole("button", { name: /Expand all.*9/ })
      await expect(expand).toBeVisible()
      const best = card.getByRole("button", { name: /tier-0/, pressed: true })
      await expect(best).toContainText("1×")
      await expect(best).not.toContainText("(1x)")
      await expect(card.getByRole("button", { name: "Copy ID" })).toHaveCount(0)
      await expect(
        card.getByRole("button", {
          name: /Channel info|Full panel|Supply IDs|Other groups/,
        }),
      ).toHaveCount(0)
      await expect(
        page.getByText("Model data loaded successfully"),
      ).toBeHidden()
      await capture("folded")
      await expand.click()
      await capture("open")
      const input = card.getByRole("searchbox")
      await input.fill("aws bedrock-i")
      const target = card.getByRole("button", { name: "AWS Bedrock-I" })
      await expect(target).toBeVisible()
      await input.fill("f7294d1")
      await target.click()
      await expect(target).toHaveAttribute("aria-pressed", "true")
      await capture("selected")
      await expect(target).toContainText("9×")
      await expect(card.getByText(id, { exact: true })).toBeVisible()
      await expect(
        card.getByRole("button", {
          name: /Channel info|Full panel|Supply IDs|Other groups/,
        }),
      ).toHaveCount(0)
      await expect(card.getByRole("definition")).toHaveCount(0)
      await context.grantPermissions(["clipboard-read", "clipboard-write"])
      await card.getByRole("button", { name: "Copy ID" }).click()
      await expect
        .poll(() => page.evaluate(() => navigator.clipboard.readText()))
        .toBe(id)
      await page.keyboard.press("Escape")
      await expect(input).toHaveValue("")
      await page.keyboard.press("Escape")
      await expect(expand).toBeFocused()
      await expect(target).toBeVisible()
      await expect(card.getByText(id, { exact: true })).toBeVisible()
      await page.getByTestId(MODEL_LIST_TEST_IDS.sourceSelector).click()
      await page
        .getByRole("option", { name: "All accounts", exact: true })
        .click()
      const filter = page.getByRole("button", { name: "Filter Account Groups" })
      await expand.click()
      await expect(input).toBeFocused()
      await expect(card.getByRole("status")).toContainText("9 / 9")
      await filter.click()
      const section = page
        .getByRole("dialog")
        .locator("section")
        .filter({ hasText: "Native Pricing Account" })
      await expect(section).toContainText("9 selected / 9")
      const groupPicker = section.getByRole("combobox")
      await groupPicker.click()
      await page.locator("[cmdk-input]:visible").fill("AWS Bedrock-I")
      await page.getByRole("option", { name: /AWS Bedrock-I/ }).click()
      await page.keyboard.press("Escape")
      await expect(groupPicker).toBeFocused()
      await expect(section).toContainText("8 selected / 9")
      await expect(
        page
          .getByRole("dialog")
          .locator("section")
          .filter({ hasText: "Another Account" }),
      ).toContainText("1 selected / 1")
      await capture("excluded", page.getByRole("dialog"))
      await page.keyboard.press("Escape")
      // A closing filter can still consume Escape until focus returns.
      await expect(filter).toBeFocused()
      const directory = card.getByRole("group", {
        name: "Model group",
        exact: true,
      })
      await expect(target).toHaveCount(0)
      await expect(directory.getByRole("status")).toContainText("8 / 8")
      await expect(
        directory.getByRole("button", { name: /Supply IDs/ }),
      ).toBeHidden()
      await capture("filtered")
      await directory.getByRole("searchbox").fill("aws")
      await expect(directory.getByText("No results found")).toBeVisible()
      await page.keyboard.press("Tab")
      await page.keyboard.press("Tab")
      await expect(
        directory.getByRole("button", { name: "Clear" }),
      ).toBeFocused()
      await page.keyboard.press("Escape")
      await expect(input).toBeFocused()
      await expect(input).toHaveValue("")
      await page.keyboard.press("Escape")
      await expect(
        directory.getByRole("button", { name: /Expand all.*8/ }),
      ).toBeFocused()
      await filter.click()
      await section.getByText("Select all", { exact: true }).click()
      await expect(section).toContainText("9 selected / 9")
      await page.keyboard.press("Escape")
      await expect(filter).toBeFocused()
      await expand.click()
      await directory.getByRole("searchbox").fill("aws")
      await expect(
        directory.getByRole("button", { name: "AWS Bedrock-I" }),
      ).toBeVisible()
      await capture("restored")
    },
  )

async function seedModelListAccount(
  context: BrowserContext,
  models: ModelPricing[],
  groups: Record<string, { desc: string; ratio: number }> = {
    default: { desc: "Default", ratio: 1 },
  },
  other?: string,
) {
  const serviceWorker = await getServiceWorker(context)
  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "native-pricing-account",
      site_name: "Native Pricing Account",
      site_url: MODEL_LIST_URL,
      account_info: {
        id: "51",
        username: "model-user",
        access_token: "model-token",
      },
    }),
    ...(other
      ? [
          createStoredAccount({
            id: "other",
            site_name: "Another Account",
            site_url: other,
          }),
        ]
      : []),
  ])
  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_URL,
    models: models.map((model) => model.model_name),
    pricingModels: models,
    groups,
  })
}

async function prepareVisualCapture(
  page: Parameters<typeof captureVisualViews>[0]["page"],
) {
  await page.mouse.move(0, 0)
  await page.evaluate(() => {
    ;(document.activeElement as HTMLElement | null)?.blur()
  })
}

function model(
  modelName: string,
  overrides: Partial<ModelPricing> = {},
): ModelPricing {
  return {
    model_name: modelName,
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    completion_ratio: 1,
    enable_groups: ["default"],
    supported_endpoint_types: [],
    ...overrides,
  }
}

function nativeUnitModel(
  modelName: string,
  overrides: Partial<ModelPricing>,
): ModelPricing & { billing_mode: "tiered_expr" } {
  return {
    ...model(modelName, overrides),
    billing_mode: "tiered_expr",
  }
}

const pointsPerImage = {
  asset: {
    kind: "quota" as const,
    id: "native-points",
    label: "Points",
    displayScale: 1,
    displayLabel: "points",
  },
  meter: "image" as const,
  unit: "image" as const,
  amount: 12,
  per: 1,
}

const nativeMeterRates = [
  { meter: "input", unit: "token", amount: 2, per: 1_000_000 },
  { meter: "output", unit: "token", amount: 8, per: 1_000_000 },
  { meter: "cacheRead", unit: "token", amount: 0.5, per: 1_000_000 },
  { meter: "videoSeconds", unit: "second", amount: 3, per: 1 },
  { meter: "characters", unit: "character", amount: 2, per: 1_000 },
  { meter: "pages", unit: "page", amount: 4, per: 1 },
  {
    meter: "outputMegapixels",
    unit: "megapixel",
    amount: 5,
    per: 1,
  },
  { meter: "searchUnits", unit: "search-unit", amount: 1, per: 1 },
].map((rate) => ({
  asset: pointsPerImage.asset,
  ...rate,
})) as PublishedUnitPrice[]

const nativeOnlyPriceMetadata = {
  source: MODEL_PRICE_SOURCE_KINDS.PROVIDER_CATALOG,
  precision: MODEL_PRICE_PRECISION_KINDS.EXACT,
}

test("renders native unit pricing variants", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const names = [
    "normal-currency",
    "native-price-only",
    "currency-and-native-price",
    "very-small-currency",
    "unknown-unit",
    "explicit-zero-currency",
    "native-cny-currency",
    "multiple-native-meters",
  ]
  const models: ModelPricing[] = [
    model(names[0]!),
    nativeUnitModel(names[1]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [pointsPerImage],
    }),
    model(names[2]!, {
      publishedUnitPrices: [pointsPerImage],
    }),
    nativeUnitModel(names[3]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 0.0000001,
          per: 1_000_000,
        },
      ],
    }),
    nativeUnitModel(names[4]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "image",
          unit: "fortnight",
          amount: 2,
          per: 1,
        } as unknown as PublishedUnitPrice,
      ],
    }),
    nativeUnitModel(names[5]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "USD" },
          meter: "input",
          unit: "token",
          amount: 0,
          per: 1_000_000,
        },
      ],
    }),
    nativeUnitModel(names[6]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: [
        {
          asset: { kind: "currency", code: "CNY" },
          meter: "outputImage",
          unit: "image",
          amount: 0.25,
          per: 1,
        },
      ],
    }),
    nativeUnitModel(names[7]!, {
      model_ratio: 0,
      completion_ratio: 0,
      price_metadata: nativeOnlyPriceMetadata,
      publishedUnitPrices: nativeMeterRates,
      publishedOffers: [
        {
          scope: { kind: "reference", id: "image", label: "Image offer" },
          billingType: 0,
          publishedUnitPrices: [pointsPerImage],
        },
        {
          scope: { kind: "reference", id: "video", label: "Video offer" },
          billingType: 0,
          publishedUnitPrices: [
            {
              ...pointsPerImage,
              meter: "videoSeconds",
              unit: "second",
              amount: 4,
            },
          ],
        },
      ],
    }),
  ]

  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, models)
  await page.setViewportSize({ width: 1440, height: 2200 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "native-pricing-account" },
    expectations: {
      sourceLabel: "Native Pricing Account",
      totalModels: models.length,
      modelNames: names,
    },
  })

  for (const name of names)
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible()
  const normalCurrencyCard = page.locator('[data-slot="card"]').filter({
    has: page.getByRole("heading", { name: "normal-currency", exact: true }),
  })
  await expect(normalCurrencyCard.getByText(/Request/)).toHaveCount(0)
  await expect(page.getByText(/12 points \/ image/)).toHaveCount(2)
  await expect(page.getByText("Image offer", { exact: true })).toHaveCount(0)
  await expect(page.getByText(/\$0\.0000001\/M/)).toBeVisible()
  await expect(page.getByText(/\$0\/M/)).toBeVisible()
  await expect(page.getByText(/¥0\.25 \/ image/)).toBeVisible()
  await expect(page.getByText(/3 points \/ s/)).toBeVisible()
  await expect(page.getByText(/0\.002 points \/ character/)).toBeVisible()
  await expect(page.getByText(/4 points \/ page/)).toBeVisible()
  await expect(page.getByText(/5 points \/ megapixel/)).toBeVisible()
  await expect(page.getByText(/1 points \/ unit/)).toBeVisible()
  await expect(
    page.getByText("Unrecognized pricing unit", { exact: true }),
  ).toBeVisible()
  await expect(page.getByText(/fortnight|undefined/)).toHaveCount(0)
  await expect(
    page.getByText("Pricing data has not been retrieved yet.", { exact: true }),
  ).toHaveCount(0)

  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })

  await openModelListEditor(page, "view")
  const currency = page.getByRole("combobox", { name: "Price currency" })
  await currency.click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await expect(currency).toHaveText("CNY (¥)")
  await closeModelListEditor(page)
  await expect(page.getByText(/¥14\.00\/M/).first()).toBeVisible()
  await expect(page.getByText(/¥0\.0000007\/M/)).toBeVisible()
  await expect(page.getByText(/¥0\/M/)).toBeVisible()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states-cny",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })

  const chinesePage = await context.newPage()
  await forceExtensionLanguage(chinesePage, "zh-CN")
  await chinesePage.goto(page.url())
  await chinesePage.setViewportSize({ width: 390, height: 2200 })
  await expect(chinesePage.getByText(/¥0\.25 \/ 张/)).toBeVisible()
  await expect(
    chinesePage.getByText("计费单位未识别", { exact: true }),
  ).toBeVisible()
  await chinesePage
    .getByRole("textbox", { name: "搜索模型" })
    .fill("multiple-native-meters")
  await expect(
    chinesePage.getByRole("heading", {
      name: "multiple-native-meters",
      exact: true,
    }),
  ).toBeVisible()
  await prepareVisualCapture(chinesePage)
  await captureVisualViews({
    page: chinesePage,
    ready: chinesePage.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-states-zh-narrow",
    extensionDir,
    views: [{ id: "zh-narrow", width: 390, height: 2200, theme: "light" }],
    useConfiguredViews: false,
  })
  await chinesePage.close()

  await page
    .getByRole("button", { name: "View 2 offers", exact: true })
    .first()
    .click()
  await expect(page.getByText("Image offer", { exact: true })).toBeVisible()
  await expect(page.getByText("Video offer", { exact: true })).toBeVisible()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-expanded-offers",
    extensionDir,
    views: [{ id: "expanded", width: 1440, height: 2200, theme: "light" }],
  })

  const sortBy = page.getByRole("combobox").filter({ hasText: "Default Order" })
  await sortBy.click()
  await page
    .getByRole("option", { name: "Price: Low to High", exact: true })
    .click()
  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .first()
    .click()
  await openModelListEditor(page, "scenario")
  await expect(
    page.getByRole("heading", { name: "Compare model prices" }),
  ).toBeVisible()
  await closeModelListEditor(page)
  await expect(
    page.getByRole("heading", { name: "currency-and-native-price", level: 2 }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "native-price-only", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "unknown-unit", exact: true }),
  ).toBeVisible()
  const nativeOnlyComparison = page.getByRole("region", {
    name: /native-price-only/,
  })
  await expect(nativeOnlyComparison).toContainText("image")
  await expect(nativeOnlyComparison).not.toContainText(
    /Token-based billing|No usable rate is available for (Input|Output)/,
  )
  const unknownUnitComparison = page.getByRole("region", {
    name: /unknown-unit/,
  })
  await expect(unknownUnitComparison).toContainText("Unrecognized pricing unit")
  await expect(unknownUnitComparison).not.toContainText(
    /Token-based billing|No usable rate is available for (Input|Output)/,
  )
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-compare-sorted",
    extensionDir,
    views: [
      { id: "light", width: 1440, height: 2200, theme: "light" },
      { id: "dark", width: 1440, height: 2200, theme: "dark" },
    ],
  })
})

test("shows complete route schedules in expanded price comparison", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const conditionalRoutePlan = {
    usageMode: "tokens" as const,
    groupMultiplier: "included" as const,
    rates: {
      input: {
        amount: 2,
        currency: "USD" as const,
        unit: "token" as const,
        per: 1_000_000,
      },
      output: {
        amount: 8,
        currency: "USD" as const,
        unit: "token" as const,
        per: 1_000_000,
      },
    },
    rules: [
      {
        id: "long-context",
        conditions: [
          {
            kind: "range" as const,
            axis: "inputTokens" as const,
            min: 128_000,
          },
        ],
        rates: {
          input: {
            amount: 1,
            currency: "USD" as const,
            unit: "token" as const,
            per: 1_000_000,
          },
        },
      },
    ],
    source: { kind: "catalog" as const },
    issues: [],
  }
  const routeModel = model("conditional-route-model", {
    enable_groups: ["default", "economy"],
    publishedOffers: ["default", "economy"].map((id) => ({
      scope: {
        kind: "route" as const,
        id,
        label: id === "default" ? "Default route" : "Economy route",
      },
      pricingPlan: conditionalRoutePlan,
      billingType: 0 as const,
    })),
  })

  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await seedModelListAccount(context, [routeModel], {
    default: { desc: "Default", ratio: 1 },
    economy: { desc: "Economy", ratio: 1 },
  })
  await page.setViewportSize({ width: 1440, height: 1900 })
  await verifyAccountModelCatalogUsage({
    page,
    extensionId,
    account: { accountId: "native-pricing-account" },
    expectations: {
      sourceLabel: "Native Pricing Account",
      totalModels: 1,
      modelNames: [routeModel.model_name],
    },
  })

  await page
    .getByRole("button", { name: "Compare Prices", exact: true })
    .click()
  await expect(
    page.getByRole("heading", { name: "conditional-route-model", level: 2 }),
  ).toBeVisible()
  await page.getByRole("button", { name: /^2 routes.*Expand$/ }).click()
  await openModelListEditor(page, "view")
  await page.getByRole("combobox", { name: "Price currency" }).click()
  await page.getByRole("option", { name: "CNY (¥)" }).click()
  await closeModelListEditor(page)
  await expect(page.getByText("¥20.4932").first()).toBeVisible()
  const routes = page.getByRole("region", { name: "Compare routes" })
  const current = routes
    .getByRole("listitem")
    .filter({ hasText: "Default route" })
  const economy = routes
    .getByRole("listitem")
    .filter({ hasText: "Economy route" })
  await expect(current.getByText(/128000–∞ tokens/)).toBeVisible()
  await expect(economy.getByText(/128000–∞ tokens/)).toBeHidden()
  await economy.getByText("Conditional pricing", { exact: true }).click()
  for (const route of [current, economy]) {
    const rates = route.getByRole("definition")
    await expect(rates.filter({ hasText: "CNY: ¥14.0000/M" })).toBeVisible()
    await expect(rates.filter({ hasText: "CNY: ¥56.0000/M" })).toBeVisible()
    await expect(
      route.getByText(/CNY: ¥7\.0000 \/ million tokens/),
    ).toBeVisible()
    await expect(route.getByText(/128000–∞ tokens/)).toBeVisible()
  }
  await expect(
    page.getByText("Model data loaded successfully", { exact: true }),
  ).toBeHidden()
  await prepareVisualCapture(page)
  await captureVisualViews({
    page,
    ready: page.getByTestId(MODEL_LIST_TEST_IDS.controlPanel),
    id: "native-price-route-compare-expanded",
    extensionDir,
    views: [{ id: "desktop", width: 1440, height: 1900, theme: "light" }],
  })
})
