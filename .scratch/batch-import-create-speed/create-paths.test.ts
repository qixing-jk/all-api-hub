// Evaluation harness only. Every request terminates in this in-memory fixture.
import { mkdirSync, writeFileSync } from "node:fs"
import { afterEach, expect, it, vi } from "vitest"

import { MANAGED_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import * as nativeImport from "~/services/apiAdapters/managedResources/channelImport"
import { doneHubChannelOperations } from "~/services/apiAdapters/managedResources/doneHub/operations"
import { newApiChannelOperations } from "~/services/apiAdapters/managedResources/newApi/operations"
import { veloeraChannelOperations } from "~/services/apiAdapters/managedResources/veloera/operations"
import { executeManagedSiteTokenBatchExport } from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { createManagedSiteTokenBatchImportTarget } from "~/services/managedSites/batchImport/tokenBatchImportTarget"
import { getCurrentManagedSiteRuntimeConfig } from "~/services/managedSites/configuration/runtimeConfig"
import { buildChannelPayload as doneHubPayload } from "~/services/managedSites/providers/doneHubService"
import { buildChannelPayload as newApiPayload } from "~/services/managedSites/providers/newApi"
import { buildChannelPayload as veloeraPayload } from "~/services/managedSites/providers/veloera"
import { userPreferences } from "~/services/preferences/userPreferences"
import type { ManagedSiteTokenBatchExportPreview } from "~/types/managedSiteTokenBatchExport"

const gateway = "https://gateway.example.invalid"
const types = [
  [SITE_TYPES.NEW_API, "newApi", 1],
  [SITE_TYPES.DONE_HUB, "doneHub", 1],
  [SITE_TYPES.VELOERA, "veloera", 1],
  [SITE_TYPES.SUB2API, "sub2apiManagedSite", "openai"],
  [SITE_TYPES.GPT_LOAD, "gptLoad", "openai_compatible"],
  [SITE_TYPES.CLI_PROXY_API, "cliProxyApi", "openai-compatibility"],
  [SITE_TYPES.AXON_HUB, "axonHub", "openai"],
  [SITE_TYPES.CLAUDE_CODE_HUB, "claudeCodeHub", "openai-compatible"],
  [SITE_TYPES.OCTOPUS, "octopus", 0],
  [SITE_TYPES.OMNIROUTE, "omniroute", "openai"],
  [SITE_TYPES.MAGPIE, "magpie", "chat"],
] as const
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it("covers every registered management type", () => {
  expect(types.map(([type]) => type).sort()).toEqual(
    [...MANAGED_SITE_TYPES].sort(),
  )
})

const selectedTypes =
  process.env.CREATE_FAMILY_ONLY === "1" ? types.slice(0, 3) : types
it.each(selectedTypes)(
  "records the actual independent batch create path for %s",
  async (siteType, configKey, channelType) => {
    const n = Number(process.env.CREATE_N || 3)
    const candidate = process.env.CREATE_CANDIDATE || "baseline"
    const scenario = process.env.CREATE_SCENARIO || "immediate"
    const controller = new AbortController()
    const mutations: any[] = []
    let outcomeCompletion = candidate === "outcome"
    const originalOpenSession =
      nativeImport.openNativeManagedChannelImportSession
    vi.spyOn(
      nativeImport,
      "openNativeManagedChannelImportSession",
    ).mockImplementation(async (...args) => {
      const session = await originalOpenSession(...args)
      outcomeCompletion ||= Boolean(session.submitOutcome)
      return {
        ...session,
        ...(session.submitOutcome
          ? {
              submitOutcome: async (draft, options) => {
                const result = await session.submitOutcome!(draft, options)
                mutations.push({
                  name: draft.name,
                  outcome: result.outcome,
                  data: null,
                  completion: "outcome-only",
                })
                return result
              },
            }
          : {}),
        submit: async (draft, options) => {
          // Experimental batch-only outcome path. The ordinary native editor stays intact.
          const result =
            candidate === "outcome"
              ? await (async () => {
                  if (options?.beforeDispatchSignal?.aborted)
                    throw new Error("fixture cancelled before dispatch")
                  if (siteType === SITE_TYPES.NEW_API)
                    return newApiChannelOperations.create(
                      config,
                      newApiPayload(draft as any),
                      options,
                    )
                  if (siteType === SITE_TYPES.DONE_HUB)
                    return doneHubChannelOperations.create(
                      config,
                      doneHubPayload(draft as any),
                      options,
                    )
                  if (siteType === SITE_TYPES.VELOERA)
                    return veloeraChannelOperations.create(
                      config,
                      veloeraPayload(draft as any),
                      options,
                    )
                  throw new Error(
                    "outcome prototype only covers the three inventory-attribution providers",
                  )
                })()
              : await session.submit(draft, options)
          mutations.push({
            name: draft.name,
            outcome: result.outcome,
            data: (result as any).data?.ref ?? null,
          })
          return result as any
        },
      }
    })
    const config = {
      baseUrl: gateway,
      adminToken: "fixture",
      userId: "1",
      managementKey: "fixture",
      token: "fixture",
      webKey: "fixture",
      username: "fixture",
      email: "fixture@example.invalid",
      password: "fixture",
    }
    const preferences = {
      ...(await userPreferences.getPreferences()),
      managedSiteType: siteType,
      [configKey]: config,
    }
    vi.spyOn(userPreferences, "getPreferences").mockResolvedValue(
      preferences as any,
    )
    vi.spyOn(userPreferences, "getPreferencesStrict").mockResolvedValue(
      preferences as any,
    )
    const target = await createManagedSiteTokenBatchImportTarget(
      (await getCurrentManagedSiteRuntimeConfig())!,
    )
    const preview: ManagedSiteTokenBatchExportPreview = {
      intent: { source: "manual-selection", verification: "complete" },
      siteType,
      targetFingerprint: target.targetFingerprint,
      targetSummary: target.targetSummary,
      totalCount: n,
      readyCount: n,
      warningCount: 0,
      skippedCount: 0,
      blockedCount: 0,
      items: Array.from({ length: n }, (_, i) => ({
        id: `row-${i}`,
        accountId: "source",
        accountName: "Synthetic source",
        runtimeKeyId: String(i),
        runtimeKeyName: `Key ${i}`,
        status: "ready",
        warningCodes: [],
        draft: {
          name: `Imported ${i}`,
          type: channelType,
          key: `sk-synthetic-${String(i).padStart(8, "0")}`,
          base_url: "https://upstream.example.invalid",
          models: ["model-a"],
          groups: ["default"],
          enabled: true,
        },
      })),
    }
    const rows: any[] = []
    const trace: any[] = []
    const counts: Record<string, number> = {}
    const unexpected: string[] = []
    const pending: any[] = []
    const events: string[] = []
    let returnedRows = 0
    vi.stubGlobal("fetch", async (input: any, init?: RequestInit) => {
      const request =
        input instanceof Request ? input : new Request(String(input), init)
      const url = new URL(request.url),
        path = url.pathname,
        method = request.method
      if (url.origin !== gateway)
        throw new Error(`Blocked external request ${url.origin}`)
      const body =
        method === "GET" ? undefined : ((await request.clone().json()) as any)
      const route = `${method} ${path}`
      counts[route] = (counts[route] || 0) + 1
      if (events.length < 100) events.push(`request ${route}`)
      if (trace.length < 50) trace.push({ route, query: url.search, body })
      const envelope = (data?: unknown) =>
        Response.json({ success: true, message: "ok", data })
      if (path === "/") return new Response("fixture auth")
      if (path === "/admin/auth/signin")
        return Response.json({ token: "fixture-session" })
      if (path === "/admin/graphql") {
        if (body.query.includes("mutation CreateChannel")) {
          const row = {
            ...body.variables.input,
            __typename: "Channel",
            id: `channel-${rows.length + 1}`,
            status: "disabled",
          }
          rows.push(row)
          return Response.json({ data: { createChannel: row } })
        }
        if (body.query.includes("updateChannelStatus")) {
          const { id, status } = body.variables
          const row = rows.find((row) => row.id === id)
          row.status = status
          return Response.json({
            data: {
              updateChannelStatus: { __typename: "Channel", id, status },
            },
          })
        }
      }
      if (path === "/api/v1/user/login")
        return Response.json({
          code: 200,
          data: { token: "fixture-session", expire_at: "2099-01-01T00:00:00Z" },
        })
      if (path === "/api/v1/channel/create") {
        const row = {
          ...body,
          id: rows.length + 1,
          enabled: true,
          model: body.model ?? "model-a",
          keys: body.keys ?? [],
          base_urls: body.base_urls ?? [],
        }
        rows.push(row)
        return Response.json({ code: 200, data: row })
      }
      if (path === "/api/channel/" && method === "GET") {
        if (scenario === "before-read-fails" && !rows.length && !pending.length)
          throw new Error("fixture initial inventory unavailable")
        if (scenario === "after-read-fails" && rows.length)
          throw new Error("fixture final inventory unavailable")
        const size = Number(
          url.searchParams.get("page_size") || url.searchParams.get("size"),
        )
        const page = Number(
          url.searchParams.get("p") ?? url.searchParams.get("page"),
        )
        const offset =
          (siteType === SITE_TYPES.VELOERA ? page : page - 1) * size
        const items = rows.slice(offset, offset + size)
        returnedRows += items.length
        return envelope(
          siteType === SITE_TYPES.DONE_HUB
            ? { data: items, total_count: rows.length, page, size }
            : siteType === SITE_TYPES.VELOERA
              ? items
              : { items, total: rows.length, type_counts: {} },
        )
      }
      if (/^\/api\/channel\/?$/.test(path) && method === "POST") {
        if (scenario === "rejected")
          return Response.json({
            success: false,
            message: "fixture validation rejected",
          })
        const payload = body.channel ?? body,
          size = payload.key.split("\n").length
        const row = {
          ...payload,
          id: rows.length + pending.length + 1,
          status: 1,
          priority: 0,
          weight: 0,
          channel_info: {
            is_multi_key: size > 1,
            multi_key_size: size,
            multi_key_mode: "random",
          },
        }
        events.push(`own persisted ${row.id}`)
        if (["delayed-visible", "external-first"].includes(scenario))
          pending.push(row)
        else rows.push(row)
        if (scenario === "external-first") {
          rows.push({
            ...row,
            id: 900001,
            name: "External administrator channel",
            key: "sk-external-fixture",
          })
          events.push("external visible 900001 before own")
        }
        if (scenario === "lost-response")
          throw new Error("fixture response lost after persistence")
        if (scenario === "cancel-after-write") controller.abort()
        events.push(`success response ${row.id}`)
        return envelope()
      }
      if (/^\/api\/channel\/\d+$/.test(path))
        return envelope(
          rows.find((row) => row.id === Number(path.split("/").pop())),
        )
      if (path === "/api/v1/admin/accounts" && method === "POST") {
        const row = {
          ...body,
          id: rows.length + 1,
          status: "active",
          credentials_status: { has_api_key: true },
        }
        rows.push(row)
        return Response.json({ code: 0, message: "ok", data: row })
      }
      if (path === "/api/groups" && method === "POST") {
        rows.push({ id: rows.length + 1, ...body })
        return Response.json({
          code: 0,
          message: "ok",
          data: { group_id: rows.length, group_name: body.name },
        })
      }
      if (path.startsWith("/v0/management/")) {
        const kind = path.split("/").pop()!
        if (method === "PUT") {
          rows.splice(0, rows.length, ...body)
          return Response.json({ status: "ok" })
        }
        returnedRows += rows.length
        return Response.json({ [kind]: rows })
      }
      if (path === "/api/v1/providers" && method === "POST") {
        const row = {
          ...body,
          id: rows.length + 1,
          maskedKey: "sk-****",
          isEnabled: body.is_enabled,
          providerType: body.provider_type,
          allowedModels: body.allowed_models,
        }
        rows.push(row)
        return Response.json(row)
      }
      if (path === "/api/providers" && method === "POST") {
        const row = {
          ...body,
          id: `connection-${rows.length + 1}`,
          isActive: true,
        }
        rows.push(row)
        return Response.json({ connection: row })
      }
      if (path === "/api/provider/save") {
        const row = {
          ...body,
          chat: body.chat ?? "",
          responses: body.responses ?? "",
          anthropic: body.anthropic ?? "",
          key: { set: true, masked: "***", optional: false },
          chosen: ["model-a"],
          models: [],
          off: false,
        }
        rows.push(row)
        returnedRows += rows.length
        return Response.json({ providers: rows })
      }
      unexpected.push(route)
      throw new Error(`Unhandled local fixture ${route}`)
    })
    const start = performance.now()
    if (scenario === "cancel-before-write") controller.abort()
    const result = await executeManagedSiteTokenBatchExport({
      preview,
      selectedItemIds: preview.items.map((item) => item.id),
      runtimeKeySignals: new Map(
        preview.items.map((item) => [item.id, controller.signal]),
      ),
    })
    for (const row of pending) {
      rows.push(row)
      events.push(`own visible ${row.id} after batch result`)
    }
    const record = {
      siteType,
      n,
      candidate,
      scenario,
      counts,
      returnedRows,
      trace,
      events,
      mutations,
      unexpected,
      result,
      finalRows: rows.length,
      finalIdentities:
        n < 10
          ? rows.map((row) => ({ id: row.id, name: row.name }))
          : undefined,
      durationMs: performance.now() - start,
    }
    const directory =
      process.env.CREATE_ARTIFACTS ||
      ".scratch/batch-import-create-speed/artifacts/development"
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      `${directory}/${siteType}.json`,
      JSON.stringify(record, null, 2),
    )
    expect(unexpected, JSON.stringify(record)).toEqual([])
    const expected =
      ["immediate", "external-first", "cancel-after-write"].includes(
        scenario,
      ) ||
      (outcomeCompletion &&
        ["delayed-visible", "before-read-fails", "after-read-fails"].includes(
          scenario,
        ))
        ? n
        : 0
    expect(result.createdCount, JSON.stringify(record)).toBe(expected)
    if (scenario === "immediate") expect(rows.length).toBe(n)
    if (
      ["lost-response", "delayed-visible", "after-read-fails"].includes(
        scenario,
      ) &&
      expected === 0
    )
      expect(result.uncertainCount).toBe(n)
    if (scenario === "lost-response")
      expect(
        Object.entries(counts)
          .filter(([route]) => route.startsWith("POST /api/channel"))
          .reduce((sum, [, count]) => sum + count, 0),
      ).toBe(n)
    if (process.env.CREATE_ASSERT_FAST === "1")
      expect(Object.values(counts).reduce((sum, count) => sum + count, 0)).toBe(
        n,
      )
  },
  300_000,
)
