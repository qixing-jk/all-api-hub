import { EventEmitter } from "node:events"
import { expect, it, vi } from "vitest"

import {
  findOwnedAccount,
  guardCheckInPosts,
  observeCheckInRequests,
  walletMatchesGrant,
} from "~~/scripts/suites/tokenfuture/evidence.mjs"

it("counts POSTs at dispatch and attributes receipts to the right request", async () => {
  const context = new EventEmitter()
  const endpoint = "https://tokenfuture.si/api/v1/user/checkin"
  const trace = observeCheckInRequests(context, endpoint)
  const claim = () => ({
    url: () => endpoint,
    method: () => "POST",
    postData: () => "{}",
  })
  const lost = claim()
  const received = claim()
  context.emit("request", lost)
  context.emit("request", received)
  context.emit("request", { ...claim(), url: () => endpoint + "/other" })
  expect(trace.posts()).toHaveLength(2)
  context.emit("response", {
    request: () => received,
    url: () => endpoint,
    status: () => 200,
    text: async () =>
      JSON.stringify({
        code: 0,
        message: "arbitrary upstream message",
        data: {
          already_checked_in: false,
          record: { amount: "1.00000000", ledger_id: 123 },
          arbitrary_field: "arbitrary upstream data",
        },
      }),
  })
  context.emit("requestfailed", lost)
  await trace.stop()
  expect(trace.posts()).toMatchObject([
    { emptyJsonBody: true, error: "request_failed" },
    {
      emptyJsonBody: true,
      status: 200,
      body: {
        code: 0,
        data: { already_checked_in: false, record: { amount: "1" } },
      },
    },
  ])
  expect(JSON.stringify(trace.records)).not.toContain("arbitrary")
  context.emit("request", claim())
  expect(trace.posts()).toHaveLength(2)
})

it("aborts unexpected POSTs while letting check-in reads use the real site", async () => {
  let matches!: (url: URL) => boolean
  let handle!: (route: {
    request(): { method(): string }
    fallback(): Promise<void>
    abort(code: string): Promise<void>
  }) => Promise<void>
  const context = {
    route: async (matcher: typeof matches, handler: typeof handle) => {
      matches = matcher
      handle = handler
    },
    unroute: vi.fn(async () => {}),
  }
  const endpoint = "https://tokenfuture.si/api/v1/user/checkin"
  let permitted = false
  const stop = await guardCheckInPosts(context, endpoint, () => permitted)
  expect(matches(new URL(endpoint + "?history_page=1"))).toBe(true)
  expect(matches(new URL(endpoint + "/other"))).toBe(false)
  const abort = vi.fn(async () => {})
  const fallback = vi.fn(async () => {})
  const route = (method: string) => ({
    request: () => ({ method: () => method }),
    abort,
    fallback,
  })
  await handle(route("GET"))
  await handle(route("POST"))
  permitted = true
  await handle(route("POST"))
  expect(abort).toHaveBeenCalledOnce()
  expect(fallback).toHaveBeenCalledTimes(2)
  await stop()
  expect(context.unroute).toHaveBeenCalledWith(matches, handle)
})

it("compares the native wallet readback and grant as exact decimals", () => {
  expect(walletMatchesGrant(1.3, 2.3, "1.00000000")).toBe(true)
  expect(walletMatchesGrant(1.3, 2.3, "1.00000001")).toBe(false)
})

it("cannot adopt a concurrent save of the same identity during cleanup", () => {
  const origin = "https://tokenfuture.si"
  const runName = "TokenFuture acceptance unique-run"
  const account = (id: string, name: string) => ({
    id,
    site_name: name,
    site_url: origin,
    account_info: { id: 42 },
  })
  const preexisting = account("old", runName)
  const concurrent = account("concurrent", "User-created account")
  const created = account("new", runName)
  const existing = new Set([preexisting.id])
  expect(
    findOwnedAccount(
      [preexisting, concurrent],
      existing,
      runName,
      origin,
      "42",
    ),
  ).toBeUndefined()
  expect(
    findOwnedAccount(
      [preexisting, concurrent, created],
      existing,
      runName,
      origin,
      "42",
    ),
  ).toBe(created)
})
