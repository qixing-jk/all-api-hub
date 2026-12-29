import type { CDPSession, Locator, Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { THEME_ATTRIBUTES } from "~/constants/theme"
import {
  cubence,
  daya,
  grsai,
  pmEligible,
  pmPricing,
  pmSquare,
  refable,
} from "~/features/DevPanel/modelCardAccessResponses"
import {
  doneHubModels,
  hubGroups,
} from "~/features/DevPanel/modelCardProtocolResponses"
import { sharedPricingResponse } from "~/features/DevPanel/modelCardResponses"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { assertSixMeterLayout } from "~~/e2e/utils/modelCardLayout"
import { openPreviewTime } from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const user = { id: 1, username: "e2e-user" }
const pmApi = {
  site: SITE_TYPES.PMAPI,
  name: "PM-API",
  origin: "https://pmcat.top",
  model: "group-chat",
  responses: {
    "/api/me": { success: true, data: user },
    "/api/pricing": { success: true, data: pmPricing },
    "/api/token-groups": {
      success: false,
      data: null,
      message: "Groups unavailable",
    },
  },
} as const
const inheritedKeys = [
  { id: "empty", grp: "", group: "standard", supported: true },
  { id: "null", grp: null, group: "standard", supported: true },
  { id: "unsupported", grp: "", group: "other", supported: false },
] as const
const cases = [
  {
    site: SITE_TYPES.DONE_HUB,
    origin: "https://donehub.example.invalid",
    model: "claude-sonnet-4-5",
    responses: {
      "/api/user_group_map": {
        success: true,
        data: {
          standard: { symbol: "standard", ratio: 0.035 },
          plus: { symbol: "plus", ratio: 0.05 },
        },
      },
      "/api/available_model": {
        success: true,
        data: {
          "claude-sonnet-4-5": {
            groups: ["standard", "plus"],
            owned_by: "Anthropic",
            price: {
              type: "tokens",
              input: 1.5,
              output: 7.5,
              model: "claude-sonnet-4-5",
              channel_type: 1,
              locked: false,
              extra_ratios: { cached_tokens: 0.1 },
            },
          },
        },
      },
    },
  },
  {
    site: SITE_TYPES.DONE_HUB,
    origin: "https://donehub.example.invalid",
    model: "long-context",
    conditional: true,
    responses: {
      "/api/user_group_map": { success: true, data: hubGroups },
      "/api/available_model": { success: true, data: doneHubModels },
    },
  },
  {
    site: SITE_TYPES.NEW_API,
    origin: "https://newapi.example.invalid",
    model: "time-window-model",
    conditional: true,
    responses: { "/api/pricing": sharedPricingResponse("timed") },
  },
  pmApi,
  ...inheritedKeys.map((inherited) => ({
    ...pmApi,
    inherited,
    responses: {
      ...pmApi.responses,
      "/api/me": { success: true, data: { ...user, group: inherited.group } },
      "/api/pricing": {
        success: true,
        data: {
          ...pmPricing,
          models: pmPricing.models.map((row) => ({
            ...row,
            available: inherited.supported,
          })),
        },
      },
    },
  })),
  {
    site: SITE_TYPES.PMPLAN,
    name: "PM-Plan",
    origin: "https://plan.pmcat.top",
    model: "plan-chat",
    cookie: "pmplan_session",
    responses: {
      "/api/me": { user },
      "/api/models": pmEligible,
      "/api/model-square": pmSquare,
    },
  },
  {
    site: SITE_TYPES.CUBENCE,
    origin: "https://cubence.com",
    model: "shared-chat",
    cookie: "token",
    responses: {
      "/api/v1/auth/me": { user: { ...user, active: true } },
      "/api/model-plaza": cubence.plaza,
      "/api/v1/share-groups/available": cubence.groups,
    },
  },
  {
    site: SITE_TYPES.DAYA,
    origin: "https://api.dayaai.com",
    model: "discount-chat",
    cookie: "daya_sid",
    responses: {
      "/api/v1/auth/me": { code: 0, data: { ...user, balance: 4 } },
      "/api/v1/catalog/models": { code: 0, data: daya },
    },
  },
  {
    site: SITE_TYPES.REFABLE,
    origin: "https://refable.ai",
    model: "dual-price",
    cookie: "",
    responses: {
      "/api/auth/refresh": { code: 1, data: { access_token: "review-access" } },
      "/api/auth/me": {
        code: 1,
        data: { ...user, balance: "12.5", used_amount: "0" },
      },
      "/api/models/available": { code: 1, data: refable.models },
      "/api/public/config": { code: 1, data: refable.config },
    },
  },
  {
    site: SITE_TYPES.GRSAI,
    origin: "https://grsai.com",
    api: "https://eb.grsaiapi.com",
    model: "credit-image",
    responses: {
      "/client/serverGrsai/getModelList": { code: 0, data: grsai, msg: "" },
    },
  },
] as const

function pmKey(grp: string, index: number) {
  return {
    id: index + 1,
    name: grp + "-key",
    key: "sk-fixture-" + grp,
    status: 1,
    unlimited: true,
    remain_quota: 0,
    used_quota: 0,
    expired_at: -1,
    models: "",
    subnet: "",
    rpm: 0,
    grp,
    request_count: 0,
    accessed_at: 0,
    created_at: 1,
    user_id: user.id,
  }
}

async function checkPmKeySelection(
  page: Page,
  extensionDir: string,
  origin: string,
  inherited?: (typeof inheritedKeys)[number],
) {
  const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
  const runtimeKey = page.getByRole("combobox", { name: "Key", exact: true })
  const dialog = page.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialog)
  const compatible = dialog.getByRole("combobox", { name: "Compatible key" })
  const closeVerification = () =>
    page
      .getByRole("dialog", { name: "API Testing" })
      .getByRole("button", { name: "Close", exact: true })
      .last()
      .click()
  const capture = (id: string, ready: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      ready,
      id,
      beforeCapture: () =>
        page
          .getByText("Model data loaded successfully", { exact: true })
          .waitFor({ state: "hidden" }),
    })
  let items = inherited
    ? [{ ...pmKey("inherited", 0), grp: inherited.grp }]
    : ["other", "plus", "standard"].map(pmKey)
  await page.context().route(origin + "/api/tokens?*", (route) =>
    route.fulfill({
      json: { success: true, data: { items, total: items.length } },
    }),
  )
  if (inherited) {
    const { id, group, supported } = inherited
    for (const [action, button] of [
      ["api", MODEL_LIST_TEST_IDS.verifyApiButton],
      ["cli", MODEL_LIST_TEST_IDS.verifyCliSupportButton],
    ] as const) {
      await display.getByTestId(button).click()
      await runtimeKey.click()
      const option = page.getByRole("option", { name: /inherited-key/ })
      await expect(option).toBeEnabled({ enabled: supported })
      await expect(runtimeKey).toContainText(
        supported ? "inherited-key" : "Select key",
      )
      await capture(`inherited-${id}-${action}`, option)
      await page.keyboard.press("Escape")
      await closeVerification()
    }
    await display.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialogButton).click()
    if (supported) {
      await expect(compatible).toContainText("inherited-key · " + group)
      await expect(
        dialog.getByRole("button", { name: "Copy Key" }),
      ).toBeEnabled()
    } else {
      await expect(dialog).toContainText("No compatible keys for group-chat")
      await expect(compatible).toHaveCount(0)
    }
    await capture(`inherited-${id}-keys`, dialog)
    return
  }
  for (const onlyOther of [false, true]) {
    if (onlyOther) items = [pmKey("other", 0)]
    const id = onlyOther ? "other-only" : "mixed"
    await display.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton).click()
    await expect(runtimeKey).toBeEnabled()
    await runtimeKey.click()
    const other = page.getByRole("option", { name: /other-key/ })
    await expect(other).toBeVisible()
    await capture("verify-" + id, other)
    await expect(other).toBeDisabled()
    if (!onlyOther) {
      await expect(page.getByRole("option", { name: /plus-key/ })).toBeEnabled()
      await expect(
        page.getByRole("option", { name: /standard-key/ }),
      ).toBeEnabled()
    }
    await expect(runtimeKey).toContainText(
      onlyOther ? "Select key" : "plus-key",
    )
    await page.keyboard.press("Escape")
    if (onlyOther) {
      await page.getByRole("button", { name: "Open model key setup" }).click()
      await expect(dialog).toContainText("No compatible keys for group-chat")
      await dialog.getByRole("button", { name: "Close", exact: true }).click()
      await expect(
        page.getByText(/No key is available for this model's group/),
      ).toBeVisible()
      await expect(runtimeKey).toContainText("Select key")
    }
    await closeVerification()
    if (!onlyOther) {
      await display
        .getByTestId(MODEL_LIST_TEST_IDS.verifyCliSupportButton)
        .click()
      await expect(runtimeKey).toContainText("plus-key")
      await capture("cli-mixed", runtimeKey)
      await closeVerification()
    }

    await display.getByTestId(MODEL_LIST_TEST_IDS.modelKeyDialogButton).click()
    await expect(dialog).toBeVisible()
    if (onlyOther) {
      await expect(dialog).toContainText("No compatible keys for group-chat")
      await expect(dialog.getByRole("definition")).toHaveText("standard, plus")
      await expect(dialog).toContainText("Candidate groups")
      await expect(dialog).toContainText(
        "Otherwise, the editor opens so you can choose a group.",
      )
      await expect(dialog).not.toContainText(
        "This model only supports this group",
      )
      await capture("compatible-" + id, dialog)
      await expect(compatible).toHaveCount(0)
    } else {
      await compatible.click()
      await expect(page.getByRole("option", { name: /plus-key/ })).toBeVisible()
      await capture("compatible-" + id, page.getByRole("option").first())
      await expect(page.getByRole("option")).toHaveText([
        /plus-key/,
        /standard-key/,
      ])
      await page.keyboard.press("Escape")
    }
    await dialog.getByRole("button", { name: "Close", exact: true }).click()
    await expect(dialog).toBeHidden()
  }
}

type TouchPoint = { x: number; y: number }

async function dragTouch(
  cdp: CDPSession,
  start: TouchPoint,
  ...moves: TouchPoint[]
) {
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  })
  for (const point of moves) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [point],
    })
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  })
}

test.use({ isolatedProfile: true })

for (const fixture of cases) {
  const { site, origin, model, responses } = fixture
  const variant =
    "inherited" in fixture ? " inherited " + fixture.inherited.id : ""
  const suffix = "conditional" in fixture ? " conditional source" : variant
  test(`account model prices and access for ${site}${suffix}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await stubLlmMetadataIndex(context)
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount({
        id: site,
        site_type: site,
        site_name: "name" in fixture ? fixture.name : site,
        site_url: origin,
        ...("cookie" in fixture
          ? {
              authType: AuthTypeEnum.Cookie,
              account_info: { access_token: "" },
              ...(fixture.cookie
                ? { cookieAuth: { sessionCookie: fixture.cookie + "=fixture" } }
                : {}),
            }
          : {}),
      }),
    ])
    const requests = new Set<string>()
    await context.route(
      ("api" in fixture ? fixture.api : origin) + "/**",
      (route) => {
        const path = new URL(route.request().url()).pathname
        requests.add(path)
        const json = (responses as Record<string, unknown>)[path]
        return json ? route.fulfill({ json }) : route.abort()
      },
    )
    await page.goto(
      `chrome-extension://${extensionId}/options.html?accountId=${site}#models`,
    )
    const display = page.getByTestId(MODEL_LIST_TEST_IDS.modelDisplay)
    await expect(display.getByRole("heading", { name: model })).toBeVisible()
    for (const path of Object.keys(responses))
      expect(requests.has(path), path).toBe(true)
    if ("conditional" in fixture) {
      const card = display.locator('[data-slot="card"]').filter({
        has: page.getByRole("heading", { name: model }),
      })
      await captureVisualViews({
        page,
        extensionDir,
        ready: card,
        captureTarget: card,
        id: "published-" + model,
        beforeCapture: () =>
          page
            .getByText("Model data loaded successfully", { exact: true })
            .waitFor({ state: "hidden" }),
        views: [
          { id: "wide", width: 1440, height: 1100, theme: "light" },
          { id: "narrow", width: 390, height: 960, theme: "dark" },
        ],
      })
      if (site === SITE_TYPES.DONE_HUB) {
        await expect(card.getByRole("table").getByRole("row")).toHaveCount(3)
        await expect(card.getByRole("table").getByRole("cell")).toHaveCount(10)
      }
      if (site === SITE_TYPES.NEW_API) {
        const controls = page.getByRole("region", { name: "Preview prices" })
        const top = controls.getByRole("slider")
        const slider = card.getByRole("slider")
        await expect(top).toHaveCount(0)
        const time = await openPreviewTime(controls)
        await time.fill("08:30")
        await expect(top).toHaveAttribute("aria-valuenow", "510")
        await slider.press("PageUp")
        await expect(top).toHaveAttribute("aria-valuenow", "570")
        await expect(
          card.locator('[data-slot="model-rate-value"]').first(),
        ).toHaveText("$3.00/M")
        const record = async (id: string, target: Locator) =>
          captureVisualViews({
            page,
            extensionDir,
            id,
            ready: target,
            captureTarget: target,
          })
        await record("keyboard-peak", card)
        await slider.press("End")
        await expect(top).toHaveAttribute("aria-valuenow", "1439")
        await top.press("ArrowLeft")
        await expect(slider).toHaveAttribute("aria-valuenow", "1438")
        await controls.getByLabel("Preview date").fill("2026-12-16")
        await time.fill("08:59")
        await expect(slider).toHaveAttribute("aria-valuenow", "539")
        await slider.press("ArrowRight")
        await expect(
          card.locator('[data-slot="model-rate-value"]').first(),
        ).toHaveText("$3.00/M")
        await expect(controls.getByRole("combobox")).toHaveCount(0)
        await controls.getByRole("button", { name: "Fri", exact: true }).click()
        await time.fill("20:30")
        await expect(slider).toHaveAttribute("aria-valuenow", "1230")
        await expect(controls.getByLabel("Preview date")).toHaveValue(
          "2026-12-18",
        )
        await record("friday-manual", controls)
        for (const track of [top, slider]) {
          await track.scrollIntoViewIfNeeded()
          const box = (await track.boundingBox())!
          const x = (fraction: number) => box.x + fraction * box.width
          const y = box.y + 10
          await page.mouse.click(x(0.25), y)
          await expect(slider).toHaveAttribute("aria-valuenow", "360")
          await record(
            track === top ? "click-top" : "click-card",
            track === top ? controls : card,
          )
          await page.mouse.move(x(0.25), y)
          await page.mouse.down()
          await page.mouse.move(x(0.75), y, { steps: 5 })
          await page.mouse.up()
          await expect(top).toHaveAttribute("aria-valuenow", "1080")
          await record(
            track === top ? "drag-top" : "drag-card",
            track === top ? controls : card,
          )
        }
        await page.setViewportSize({ width: 390, height: 1000 })
        await expect(controls).toBeVisible()
        await expect(slider).toBeVisible()
        await page.bringToFront()
        const cdp = await page.context().newCDPSession(page)
        await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true })
        for (const track of [top, slider])
          await expect(track).toHaveCSS("touch-action", "pan-y")
        await slider.scrollIntoViewIfNeeded()
        await slider.click({ trial: true })
        const box = (await slider.boundingBox())!
        const point = (fraction: number, offsetY = 0) => ({
          x: box.x + box.width * fraction,
          y: box.y + 10 + offsetY,
        })
        await dragTouch(cdp, point(0.25), point(0.375), point(0.5))
        await expect(top).toHaveAttribute("aria-valuenow", "720")
        // Scrolling past a time scale must not enter a different price window.
        await dragTouch(cdp, point(0.25), point(0.25, -4), point(0.25, -60))
        await expect(top).toHaveAttribute("aria-valuenow", "720")
        await record("touch-noon", card)
        await record("mobile-clock", controls)
        // Keep tracking the finger past the first move across the weekday row.
        const weekday = (name: string) => controls.getByRole("button", { name })
        await weekday("Mon").scrollIntoViewIfNeeded()
        const weekdayCenter = async (name: string) => {
          const { x, y, width, height } = (await weekday(name).boundingBox())!
          return { x: x + width / 2, y: y + height / 2 }
        }
        await dragTouch(
          cdp,
          await weekdayCenter("Mon"),
          await weekdayCenter("Tue"),
          await weekdayCenter("Wed"),
        )
        await expect(controls.getByLabel("Preview date")).toHaveValue(
          "2026-12-16",
        )
        await expect(slider).toHaveAttribute("aria-valuenow", "720")
        await record("touch-weekday", controls)
        await cdp.detach()
        await page.setViewportSize({ width: 1440, height: 1100 })
        await controls.getByRole("button", { name: "Back to now" }).click()
        await expect(controls).toContainText("Now")
      }
      await display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
      const source = display
        .locator('li[aria-current="true"]')
        .getByRole("link", { name: "View pricing source" })
      await expect(source).toHaveCount(1)
      await source.click({ trial: true, timeout: 3500 })
      await display
        .getByRole("button", { name: "View quote for priority" })
        .click()
      await expect(display).toContainText("Locked · priority")
      await source.click({ trial: true, timeout: 3500 })
      return
    }
    if ("inherited" in fixture) {
      await expect(display).toContainText("Availability unconfirmed")
      await page.setViewportSize({ width: 1280, height: 1000 })
      await checkPmKeySelection(page, extensionDir, origin, fixture.inherited)
      return
    }
    if (site === SITE_TYPES.PMAPI)
      await display.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
    await captureVisualViews({
      page,
      extensionDir,
      ready: display,
      captureTarget: display,
      beforeCapture: () =>
        page
          .getByText("Model data loaded successfully", { exact: true })
          .waitFor({ state: "hidden" }),
      id:
        site === SITE_TYPES.PMAPI
          ? "account-candidate"
          : site === SITE_TYPES.PMPLAN
            ? "account-plan"
            : "account-" + site,
    })
    const verify = display.getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton)
    if (site === SITE_TYPES.DAYA) await expect(verify).toHaveCount(0)
    else await expect(verify.first()).toBeEnabled()
    switch (site) {
      case SITE_TYPES.DONE_HUB: {
        await page.setViewportSize({ width: 1536, height: 1400 })
        const card = display
          .locator('[data-slot="card"]')
          .filter({ has: page.getByRole("heading", { name: model }) })
        await expect(card.getByText(/standard.*0\.035/)).toHaveCount(1)
        await card.getByRole("button", { name: /plus.*\+43%/ }).click()
        await card
          .getByRole("button", { name: "2 groups · Price details Expand" })
          .click()
        await expect(card).toContainText("Locked · plus")
        await assertSixMeterLayout(card)
        await card.getByRole("button", { name: "Restore auto" }).click()
        await expect(card).toContainText("Auto · standard")
        break
      }
      case SITE_TYPES.PMAPI:
        await expect(display).toContainText("Availability unconfirmed")
        await expect(display.getByText(/^Candidate groups/)).toHaveCount(1)
        await expect(display).not.toContainText(
          /Current usable groups|Best Group/,
        )
        await expect(display).toContainText("$2.00")
        await page.setViewportSize({ width: 1280, height: 1200 })
        await captureVisualViews({
          page,
          extensionDir,
          ready: display,
          captureTarget: display,
          id: "account-candidate-expanded",
        })
        await checkPmKeySelection(page, extensionDir, origin)
        break
      case SITE_TYPES.PMPLAN:
        await expect(display).toContainText("Estimated channel minimum")
        await expect(display).toContainText("Currently unavailable")
        await forceExtensionLanguage(page, "de")
        await seedUserPreferences(await getServiceWorker(context), {
          themeMode: "dark",
          appearance: { density: "comfortable" },
        })
        await page.setViewportSize({ width: 390, height: 1600 })
        await page.reload()
        await expect(page.locator("html")).toHaveAttribute(
          THEME_ATTRIBUTES.DENSITY,
          "comfortable",
        )
        await expect(display).toContainText("Geschätzter Kanal-Mindestpreis")
        await display
          .getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
          .last()
          .click()
        await expect(
          display.getByText(/Kanal-Mindestpreis/).last(),
        ).toBeVisible()
        expect(
          await display.evaluate((node) => node.scrollWidth - node.clientWidth),
        ).toBeLessThanOrEqual(1)
        await captureVisualViews({
          page,
          extensionDir,
          ready: display,
          captureTarget: display,
          beforeCapture: () =>
            page
              .getByText("Modelldaten erfolgreich geladen", { exact: true })
              .waitFor({ state: "hidden" }),
          id: "account-plan-dark-de",
        })
        break
      case SITE_TYPES.CUBENCE:
        await expect(display).toContainText("$6.00/M")
        await expect(
          display.getByText(
            /Some billing rules cannot currently be calculated/,
          ),
        ).toHaveCount(2)
        break
      case SITE_TYPES.DAYA:
        await expect(display).toContainText("$8.00/M")
        await expect(display).toContainText("No fixed unit price")
        break
      case SITE_TYPES.GRSAI:
        await expect(display).toContainText("$0.0500 / call")
        await expect(display).toContainText("No fixed unit price")
        break
      case SITE_TYPES.REFABLE:
        await expect(display).toContainText(
          "Request price (per-request groups only)",
        )
        await expect(display).toContainText("$0.25 / request")
        break
    }
  })
}
