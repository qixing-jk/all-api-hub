import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getAccountSiteDefinition } from "~/services/accountSiteDefinitions"
import { balanceSnapshotSchema } from "~/services/amounts/balance"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { workBuddyBrowserIdentity } from "~/services/apiAdapters/workbuddy/browserIdentity"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://www.workbuddy.cn"
const identity = origin + "/console/account"
const summary = origin + "/billing/meter/get-user-resource-summary"
const packages = origin + "/billing/meter/get-user-resource-free-packages"
const paidPackages = origin + "/billing/meter/get-user-resource-paid-packages"
const request = {
  baseUrl: origin,
  accountId: "local",
  auth: { authType: AuthTypeEnum.Cookie, userId: "009" },
  checkIn: buildCheckInConfig(),
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
}
const ok = (data: unknown) => HttpResponse.json({ code: 0, data })
const account = () => getSiteTypeCapabilities(SITE_TYPES.WORKBUDDY).account!
const refresh = () => account().refresh!.refreshAccount(request)

describe("WorkBuddy personal console", () => {
  beforeEach(() => {
    installCookieTransport("session", "www.workbuddy.cn")
    server.use(
      http.get(identity, () =>
        ok({ uid: "009", nickname: "Sky", type: "personal" }),
      ),
    )
  })
  afterEach(() => vi.restoreAllMocks())

  it("advertises daily check-in without issuing credentials or assuming eligibility", async () => {
    const bootstrap = account().bootstrap!
    const facts = await bootstrap.loadBootstrapFacts(request)
    expect(facts.checkInSupported).toBe(true)
    await expect(bootstrap.fetchCheckInSupport(request, facts)).resolves.toBe(
      true,
    )
    expect(globalThis.fetch).not.toHaveBeenCalled()
  })

  it.each([
    () => HttpResponse.json({ code: 401 }, { status: 401 }),
    () => HttpResponse.html("<title>Sign in</title>"),
  ])("recognizes an expired login", async (reply) => {
    server.use(http.get(identity, reply))
    expect(await refresh()).toMatchObject({
      success: false,
      healthStatus: { code: "authentication_required" },
    })
  })
  it.each([identity, summary, packages, paidPackages])(
    "stops on sign-in redirects from %s without sending credentials to the next hop",
    async (endpoint) => {
      const followed = vi.fn(() => HttpResponse.error())
      const redirect = () => HttpResponse.redirect(origin + "/login", 302)
      server.use(
        http.post(summary, () =>
          ok({ TotalCredits: 2, Packages: [{ PackageCode: "demo" }] }),
        ),
        http.post(packages, () => ok({ Accounts: [] })),
        http.all(origin + "/login", followed),
      )
      server.use(http.all(endpoint, redirect))
      expect(await refresh()).toMatchObject({
        success: false,
        healthStatus: { code: "authentication_required" },
      })
      expect(followed).not.toHaveBeenCalled()
    },
  )

  it("recognizes Chromium's opaque redirect without following the Location header", async () => {
    const redirect = Object.defineProperty(Response.error(), "type", {
      value: "opaqueredirect",
    })
    const fetch = vi.mocked(globalThis.fetch).mockResolvedValueOnce(redirect)
    expect(await refresh()).toMatchObject({
      success: false,
      healthStatus: { code: "authentication_required" },
    })
    expect(fetch).toHaveBeenCalledWith(
      identity,
      expect.objectContaining({ redirect: "manual", credentials: "omit" }),
    )
  })

  it("keeps a failed fetch distinct from an expired session", async () => {
    server.use(http.get(identity, () => HttpResponse.error()))
    const result = await refresh()
    expect(result.success).toBe(false)
    expect(result.healthStatus?.code).not.toBe("authentication_required")
  })

  it("does not fall back to gateway usage logs", async () => {
    await expect(
      account().usageHistory!.fetchPage(request, {
        page: 1,
        pageSize: 20,
        startTimestamp: 0,
        endTimestamp: 100,
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })

  it("checks the current personal identity only on the console and never caches the result", async () => {
    const context = {
      origin,
      siteType: SITE_TYPES.WORKBUDDY,
      candidateUserIds: ["009"],
    }
    expect(workBuddyBrowserIdentity.canObserve(context)).toBe(true)
    expect(
      workBuddyBrowserIdentity.canObserve({
        ...context,
        origin: "https://other.example",
      }),
    ).toBe(false)
    expect(
      workBuddyBrowserIdentity.canObserve({
        ...context,
        siteType: SITE_TYPES.NEW_API,
      }),
    ).toBe(false)
    const observation = workBuddyBrowserIdentity.observe(context)!
    expect(observation.cacheResult).toBe(false)
    const read = vi.fn(async () => ({ code: 0, data: { uid: 9 } }))
    expect(await observation.verify(read)).toBe("9")
    expect(read).toHaveBeenCalledWith({ url: identity })
    expect(
      await observation.verify(async () => ({
        code: 0,
        data: { uid: "009", type: "enterprise" },
      })),
    ).toBeNull()
  })

  it.each([null, {}, { PackageCode: " " }, { PackageCode: 1 }])(
    "omits expiry rather than querying an incomplete package set with %j",
    async (invalid) => {
      const query = vi.fn(() => ok({ Accounts: [] }))
      server.use(
        http.post(summary, () =>
          ok({ TotalCredits: 2, Packages: [{ PackageCode: "ok" }, invalid] }),
        ),
        http.post(packages, query),
      )
      const data = await account().data!.fetchData(request)
      expect(data.balance?.positions).toMatchObject([
        { id: "credits", amount: { value: "2" } },
      ])
      expect(query).not.toHaveBeenCalled()
    },
  )

  it("keeps the verified session on refresh without billing-only login fragments", async () => {
    const login = (await browser.cookies.getAll({}))[0]!
    const tail = { ...login, name: "session_2", value: "own" }
    vi.mocked(browser.cookies.getAll).mockResolvedValue([
      login,
      tail,
      { ...tail, value: "other", path: "/billing" },
      { ...login, name: "locale", value: "zh", path: "/billing" },
    ])
    const seen: (string | null)[] = []
    server.use(
      http.post(summary, ({ request }) => {
        seen.push(request.headers.get("cookie"))
        return ok({ TotalCredits: 42 })
      }),
    )
    expect(await refresh()).toMatchObject({ success: true })
    expect(seen).toEqual(["locale=zh; session=browser-account; session_2=own"])
  })

  it("reports the total if the package query fails", async () => {
    server.use(
      http.post(summary, () =>
        ok({ TotalCredits: "2", Packages: [{ PackageCode: "demo" }] }),
      ),
      http.post(packages, () => new HttpResponse(null, { status: 503 })),
      http.post(paidPackages, () =>
        ok({
          Accounts: [
            { CapacityRemain: 2, DeductionEndTime: Date.now() + 100000 },
          ],
        }),
      ),
    )
    expect(await refresh()).toMatchObject({
      success: true,
      data: { balance: { positions: [{ amount: { value: "2" } }] } },
    })
  })
  it("reports the current month's credits before a later reward and the annual plan end", async () => {
    const day = 86_400_000
    const tomorrow = Date.now() + day
    server.use(
      http.post(summary, () =>
        ok({ TotalCredits: 17, Packages: [{ PackageCode: "demo" }] }),
      ),
      http.post(paidPackages, () =>
        ok({
          Accounts: [
            {
              TotalCycles: 12,
              CycleEndTime: tomorrow,
              CycleCapacityRemainPrecise: "12",
              CycleCapacityRemain: 11,
              CapacityRemain: 120,
              DeductionEndTime: tomorrow + 180 * day,
            },
          ],
        }),
      ),
      http.post(packages, () =>
        ok({
          Accounts: [
            { CapacityRemain: 5, DeductionEndTime: tomorrow + 2 * day },
          ],
        }),
      ),
    )
    const data = await account().data!.fetchData(request)
    expect(data.balance?.positions).toMatchObject([
      { id: "credits", amount: { value: "17" } },
      {
        id: "next-expiry",
        amount: { value: "12" },
        validity: { at: tomorrow },
      },
    ])
  })

  it.each([0, 10000])(
    "merges the earliest paid and free credits (free offset %i)",
    async (offset) => {
      const at = Date.now() + 86400000
      const paid = vi.fn(() =>
        ok({
          Accounts: [
            { CycleCapacityRemain: "1.2", CycleEndTime: at },
            {
              CycleCapacityRemainPrecise: 0,
              CycleEndTime: at,
              CapacityRemain: 50,
            },
            { Status: 3, CapacityRemain: 30, DeductionEndTime: at - 1 },
            { Status: 2, CapacityRemain: 20, DeductionEndTime: at - 2 },
          ],
        }),
      )
      server.use(
        http.post(summary, () =>
          ok({ TotalCredits: 20, Packages: [{ PackageCode: "demo" }] }),
        ),
        http.post(paidPackages, paid),
        http.post(packages, () =>
          ok({
            Accounts: [
              { CapacityRemain: "2.3", DeductionEndTime: at + offset },
            ],
          }),
        ),
      )
      const data = await account().data!.fetchData(request)
      expect(data.balance?.positions).toMatchObject([
        { id: "credits", amount: { value: "20" } },
        {
          id: "next-expiry",
          amount: { value: offset ? "1.2" : "3.5" },
          validity: { at },
        },
      ])
      expect(paid).toHaveBeenCalledOnce()
    },
  )

  it.each([
    ["unavailable", null],
    ["missing list", {}],
    ["truncated", { Accounts: [], TotalCount: 1 }],
    ["full page", { Accounts: Array(200).fill({ CapacityRemain: 0 }) }],
    ["malformed package", { Accounts: [null] }],
    ["undated", { Accounts: [{ CapacityRemain: 1 }] }],
    [
      "missing the current balance",
      {
        Accounts: [
          {
            CycleEndTime: Date.now() + 100000,
            CapacityRemain: 50,
            DeductionEndTime: Date.now() + 200000,
          },
        ],
      },
    ],
    [
      "missing the reset date for a multi-cycle plan",
      {
        Accounts: [
          {
            TotalCycles: 12,
            CycleCapacityRemainPrecise: "12",
            CapacityRemain: 50,
            DeductionEndTime: Date.now() + 200000,
          },
        ],
      },
    ],
    [
      "missing both current fields on a multi-cycle plan",
      {
        Accounts: [
          {
            TotalCycles: 12,
            CapacityRemain: 50,
            DeductionEndTime: Date.now() + 200000,
          },
        ],
      },
    ],
    [
      "reporting an invalid current amount",
      {
        Accounts: [
          {
            CycleCapacityRemainPrecise: "unknown",
            CycleEndTime: Date.now() + 100000,
            CapacityRemain: 50,
          },
        ],
      },
    ],
    [
      "missing amount",
      { Accounts: [{ DeductionEndTime: Date.now() + 100000 }] },
    ],
  ] as const)("omits expiry when paid packages are %s", async (_, detail) => {
    server.use(
      http.post(summary, () =>
        ok({ TotalCredits: 20, Packages: [{ PackageCode: "demo" }] }),
      ),
      http.post(paidPackages, () =>
        detail ? ok(detail) : new HttpResponse(null, { status: 503 }),
      ),
      http.post(packages, () =>
        ok({
          Accounts: [
            { CapacityRemain: 3, DeductionEndTime: Date.now() + 100000 },
          ],
        }),
      ),
    )
    expect(await refresh()).toMatchObject({
      success: true,
      data: {
        balance: { positions: [{ id: "credits", amount: { value: "20" } }] },
      },
    })
  })
  it("retains the opaque UID when nickname is missing", async () => {
    server.use(http.get(identity, () => ok({ uid: "009" })))
    expect(await account().bootstrap!.fetchUserInfo(request)).toMatchObject({
      id: "009",
      username: "009",
    })
  })

  it("registers only the domestic console and offers no key or native check-in page", async () => {
    expect(getAccountSiteDefinition(SITE_TYPES.WORKBUDDY)).toMatchObject({
      onboarding: {
        displayName: "WorkBuddy",
        detection: { hostnames: ["www.workbuddy.cn"] },
        routes: {
          usagePath: "/profile/plans-usage",
          checkInPath: null,
          adminCredentialsPath: null,
        },
      },
      productProfile: {
        auth: { allowedAuthTypes: ["cookie"], defaultAuthType: "cookie" },
      },
    })
    expect(account().keyResourceManagement).toBeUndefined()
    expect(await account().bootstrap!.fetchUserInfo(request)).toMatchObject({
      id: "009",
      username: "Sky",
      access_token: null,
    })
  })

  it("keeps reported total, group and upcoming expiry separate, never counting spent or expired packages", async () => {
    const at = Date.now() + 86400000
    server.use(
      http.post(summary, async ({ request }) => {
        expect(await request.json()).toEqual({})
        return ok({
          TotalCredits: "12.50",
          CreditGroups: [
            {
              Kind: "benefit",
              CycleRemainCapacity: "7.5",
              CycleTotalCapacity: 20,
            },
          ],
          Packages: [{ PackageCode: "test" }],
        })
      }),
      http.post(paidPackages, async ({ request }) => {
        expect(await request.json()).toMatchObject({
          PackageCodes: ["test"],
          OnlyValidPeriod: true,
        })
        return ok({ Accounts: [] })
      }),
      http.post(packages, async ({ request }) => {
        expect(await request.json()).toMatchObject({
          PackageCodes: ["test"],
          OnlyValidPeriod: true,
        })
        return ok({
          Accounts: [
            { CapacityRemain: 0, DeductionEndTime: at - 1 },
            { CapacityRemain: 9, DeductionEndTime: 1 },
            { CapacityRemain: 3, DeductionEndTime: at },
            { CapacityRemain: 1, DeductionEndTime: at + 1000 },
          ],
        })
      }),
    )
    const data = await account().data!.fetchData(request)
    expect(balanceSnapshotSchema.parse(data.balance).positions).toMatchObject([
      {
        id: "credits",
        asset: { kind: "quota", id: "workbuddy-credits" },
        amount: { value: "12.5" },
      },
      { relation: "component", parentId: "credits", amount: { value: "7.5" } },
      {
        relation: "component",
        parentId: "credits",
        amount: { value: "3" },
        validity: { kind: "expires", at },
      },
    ])
    expect(data.usage).toBeUndefined()
  })

  it.each([
    { uid: 0 },
    { uid: " " },
    { uid: 1.5 },
    { uid: "other" },
    { uid: "009", type: "enterprise" },
    { uid: "009", enterpriseId: "team" },
    null,
  ])(
    "does not read billing for another or missing identity %j",
    async (data) => {
      const billing = vi.fn(() => ok({ TotalCredits: 1 }))
      server.use(
        http.get(identity, () => ok(data)),
        http.post(summary, billing),
      )
      expect(await refresh()).toMatchObject({ success: false })
      expect(billing).not.toHaveBeenCalled()
    },
  )
  it.each([null, "", {}, "bad", undefined])(
    "rejects missing or invalid credits %j",
    async (TotalCredits) => {
      server.use(http.post(summary, () => ok({ TotalCredits })))
      expect(await refresh()).toMatchObject({ success: false })
    },
  )
  it("accepts zero and does not require package metadata", async () => {
    server.use(http.post(summary, () => ok({ TotalCredits: 0 })))
    expect(await refresh()).toMatchObject({
      success: true,
      data: { balance: { positions: [{ amount: { value: "0" } }] } },
    })
  })
  it("rejects a different origin before using cookies", async () => {
    await expect(
      account().data!.fetchData({
        ...request,
        baseUrl: "https://workbuddy.cn",
      }),
    ).rejects.toMatchObject({ code: "FEATURE_UNSUPPORTED" })
  })
})
