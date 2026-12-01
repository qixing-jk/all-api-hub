import { chromium } from "@playwright/test"
import { expect, it } from "vitest"

import { copyMidcodeInviteLink } from "~~/scripts/suites/midcode/actions.mjs"
import {
  findMidcodeModelRow,
  matchesMidcodePublishedAmounts,
} from "~~/scripts/suites/midcode/models.mjs"

it("requires the full set of published CNY amounts", () => {
  const published = ["¥4.2500 / 1M 输入 + ¥19.5500 / 1M 输出"]
  expect(
    matchesMidcodePublishedAmounts("Input ¥4.25/M Output ¥19.55/M", published),
  ).toBe(true)
  expect(
    matchesMidcodePublishedAmounts("Input ¥4.25/M Output ¥19.56/M", published),
  ).toBe(false)
  expect(
    matchesMidcodePublishedAmounts("Input ¥19.55/M Output ¥4.25/M", published),
  ).toBe(false)
  expect(
    matchesMidcodePublishedAmounts(
      "Input ¥4.25/M Output ¥19.55/M Cache ¥2.50/M",
      published,
    ),
  ).toBe(false)
  expect(matchesMidcodePublishedAmounts("No rates", [""])).toBe(false)
})

it("matches image prices to their published sizes", () => {
  const published = ["1k ¥0.1000 / 2k ¥0.2000 / 张"]
  expect(
    matchesMidcodePublishedAmounts(
      "Image size: 1k\nImages · Images\nCNY: ¥0.1000\nImage size: 2k\nImages · Images\nCNY: ¥0.2000",
      published,
      "image",
    ),
  ).toBe(true)
  expect(
    matchesMidcodePublishedAmounts(
      "Image size: 1k\nImages · Images\nCNY: ¥0.2000\nImage size: 2k\nImages · Images\nCNY: ¥0.1000",
      published,
      "image",
    ),
  ).toBe(false)
})

it("finds the exact model row beyond mounted substring siblings and a retained scroll offset", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    await page.setContent(`<div data-testid="model-list-display"><div data-virtuoso-scroller="true" style="height:240px;overflow:auto"><div id="space" style="height:1440px;position:relative"></div></div></div>
      <script>
      const scroller = document.querySelector('[data-virtuoso-scroller]')
      function render() {
        const start = Math.floor(scroller.scrollTop / 120)
        document.getElementById('space').innerHTML = Array.from({length: Math.min(3,12-start)}, (_,offset) => {
          const index = start + offset
          const name = index === 7 ? 'gpt-image-2.5' : 'gpt-image-2.5-sibling-' + index
          return '<article data-model-row-key="row-' + index + '" style="position:absolute;top:' + index * 120 + 'px;height:120px"><h3>' + name + '</h3><p>' + (index === 7 ? '1k ¥0.1020 / 张' : '¥0.1020 / 次') + '</p></article>'
        }).join('')
      }
      scroller.addEventListener('scroll', render)
      scroller.scrollTop = 1080
      render()
      </script>`)
    expect(
      await page
        .getByRole("heading", { name: "gpt-image-2.5", exact: true })
        .count(),
    ).toBe(0)
    const row = await findMidcodeModelRow(
      page,
      { routing_model: "gpt-image-2.5", name: "gpt-image-2.5" },
      { timeoutMs: 2_000 },
    )
    expect(await row.getAttribute("data-model-row-key")).toBe("row-7")
    expect(await row.innerText()).toContain("1k ¥0.1020 / 张")
  } finally {
    await browser.close()
  }
})

it("copies a new invite link through native clipboard without changing unrelated permissions", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const context = await browser.newContext()
    const origin = "https://midcode-runner.invalid"
    await context.grantPermissions(
      ["geolocation", "clipboard-read", "clipboard-write"],
      { origin },
    )
    await context.route(`${origin}/`, (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<button data-testid="account-management-row-copy-invite-link-menu-item" onclick="navigator.clipboard.writeText('https://midcode.cc/register?ref=fresh-invite')">Copy invite</button>`,
      }),
    )
    const page = await context.newPage()
    await page.goto(origin)
    await page.evaluate(() => {
      ;(window as any).originalClipboardWrite = navigator.clipboard.writeText
    })
    const copied = await copyMidcodeInviteLink({ page })
    expect(copied).toEqual({
      link: "https://midcode.cc/register?ref=fresh-invite",
      method: "native-clipboard-fulfilled",
    })
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      copied.link,
    )
    expect(
      await page.evaluate(
        async () =>
          (await navigator.permissions.query({ name: "geolocation" })).state,
      ),
    ).toBe("granted")
    expect(
      await page.evaluate(
        () =>
          navigator.clipboard.writeText ===
          (window as any).originalClipboardWrite,
      ),
    ).toBe(true)
  } finally {
    await browser.close()
  }
})

it.each(["manual", "failure"])(
  "restores the native clipboard method after a rejected write (%s)",
  async (mode) => {
    const browser = await chromium.launch({ headless: true })
    try {
      const context = await browser.newContext()
      const origin = "https://midcode-copy-fixture.invalid"
      await context.route(`${origin}/`, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: `<button data-testid="account-management-row-copy-invite-link-menu-item" onclick="navigator.clipboard.writeText('https://midcode.cc/register?ref=manual-invite').catch(() => ${mode === "manual" ? "document.getElementById('fallback').hidden = false" : "undefined"})">Copy invite</button><div id="fallback" hidden data-testid="account-management-invite-link-manual-copy-dialog"><textarea data-testid="account-management-invite-link-manual-copy-textarea">https://midcode.cc/register?ref=manual-invite</textarea></div>`,
        }),
      )
      const page = await context.newPage()
      await page.goto(origin)
      await page.evaluate(() => {
        navigator.clipboard.writeText = async () => {
          throw new Error("fixture clipboard denied")
        }
        ;(window as any).originalClipboardWrite = navigator.clipboard.writeText
        navigator.clipboard.readText = async () => {
          throw new Error("Existing clipboard must not be read")
        }
      })
      const result = copyMidcodeInviteLink({ page, timeoutMs: 500 })
      if (mode === "manual")
        await expect(result).resolves.toEqual({
          link: "https://midcode.cc/register?ref=manual-invite",
          method: "manual-copy-dialog",
        })
      else await expect(result).rejects.toThrow()
      expect(
        await page.evaluate(
          () =>
            navigator.clipboard.writeText ===
            (window as any).originalClipboardWrite,
        ),
      ).toBe(true)
    } finally {
      await browser.close()
    }
  },
)
