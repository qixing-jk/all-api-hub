import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it } from "vitest"

import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import {
  BALANCE_PURPOSES,
  getDisplayBalancePositions,
  projectBalance,
} from "~/services/accounts/metrics/balanceProjection"
import { balanceSnapshotSchema } from "~/services/amounts/balance"
import { teamRouterCapabilities } from "~/services/apiAdapters/teamorouter"
import { fetchAccountData } from "~/services/apiService/teamorouter/accountData"
import { fetchTeamorouterInvite } from "~/services/apiService/teamorouter/aff"
import { fetchAnnouncementCenterFeed } from "~/services/apiService/teamorouter/announcements"
import {
  TEAMO_ROUTER_ENDPOINTS,
  TEAMO_ROUTER_KEY_STATUSES,
} from "~/services/apiService/teamorouter/constants"
import {
  fetchTeamorouterIdentity,
  fetchTeamorouterUserInfo,
} from "~/services/apiService/teamorouter/identity"
import {
  createTeamorouterApiKey,
  fetchTeamorouterApiKeys,
  revokeTeamorouterApiKey,
} from "~/services/apiService/teamorouter/keys"
import { fetchTeamorouterOrgId } from "~/services/apiService/teamorouter/organization"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
} from "~/types/accountTodayStats"
import { server } from "~~/tests/msw/server"

const origin = "https://teamo.example"
const orgId = "139457"

const accountRequest = (): ApiServiceAccountRequest => ({
  baseUrl: origin,
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    userId: "u-477d1cd53a414a6090fd55271559e4c1",
    accessToken: "sk-teamo-test",
  },
  includeTodayCashflow: true,
  checkIn: {
    automaticExecutionEnabled: false,
    selection: { mode: "automatic" },
    methodKnowledge: { methods: {} },
  },
})

const identityBody = {
  user_id: "u-477d1cd53a414a6090fd55271559e4c1",
  username: "teamorouter@example.com",
  email: "teamorouter@example.com",
  register_time: 1_793_110_595,
}

const orgBody = {
  code: "ok",
  message: "ok",
  data: {
    current_org: {
      org_id: orgId,
      name: "Personal",
      membership_id: "253171",
      role: "admin",
      permissions: ["api_key_manage", "billing_manage"],
      verification_status: "unverified",
    },
  },
  request_id: "req-1",
}

const balanceBody = {
  code: 0,
  message: "success",
  data: {
    user_id: `org:${orgId}`,
    total_balance: "12.50000000",
    frozen_balance: "2.50000000",
    available_balance: "10.00000000",
    lifetime_spent: "3.25000000",
    status: "ACTIVE",
    currency: "USD",
    expired_time_deadline: 1_793_189_737,
  },
  request_id: "req-2",
}

const usageBody = {
  code: "ok",
  message: "ok",
  data: {
    daily: [],
    models: [],
    total_cache_creation_tokens: 0,
    total_cache_read_tokens: 0,
    total_cached_input_tokens: 0,
    total_completion_tokens: 1500,
    total_cost: "0.25000000",
    total_prompt_tokens: 2500,
  },
  request_id: "req-3",
}

const keyRecord = (overrides: Record<string, unknown> = {}) => ({
  api_key_record_id: 432_924,
  key_id: "ak-ec103b84642849e79c79e95380b3cdf0",
  key_prefix: "sk-teamo-c5f890e",
  name: "aah-key",
  status: "active",
  issued_at: "2026-10-28T20:25:58+08:00",
  last_used_at: null,
  owner_email: "teamorouter@example.com",
  owner_membership_id: "253171",
  owner_user_id: "u-477d1cd53a414a6090fd55271559e4c1",
  department_id: null,
  department_name: null,
  ...overrides,
})

afterEach(() => server.resetHandlers())

describe("TeamoRouter protocol", () => {
  it("refreshes using the console after one API-key rejection and reports the recovery", async () => {
    let rejectedKeyReads = 0
    server.use(
      http.get(`${origin}/*`, ({ request }) => {
        if (
          request.headers.get("Authorization") === "Bearer sk-teamo-rejected"
        ) {
          rejectedKeyReads++
          return new HttpResponse(null, { status: 401 })
        }
        expect(request.headers.get("Authorization")).toBe(
          "Bearer console-session",
        )
        const pathname = new URL(request.url).pathname
        return HttpResponse.json(
          pathname === TEAMO_ROUTER_ENDPOINTS.Identity
            ? identityBody
            : pathname === TEAMO_ROUTER_ENDPOINTS.CurrentOrg
              ? orgBody
              : pathname === TEAMO_ROUTER_ENDPOINTS.Balance
                ? balanceBody
                : usageBody,
        )
      }),
    )
    const request = accountRequest()
    request.auth.accessToken =
      'teamorouter-credentials:{"apiKey":"sk-teamo-rejected","consoleToken":"console-session"}'
    const result =
      await teamRouterCapabilities.account!.refresh!.refreshAccount(request)
    expect(result).toMatchObject({
      success: true,
      healthStatus: {
        status: "warning",
        message: "account:healthStatus.teamoRouterApiKeyFallback",
      },
    })
    expect(result.success && result.data.balance?.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: "available_balance",
          amount: expect.objectContaining({ value: "10" }),
        }),
      ]),
    )
    expect(rejectedKeyReads).toBe(1)
    expect(request.auth.accessToken).toContain('"apiKey":"sk-teamo-rejected"')
  })
  it("reads identity from the raw user payload", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
    )
    const user = await fetchTeamorouterUserInfo(accountRequest())
    expect(user.id).toBe(identityBody.user_id)
    expect(user.username).toBe(identityBody.username)
    expect(user.access_token).toBeNull()
  })

  it("rejects an identity that does not match the saved account", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json({ ...identityBody, user_id: "u-other" }),
      ),
    )
    await expect(
      fetchTeamorouterIdentity(accountRequest()),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH })
  })

  it("maps a rejected credential to an authentication error", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(
          { error: { message: "invalid", code: 401 } },
          { status: 401 },
        ),
      ),
    )
    await expect(
      fetchTeamorouterIdentity(accountRequest()),
    ).rejects.toMatchObject({ code: API_ERROR_CODES.HTTP_401 })
  })

  it("resolves the org scope from the current-org envelope", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
    )
    await expect(fetchTeamorouterOrgId(accountRequest())).resolves.toBe(orgId)
  })

  it("keeps a business failure inside a 200 envelope an error", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json({
          code: "invalid_request",
          message: "name must not be empty",
          details: null,
          request_id: "req",
        }),
      ),
    )
    await expect(fetchTeamorouterOrgId(accountRequest())).rejects.toMatchObject(
      {
        code: API_ERROR_CODES.BUSINESS_ERROR,
      },
    )
  })

  it("maps the USD wallet and today's usage into account data", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({
          ...balanceBody,
          data: { ...balanceBody.data, available_balance: "9.12345678" },
        }),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.UsageSummary(orgId)}`, () =>
        HttpResponse.json(usageBody),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    const snapshot = balanceSnapshotSchema.parse(data.balance)
    expect(snapshot.coverage).toBe("complete")
    expect(snapshot.positions).toEqual([
      expect.objectContaining({
        id: "available_balance",
        role: "available",
        asset: { kind: "currency", code: "USD" },
        scope: expect.objectContaining({ organizationId: orgId }),
        amount: expect.objectContaining({
          status: "known",
          value: "9.12345678",
          source: expect.objectContaining({
            adapter: "teamorouter",
            kind: "reported",
          }),
        }),
        funding: "unknown",
        cashClassification: "unknown",
      }),
      expect.objectContaining({
        id: "total_balance",
        role: "ledger",
        amount: expect.objectContaining({ value: "12.5" }),
      }),
      expect.objectContaining({
        id: "frozen_balance",
        role: "reserved",
        amount: expect.objectContaining({ value: "2.5" }),
      }),
    ])
    expect(data.balanceRefreshParts).toEqual([
      expect.objectContaining({
        enumeration: "complete",
        positions: snapshot.positions,
      }),
    ])
    expect(getDisplayBalancePositions(snapshot).map(({ id }) => id)).toEqual([
      "available_balance",
    ])
    expect(
      projectBalance(snapshot, BALANCE_PURPOSES.Available, Date.now()).amounts,
    ).toEqual([
      { asset: { kind: "currency", code: "USD" }, value: "9.12345678" },
    ])
    expect(data.quota).toBeUndefined()
    expect(data.nativeBalance).toBeUndefined()
    expect(data.usage?.cost?.amount).toMatchObject({
      status: "known",
      value: "0.25",
    })
    expect(data.today_prompt_tokens).toBe(2500)
    expect(data.today_completion_tokens).toBe(1500)
    expect(data.today_requests_count).toBe(0)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.WrongPeriod,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
  })

  it("queries the usage window with the date format the gateway accepts", async () => {
    // The live gateway answers HTTP 400 `invalid start` for ISO timestamps and
    // only accepts `YYYY-MM-DD` calendar dates (verified 2026-11-02).
    const seen: string[] = []
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Balance}`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(
        `${origin}${TEAMO_ROUTER_ENDPOINTS.UsageSummary(orgId)}`,
        ({ request }) => {
          seen.push(new URL(request.url).search)
          return HttpResponse.json(usageBody)
        },
      ),
    )
    const data = await fetchAccountData(accountRequest())
    const query = new URLSearchParams(seen[0])
    expect(data.usage).toMatchObject({
      scope: "site_today",
      reportedDay: query.get("start"),
      totalTokens: 4000,
      cost: {
        asset: { kind: "currency", code: "USD" },
        scope: expect.objectContaining({ organizationId: orgId }),
      },
    })
    expect(data.settledConsumption).toBeUndefined()
    const calendarDate = /^\d{4}-\d{2}-\d{2}$/
    expect(query.get("start")).toMatch(calendarDate)
    expect(query.get("end")).toMatch(calendarDate)
    expect(data.usage?.cost?.amount).toMatchObject({
      status: "known",
      value: "0.25",
    })
  })

  it("reports today metrics as unavailable when the usage window fails", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Balance}`, () =>
        HttpResponse.json(balanceBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.UsageSummary(orgId)}`, () =>
        HttpResponse.json({ code: 500 }, { status: 500 }),
      ),
    )
    const data = await fetchAccountData(accountRequest())
    expect(data.balance?.positions[0]?.amount).toMatchObject({
      status: "known",
      value: "10",
    })
    expect(data.today_quota_consumption).toBe(0)
    expect(data.todayStatsAvailability?.consumption).toMatchObject({
      status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
    })
  })

  it("propagates an authentication failure instead of hiding it", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json({ error: { code: 401 } }, { status: 401 }),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json({ error: { code: 401 } }, { status: 401 }),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Balance}`, () =>
        HttpResponse.json({ error: { code: 401 } }, { status: 401 }),
      ),
    )
    await expect(fetchAccountData(accountRequest())).rejects.toBeInstanceOf(
      ApiError,
    )
  })

  it("lists every org key page and parses the native record", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.get(
        `${origin}${TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId)}`,
        ({ request }) => {
          const page = Number(new URL(request.url).searchParams.get("page"))
          return HttpResponse.json({
            code: "ok",
            message: "ok",
            data: {
              items: [
                keyRecord({
                  api_key_record_id: page * 1000,
                  key_id: `ak-${page}`,
                  name: `key-${page}`,
                  status:
                    page === 2
                      ? TEAMO_ROUTER_KEY_STATUSES.Revoked
                      : TEAMO_ROUTER_KEY_STATUSES.Active,
                }),
              ],
              page,
              page_size: 100,
              total_count: 101,
              total_pages: 2,
            },
          })
        },
      ),
    )
    const keys = await fetchTeamorouterApiKeys(accountRequest())
    expect(keys.map((key) => key.name)).toEqual(["key-1", "key-2"])
    expect(keys[1]).toMatchObject({
      status: TEAMO_ROUTER_KEY_STATUSES.Revoked,
      prefix: "sk-teamo-c5f890e",
      ownerEmail: "teamorouter@example.com",
    })
  })

  it("creates a key and reads the record back from the inventory", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.post(`${origin}${TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId)}`, () =>
        HttpResponse.json({
          code: "ok",
          message: "ok",
          data: {
            api_key: "sk-teamo-createdsecret",
            api_key_record: {
              api_key_record_id: 432_924,
              key_id: "ak-created",
              key_prefix: "sk-teamo-c5f890e",
              name: "aah-key",
              org_id: orgId,
              owner_membership_id: "253171",
              status: "active",
            },
          },
        }),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId)}`, () =>
        HttpResponse.json({
          code: "ok",
          message: "ok",
          data: {
            items: [keyRecord()],
            page: 1,
            page_size: 100,
            total_count: 1,
            total_pages: 1,
          },
        }),
      ),
    )
    const created = await createTeamorouterApiKey(accountRequest(), "aah-key")
    expect(created.secret).toBe("sk-teamo-createdsecret")
    expect(created.item).toMatchObject({ id: 432_924, name: "aah-key" })
  })

  it("revokes a key and reads the revoked state back", async () => {
    let revoked = false
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Identity}`, () =>
        HttpResponse.json(identityBody),
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.CurrentOrg}`, () =>
        HttpResponse.json(orgBody),
      ),
      http.post(
        `${origin}${TEAMO_ROUTER_ENDPOINTS.ApiKeyRevoke(orgId, "432924")}`,
        () => {
          revoked = true
          return HttpResponse.json({
            code: "ok",
            message: "ok",
            data: {
              api_key_record_id: 432_924,
              revoked: true,
              revoked_at: "2026-10-28T20:40:53+08:00",
            },
          })
        },
      ),
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.ApiKeys(orgId)}`, () =>
        HttpResponse.json({
          code: "ok",
          message: "ok",
          data: {
            items: [
              keyRecord({
                status: revoked
                  ? TEAMO_ROUTER_KEY_STATUSES.Revoked
                  : TEAMO_ROUTER_KEY_STATUSES.Active,
              }),
            ],
            page: 1,
            page_size: 100,
            total_count: 1,
            total_pages: 1,
          },
        }),
      ),
    )
    const key = await revokeTeamorouterApiKey(accountRequest(), "432924")
    expect(revoked).toBe(true)
    expect(key.status).toBe(TEAMO_ROUTER_KEY_STATUSES.Revoked)
  })

  it("returns the native invite link", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Referrals}`, () =>
        HttpResponse.json({
          invite_code: "eb57baa4f7",
          invite_url: "https://teamo.example/share?i=eb57baa4f7",
          invite_message: "join",
          total_invited_users: 1,
          total_reward_amount_usd: 2.5,
        }),
      ),
    )
    const invite = await fetchTeamorouterInvite(accountRequest())
    expect(invite.code).toBe("eb57baa4f7")
    expect(invite.inviteUrl).toBe("https://teamo.example/share?i=eb57baa4f7")
    expect(invite.invitedCount).toBe(1)
    expect(invite.totalRewardUsd).toBe(2.5)
  })

  it("resolves localized announcement text for the requested language", async () => {
    server.use(
      http.get(`${origin}${TEAMO_ROUTER_ENDPOINTS.Announcements}`, () =>
        HttpResponse.json({
          code: 0,
          message: "success",
          data: {
            items: [
              {
                id: "20261027-02db",
                version: 1,
                publishedAt: "2026-10-27",
                title: {
                  en: "GPT 6.1 Terra is live",
                  zh: "GPT 6.1 Terra 上线",
                },
                body: { en: "English body", zh: "中文正文" },
              },
            ],
          },
        }),
      ),
    )
    const zh = await fetchAnnouncementCenterFeed(accountRequest(), "zh-CN")
    expect(zh).toHaveLength(1)
    expect(zh[0]).toMatchObject({
      id: "20261027-02db",
      title: "GPT 6.1 Terra 上线",
      content: "中文正文",
    })
    const en = await fetchAnnouncementCenterFeed(accountRequest(), "en")
    expect(en[0]?.title).toBe("GPT 6.1 Terra is live")
  })
})
