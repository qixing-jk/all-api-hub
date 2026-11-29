import { http, HttpResponse } from "msw"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"

import {
  ModelPresentationDetails,
  ModelPresentationSummary,
} from "~/features/ModelList/presentation/ModelItem/ModelPresentationFacts"
import enModelList from "~/locales/en/modelList.json"
import zhModelList from "~/locales/zh-CN/modelList.json"
import { midcodeProviderModelCatalog } from "~/services/apiAdapters/midcode/modelCatalog"
import { MODEL_DISPLAY_FACT_TYPES } from "~/services/models/modelDisplayFacts"
import { server } from "~~/tests/msw/server"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"
import { render, screen } from "~~/tests/test-utils/render"

describe("MidCode model price presentation", () => {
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
