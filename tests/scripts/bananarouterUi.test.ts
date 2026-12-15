import { chromium } from "@playwright/test"
import { expect, it, vi } from "vitest"

import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "~/features/AccountManagement/testIds"
import { describeScenarioError } from "~~/scripts/cdp/ui-scenarios.mjs"
import {
  createBananaRouterConsoleClient,
  refreshBananaRouterBalance,
} from "~~/scripts/suites/bananarouter/ui.mjs"

it.each(["GET", "DELETE"])(
  "keeps %s call logs and nested credentials out of scenario reports",
  async (method) => {
    const token = "fixture-private-bearer"
    const timeout = new Error(`Timeout. Authorization: Bearer ${token}`, {
      cause: new Error(token),
    })
    const request = {
      get: vi.fn().mockRejectedValue(timeout),
      delete: vi.fn().mockRejectedValue(timeout),
    }
    const client = createBananaRouterConsoleClient(request, token)
    const error = await (
      method === "GET"
        ? client.siteGet("/api/tokens", 500)
        : client.deleteToken(5, 500)
    ).catch(describeScenarioError)
    expect(JSON.stringify(error)).not.toContain(token)
    expect(error).toEqual({ message: expect.stringContaining(method) })
  },
)

it("reports HTTP failures but never serializes invalid response bodies", async () => {
  const get = vi
    .fn()
    .mockResolvedValueOnce({
      status: () => 200,
      json: async () => {
        throw new Error("sensitive payload")
      },
    })
    .mockResolvedValueOnce({ status: () => 503 })
  const remove = vi
    .fn()
    .mockResolvedValueOnce({ ok: () => false, status: () => 403 })
    .mockResolvedValueOnce({ ok: () => false, status: () => 404 })
  const client = createBananaRouterConsoleClient(
    { get, delete: remove },
    "fixture",
  )
  await expect(client.siteGet("/api/tokens/1/secret")).rejects.toThrow(
    /invalid JSON/i,
  )
  await expect(client.siteGet("/api/tokens")).rejects.toThrow(/503/)
  await expect(client.deleteToken(1, 100)).rejects.toThrow(/403/)
  await expect(client.deleteToken(1, 100)).resolves.toBeUndefined()
})

it("waits for the manual refresh success before reading a changed native balance", async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.setContent(`<main>
    <button data-testid="${accounts.rowMoreActionsButton}" onclick="document.querySelector('#refresh').hidden=false">More</button>
    <button hidden id="refresh" data-testid="${accounts.rowRefreshMenuItem}" onclick="setTimeout(() => { document.querySelector('#toast').hidden=false }, 100)">Refresh</button>
  </main><div hidden id="toast">Fixture refreshed successfully!</div>`)
    const snapshot = (time: number, value: string) => ({
      site_name: "Fixture",
      last_sync_time: time,
      health: { status: "healthy" },
      account_info: {
        balance: {
          positions: [
            {
              id: "balance",
              asset: { kind: "currency", code: "CNY" },
              amount: { status: "known", value, observedAt: time },
            },
          ],
        },
      },
    })
    let reads = 0
    const read = async () =>
      ++reads === 1
        ? snapshot(1, "333")
        : (await page.locator("#toast").isVisible())
          ? snapshot(3, "321.90")
          : snapshot(2, "322")
    await expect(
      refreshBananaRouterBalance(page, page.locator("main"), read),
    ).resolves.toBe(321.9)
  } finally {
    await browser.close()
  }
})
