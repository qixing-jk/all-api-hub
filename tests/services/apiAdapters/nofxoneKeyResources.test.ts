import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://nofxone.com"
const secret = "nofxone-runtime-secret"
const request = {
  baseUrl: origin,
  accountId: "user-1",
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.Cookie,
    userId: "user-1",
  },
}

const key = {
  id: 5,
  user_id: 1,
  key: secret,
  name: "Project key",
  group_id: 2,
  status: "active",
  ip_whitelist: [],
  ip_blacklist: [],
  quota: 0,
  quota_used: 2.5,
  expires_at: null,
  last_used_at: null,
  last_used_ip: null,
  updated_at: "2026-12-01T10:00:00.000Z",
  current_concurrency: 1,
  rate_limit_5h: 10,
  rate_limit_1d: 0,
  rate_limit_7d: 0,
  usage_5h: 0.5,
  usage_1d: 1.5,
  usage_7d: 2.5,
  reset_5h_at: null,
  reset_1d_at: null,
  reset_7d_at: null,
  created_at: "2026-11-20T10:00:00.000Z",
  window_5h_start: null,
  window_1d_start: null,
  window_7d_start: null,
  group: {
    id: 2,
    name: "OpenAI group",
    platform: "openai",
    rate_multiplier: 1,
    status: "active",
  },
}
const inactiveKey = {
  ...key,
  id: 6,
  key: "inactive-runtime-secret",
  name: "Inactive project key",
  status: "inactive",
}

describe("NofxOne key resource management", () => {
  afterEach(() => vi.restoreAllMocks())

  it("shows the recovered key facts while keeping native writes unavailable", async () => {
    installCookieTransport("__Secure-better-auth.session_token", "nofxone.com")
    server.use(
      http.get(`${origin}/api/auth/get-session`, () =>
        HttpResponse.json({
          session: { userId: "user-1" },
          user: { id: "user-1", name: "Nofx User" },
        }),
      ),
      http.get(`${origin}/api/portal/api-keys`, () =>
        HttpResponse.json({
          items: [
            key,
            { ...inactiveKey, quota: 25 },
            { ...key, id: 7, key: "sk-****1234" },
            { ...key, id: 8, expires_at: "2001-01-01T00:00:00Z" },
            { ...key, id: 9, expires_at: "unknown", status: "pending" },
          ],
          total: 5,
          page: 1,
          page_size: 20,
          pages: 1,
          usage: {},
        }),
      ),
    )

    const capability = getSiteTypeCapabilities(SITE_TYPES.NOFXONE).account
      ?.keyResourceManagement
    expect(capability).toBeDefined()
    expect(capability?.operations?.(request.auth)).toEqual({
      create: false,
      update: false,
      delete: false,
    })

    const session = await capability!.open({
      account: {
        id: "user-1",
        name: "Nofx User",
        siteType: SITE_TYPES.NOFXONE,
      },
      request,
    })
    const scope = await session.resolveDefaultScope()
    expect(scope.scopeKey).toBe("account")
    const collection = await session.openCollection(scope.scopeKey)
    const listed = await collection.list()

    expect(listed.items[0]).toMatchObject({
      displayName: "Project key",
      status: "enabled",
      runtimeSecret: secret,
      runtimeKey: {
        modelAccess: { groups: ["OpenAI group"] },
      },
      actions: { canUpdate: false, canDelete: false },
    })
    expect(listed.items[0]?.maskedLabel).not.toContain(secret)
    expect(listed.items[0]?.displayFacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fieldId: "group",
          value: "OpenAI group",
        }),
        expect.objectContaining({ fieldId: "quota" }),
        expect.objectContaining({
          fieldId: "rate_limit_5h",
          budget: expect.objectContaining({
            asset: expect.objectContaining({ id: "nofxone-points" }),
            limit: expect.objectContaining({ value: "10" }),
            used: expect.objectContaining({ value: "0.5" }),
            window: expect.objectContaining({ period: "5h" }),
          }),
        }),
      ]),
    )
    const expiry = (index: number) =>
      listed.items[index]?.displayFacts?.find(
        (fact) => fact.fieldId === "expiry",
      )
    expect(expiry(0)).toMatchObject({ timestampMs: "never" })
    expect(listed.items[3]).toMatchObject({ status: "expired" })
    expect(expiry(3)).toMatchObject({
      timestampMs: Date.parse("2001-01-01T00:00:00Z"),
    })
    expect(listed.items[4]).toMatchObject({ status: "unknown" })
    expect(expiry(4)).toMatchObject({ timestampMs: null })
    const quotaFact = listed.items[0]?.displayFacts?.find(
      (fact) => fact.fieldId === "quota",
    )
    expect(quotaFact).toMatchObject({
      budget: {
        asset: { kind: "quota", id: "nofxone-points", displayLabel: "points" },
        limitState: "unconfigured",
        used: { status: "known", value: "2.5" },
      },
    })

    await expect(
      session.runtimeKey?.resolve(listed.items[0]!.ref),
    ).resolves.toEqual({
      kind: "resolved",
      secret,
    })
    await expect(
      session.runtimeKey?.resolve(listed.items[1]!.ref),
    ).resolves.toMatchObject({
      kind: "resolved",
      secret: inactiveKey.key,
    })
    expect(listed.items[1]).toMatchObject({ status: "disabled" })
    expect(listed.items[2]?.runtimeSecret).toBeUndefined()
    expect(listed.items[2]?.runtimeKey?.secretAvailable).toBe(false)
    await expect(
      session.runtimeKey?.resolve(listed.items[2]!.ref),
    ).resolves.toMatchObject({ kind: "unavailable" })

    const filtered = await collection.list(
      { search: " OPENAI GROUP ", limit: 1 },
      { signal: new AbortController().signal },
    )
    expect(filtered.total).toBe(5)
    expect(filtered.items.map((row) => row.displayName)).toEqual([
      "Project key",
    ])
    const byName = await collection.list({ search: "inactive" })
    expect(byName.total).toBe(1)
    const ref = byName.items[0]!.ref
    const detail = await collection.get(ref)
    expect(detail.ref).toEqual(listed.items[1]!.ref)
    expect(detail.displayFacts).toContainEqual(
      expect.objectContaining({
        fieldId: "quota",
        budget: expect.objectContaining({
          limitState: "finite",
          limit: expect.objectContaining({ value: "25" }),
        }),
      }),
    )
    await expect(
      collection.get({ ...ref, resourceId: "unknown" }),
    ).rejects.toMatchObject({ failure: { code: "not_found" } })
    const unavailable = { failure: { code: "unavailable" } }
    await expect(
      session.openCreateEditor(scope.scopeKey),
    ).rejects.toMatchObject(unavailable)
    await expect(collection.openEditEditor(ref)).rejects.toMatchObject(
      unavailable,
    )
    vi.mocked(fetch).mockClear()
    await expect(collection.delete(ref)).rejects.toMatchObject({
      ...unavailable,
      mutationCertainty: "not-applied",
    })
    expect(fetch).not.toHaveBeenCalled()
  })
})
