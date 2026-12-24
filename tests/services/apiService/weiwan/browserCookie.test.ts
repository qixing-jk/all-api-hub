import { http, HttpResponse } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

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
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each(sessions)(
    "rejects conflicting saved logins for %s without sending or reading browser cookies",
    async (baseUrl, host, name) => {
      const transport = installCookieTransport(name, host)
      await expect(
        getSiteTypeCapabilities(
          SITE_TYPES.WEIWAN,
        ).account!.bootstrap!.fetchUserInfo({
          baseUrl,
          auth: {
            authType: AuthTypeEnum.Cookie,
            cookie: `${name}=one; ${name}=two`,
          },
          directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
        }),
      ).rejects.toMatchObject({ code: "COOKIE_REQUEST_UNAVAILABLE" })
      expect(transport.cookies).not.toHaveBeenCalled()
      expect(transport.fetch).not.toHaveBeenCalled()
    },
  )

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
