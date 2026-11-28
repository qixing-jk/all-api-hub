import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { API_CREDENTIAL_PROFILES_TEST_IDS as ids } from "../../../src/features/ApiCredentialProfiles/testIds.ts"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"
import { readCredentialConfig } from "./key-identity.mjs"

/** Refresh an existing credential through its real UI; preserve the key and user tabs. */
export async function runTeamorouterTelemetry({
  context,
  extensionId,
  serviceWorker,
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
  const matchedRequests = new Set()
  const endpoints = [
    "/v1/models",
    "/v1/billing/balance",
    "/v1/billing/costs",
    "/v1/usage",
  ]
  try {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const rows = page.locator('[data-testid^="api-credential-profile-row-"]')
    const name = process.env.TEAMOROUTER_CREDENTIAL_NAME
    const providerRows = rows.filter({
      hasText: /https:\/\/(api\.)?teamorouter\.(com|cn)(?:\/|\s|$)/,
    })
    const matching = name
      ? providerRows.filter({
          has: page.getByRole("heading", { name, exact: true }),
        })
      : providerRows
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
    await expect(
      matching,
      "Select one TeamoRouter credential by its exact name",
    ).toHaveCount(1)
    const rowId = await matching.getAttribute("data-testid")
    const row = page.getByTestId(rowId)
    const profileId = rowId.slice("api-credential-profile-row-".length)
    const readProfile = async () =>
      (await readCredentialConfig(serviceWorker)).profiles.find(
        (profile) => profile.id === profileId,
      )
    const selectedProfile = await readProfile()
    if (!selectedProfile)
      throw new Error("Selected credential was not found in storage")
    const origin = new URL(selectedProfile.baseUrl).origin
    const bearer = `Bearer ${selectedProfile.apiKey}`
    const before = selectedProfile.telemetrySnapshot?.lastSyncTime ?? 0
    const expand = async () => {
      if (!(await row.getByTestId(ids.telemetryBalance).isVisible()))
        await row.getByTestId(ids.telemetryToggle).click()
    }
    await expand()
    const panel = row.getByTestId(ids.telemetryPanel)
    const refresh = panel.getByRole("button", { name: "刷新", exact: true })
    // Refresh is issued by this Options page. Track requests started here for
    // this profile, then accept responses only to those request instances.
    const observeRequest = (request) => {
      const url = new URL(request.url())
      if (
        url.origin === origin &&
        endpoints.includes(url.pathname) &&
        request.headers().authorization === bearer
      )
        matchedRequests.add(request)
    }
    const observeResponse = (response) => {
      const request = response.request()
      if (!matchedRequests.has(request)) return
      const url = new URL(response.url())
      pending.push(
        (async () => {
          const body = await response.json().catch(() => null)
          network.push({
            endpoint: url.pathname,
            status: response.status(),
            method: request.method(),
            start: url.searchParams.get("start_time"),
            end: url.searchParams.get("end_time"),
            echoedStart: body?.start_time,
            echoedEnd: body?.end_time,
          })
        })(),
      )
    }
    page.on("request", observeRequest)
    page.on("response", observeResponse)
    try {
      await refresh.click()
      await expect
        .poll(
          async () =>
            (await readProfile())?.telemetrySnapshot?.lastSyncTime ?? 0,
          { timeout: 90_000 },
        )
        .toBeGreaterThan(before)
      await expect(refresh).toBeEnabled({ timeout: 90_000 })
      await Promise.all(pending)
    } finally {
      page.off("request", observeRequest)
      page.off("response", observeResponse)
    }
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
    const updated = await readProfile()
    const lastSyncTime = updated.telemetrySnapshot.lastSyncTime
    const refreshedAt = await page.evaluate(
      (timestamp) => new Date(timestamp).toLocaleString(),
      lastSyncTime,
    )
    await expect(panel).toContainText(`最近刷新 ${refreshedAt}`)
    const windowed = network.filter(({ endpoint }) =>
      ["/v1/billing/costs", "/v1/usage"].includes(endpoint),
    )
    const [firstWindow] = windowed
    for (const entry of windowed) {
      expect(entry.start).toMatch(/^\d{10}$/)
      expect(entry.end).toMatch(/^\d{10}$/)
      expect(Number(entry.start)).toBeGreaterThan(1_000_000_000)
      expect(Number(entry.end)).toBeGreaterThan(Number(entry.start))
      expect(entry.echoedStart).toBe(Number(entry.start))
      expect(entry.echoedEnd).toBe(Number(entry.end))
      expect([entry.start, entry.end]).toEqual([
        firstWindow.start,
        firstWindow.end,
      ])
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
    await page.close()
  }
}
