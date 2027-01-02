import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, expect, it, vi } from "vitest"

import { NEW_API_MANAGED_RESOURCE_FIELD_IDS } from "~/constants/newApi"
import { SITE_TYPES } from "~/constants/siteType"
import { openNativeManagedChannelImportSession } from "~/services/apiAdapters/managedResources/channelImport"
import * as credentialProfiles from "~/services/apiCredentialProfiles/storage/configReader"
import { executeManagedSiteTokenBatchExport } from "~/services/managedSites/batchImport/tokenBatchImportExecution"
import { createManagedSiteTokenBatchImportTarget } from "~/services/managedSites/batchImport/tokenBatchImportTarget"
import { getCurrentManagedSiteRuntimeConfig } from "~/services/managedSites/configuration/runtimeConfig"
import { userPreferences } from "~/services/preferences/userPreferences"
import { API_TYPES } from "~/services/verification/aiApiVerification/types"
import type { ManagedSiteChannelDraft } from "~/types/managedSiteChannelDraft"
import type {
  ManagedSiteTokenBatchExportPreview,
  ManagedSiteTokenBatchImportMode,
} from "~/types/managedSiteTokenBatchExport"
import { buildApiCredentialProfile } from "~~/tests/test-utils/factories"

const origin = "https://gateway.example.invalid"
const draft: ManagedSiteChannelDraft = {
  name: "Imported channel",
  type: 1,
  key: "sk-synthetic",
  base_url: "https://upstream.example.invalid",
  models: ["model-a"],
  groups: ["default"],
  enabled: true,
}

let currentCredentialProfileKeys: Record<string, string> = {}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  currentCredentialProfileKeys = {}
})

function setCredentialProfileKeys(keys: Record<string, string>) {
  currentCredentialProfileKeys = { ...keys }
  vi.spyOn(
    credentialProfiles,
    "readApiCredentialProfilesConfig",
  ).mockImplementation(async () => ({
    version: 1,
    profiles: Object.entries(currentCredentialProfileKeys).map(([id, apiKey]) =>
      buildApiCredentialProfile({
        id,
        apiKey,
        baseUrl: "https://upstream.example.invalid",
        apiType: API_TYPES.OPENAI,
      }),
    ),
    links: [],
    linkTombstones: [],
    lastUpdated: 0,
  }))
}

async function fixture(scenario = "immediate") {
  const preferences = {
    ...(await userPreferences.getPreferences()),
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: { baseUrl: origin, adminToken: "fixture", userId: "1" },
  }
  vi.spyOn(userPreferences, "getPreferences").mockResolvedValue(preferences)
  vi.spyOn(userPreferences, "getPreferencesStrict").mockResolvedValue(
    preferences,
  )
  const target = await createManagedSiteTokenBatchImportTarget(
    (await getCurrentManagedSiteRuntimeConfig())!,
  )
  const controller = new AbortController()
  const events: string[] = []
  const requests: { method: string; path: string; body?: unknown }[] = []
  const writeReleases = new Map<number, () => void>()
  const rows: Record<string, unknown>[] = []
  const pending: Record<string, unknown>[] = []
  vi.stubGlobal(
    "fetch",
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const request =
        input instanceof Request ? input : new Request(input, init)
      const url = new URL(request.url)
      if (url.origin !== origin) throw new Error("External request forbidden")
      const body = request.method === "GET" ? undefined : await request.json()
      requests.push({ method: request.method, path: url.pathname, body })
      events.push(`${request.method} ${url.pathname}`)
      const envelope = (data?: unknown) =>
        Response.json({ success: true, data })
      if (request.method === "POST" && url.pathname === "/api/channel/") {
        if (scenario === "timeout-before-persistence") {
          events.push("response unavailable before persistence")
          throw new DOMException("fixture timed out", "TimeoutError")
        }
        if (scenario === "rejected") {
          events.push("rejected before persistence")
          return Response.json({ success: false, message: "fixture rejected" })
        }
        const row = { ...body.channel, id: rows.length + pending.length + 1 }
        const size = String(row.key).split("\n").length
        Object.assign(row, {
          channel_info: {
            is_multi_key: size > 1,
            multi_key_size: size,
            multi_key_mode: "random",
          },
        })
        events.push(`persisted ${row.id}`)
        if (["delayed-visible", "external-first"].includes(scenario))
          pending.push(row)
        else rows.push(row)
        if (scenario === "external-first") {
          rows.push({ ...row, id: 900001, name: "External administrator" })
          events.push("external visible before own")
        }
        if (
          ["lost-response", "timeout", "abort-after-persistence"].includes(
            scenario,
          )
        ) {
          events.push("response unavailable")
          throw scenario === "timeout"
            ? new DOMException("fixture timed out", "TimeoutError")
            : scenario === "abort-after-persistence"
              ? new DOMException("fixture aborted", "AbortError")
              : new TypeError("fixture response lost")
        }
        if (scenario === "cancel-after-write") {
          controller.abort()
          events.push("cancel after persistence before response")
        }
        events.push("success response")
        if (scenario === "invalid-json") return new Response("{")
        const writeIndex =
          requests.filter(({ method }) => method === "POST").length - 1
        if (
          scenario === "hold-every-write" ||
          (scenario === "hold-first-write" && writeIndex === 0)
        ) {
          await new Promise<void>((resolve) => {
            writeReleases.set(writeIndex, resolve)
          })
        }
        return envelope(
          scenario === "legacy-success"
            ? undefined
            : {
                id: row.id,
                ids: [row.id],
                results: [{ input_index: 0, channel_id: row.id }],
              },
        )
      }
      if (url.pathname === "/api/channel/") {
        if (scenario === "read-unavailable")
          throw new Error("fixture inventory unavailable")
        return envelope({ items: rows, total: rows.length, type_counts: {} })
      }
      if (/^\/api\/channel\/\d+$/.test(url.pathname))
        return envelope(
          rows.find((row) => row.id === Number(url.pathname.split("/").pop())),
        )
      throw new Error(
        `Unexpected fixture request ${request.method} ${url.pathname}`,
      )
    },
  )
  const execute = async (
    inputDraft = draft,
    count = 1,
    mode?: ManagedSiteTokenBatchImportMode,
    cancelAfterEditorResolves = false,
    options?: {
      credentialSourceIds?: string[]
      itemIds?: string[]
      runtimeKeySignals?: ReadonlyMap<string, AbortSignal>
    },
  ) => {
    const preview: ManagedSiteTokenBatchExportPreview = {
      intent: { source: "manual-selection", verification: "complete" },
      siteType: SITE_TYPES.NEW_API,
      targetFingerprint: target.targetFingerprint,
      targetSummary: target.targetSummary,
      totalCount: count,
      readyCount: count,
      warningCount: 0,
      skippedCount: 0,
      blockedCount: 0,
      items: Array.from({ length: count }, (_, i) => {
        const itemDraft = {
          ...inputDraft,
          name: `${inputDraft.name} ${i}`,
          key: count > 1 ? `${inputDraft.key}-${i}` : inputDraft.key,
        }
        const itemId = options?.itemIds?.[i] ?? `row-${i}`
        const sourceId = options?.credentialSourceIds?.[i]
        return {
          id: itemId,
          accountId: "source",
          accountName: "Synthetic source",
          runtimeKeyId: itemId,
          runtimeKeyName: `Key ${i}`,
          status: "ready" as const,
          warningCodes: [],
          ...(sourceId
            ? {
                credentialSource: {
                  id: sourceId,
                  apiKey: itemDraft.key,
                  baseUrl: "https://upstream.example.invalid",
                  apiType: API_TYPES.OPENAI,
                },
              }
            : {}),
          draft: itemDraft,
        }
      }),
    }
    if (cancelAfterEditorResolves) {
      const itemDraft = preview.items[0]!.draft
      let seedProjectionReads = 0
      Object.defineProperty(itemDraft, "name", {
        configurable: true,
        get() {
          seedProjectionReads += 1
          events.push(`editor seed projected ${seedProjectionReads}`)
          if (seedProjectionReads === 3) {
            queueMicrotask(() => {
              controller.abort()
              events.push("cancel after editor promise resolves")
            })
          }
          return `${inputDraft.name} 0`
        },
      })
    }
    const result = await executeManagedSiteTokenBatchExport({
      mode,
      preview,
      selectedItemIds: preview.items.map((item) => item.id),
      ...(options?.runtimeKeySignals
        ? { runtimeKeySignals: options.runtimeKeySignals }
        : {
            runtimeKeySignals: new Map(
              preview.items.map((item) => [item.id, controller.signal]),
            ),
          }),
    })
    events.push("batch result")
    rows.push(...pending.splice(0))
    events.push("final inventory visible")
    const directory = process.env.MANAGED_IMPORT_OUTCOME_ARTIFACTS
    if (directory) {
      mkdirSync(directory, { recursive: true })
      writeFileSync(
        join(directory, `${scenario}-${count}-${requests.length}.json`),
        JSON.stringify(
          {
            scenario,
            inputDraft,
            count,
            mode,
            requests,
            events,
            result,
            finalRows: rows,
          },
          null,
          2,
        ),
      )
    }
    return result
  }
  return {
    execute,
    controller,
    requests,
    events,
    rows,
    releaseWrite: (index: number) => writeReleases.get(index)?.(),
  }
}

it("creates independent New API keys with one POST each through the batch entry", async () => {
  const f = await fixture()
  expect(await f.execute(draft, 3)).toMatchObject({
    createdCount: 3,
    uncertainCount: 0,
  })
  expect(f.requests.map(({ method, path }) => `${method} ${path}`)).toEqual(
    Array(3).fill("POST /api/channel/"),
  )
  expect(f.rows).toHaveLength(3)
})

it.each([
  "legacy-success",
  "delayed-visible",
  "external-first",
  "read-unavailable",
  "cancel-after-write",
])(
  "accepts confirmed writes under %s without requiring an identity",
  async (scenario) => {
    const f = await fixture(scenario)
    expect(await f.execute()).toMatchObject({
      createdCount: 1,
      uncertainCount: 0,
    })
    expect(f.requests).toHaveLength(1)
    expect(f.rows).toHaveLength(scenario === "external-first" ? 2 : 1)
    if (["delayed-visible", "external-first"].includes(scenario))
      expect(f.events.indexOf("batch result")).toBeLessThan(
        f.events.indexOf("final inventory visible"),
      )
  },
)

it.each([
  "lost-response",
  "timeout",
  "abort-after-persistence",
  "invalid-json",
  "timeout-before-persistence",
])(
  "keeps %s uncertain and never replays a persisted write",
  async (scenario) => {
    const f = await fixture(scenario)
    expect(await f.execute()).toMatchObject({
      createdCount: 0,
      failedCount: 0,
      uncertainCount: 1,
    })
    expect(f.requests.filter(({ method }) => method === "POST")).toHaveLength(1)
    expect(f.rows).toHaveLength(
      scenario === "timeout-before-persistence" ? 0 : 1,
    )
  },
)

it("keeps a definite rejection failed with no persisted resource", async () => {
  const f = await fixture("rejected")
  expect(await f.execute()).toMatchObject({ failedCount: 1, uncertainCount: 0 })
  expect(f.rows).toHaveLength(0)
})

it("preserves native masked-credential rejection through the batch entry", async () => {
  const f = await fixture()
  const inputDraft = { ...draft, key: "sk-abcd********wxyz" }
  const session = await openNativeManagedChannelImportSession(
    SITE_TYPES.NEW_API,
  )
  await expect(session.submit(inputDraft)).rejects.toMatchObject({
    failure: { code: "validation_failed" },
  })
  expect(await f.execute(inputDraft)).toMatchObject({
    createdCount: 0,
    failedCount: 1,
    uncertainCount: 0,
  })
  expect(f.requests).toHaveLength(0)
  expect(f.rows).toHaveLength(0)
})

it("keeps invalid New API drafts failed before an outcome-only request", async () => {
  const f = await fixture()
  expect(await f.execute({ ...draft, models: [] })).toMatchObject({
    createdCount: 0,
    failedCount: 1,
    uncertainCount: 0,
  })
  expect(f.requests).toHaveLength(0)
  expect(f.rows).toHaveLength(0)
})

it("skips a credential that rotates while waiting for an outcome-only dispatch slot", async () => {
  const f = await fixture("hold-every-write")
  const sourceKeys = Object.fromEntries(
    Array.from({ length: 5 }, (_, index) => [
      `row-${index}`,
      `sk-synthetic-${index}`,
    ]),
  )
  setCredentialProfileKeys(sourceKeys)
  const controllers = Array.from({ length: 5 }, () => new AbortController())
  const execution = f.execute(draft, 5, undefined, false, {
    credentialSourceIds: Object.keys(sourceKeys),
    runtimeKeySignals: new Map(
      controllers.map((controller, index) => [
        `row-${index}`,
        controller.signal,
      ]),
    ),
  })
  await vi.waitFor(() => expect(f.requests).toHaveLength(4))
  setCredentialProfileKeys({ ...sourceKeys, "row-4": "sk-rotated" })
  controllers[4]!.abort()
  for (let index = 0; index < 4; index += 1) f.releaseWrite(index)
  const result = await execution
  expect(result).toMatchObject({ createdCount: 4, skippedCount: 1 })
  expect(
    f.requests.map((request) => (request.body as any)?.channel?.key),
  ).not.toContain("sk-synthetic-4")
  expect(f.rows).toHaveLength(4)
  expect(f.rows.map((row) => row.key).sort()).toEqual(
    Object.values(sourceKeys)
      .filter((key) => key !== "sk-synthetic-4")
      .sort(),
  )
  expect(currentCredentialProfileKeys["row-4"]).toBe("sk-rotated")

  const fresh = f.execute(
    { ...draft, key: "sk-rotated" },
    1,
    undefined,
    false,
    {
      itemIds: ["row-4"],
      credentialSourceIds: ["row-4"],
    },
  )
  await vi.waitFor(() => expect(f.requests).toHaveLength(5))
  f.releaseWrite(4)
  expect(await fresh).toMatchObject({ createdCount: 1, failedCount: 0 })
  expect((f.requests[4]!.body as any)?.channel?.key).toBe("sk-rotated")
  expect(f.rows).toHaveLength(5)
  expect(f.rows.map((row) => row.key).sort()).toEqual(
    [
      ...Object.values(sourceKeys).filter((key) => key !== "sk-synthetic-4"),
      "sk-rotated",
    ].sort(),
  )
  expect(currentCredentialProfileKeys["row-4"]).toBe("sk-rotated")
})

it("keeps a dispatched credential create result across rotation and admits the new key in a fresh execution", async () => {
  const f = await fixture("hold-every-write")
  const sourceKeys = Object.fromEntries(
    Array.from({ length: 5 }, (_, index) => [
      `row-${index}`,
      `sk-synthetic-${index}`,
    ]),
  )
  setCredentialProfileKeys(sourceKeys)
  const controllers = Array.from({ length: 5 }, () => new AbortController())
  const execution = f.execute(draft, 5, undefined, false, {
    credentialSourceIds: Object.keys(sourceKeys),
    runtimeKeySignals: new Map(
      controllers.map((controller, index) => [
        `row-${index}`,
        controller.signal,
      ]),
    ),
  })
  await vi.waitFor(() => expect(f.requests).toHaveLength(4))
  f.releaseWrite(0)
  await vi.waitFor(() => expect(f.requests).toHaveLength(5))
  setCredentialProfileKeys({ ...sourceKeys, "row-4": "sk-rotated" })
  controllers[4]!.abort()
  for (let index = 1; index < 5; index += 1) f.releaseWrite(index)
  expect(await execution).toMatchObject({ createdCount: 5, skippedCount: 0 })
  expect(f.requests).toHaveLength(5)
  expect((f.requests[4]!.body as any)?.channel?.key).toBe("sk-synthetic-4")
  expect(f.rows).toHaveLength(5)
  expect(f.rows.map((row) => row.key).sort()).toEqual(
    Object.values(sourceKeys).sort(),
  )
  expect(currentCredentialProfileKeys["row-4"]).toBe("sk-rotated")

  setCredentialProfileKeys({ ...sourceKeys, "row-4": "sk-rotated" })
  const fresh = f.execute(
    { ...draft, key: "sk-rotated" },
    1,
    undefined,
    false,
    {
      itemIds: ["row-4"],
      credentialSourceIds: ["row-4"],
    },
  )
  await vi.waitFor(() => expect(f.requests).toHaveLength(6))
  f.releaseWrite(5)
  expect(await fresh).toMatchObject({ createdCount: 1, failedCount: 0 })
  expect((f.requests[5]!.body as any)?.channel?.key).toBe("sk-rotated")
  expect(f.rows).toHaveLength(6)
  expect(f.rows.map((row) => row.key).sort()).toEqual(
    [...Object.values(sourceKeys), "sk-rotated"].sort(),
  )
  expect(currentCredentialProfileKeys["row-4"]).toBe("sk-rotated")
})

it("skips cancellation before dispatch without writing", async () => {
  const f = await fixture()
  f.controller.abort()
  expect(await f.execute()).toMatchObject({
    skippedCount: 1,
    attemptedCount: 0,
  })
  expect(f.requests).toHaveLength(0)
  expect(f.rows).toHaveLength(0)
})

it("skips cancellation after the create editor resolves and before POST", async () => {
  const f = await fixture()
  const result = await f.execute(draft, 1, undefined, true)
  expect(f.events).toContain("cancel after editor promise resolves")
  const projectionIndex = f.events.indexOf("editor seed projected 3")
  expect(projectionIndex).toBeGreaterThanOrEqual(0)
  expect(projectionIndex).toBeLessThan(
    f.events.indexOf("cancel after editor promise resolves"),
  )
  expect(f.events.indexOf("cancel after editor promise resolves")).toBeLessThan(
    f.events.indexOf("batch result"),
  )
  expect(result).toMatchObject({ skippedCount: 1, attemptedCount: 0 })
  expect(f.requests).toHaveLength(0)
  expect(f.rows).toHaveLength(0)
})

it.each([true, false])(
  "keeps native identity creation and batch payload unchanged (enabled=%s)",
  async (enabled) => {
    const f = await fixture()
    const inputDraft = { ...draft, enabled }
    const session = await openNativeManagedChannelImportSession(
      SITE_TYPES.NEW_API,
    )
    expect(
      await session.submit({ ...inputDraft, name: `${draft.name} 0` }),
    ).toMatchObject({
      outcome: "succeeded",
      data: { ref: { resourceId: "1" } },
    })
    const nativePost = f.requests.find(({ method }) => method === "POST")!.body
    expect(f.requests.some(({ method }) => method === "GET")).toBe(true)
    f.requests.splice(0)
    expect(await f.execute(inputDraft)).toMatchObject({ createdCount: 1 })
    expect(f.requests).toHaveLength(1)
    expect(f.requests[0]!.body).toEqual(nativePost)
  },
)

it.each(["grouped", "reuse"] as const)(
  "retains identity creation in %s mode",
  async (mode) => {
    const f = await fixture()
    expect(await f.execute(draft, 2, mode)).toMatchObject({ createdCount: 2 })
    expect(f.requests.filter(({ method }) => method === "POST")).toHaveLength(1)
    expect(f.requests.some(({ method }) => method === "GET")).toBe(true)
    expect(f.rows).toHaveLength(1)
  },
)

it("preserves the native rejection of an implicit multiline credential", async () => {
  const f = await fixture()
  const session = await openNativeManagedChannelImportSession(
    SITE_TYPES.NEW_API,
  )
  const inputDraft = { ...draft, key: "sk-one\nsk-two" }
  expect(await session.submitOutcome!(inputDraft)).toEqual(
    await session.submit(inputDraft),
  )
  expect(f.requests).toHaveLength(0)
})

it("retains identity and readback for explicit multi-key creation", async () => {
  const f = await fixture()
  expect(
    await f.execute({ ...draft, credentials: ["sk-one", "sk-two"] }),
  ).toMatchObject({ createdCount: 1 })
  expect(f.requests.some(({ method }) => method === "GET")).toBe(true)
  expect(f.rows).toHaveLength(1)
})

it("retains advanced native creation, resource identity and persisted field verification", async () => {
  const f = await fixture()
  const session = await openNativeManagedChannelImportSession(
    SITE_TYPES.NEW_API,
  )
  const { editor } = await session.openEditor(draft)
  expect(
    await editor.submit({
      ...editor.initialValues,
      [NEW_API_MANAGED_RESOURCE_FIELD_IDS.Remark]: "Creation note",
    }),
  ).toMatchObject({ outcome: "succeeded", data: { ref: { resourceId: "1" } } })
  expect(f.requests.filter(({ method }) => method === "POST")).toHaveLength(1)
  expect(f.requests.some(({ path }) => path === "/api/channel/1")).toBe(true)
  expect(f.rows[0]).toMatchObject({ remark: "Creation note" })
})
