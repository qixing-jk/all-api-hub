import { http, HttpResponse } from "msw"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { gptGodCapabilities } from "~/services/apiAdapters/gptgod"
import { gptGodRedemption } from "~/services/apiAdapters/gptgod/redemption"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { resolveAutomaticRedemptionAvailability } from "~/services/redemption/accountSupport"
import { AuthTypeEnum } from "~/types"
import { t } from "~/utils/i18n/core"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const origin = "https://gptgod.online"
const userId = "66348"
const request = {
  directRequestReason: API_DIRECT_REQUEST_REASONS.CallerManaged,
  baseUrl: origin,
  auth: { authType: AuthTypeEnum.Cookie, userId },
}

const userFacts = (tokens: number) => ({
  uid: Number(userId),
  email: "owner@example.invalid",
  tokens,
  checkin: false,
  checkin_credits: { web: 2000 },
  invite_code: "invite-code",
})

const respond = (data: unknown, msg = "ok") =>
  HttpResponse.json({ code: 0, msg, data })

beforeEach(async () => {
  const boundary = installCookieTransport("EGG_SESS", "gptgod.online")
  const cookie = (await browser.cookies.getAll({}))[0]!
  boundary.cookies.mockResolvedValue([
    { ...cookie, domain: "gptgod.online", name: "EGG_SESS" },
  ])
  server.use(
    http.get(`${origin}/api/user/info`, () => respond(userFacts(10_000))),
  )
})

afterEach(() => vi.restoreAllMocks())

describe("GPT-GOD redemption capability", () => {
  it("registers automatic redemption for GPT-GOD accounts", () => {
    expect(gptGodCapabilities.account?.redemption).toBe(gptGodRedemption)
    expect(
      resolveAutomaticRedemptionAvailability({ siteType: SITE_TYPES.GPTGOD }),
    ).toMatchObject({ status: "supported", siteType: SITE_TYPES.GPTGOD })
  })

  it("maps a reported grant to the native credit asset", async () => {
    server.use(
      http.post(`${origin}/api/user/cdkey/use`, () =>
        respond({ credits: 2_000 }),
      ),
    )

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).resolves.toMatchObject({
      awards: [
        {
          asset: {
            kind: "quota",
            id: "https://gptgod.online/credits",
            displayLabel: "credits",
            displayScale: 1,
            label: "Credit",
          },
          amount: {
            status: "known",
            value: "2000",
            source: {
              adapter: "gptgod",
              operation: "/api/user/cdkey/use",
              kind: "reported",
            },
          },
          target: "unknown",
          fulfillment: "unknown",
        },
      ],
    })
  })

  it("marks a balance-readback grant as credited to the wallet", async () => {
    let tokens = 10_000
    server.use(
      http.get(`${origin}/api/user/info`, () => respond(userFacts(tokens))),
      http.post(`${origin}/api/user/cdkey/use`, () => {
        tokens = 13_000
        return respond(null)
      }),
    )

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).resolves.toMatchObject({
      awards: [
        {
          amount: {
            status: "known",
            value: "3000",
            source: {
              adapter: "gptgod",
              operation: "/api/user/cdkey/use",
              kind: "derived",
            },
          },
          target: "wallet",
          fulfillment: "credited",
        },
      ],
    })
  })

  it("acknowledges a silent grant without inventing an amount", async () => {
    server.use(http.post(`${origin}/api/user/cdkey/use`, () => respond(null)))

    await expect(
      gptGodRedemption.redeem({ request, code: "DROP-CODE" }),
    ).resolves.toEqual({
      awards: [],
      message: t("redemptionAssist:messages.redeemedUnknownAmount"),
    })
  })
})
