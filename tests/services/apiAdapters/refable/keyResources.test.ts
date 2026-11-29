import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { refableKeyResources } from "~/services/apiAdapters/refable/keyResources"
import {
  REFABLE_GROUP_BILLING_MODES,
  REFABLE_KEY_STATUSES,
} from "~/services/apiService/refable/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

/**
 * Live capture of a disposable key created on the deployment on 2026-10-28.
 *
 * `key_prefix` is the console's own mask (`sk-FIXTR`), `quota_limit: null` is
 * its "no spending cap" sentinel, and `used_amount` is a decimal USD string.
 */
const keyRow = {
  id: 5911,
  name: "aah-probe-disposable",
  key_prefix: "sk-FIXTR",
  status: 1,
  group_id: 43,
  group_name: "反重力🔹Claude 5.5 分组",
  group_multiplier: 1,
  group_billing_mode: REFABLE_GROUP_BILLING_MODES.PerRequest,
  models: [],
  quota_limit: null,
  used_amount: "1.500000",
  rpm_limit: 0,
  concurrency_limit: 0,
  ip_whitelist: [],
  expires_at: null,
  last_used_at: null,
  created_at: "2026-10-28T14:56:46.000Z",
}

const origin = "https://refable.ai"

const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: origin,
  accountId: "refable-account",
  auth: {
    authType: AuthTypeEnum.Cookie,
    accessToken: "console-access-token",
    userId: "424242",
  },
}

const ref = {
  accountId: "refable-account",
  siteType: SITE_TYPES.REFABLE,
  scopeKey: "account",
  resourceId: "5911",
}

const openCollection = async () =>
  (await openSession()).openCollection("account")

const openSession = () =>
  refableKeyResources.open({
    account: {
      id: "refable-account",
      name: "Refable AI",
      siteType: SITE_TYPES.REFABLE,
    },
    request,
  })

beforeEach(() => {
  server.use(
    http.get(`${origin}/api/auth/me`, () =>
      HttpResponse.json({
        code: 1,
        message: "ok",
        data: {
          id: 424242,
          username: "refable fixture",
          balance: "0.000000",
          used_amount: "0.000000",
        },
      }),
    ),
    http.get(`${origin}/api/keys`, () =>
      HttpResponse.json({
        code: 1,
        message: "ok",
        data: { list: [keyRow], total: 1, page: 1, size: 50 },
      }),
    ),
  )
})

describe("Refable key inventory facts", () => {
  it("does not mistake an auth refresh for a key write when identity read fails", async () => {
    let identityCalls = 0
    server.use(
      http.post(`${origin}/api/auth/refresh`, () =>
        HttpResponse.json({ code: 1, data: { access_token: "fresh" } }),
      ),
      http.get(`${origin}/api/auth/me`, () => {
        identityCalls += 1
        return identityCalls > 1
          ? HttpResponse.error()
          : HttpResponse.json({
              code: 1,
              data: {
                id: 424242,
                username: "fixture",
                balance: "0",
                used_amount: "0",
              },
            })
      }),
      http.get(`${origin}/api/keys/options`, () =>
        HttpResponse.json({
          code: 1,
          data: {
            models: [],
            groups: [
              {
                id: 43,
                name: "Group",
                rate_multiplier: 1,
                billing_mode: REFABLE_GROUP_BILLING_MODES.Token,
              },
            ],
            models_by_group: {},
          },
        }),
      ),
    )
    const session = await refableKeyResources.open({
      account: { id: "refable-account", siteType: SITE_TYPES.REFABLE },
      request: {
        ...request,
        auth: { authType: AuthTypeEnum.Cookie, userId: "424242" },
      },
    })
    const editor = await session.openCreateEditor("account")
    await expect(
      editor.submit({ ...editor.initialValues, groupId: "43" }),
    ).rejects.toMatchObject({ mutationCertainty: "not-applied" })
  })
  it("reports an uncertain edit when rename succeeds but disabling is rejected", async () => {
    let current = { ...keyRow }
    const writes: unknown[] = []
    server.use(
      http.get(`${origin}/api/keys`, () =>
        HttpResponse.json({
          code: 1,
          data: { list: [current], total: 1, page: 1, size: 50 },
        }),
      ),
      http.get(`${origin}/api/keys/options`, () =>
        HttpResponse.json({
          code: 1,
          data: {
            models: [],
            groups: [
              {
                id: 43,
                name: "Group",
                rate_multiplier: 1,
                billing_mode: REFABLE_GROUP_BILLING_MODES.Token,
              },
            ],
            models_by_group: {},
          },
        }),
      ),
      http.put(`${origin}/api/keys/5911`, async ({ request }) => {
        const patch = (await request.json()) as Record<string, unknown>
        writes.push(patch)
        if ("status" in patch)
          return HttpResponse.json(
            { code: 0, message: "Status change denied", data: null },
            { status: 403 },
          )
        current = { ...current, ...patch }
        return HttpResponse.json({ code: 1, data: current })
      }),
    )
    const collection = await openCollection()
    const editor = await collection.openEditEditor(ref)
    await expect(
      editor.submit({
        ...editor.initialValues,
        name: "Renamed",
        enabled: false,
      }),
    ).rejects.toMatchObject({
      failure: { code: "mutation_state_uncertain" },
    })
    expect((await collection.get(ref)).displayName).toBe("Renamed")
    expect(writes).toEqual([{ name: "Renamed" }, { status: 2 }])
    await expect(
      editor.submit({
        ...editor.initialValues,
        name: "Renamed",
        enabled: false,
      }),
    ).rejects.toBeDefined()
    expect(writes).toHaveLength(2)
  })
  it("keeps the console's own key prefix instead of masking it a second time", async () => {
    const page = await (await openCollection()).list()
    // `key_prefix` is already the console's mask; re-masking replaces it with a
    // generic dot mask and removes the only identifier users can match.
    expect(page.items[0]?.maskedLabel).toBe("sk-FIXTR")
  })

  it("reports a null spending cap as unlimited instead of following the account", async () => {
    const page = await (await openCollection()).list()
    const quota = page.items[0]?.displayFacts?.find(
      (fact) => fact.kind === "budget-constraint" && fact.fieldId === "quota",
    )
    // `quota_limit: null` means this key has no cap of its own; it does not
    // inherit the account's balance, so the card must not say "follows account".
    expect(quota).toMatchObject({ budget: { limitState: "unlimited" } })
    expect(quota).not.toHaveProperty("followsAccount")
  })

  it("never exposes a revealable secret for a masked inventory row", async () => {
    const session = await openSession()
    await expect(session.runtimeKey?.resolve(ref)).resolves.toMatchObject({
      kind: "unavailable",
    })
  })

  it("projects the console's disabled status", async () => {
    server.use(
      http.get(`${origin}/api/keys`, () =>
        HttpResponse.json({
          code: 1,
          message: "ok",
          data: {
            list: [{ ...keyRow, status: REFABLE_KEY_STATUSES.Disabled }],
            total: 1,
            page: 1,
            size: 50,
          },
        }),
      ),
    )
    const page = await (await openCollection()).list()
    expect(page.items[0]?.status).toBe("disabled")
  })
})
