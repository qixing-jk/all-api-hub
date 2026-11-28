import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { teamRouterBrowserIdentity as capability } from "~/services/apiAdapters/teamorouter/browserIdentity"

const context = {
  siteType: SITE_TYPES.TEAMO_ROUTER,
  origin: "https://teamorouter.com",
  candidateUserIds: [],
}
let token: string | null
beforeEach(() => {
  token = " session "
  vi.stubGlobal("localStorage", { getItem: () => token })
  vi.stubGlobal("location", { origin: context.origin })
})
afterEach(() => vi.unstubAllGlobals())

describe("TeamoRouter passive browser identity", () => {
  it("only observes TeamoRouter sessions", () => {
    expect(capability.canObserve(context)).toBe(true)
    expect(
      capability.canObserve({ ...context, siteType: SITE_TYPES.NOVITA }),
    ).toBe(false)
    token = null
    expect(capability.observe(context)).toBeNull()
  })

  it("revalidates the stored session against the live identity route", async () => {
    const observation = capability.observe(context)!
    expect(observation).toMatchObject({
      sessionKey: "session",
      cacheResult: false,
    })
    const read = vi.fn(async () => ({ user_id: "u-1" }))
    expect(await observation.verify(read)).toBe("u-1")
    expect(read).toHaveBeenCalledWith({
      url: "https://teamorouter.com/api/user/me",
      headers: { Authorization: "Bearer session" },
    })
  })

  it.each([null, {}, { user_id: "" }, { user_id: 7 }])(
    "does not trust invalid identity evidence: %j",
    async (value) => {
      expect(
        await capability
          .observe(context)!
          .verify(vi.fn().mockResolvedValue(value)),
      ).toBeNull()
    },
  )

  it("returns no identity after a failed probe", async () => {
    expect(
      await capability
        .observe(context)!
        .verify(vi.fn().mockRejectedValue(new Error("offline"))),
    ).toBeNull()
  })
})
