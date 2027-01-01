import { appendFileSync } from "node:fs"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteRequestBudget } from "~/services/accountSiteDefinitions/requestLimits"
import { createSiteRequestLeaseLimiter } from "~/services/apiTransport/siteRequestLimiter"
import { mapBatchImportWithConcurrency } from "~/services/managedSites/batchImport/tokenBatchImportConcurrency"

// Fixed transport time only. Includes the real per-origin scheduling and four-worker mapper.
it("estimates preview time with independent New API sources", async () => {
  vi.useFakeTimers({
    loopLimit: 100000,
    toFake: ["setTimeout", "clearTimeout", "Date"],
  })
  try {
    for (const sites of [1, 18])
      for (const interleave of sites === 1 ? [false] : [false, true])
        for (const latency of [50, 250])
          for (const reveal of [false, true]) {
            const n = 1782,
              type = SITE_TYPES.NEW_API
            const limit = createSiteRequestLeaseLimiter({
              ...getSiteRequestBudget(),
              resolveBudget: getSiteRequestBudget,
            })
            const start = Date.now()
            let calls = 0,
              first = 0,
              elapsed = 0
            const read = (key: string, siteType?: string) =>
              limit(
                key,
                () => {
                  calls++
                  const result = new Promise<void>((r) =>
                    setTimeout(r, latency),
                  )
                  return { result, completion: result }
                },
                undefined,
                undefined,
                siteType,
              )
            const searches = new Map<string, Promise<unknown>>()
            const work = mapBatchImportWithConcurrency(
              Array.from({ length: n }, (_, i) =>
                interleave ? i % sites : Math.floor(i / (n / sites)),
              ),
              async (site) => {
                const origin = "https://source-" + site + ".example.invalid"
                await read(origin, type)
                if (reveal) await read(origin, type)
                if (!searches.has(origin))
                  searches.set(
                    origin,
                    read("https://gateway.example.invalid", type),
                  )
                await searches.get(origin)
                await read(origin)
                first ||= Date.now() - start
              },
            ).then(() => {
              elapsed = Date.now() - start
            })
            await vi.runAllTimersAsync()
            await work
            expect(calls).toBe(n * (reveal ? 3 : 2) + sites)
            appendFileSync(
              ".scratch/gateway-bulk-import-speed/artifacts/simulation.jsonl",
              JSON.stringify({
                sites,
                interleave,
                latency,
                reveal,
                calls,
                first,
                elapsed,
              }) + "\n",
            )
          }
  } finally {
    vi.useRealTimers()
  }
}, 90000)
