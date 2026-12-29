import { webcrypto } from "node:crypto"
import { http, HttpResponse } from "msw"
import { beforeEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  deleteWithLinkedChannelCleanup,
  getLinkedChannelCleanupTasks,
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

vi.mock("~/services/preferences/userPreferences", async (original) => ({
  ...(await original<
    typeof import("~/services/preferences/userPreferences")
  >()),
  userPreferences: {
    getPreferences: async () => ({
      managedSiteType: "gpt-load",
      gptLoad: { baseUrl: root, managementKey: "admin-test" },
    }),
  },
}))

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
