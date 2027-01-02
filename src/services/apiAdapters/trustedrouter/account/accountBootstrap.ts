import { DEFAULT_USD_TO_CNY_RATE } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { TRUSTED_ROUTER_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { resolveStaticAccountRoutePath } from "~/services/apiAdapters/accountRoutes"
import type { AccountBootstrapCapability } from "~/services/apiAdapters/contracts/accountBootstrap"
import { fetchTrustedRouterWorkspace } from "~/services/apiService/trustedrouter"

export const trustedRouterAccountBootstrap: AccountBootstrapCapability = {
  fetchUserInfo: async (request) => {
    const workspace = await fetchTrustedRouterWorkspace(request)
    return {
      username: workspace.name,
      id: workspace.id,
      access_token: request.auth?.accessToken ?? "",
    }
  },
  getOrCreateAccessToken: async (request) => {
    // Management keys are created in the console, so this only verifies the
    // key the user pasted.
    const workspace = await fetchTrustedRouterWorkspace(request)
    return {
      username: workspace.name,
      access_token: request.auth?.accessToken ?? "",
    }
  },
  loadBootstrapFacts: async () => ({
    displayName: TRUSTED_ROUTER_DISPLAY_NAME,
    checkInSupported: false,
    defaultExchangeRate: DEFAULT_USD_TO_CNY_RATE,
  }),
  fetchCheckInSupport: async () => false,
  resolveRoutePath: async (target, route) =>
    resolveStaticAccountRoutePath(
      { ...target, siteType: SITE_TYPES.TRUSTED_ROUTER },
      route,
    ),
}
