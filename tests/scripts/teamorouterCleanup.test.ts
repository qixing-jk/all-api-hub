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
  })
  expect(native.request).toHaveBeenCalledExactlyOnceWith(
    "/v1/orgs/42/api-keys/2/revoke",
    { method: "POST", body: {} },
  )
  expect(native.read).toHaveBeenCalledTimes(2)
})
