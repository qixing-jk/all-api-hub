import userEvent from "@testing-library/user-event"
import { http, HttpResponse } from "msw"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import { CURRENCIES } from "~/constants/money"
import { projectModelCard } from "~/features/ModelList/presentation/modelCardProjection"
import { ModelGroupQuotes } from "~/features/ModelList/presentation/ModelItem/ModelGroupQuotes"
import {
  ModelPresentationDetails,
  ModelPresentationSummary,
} from "~/features/ModelList/presentation/ModelItem/ModelPresentationFacts"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import enModelList from "~/locales/en/modelList.json"
import zhModelList from "~/locales/zh-CN/modelList.json"
import { midcodeProviderModelCatalog } from "~/services/apiAdapters/midcode/modelCatalog"
import { MODEL_DISPLAY_FACT_TYPES } from "~/services/models/modelDisplayFacts"
import { server } from "~~/tests/msw/server"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"
import { render, screen, within } from "~~/tests/test-utils/render"

async function openReferenceOffers(count: number) {
  const user = userEvent.setup()
  const { data } = await midcodeProviderModelCatalog.fetchPricing({})
  expect(atIndex(data, 0).price_metadata.source_url).toBe(
    "https://midcode.cc/models",
  )
  const raw = buildModelListItemFixture("midcode", {})
  const item = atIndex(
    calculateModelListPrices({
      rawItems: [
        {
          ...raw,
          model: atIndex(data, 0),
          groupContext: {
            ...raw.groupContext,
            accessState: "not-applicable",
            usableGroups: [],
          },
        },
      ],
      getGroupCandidates: () => undefined,
      comparisonCurrency: CURRENCIES.USD,
      priceComparisonWeights: {
        input: 1,
        output: 1,
        cacheRead: 0,
        cacheWrite: 0,
      },
    }),
    0,
  )
  const i18n = await createResourceTestI18n(
    { en: { modelList: enModelList } },
    "en",
  )
  render(
    <I18nextProvider i18n={i18n}>
      <ModelGroupQuotes
        {...projectModelCard(item, {}).reference!}
        priceDisplay={{ target: CURRENCIES.USD }}
        exchangeRate={7}
      />
    </I18nextProvider>,
    { withUserPreferencesProvider: false, withThemeProvider: false },
  )
  await user.click(screen.getByRole("button", { name: `View ${count} offers` }))
}

describe("MidCode model price presentation", () => {
  it("discloses unavailable rules on the read-only reference rates", async () => {
    const price = "¥2.0000 / 1M 输入 + ¥8.0000 / 1M 输出"
    server.use(
      http.get("https://midcode.cc/api/public/channels", () =>
        HttpResponse.json({
          channels: [
            {
              routing_model: "tiered-model",
              billing_type: "token",
              group_prices: [
                {
                  group_name: "Tiered",
                  price_display: price,
                  gpt_context_pricing: true,
                  vip_prices: [{ name: "VIP", price_display: price }],
                },
                { group_name: "Flat", price_display: price },
              ],
            },
          ],
        }),
      ),
    )
    await openReferenceOffers(3)
    const [tiered, vip, flat] = screen.getAllByRole("listitem")
    const disclosure =
      enModelList.unavailablePriceReasons.pricingRulesUnavailable
    expect(tiered).toHaveTextContent(disclosure)
    expect(vip).toHaveTextContent(disclosure)
    expect(flat).not.toHaveTextContent(disclosure)
    expect(flat).toHaveTextContent("$0.2857")
    expect(flat).not.toHaveTextContent("¥")
  })

  it("shows each image size rate and preserves unparsed reference text", async () => {
    server.use(
      http.get("https://midcode.cc/api/public/channels", () =>
        HttpResponse.json({
          channels: [
            {
              routing_model: "image-model",
              billing_type: "image",
              group_prices: [
                {
                  group_name: "Published image sizes",
                  price_display: "1k ¥0.15 / 4k ¥0.65 / 张",
                  vip_prices: [{ name: "VIP", price_display: "Contact sales" }],
                },
              ],
            },
          ],
        }),
      ),
    )
    await openReferenceOffers(2)
    const [small, large] = screen.getAllByRole("group", { name: /image size/i })
    expect(small).toHaveAccessibleName(/1k/i)
    expect(small).toHaveTextContent("$0.0214")
    expect(large).toHaveAccessibleName(/4k/i)
    expect(large).toHaveTextContent("$0.0929")
    expect(screen.getByText("Contact sales")).toBeVisible()
  })

  it("qualifies context-tier reference rates only for the groups that publish them", async () => {
    const price = "¥2.0000 / 1M 输入 + ¥8.0000 / 1M 输出"
    server.use(
      http.get("https://midcode.cc/api/public/channels", () =>
        HttpResponse.json({
          channels: [
            {
              routing_model: "tiered-model",
              billing_type: "token",
              group_prices: [
                {
                  group_name: "Tiered",
                  price_display: price,
                  gpt_context_pricing: true,
                  vip_prices: [{ name: "VIP", price_display: price }],
                },
                { group_name: "Flat", price_display: price },
              ],
            },
          ],
        }),
      ),
    )
    const { data } = await midcodeProviderModelCatalog.fetchPricing({})
    const i18n = await createResourceTestI18n(
      { en: { modelList: enModelList } },
      "en",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ModelPresentationDetails presentation={data[0]?.presentation} />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const table = within(screen.getByRole("table", { name: "Group price" }))
    const rules = enModelList.unavailablePriceReasons.pricingRulesUnavailable
    expect(
      table.getByRole("rowheader", { name: /^Tiered$/ }),
    ).toHaveTextContent(rules)
    expect(
      table.getByRole("rowheader", { name: /^Tiered · VIP$/ }),
    ).toHaveTextContent(rules)
    expect(
      table.getByRole("rowheader", { name: /^Flat$/ }),
    ).not.toHaveTextContent(rules)
  })
  it("renders group and VIP rates as a native currency table with meter units", async () => {
    const i18n = await createResourceTestI18n(
      { en: { modelList: enModelList } },
      "en",
    )
    render(
      <I18nextProvider i18n={i18n}>
        <ModelPresentationDetails
          presentation={{
            sections: [
              {
                id: "groups",
                label: { fallback: "Group prices" },
                facts: [
                  {
                    type: MODEL_DISPLAY_FACT_TYPES.PriceTable,
                    label: { fallback: "Group prices" },
                    entries: [
                      {
                        label: { fallback: "Economy" },
                        rates: {
                          input: {
                            amount: 2,
                            currency: "CNY",
                            per: 1_000_000,
                            unit: "token",
                          },
                          output: {
                            amount: 8,
                            currency: "CNY",
                            per: 1_000_000,
                            unit: "token",
                          },
                        },
                      },
                      {
                        label: { fallback: "Economy · VIP 1" },
                        rates: {
                          input: {
                            amount: 1.5,
                            currency: "CNY",
                            per: 1_000_000,
                            unit: "token",
                          },
                        },
                      },
                    ],
                  },
                ],
              },
            ],
          }}
        />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )
    const table = screen.getByRole("table", { name: "Group prices" })
    expect(table).toHaveTextContent("Economy · VIP 1")
    expect(table).toHaveTextContent("¥2")
    expect(table).toHaveTextContent("¥1.5")
    expect(table).not.toHaveTextContent("$")
    expect(
      screen.getByRole("columnheader", { name: /Input.*million tokens/i }),
    ).toBeVisible()
  })
  it("localizes an unpublished group price while retaining the native group name", async () => {
    server.use(
      http.get("https://midcode.cc/api/public/channels", () =>
        HttpResponse.json({
          channels: [
            {
              routing_model: "trial-model",
              price_display: "",
              group_prices: [
                { group_name: "OpenCode 免费试用", price_display: "" },
              ],
            },
          ],
        }),
      ),
    )
    const { data } = await midcodeProviderModelCatalog.fetchPricing({})
    const row = data[0]
    expect(row).toBeDefined()
    const i18n = await createResourceTestI18n(
      { "zh-CN": { modelList: zhModelList } },
      "zh-CN",
    )

    render(
      <I18nextProvider i18n={i18n}>
        <ModelPresentationSummary presentation={row?.presentation} />
      </I18nextProvider>,
      { withUserPreferencesProvider: false, withThemeProvider: false },
    )

    expect(screen.getByText("该渠道未公布价格")).toBeVisible()
    expect(screen.getByText(/OpenCode 免费试用/)).toBeVisible()
    expect(
      screen.queryByText(/This channel publishes no price/),
    ).not.toBeInTheDocument()
  })
})
