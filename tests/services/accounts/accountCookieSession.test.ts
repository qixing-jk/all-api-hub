import { describe, expect, it } from "vitest"

import { normalizeAccountSaveInput } from "~/services/accounts/accountPersistence/request"
import { AuthTypeEnum } from "~/types"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"

function save(
  siteType: string,
  url: string,
  cookieAuthSessionCookie: string,
  authType = AuthTypeEnum.Cookie,
) {
  return normalizeAccountSaveInput({
    siteType,
    url,
    cookieAuthSessionCookie,
    authType,
    siteName: "fixture",
    username: "fixture",
    accessToken: "",
    userId: "1",
    exchangeRate: "7",
    notes: "",
    tagIds: [],
    checkInConfig: buildCheckInConfig(),
  }).sessionCookieHeader
}

describe("account Cookie persistence", () => {
  it.each([
    ["nofxone", "https://nofxone.com", "__Secure-better-auth.session_token"],
    ["routerpark", "https://routerpark.com", "__Secure-authjs.session-token"],
    ["xiaoen", "https://free.supxh.xin", "auth_token"],
    ["foxcode", "https://foxcode.rjj.cc", "auth_token"],
    ["dahl", "https://inference.dahl.global", "dahl_session"],
    ["cubence", "https://cubence.com", "token"],
    ["daya", "https://api.dayaai.com", "daya_sid"],
    ["emrank", "https://emrank.tech", "__Host-gateway_session"],
    ["krill", "https://www.krill-code.com", "krill_jwt"],
    ["pmplan", "http://localhost:3000", "pmplan_session"],
    ["weiwan", "https://weiwan.me", "storefront_qiyu_customer"],
    ["weiwan", "https://mujian.online", "storefront_mujian_customer"],
    ["weiwan", "https://manliao.cyou", "storefront_manliao_customer"],
  ])(
    "preserves the exact login at %s %s through repeated normalization",
    (site, url, name) => {
      const expected = `Session=aux; ${name}=A%3D==`
      const stored = save(
        site,
        url,
        `Cookie: waf=x; ${expected}; uid=4; NEXT_LOCALE=zh`,
      )
      expect(stored).toBe(expected)
      expect(save(site, url, stored)).toBe(expected)
    },
  )

  it("does not collapse distinct login values before operation validation", () => {
    const conflicting = "session=aux; pmplan_session=A; pmplan_session=B"
    expect(save("pmplan", "https://example.test", conflicting)).toBe(
      conflicting,
    )
    expect(
      save(
        "workbuddy",
        "https://www.workbuddy.cn",
        "session=A; uid=4; session=B",
      ),
    ).toBe("session=A; session=B")
  })

  it("keeps identical WorkBuddy sessions collapsed as before", () => {
    expect(
      save(
        "workbuddy",
        "https://www.workbuddy.cn",
        "session=A; uid=4; session=A",
      ),
    ).toBe("session=A")
  })

  it("keeps legacy extraction outside the selected site and origin", () => {
    const mixed = "session=first; token=other; session=last; uid=4"
    expect(save("new-api", "https://cubence.com", mixed)).toBe("session=last")
    expect(save("cubence", "https://other.test", mixed)).toBe("session=last")
    expect(save("unknown", "https://other.test", mixed)).toBe("session=last")
    expect(
      save(
        "weiwan",
        "https://weiwan.me",
        "session=aux; storefront_mujian_customer=x",
      ),
    ).toBe("session=aux")
    expect(save("cubence", "https://cubence.com", "session=aux; TOKEN=x")).toBe(
      "session=aux",
    )
    expect(
      save(
        "cubence",
        "https://cubence.com",
        "Cookie: renamed=A; NEXT_LOCALE=ja",
      ),
    ).toBe("renamed=A; NEXT_LOCALE=ja")
    expect(save("sub2api", "https://luna-ai.shop", mixed)).toBe("")
    expect(
      save("cubence", "https://cubence.com", mixed, AuthTypeEnum.AccessToken),
    ).toBe("")
  })
})
