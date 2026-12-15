import type { Page } from "@playwright/test"

import {
  modelCardScenarios,
  type ModelCardSample,
  type ModelCardScenario,
} from "~/features/DevPanel/modelCardScenarios"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { test as base, expect } from "~~/e2e/fixtures/extensionTest"
import {
  forceExtensionLanguage,
  stubLlmMetadataIndex,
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

// Independent expectations for every packet, including deliberately empty ones.
const expectedModels = {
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
  daya: ["discount-chat", "image-only"],
  refable: ["dual-price"],
  pmplan: ["plan-chat", "plan-pro"],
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
  dahl: ["dahl-model"],
  emrank: ["example/embedding"],
  xiaoen: ["credit-call", "unlisted-model"],
  specs: ["demo/specs", "demo/empty"],
  personal: ["demo/private"],
  "public-retry": ["demo/public"],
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
  // Let the two options-shell fixtures registered below handle their exact URLs.
  // Block and count all other HTTP traffic, including calls from newly opened tabs.
  const calls: string[] = []
  await context.route(/^https?:/, (route) => {
    calls.push(new URL(route.request().url()).origin)
    return route.abort()
  })
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1536, height: 1550 })
  await page.goto(`chrome-extension://${extensionId}/options.html#models`)
  const list = page.getByTestId(MODEL_LIST_TEST_IDS.page)
  await expect(list).toBeVisible()
  const open = page.getByRole("button", { name: "Dev: Open dev panel" })
  await expect(open).toHaveCount(0)
  await page.evaluate(() =>
    localStorage.setItem("aah_dev_features_unlocked", "true"),
  )
  await page.reload()
  const panel = page.getByRole("dialog", { name: "Dev panel", exact: true })
  const preview = page.getByRole("region", { name: "Model card preview" })
  const cards = preview.locator('[data-slot="card"]')
  await expect(open).toBeVisible()
  const pages = context.pages().length

  const shape = preview.getByRole("combobox", { name: "Mock card shape" })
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

  const site = preview.getByRole("combobox", { name: "Mock site" })
  const captureSample = (id: string, target: ReturnType<typeof sample>) =>
    captureVisualViews({
      page,
      extensionDir,
      ready: target,
      captureTarget: target,
      id: "model-preview-" + id,
    })

  const openScenario = async ({ label: name, id }: ModelCardScenario) => {
    await open.click()
    const action = panel.getByRole("button", {
      name: `MOCK · ${name}`,
      exact: true,
    })
    await expect(action).toBeVisible()
    if (id === "routes") {
      await captureVisualViews({
        page,
        extensionDir,
        ready: action,
        captureTarget: panel,
        id: "model-card-tools",
      })
    }
    await action.click()
    await panel.getByRole("button", { name: "Close dev panel" }).click()
    await expect(preview).toBeVisible()
    await expect(
      preview.getByText("MOCK · Simulated responses in production cards"),
    ).toBeVisible()
    if (id === "mixed") {
      const count = preview.getByRole("status")
      await expect(count).toContainText(
        "61/61 scenarios loaded · 74 cards · 46/46 applicable sites · 0 missing · 0 failed · 8 not applicable",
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
      (scenario) => scenario.id === "mixed",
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
    if (id !== "mixed") await checkInventory(samples)
    if (id === "mixed") {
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
      if (id !== "mixed") {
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
      if (id === "details" && sample === "detail") {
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
    if (id === "routes") {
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
    if (id === "details") {
      await expect(preview).toContainText("2026-12-14T00:00:00.000Z")
      await expect(preview).toContainText("16,384")
      await expect(preview).toContainText("structured_outputs")
    }
    if (id === "tokens") {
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
    if (id === "mixed") {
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
      await preview.getByRole("button", { name: "Expand all" }).click()
      await expect(offers).toHaveAttribute("aria-expanded", "true")
      await expect(preview.locator("a[href]")).toHaveCount(0)
    }
    if (id === "mixed") {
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
  const {
    preview,
    cards,
    openMixed,
    checkInventory,
    shape,
    assertUnsupported,
  } = previewSession
  await checkInventory(await openMixed())
  await preview.getByRole("button", { name: "Expand all" }).click()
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
  const footer = preview.getByText(/MOCK · Management only/).locator("..")
  await expect(cards.last()).toContainText("time-window-model")
  await expect(packets.last()).toContainText("Expected empty catalog")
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
    { id: "filters", target: shape.locator("..") },
    { id: "controls", target: preview.getByRole("status").locator("..") },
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
  await shape.selectOption("03")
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
  await preview.getByRole("button", { name: "Expand all" }).click()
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
  await shape.selectOption("07")
  await expect(cards).toHaveCount(7)
  await expect(preview.getByRole("status")).toContainText(
    "4/4 applicable sites · 0 missing · 0 failed",
  )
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
  await preview.getByRole("button", { name: "Expand all" }).click()
  await expect(
    dual.getByRole("group", { name: "Base rates" }),
  ).not.toContainText("$0.25")
  await expect(plan.first()).toContainText("channels available to your plan")
  await expect(plan.last()).toContainText(
    "including channels unavailable to your plan",
  )
  await captureSample("shape-07", preview)
  await shape.selectOption("01")
  await expect(cards).toHaveCount(12)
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
  await timed.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton).click()
  const height = await timed.evaluate((node) => node.scrollHeight)
  await page.setViewportSize({ width: 1536, height: height + 320 })
  const assertWindows = async (group: string) => {
    await timed.locator("details:not([open]) > summary").click()
    await expect(timed).toContainText("Input · Reference")
    await expect(timed).toContainText(
      group === "priority" ? "$6.00/M" : "$3.00/M",
    )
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
  await shape.selectOption("04")
  await expect(cards).toHaveCount(7)
  await expect(preview.getByRole("status")).toContainText(
    "3/3 applicable sites",
  )
  await preview.getByRole("button", { name: "Expand all" }).click()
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
  await expect(peak.getByRole("table")).toContainText("Asia/Shanghai")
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
  await expect(peak.locator(".model-route-price-summary")).toContainText(
    "30.00/M",
  )
  await expect(
    peak
      .getByRole("button", { pressed: false })
      .filter({ hasText: "40% discount" }),
  ).toBeVisible()
  await captureSample("peak-collapsed", peak)
  await toggle.click()
  await peak.getByRole("button", { name: "Restore auto" }).click()
  await expect(peak.getByRole("table")).toContainText("Asia/Shanghai")
  await expect(peak.getByRole("table")).not.toContainText("100.0000")
  await expect(right.getByTestId("model-list-model-details")).toContainText(
    /messages/i,
  )
  await expect(peak.locator(".model-route-price-summary")).toContainText(
    "10.00/M",
  )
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
    await shape.selectOption(id)
    await expect(cards).toHaveCount(count)
    await expect(preview.getByRole("status")).toContainText(
      "0 missing · 0 failed",
    )
    await preview.getByRole("button", { name: "Expand all" }).click()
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
      const applied = "Rates below include the 2× group multiplier"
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
  await shape.selectOption("09")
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
  await preview.getByRole("button", { name: "Expand all" }).click()
  for (const card of await cards.all())
    await expect(card).not.toContainText(/[$¥]|Lowest price/)
  await captureSample("shape-09", preview)
  await shape.selectOption("06")
  await expect(cards).toHaveCount(12)
  await expect(preview.getByRole("status")).toContainText(
    "6/6 applicable sites · 0 missing · 0 failed",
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
  await preview.getByRole("button", { name: "Expand all" }).click()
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
  await shape.selectOption("10")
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
  await site.selectOption("voapi-v2")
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
    await site.selectOption(managed)
    await expect(cards).toHaveCount(0)
    await expect(preview).toContainText("Management only · " + managed)
  }
  await site.selectOption("relayfor")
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
  await site.selectOption("")
  await expect(cards).toHaveCount(3)
  await preview.getByRole("button", { name: "Exit preview" }).click()
  await expect(preview).toHaveCount(0)
  await expect(list).toBeVisible()
  await expect(
    list.getByTestId(MODEL_LIST_TEST_IDS.modelExpandButton),
  ).toHaveCount(0)
})
