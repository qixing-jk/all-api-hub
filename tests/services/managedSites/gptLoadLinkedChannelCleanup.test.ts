import { webcrypto } from "node:crypto"
import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  deleteWithLinkedChannelCleanup,
  getLinkedChannelCleanupTasks,
  runLinkedChannelCleanup,
} from "~/services/managedSites/linkedChannelCleanup"
import { server } from "~~/tests/msw/server"

const root = "https://gpt-load.example.invalid"
const upstream = "https://source.example.invalid"
const input = {
  source: {
    accountId: "test",
    ref: {
      accountId: "test",
      siteType: SITE_TYPES.NEW_API,
      scopeKey: "account",
      resourceId: "7",
    },
  },
  baseUrl: upstream,
  key: "target",
}

vi.mock("~/services/preferences/userPreferences", async (original) => {
  const getPreferences = async () => ({
    managedSiteType: "gpt-load",
    gptLoad: { baseUrl: root, managementKey: "admin-test" },
  })
  return {
    ...(await original<
      typeof import("~/services/preferences/userPreferences")
    >()),
    userPreferences: { getPreferences, getPreferencesStrict: getPreferences },
  }
})

const envelope = (data: unknown) =>
  HttpResponse.json({ code: 0, message: "ok", data })
const groups = new Map<number, Map<number, string>>()
const writes: string[] = []
const removeSource = async () => {
  writes.push("source")
}
beforeEach(() => {
  vi.stubGlobal("crypto", webcrypto)
  groups.clear()
  writes.length = 0
  const row = (id: number) => ({
    id,
    name: "Relay",
    channel_id: "openai_compatible",
    params: { base_url: upstream },
  })
  server.use(
    http.get(root + "/api/modern/groups", () =>
      envelope({ items: [...groups.keys()].map(row) }),
    ),
    http.get(root + "/api/groups/:id/settings", ({ params }) =>
      envelope(row(Number(params.id))),
    ),
    http.get(root + "/api/groups/:id/models", () => envelope({ items: [] })),
    http.get(root + "/api/groups/:id/credentials", ({ params }) => {
      const ids = [...groups.get(Number(params.id))!.keys()]
      return envelope({
        items: ids.map((credential_id) => ({ credential_id, mask: "sk-***" })),
        pagination: { total_items: ids.length },
      })
    }),
    http.post(root + "/api/groups/:id/credentials/:cid/reveal", ({ params }) =>
      envelope({
        credential: {
          api_key: groups.get(Number(params.id))!.get(Number(params.cid)),
        },
      }),
    ),
    http.delete(root + "/api/groups/:id", ({ params }) => {
      writes.push("group " + params.id)
      groups.delete(Number(params.id))
      return envelope({})
    }),
    http.delete(root + "/api/groups/:id/credentials/:cid", ({ params }) => {
      writes.push("row " + params.id + "/" + params.cid)
      groups.get(Number(params.id))!.delete(Number(params.cid))
      return envelope({})
    }),
  )
})

it("deletes only matching groups or native pool rows after deleting the source", async () => {
  groups.set(1, new Map([[11, "target"]]))
  groups.set(
    2,
    new Map([
      [21, "keep"],
      [27, "target"],
    ]),
  )
  groups.set(3, new Map([[31, "other"]]))
  await deleteWithLinkedChannelCleanup(input, removeSource)
  expect(writes).toEqual(["source", "group 1", "row 2/27"])
  expect(await getLinkedChannelCleanupTasks()).toEqual([])
})

it.each(["default", "explicit", "override", "moved during reveal"])(
  "checks the current OpenRouter address for %s settings",
  async (mode) => {
    const endpoint = "https://openrouter.ai/api"
    const pool = new Map([
      [11, "keep"],
      [12, "target"],
    ])
    groups.set(1, pool)
    let changed = false
    const row = { id: 1, name: "Router", channel_id: "openrouter" }
    server.use(
      http.get(root + "/api/modern/groups", () =>
        envelope({ items: [{ ...row, endpoint }] }),
      ),
      http.get(root + "/api/groups/1/settings", () =>
        envelope({
          ...row,
          params:
            changed || mode === "override"
              ? { base_url: upstream }
              : mode === "explicit"
                ? { base_url: endpoint }
                : {},
        }),
      ),
      http.post(root + "/api/groups/1/credentials/11/reveal", () => {
        if (mode === "moved during reveal" && writes.length) changed = true
        return envelope({ credential: { api_key: "keep" } })
      }),
    )
    await deleteWithLinkedChannelCleanup(
      { ...input, baseUrl: endpoint },
      removeSource,
    )
    const matches = mode === "default" || mode === "explicit"
    expect(writes).toEqual(matches ? ["source", "row 1/12"] : ["source"])
    expect(pool.get(11)).toBe("keep")
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(
      mode === "moved during reveal" ? 1 : 0,
    )
  },
)

it("protects a matching default group when the current inventory falls back to classic", async () => {
  const endpoint = "https://openrouter.ai/api"
  const source = { ...input, baseUrl: endpoint }
  const pool = new Map([
    [11, "keep"],
    [12, "sk-target"],
  ])
  groups.set(1, pool)
  const group = { id: 1, name: "Router", channel_id: "openrouter" }
  const events: string[] = []
  let failAt = 2
  let reads = 0
  server.use(
    http.get(root + "/api/modern/groups", () => {
      if (++reads === failAt) {
        events.push("404")
        return new HttpResponse(null, { status: 404 })
      }
      events.push("modern")
      return envelope({ items: [{ ...group, endpoint }] })
    }),
    http.get(root + "/api/groups", () => {
      events.push("classic")
      return envelope({ items: [{ ...group, params: {} }] })
    }),
    http.get(root + "/api/groups/1/settings", () =>
      envelope({ ...group, params: {} }),
    ),
  )
  const remove = async () => {
    events.push("source")
    await removeSource()
  }
  await expect(
    deleteWithLinkedChannelCleanup(source, remove),
  ).rejects.toBeDefined()
  expect(events).toEqual(["modern", "404", "classic"])
  expect(writes).toEqual([])
  expect(await getLinkedChannelCleanupTasks()).toEqual([])

  events.length = 0
  reads = 0
  failAt = 3
  await deleteWithLinkedChannelCleanup(source, remove)
  expect(events).toEqual(["modern", "modern", "source", "404", "classic"])
  expect(writes).toEqual(["source"])
  const tasks = await getLinkedChannelCleanupTasks()
  expect(tasks).toMatchObject([
    { sourceDeleted: true, targets: [{ ref: { resourceId: "1" } }] },
  ])
  await runLinkedChannelCleanup(tasks[0]!)
  expect(writes).toEqual(["source", "row 1/12"])
  expect([...pool]).toEqual([[11, "keep"]])
  expect(await getLinkedChannelCleanupTasks()).toEqual([])
})

it.each(["different key", "empty pool", "gone", "explicit", "other address"])(
  "keeps classic cleanup selective: %s",
  async (mode) => {
    const endpoint = "https://openrouter.ai/api"
    const pool = new Map([[11, "keep"]])
    if (mode === "empty pool") pool.clear()
    else if (mode !== "different key") pool.set(12, "target")
    groups.set(1, pool)
    const group = { id: 1, name: "Router", channel_id: "openrouter" }
    const params =
      mode === "explicit" || mode === "other address"
        ? { base_url: mode === "explicit" ? endpoint : upstream }
        : {}
    let listed = true
    server.use(
      http.get(
        root + "/api/modern/groups",
        () => new HttpResponse(null, { status: 404 }),
      ),
      http.get(root + "/api/groups", () =>
        envelope({ items: listed ? [{ ...group, params }] : [] }),
      ),
      http.get(root + "/api/groups/1/settings", () => {
        if (mode === "gone") listed = false
        return envelope({ ...group, params })
      }),
    )
    await deleteWithLinkedChannelCleanup(
      { ...input, baseUrl: endpoint },
      removeSource,
    )
    expect(writes).toEqual(
      mode === "explicit" ? ["source", "row 1/12"] : ["source"],
    )
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)

it("rejects a reveal for another credential before and after source deletion", async () => {
  const pool = new Map([
    [11, "keep"],
    [12, "target"],
  ])
  groups.set(1, pool)
  let phase: "before" | "after" | "recovered" = "before"
  server.use(
    http.post(root + "/api/groups/1/credentials/11/reveal", () => {
      const id =
        phase === "before" || (phase === "after" && writes.length) ? 12 : 11
      return envelope({
        credential_id: id,
        credential: { api_key: pool.get(id) },
      })
    }),
  )
  await expect(
    deleteWithLinkedChannelCleanup(input, removeSource),
  ).rejects.toBeDefined()
  expect(writes).toEqual([])
  phase = "after"
  await deleteWithLinkedChannelCleanup(input, removeSource)
  expect(writes).toEqual(["source"])
  const tasks = await getLinkedChannelCleanupTasks()
  expect(tasks).toMatchObject([
    { sourceDeleted: true, targets: [{ ref: { resourceId: "1" } }] },
  ])
  phase = "recovered"
  await runLinkedChannelCleanup(tasks[0]!)
  expect(writes).toEqual(["source", "row 1/12"])
  expect([...pool]).toEqual([[11, "keep"]])
  expect(await getLinkedChannelCleanupTasks()).toEqual([])
})

it.each([
  ["models", 404],
  ["credentials", 404],
  ["settings", 404],
  ["models", 403],
  ["credentials", 403],
] as const)(
  "keeps cleanup retryable when only %s returns %i",
  async (route, status) => {
    const pool = new Map([
      [11, "keep"],
      [12, "target"],
    ])
    groups.set(1, pool)
    await deleteWithLinkedChannelCleanup(input, async () => {
      await removeSource()
      server.use(
        http.get(
          root + "/api/groups/1/" + route,
          () => new HttpResponse(null, { status }),
          { once: true },
        ),
      )
    })
    expect(writes).toEqual(["source"])
    const tasks = await getLinkedChannelCleanupTasks()
    expect(tasks).toMatchObject([
      { sourceDeleted: true, targets: [{ ref: { resourceId: "1" } }] },
    ])
    await runLinkedChannelCleanup(tasks[0]!)
    expect(writes).toEqual(["source", "row 1/12"])
    expect([...pool]).toEqual([[11, "keep"]])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)

it.each(["gone", "inventory unavailable", "still listed"])(
  "confirms group absence after a failed write and a 404 readback: %s",
  async (state) => {
    groups.set(1, new Map([[11, "target"]]))
    groups.set(2, new Map([[21, "keep"]]))
    server.use(
      http.delete(root + "/api/groups/1", () => {
        writes.push("attempt")
        server.use(
          http.get(
            root + "/api/groups/1/models",
            () => new HttpResponse(null, { status: 404 }),
          ),
          http.get(root + "/api/modern/groups", () =>
            state === "inventory unavailable"
              ? new HttpResponse(null, { status: 404 })
              : envelope({
                  items: (state === "gone" ? [2] : [1, 2]).map((id) => ({
                    id,
                    name: "Relay",
                  })),
                }),
          ),
          http.get(
            root + "/api/groups",
            () => new HttpResponse(null, { status: 404 }),
          ),
        )
        return HttpResponse.error()
      }),
    )
    await deleteWithLinkedChannelCleanup(input, removeSource)
    expect(writes).toEqual(["source", "attempt"])
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(
      state === "gone" ? 0 : 1,
    )
  },
)

it("matches the imported sk- form only for sources with optional prefix semantics", async () => {
  groups.set(1, new Map([[11, "sk-target"]]))
  await deleteWithLinkedChannelCleanup(
    {
      ...input,
      source: {
        ...input.source,
        ref: { ...input.source.ref, siteType: SITE_TYPES.SUB2API },
      },
    },
    removeSource,
  )
  await deleteWithLinkedChannelCleanup(input, removeSource)
  expect(writes).toEqual(["source", "source", "group 1"])
})

it.each(["add", "replace", "move"] as const)(
  "rechecks the group when a concurrent %s lands during reveal",
  async (change) => {
    groups.set(1, new Map([[11, "target"]]))
    let moved = false
    server.use(
      http.get(root + "/api/groups/1/settings", () =>
        envelope({
          id: 1,
          name: "Test",
          channel_id: "openai_compatible",
          params: {
            base_url: moved ? "https://moved.example.invalid" : upstream,
          },
        }),
      ),
      http.post(root + "/api/groups/1/credentials/11/reveal", () => {
        if (writes.length) {
          if (change === "move") moved = true
          else {
            groups.get(1)!.set(12, "keep")
            if (change === "replace") groups.get(1)!.delete(11)
          }
        }
        return envelope({ credential: { api_key: "target" } })
      }),
    )
    await deleteWithLinkedChannelCleanup(input, removeSource)
    expect(writes).toEqual(
      change === "add" ? ["source", "row 1/11"] : ["source"],
    )
    expect(await getLinkedChannelCleanupTasks()).toHaveLength(
      change === "move" ? 1 : 0,
    )
  },
)

it("ignores an explicitly empty pool alongside a matching group", async () => {
  groups.set(1, new Map())
  groups.set(2, new Map([[42, "target"]]))
  await deleteWithLinkedChannelCleanup(input, removeSource)
  expect(writes).toEqual(["source", "group 2"])
})

it("keeps the source when the credential collection is unreadable", async () => {
  groups.set(1, new Map([[11, "target"]]))
  server.use(
    http.get(
      root + "/api/groups/1/credentials",
      () => new HttpResponse(null, { status: 200 }),
    ),
  )
  await expect(
    deleteWithLinkedChannelCleanup(input, removeSource),
  ).rejects.toBeDefined()
  expect(writes).toEqual([])
  expect(groups.has(1)).toBe(true)
})

it.each(["group", "row"])(
  "keeps a rejected %s DELETE pending even with HTTP 200",
  async (kind) => {
    const pool = new Map([[11, "target"]])
    if (kind === "row") pool.set(12, "keep")
    groups.set(1, pool)
    const path = "/api/groups/1" + (kind === "row" ? "/credentials/11" : "")
    server.use(
      http.delete(
        root + path,
        () => HttpResponse.json({ code: "FORBIDDEN", message: "denied" }),
        { once: true },
      ),
    )
    await deleteWithLinkedChannelCleanup(input, removeSource)
    expect(writes).toEqual(["source"])
    const tasks = await getLinkedChannelCleanupTasks()
    expect(tasks).toMatchObject([
      { sourceDeleted: true, targets: [{ ref: { resourceId: "1" } }] },
    ])
    await runLinkedChannelCleanup(tasks[0]!)
    expect(writes).toEqual(["source", kind === "row" ? "row 1/11" : "group 1"])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)

it.each(["empty body", "invalid row", "classic unavailable", "empty array"])(
  "distinguishes a group inventory with %s from a trustworthy absence",
  async (kind) => {
    groups.set(1, new Map([[11, "target"]]))
    const empty = () => new HttpResponse(null, { status: 200 })
    server.use(
      http.get(root + "/api/modern/groups", () => {
        if (kind === "empty body") return empty()
        if (kind === "invalid row")
          return envelope({ items: [{ id: "1", name: "Relay" }] })
        if (kind === "classic unavailable")
          return new HttpResponse(null, { status: 404 })
        return envelope([])
      }),
      http.get(root + "/api/groups", () =>
        kind === "empty array" ? envelope({ items: [] }) : empty(),
      ),
    )
    const deletion = deleteWithLinkedChannelCleanup(input, removeSource)
    if (kind === "empty array") {
      await deletion
      expect(writes).toEqual(["source"])
    } else {
      await expect(deletion).rejects.toBeDefined()
      expect(writes).toEqual([])
    }
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)

it.each(["empty", "unknown", "mixed IDs"] as const)(
  "protects both sides of source deletion on %s credential responses",
  async (kind) => {
    const pool = new Map([
      [11, "target"],
      [12, "keep"],
    ])
    groups.set(1, pool)
    let phase: "before" | "after" | "recovered" = "before"
    const valid = { credential_id: 11, mask: "sk-***" }
    server.use(
      http.get(root + "/api/groups/1/credentials", () => {
        if (phase === "recovered" || (phase === "after" && !writes.length))
          return envelope({
            items: [valid, { credential_id: 12, mask: "sk-***" }],
          })
        if (kind === "empty") return new HttpResponse(null, { status: 200 })
        if (kind === "unknown") return envelope({ unknown: [] })
        return envelope({
          items: [valid, { credential_id: "12", mask: "sk-***" }],
        })
      }),
    )
    await expect(
      deleteWithLinkedChannelCleanup(input, removeSource),
    ).rejects.toBeDefined()
    expect(writes).toEqual([])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
    phase = "after"
    await deleteWithLinkedChannelCleanup(input, removeSource)
    expect(writes).toEqual(["source"])
    const tasks = await getLinkedChannelCleanupTasks()
    expect(tasks).toMatchObject([
      { sourceDeleted: true, targets: [{ ref: { resourceId: "1" } }] },
    ])
    phase = "recovered"
    await runLinkedChannelCleanup(tasks[0]!)
    expect(writes).toEqual(["source", "row 1/11"])
    expect([...pool]).toEqual([[12, "keep"]])
    expect(await getLinkedChannelCleanupTasks()).toEqual([])
  },
)
