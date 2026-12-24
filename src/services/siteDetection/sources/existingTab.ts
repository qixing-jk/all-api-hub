import { AUTO_DETECT_STRATEGIES } from "~/constants/autoDetect"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  getAccountBrowserSessionTabs,
  readAccountBrowserSessionFromExistingTabs,
} from "~/services/accountBrowserSession"

import type {
  AutoDetectResult,
  ExistingTabAutoDetectRequest,
} from "../autoDetectContracts"
import { getAccountSiteType } from "../detectSiteType"
import {
  combineUserDataAndSiteType,
  createAutoDetectContext,
  normalizeSiteTypeHint,
  userDataFromBrowserSession,
  withAutoDetectContext,
} from "./resultAssembly"

/** Reads a reusable session without opening a temporary page for site detection. */
export async function autoDetectFromExistingTab(
  request: ExistingTabAutoDetectRequest,
): Promise<AutoDetectResult | null> {
  const {
    url,
    isCurrent,
    browserContext,
    protectionBypassExecution,
    diagnostics,
  } = request
  const candidateTabs = await getAccountBrowserSessionTabs(
    url,
    browserContext,
    diagnostics,
  )
  if (!candidateTabs.length || isCurrent?.() === false) return null

  let siteType: AccountSiteType
  let hasNewApiFallback = false
  // An authorized title probe opens a temporary page, so keep reusable-tab
  // detection direct unless the site's protection prevents classification.
  try {
    siteType = await getAccountSiteType(
      url,
      undefined,
      isCurrent,
      protectionBypassExecution
        ? {
            deferNewApi: () => {
              hasNewApiFallback = true
            },
          }
        : undefined,
    )
  } catch (error) {
    if (!protectionBypassExecution) throw error
    siteType = SITE_TYPES.UNKNOWN
  }
  if (isCurrent?.() === false) return null
  if (siteType === SITE_TYPES.UNKNOWN && protectionBypassExecution) {
    try {
      siteType = await getAccountSiteType(
        url,
        protectionBypassExecution,
        isCurrent,
        { priorNewApiSignature: hasNewApiFallback },
      )
    } catch (error) {
      if (!hasNewApiFallback) throw error
      siteType = SITE_TYPES.NEW_API
    }
    if (isCurrent?.() === false) return null
  }

  const session = siteType
    ? await readAccountBrowserSessionFromExistingTabs({
        baseUrl: url,
        siteType,
        browserContext,
        candidateTabs,
        isCurrent,
        protectionBypassExecution,
        diagnostics,
      })
    : null
  if (!session || isCurrent?.() === false) return null

  const sessionSiteType = normalizeSiteTypeHint(session.siteTypeHint)
  const result = await combineUserDataAndSiteType(
    {
      ...userDataFromBrowserSession(session),
      siteTypeHint:
        sessionSiteType && sessionSiteType !== SITE_TYPES.UNKNOWN
          ? sessionSiteType
          : siteType !== SITE_TYPES.UNKNOWN
            ? siteType
            : undefined,
    },
    request,
  )
  if (
    !result.success ||
    !result.data ||
    result.data.siteType === SITE_TYPES.UNKNOWN
  ) {
    return null
  }
  return withAutoDetectContext(
    result,
    createAutoDetectContext({
      strategy: AUTO_DETECT_STRATEGIES.ExistingTab,
      siteType: result.data.siteType,
      fetchContext: session.fetchContext,
    }),
  )
}
