import { defineCurrentCookieRefresh } from "~/services/accountCredentialRecovery/savedRead"
import type { AccountRefreshCapability } from "~/services/apiAdapters/contracts/accountRefresh"
import {
  fetchAccountData,
  fetchUserInfo,
} from "~/services/apiService/sharedchat"

export const sharedChatAccountRefresh: AccountRefreshCapability = {
  refreshAccount: defineCurrentCookieRefresh({
    identity: fetchUserInfo,
    readBalance: (request) => fetchAccountData(request),
  }),
}
