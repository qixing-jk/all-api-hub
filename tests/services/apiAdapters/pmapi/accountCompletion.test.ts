import "~/services/checkin/autoCheckin/providers"

import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { completeAutoDetectedAccount } from "~/services/accounts/autoDetectCompletion/completion"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"

const origin = "https://pmcat.top"
const envelope = (data: unknown) => ({ data, message: "", success: true })

describe("PM-API account completion", () => {
  it.each([true, false])(
    "keeps new account participation independent of the captcha requirement (%s)",
    async (captcha) => {
      server.use(
        http.get(`${origin}/api/me`, () =>
          HttpResponse.json(
            envelope({
              id: 7,
              username: "pm-user",
              quota: 0,
              checked_in_today: false,
            }),
          ),
        ),
        http.get(`${origin}/api/status`, () =>
          HttpResponse.json(
            envelope({
              name: "PM-API",
              checkin_enabled: true,
              captcha: { enabled: captcha, scenes: ["checkin"] },
            }),
          ),
        ),
      )
      const result = await completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: {
          siteType: SITE_TYPES.PMAPI,
          userId: "7",
          accessToken: "console-token",
        },
      })
      expect(result.checkIn.automaticExecutionEnabled).toBe(true)
      expect(result.checkIn.continueWhenVerificationRequired).toBeUndefined()
      expect(
        result.checkIn.methodKnowledge.methods["pmapi:daily-checkin"]?.status,
      ).toMatchObject({
        requiresManualVerification: captcha,
      })
      expect(
        result.checkIn.methodKnowledge.methods["pmapi:daily-checkin"]?.detection
          .outcome,
      ).toBe("matched")
    },
  )
  it("requires the console token before completing the detected identity", async () => {
    await expect(
      completeAutoDetectedAccount({
        url: origin,
        requestedAuthType: AuthTypeEnum.AccessToken,
        detected: { siteType: SITE_TYPES.PMAPI, userId: "7" },
      }),
    ).rejects.toMatchObject({ reason: "access_token_missing" })
  })
})
