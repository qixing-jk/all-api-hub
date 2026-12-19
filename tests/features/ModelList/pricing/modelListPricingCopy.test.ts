import { expect, it } from "vitest"

import en from "~/locales/en/modelList.json"
import zh from "~/locales/zh-CN/modelList.json"

it.each([
  ["en", en, "Estimated prices"],
  ["zh-CN", zh, "估算价格"],
])(
  "explains that %s displayed prices are estimates",
  (_language, locale, phrase) => {
    expect(locale.pricingDescription).toContain(phrase)
  },
)

it.each([
  ["en", en, "Switch to a key assigned to a group"],
  ["zh-CN", zh, "切换到已分配分组的密钥"],
])(
  "gives %s users a recovery action for unknown Sub2API key groups",
  (_language, locale, phrase) => {
    expect(locale.unavailablePriceReasons.keyGroupUnknown).toContain(phrase)
  },
)
