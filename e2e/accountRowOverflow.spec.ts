import { THEME_ATTRIBUTES } from "~/constants/theme"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { createDefaultAccountStorageConfig } from "~/services/accounts/editing/accountDefaults"
import { STORAGE_KEYS } from "~/services/core/storageKeys"
import { SiteHealthStatus } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { finishColorTransitions } from "~~/e2e/utils/colorContrast"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  setPlasmoStorageValue,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

test("pinned account rows never create an inner vertical scrollbar", async ({
  page,
  context,
  extensionId,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "light" })
  await setPlasmoStorageValue(worker, STORAGE_KEYS.ACCOUNTS, {
    ...createDefaultAccountStorageConfig(),
    accounts: [
      createStoredAccount({
        id: "pinned",
        site_name:
          "Pinned account with a long name that must stay inside its column",
        health: { status: SiteHealthStatus.Warning },
      }),
    ],
    pinnedAccountIds: ["pinned"],
  })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId("pinned"))
  const pin = row.getByRole("button", { name: "Unpin account", exact: true })
  const health = row.getByRole("button", {
    name: "Click to refresh health status",
    exact: true,
  })
  await expect(pin).toBeVisible()
  for (const dark of [false, true]) {
    await page
      .locator("html")
      .evaluate((el, value) => el.classList.toggle("dark", value), dark)
    for (const density of ["default", "compact", "comfortable"]) {
      await page
        .locator("html")
        .evaluate((el, args) => el.setAttribute(args.attribute, args.density), {
          attribute: THEME_ATTRIBUTES.DENSITY,
          density,
        })
      for (const width of [1280, 740, 390, 320]) {
        await page.setViewportSize({ width, height: 900 })
        for (const interaction of ["idle", "hover", "focus"]) {
          if (interaction === "idle") {
            await pin.blur()
            await page.mouse.move(0, 0)
          } else if (interaction === "hover") {
            await health.hover()
          } else {
            await pin.focus()
          }
          await finishColorTransitions(row)
          const scrollbars = await row.evaluate((root) =>
            [...root.querySelectorAll<HTMLElement>("*")].flatMap((el) => {
              const style = getComputedStyle(el)
              if (
                !["auto", "scroll"].includes(style.overflowY) ||
                el.clientHeight === 0 ||
                el.scrollHeight <= el.clientHeight
              )
                return []
              return [
                {
                  className: el.className,
                  overflowY: style.overflowY,
                  height: el.clientHeight,
                  scrollHeight: el.scrollHeight,
                },
              ]
            }),
          )
          expect(
            scrollbars,
            `${dark} ${density} ${width} ${interaction}`,
          ).toEqual([])
          await expect(pin).toBeVisible()
          await expect(row.getByTestId(ids.rowOpenButton)).toBeVisible()
        }
        // Compact rows move actions below the site name. Neither layout may overlap.
        const name = await row.getByTestId(ids.rowOpenButton).boundingBox()
        const action = await row.getByTestId(ids.rowCopyKeyButton).boundingBox()
        expect(
          name!.x + name!.width <= action!.x ||
            name!.y + name!.height <= action!.y,
        ).toBe(true)
        await pin.blur()
        await page.mouse.move(0, 0)
        if (process.env.AAH_VISUAL_CAPTURE_DIR)
          await row.screenshot({
            path: testInfo.outputPath(
              `${dark}-${density}-${width}-pinned-row.png`,
            ),
          })
      }
    }
  }
  await pin.click()
  await expect(pin).toHaveCount(0)
})

test("native quota balances match monetary balance typography and control size", async ({
  page,
  context,
  extensionId,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "light", currencyType: "USD" })
  await setPlasmoStorageValue(worker, STORAGE_KEYS.ACCOUNTS, {
    ...createDefaultAccountStorageConfig(),
    accounts: [
      createStoredAccount({
        id: "font-money",
        site_name: "Money balance",
        account_info: { quota: 11000000 },
      }),
      createStoredAccount({
        id: "font-token",
        site_name: "Token balance",
        account_info: {
          nativeBalance: {
            unit: "quota",
            total: 22000000,
            asset: {
              id: "test:token",
              label: "Token",
              displayScale: 1000000,
              displayLabel: "M Token",
            },
          },
        },
      }),
    ],
  })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)
  const money = page
    .getByTestId(getAccountManagementListItemTestId("font-money"))
    .getByRole("button", { name: /\$22\.00/ })
  const token = page
    .getByTestId(getAccountManagementListItemTestId("font-token"))
    .getByRole("button", { name: /22 M Token/ })
  await expect(money).toContainText("$22.00")
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    await page.mouse.move(0, 0)
    const metrics = await Promise.all(
      [money, token].map((el) =>
        el.evaluate((node) => {
          const style = getComputedStyle(node)
          return {
            fontSize: style.fontSize,
            fontWeight: style.fontWeight,
            lineHeight: style.lineHeight,
            padding: style.padding,
            height: node.getBoundingClientRect().height,
          }
        }),
      ),
    )
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      await page.screenshot({
        path: testInfo.outputPath(`balance-font-${width}.png`),
        animations: "disabled",
      })
    expect(metrics[1], `native balance at ${width}px`).toEqual(metrics[0])
  }
})
