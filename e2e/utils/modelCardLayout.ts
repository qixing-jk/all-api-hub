import { expect, type Locator } from "@playwright/test"

export type LayoutSample =
  "route" | "detail" | "new-api" | "sub2api" | "pm-candidates" | "refable"

/** Independent expectations for the English preview data, including every offer. */
export const modelCardCases = {
  "pm-candidates": {
    bands: ["Compare groups", "Item prices", "Endpoint Type"],
    site: "PM-API",
    model: "group-chat",
    summary: "2 groups · Price details",
    summaryRates: 2,
    offers: [3, 3],
    base: 3,
  },
  refable: {
    bands: ["Item prices", "Endpoint Type"],
    site: "Refable",
    model: "dual-price",
    summary: "Details",
    summaryRates: 2,
    offers: [],
    base: 2,
  },
  route: {
    bands: ["Compare routes"],
    site: "BananaRouter",
    model: "gpt-image-2",
    summary: "3 routes · Rates and rules",
    summaryRates: 1,
    offers: [1, 1, 3],
    base: 0,
  },
  detail: {
    bands: [
      "Item prices",
      "Architecture",
      "Capabilities and defaults",
      "Routing provider",
      "Lifecycle and aliases",
    ],
    site: "OpenRouter",
    model: "openai/gpt-4o",
    summary: "Details",
    summaryRates: 3,
    offers: [],
    base: 3,
  },
  "new-api": {
    bands: ["Compare groups", "Item prices", "Endpoint Type"],
    site: "New API",
    model: "claude-sonnet-4-5",
    summary: "2 groups · Price details",
    summaryRates: 4,
    offers: [5, 5],
    base: 5,
  },
  sub2api: {
    bands: ["Bound rates"],
    site: "Sub2API",
    model: "gpt-5-mini",
    summary: "Rate details",
    summaryRates: 3,
    offers: [4],
    base: 0,
  },
} satisfies Record<
  LayoutSample,
  {
    site: string
    model: string
    summary: string
    bands: string[]
    summaryRates: number
    offers: number[]
    base: number
  }
>

/** Check rendered geometry independently of the classes used to achieve it. */
export async function assertModelQuoteLayout(
  panel: Locator,
  sample: LayoutSample,
) {
  const { offers, base, bands } = modelCardCases[sample]
  for (const name of bands) {
    const band = panel.getByRole("region", { name, exact: true })
    const title = band.getByRole("heading", { name, exact: true })
    await expect(title).toBeVisible()
    await expect(title).toHaveCSS("font-size", "12px")
    await expect(title).toHaveCSS("font-weight", "600")
  }
  if (sample === "detail") {
    const capabilities = panel.getByRole("region", {
      name: "Capabilities and defaults",
    })
    const parameters = capabilities.getByRole("definition")
    await expect(parameters).toHaveCSS("font-size", "12px")
    expect((await parameters.boundingBox())!.width).toBeCloseTo(
      (await capabilities.boundingBox())!.width,
    )
  }
  const summary = panel
    .locator("..")
    .locator('[data-slot="model-rate-value"]:visible')
  const summaryColors = await summary.evaluateAll((nodes) =>
    nodes.map((node) => ({
      meter: node.closest('[data-slot="model-rate"]')!.firstElementChild!
        .textContent,
      color: getComputedStyle(node).color,
    })),
  )
  const rows = panel
    .getByRole("listitem")
    .filter({ has: panel.page().locator("dl") })
  const schedule = panel.getByRole("group", { name: "Base rates", exact: true })
  await expect(rows).toHaveCount(offers.length)
  await expect(schedule).toHaveCount(base ? 1 : 0)
  const meters = [...offers, ...(base ? [base] : [])]
  const allRows = rows.or(schedule)
  expect(meters.length).toBeGreaterThan(0)
  const geometry = await allRows.evaluateAll((nodes) =>
    nodes.map((row) => {
      const bounds = row.getBoundingClientRect()
      const panel = row
        .closest('[data-slot="card-content"]')!
        .getBoundingClientRect()
      const style = getComputedStyle(row)
      const grid = row.querySelector("dl")!
      const rates = getComputedStyle(grid)
      const cells = Array.from(grid.querySelectorAll("dt"), (term) => {
        const value = term.nextElementSibling!
        const label = term.getBoundingClientRect()
        const amount = value.getBoundingClientRect()
        return {
          meter: term.textContent,
          color: getComputedStyle(value).color,
          x: Math.round(label.left - bounds.left),
          y: Math.round(label.top - bounds.top),
          amountX: Math.round(amount.left - bounds.left),
          stacked: amount.top >= label.bottom - 1,
          labelSize: getComputedStyle(term).fontSize,
          amountSize: getComputedStyle(value).fontSize,
          numeric: getComputedStyle(value).fontVariantNumeric,
        }
      })
      return {
        width: bounds.width,
        row: {
          insetLeft: Math.round(bounds.left - panel.left),
          insetRight: Math.round(panel.right - bounds.right),
          display: style.display,
          gap: style.gap,
          padding: style.paddingBlock,
        },
        rates: { display: rates.display, gap: rates.gap },
        cells,
      }
    }),
  )
  for (const [i, { row, rates, cells, width }] of geometry.entries()) {
    expect(row).toEqual({
      insetLeft: 16,
      insetRight: 16,
      display: "grid",
      gap: "8px 16px",
      padding: "8px",
    })
    expect(rates).toEqual({ display: "grid", gap: "8px 12px" })
    expect(cells).toHaveLength(meters[i]!)
    if (sample === "route" && i === 2) {
      // OAI-5x bills tokens, so it has no Request meter from the per-call summary.
      expect(cells.map((cell) => cell.meter)).toEqual([
        "Input",
        "Image input tokens",
        "Image output tokens",
      ])
    } else {
      for (const { meter, color } of summaryColors) {
        expect(
          cells.find((cell) => cell.meter === meter)?.color,
          sample + " " + meter,
        ).toBe(color)
      }
    }
    const start = width >= 544 ? 192 : 0
    const available = width - start
    const tracks = Math.min(cells.length, Math.floor((available + 12) / 116))
    for (const [index, cell] of cells.entries()) {
      expect(cell.x).toBe(
        Math.round(start + ((index % tracks) * (available + 12)) / tracks),
      )
      if (index >= tracks)
        expect(cell.y).toBeGreaterThan(cells[index - tracks]!.y)
      else expect(cell.y).toBe(cells[0]!.y)
    }
    for (const cell of cells) {
      expect(cell).toMatchObject({
        labelSize: "12px",
        amountSize: "12px",
        numeric: "tabular-nums",
        stacked: cells.length > 1,
      })
      if (cells.length > 1) expect(cell.amountX).toBe(cell.x)
      else expect(cell.amountX).toBeGreaterThan(cell.x)
    }
    if (base && i < offers.length) {
      const positions = (list: typeof cells) =>
        list.map(({ meter, x, amountX }) => ({ meter, x, amountX }))
      expect(positions(cells)).toEqual(positions(geometry.at(-1)!.cells))
    }
  }
}

/** The preview uses default density and text size. Check both sides of the control. */
export async function assertModelCardFrame(
  card: Locator,
  sample: LayoutSample,
) {
  const contents = card.locator(':scope > [data-slot="card-content"]')
  await expect(contents).toHaveCount(2)
  const toggle = card.locator(":scope > button[aria-controls][aria-expanded]")
  await expect(toggle).toHaveCount(1)
  await expect(toggle).toHaveCSS("justify-content", "space-between")
  await expect(toggle).toHaveCSS("padding", "8px 16px")
  await expect(toggle).toHaveCSS("font-size", "12px")
  await expect(toggle).toHaveCSS("font-weight", "500")
  for (const content of await contents.all()) {
    await expect(content).toHaveCSS("padding", "16px")
  }
  const summary = contents.first()
  await expect(summary.locator(":scope > div")).toHaveCSS("row-gap", "12px")
  await assertModelSummaryRates(summary, modelCardCases[sample].summaryRates)
}

/** Measure the rendered rates. A display:contents parent can report unused gaps. */
export async function assertModelSummaryRates(
  container: Locator,
  count: number,
) {
  const rates = container.locator('[data-slot="model-rate"]:visible')
  await expect(rates).toHaveCount(count)
  const items = await rates.evaluateAll((nodes) =>
    nodes.map((node) => {
      const amount = node.querySelector('[data-slot="model-rate-value"]')!
      const price = getComputedStyle(amount)
      const { left, right, top, bottom } = node.getBoundingClientRect()
      return {
        bounds: { left, right, top, bottom },
        label: getComputedStyle(node.firstElementChild!).fontSize,
        gap: getComputedStyle(node).columnGap,
        size: price.fontSize,
        weight: price.fontWeight,
        numeric: price.fontVariantNumeric,
      }
    }),
  )
  const columns: number[] = []
  const rows: number[] = []
  for (const [index, { bounds, ...style }] of items.entries()) {
    expect(style).toEqual({
      label: "14px",
      gap: "8px",
      size: "14px",
      weight: "500",
      numeric: "tabular-nums",
    })
    const previous = items[index - 1]?.bounds
    if (previous) {
      if (bounds.top >= previous.bottom) rows.push(bounds.top - previous.bottom)
      else columns.push(bounds.left - previous.right)
    }
  }
  if (process.env.AAH_VISUAL_CAPTURE_DIR)
    console.info("Summary gaps", container.page().viewportSize(), {
      columns,
      rows,
    })
  expect
    .soft(columns, "Horizontal gaps between summary rates")
    .toEqual(columns.map(() => 24))
  expect
    .soft(rows, "Vertical gaps between summary rows")
    .toEqual(rows.map(() => 8))
  return rows.length + 1
}

/** Check the effective prices and their base as one aligned six-meter grid. */
export async function assertSixMeterLayout(card: Locator) {
  const grids = card
    .locator("dl")
    .filter({ has: card.page().locator("dt").nth(5) })
  await expect(grids).toHaveCount(3)
  const inset =
    (await card.boundingBox())!.width -
    (await grids.first().locator("xpath=ancestor::li").boundingBox())!.width
  for (const [width, columns] of [
    [300, 2],
    [719, 3],
    [720, 3],
    [943, 6],
    [1019, 6],
    [1020, 6],
  ] as const) {
    await card.evaluate((node, w) => {
      node.style.width = w + "px"
    }, width + inset)
    const layouts = await grids.evaluateAll((nodes) =>
      nodes.map((grid) => {
        const cells = Array.from(grid.querySelectorAll("dt"), (node) =>
          node.getBoundingClientRect(),
        )
        return {
          x: cells.map((cell) => Math.round(cell.x)),
          rows: cells.map((cell) => cell.y - cells[0]!.y),
        }
      }),
    )
    for (const layout of layouts) {
      expect(new Set(layout.x).size, width + "px").toBe(columns)
      expect(new Set(layout.rows).size).toBe(6 / columns)
      expect(layout.x).toEqual(layouts[0]!.x)
    }
  }
  await card.evaluate((node) => node.style.removeProperty("width"))
}
