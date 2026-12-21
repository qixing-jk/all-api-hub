// @vitest-environment jsdom
import { expect, it, onTestFinished, vi } from "vitest"

import {
  detectAliyunWafChallenge,
  isAliyunWafChallengeHtml,
  readAliyunScriptClearance,
} from "~/services/protectionBypass/aliyunWaf"
import {
  classifyProtectionResponse,
  isProtectionResponse,
  PROTECTION_RESPONSES,
} from "~/services/protectionBypass/response"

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

const inlineChallenge = '<script>const marker = "acw_sc__v2";</script>'
const clearance = "acw_sc__v2=" + "a".repeat(40)

it("reads only a single validated clearance in the expected document", () => {
  const cookies = vi.spyOn(document, "cookie", "get")
  onTestFinished(() => cookies.mockRestore())
  cookies.mockReturnValue(`session=login; ${clearance}; other=private`)
  expect(readAliyunScriptClearance("https://other.invalid")).toBeUndefined()
  expect(cookies).not.toHaveBeenCalled()
  expect(readAliyunScriptClearance(location.origin)).toBe(clearance)
  for (const invalid of [
    "session=login",
    "acw_sc__v2=invalid",
    `${clearance}; ${clearance}`,
    `extra_${clearance}`,
    `${clearance}, extra=private`,
  ]) {
    cookies.mockReturnValue(invalid)
    expect(readAliyunScriptClearance(location.origin)).toBeUndefined()
  }
})

it("rejects a truncated script tag without stalling on long whitespace", () => {
  const html = "<html><script" + " ".repeat(40_000)
  const start = performance.now()
  expect(isProtectionResponse(html)).toBe(false)
  expect(performance.now() - start).toBeLessThan(500)
})

it.each([
  'src="/edge.js"',
  '  src="/edge.js"   type="text/javascript"  ',
  'type="text/javascript" src="/edge.js"',
  "src='/edge.js' type='text/javascript'",
])(
  "recognizes an empty external script (%s) followed by the inline challenge",
  (attributes) => {
    expect(
      classifyProtectionResponse(
        `<html>\n<script ${attributes}></script>\n${inlineChallenge}</html>`,
      ),
    ).toBe(PROTECTION_RESPONSES.ScriptChallenge)
  },
)

it.each([
  `<html><script src="/edge.js">code()</script>${inlineChallenge}</html>`,
  `<html><script src="/edge.js" onload="app()"></script>${inlineChallenge}</html>`,
  `<html><script type="application/json" src="/edge.js"></script>${inlineChallenge}</html>`,
  `<html><script>app()</script>${inlineChallenge}</html>`,
  `<html><script src="/a"></script><script src="/b"></script>${inlineChallenge}</html>`,
  `<html>${inlineChallenge}<script src="/app.js"></script></html>`,
  '<html><script src="/acw_sc__v2.js"></script><script>app()</script></html>',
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
