// @vitest-environment jsdom
import { expect, it } from "vitest"

import {
  detectAliyunWafChallenge,
  isAliyunWafChallengeHtml,
} from "~/services/protectionBypass/aliyunWaf"
import { isProtectionResponse } from "~/services/protectionBypass/response"

it.each(["aa", "bb"])(
  "recognizes the observed Aliyun WAF %s document marker",
  (suffix) => {
    const page = new DOMParser().parseFromString(
      `<meta name="aliyun_waf_${suffix}" content="private-challenge-value">`,
      "text/html",
    )
    expect(detectAliyunWafChallenge(page)).toEqual({ isChallenge: true })
    expect(isAliyunWafChallengeHtml(page.documentElement.outerHTML)).toBe(true)
  },
)

it.each([
  "<meta name>",
  '<script src="https://o.alicdn.com/captcha/AliyunCaptcha.js"></script><div id="aliyunCaptcha-sliding-slider"></div>',
  '<script>const example = "<meta name=aliyun_waf_aa>"</script>',
  '<form><input name="password" type="password"></form>',
  '<!-- <meta name="aliyun_waf_aa"> -->',
  '<textarea><meta name="aliyun_waf_aa"></textarea>',
  "<div title='<meta name=\"aliyun_waf_aa\">'>Normal page</div>",
  '<template><meta name="aliyun_waf_aa"></template>',
  '<meta content="name=aliyun_waf_aa" name="description">',
])(
  "does not mistake ordinary CAPTCHA integration or marker text for a WAF document",
  (html) => {
    const page = new DOMParser().parseFromString(html, "text/html")
    expect(detectAliyunWafChallenge(page)).toEqual({ isChallenge: false })
    expect(isAliyunWafChallengeHtml(html)).toBe(false)
  },
)

it.each(["<meta name='aliyun_waf_aa'>", "<meta name=aliyun_waf_bb>"])(
  "recognizes alternative HTML attribute quoting: %s",
  (html) => {
    expect(isAliyunWafChallengeHtml(html)).toBe(true)
  },
)

it("does not parse a JSON string as a challenge document", () => {
  expect(
    isAliyunWafChallengeHtml('{"example":"<meta name=aliyun_waf_aa>"}'),
  ).toBe(false)
})

it("recognizes an Aliyun script-only challenge response", () => {
  expect(
    isProtectionResponse(
      '<!doctype html><html><script>const marker = "acw_sc__v2";</script></html>',
    ),
  ).toBe(true)
})

it.each([
  '<html><p>Our cookie is acw_sc__v2</p><script>const name = "acw_sc__v2";</script></html>',
  '<html><script src="/normal.js">const name = "acw_sc__v2";</script></html>',
  '<html><!-- <script>const name = "acw_sc__v2";</script> --></html>',
  '<html><script>const name = "acw_sc__v2_suffix";</script></html>',
])(
  "does not classify markup that merely mentions the Aliyun cookie",
  (html) => {
    expect(isProtectionResponse(html)).toBe(false)
  },
)
