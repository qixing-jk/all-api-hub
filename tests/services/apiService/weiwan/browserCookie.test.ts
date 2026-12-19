import { http, HttpResponse } from "msw"
import { describe, expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getSiteTypeCapabilities } from "~/services/apiAdapters/registry"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { server } from "~~/tests/msw/server"
import { installCookieTransport } from "~~/tests/test-utils/cookieTransport"

const sessions = [
  ["https://weiwan.me", "weiwan.me", "storefront_qiyu_customer"],
  ["https://mujian.online", "mujian.online", "storefront_mujian_customer"],
  ["https://manliao.cyou", "manliao.cyou", "storefront_manliao_customer"],
] as const

describe("Weiwan browser Cookie identity", () => {
  it("recognizes each verified storefront customer-cookie name", async () => {
    const transport = installCookieTransport(
      "storefront_qiyu_customer",
      "weiwan.me",
    )
    server.use(
      ...sessions.map(([origin, host, cookieName]) =>
        http.get(`${origin}/api/storefront/session`, ({ request }) => {
          const signedIn = request.headers
            .get("Cookie")
            ?.includes(`${cookieName}=browser-account`)
          return HttpResponse.json(
            signedIn
              ? {
                  success: true,
                  data: {
                    authenticated: true,
                    user: { id: 3956, username: `sf_user_${host}` },
                  },
                }
              : { success: true, data: { authenticated: false } },
          )
        }),
      ),
    )

    for (const [origin, host, cookieName] of sessions) {
      transport.cookies.mockResolvedValue([
        {
          name: cookieName,
          value: "browser-account",
          domain: host,
          path: "/",
          secure: true,
          httpOnly: true,
          hostOnly: true,
          session: true,
          sameSite: "lax",
          storeId: "0",
          firstPartyDomain: "",
        },
      ])

      await expect(
        getSiteTypeCapabilities(
          SITE_TYPES.WEIWAN,
        ).account!.bootstrap!.fetchUserInfo({
          baseUrl: origin,
          auth: { authType: AuthTypeEnum.Cookie },
          directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        }),
      ).resolves.toMatchObject({ id: "3956", username: `sf_user_${host}` })
    }
  })
})
