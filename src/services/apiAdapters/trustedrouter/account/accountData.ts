import type { AccountDataCapability } from "~/services/apiAdapters/contracts/accountData"
import { fetchAccountData } from "~/services/apiService/trustedrouter"

export const trustedRouterAccountData: AccountDataCapability = {
  fetchData: (request) => fetchAccountData(request),
}
