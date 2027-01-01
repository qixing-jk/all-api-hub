import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "../../e2e/utils/commonUserFlows"
import { getServiceWorker } from "../../e2e/utils/extensionState"
import { SITE_TYPES } from "../../src/constants/siteType"

/** Seed only synthetic sources and a local intercepted target for the manual import entry. */
export async function seedPreview({
  context,
  page,
  n,
  sites,
  preferences = {},
}) {
  const gateway = "https://gateway.example.invalid",
    worker = await getServiceWorker(context)
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await seedUserPreferences(worker, {
    ...preferences,
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    managedSiteType: SITE_TYPES.NEW_API,
    newApi: { baseUrl: gateway, userId: "1", adminToken: "synthetic" },
  })
  const accounts = Array.from({ length: sites }, (_, i) =>
    createStoredAccount({
      id: "site-" + i,
      site_url: "https://source-" + i + ".example.invalid",
      site_name: "Source " + i,
      account_info: { id: "1", username: "fixture", access_token: "fixture" },
    }),
  )
  await seedStoredAccounts(worker, accounts)
  const tokens = Array.from({ length: n }, (_, i) =>
    createStubApiToken({
      id: i + 1,
      name: "Synthetic " + i,
      key: "sk-fixture-token-" + String(i).padStart(8, "0"),
    }),
  )
  for (const [i, a] of accounts.entries())
    await stubNewApiSiteRoutes(context, {
      baseUrl: a.site_url,
      initialTokens: tokens.filter((_, j) => j % sites === i),
    })
  return { gateway, tokens, accounts }
}
