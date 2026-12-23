import i18n from "i18next"
import { beforeAll, expect, it } from "vitest"

import de from "~/locales/de/account.json"
import en from "~/locales/en/account.json"
import es from "~/locales/es-419/account.json"
import pt from "~/locales/pt-BR/account.json"
import zh from "~/locales/zh-CN/account.json"
import {
  aggregateBalances,
  BALANCE_PURPOSES,
} from "~/services/accounts/metrics/balanceProjection"
import { buildWorkBuddyBalance } from "~/services/apiService/workbuddy/balance"
import { WORKBUDDY_CREDITS } from "~/services/apiService/workbuddy/constants"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { formatAssetAmount, formatCompactAssetAmount } from "~/utils/core/money"

beforeAll(() => {
  for (const [lng, resources] of Object.entries({
    en,
    de,
    "es-419": es,
    "pt-BR": pt,
    "zh-CN": zh,
  }))
    i18n.addResourceBundle(lng, "account", resources, true, true)
})

it("keeps the localized credit unit after grouping the portfolio by authority", () => {
  const { balance } = buildWorkBuddyBalance(
    {
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
      baseUrl: "https://www.workbuddy.cn",
      accountId: "one",
      auth: { authType: AuthTypeEnum.Cookie },
    },
    "85",
    [],
    [],
  )
  const { amounts } = aggregateBalances([balance], BALANCE_PURPOSES.Available)
  expect(amounts).toHaveLength(1)
  expect(formatAssetAmount(amounts[0]!, "zh-CN")).toBe("85 积分")
  expect(formatCompactAssetAmount(amounts[0]!, "zh-CN")).toBe("85 积分")
  expect(
    formatAssetAmount(
      { ...amounts[0]!, asset: { ...WORKBUDDY_CREDITS, id: "another-credit" } },
      "zh-CN",
    ),
  ).toBe("85 Credits")
})

it.each([
  ["en", "Credit", "Credits"],
  ["de", "Punkt", "Punkte"],
  ["es-419", "crédito", "créditos"],
  ["pt-BR", "crédito", "créditos"],
])(
  "uses locale-owned singular and plural credit units in %s",
  (locale, one, many) => {
    expect(
      formatAssetAmount({ asset: WORKBUDDY_CREDITS, value: "1" }, locale),
    ).toBe("1 " + one)
    expect(
      formatCompactAssetAmount(
        { asset: WORKBUDDY_CREDITS, value: "2" },
        locale,
      ),
    ).toBe("2 " + many)
  },
)
it("keeps the stored credit label when the translated unit is empty", () => {
  i18n.addResourceBundle("en-GB", "account", { workBuddy: { unit_other: "" } })
  expect(
    formatAssetAmount({ asset: WORKBUDDY_CREDITS, value: "2" }, "en-GB"),
  ).toBe("2 Credits")
})
