import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { API_CREDENTIAL_PROFILES_TEST_IDS as ids } from "../../../src/features/ApiCredentialProfiles/testIds.ts"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"

/** Refresh an existing credential through its real UI; preserve the key and user tabs. */
export async function runTeamorouterTelemetry({
  context,
  extensionId,
  evidenceDir,
}) {
  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#apiCredentialProfiles",
    language: "zh-CN",
    dismissUpdateLog: true,
  })
  const network = []
  const pending = []
  const endpoints = [
    "/v1/models",
    "/v1/billing/balance",
    "/v1/billing/costs",
    "/v1/usage",
  ]
  const listener = (response) => {
    const url = new URL(response.url())
    if (
      !/^(api\.)?teamorouter\.(com|cn)$/.test(url.hostname) ||
      !endpoints.includes(url.pathname)
    )
      return
    pending.push(
      (async () => {
        const body = await response.json().catch(() => ({}))
        network.push({
          endpoint: url.pathname,
          status: response.status(),
          method: response.request().method(),
          ...(url.searchParams.has("start_time")
            ? {
                start: Number(url.searchParams.get("start_time")),
                end: Number(url.searchParams.get("end_time")),
                echoedStart: body.start_time,
                echoedEnd: body.end_time,
              }
            : {}),
        })
      })(),
    )
  }
  context.on("response", listener)
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const rows = page.locator('[data-testid^="api-credential-profile-row-"]')
    const name = process.env.TEAMOROUTER_CREDENTIAL_NAME
    const matching = rows.filter({
      hasText: name || /https:\/\/(api\.)?teamorouter\.(com|cn)(?:\/|\s|$)/,
    })
    const ready = await matching
      .first()
      .waitFor({ state: "visible", timeout: 30_000 })
      .then(
        () => true,
        () => false,
      )
    if (!ready)
      return {
        skipped: true,
        reason:
          "No saved TeamoRouter API credential; add one through the credential library",
      }
    const row = matching.first()
    const rowId = await row.getAttribute("data-testid")
    const expand = async () => {
      if (!(await row.getByTestId(ids.telemetryBalance).isVisible()))
        await row.getByTestId(ids.telemetryToggle).click()
    }
    await expand()
    const panel = row.getByTestId(ids.telemetryPanel)
    const refresh = panel.getByRole("button", { name: "刷新", exact: true })
    await refresh.click()
    await expect(refresh).toBeEnabled({ timeout: 90_000 })
    await Promise.all(pending)
    for (const endpoint of endpoints)
      expect(
        network.some(
          (entry) => entry.endpoint === endpoint && entry.status === 200,
        ),
        `${endpoint} returned 200`,
      ).toBe(true)
    expect(
      network.every((entry) => entry.method === "GET" && entry.status === 200),
    ).toBe(true)
    for (const entry of network.filter((entry) => entry.start !== undefined)) {
      expect(entry.start).toBeGreaterThan(1_000_000_000)
      expect(entry.end).toBeLessThan(10_000_000_000)
      expect(entry.end).toBeGreaterThan(entry.start)
      expect(entry.echoedStart).toBe(entry.start)
      expect(entry.echoedEnd).toBe(entry.end)
    }
    for (const id of [
      ids.telemetryBalance,
      ids.telemetryTodayUsage,
      ids.telemetryTodayRequests,
      ids.telemetryModels,
    ])
      await expect(row.getByTestId(id)).not.toContainText("未提供")
    await expect(panel).not.toContainText("请求失败")
    await expect(panel).toContainText("仅统计当前 API Key")
    const visible = await panel.innerText()
    await row.screenshot({
      path: path.join(evidenceDir, "telemetry-after.png"),
      animations: "disabled",
    })
    await page.reload({ waitUntil: "domcontentloaded" })
    const restored = page.getByTestId(rowId)
    await expect(restored).toBeVisible({ timeout: 60_000 })
    await expand()
    await expect(restored.getByTestId(ids.telemetryPanel)).toHaveText(visible, {
      useInnerText: true,
    })
    await fs.writeFile(
      path.join(evidenceDir, "telemetry.json"),
      JSON.stringify({ network, visible, persistedAfterReload: true }, null, 2),
    )
    return { ok: true }
  } finally {
    context.off("response", listener)
    await page.close()
  }
}
