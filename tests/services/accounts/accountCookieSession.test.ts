import { describe, expect, it } from "vitest"

import { normalizeAccountSaveInput } from "~/services/accounts/accountPersistence/request"
import { selectForStorage } from "~/services/accountSiteDefinitions/accountCookies"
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
    ["xiaoen", "https://go.toter.me", "auth_token"],
    ["xiaoen", "http://another.example:8443", "auth_token"],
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

  it("keeps consecutive login chunks together with console credentials on re-save", () => {
    const input =
      "session_3=z; session=aux; EGG_SESS=a; EGG_SESS.sig=s; session_2=y; session_5=stale"
    const expected =
      "session=aux; EGG_SESS=a; EGG_SESS.sig=s; session_2=y; session_3=z"
    const stored = save("gptgod", "https://gptgod.online", input)
    expect(stored).toBe(expected)
    expect(save("gptgod", "https://gptgod.online", stored)).toBe(expected)
    expect(
      save(
        "workbuddy",
        "https://www.workbuddy.cn",
        "session_2=y; session=a; session=b",
      ),
    ).toBe("session=a; session=b; session_2=y")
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
    expect(
      save(
        "weiwan",
        "https://other.test",
        "session=aux; storefront_qiyu_customer=x",
      ),
    ).toBe("session=aux")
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

describe("legacy Cookie selection", () => {
  it("keeps consecutive login chunks in order without picking up unrelated cookies", () => {
    expect(
      selectForStorage(
        undefined,
        "",
        "Cookie: session_3=c; session_2=b==; session_id=other; session=a; session_5=stale; cf_clearance=waf",
      ),
    ).toBe("session=a; session_2=b==; session_3=c")
  })

  it("returns only the session cookie when present", () => {
    expect(selectForStorage(undefined, "", "session=abc; foo=1")).toBe(
      "session=abc",
    )
    expect(selectForStorage(undefined, "", "foo=1; session=abc")).toBe(
      "session=abc",
    )
  })

  it("handles Cookie: prefixed values", () => {
    expect(selectForStorage(undefined, "", "Cookie: session=abc; foo=1")).toBe(
      "session=abc",
    )
  })

  it("falls back to the normalized header when session is missing", () => {
    expect(selectForStorage(undefined, "", "foo=1; bar=2")).toBe("foo=1; bar=2")
  })

  it("falls back to the normalized header when parsing finds no cookie pairs", () => {
    expect(
      selectForStorage(
        undefined,
        "",
        "Cookie: invalid-fragment; still-not-a-cookie",
      ),
    ).toBe("invalid-fragment; still-not-a-cookie")
  })

  it("matches session cookie name case-insensitively", () => {
    expect(selectForStorage(undefined, "", "SESSION=abc; foo=1")).toBe(
      "SESSION=abc",
    )
  })
})
