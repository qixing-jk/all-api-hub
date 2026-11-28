import "~/services/checkin/autoCheckin/providers"

import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://teamo.example"

describe("TeamoRouter account completion", () => {
  it("saves the verified credential without inventing a check-in", async () => {
    server.use(
      http.get(`${origin}/api/user/me`, () =>
        HttpResponse.json({
          user_id: "u-477d1cd53a414a6090fd55271559e4c1",
          username: "teamorouter@example.com",
        }),
      ),
    )
    const result = await completeAutoDetectedAccount({
      url: origin,
      requestedAuthType: AuthTypeEnum.AccessToken,
      detected: {
        siteType: SITE_TYPES.TEAMO_ROUTER,
        userId: "u-477d1cd53a414a6090fd55271559e4c1",
        accessToken: "sk-teamo-console-token",
      },
    })
    expect(result).toMatchObject({
      userId: "u-477d1cd53a414a6090fd55271559e4c1",
      username: "teamorouter@example.com",
      accessToken: "sk-teamo-console-token",
      siteName: "TeamoRouter",
      authType: AuthTypeEnum.AccessToken,
    })
    expect(result.checkIn).toMatchObject({
      automaticExecutionEnabled: false,
      methodKnowledge: { methods: {} },
    })
  })

  it("requires a credential before completing", async () => {
    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: { siteType: SITE_TYPES.TEAMO_ROUTER, userId: "u-1" },
      }),
    ).rejects.toMatchObject({ reason: "access_token_missing" })
  })

  it("refuses a credential that belongs to another saved identity", async () => {
    server.use(
      http.get(`${origin}/api/user/me`, () =>
        HttpResponse.json({
          user_id: "u-other",
          username: "other@example.com",
        }),
      ),
    )
    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          siteType: SITE_TYPES.TEAMO_ROUTER,
          userId: "u-saved",
          accessToken: "sk-teamo-other-account",
        },
      }),
    ).rejects.toBeTruthy()
  })
})
