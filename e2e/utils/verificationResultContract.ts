import type { BrowserContext, Page } from "@playwright/test"

import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { mockBank } from "~~/tests/services/modelQuality/mockFingerprints"

/** Route public bank downloads in extension pages and the MV3 worker. */
export async function serveFingerprintBanks(context: BrowserContext) {
  const reads: string[] = []
  await context.route(
    "https://raw.githubusercontent.com/**/HEAD/data/*",
    async (route) => {
      const url = route.request().url()
      const name = url.endsWith("shared_detector.bin")
        ? "dubias.bin"
        : "modeltrace.json"
      reads.push(name)
      await route.fulfill({
        body: Buffer.from(mockBank(name)),
      })
    },
  )
  return reads
}

/** Exercise both real result producers in each host, including the content-script shadow root. See docs/development/verification-results.md. */
export async function expectVerificationResultContract(
  page: Page,
  baseUrl: string,
  source: "account" | "profile" | "web",
) {
  await serveFingerprintBanks(page.context())
  const workspace = page.getByTestId("verification-workspace")
  const detail = workspace.locator("[data-verification-detail]:visible")
  const header = workspace.getByTestId("verification-active-test")
  const message = "Project credential expired"
  let calls = 0
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.context().route(baseUrl + "/v1/chat/completions", (route) => {
    calls++
    return route.fulfill({ status: 401, json: { error: { message } } })
  })
  for (const [id, title, count] of [
    ["identity", "Model authenticity", 3],
    ["text", "Text generation", 1],
  ] as const) {
    const capture = async (state: string) => {
      if (!process.env.AAH_VISUAL_CAPTURE_DIR) return
      const name = source + "-" + id + "-" + state
      await workspace.screenshot({
        path: test.info().outputPath(name + ".png"),
        animations: "disabled",
      })
      await detail.screenshot({
        path: test.info().outputPath(name + "-detail.png"),
        animations: "disabled",
      })
    }
    await workspace.getByRole("button", { name: title, exact: true }).click()
    const before = calls
    await detail.getByTestId("probe-intro-run-button").click()
    await expect(header).toContainText(
      id === "identity" ? "Needs retry" : "Fail",
    )
    await expect(detail).toContainText(message)
    // Both the shared owners and the rendered disclosure contract are mandatory.
    await expect(
      header.locator('[data-verification-status="fail"]:visible'),
    ).toHaveCount(1)
    const requests = detail.locator("section[data-verification-request]")
    await expect(requests).toHaveCount(count)
    const outcome = detail.getByRole("alert")
    await expect(outcome).toHaveAttribute("data-verification-message", "")
    await expect(outcome).toHaveAttribute("data-tone", "destructive")
    await expect(outcome).toBeVisible()
    if (id === "text") {
      await expect(outcome).toContainText("HTTP 401")
      await expect(outcome).toContainText(message)
    } else {
      await expect(outcome).toContainText("Usable replies 0 / 3")
    }
    const first = detail
      .locator("[data-verification-message], [data-verification-request]")
      .first()
    await expect(first).toHaveRole("alert")
    for (const row of await requests.all()) {
      if (id === "identity") {
        // Unusual replies open by default so the reason and retry are reachable;
        // usable ones stay collapsed. Every row still exposes its own summary.
        const trigger = row.locator("button[aria-expanded]").first()
        await expect(trigger).toBeVisible()
        await expect(trigger).toContainText("HTTP 401")
        await expect(trigger).toContainText(message)
        await expect(trigger).toContainText(/\d+(?:\.\d+)?(?:ms|s)/)
        await expect(trigger).toHaveAttribute("aria-expanded", "true")
        await expect(row.locator("pre")).not.toHaveCount(0)
      } else {
        const trigger = row.getByRole("button", { expanded: false })
        await expect(trigger).toBeVisible()
        await expect(trigger).toHaveText("Request details")
        await expect(row.locator("pre")).toHaveCount(0)
      }
    }
    await capture("closed")
    const row = requests.first()
    const toggle = row.locator("button[aria-expanded]").first()
    if (id === "identity") {
      // The failed reply is already open; collapsing and reopening keeps it
      // independently reversible without dispatching another request.
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-expanded", "false")
      await expect(row.locator("pre")).toHaveCount(0)
      await capture("collapsed")
      await toggle.click()
    } else {
      await toggle.click()
    }
    await expect(toggle).toHaveAttribute("aria-expanded", "true")
    const fields = row.locator("section[data-verification-field]")
    await expect(fields).toHaveCount(2)
    for (const [index, key] of ["input", "output"].entries()) {
      const field = fields.nth(index)
      await expect(field).toHaveAttribute("data-verification-field", key)
      await expect(field.getByRole("heading")).toHaveText(new RegExp(key, "i"))
      await expect(
        field.getByRole("button", { name: "Copy " + key }),
      ).toBeVisible()
      await expect(field.locator("pre")).toContainText(
        index === 0 ? "gpt-5.4" : "401",
      )
    }
    await detail.locator("pre").last().scrollIntoViewIfNeeded()
    await capture("open")
    await toggle.click()
    await expect(row.locator("pre")).toHaveCount(0)
    expect(calls).toBe(before + count)
  }
}
