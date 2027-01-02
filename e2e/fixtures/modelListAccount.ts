import type { BrowserContext, Page } from "@playwright/test"

import type { NewApiToken } from "~/services/apiService/newApiFamily/tokenTypes"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import {
  createStoredAccount,
  seedStoredAccounts,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"

export const MODEL_LIST_BASE_URL = "https://models.example.com"

export const PRICING_MODELS: ModelPricing[] = [
  {
    model_name: "gpt-4o-mini",
    model_description: "Fast everyday chat model",
    quota_type: 0,
    model_ratio: 1,
    model_price: 0,
    owner_by: "openai",
    completion_ratio: 1,
    enable_groups: ["default", "vip"],
    supported_endpoint_types: ["chat_completions"],
  },
  {
    model_name: "claude-3-5-sonnet",
    model_description: "Reasoning and writing model",
    quota_type: 0,
    model_ratio: 2,
    model_price: 0,
    owner_by: "anthropic",
    completion_ratio: 1,
    enable_groups: ["default"],
    supported_endpoint_types: ["chat_completions"],
  },
  {
    model_name: "gemini-1.5-flash",
    model_description: "Lightweight multimodal model",
    quota_type: 0,
    model_ratio: 0.5,
    model_price: 0,
    owner_by: "google",
    completion_ratio: 1,
    enable_groups: ["vip"],
    supported_endpoint_types: ["chat_completions"],
  },
]

export const waitForModelToast = (page: Page) =>
  page
    .getByText("Model data loaded successfully", { exact: true })
    .first()
    .waitFor({ state: "hidden" })

/** Seed one catalog and its matching account for catalog and favorite workflows. */
export async function seedModelListAccount(
  context: BrowserContext,
  pricingModels: ModelPricing[] = PRICING_MODELS,
  siteName = "Model Catalog Account",
  groups: Record<string, { desc: string; ratio: number }> = {
    default: { desc: "Default", ratio: 1 },
    vip: { desc: "VIP", ratio: 1.5 },
  },
  initialTokens: NewApiToken[] = [],
) {
  const serviceWorker = await getServiceWorker(context)

  await seedStoredAccounts(serviceWorker, [
    createStoredAccount({
      id: "model-list-account",
      site_name: siteName,
      site_url: MODEL_LIST_BASE_URL,
      account_info: {
        id: "51",
        username: "model-user",
        access_token: "model-token",
      },
    }),
  ])

  await stubNewApiSiteRoutes(context, {
    baseUrl: MODEL_LIST_BASE_URL,
    models: pricingModels.map((model) => model.model_name),
    pricingModels,
    groups,
    initialTokens,
  })
}
