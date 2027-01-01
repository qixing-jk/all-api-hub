import { appendFileSync } from "node:fs"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { executeManagedSiteTokenBatchExport } from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { prepareManagedSiteTokenBatchExportPreview } from "~/services/managedSites/batchImport/tokenBatchImportPreview"
import { userPreferences } from "~/services/preferences/userPreferences"
import { MANAGED_SITE_TOKEN_BATCH_IMPORT_MODES as modes } from "~/types/managedSiteTokenBatchExport"
import { buildNewApiRuntimeKey } from "~~/tests/test-utils/accountKeyFixtures"
import {
  buildDisplaySiteData,
  buildNewApiToken,
} from "~~/tests/test-utils/factories"

it("manual New API batches with isolated transport", async () => {
  const log = (value: unknown) =>
    appendFileSync(
      ".scratch/gateway-bulk-import-speed/artifacts/service.jsonl",
      JSON.stringify(value) + "\n",
    )
  const gateway = "https://gateway.example.invalid"
  const preferences = {
    ...(await userPreferences.getPreferences()),
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: { baseUrl: gateway, adminToken: "fixture", userId: "1" },
  }
  vi.spyOn(userPreferences, "getPreferences").mockResolvedValue(preferences)
  vi.spyOn(userPreferences, "getPreferencesStrict").mockResolvedValue(
    preferences,
  )
  const n = Number(process.env.S0_N || 1782),
    provider = process.env.S0_PROVIDER === "1",
    reveal = process.env.S0_REVEAL === "1"
  for (const sites of [1, 18]) {
    const accounts = Array.from({ length: sites }, (_, i) =>
      buildDisplaySiteData({
        siteType: SITE_TYPES.NEW_API,
        id: "account-" + sites + "-" + i,
        baseUrl: "https://source-" + sites + "-" + i + ".example.invalid",
      }),
    )
    const items = Array.from({ length: n }, (_, i) => {
      const account = accounts[i % sites]!
      return {
        account,
        runtimeKey: buildNewApiRuntimeKey(
          account,
          buildNewApiToken({
            id: i + 1,
            key: provider
              ? ""
              : "sk-fixture-token-" + String(i).padStart(8, "0"),
            name: "Synthetic " + i,
          }),
        ),
      }
    })
    const channels: any[] = [],
      unexpected: string[] = []
    let counts: Record<string, number> = {},
      start = 0,
      last = 0,
      first = 0,
      rows = 0,
      trace: string[] = [],
      ms: Record<string, number> = {}
    const reset = () => {
      counts = {}
      ms = {}
      trace = []
      start = performance.now()
      last = first = rows = 0
      channels.length = 0
    }
    const snapshot = () => ({
      n,
      sites,
      provider,
      reveal,
      counts,
      ms,
      rows,
      first,
      last,
      total: performance.now() - start,
      trace,
      unexpected,
    })
    vi.stubGlobal(
      "fetch",
      async (input: Request | string, init?: RequestInit) => {
        const req = typeof input === "string" ? new Request(input, init) : input
        const u = new URL(req.url),
          p = u.pathname,
          t = performance.now()
        if (!first) first = t - start
        const done = (label: string, data: unknown) => {
          counts[label] = (counts[label] || 0) + 1
          if (trace.length < 12) trace.push(label)
          const response = Response.json({ success: true, message: "ok", data })
          last = performance.now() - start
          ms[label] = (ms[label] || 0) + performance.now() - t
          return response
        }
        if (u.hostname.endsWith(".example.invalid") && p === "/v1/models")
          return done("models", [{ id: "gpt-4o-mini" }, { id: "gpt-4.1-mini" }])
        if (
          u.hostname.startsWith("source-") &&
          /^\/api\/token\/\d+(\/key)?$/.test(p)
        ) {
          const id = Number(p.split("/")[3])
          const key = "fixture-token-" + String(id - 1).padStart(8, "0")
          return done(
            p.endsWith("/key") ? "reveal" : "sourceDetail",
            p.endsWith("/key")
              ? { key }
              : buildNewApiToken({ id, key: reveal ? "sk-****" : key }),
          )
        }
        if (u.origin !== gateway) throw Error("unexpected origin")
        if (p === "/api/channel/search")
          return done("search", { items: [], total: 0, type_counts: {} })
        if (p === "/api/channel/" && req.method === "GET") {
          const size = Number(u.searchParams.get("page_size")),
            offset = (Number(u.searchParams.get("p")) - 1) * size
          const page = channels.slice(offset, offset + size)
          rows += page.length
          return done("lists", {
            items: page,
            total: channels.length,
            type_counts: {},
          })
        }
        if (p === "/api/channel/" && req.method === "POST") {
          const payload = await req.json(),
            { key, ...fields } = payload.channel
          const size = key.split("\n").length
          channels.push({
            ...fields,
            id: channels.length + 1,
            priority: 0,
            weight: 0,
            status: 1,
            channel_info: {
              is_multi_key: size > 1,
              multi_key_size: size,
              multi_key_mode: "random",
            },
          })
          return done("create", undefined)
        }
        if (/^\/api\/channel\/\d+$/.test(p))
          return done("detail", channels[Number(p.split("/").pop()) - 1])
        if (p === "/api/group") return done("groups", ["default"])
        unexpected.push(p)
        throw Error("unhandled mock")
      },
    )
    reset()
    const preview = await prepareManagedSiteTokenBatchExportPreview({
      items,
      signal: new AbortController().signal,
      protectionBypassExecution: {
        version: 2,
        kind: "automatic",
        feature: "key_management",
        trigger: "ui_lifecycle",
        surface: "options",
      },
    })
    log({
      phase: "preview",
      ...snapshot(),
      ready: preview.readyCount,
      blocked: preview.blockedCount,
      reason: preview.items[0]?.blockingReasonCode,
    })
    expect(preview.readyCount).toBe(n)
    expect(counts.search).toBe(Math.min(sites, n))
    expect(counts.models).toBe(n)
    if (provider) {
      expect(counts.sourceDetail).toBe(n)
      if (reveal) expect(counts.reveal).toBe(n)
    }
    const selectedItemIds = preview.items.map((x) => x.id),
      runtimeKeySignals = new Map(
        selectedItemIds.map((id) => [id, new AbortController().signal]),
      )
    for (const mode of provider ? [] : [modes.GROUPED, modes.INDEPENDENT]) {
      reset()
      const result = await executeManagedSiteTokenBatchExport({
        preview,
        selectedItemIds,
        runtimeKeySignals,
        mode,
      })
      log({
        phase: mode,
        ...snapshot(),
        created: result.createdCount,
        failed: result.failedCount,
        uncertain: result.uncertainCount,
        units: channels.length,
      })
      expect(result.createdCount).toBe(n)
      expect(channels.length).toBe(
        mode === modes.GROUPED ? Math.min(n, sites) : n,
      )
      expect(rows).toBe(channels.length ** 2)
      expect(unexpected).toEqual([])
    }
  }
}, 300000)
