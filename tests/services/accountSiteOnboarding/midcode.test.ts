import { http, HttpResponse } from "msw"
import { describe, expect, it, vi } from "vitest"

import { AUTO_DETECT_FAILURE_REASONS } from "~/constants/autoDetect"
import { SITE_TYPES } from "~/constants/siteType"
import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import { encodeMidcodeCredentials } from "~/services/apiService/midcode/constants"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://midcode.cc"
const expiredToken =
  "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNCwiZXhwIjoxfQ.ZXhwaXJlZA"
const freshToken = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOjQwNH0.c2lnbmF0dXJl"
const apiKey = "a".repeat(64)

describe("MidCode account detection recovery", () => {
  it("requires a credential when detection finds no console session", async () => {
    const profile = vi.fn(() =>
      HttpResponse.json({ id: 404, username: "fixture" }),
    )
    server.use(http.get(`${origin}/api/user/profile`, profile))

    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        existingAccessToken: "",
        detected: { siteType: SITE_TYPES.MIDCODE, userId: "" },
      }),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccessTokenMissing,
    })
    expect(profile).not.toHaveBeenCalled()
  })

  it("rejects an expired console session without yielding recovery credentials", async () => {
    const onRecoveryData = vi.fn()
    server.use(
      http.get(`${origin}/api/user/profile`, () =>
        HttpResponse.json({ error: "expired" }, { status: 401 }),
      ),
    )

    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        existingAccessToken: expiredToken,
        detected: {
          siteType: SITE_TYPES.MIDCODE,
          userId: "404",
          user: { id: "404" },
        },
        onRecoveryData,
      }),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed,
    })
    expect(onRecoveryData).not.toHaveBeenCalled()
  })

  it.each([
    ["raw console JWT", expiredToken, ""],
    ["console credential", `midcode-console:${expiredToken}`, ""],
    [
      "paired credential",
      encodeMidcodeCredentials({ apiKey, consoleToken: expiredToken }),
      apiKey,
    ],
  ])(
    "replaces the expired %s with the newly verified browser session",
    async (_, existingAccessToken, expectedApiKey) => {
      const seen: string[] = []
      server.use(
        http.get(`${origin}/api/user/profile`, ({ request }) => {
          const bearer = request.headers.get("authorization") ?? ""
          seen.push(bearer)
          return bearer === `Bearer ${freshToken}` ||
            bearer === `Bearer ${apiKey}`
            ? HttpResponse.json({ id: 404, username: "fixture" })
            : HttpResponse.json({ error: "expired" }, { status: 401 })
        }),
      )

      const result = await completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        existingAccessToken,
        detected: {
          siteType: SITE_TYPES.MIDCODE,
          userId: "404",
          user: { id: "404" },
          accessToken: freshToken,
        },
      })

      expect(result).toMatchObject({
        userId: "404",
        username: "fixture",
        accessToken: encodeMidcodeCredentials({
          apiKey: expectedApiKey,
          consoleToken: freshToken,
        }),
      })
      expect(seen).toContain(`Bearer ${freshToken}`)
      expect(seen).not.toContain(`Bearer ${expiredToken}`)
    },
  )

  it("rejects a newly detected session belonging to a different API-key owner", async () => {
    const onRecoveryData = vi.fn()
    server.use(
      http.get(`${origin}/api/user/profile`, ({ request }) =>
        HttpResponse.json(
          request.headers.get("authorization") === `Bearer ${apiKey}`
            ? { id: 404, username: "saved-owner" }
            : { id: 405, username: "different-owner" },
        ),
      ),
    )

    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        existingAccessToken: encodeMidcodeCredentials({
          apiKey,
          consoleToken: expiredToken,
        }),
        detected: {
          siteType: SITE_TYPES.MIDCODE,
          userId: "405",
          user: { id: "405" },
          accessToken: freshToken,
        },
        onRecoveryData,
      }),
    ).rejects.toMatchObject({
      reason: AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
    })
    expect(onRecoveryData).not.toHaveBeenCalled()
  })

  it.each([
    { status: 401, expected: "saved-key" },
    {
      status: 200,
      expected: AUTO_DETECT_FAILURE_REASONS.AccountIdentityMismatch,
    },
    { status: 503, expected: AUTO_DETECT_FAILURE_REASONS.TokenFetchFailed },
  ])(
    "handles the saved console response ($status) after verifying a newly detected API key",
    async ({ status, expected }) => {
      server.use(
        http.get(`${origin}/api/user/profile`, ({ request }) => {
          if (request.headers.get("authorization") === `Bearer ${apiKey}`) {
            return HttpResponse.json({ id: 404, username: "key-owner" })
          }
          return status === 200
            ? HttpResponse.json({ id: 405, username: "different-owner" })
            : HttpResponse.json(
                { error: "saved console session unavailable" },
                { status },
              )
        }),
      )
      const result = completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        existingAccessToken: `midcode-console:${expiredToken}`,
        detected: {
          siteType: SITE_TYPES.MIDCODE,
          userId: "404",
          user: { id: "404" },
          accessToken: apiKey,
        },
      })
      if (expected === "saved-key") {
        await expect(result).resolves.toMatchObject({
          userId: "404",
          accessToken: apiKey,
        })
      } else {
        await expect(result).rejects.toMatchObject({ reason: expected })
      }
    },
  )
})
