import { act, renderHook } from "@testing-library/react"
import { expect, it } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountSource,
  createAllAccountsSource,
} from "~/features/ModelList/catalog/modelManagementSources"
import { useModelListVerificationWorkflow } from "~/features/ModelList/verification/useModelListVerificationWorkflow"
import { buildApioneCatalog } from "~/services/apiAdapters/apione/modelCatalog"
import { parseSquare } from "~/services/apiService/apione/catalog"
import { buildModelListAccountFixture } from "~~/tests/test-utils/modelListSource"

const account = buildModelListAccountFixture(SITE_TYPES.APIONE)
const source = createAccountSource(account)
const pricing = buildApioneCatalog(
  parseSquare({
    items: [{ id: "deepseek-v4-flash" }, { id: "MiniMax-H3", family: "video" }],
  }),
)

it("keeps hidden APIONE models available for API checks and key recovery", () => {
  const { result } = renderHook(() =>
    useModelListVerificationWorkflow({
      selectedSource: source,
      sourceCapabilities: {
        ...source.capabilities,
        supportsCurrencyPricing: source.capabilities.supportsCurrencyPricing,
      },
      displayedModels: [],
      pricingContexts: [],
      pricingData: pricing,
    }),
  )
  act(() => result.current.handleVerifyModel(source, "deepseek-v4-flash"))
  expect(result.current.modelCatalog).toEqual(pricing.data)
  act(() => result.current.handleManageVerifyModelKey())
  expect(result.current.modelCatalog).toBeUndefined()
  act(() => result.current.handleCloseModelKeyDialog())
  expect(result.current.modelCatalog).toEqual(pricing.data)
})

it("uses only the CLI row's own APIONE catalog in the all-account view", () => {
  const selectedSource = createAllAccountsSource()
  const other = {
    account: { ...account, id: "other" },
    pricing: buildApioneCatalog(parseSquare({ items: [{ id: "other-only" }] })),
  }
  const { result, rerender } = renderHook(
    (includeAccount) =>
      useModelListVerificationWorkflow({
        selectedSource,
        sourceCapabilities: {
          ...selectedSource.capabilities,
          supportsCurrencyPricing:
            selectedSource.capabilities.supportsCurrencyPricing,
        },
        displayedModels: [],
        pricingContexts: includeAccount
          ? [other, { account, pricing }]
          : [other],
        pricingData: null,
      }),
    { initialProps: true },
  )
  act(() => result.current.handleVerifyCliSupport(source, "deepseek-v4-flash"))
  expect(result.current.modelCatalog).toEqual(pricing.data)
  rerender(false)
  expect(result.current.modelCatalog).toEqual([])
})
