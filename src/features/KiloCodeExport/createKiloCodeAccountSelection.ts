import {
  getAccountRuntimeKeyExportId,
  type AccountRuntimeKey,
} from "~/services/accounts/keys/accountRuntimeKeys"
import { createAccountRuntimeKeyExportSource } from "~/services/accounts/utils/credentialExport"
import { buildCredentialExportDisplayName } from "~/services/integrations/credentialExport"
import type { DisplaySiteData } from "~/types"

import type { KiloCodeAccountExportSelection } from "./kiloCodeAccountExport"
import {
  getSiteDisplayName,
  getTokenLabel,
  getTokenSelectionKey,
} from "./presentation"

/** Preserve the account's key identity, endpoint overrides and secret resolution policy. */
export function createKiloCodeAccountSelection(
  site: DisplaySiteData,
  token: AccountRuntimeKey,
  fallbackLabel: string,
): KiloCodeAccountExportSelection {
  const siteId = site.id
  const tokenId = getAccountRuntimeKeyExportId(token)
  const selectionId = getTokenSelectionKey(siteId, tokenId)
  const tokenName = getTokenLabel(token, fallbackLabel)
  const siteName = getSiteDisplayName(site)
  const credential = createAccountRuntimeKeyExportSource(site, token, {
    preferCurrentSecret: true,
  })

  return {
    selectionId,
    credential,
    sourceSnapshots: [site, token],
    providerName: buildCredentialExportDisplayName({
      providerName: siteName,
      credentialName: tokenName,
    }),
    runtimeKey: {
      accountId: siteId,
      siteName,
      baseUrl: credential.baseUrl,
      tokenId,
      tokenName,
      tokenKey: token.secret,
    },
  }
}
