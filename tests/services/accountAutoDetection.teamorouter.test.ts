import "~/services/checkin/autoCheckin/providers"

import { http, HttpResponse } from "msw"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { autoDetectAccount } from "~/services/accounts/accountAutoDetection"
import { parseTeamorouterCredentials } from "~/services/apiService/teamorouter/credentials"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const { browserDetect } = vi.hoisted(() => ({ browserDetect: vi.fn() }))
vi.mock("~/services/siteDetection/autoDetectService", () => ({
  autoDetectSmart: browserDetect,
}))

describe("TeamoRouter console acquisition with an existing API key", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    browserDetect.mockResolvedValue({
      success: true,
      data: {
        siteType: SITE_TYPES.TEAMO_ROUTER,
        userId: "u-owner",
        user: { id: "u-owner", username: "owner@example.com" },
        accessToken: "teamorouter-console:fresh-console",
      },
    })
  })

  it("rejects a supplied API key from another account before publishing the new pair", async () => {
    server.use(
      http.get("https://teamorouter.com/api/user/me", ({ request }) =>
        HttpResponse.json({
          user_id:
            request.headers.get("Authorization") === "Bearer sk-teamo-other"
              ? "u-other"
              : "u-owner",
          username: "owner@example.com",
        }),
      ),
    )
    const result = await autoDetectAccount(
      "https://teamorouter.com",
      AuthTypeEnum.AccessToken,
      undefined,
      undefined,
      {
        existingAccount: {
          url: "https://teamorouter.com",
          siteType: SITE_TYPES.TEAMO_ROUTER,
          userId: "",
          accessToken: "sk-teamo-other",
        },
      },
    )
    expect(result).toMatchObject({
      success: false,
      autoDetectFailureReason: "account_identity_mismatch",
    })
    expect(result.data).toBeUndefined()
    expect(result.recoveryData?.accessToken).toBeUndefined()
  })

  it.each(["https://teamorouter.cn", "https://unrelated.example"])(
    "does not reuse a credential from another saved origin: %s",
    async (url) => {
      const result = await autoDetectAccount(
        "https://teamorouter.com",
        AuthTypeEnum.AccessToken,
        undefined,
        undefined,
        {
          existingAccount: {
            url,
            siteType: SITE_TYPES.TEAMO_ROUTER,
            userId: "u-owner",
            accessToken: "sk-teamo-existing",
          },
        },
      )
      expect(result).toMatchObject({
        success: false,
        autoDetectFailureReason: "account_identity_mismatch",
      })
      expect(browserDetect).not.toHaveBeenCalled()
    },
  )

  it("keeps manual setup reachable when the website has no valid session", async () => {
    browserDetect.mockResolvedValue({ success: false })
    const result = await autoDetectAccount(
      "https://teamorouter.com",
      AuthTypeEnum.AccessToken,
    )
    expect(result).toMatchObject({
      success: false,
      detailedError: { recoveryAction: "access_token" },
      recoveryData: { siteType: SITE_TYPES.TEAMO_ROUTER },
    })
  })

  it("rejects a switched console identity before attempting to combine credentials", async () => {
    const result = await autoDetectAccount(
      "https://teamorouter.com",
      AuthTypeEnum.AccessToken,
      undefined,
      undefined,
      {
        existingAccount: {
          url: "https://teamorouter.com",
          siteType: SITE_TYPES.TEAMO_ROUTER,
          userId: "u-saved",
          accessToken: "sk-teamo-existing",
        },
      },
    )
    expect(result).toMatchObject({
      success: false,
      autoDetectFailureReason: "account_identity_mismatch",
    })
    expect(result.data).toBeUndefined()
    expect(result.recoveryData?.accessToken).toBeUndefined()
  })

  it.each(["", "u-owner"])(
    "preserves and verifies the API key when acquiring a console session (known id=%s)",
    async (userId) => {
      const headers: (string | null)[] = []
      server.use(
        http.get("https://teamorouter.cn/api/user/me", ({ request }) => {
          headers.push(request.headers.get("Authorization"))
          return HttpResponse.json({
            user_id: "u-owner",
            username: "owner@example.com",
          })
        }),
      )
      const result = await autoDetectAccount(
        "https://teamorouter.cn",
        AuthTypeEnum.AccessToken,
        undefined,
        undefined,
        {
          existingAccount: {
            url: "https://teamorouter.cn",
            siteType: SITE_TYPES.TEAMO_ROUTER,
            userId,
            accessToken: "sk-teamo-existing",
          },
        },
      )
      expect(result.success).toBe(true)
      expect(parseTeamorouterCredentials(result.data?.accessToken)).toEqual({
        apiKey: "sk-teamo-existing",
        consoleToken: "fresh-console",
      })
      expect(headers).toContain("Bearer sk-teamo-existing")
      expect(headers).toContain("Bearer fresh-console")
    },
  )
})
