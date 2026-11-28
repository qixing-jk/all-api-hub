import { beforeEach, expect, it, vi } from "vitest"

import { cleanupTeamorouterKeys } from "~~/scripts/suites/teamorouter/keys.mjs"

const native = vi.hoisted(() => ({
  orgId: vi.fn(),
  read: vi.fn(),
  request: vi.fn(),
  close: vi.fn(),
}))
vi.mock("~~/scripts/suites/teamorouter/console.mjs", () => ({
  TEAMO_ROUTER_ORIGIN: "https://teamorouter.com",
  openConsole: async () => native,
}))

beforeEach(() => {
  vi.resetAllMocks()
  native.orgId.mockResolvedValue("42")
  native.request.mockResolvedValue({ status: 200 })
})

it("revokes and confirms only this run's owned keys", async () => {
  const other = {
    api_key_record_id: 1,
    name: "aah-cdp-other-run",
    status: "active",
  }
  const owned = {
    api_key_record_id: 2,
    name: "aah-cdp-this-run",
    status: "active",
  }
  native.read
    .mockResolvedValueOnce({ items: [other, owned], total_count: "2" })
    .mockResolvedValueOnce({
      items: [other, { ...owned, status: "revoked" }],
      total_count: "2",
    })
  await cleanupTeamorouterKeys({
    context: {},
    evidenceDir: "",
    ownedKeyNames: [owned.name],
    ownership: { orgId: "42", createAttempted: true },
  })
  expect(native.request).toHaveBeenCalledExactlyOnceWith(
    "/v1/orgs/42/api-keys/2/revoke",
    { method: "POST", body: {} },
  )
  expect(native.read).toHaveBeenCalledTimes(2)
})

it("reports a missing run-owned key in its creation organization", async () => {
  native.read.mockResolvedValue({ items: [], total_count: 0 })
  await expect(
    cleanupTeamorouterKeys({
      context: {},
      evidenceDir: "",
      ownedKeyNames: ["aah-cdp-this-run"],
      ownership: { orgId: "17", createAttempted: true },
    }),
  ).rejects.toThrow(
    "Could not locate the run-owned key in its creation organization",
  )
  expect(native.read).toHaveBeenCalledExactlyOnceWith(
    "/v1/orgs/17/api-keys?page_size=100",
  )
  expect(native.request).not.toHaveBeenCalled()
})

it("revokes every matching run-owned key before reporting duplicate creation", async () => {
  const items = [1, 2].map((id) => ({
    api_key_record_id: id,
    name: "aah-cdp-duplicate",
    status: "active",
  }))
  native.read.mockResolvedValueOnce({ items }).mockResolvedValueOnce({
    items: items.map((item) => ({ ...item, status: "revoked" })),
  })
  await expect(
    cleanupTeamorouterKeys({
      context: {},
      evidenceDir: "",
      ownedKeyNames: ["aah-cdp-duplicate"],
      ownership: { orgId: "42", createAttempted: true },
    }),
  ).rejects.toThrow(/unexpected number/)
  expect(native.request.mock.calls.map(([endpoint]) => endpoint)).toEqual([
    "/v1/orgs/42/api-keys/1/revoke",
    "/v1/orgs/42/api-keys/2/revoke",
  ])
})
