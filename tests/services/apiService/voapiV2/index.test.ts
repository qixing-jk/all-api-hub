import { CURRENCIES } from "~/constants/money"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"

// Initialize provider registrations before measuring the shared snapshot queries.
import "~/services/checkin/autoCheckin/providers"

import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import type { ApiServiceAccountRequest } from "~/services/accounts/accountDataModel"
import { ACCOUNT_REFRESH_FAILURE_MODES } from "~/services/accounts/refresh/constants"
import { fetchAccountDataWithCheckInStatus } from "~/services/accounts/refresh/fetchAccountData"
import {
  fetchSupportCheckIn,
  fetchVoApiV2AccountData,
  refreshAccountData,
} from "~/services/apiService/voapiV2/accountData"
import { submitVoApiV2CheckIn } from "~/services/apiService/voapiV2/checkIn"
import { fetchInviteLink } from "~/services/apiService/voapiV2/inviteLink"
import { fetchVoApiV2KeyGroupDescriptors } from "~/services/apiService/voapiV2/keyGroups"
import {
  createVoApiV2Key,
  deleteVoApiV2Token,
  fetchAllVoApiV2RawKeys,
  renameVoApiV2Key,
  resolveVoApiV2KeySecretById,
  updateVoApiV2Key,
} from "~/services/apiService/voapiV2/keys"
import { API_ERROR_CODES } from "~/services/apiTransport/errors"
import { getSelectedCheckInStatus } from "~/services/checkin/autoCheckin/discovery/inspection"
import { INVITE_LINK_FAILURE_REASONS } from "~/services/inviteLinks/errors"
import {
  ACCOUNT_TODAY_METRIC_REASONS,
  ACCOUNT_TODAY_METRIC_STATUSES,
  AuthTypeEnum,
  SiteHealthStatus,
} from "~/types"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import { server } from "~~/tests/msw/server"

import { createCheckInConfig } from "../../apiAdapters/checkInFixtures"

const { mockLoggerWarn, mockResyncVoApiV2AuthToken } = vi.hoisted(() => ({
  mockLoggerWarn: vi.fn(),
  mockResyncVoApiV2AuthToken: vi.fn(),
}))

vi.mock("~/services/apiService/voapiV2/tokenResync", () => ({
  resyncVoApiV2AuthToken: mockResyncVoApiV2AuthToken,
}))

vi.mock("~/utils/core/logger", () => ({
  createLogger: vi.fn(() => ({
    debug: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    warn: mockLoggerWarn,
  })),
}))

const createVoApiV2Request = (): ApiServiceAccountRequest => ({
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  baseUrl: "https://example.invalid",
  accountId: "account-1",
  allowAccountCredentialRecovery: true,
  siteType: SITE_TYPES.VO_API_V2,
  auth: {
    authType: AuthTypeEnum.AccessToken,
    accessToken: "example-dashboard-token",
    userId: 7,
  },
  checkIn: createCheckInConfig(SITE_TYPES.VO_API_V2),
})

describe("apiService VoAPI v2", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    mockLoggerWarn.mockReset()
    mockResyncVoApiV2AuthToken.mockReset()
    mockResyncVoApiV2AuthToken.mockResolvedValue(null)
    server.resetHandlers()
  })

  it("reads account balances without querying the selected check-in method", async () => {
    const readStatus = vi.fn(() =>
      HttpResponse.json({ code: 0, data: { todaySigned: true } }),
    )
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", readStatus),
    )
    const request = { ...createVoApiV2Request(), includeTodayCashflow: false }
    const result = await fetchVoApiV2AccountData(request)
    expect(readStatus).not.toHaveBeenCalled()
    expect(result.checkIn).toEqual(request.checkIn)
  })

  it("fetches the canonical invite URL with raw dashboard authorization", async () => {
    server.use(
      http.get(
        "https://example.invalid/api/user/invite-info",
        ({ request }) => {
          expect(request.headers.get("authorization")).toBe(
            "example-dashboard-token",
          )
          return HttpResponse.json({
            code: 0,
            data: {
              url: "  https://invite.example.invalid/join?code=canonical  ",
            },
          })
        },
      ),
    )

    await expect(fetchInviteLink(createVoApiV2Request())).resolves.toBe(
      "https://invite.example.invalid/join?code=canonical",
    )
  })

  it.each([
    ["missing", {}],
    ["blank", { url: "   " }],
    ["non-string", { url: 42 }],
  ])("rejects a %s invite URL", async (_case, data) => {
    server.use(
      http.get("https://example.invalid/api/user/invite-info", () =>
        HttpResponse.json({ code: 0, data }),
      ),
    )

    await expect(fetchInviteLink(createVoApiV2Request())).rejects.toMatchObject(
      {
        reason: INVITE_LINK_FAILURE_REASONS.InviteDataMissing,
      },
    )
  })

  it("preserves VoAPI v2 invite endpoint business errors", async () => {
    server.use(
      http.get("https://example.invalid/api/user/invite-info", () =>
        HttpResponse.json({
          code: 403,
          data: null,
          msg: "Invite feature requires Pro",
        }),
      ),
    )

    await expect(fetchInviteLink(createVoApiV2Request())).rejects.toMatchObject(
      {
        message: "Invite feature requires Pro",
        endpoint: "/api/user/invite-info",
        code: API_ERROR_CODES.BUSINESS_ERROR,
      },
    )
  })

  it("owns unusable non-2xx responses at the VoAPI v2 request seam", async () => {
    server.use(
      http.get("https://example.invalid/api/user/invite-info", () =>
        HttpResponse.json(
          {
            code: 0,
            msg: "success text must not become an HTTP error",
            error: "unrelated field",
          },
          { status: 503 },
        ),
      ),
    )

    await expect(fetchInviteLink(createVoApiV2Request())).rejects.toMatchObject(
      {
        message: "VoAPI v2 request failed: 503",
        statusCode: 503,
        code: API_ERROR_CODES.HTTP_OTHER,
      },
    )
  })

  it("classifies an expired VoAPI v2 invite session", async () => {
    server.use(
      http.get("https://example.invalid/api/user/invite-info", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Auth expire",
        }),
      ),
    )

    await expect(fetchInviteLink(createVoApiV2Request())).rejects.toMatchObject(
      {
        reason: INVITE_LINK_FAILURE_REASONS.AuthenticationRequired,
      },
    )
  })

  it("fetches account data with raw authorization and today statistics", async () => {
    vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000)

    server.use(
      http.get("https://example.invalid/api/user/info", ({ request }) => {
        expect(request.headers.get("authorization")).toBe(
          "example-dashboard-token",
        )
        return HttpResponse.json({
          code: 0,
          data: {
            id: 7,
            username: "owner",
            basicBalance: "2",
            bindBalance: "3",
            totalRequest: 123,
            totalToken: 456,
            currency: CURRENCIES.USD,
          },
        })
      }),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 0,
          data: {
            d: {
              requests: 9,
              usedBasicBalance: "0.5",
              usedBindBalance: "0.25",
              errors: 0,
              maxRpm: 1,
            },
          },
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 0,
          data: { todaySigned: true, consecutiveDays: 2 },
        }),
      ),
    )

    const data = await fetchAccountDataWithCheckInStatus(
      { fetchData: fetchVoApiV2AccountData },
      { ...createVoApiV2Request(), siteType: SITE_TYPES.VO_API_V2 },
    )

    expect(
      data.balance?.positions.map((position) => position.amount),
    ).toMatchObject([
      { status: "known", value: "2" },
      { status: "known", value: "3" },
    ])
    expect(data.today_quota_consumption).toBe(375000)
    expect(data.today_requests_count).toBe(9)
    expect(data.todayStatsAvailability).toEqual({
      consumption: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
    expect(
      getSelectedCheckInStatus({
        config: data.checkIn,
        siteType: SITE_TYPES.VO_API_V2,
      }),
    ).toMatchObject({
      today: "checked",
      evidence: { source: "probe", observedAt: 1_700_000_000_000 },
    })
  })

  it("skips today statistics when cashflow refresh is disabled but still detects check-in status", async () => {
    let statsCalled = false
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () => {
        statsCalled = true
        return HttpResponse.json({ code: 0, data: { d: { requests: 1 } } })
      }),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 0,
          data: { todaySigned: false },
        }),
      ),
    )

    const data = await fetchAccountDataWithCheckInStatus(
      { fetchData: fetchVoApiV2AccountData },
      {
        siteType: SITE_TYPES.VO_API_V2,
        ...createVoApiV2Request(),
        includeTodayCashflow: false,
      },
    )

    expect(
      data.balance?.positions.map((position) => position.amount),
    ).toMatchObject([
      { status: "known", value: "2" },
      { status: "known", value: "0" },
    ])
    expect(data.today_quota_consumption).toBeUndefined()
    expect(statsCalled).toBe(false)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.NotCollected,
      },
      tokens: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
      income: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.Unsupported,
      },
    })
    expect(
      getSelectedCheckInStatus({
        config: data.checkIn,
        siteType: SITE_TYPES.VO_API_V2,
      }),
    ).toMatchObject({ today: "not_checked" })
  })

  it("validates VoAPI v2 requests and consumption sources independently", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", ({ request }) => {
        const url = new URL(request.url)
        const start = new Date(Number(url.searchParams.get("s")))
        const end = new Date(Number(url.searchParams.get("e")))
        expect(start.toDateString()).toBe(end.toDateString())
        return HttpResponse.json({
          code: 0,
          data: {
            d: {
              requests: "9",
              usedBasicBalance: "0.5",
              usedBindBalance: "invalid",
            },
          },
        })
      }),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({ code: 0, data: { todaySigned: false } }),
      ),
    )

    const data = await fetchVoApiV2AccountData(createVoApiV2Request())

    expect(data.today_quota_consumption).toBeUndefined()
    expect(data.today_requests_count).toBe(9)
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
      },
      requests: { status: ACCOUNT_TODAY_METRIC_STATUSES.Complete },
    })
  })

  it("classifies VoAPI v2 statistics with no valid sources as invalid", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 0,
          data: {
            d: {
              requests: undefined,
              usedBasicBalance: "invalid",
              usedBindBalance: undefined,
            },
          },
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({ code: 0, data: { todaySigned: false } }),
      ),
    )

    const data = await fetchVoApiV2AccountData(createVoApiV2Request())

    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.InvalidPayload,
      },
    })
  })

  it("classifies failed VoAPI v2 statistics without failing healthy balance", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({ code: 1, msg: "statistics unavailable" }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({ code: 0, data: { todaySigned: false } }),
      ),
    )

    const data = await fetchVoApiV2AccountData(createVoApiV2Request())

    expect(
      data.balance?.positions.map((position) => position.amount),
    ).toMatchObject([
      { status: "known", value: "2" },
      { status: "known", value: "0" },
    ])
    expect(data.todayStatsAvailability).toMatchObject({
      consumption: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
      requests: {
        status: ACCOUNT_TODAY_METRIC_STATUSES.Unavailable,
        reason: ACCOUNT_TODAY_METRIC_REASONS.RequestFailed,
      },
    })
    expect(mockLoggerWarn).toHaveBeenCalledWith(
      "Failed to fetch VoAPI v2 dashboard statistics",
      expect.any(Error),
    )
  })

  it("preserves existing check-in status when VoAPI v2 status detection fails", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 0,
          data: { id: 7, basicBalance: "2", bindBalance: "0" },
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({ code: 0, data: { d: { requests: 1 } } }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({ code: 2, data: null, msg: "Auth expire" }),
      ),
    )

    const data = await fetchVoApiV2AccountData({
      ...createVoApiV2Request(),
      checkIn: createCheckInConfig(SITE_TYPES.VO_API_V2, {
        isCheckedInToday: true,
        observedAt: 123,
      }),
    })

    expect(
      getSelectedCheckInStatus({
        config: data.checkIn,
        siteType: SITE_TYPES.VO_API_V2,
      }),
    ).toMatchObject({ today: "checked", evidence: { observedAt: 123 } })
  })

  it("returns failure health when a non-authentication account request fails", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({ message: "unavailable" }, { status: 500 }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({ code: 0, data: { d: { requests: 1 } } }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({ code: 0, data: {} }),
      ),
    )
    const result = await refreshAccountData(createVoApiV2Request())
    expect(result.success).toBe(false)
    expect(result.healthStatus).toBeDefined()
    expect(mockResyncVoApiV2AuthToken).not.toHaveBeenCalled()
  })

  it("refreshes account data and maps expired dashboard JWT failures", async () => {
    server.use(
      http.get("https://example.invalid/api/user/info", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Auth expire",
        }),
      ),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Auth expire",
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Auth expire",
        }),
      ),
    )

    await expect(refreshAccountData(createVoApiV2Request())).resolves.toEqual({
      success: false,
      failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
      healthStatus: expect.objectContaining({
        status: SiteHealthStatus.Warning,
      }),
    })
  })

  it.each([false, undefined])(
    "does not recover a draft or excluded request (admission %s)",
    async (admission) => {
      server.use(
        http.get("https://example.invalid/api/user/info", () =>
          HttpResponse.json({ code: 2, data: null, msg: "Auth expire" }),
        ),
      )
      expect(
        await refreshAccountData({
          ...createVoApiV2Request(),
          includeTodayCashflow: false,
          allowAccountCredentialRecovery: admission,
        }),
      ).toMatchObject({ success: false })
      expect(mockResyncVoApiV2AuthToken).not.toHaveBeenCalled()
    },
  )

  it("passes temp-window source to dashboard JWT resync after auth expiry", async () => {
    const authorizations: (string | null)[] = []
    mockResyncVoApiV2AuthToken.mockResolvedValueOnce({
      accessToken: "resynced-dashboard-token",
      userId: "7",
      username: "resynced-owner",
      source: "existing_tab",
    })

    server.use(
      http.get("https://example.invalid/api/user/info", ({ request }) => {
        const authorization = request.headers.get("authorization")
        authorizations.push(authorization)

        if (authorization === "example-dashboard-token") {
          return HttpResponse.json({
            code: 2,
            data: null,
            msg: "Auth expire",
          })
        }

        return HttpResponse.json({
          code: 0,
          data: {
            id: 7,
            username: "resynced-owner",
            basicBalance: "2",
            bindBalance: "0",
          },
        })
      }),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 0,
          data: { d: { requests: 1, usedBasicBalance: "0" } },
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 0,
          data: { todaySigned: false },
        }),
      ),
    )

    await expect(
      refreshAccountData({
        ...createVoApiV2Request(),
        tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Popup,
      }),
    ).resolves.toEqual(
      expect.objectContaining({
        success: true,
        authUpdate: {
          accessToken: "resynced-dashboard-token",
          username: "resynced-owner",
        },
      }),
    )

    expect(authorizations).toContain("example-dashboard-token")
    expect(authorizations).toContain("resynced-dashboard-token")
    expect(mockResyncVoApiV2AuthToken).toHaveBeenCalledWith(
      "https://example.invalid",
      TEMP_WINDOW_REQUEST_SOURCES.Popup,
      undefined,
      "7",
      { incognito: false, defaultCookieStoreOnly: true },
    )
  })

  it("reports the retry auth-expired message after dashboard JWT re-sync", async () => {
    mockResyncVoApiV2AuthToken.mockResolvedValueOnce({
      accessToken: "resynced-dashboard-token",
      userId: "7",
      username: "resynced-owner",
      source: "existing_tab",
    })

    server.use(
      http.get("https://example.invalid/api/user/info", ({ request }) => {
        const authorization = request.headers.get("authorization")
        return HttpResponse.json({
          code: 2,
          data: null,
          msg:
            authorization === "example-dashboard-token"
              ? "Initial auth expire"
              : "Retry auth expire",
        })
      }),
      http.get("https://example.invalid/api/dash/statistics", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Retry auth expire",
        }),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 2,
          data: null,
          msg: "Retry auth expire",
        }),
      ),
    )

    await expect(refreshAccountData(createVoApiV2Request())).resolves.toEqual({
      success: false,
      failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
      healthStatus: {
        status: SiteHealthStatus.Warning,
        message: "account:healthStatus.httpError",
      },
    })
    expect(mockResyncVoApiV2AuthToken).toHaveBeenCalledWith(
      "https://example.invalid",
      undefined,
      undefined,
      "7",
      { incognito: false, defaultCookieStoreOnly: true },
    )
  })

  it("reports non-auth retry failures after dashboard JWT re-sync", async () => {
    mockResyncVoApiV2AuthToken.mockResolvedValueOnce({
      accessToken: "resynced-dashboard-token",
      userId: "7",
      username: "resynced-owner",
      source: "existing_tab",
    })

    server.use(
      http.get("https://example.invalid/api/user/info", ({ request }) => {
        const authorization = request.headers.get("authorization")
        if (authorization === "example-dashboard-token") {
          return HttpResponse.json({
            code: 2,
            data: null,
            msg: "Initial auth expire",
          })
        }

        return HttpResponse.json(
          { code: 500, data: null, msg: "Backend unavailable" },
          { status: 500 },
        )
      }),
      http.get(/https:\/\/example\.invalid\/api\/dash\/statistics/, () =>
        HttpResponse.json(
          { code: 500, data: null, msg: "Backend unavailable" },
          { status: 500 },
        ),
      ),
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json(
          { code: 500, data: null, msg: "Backend unavailable" },
          { status: 500 },
        ),
      ),
    )

    await expect(refreshAccountData(createVoApiV2Request())).resolves.toEqual(
      expect.objectContaining({
        success: false,
        failureMode: ACCOUNT_REFRESH_FAILURE_MODES.UnverifiedAccount,
        healthStatus: expect.objectContaining({
          status: SiteHealthStatus.Warning,
          message: "account:healthStatus.httpError",
        }),
      }),
    )
  })

  it.each([
    ["2", "9"],
    ["02", "9"],
  ])(
    "renames only keys with canonical group identities: %j",
    async (...groups) => {
      const write = vi.fn()
      server.use(
        http.get("https://example.invalid/api/keys", () =>
          HttpResponse.json({
            code: 0,
            data: {
              records: [
                { id: 11, groups, name: "Original", amount: "7", note: "keep" },
              ],
            },
          }),
        ),
        http.put("https://example.invalid/api/keys/11", async ({ request }) => {
          write(await request.json())
          return HttpResponse.json({ code: 0, data: null })
        }),
      )
      if (groups[0] === "02") {
        await expect(
          renameVoApiV2Key(createVoApiV2Request(), 11, "Renamed"),
        ).rejects.toThrow("invalid group identity")
        expect(write).not.toHaveBeenCalled()
      } else {
        await expect(
          renameVoApiV2Key(createVoApiV2Request(), 11, "Renamed"),
        ).resolves.toBe(true)
        expect(write).toHaveBeenCalledWith(
          expect.objectContaining({
            name: "Renamed",
            groups: [2, 9],
            amount: "7",
            note: "keep",
          }),
        )
      }
    },
  )

  it("reads legacy key arrays without pagination metadata", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", () =>
        HttpResponse.json({ code: 0, data: [{ id: 11, groups: [2] }] }),
      ),
    )
    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request()),
    ).resolves.toMatchObject([{ id: 11 }])
  })

  it("looks up rename targets across full legacy pages", async () => {
    const pages: number[] = []
    const write = vi.fn()
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        pages.push(page)
        return HttpResponse.json({
          code: 0,
          data:
            page === 1
              ? Array.from({ length: 100 }, (_, index) => ({
                  id: index + 1,
                  groups: [2],
                  name: "Other",
                }))
              : [{ id: 101, groups: [2], name: "Original" }],
        })
      }),
      http.put("https://example.invalid/api/keys/101", async ({ request }) => {
        write(await request.json())
        return HttpResponse.json({ code: 0, data: null })
      }),
    )
    await expect(
      renameVoApiV2Key(createVoApiV2Request(), 101, "Renamed"),
    ).resolves.toBe(true)
    expect(pages).toEqual([1, 2])
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ name: "Renamed", groups: [2] }),
    )
  })

  it("rejects a missing rename target before writing", async () => {
    const write = vi.fn()
    server.use(
      http.get("https://example.invalid/api/keys", () =>
        HttpResponse.json({ code: 0, data: [] }),
      ),
      http.put("https://example.invalid/api/keys/99", write),
    )
    await expect(
      renameVoApiV2Key(createVoApiV2Request(), 99, "Renamed"),
    ).rejects.toThrow("token not found")
    expect(write).not.toHaveBeenCalled()
  })

  it.each([{ value: "full-token" }, { value: { token: "full-token" } }])(
    "reveals native key secrets from supported response shapes: $value",
    async ({ value }) => {
      server.use(
        http.post("https://example.invalid/api/keys/11/token", () =>
          HttpResponse.json({ code: 0, data: value }),
        ),
      )
      await expect(
        resolveVoApiV2KeySecretById(createVoApiV2Request(), 11),
      ).resolves.toBe("full-token")
    },
  )

  it("rejects a successful reveal without a token", async () => {
    server.use(
      http.post("https://example.invalid/api/keys/11/token", () =>
        HttpResponse.json({ code: 0, data: { token: 42 } }),
      ),
    )
    await expect(
      resolveVoApiV2KeySecretById(createVoApiV2Request(), 11),
    ).rejects.toThrow("missing token")
  })

  it("writes native create and update payloads without expecting a secret response", async () => {
    const create = vi.fn()
    const update = vi.fn()
    server.use(
      http.post("https://example.invalid/api/keys", async ({ request }) => {
        create(await request.json())
        return HttpResponse.json({ code: 0, data: null })
      }),
      http.put("https://example.invalid/api/keys/11", async ({ request }) => {
        update(await request.json())
        return HttpResponse.json({ code: 0, data: null })
      }),
    )
    const payload = {
      name: "New key",
      groups: [2],
      amount: "7",
      enable: true,
      expireTime: -1,
      boundlessAmount: false,
      used: "0",
      note: "preserve",
    }
    await expect(
      createVoApiV2Key(createVoApiV2Request(), payload),
    ).resolves.toBeUndefined()
    await expect(
      updateVoApiV2Key(createVoApiV2Request(), 11, payload),
    ).resolves.toBeUndefined()
    expect(create).toHaveBeenCalledWith({ ...payload, genCount: 1 })
    expect(update).toHaveBeenCalledWith({ ...payload, id: 11 })
  })

  it("fetches every page of the native VoAPI v2 key inventory", async () => {
    const requestedPages: number[] = []
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const url = new URL(request.url)
        const page = Number(url.searchParams.get("page"))
        requestedPages.push(page)

        return HttpResponse.json({
          code: 0,
          data: {
            page,
            size: 1,
            total: 2,
            pages: 2,
            records: [
              {
                id: page === 1 ? 11 : 12,
                name: `page-${page}`,
                groups: [2],
                enable: true,
              },
            ],
          },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).resolves.toEqual([
      expect.objectContaining({ id: 11, name: "page-1" }),
      expect.objectContaining({ id: 12, name: "page-2" }),
    ])
    expect(requestedPages).toEqual([1, 2])
  })

  it("rejects duplicate native key ids across inventory pages", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        return HttpResponse.json({
          code: 0,
          data: {
            page,
            size: 1,
            total: 2,
            pages: 2,
            records: [{ id: 11, name: `page-${page}`, groups: [2] }],
          },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).rejects.toThrow("VoAPI v2 key inventory contains duplicate key id")
  })

  it("rejects malformed native key ids", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", () =>
        HttpResponse.json({
          code: 0,
          data: {
            page: 1,
            size: 100,
            total: 1,
            pages: 1,
            records: [{ id: "01", name: "malformed", groups: [2] }],
          },
        }),
      ),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request()),
    ).rejects.toThrow("VoAPI v2 key inventory contains invalid key id")
  })

  it("rejects oversized numeric native key ids", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", () =>
        HttpResponse.json({
          code: 0,
          data: {
            page: 1,
            size: 100,
            total: 1,
            pages: 1,
            records: [
              {
                id: Number.MAX_SAFE_INTEGER + 1,
                name: "oversized",
                groups: [2],
              },
            ],
          },
        }),
      ),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request()),
    ).rejects.toThrow("VoAPI v2 key inventory contains invalid key id")
  })

  it("rejects repeated pagination metadata", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const requestedPage = Number(
          new URL(request.url).searchParams.get("page"),
        )
        return HttpResponse.json({
          code: 0,
          data: {
            page: 1,
            size: 1,
            total: 2,
            pages: 2,
            records: [{ id: requestedPage === 1 ? 11 : 12, groups: [2] }],
          },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).rejects.toThrow("VoAPI v2 key inventory has invalid pagination")
  })

  it("rejects pagination metadata that drifts across pages", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        return HttpResponse.json({
          code: 0,
          data: {
            page,
            size: 1,
            total: page === 1 ? 2 : 3,
            pages: page === 1 ? 2 : 3,
            records: [{ id: page === 1 ? 11 : 12, groups: [2] }],
          },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).rejects.toThrow("VoAPI v2 key inventory has invalid pagination")
  })

  it("rejects a page that drops established pagination metadata", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        return HttpResponse.json({
          code: 0,
          data:
            page === 1
              ? {
                  page,
                  size: 1,
                  total: 2,
                  pages: 2,
                  records: [{ id: 11, groups: [2] }],
                }
              : { records: [{ id: 12, groups: [2] }] },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).rejects.toThrow("VoAPI v2 key inventory has invalid pagination")
  })

  it("rejects a terminal inventory whose item count differs from total", async () => {
    server.use(
      http.get("https://example.invalid/api/keys", ({ request }) => {
        const page = Number(new URL(request.url).searchParams.get("page"))
        return HttpResponse.json({
          code: 0,
          data: {
            page,
            size: 1,
            total: 2,
            pages: 2,
            records: page === 1 ? [{ id: 11, groups: [2] }] : [],
          },
        })
      }),
    )

    await expect(
      fetchAllVoApiV2RawKeys(createVoApiV2Request(), 1),
    ).rejects.toThrow("VoAPI v2 key inventory has invalid pagination")
  })

  it("keeps duplicate group names distinct by canonical native id", async () => {
    server.use(
      http.get("https://example.invalid/api/keys/template", () =>
        HttpResponse.json({
          code: 0,
          data: {
            groups: [
              { id: 9, name: "Shared" },
              { id: "10", name: "Shared" },
            ],
          },
        }),
      ),
    )

    await expect(
      fetchVoApiV2KeyGroupDescriptors(createVoApiV2Request()),
    ).resolves.toEqual([
      { id: 9, requirementKey: "9", displayName: "Shared" },
      { id: 10, requirementKey: "10", displayName: "Shared" },
    ])
  })

  it.each([
    ["malformed", [{ id: "09", name: "Malformed" }]],
    [
      "duplicate",
      [
        { id: 9, name: "First" },
        { id: "9", name: "Second" },
      ],
    ],
  ])("rejects %s native group identities", async (_case, groups) => {
    server.use(
      http.get("https://example.invalid/api/keys/template", () =>
        HttpResponse.json({ code: 0, data: { groups } }),
      ),
    )

    await expect(
      fetchVoApiV2KeyGroupDescriptors(createVoApiV2Request()),
    ).rejects.toThrow("VoAPI v2 key template contains invalid group identity")
  })

  it("deletes VoAPI v2 keys", async () => {
    let deleted = false
    server.use(
      http.delete("https://example.invalid/api/keys/11", () => {
        deleted = true
        return HttpResponse.json({ code: 0, data: null })
      }),
    )

    await expect(deleteVoApiV2Token(createVoApiV2Request(), 11)).resolves.toBe(
      true,
    )
    expect(deleted).toBe(true)
  })

  it("supports VoAPI v2 API check-in helpers", async () => {
    server.use(
      http.get("https://example.invalid/api/check_in/stats", () =>
        HttpResponse.json({
          code: 0,
          data: { todaySigned: true, consecutiveDays: 2 },
        }),
      ),
      http.post("https://example.invalid/api/check_in", () =>
        HttpResponse.json({ code: 0, data: { amount: "0.1" } }),
      ),
    )

    await expect(fetchSupportCheckIn(createVoApiV2Request())).resolves.toBe(
      true,
    )
    await expect(submitVoApiV2CheckIn(createVoApiV2Request())).resolves.toEqual(
      {
        amount: "0.1",
      },
    )
  })

  it("classifies repeated VoAPI v2 check-in as already signed", async () => {
    server.use(
      http.post("https://example.invalid/api/check_in", () =>
        HttpResponse.json({ code: 1, data: null, msg: "No action performed" }),
      ),
    )

    await expect(submitVoApiV2CheckIn(createVoApiV2Request())).resolves.toEqual(
      {
        alreadySigned: true,
      },
    )
  })
})
