import { http, HttpResponse } from "msw"
import { afterEach, expect, it, vi } from "vitest"

import {
  readFingerprint,
  saveFingerprint,
  type FingerprintSnapshot,
} from "~/services/verification/modelQuality/fingerprintCache"
import { server } from "~~/tests/msw/server"

import { mockBank } from "./mockFingerprints"

vi.mock("~~/vendor/model-fingerprints", () => import("./mockScorers"))

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Model IndexedDB request ordering including transaction completion after a write. */
function installCache(failure?: "open" | "read" | "abort") {
  const entries = new Map<string, FingerprintSnapshot>()
  const close = vi.fn()
  const createObjectStore = vi.fn()
  const db = {
    close,
    createObjectStore,
    transaction() {
      const tx = {
        oncomplete: vi.fn(),
        onabort: vi.fn(),
        error: new Error("aborted"),
        objectStore: () => ({
          get(url: string) {
            const read = {
              onsuccess: vi.fn(),
              onerror: vi.fn(),
              result: entries.get(url),
              error: new Error("read"),
            }
            queueMicrotask(() => {
              if (failure === "read") return read.onerror()
              read.onsuccess()
              if (failure === "abort") tx.onabort()
              else tx.oncomplete()
            })
            return read
          },
          put(snapshot: FingerprintSnapshot, url: string) {
            if (failure !== "abort") entries.set(url, snapshot)
          },
        }),
      }
      return tx
    },
  }
  let created = false
  vi.stubGlobal("indexedDB", {
    open() {
      const req = {
        result: db,
        onupgradeneeded: vi.fn(),
        onsuccess: vi.fn(),
        onerror: vi.fn(),
        error: new Error("open"),
      }
      queueMicrotask(() => {
        if (failure === "open") return req.onerror()
        if (!created) req.onupgradeneeded()
        created = true
        req.onsuccess()
      })
      return req
    },
  })
  return { entries, close, createObjectStore }
}

it("retains newer downloads but replaces impossible future timestamps", async () => {
  const { close, createObjectStore } = installCache()
  const snapshot = { fetchedAt: Date.now(), bytes: mockBank("valid.bin") }
  await saveFingerprint("url", snapshot)
  await saveFingerprint("url", { ...snapshot, fetchedAt: 1 })
  expect(await readFingerprint("url")).toEqual(snapshot)
  await saveFingerprint("url", { ...snapshot, fetchedAt: Date.now() + 60_000 })
  await saveFingerprint("url", snapshot)
  expect(await readFingerprint("url")).toEqual(snapshot)
  expect(createObjectStore).toHaveBeenCalledOnce()
  expect(close).toHaveBeenCalledTimes(6)
})

it.each(["open", "read", "abort"] as const)(
  "propagates %s failure and closes any opened database",
  async (failure) => {
    const { close } = installCache(failure)
    await expect(
      failure === "abort"
        ? saveFingerprint("url", { bytes: new ArrayBuffer(0), fetchedAt: 1 })
        : readFingerprint("url"),
    ).rejects.toThrow(failure)
    expect(close).toHaveBeenCalledTimes(failure === "open" ? 0 : 1)
  },
)

const traceUrl =
  "https://raw.githubusercontent.com/xqy2006/ModelTrace/HEAD/data/unified_bank.json"
const detectorUrl =
  "https://raw.githubusercontent.com/Ikaleio/dubias/HEAD/data/shared_detector.bin"
function brokenTrace() {
  const bank = JSON.parse(new TextDecoder().decode(mockBank(traceUrl)))
  for (const model of bank.models) model.counts = Array(355).fill(1)
  bank.v6_portable = {
    M: bank.models.length,
    present_sources: bank.v6_portable.present_sources,
  }
  return new TextEncoder().encode(JSON.stringify(bank)).buffer
}

it("keeps an expired compatible snapshot when the replacement has only a model index", async () => {
  vi.resetModules()
  const { getReferences } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const { entries } = installCache()
  const previous = { bytes: mockBank(traceUrl), fetchedAt: 1 }
  entries.set(traceUrl, previous)
  entries.set(detectorUrl, {
    bytes: mockBank(detectorUrl),
    fetchedAt: Date.now(),
  })
  server.use(http.get(traceUrl, () => HttpResponse.arrayBuffer(brokenTrace())))
  const refs = await getReferences("gpt-5.4")
  expect(refs.modelTrace?.score).toBeDefined()
  expect(entries.get(traceUrl)).toBe(previous)
})

it("discards an unusable disk cache before deciding to send paid challenges", async () => {
  vi.resetModules()
  const { getReferences } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const { entries } = installCache()
  entries.set(traceUrl, { bytes: brokenTrace(), fetchedAt: Date.now() })
  entries.set(detectorUrl, {
    bytes: mockBank(detectorUrl),
    fetchedAt: Date.now() + 60_000,
  })
  server.use(
    http.get("https://raw.githubusercontent.com/*", () => HttpResponse.error()),
  )
  expect((await getReferences("gpt-5.4")).covered).toBe(false)
})

it("rejects a detector with the wrong schema and never persists the download", async () => {
  vi.resetModules()
  const { getReferences } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const { entries } = installCache()
  const bytes = mockBank(detectorUrl)
  new Uint8Array(bytes)[4 + '{"schema":"'.length] = "x".charCodeAt(0)
  server.use(
    http.get(detectorUrl, () => HttpResponse.arrayBuffer(bytes)),
    http.get(traceUrl, () => HttpResponse.error()),
  )
  expect((await getReferences("gpt-5.4")).covered).toBe(false)
  expect(entries.size).toBe(0)
})

it("can score a valid download even if the cache write aborts", async () => {
  vi.resetModules()
  const { getReferences } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const { entries } = installCache("abort")
  server.use(
    http.get("https://raw.githubusercontent.com/*", ({ request }) =>
      HttpResponse.arrayBuffer(mockBank(request.url)),
    ),
  )
  const refs = await getReferences("gpt-5.4")
  expect(refs.covered).toBe(true)
  expect(entries.size).toBe(0)
})

it("reports a scorer failure without a candidate or an invented abstention ranking", async () => {
  const { compareFingerprints } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const result = await compareFingerprints(
    {
      available: true,
      covered: true,
      model: "gpt-5.4",
      dubias: undefined,
      modelTrace: {
        covered: true,
        version: "v1",
        score() {
          throw new Error("invalid coefficients")
        },
      },
    },
    [{ text: "1,2,3", expected_count: 3 }],
  )
  expect(result.modelTrace).toEqual({ version: "v1", status: "unavailable" })
  expect(result.reason).toBe("unavailable")
})

it("does not cache or use an HTTP failure even if its payload resembles a valid bank", async () => {
  vi.resetModules()
  const { getReferences } =
    await import("~/services/verification/modelQuality/fingerprintBanks")
  const { entries } = installCache()
  server.use(
    http.get("https://raw.githubusercontent.com/*", ({ request }) =>
      HttpResponse.arrayBuffer(mockBank(request.url), { status: 503 }),
    ),
  )
  expect((await getReferences("gpt-5.4")).covered).toBe(false)
  expect(entries.size).toBe(0)
})
