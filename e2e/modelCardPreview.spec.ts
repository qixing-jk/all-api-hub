import type { Locator, Page } from "@playwright/test"

import {
  modelCardScenarios,
  MODEL_CARD_SCENARIO_IDS as SCENARIO,
  type ModelCardSample,
  type ModelCardScenario,
} from "~/features/DevPanel/modelCardScenarios"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { SITE_TYPES } from "~/services/accountSiteDefinitions/identifiers"
import { DEV_UNLOCK_KEY } from "~/services/devBridge/contracts"
import { PRODUCT_ANNOUNCEMENT_REMOTE_URL } from "~/services/productAnnouncements/remoteFeed"
import { test as base, expect } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  stubIsolatedPreviewNetwork,
} from "~~/e2e/utils/commonUserFlows"
import {
  assertModelCardFrame,
  assertModelQuoteLayout,
  modelCardCases,
  type LayoutSample,
} from "~~/e2e/utils/modelCardLayout"
import {
  assertModelDisclosure,
  disclosureOffset,
} from "~~/e2e/utils/modelListDisclosure"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

/** The workbench action excludes each directory's numbered expansion button. */
function expandAllCards(preview: Locator) {
  return preview.getByRole("button", { name: "Expand all", exact: true })
}

// Independent expectations for every packet, including deliberately empty ones.
const expectedModels = {
  "six-groups": ["six-group-chat"],
  route: ["gpt-image-2"],
  detail: ["openai/gpt-4o"],
  "new-api": ["claude-sonnet-4-5"],
  sub2api: ["gpt-5-mini"],
  relay: ["gpt-4o-mini", "gpt-4o"],
  "relay-error": ["gpt-4o-mini"],
  reference: ["gpt-5.6-sol"],
  ids: ["gpt-5-codex"],
  ratios: ["ratio-model"],
  direct: ["direct-model"],
  requests: ["request-model"],
  cache: ["cache-model"],
  vo: ["ratio-model"],
  super: ["request-model"],
  neo: ["cache-model"],
  wong: ["direct-model"],
  fallback: ["ratio-model"],
  unresolved: ["expression-model"],
  meters: ["peak-token", "image-count", "duration", "no-price"],
  rightcode: ["channel-model"],
  foxcode: ["channel-token"],
  "pm-candidates": ["group-chat"],
  "pm-empty": ["group-chat"],
  "pm-unknown": ["group-chat"],
  "pm-unpriced": ["group-chat"],
  cubence: ["shared-chat", "shared-schedule", "shared-tier"],
  apione: ["square-chat", "square-video"],
  daya: ["discount-chat", "image-only"],
  refable: ["dual-price"],
  pmplan: ["plan-chat", "plan-pro"],
  qulink: ["gpt-5.6", "image"],
  grsai: ["credit-image", "variable-video"],
  vapi: ["group-names"],
  apiyi: ["context-tiers"],
  shell: ["context-tiers"],
  laozhang: ["context-tiers"],
  rix: ["media-token"],
  onehub: ["dual-call"],
  donehub: ["long-context"],
  "sub-image": ["image-size", "estimate-only"],
  "sub-missing": ["gpt-5-mini"],
  "sub-ids": ["gpt-5-mini"],
  krill: ["routed-token"],
  aihubmix: ["daily-window"],
  aiml: ["tools/model"],
  vercel: ["video-conditional"],
  teamo: ["reference-token"],
  "reference-text": ["custom-terms"],
  freemodel: ["free-chat"],
  routerpark: ["park-chat"],
  weiwan: ["storefront-call"],
  dahl: ["dahl-model"],
  emrank: ["example/embedding"],
  xiaoen: ["credit-call", "unlisted-model"],
  specs: ["demo/specs", "demo/empty"],
  personal: ["demo/private"],
  "public-retry": ["demo/public"],
  gptgod: ["demo/credits"],
  nano: ["demo/omni"],
  kimi: ["kimi-k2.6"],
  global: ["kimi-k2.6"],
  requesty: ["demo/per-token"],
  novita: ["demo/direct", "demo/no-output", "demo/no-input"],
  timed: ["time-window-model"],
  empty: [],
} satisfies Record<ModelCardSample, string[]>

const hasLayout = (id: ModelCardSample): id is LayoutSample =>
  id in modelCardCases

/** Each phase opens its own extension profile and checks the same isolation guarantees. */
async function createPreviewSession(
  page: Page,
  extensionId: string,
  extensionDir: string,
) {
  const context = page.context()
  await forceExtensionLanguage(page, "en")
  const calls = await stubIsolatedPreviewNetwork(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1536, height: 1550 })
  await page.goto(`chrome-extension://${extensionId}/options.html#models`)
  const list = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(list).toBeVisible()
  const open = page.getByRole("button", { name: "Dev: Open dev panel" })
  // Development builds permanently enable the panel. The default test
  // build must still demonstrate the locked state and explicit unlock.
  if (process.env.AAH_E2E_DIAGNOSTICS !== "1") {
    await expect(open).toHaveCount(0)
    await page.evaluate(
      (key) => localStorage.setItem(key, "true"),
      DEV_UNLOCK_KEY,
    )
    await page.reload()
  }
  await expect(list).toBeVisible()
  const panel = page.getByRole("dialog", { name: "Dev panel", exact: true })
  const preview = page.getByRole("region", { name: "Model card preview" })
  const cards = preview.locator('[data-slot="card"]')
  await expect(open).toBeVisible()
  const pages = context.pages().length

  const directory = preview.getByRole("navigation", { name: "Site directory" })
  const shape = async (id: string) => {
    const group = directory
      .locator("details")
      .filter({ hasText: "Show shape " + id })
    if ((await group.getAttribute("open")) === null)
      await group.locator("summary").click()
    await group.getByRole("button", { name: "Show shape " + id }).click()
  }
  const site = async (name: string) => {
    const button = directory.getByRole("button", {
      name,
      exact: true,
      includeHidden: true,
    })
    if (!(await button.isVisible()))
      await button.locator("xpath=ancestor::details/summary").click()
    await button.click()
  }
  const sample = (id: ModelCardSample) =>
    preview.locator(`[data-sample="${id}"]`)
  const assertUnsupported = async () => {
    const unresolved = sample("unresolved")
    await expect(unresolved).toContainText(
      "Some billing rules cannot currently be calculated",
    )
    await expect(unresolved).not.toContainText(
      /not been retrieved|free|\$0(?:\.0+)?(?:\D|$)|Item prices|Base rates/i,
    )
    await expect(
      unresolved.getByText("View pricing source", { exact: true }),
    ).toHaveAttribute("aria-disabled", "true")
  }

  const captureSample = (id: string, target: ReturnType<typeof sample>) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: target,
      captureTarget: target,
      id: "model-preview-" + id,
    })

  const openScenario = async ({ label: name, id }: ModelCardScenario) => {
    const shortcut =
      id === SCENARIO.ROUTES ||
      id === SCENARIO.TOKENS ||
      id === SCENARIO.DETAILS
    if (shortcut) {
      await preview.getByRole("button", { name, exact: true }).click()
      return
    }
    await open.click()
    const action = panel.getByRole("button", {
      name,
      exact: true,
    })
    await expect(action).toBeVisible()
    if (id === SCENARIO.CHANNELS) {
      await captureVisualViews({
        page,
        extensionDir,
        ready: action,
        captureTarget: panel,
        id: "model-card-tools",
      })
    }
    await action.click()
    await expect(panel).toBeHidden()
    await expect(preview).toBeVisible()
    await expect(
      preview.getByText("MOCK · Simulated responses in production cards"),
    ).toBeVisible()
    if (id === SCENARIO.MIXED) {
      const count = preview.getByRole("status")
      await expect(count).toContainText(
        "66/66 scenarios loaded · 81 cards · 50/50 applicable sites · 0 missing · 0 failed · 10 not applicable",
      )
    }
  }
  const checkInventory = async (samples: readonly ModelCardSample[]) => {
    const expected = samples.flatMap((id) => expectedModels[id])
    await expect(cards).toHaveCount(expected.length)
    await expect(preview.getByRole("article")).toHaveCount(expected.length)
    for (const sample of samples) {
      const packets = preview.locator(`[data-sample="${sample}"]`)
      await expect(packets.locator('[data-slot="card"]')).toHaveCount(
        expectedModels[sample].length,
      )
      for (const [index, model] of expectedModels[sample].entries()) {
        const packet = packets.nth(index)
        await expect(packet.getByText("MOCK", { exact: true })).toBeVisible()
        await expect(packet.getByText(model, { exact: true })).toBeVisible()
        await expect(
          packet.getByRole("button", { name: "Copy model name" }),
        ).toBeDisabled()
      }
    }
  }
  const openMixed = async () => {
    const mixed = modelCardScenarios.find(
      (scenario) => scenario.id === SCENARIO.MIXED,
    )!
    await openScenario(mixed)
    return mixed.samples
  }
  const assertIsolation = () => {
    expect(context.pages()).toHaveLength(pages)
    expect(calls).toEqual([])
  }
  return {
    preview,
    cards,
    list,
    directory,
    shape,
    site,
    sample,
    assertUnsupported,
    captureSample,
    openScenario,
    openMixed,
    checkInventory,
    assertIsolation,
  }
}

const test = base.extend<{
  previewSession: Awaited<ReturnType<typeof createPreviewSession>>
}>({
  previewSession: async ({ page, extensionId, extensionDir }, run) => {
    const session = await createPreviewSession(page, extensionId, extensionDir)
    await run(session)
    session.assertIsolation()
  },
})
test.use({ isolatedProfile: true })
test.describe.configure({ timeout: 120_000 })

test("previews model cards across site types without saved accounts", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, cards, openScenario, checkInventory } = previewSession
  for (const scenario of modelCardScenarios) {
    const { label: name, samples, id } = scenario
    await openScenario(scenario)
    if (id !== SCENARIO.MIXED) await checkInventory(samples)
    if (id === SCENARIO.CHANNELS || id === SCENARIO.BOUNDARIES) continue
    if (id === SCENARIO.MIXED) {
      await page.setViewportSize({ width: 1536, height: 7500 })
      await captureVisualViews({
        page,
        extensionDir,
        ready: preview,
        captureTarget: preview,
        id: "model-preview-collapsed",
      })
      await page.setViewportSize({ width: 1536, height: 1550 })
    }
    for (const sample of samples) {
      if (!hasLayout(sample)) continue
      const card = preview.locator(
        `[data-sample="${sample}"] [data-slot="card"]`,
      )
      const { site, model, summary } = modelCardCases[sample]
      await expect(card).toContainText(site)
      await expect(card).toContainText(model)
      const toggle = card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      if (id !== SCENARIO.MIXED) {
        await captureVisualViews({
          page,
          extensionDir,
          ready: card,
          captureTarget: card.locator(".."),
          id: `model-preview-${sample}-collapsed`,
        })
      }
      await expect(toggle).toHaveAccessibleName(`${summary} Expand`)
      await assertModelDisclosure(card, false)
      await test.step(`${name} / ${site} / disclosure and summary`, () =>
        assertModelCardFrame(card, sample))
      const offset = await disclosureOffset(card)
      await toggle.press("Enter")
      await expect(toggle).toHaveAttribute("aria-expanded", "true")
      await expect(toggle).toHaveAccessibleName(`${summary} Collapse`)
      const disclosure = await assertModelDisclosure(card, true)
      await expect(disclosure).toBeFocused()
      await test.step(`${name} / ${site} / expanded quotes`, () =>
        assertModelQuoteLayout(disclosure, sample))
      expect(await disclosureOffset(card)).toBeCloseTo(offset, 0)
      if (id === SCENARIO.DETAILS && sample === "detail") {
        // Constrain only the outer fixture. Read the real disclosure width
        // after border and padding so each breakpoint is tested exactly.
        const host = card.locator("..")
        const row = disclosure.getByRole("group", { name: "Base rates" })
        const inset =
          (await host.boundingBox())!.width - (await row.boundingBox())!.width
        for (const width of [543, 544, 545, 719, 720, 721]) {
          await test.step(`Disclosure content at ${width}px`, async () => {
            await host.evaluate((node, w) => {
              node.style.maxWidth = w + "px"
            }, width + inset)
            expect((await row.boundingBox())!.width).toBe(width)
            await assertModelQuoteLayout(disclosure, sample)
            await assertModelDisclosure(card, true)
          })
        }
        await host.evaluate((node) => node.style.removeProperty("max-width"))
      }
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-expanded", "true")
    }
    if (id === SCENARIO.ROUTES) {
      await expect(preview).toContainText("Image input tokens")
      await preview
        .getByRole("listitem")
        .filter({ hasText: "OAI-5x" })
        .getByRole("button")
        .click()
      await expect(
        preview.getByRole("listitem").filter({ hasText: "OAI-5x" }),
      ).toHaveAttribute("aria-current", "true")
    }
    if (id === SCENARIO.DETAILS) {
      await expect(preview).toContainText("2026-12-14T00:00:00.000Z")
      await expect(preview).toContainText("16,384")
      await expect(preview).toContainText("structured_outputs")
    }
    if (id === SCENARIO.TOKENS) {
      await expect(cards.first()).toContainText("$0.3000")
      await expect(cards.first()).toContainText("$3.75")
      await expect(cards.last()).toContainText("Key-bound group: default")
      await expect(cards.last()).toContainText("$0.2000")
      for (const [index, id] of samples.entries()) {
        await captureVisualViews({
          page,
          extensionDir,
          ready: cards.nth(index),
          captureTarget: cards.nth(index).locator(".."),
          id: `model-preview-${id}`,
        })
      }
    }
    if (id === SCENARIO.MIXED) {
      await expect(
        preview.getByRole("listitem").filter({ hasText: "default-特价" }),
      ).toHaveAttribute("aria-current", "true")
      expect((await cards.nth(1).boundingBox())!.x).toBeGreaterThan(
        (await cards.first().boundingBox())!.x,
      )
      await expect(preview.locator('[data-sample="empty"]')).toContainText(
        "Expected empty catalog",
      )
      await expect(
        preview
          .locator('[data-sample="ids"]')
          .getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
      ).toHaveCount(0)
      const reference = preview.locator('[data-sample="reference"]')
      const offers = reference.getByRole("button", { name: "View 2 offers" })
      await offers.click()
      await expect(
        reference.getByText("gpt-pro · VIP", { exact: true }),
      ).toBeVisible()
      await expect(
        reference.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
      ).toHaveAttribute("aria-expanded", "false")
      await preview.getByRole("button", { name: "Collapse all" }).click()
      await expect(offers).toHaveAttribute("aria-expanded", "false")
      await expandAllCards(preview).click()
      await expect(offers).toHaveAttribute("aria-expanded", "true")
      await expect(preview.locator("a[href]")).toHaveCount(0)
    }
    if (id === SCENARIO.MIXED) {
      const height = await preview.evaluate((node) => node.scrollHeight)
      await page.setViewportSize({ width: 1536, height: height + 320 })
    }
    await expect(preview).toBeInViewport({ ratio: 0.99 })
    await captureVisualViews({
      page,
      extensionDir,
      ready: preview,
      captureTarget: preview,
      id: `model-preview-${name.split(" ")[0]!.toLowerCase()}`,
    })
  }
})

test("verifies the mixed preview inventory and expanded layouts at 390px", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, cards, openMixed, checkInventory, assertUnsupported } =
    previewSession
  await checkInventory(await openMixed())
  await expandAllCards(preview).click()
  // Chromium can repeat the first scanlines after a 16K screenshot boundary.
  // Keep every expanded packet and the footer in independent 390px captures.
  await page.setViewportSize({ width: 390, height: 3000 })
  // Check text ranges, since a table can fit its container while breaking
  // a six-decimal monetary amount across lines.
  for (const id of ["sub-image", "aihubmix", "aiml", "apiyi"]) {
    const amounts = preview.locator(
      `[data-sample="${id}"] table tr td:last-child`,
    )
    const lineCounts = await amounts.evaluateAll((cells) =>
      cells.map((cell) => {
        const range = document.createRange()
        range.selectNodeContents(cell)
        return range.getClientRects().length
      }),
    )
    expect(lineCounts.length, id).toBeGreaterThan(0)
    expect(lineCounts, id).toEqual(lineCounts.map(() => 1))
  }
  const packets = preview.locator("[data-sample]")
  await expect(preview.getByText(/MOCK · Missing response/)).toHaveCount(0)
  const footer = preview.getByText(/Management only · magpie/).locator("..")
  await expect(cards.last()).toContainText("park-chat")
  await expect(preview.locator('[data-sample="empty"]')).toContainText(
    "Expected empty catalog",
  )
  const duration = packets.filter({
    has: page.getByText("duration", { exact: true }),
  })
  await expect(duration.getByRole("table")).toContainText("720p")
  await expect(duration).not.toContainText("No published price")
  const unpriced = packets.filter({
    has: page.getByText("no-price", { exact: true }),
  })
  await expect(unpriced).toContainText("No published price")
  await expect(unpriced).not.toContainText(
    "the published reference rate is shown",
  )
  await expect(footer).toContainText("Management only")
  await assertUnsupported()
  const segments = [
    { id: "intro", target: preview.getByRole("alert") },
    { id: "filters", target: preview.getByRole("searchbox").locator("..") },
    { id: "controls", target: preview.getByRole("status") },
    ...(await packets.all()).map((target, index) => ({
      id: String(index + 1).padStart(2, "0"),
      target,
    })),
    { id: "footer", target: footer },
  ]
  for (const { id, target } of segments) {
    const sample = await target.getAttribute("data-sample")
    const height = await target.evaluate((node) => node.scrollHeight)
    expect(height).toBeLessThan(16_384)
    // Leave room for the options toolbar above tall conditional schedules.
    if (height > page.viewportSize()!.height - 320)
      await page.setViewportSize({ width: 390, height: height + 320 })
    await captureVisualViews({
      page,
      extensionDir,
      ready: target,
      captureTarget: target,
      id: `model-preview-expanded-narrow-${id}${sample ? "-" + sample : ""}`,
      useConfiguredViews: false,
    })
  }
  await page.setViewportSize({ width: 390, height: 950 })
  expect(
    await preview.evaluate((node) => node.scrollWidth - node.clientWidth),
  ).toBeLessThanOrEqual(1)
  for (const sample of Object.keys(modelCardCases) as LayoutSample[]) {
    const card = preview.locator(`[data-sample="${sample}"] [data-slot="card"]`)
    const disclosure = await assertModelDisclosure(card, true)
    await test.step(`390px / ${sample} / disclosure and summary`, () =>
      assertModelCardFrame(card, sample))
    await test.step(`390px / ${sample} / expanded quotes`, () =>
      assertModelQuoteLayout(disclosure, sample))
    await card.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
    await assertModelDisclosure(card, false)
    await captureVisualViews({
      page,
      extensionDir,
      ready: card,
      captureTarget: card.locator(".."),
      id: `model-preview-${sample}-narrow`,
    })
  }
})

test("checks candidate groups and restores automatic route prices in the preview", async ({
  page,
  previewSession,
}) => {
  const {
    preview,
    cards,
    openMixed,
    shape,
    sample,
    captureSample,
    assertUnsupported,
  } = previewSession
  await openMixed()
  await shape("03")
  await expect(cards).toHaveCount(7)
  await expect(preview.getByRole("status")).toContainText(
    "2/2 applicable sites · 0 missing · 0 failed",
  )
  const candidates = sample("pm-candidates")
  await expect(candidates).toContainText("Availability unconfirmed")
  await expect(candidates).toContainText("Candidate groups")
  await expect(sample("pm-unknown")).toContainText("Availability unconfirmed")
  await expect(sample("pm-unknown")).not.toContainText(
    /Currently unavailable|usable group|\$/,
  )
  await expect(sample("pm-empty")).toContainText("Currently unavailable")
  await expect(sample("pm-empty")).not.toContainText("$")
  await expect(sample("pm-unpriced")).toContainText("No price found")
  await expect(sample("pm-unpriced")).not.toContainText(
    /Currently unavailable|\$/,
  )
  const shared = sample("cubence")
  await expect(shared.first()).toContainText("$6.00/M")
  await expect(shared.first()).toContainText("$18.00/M")
  for (const card of (await shared.all()).slice(1)) {
    await expect(card).toContainText(
      "Some billing rules cannot currently be calculated",
    )
    await expect(card).not.toContainText(/Currently unavailable|\$/)
  }
  await expect(
    shared.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await captureSample("shape-03-summary", preview)
  await expandAllCards(preview).click()
  await expect(candidates).not.toContainText("Current usable groups")
  await expect(
    sample("pm-empty").getByText(/This account currently has no usable group/),
  ).toHaveCount(1)
  await expect(candidates.getByText("Auto · standard")).not.toHaveCSS(
    "background-color",
    "rgba(0, 0, 0, 0)",
  )
  await candidates.getByRole("button", { name: "View quote for plus" }).click()
  const summaryRate = candidates
    .locator('[data-slot="model-rate-value"]')
    .first()
  await expect(summaryRate).toContainText("$4.00")
  await expect(candidates).toContainText("Availability unconfirmed")
  await expect(sample("pm-empty")).not.toContainText("$")
  await captureSample("shape-03", preview)
  await candidates.getByRole("button", { name: "Restore auto" }).click()
  await expect(summaryRate).toContainText("$2.00")
  await shape("07")
  await expect(cards).toHaveCount(12)
  await expect(preview.getByRole("status")).toContainText(
    "7/7 applicable sites · 0 missing · 0 failed",
  )
  const square = sample("apione")
  await expect(square.first()).toContainText("$0.3000/M")
  await expect(square.first()).toContainText("$0.0750/M")
  await expect(square.first()).toContainText("$1.20/M")
  await expect(square.last()).not.toContainText("$")
  const discounted = sample("daya").first()
  await expect(discounted).toContainText("$2.00/M")
  await expect(discounted).toContainText("$8.00/M")
  await expect(sample("daya").last()).not.toContainText("$")
  const dual = sample("refable")
  await expect(dual).toContainText("Request price (per-request groups only)")
  await expect(dual).toContainText("$0.25 / request")
  const plan = sample("pmplan")
  await expect(plan.first()).toContainText("$3.00/M")
  await expect(plan.first()).not.toContainText("Currently unavailable")
  await expect(plan.last()).toContainText("Currently unavailable")
  await expect(plan.last()).toContainText("$2.00/M")
  for (const card of await plan.all())
    await expect(card).toContainText("Estimated channel minimum")
  const storefront = sample("weiwan")
  await expect(storefront).toContainText("1 幕票/call")
  await expect(storefront).toContainText("普通档")
  await expect(storefront).not.toContainText("per-request groups only")
  const points = sample("qulink")
  await expect(points.first()).toContainText("50.292 points")
  await expect(points.first()).toContainText("251.46 points")
  await expect(points.first()).toContainText("5.0292 points")
  await expect(points.first()).toContainText("62.865 points")
  await expect(points.first()).toContainText("100.584 points")
  const primary = points.first().getByRole("group", { name: "P46512" })
  const alternate = points.first().getByRole("group", { name: "Alternate" })
  await expect(primary).toContainText("Median time to first token 3.21 sec")
  await expect(primary).toContainText("Cache hit rate 26.66%")
  await expect(primary).not.toContainText("points")
  await expect(alternate).toContainText("Cache hit rate 0%")
  await expect(alternate).not.toContainText("points")
  const select = alternate.getByRole("button", {
    name: "Alternate",
    exact: true,
  })
  const compare = alternate.getByRole("button", { name: /Compare routes/ })
  await expect(compare).toContainText("-100%~+100%")
  await compare.click()
  await expect(page.getByRole("dialog")).toContainText("201.168 points/M")
  await expect(select).toHaveAttribute("aria-pressed", "false")
  await page.keyboard.press("Escape")
  await select.click()
  await expect(primary).toContainText("Cache hit rate 26.66%")
  await expect(alternate).toContainText("Median time to first token 85 ms")
  await expect(alternate).not.toContainText("points")
  await expect(points.first()).toContainText("201.168 points")
  await expect(points.first()).not.toContainText("100.584 points")
  await expect(points.last()).toContainText("1.25 points")
  const credit = sample("grsai")
  await expect(credit.first()).toContainText("$0.0500 / call")
  await expect(credit.first()).toContainText("Estimated")
  await expect(credit.last()).toContainText("No fixed unit price")
  await expect(sample("daya").last()).toContainText("No fixed unit price")
  await expect(credit.last()).not.toContainText(/\$|Estimated/)
  await expect(
    credit.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await captureSample("shape-07-summary", preview)
  await expandAllCards(preview).click()
  await expect(
    dual.getByRole("group", { name: "Base rates" }),
  ).not.toContainText("$0.25")
  await expect(plan.first()).toContainText("channels available to your plan")
  await expect(plan.last()).toContainText(
    "including channels unavailable to your plan",
  )
  await captureSample("shape-07", preview)
  await shape("01")
  await expect(cards).toHaveCount(13)
  await expect(preview.getByRole("status")).toContainText(
    "10/10 applicable sites",
  )
  const ratios = sample("ratios")
  await ratios.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const base = ratios.getByRole("group", { name: "Base rates" })
  const assertBase = async () => {
    await expect(base).toContainText("$2.0000")
    await expect(base).toContainText("$6.0000")
  }
  await assertBase()
  await captureSample("ratio-auto", ratios)
  await ratios.getByRole("button", { name: "View quote for priority" }).click()
  await expect(
    ratios.getByRole("listitem").filter({ hasText: "priority" }),
  ).toHaveAttribute("aria-current", "true")
  await expect(
    ratios.getByRole("listitem").filter({ hasText: "default" }),
  ).toContainText("$2.00")
  await expect(
    ratios.getByRole("listitem").filter({ hasText: "priority" }),
  ).toContainText("$4.00")
  await assertBase()
  await captureSample("ratio-locked", ratios)
  await ratios.getByRole("button", { name: "Restore auto" }).click()
  await expect(
    ratios.getByRole("listitem").filter({ hasText: "default" }),
  ).toHaveAttribute("aria-current", "true")
  await assertBase()
  await captureSample("ratio-restored", ratios)
  const timed = sample("timed")
  await timed.getByRole("slider").press("Home")
  await timed.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const height = await timed.evaluate((node) => node.scrollHeight)
  await page.setViewportSize({ width: 1536, height: height + 320 })
  const assertWindows = async (group: string) => {
    await timed.locator("details:not([open]) > summary").click()
    await expect(timed.getByRole("slider")).toHaveAttribute(
      "aria-valuenow",
      "0",
    )
    await expect(
      timed.locator('[data-slot="model-rate-value"]').first(),
    ).toContainText(group === "priority" ? "$3.00/M" : "$1.50/M")
    await expect(timed.locator('li[aria-current="true"]')).toContainText(group)
    const peaks = timed.getByRole("group", {
      name: /^Asia\/Shanghai Hour >= 9 · Asia\/Shanghai Hour < 12$/,
    })
    await expect(peaks).toHaveCount(2)
    await expect(peaks.first()).toContainText("$3.0000")
    await expect(peaks.last()).toContainText("$6.0000")
    await expect(peaks.last()).toContainText("$18.0000")
    await expect(peaks.last()).toContainText("$0.2000")
    await expect(
      timed.getByRole("group", {
        name: /^Asia\/Shanghai Hour >= 12 · Asia\/Shanghai Hour < 14$/,
      }),
    ).toHaveCount(2)
  }
  await assertWindows("default")
  await captureSample("timed-auto", timed)
  await timed.getByRole("button", { name: "View quote for priority" }).click()
  await assertWindows("priority")
  await captureSample("timed-locked", timed)
  await timed.getByRole("button", { name: "Restore auto" }).click()
  await assertWindows("default")
  await captureSample("timed-restored", timed)
  await page.setViewportSize({ width: 1536, height: 1550 })
  await assertUnsupported()
  await captureSample("unresolved", sample("unresolved"))
  await sample("unresolved")
    .getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
    .click()
  await assertUnsupported()
  await captureSample("unresolved-expanded", sample("unresolved"))
  await expect(sample("direct")).toContainText("$1.50")
  for (const id of ["requests", "super"] as const) {
    const request = sample(id)
    await request.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
    const check = async (state: string, price: string) => {
      await expect(
        request.locator('[data-slot="card-content"]').first(),
      ).toContainText(price)
      await expect(request.locator('li[aria-current="true"]')).toContainText(
        price,
      )
      await expect(
        request.getByRole("group", { name: "Base rates" }),
      ).toContainText("$0.1600")
      await captureSample(id + "-" + state, request)
    }
    await check("auto", "$0.1600")
    await request
      .getByRole("button", { name: "View quote for priority" })
      .click()
    await check("locked", "$0.3200")
    await request.getByRole("button", { name: "Restore auto" }).click()
    await check("restored", "$0.1600")
  }
  await expect(sample("cache")).toContainText("$0.2000")
  await shape("04")
  await expect(cards).toHaveCount(7)
  await expect(preview.getByRole("status")).toContainText(
    "3/3 applicable sites",
  )
  await expandAllCards(preview).click()
  const alternative = sample("route")
    .getByRole("listitem")
    .filter({
      has: page.getByRole("button", {
        name: "View quote for default",
        exact: true,
      }),
    })
  const description = alternative.locator("p")
  await expect(description).toBeVisible()
  const circle = alternative.getByRole("button").locator('[aria-hidden="true"]')
  const marker = await circle.boundingBox()
  expect((await description.boundingBox())!.x).toBeGreaterThan(
    marker!.x + marker!.width,
  )
  const peak = sample("meters").filter({ hasText: "peak-token" })
  const right = sample("rightcode")
  // Only weekdays show the standard and peak rates together in the summary.
  await peak.getByRole("button", { name: "Mon", exact: true }).click()
  await expect(peak).toContainText("Asia/Shanghai")
  await expect(right).toContainText("Base tier shown")
  await expect(
    right.getByText("Estimated", { exact: true }).first(),
  ).toBeVisible()
  await captureSample("channel-auto", right)
  await expect(right.getByTestId("model-list-model-details")).toContainText(
    /responses/i,
  )
  await right.getByRole("button", { name: "View quote for Premium" }).click()
  await expect(right).not.toContainText("Base tier shown")
  await expect(right.getByText("Estimated", { exact: true })).toHaveCount(0)
  await expect(right.getByTestId("model-list-model-details")).toContainText(
    /messages/i,
  )
  await expect(right.getByTestId("model-list-model-details")).not.toContainText(
    /responses/i,
  )
  await captureSample("channel-locked", right)
  await peak.getByRole("button", { name: "View quote for Premium" }).click()
  await expect(peak.getByRole("table")).toHaveCount(1)
  await expect(peak.getByRole("table")).toContainText("100")
  await expect(peak.getByRole("table")).not.toContainText("Asia/Shanghai")
  await captureSample("peak-locked", peak)
  const toggle = peak.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await toggle.click()
  await expect(peak.getByRole("table")).toContainText("30.0000")
  await expect(
    peak.getByRole("button", { name: "Standard", exact: true, pressed: false }),
  ).toHaveAccessibleDescription(/40% discount/)
  await captureSample("peak-collapsed", peak)
  await toggle.click()
  await peak.getByRole("button", { name: "Restore auto" }).click()
  await expect(peak).toContainText("Asia/Shanghai")
  await expect(peak).not.toContainText("100.0000")
  await expect(right.getByTestId("model-list-model-details")).toContainText(
    /messages/i,
  )
  await expect(peak.getByRole("table").first()).toContainText("10.0000")
  await captureSample("peak-auto", peak)
  const fox = sample("foxcode")
  const foxDetails = fox.getByTestId("model-list-model-details")
  await expect(foxDetails.getByText("openai", { exact: true })).toBeVisible()
  await captureSample("fox-auto", fox)
  await fox.getByRole("button", { name: "View quote for Standard" }).click()
  await expect(foxDetails.getByText("anthropic", { exact: true })).toBeVisible()
  await captureSample("fox-locked", fox)
  await fox.getByRole("button", { name: "Restore auto" }).click()
  await expect(foxDetails.getByText("openai", { exact: true })).toBeVisible()
  await captureSample("fox-restored", fox)
  await fox
    .getByRole("button", { name: "View quote for Unknown multiplier" })
    .click()
  await expect(fox).toContainText("No price found")
  await expect(fox).not.toContainText(/Endpoint Type|openai|anthropic/i)
  await captureSample("missing-multiplier", fox)
})

test("checks pricing shapes and isolates mock management actions", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const {
    preview,
    cards,
    list,
    openMixed,
    shape,
    sample,
    site,
    captureSample,
  } = previewSession
  await openMixed()
  for (const [id, count] of [
    ["02", 7],
    ["05", 9],
    ["08", 6],
  ] as const) {
    await shape(id)
    await expect(cards).toHaveCount(count)
    await expect(preview.getByRole("status")).toContainText(
      "0 missing · 0 failed",
    )
    await expandAllCards(preview).click()
    await expect(preview.locator("a[href]")).toHaveCount(0)
    if (id === "02") {
      const dual = sample("onehub")
      await dual
        .getByRole("button", { name: "View quote for priority" })
        .click()
      await expect(dual.locator('[data-slot="model-rate-value"]')).toHaveText([
        "$0.1200 / call",
        "$0.3600 / call",
      ])
      await expect(
        dual.getByRole("group", { name: "Base rates" }),
      ).toContainText("$0.0600 / call")
      await expect(
        dual.getByRole("group", { name: "Base rates" }),
      ).toContainText("$0.1800 / call")
      await expect(sample("apiyi")).toContainText("$0.002")
      await expect(sample("shell")).toContainText("$0.004004")
      await expect(sample("donehub")).toContainText("$0.001998")
      await expect(sample("laozhang")).toContainText(
        "whether tier input length includes cached tokens",
      )
      await expect(sample("laozhang")).toContainText("Context: 1001–∞ tokens")
      await expect(
        sample("vapi").getByRole("button", { name: "View quote for hidden" }),
      ).toHaveCount(0)
      await expect(
        sample("rix").locator('[data-slot="model-rate-value"]'),
      ).toHaveCount(4)
    } else if (id === "05") {
      const image = sample("sub-image").first()
      await expect(image).toContainText("$0.32")
      await expect(image).toContainText("0.8×")
      await expect(image).not.toContainText(/0\.5[x×]|Base rates/)
      await expect(
        image.getByText("Image size: 1K", { exact: true }),
      ).toHaveCount(1)
      await expect(sample("sub-image").last()).toContainText("Estimated")
      await expect(sample("sub-missing")).not.toContainText("$")
      await expect(sample("sub-ids")).not.toContainText("$")
      await expect(sample("krill")).toContainText("$3.60/M")
      await expect(sample("krill")).toContainText("Direct")
      await expect(cards.getByRole("combobox")).toHaveCount(0)
    } else {
      await expect(sample("aihubmix")).toContainText("UTC 9:00")
      await expect(sample("aihubmix")).toContainText("Full site catalog")
      await expect(sample("aihubmix")).toContainText("$1.60")
      await expect(sample("aiml")).toContainText("future_tool")
      await expect(sample("aiml")).toContainText("Known cost")
      await expect(sample("aiml").getByRole("table")).not.toContainText(
        "$2.00e-6",
      )
      await expect(sample("vercel")).toContainText(
        "Choose Video generation mode",
      )
      await expect(sample("vercel")).toContainText("$0.3000 / second")
      await expect(sample("vercel")).not.toContainText("Base rates")
      await expect(sample("teamo")).toContainText("Official input price")
      await expect(sample("teamo")).toContainText("$0.5000/M")
      await expect(sample("reference-text")).toContainText("By agreement")
      await expect(sample("reference-text")).toContainText("No published price")
      await expect(
        cards.getByRole("button", { name: /View quote for/ }),
      ).toHaveCount(0)
      await expect(cards.getByRole("combobox")).toHaveCount(0)
    }
    const height = await preview.evaluate((node) => node.scrollHeight)
    await page.setViewportSize({ width: 1536, height: height + 320 })
    await captureSample("shape-" + id, preview)
    if (id === "02") {
      // The alternative uses published rates. After selection the calculation
      // shows the effective rates, even when the site table was unadjusted.
      const source = "Site rates below exclude the 2× group multiplier"
      const applied = "Rates for this group include the 2× group multiplier"
      for (const [site, total, tier, rate, basis, effective] of [
        [
          "apiyi",
          "$0.004",
          /Context: 0–1000 tokens/,
          "$2.0000",
          source,
          "$4.0000",
        ],
        [
          "shell",
          "$0.008008",
          /Context: 1001–∞ tokens/,
          "$4.0000",
          source,
          "$8.0000",
        ],
        ["donehub", "$0.003996", "Base rates", "$4.0000", applied, "$4.0000"],
      ] as const) {
        const card = sample(site)
        const select = card.getByRole("button", {
          name: "View quote for priority",
        })
        const row = card.getByRole("listitem").filter({
          has: page.getByRole("button", { name: "View quote for priority" }),
        })
        await expect(row).toContainText(total)
        await row.locator("details > summary").click()
        await expect(row.getByText(basis, { exact: true })).toBeVisible()
        await expect(row.getByRole("group", { name: tier })).toContainText(
          "USD: " + rate,
        )
        await captureSample(site + "-tiers", card)
        await select.click()
        const calculation = card.getByRole("region", {
          name: "View calculation",
        })
        await expect(calculation).toContainText(total)
        await expect(calculation).toContainText(applied)
        await expect(
          calculation.getByRole("group", { name: tier }),
        ).toContainText("USD: " + effective)
        await expect(card).not.toContainText(source)
        await captureSample(site + "-priority", card)
      }
    }
    await page.setViewportSize({ width: 1536, height: 1550 })
  }
  await shape("09")
  await expect(cards).toHaveCount(4)
  await expect(
    sample("dahl").getByText("1 M Token", { exact: true }),
  ).toHaveCount(2)
  const quota = sample("emrank")
  for (const text of [
    "3 M Token",
    "0 M Token",
    "Account level, RPM",
    "rounded down",
  ])
    await expect(quota).toContainText(text)
  await expect(sample("xiaoen").first()).toContainText("15 credits per call")
  await expandAllCards(preview).click()
  for (const card of await cards.all())
    await expect(card).not.toContainText(/[$¥]|Lowest price/)
  await captureSample("shape-09", preview)
  await shape("06")
  await expect(cards).toHaveCount(13)
  await expect(preview.getByRole("status")).toContainText(
    "7/7 applicable sites · 0 missing · 0 failed",
  )
  const specs = sample("specs").first().locator('[data-slot="card"]')
  await expect(
    specs.getByRole("heading", { name: "Catalog Vision" }),
  ).toBeVisible()
  const details = specs.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton)
  await details.press("Enter")
  const body = await assertModelDisclosure(specs, true)
  await expect(body).toBeFocused()
  await expect(body.getByRole("table")).toContainText("Multilingual")
  const brokenHeaders = await body
    .getByRole("columnheader")
    .evaluateAll((headers) =>
      headers.flatMap((header) => {
        const range = document.createRange()
        range.selectNodeContents(header)
        return range.getClientRects().length > 1 ? [header.textContent] : []
      }),
    )
  expect(brokenHeaders).toEqual([])
  await expect(body).toContainText("Example BPE")
  await expect(body).not.toContainText(
    /Base rates|Published prices|Calculation details|Supported parameters|[$¥]/,
  )
  await details.click()
  await assertModelDisclosure(specs, false)
  const empty = sample("specs").last()
  await expect(empty).toContainText("No price found")
  await expect(empty).not.toContainText(/[$¥]/)
  await expect(
    empty.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  for (const partial of [sample("novita").nth(1), sample("novita").last()]) {
    await expect(
      partial.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
    ).toHaveCount(0)
    await expect(partial).toContainText("not provided enough price information")
    await expect(partial).not.toContainText(/Lowest price|\$0\/M/)
  }
  await expect(sample("personal")).toContainText("demo/private")
  await expect(sample("personal")).toContainText("$0.0300")
  await expect(sample("personal")).toContainText("$0.0100")
  await expect(sample("public-retry")).toContainText(
    "Public fallback · network",
  )
  await expect(sample("public-retry")).toContainText("demo/public")
  await expect(sample("public-retry")).not.toContainText("demo/private")
  const values = (id: ModelCardSample) =>
    sample(id).locator('[data-slot="model-rate-value"]')
  await expect(sample("gptgod")).toContainText("Per million modeled tokens")
  await expect(values("gptgod")).toHaveText([
    "1,500 credits",
    "9,000 credits",
    "150 credits",
  ])
  await expect(sample("gptgod")).toContainText("Standard")
  await expect(
    sample("gptgod").getByTestId(MODEL_LIST_TEST_IDS.verifyApiButton),
  ).toHaveCount(0)
  await expect(values("requesty")).toHaveText([
    "$2.00/M",
    "$7.00/M",
    "$0.5000/M",
  ])
  await expect(values("novita")).toHaveText([
    "$1.25/M",
    "$5.00/M",
    "$1/M",
    "$0.25/M",
    "$4/M",
  ])
  await expect(values("kimi")).toHaveText([
    "¥6.00/M",
    "¥20.00/M",
    "¥8.00/M",
    "¥12.00/M",
  ])
  await expect(values("global")).toHaveText([
    "$1.00/M",
    "$4.00/M",
    "$1.25/M",
    "$2.00/M",
  ])
  for (const id of ["kimi", "global"] as const) {
    await expect(sample(id)).toContainText("5 min")
    await expect(sample(id)).toContainText("1-hour cache write")
  }
  await expandAllCards(preview).click()
  await expect(sample("gptgod")).toContainText("9,000 credits")
  await expect(sample("nano")).toContainText("Audio input tokens")
  await expect(sample("nano")).toContainText("With video reference")
  await expect(sample("nano")).toContainText("$5.0000")
  await expect(cards.getByRole("combobox")).toHaveCount(0)
  await expect(cards.locator("a[href]")).toHaveCount(0)
  await page.setViewportSize({
    width: 1536,
    height: await preview.evaluate((node) => node.scrollHeight + 320),
  })
  await captureSample("shape-06", preview)
  await page.setViewportSize({ width: 1536, height: 1550 })
  await shape("10")
  await expect(cards).toHaveCount(3)
  await expect(cards).toContainText(["gpt-5-codex", "free-chat", "park-chat"])
  await expect(preview).toContainText("Inference route fallback")
  await expect(
    preview.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
  await expect(cards.getByRole("combobox")).toHaveCount(0)
  for (const card of await cards.all())
    await expect(card).not.toContainText(/[$¥]|Lowest price/)
  await expect(preview).toContainText("No account model source · voapi-v2")
  await expect(preview).toContainText("Management only")
  await captureVisualViews({
    page,
    extensionDir,
    ready: cards.first(),
    captureTarget: preview,
    id: "model-preview-boundaries",
  })
  await site("voapi-v2")
  await expect(cards).toHaveCount(0)
  await expect(preview).toContainText("No account model source · voapi-v2")
  for (const managed of [
    "cli-proxy-api",
    "octopus",
    "axonhub",
    "claude-code-hub",
    "omniroute",
    "gpt-load",
    "magpie",
  ]) {
    await site(managed)
    await expect(cards).toHaveCount(0)
    await expect(preview).toContainText("Management only · " + managed)
  }
  await site("relayfor")
  await expect(cards).toHaveCount(3)
  const action = "Change official routing group"
  await expect(
    cards.nth(1).getByRole("button", { name: action }),
  ).toBeDisabled()
  const storage = () => page.evaluate(() => chrome.storage.local.get(null))
  const before = await storage()
  for (const i of [0, 2]) {
    await cards.nth(i).getByRole("button", { name: action }).click()
    await page.getByRole("combobox", { name: "Official routing group" }).click()
    await page.getByRole("option", { name: "premium" }).click()
    await page.getByRole("button", { name: "MOCK · Save in memory" }).click()
  }
  await expect(cards.first()).toContainText("Official routing group: premium")
  await expect(cards.first()).toContainText("$4.00")
  await expect(cards.last()).toContainText("Official routing group: standard")
  await expect(cards.last()).toContainText("$1.00")
  const error = page.getByText(/MOCK · Save rejected/)
  await expect(error).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: error,
    id: "model-preview-save-error",
  })
  await page.keyboard.press("Escape")
  await captureSample("saved", sample("relay").first())
  expect(await storage()).toEqual(before)
  await preview.getByRole("button", { name: "Reset cards" }).click()
  await expect(cards.first()).toContainText("Official routing group: standard")
  await expect(cards.first()).toContainText("$1.00")
  expect(await storage()).toEqual(before)
  await shape("10")
  await expect(cards).toHaveCount(3)
  await preview.getByRole("button", { name: "Exit preview" }).click()
  await expect(preview).toHaveCount(0)
  await expect(list).toBeVisible()
  await expect(
    list.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
})

const workbenchViews = [1280, 720, 390].flatMap((width) =>
  (["light", "dark"] as const).map((theme) => ({
    id: theme + "-" + width,
    theme,
    width,
    height: 1000,
  })),
)

test("keeps the workbench toolbar usable when scrolling past price controls", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  const { openMixed, preview } = previewSession
  await openMixed()
  const search = preview.getByRole("searchbox")
  await expect(
    preview.getByRole("region", { name: "Preview prices" }),
  ).toBeVisible()
  await page.evaluate(() => window.scrollTo({ top: 600, behavior: "instant" }))
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(600)
  await captureVisualViews({
    page,
    extensionDir,
    ready: search,
    id: "workbench-scroll",
  })
  const expand = expandAllCards(preview)
  expect(
    await expand.evaluate((button) => {
      const { x, y, width, height } = button.getBoundingClientRect()
      return button.contains(
        document.elementFromPoint(x + width / 2, y + height / 2),
      )
    }),
  ).toBe(true)
})

test("browses model card workbench", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  // Exercise a late refresh even when the background page finished during startup.
  expect(
    await page.evaluate(
      async (url) => (await fetch(url)).ok,
      PRODUCT_ANNOUNCEMENT_REMOTE_URL,
    ),
  ).toBe(true)
  const capture = (id: string, ready: Locator, captureTarget?: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      captureTarget,
      views: workbenchViews,
    })
  const { preview, sample, site, shape, directory } = previewSession
  const panel = page.getByTestId("dev-panel")
  await page.getByTestId("dev-panel-trigger").click()
  await expect(panel.getByText("MOCK", { exact: true })).toBeVisible()
  await capture("drawer", panel, panel)
  await panel.getByRole("tab", { name: "Toolbox" }).click()
  await expect(panel.getByText("DIAG", { exact: true }).first()).toBeVisible()
  await capture("tools", panel, panel)
  await panel.getByRole("tab", { name: "Current page" }).click()
  await panel.getByRole("button", { name: "Groups & routes" }).click()
  await expect(panel).toBeHidden()
  const search = preview.getByRole("searchbox")
  await expect(sample("six-groups")).toBeVisible()
  await capture("start", search)
  await preview.getByRole("button", { name: "All sites", exact: true }).click()
  await expect(preview.getByRole("status")).toContainText("81 cards")
  await expect(directory.locator("summary").first()).toContainText(
    "Common ratios",
  )
  await expect(directory.locator("summary").last()).toContainText(
    "IDs and unavailable sources",
  )
  await capture("all-sites", search)
  await shape("04")
  await expandAllCards(preview).click()
  await capture("routes", sample("route"), sample("route"))
  const fox = sample("foxcode")
  await fox
    .getByRole("button", { name: "View quote for Unknown multiplier" })
    .click()
  await expect(fox).toContainText("No price found")
  await capture("missing", fox, fox)
  await shape("03")
  await expandAllCards(preview).click()
  const candidate = sample("pm-candidates")
  await candidate.getByRole("button", { name: "View quote for plus" }).click()
  await expect(candidate).toContainText("Availability unconfirmed")
  await capture("candidate", candidate, candidate)
  await site("voapi-v2")
  await expect(preview).toContainText("No account model source")
  await capture("no-source", search)
})

test("locks and restores a sixth group across workbench display settings", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, sample, openScenario, directory, cards } = previewSession
  await openScenario(
    modelCardScenarios.find(({ id }) => id === SCENARIO.CHANNELS)!,
  )
  const six = sample("six-groups")
  const capture = (id: string, ready: Locator, captureTarget?: Locator) =>
    captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      captureTarget,
      views: captureTarget
        ? workbenchViews.map((view) => ({ ...view, height: 3600 }))
        : workbenchViews,
    })
  const quick = six.getByRole("group", { name: "Model group", exact: true })
  const active = quick.getByRole("button", { pressed: true })
  const price = six.locator('[data-slot="model-rate-value"]').first()
  await expect(active).toContainText(/Best Group.*vip/i)
  await expect(six).toContainText(
    "open model details, then select Restore auto",
  )
  await expect(price).toContainText("$1.50")
  await expect(quick.locator("button[aria-pressed]")).toHaveCount(4)
  await quick.getByRole("button", { name: "Expand all (6)" }).click()
  await expect(quick.locator("button[aria-pressed]")).toHaveCount(6)
  await quick.getByRole("button", { name: /express/ }).click()
  await expect(price).toContainText("$9.00")
  await expect(active).toContainText("express")
  await preview.getByRole("checkbox", { name: "Check mode" }).check()
  await expect(six).toContainText("Four shortcuts first")
  await capture("lock", six, six)
  await six.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  await expect(six).toContainText("Locked · express")
  await expect(six.locator('li[aria-current="true"]')).toContainText("express")
  await capture("details", six, six)
  const currency = preview.getByRole("combobox", { name: "Price currency" })
  await currency.selectOption({ label: "CNY" })
  await expect(price).toContainText("¥64.80")
  await expect(active).toContainText("express")
  await capture("cny", six, six)
  await currency.selectOption({ label: "USD" })
  await expect(price).toContainText("$9.00")
  await expect(price).not.toContainText("¥")
  await six.getByRole("button", { name: "Restore auto" }).click()
  await expect(price).toContainText("$1.50")
  await expect(six).toContainText("Auto · vip")
  await capture("restored", six, six)
  const width = preview.getByRole("combobox", { name: "Canvas width" })
  for (const w of [720, 390, 1280]) {
    await width.selectOption(String(w))
    const canvas = width.locator(
      "xpath=ancestor::*[contains(@class,'@container')][1]",
    )
    expect((await canvas.boundingBox())!.width).toBeLessThanOrEqual(w)
    expect(
      await preview.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1)
  }
  await width.selectOption("")
  await page.setViewportSize({ width: 390, height: 900 })
  const toggle = directory.getByRole("button", { name: /Site directory/ })
  await toggle.click()
  await directory.getByRole("button", { name: "No cards (10)" }).press("Enter")
  await expect(toggle).toBeFocused()
  await expect(cards).toHaveCount(0)
  await expect(preview.getByText(/Management only ·/)).toHaveCount(7)
  await page.setViewportSize({ width: 1536, height: 1250 })
  const direct = directory.getByRole("button", { name: "Direct (41)" })
  await direct.press("Enter")
  await expect(direct).toBeFocused()
  await previewSession.site("sub2api")
  await previewSession.checkInventory([
    "sub2api",
    "sub-image",
    "sub-missing",
    "sub-ids",
  ])
  await expect(sample("sub2api")).toContainText("Key-bound group")
  await capture("direct-sub2api", directory)
  await directory.getByRole("button", { name: "Runtime key (2)" }).click()
  await expect(preview.getByRole("status")).toContainText(
    "2/2 applicable sites",
  )
  const search = preview.getByRole("searchbox")
  await search.fill("候选")
  await expect(cards).toHaveCount(1)
  await expect(sample("pm-candidates")).toContainText(
    "Availability unconfirmed",
  )
  await capture("search", search)
  await search.fill("not-an-existing-fixture")
  await expect(preview.getByRole("status")).toContainText("No matching")
  await capture("empty", search)
})

test("compares routes and read-only quotes in check mode", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, sample } = previewSession
  await page.getByTestId("dev-panel-trigger").click()
  await page
    .getByTestId("dev-panel")
    .getByRole("button", { name: "Groups & routes" })
    .click()
  await preview.getByRole("checkbox", { name: "Check mode" }).check()
  await expandAllCards(preview).click()
  const choose = async (id: ModelCardSample, group: string) => {
    await sample(id)
      .getByRole("button", { name: "View quote for " + group, exact: true })
      .click()
  }
  await choose("pm-candidates", "plus")
  await choose("rightcode", "Premium")
  await choose("foxcode", "Unknown multiplier")
  for (const [id, text] of [
    ["route", "Different unit"],
    ["rightcode", "messages"],
    ["foxcode", "No price found"],
    ["pm-candidates", "Availability unconfirmed"],
    ["sub2api", "Key-bound group"],
    ["reference", "VIP"],
  ] as const) {
    const target = sample(id)
    const card = target.locator('[data-slot="card"]')
    await expect(card).toContainText(text)
    await expect(target.getByText("Avoid", { exact: true })).toBeVisible()
    if (id === "sub2api" || id === "reference")
      await expect(
        card.getByRole("button", { name: /^View quote for/ }),
      ).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: target,
      captureTarget: target,
      id: "check-" + id,
      views: workbenchViews.map((view) => ({ ...view, height: 3600 })),
      beforeCapture: async () => {
        await target.evaluate((node) =>
          node.scrollIntoView({ block: "center" }),
        )
      },
    })
  }
  await preview.getByRole("button", { name: "Edge cases", exact: true }).click()
  await expect(sample("empty")).toContainText("Expected empty catalog")
  await expect(preview.getByText(/Management only ·/)).toHaveCount(7)
  await captureVisualViews({
    page,
    extensionDir,
    ready: preview.getByRole("searchbox"),
    id: "edge",
    views: workbenchViews,
  })
})

test("navigates and searches the workbench across canvas widths", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, sample, directory } = previewSession
  const panel = page.getByTestId("dev-panel")
  const capture = (id: string, ready: Locator, captureTarget?: Locator) => {
    const viewport = page.viewportSize() ?? { width: 1536, height: 1550 }
    return captureVisualViews({
      page,
      extensionDir,
      id,
      ready,
      captureTarget,
      // Keep this responsive workflow's visual checkpoints at its active
      // canvas size. The assertions below still exercise every width, while
      // avoiding repeated full-matrix screenshots in each viewport loop.
      useConfiguredViews: false,
      views: (["light", "dark"] as const).map((theme) => ({
        id: theme,
        theme,
        ...viewport,
      })),
    })
  }
  await page.getByTestId("dev-panel-trigger").click()
  await expect(
    panel.getByRole("button", { name: "Groups & routes" }),
  ).toBeVisible()
  await panel.getByRole("tab", { name: "Toolbox" }).click()
  const toolbox = panel.getByRole("tabpanel", { name: "Toolbox" })
  await expect(toolbox.getByText("MOCK", { exact: true })).toBeVisible()
  await capture("tool-badges", toolbox, panel)
  const edges = await toolbox
    .getByText(/^(MOCK|DIAG|SEED)$/)
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getBoundingClientRect().right),
    )
  expect.soft(Math.max(...edges) - Math.min(...edges)).toBeLessThanOrEqual(1)
  await panel.getByRole("tab", { name: "Current page" }).click()
  await panel.getByRole("button", { name: "Groups & routes" }).click()
  const search = preview.getByRole("searchbox")
  const toolbar = search.locator("../..")
  const canvas = toolbar.locator("..")
  await expect(sample("route")).toBeVisible()
  await expect(
    directory.getByRole("button", { name: "All (60)" }),
  ).toHaveAttribute("aria-pressed", "false")
  await capture("preset", search)
  const heading = sample("route").getByRole("heading", { level: 2 })
  const scroll = () =>
    heading.evaluate((node) => node.scrollIntoView({ block: "start" }))
  for (const width of [390, 720, 860, 900, 960]) {
    const viewport = { width: width < 860 ? width : 1360, height: 800 }
    await page.setViewportSize(viewport)
    // Exercise the actual rail threshold independent of the options sidebar.
    if (width >= 860)
      await canvas.evaluate(
        (node, w) => (node.style.maxWidth = w + "px"),
        width,
      )
    await scroll()
    await captureVisualViews({
      page,
      extensionDir,
      id: "scroll-" + width,
      ready: heading,
      views: (["light", "dark"] as const).map((theme) => ({
        ...viewport,
        theme,
        id: theme,
      })),
      useConfiguredViews: false,
      beforeCapture: scroll,
    })
    await scroll()
    const bar = (await toolbar.boundingBox())!
    const rail = (await directory.boundingBox())!
    const title = (await heading.boundingBox())!
    if (process.env.AAH_VISUAL_CAPTURE_DIR)
      console.info("geometry", width, JSON.stringify({ bar, rail, title }))
    expect.soft(title.y).toBeGreaterThanOrEqual(bar.y + bar.height)
    if (width >= 860) {
      const header = page.getByRole("banner")
      const bounds = (await header.boundingBox())!
      expect.soft(bar.y).toBeGreaterThanOrEqual(bounds.y + bounds.height)
      expect.soft(rail.y).toBeGreaterThanOrEqual(bar.y + bar.height)
      expect(rail.y + rail.height).toBeLessThanOrEqual(viewport.height)
    }
  }
  await canvas.evaluate((node) => node.style.removeProperty("max-width"))
  await page.setViewportSize({ width: 1536, height: 1200 })
  await preview.getByRole("checkbox", { name: "Check mode" }).check()
  await search.fill("gpt-5.6-sol")
  const reference = sample("reference")
  await expect(reference).toBeVisible()
  await reference.getByRole("button", { name: "View 2 offers" }).click()
  await expect(
    reference.getByText("gpt-pro · VIP", { exact: true }),
  ).toBeVisible()
  await capture("reference-hint", reference, reference)
  await search.fill("GPT 5.6 Sol")
  await expect(search).toHaveValue("GPT 5.6 Sol")
  await capture("display", search)
  await expect(
    reference.getByRole("heading", { name: "GPT 5.6 Sol" }),
  ).toBeVisible()
  await search.fill("空目录")
  await expect(sample("empty")).toContainText("Expected empty catalog")
  await search.fill("Expected empty catalog")
  await expect(sample("empty")).toBeVisible()
  await capture("empty-catalog", search)
  await search.fill("no-such-model")
  await expect(preview.getByRole("status")).toContainText("No matching")
  await capture("clear-search", search)
  await preview.getByRole("button", { name: "Clear search" }).click()
  await expect(search).toBeFocused()
  await expect(sample("route")).toBeVisible()
})

test("scopes simulated drift to the visible pricing samples during search", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, openMixed, site } = previewSession
  await openMixed()
  await site(SITE_TYPES.BANANAROUTER)
  await page.setViewportSize({ width: 1280, height: 730 })
  const audit = preview.getByRole("region", { name: "Pricing fields" })
  const summary = audit.getByRole("button", { name: /Pricing fields/ })
  await summary.click()
  const simulate = audit.getByRole("button", { name: "Simulate drift" })
  const restore = audit.getByRole("button", { name: "Restore sample" })
  await simulate.click()
  await expect(summary).toContainText("Simulation · Audit only")
  await expect(summary).toContainText("2 unmapped")

  const search = preview.getByRole("searchbox", { name: "Search all samples" })
  await search.fill("six-group-chat")
  await expect(
    preview.getByRole("heading", { name: "six-group-chat" }),
  ).toBeVisible()
  await expect(audit.getByRole("list")).toContainText("six-groups")
  await expect(audit).not.toContainText("priceCacheWrite24hTokens")
  await expect(summary).toContainText("0 unmapped")
  await expect(restore).toHaveCount(0)
  await expect(simulate).toHaveCount(0)
  await captureVisualViews({
    page,
    extensionDir,
    ready: audit,
    id: "audit-search",
  })
  await expect(summary).toContainText("Samples")
  await expect(summary).not.toContainText("Simulation")

  await search.clear()
  await expect(summary).toContainText("Simulation · Audit only")
  await expect(summary).toContainText("2 unmapped")
  await expect(restore).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: audit,
    id: "audit-search-cleared",
  })
  await restore.click()
  await expect(summary).toContainText("Samples")
  await expect(summary).toContainText("0 unmapped")
})

test("audits raw pricing fields independently of the rendered quotes", async ({
  page,
  extensionDir,
  previewSession,
}) => {
  const { preview, openMixed, site } = previewSession
  await openMixed()
  await site(SITE_TYPES.BANANAROUTER)
  const ready = preview.getByRole("status")
  await expect(ready).toContainText("2/2 scenarios loaded")
  await page.setViewportSize({ width: 1280, height: 730 })
  await captureVisualViews({ page, extensionDir, ready, id: "audit-summary" })
  const audit = preview.getByRole("region", { name: "Pricing fields" })
  const summary = audit.getByRole("button", { name: /Pricing fields/ })
  await expect(summary).toContainText("0 unmapped", { timeout: 3000 })
  await summary.click()
  await preview.getByRole("button", { name: "Simulate drift" }).click()
  await expect(summary).toContainText("2 unmapped")
  await expect(
    preview.getByText(/groups\[\]\.priceCacheWrite24hTokens/),
  ).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: audit,
    beforeCapture: () =>
      audit.evaluate((panel) => {
        if (window.innerWidth < 640) panel.scrollIntoView({ block: "center" })
      }),
    id: "audit-drift",
    views: [
      { id: "desktop", width: 1280, height: 730, theme: "light" },
      { id: "mobile", width: 390, height: 844, theme: "dark" },
    ],
  })
  await page.setViewportSize({ width: 390, height: 844 })
  const restore = audit.getByRole("button", { name: "Restore sample" })
  const copy = audit.getByRole("button", { name: "Copy JSONL" })
  await expect(restore).toBeVisible()
  await expect(copy).toBeVisible()
  expect((await restore.boundingBox())!.y).toBeCloseTo(
    (await copy.boundingBox())!.y,
    0,
  )
  const list = audit.getByRole("list")
  const trigger = page.getByRole("button", { name: "Dev: Open dev panel" })
  expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  )
  expect(
    await list.evaluate((el) => el.getBoundingClientRect().right),
  ).toBeLessThan((await trigger.boundingBox())!.x)
  await page.setViewportSize({ width: 1280, height: 730 })
  // Never touch the host clipboard, including in headed runs.
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          document.documentElement.dataset.auditCopy = text
        },
      },
    })
  })
  await copy.click()
  const exported = await page.evaluate(
    () => document.documentElement.dataset.auditCopy!,
  )
  expect(exported.split("\n").map((line) => JSON.parse(line))).toContainEqual(
    expect.objectContaining({
      v: 1,
      fixture: "route",
      code: "unknown-key",
      path: "groups[].priceCacheWrite24hTokens",
    }),
  )
  expect(exported).not.toMatch(/gpt-image|default-特价|0\.04/)
  const toast = page.getByText("Diagnostic report copied", { exact: true })
  await expect(toast).toBeVisible()
  await restore.click()
  await expect(summary).toContainText("0 unmapped")
  await expect(toast).toBeHidden({ timeout: 10000 })
  await site(SITE_TYPES.NEW_API)
  await expect(summary).toContainText("4 scanned")
  await expect(summary).toContainText("0 unmapped")
  await expect(summary).not.toContainText("not-instrumented")
  await captureVisualViews({
    page,
    extensionDir,
    ready: summary,
    id: "audit-family",
  })
  for (const id of [SITE_TYPES.CLI_PROXY_API, SITE_TYPES.VO_API_V2]) {
    await site(id)
    await expect(audit).toContainText("No pricing samples for this selection.")
    await expect(copy).toHaveCount(0)
    await expect(audit.getByRole("list")).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: audit,
      id: "audit-empty-" + id,
    })
  }
})
