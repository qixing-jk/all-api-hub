import {
  getAccountSiteCompatUserIdHeaderRules as getAccountSiteCompatUserIdHeaderRuleMetadata,
  getAccountSiteDomainRuleMetadata,
  getAccountSiteTitleRuleMetadata,
} from "~/services/accountSiteOnboarding/metadata"
import { aihubmixBrowserIdentity } from "~/services/apiAdapters/aihubmix/account/browserIdentity"
import { aimlApiAccountDetectionPrivacy } from "~/services/apiAdapters/aimlapi/accountDetection"
import { bananaRouterBrowserIdentity } from "~/services/apiAdapters/bananarouter/browserIdentity"
import type {
  AccountBrowserIdentityCapability,
  AccountBrowserIdentityContext,
} from "~/services/apiAdapters/contracts/accountBrowserIdentity"
import { cubenceBrowserIdentity } from "~/services/apiAdapters/cubence/browserIdentity"
import { dahlBrowserIdentity } from "~/services/apiAdapters/dahl/browserIdentity"
import { dayaBrowserIdentity } from "~/services/apiAdapters/daya/browserIdentity"
import { emRankBrowserIdentity } from "~/services/apiAdapters/emrank/browserIdentity"
import { foxCodeBrowserIdentity } from "~/services/apiAdapters/foxcode/browserIdentity"
import { freeModelBrowserIdentity } from "~/services/apiAdapters/freemodel/browserIdentity"
import { gptGodBrowserIdentity } from "~/services/apiAdapters/gptgod/browserIdentity"
import { kimiOpenPlatformBrowserIdentity } from "~/services/apiAdapters/kimiOpenPlatform/browserIdentity"
import { krillBrowserIdentity } from "~/services/apiAdapters/krill/browserIdentity"
import { midcodeBrowserIdentity } from "~/services/apiAdapters/midcode/browserIdentity"
import { nanoGptBrowserIdentity } from "~/services/apiAdapters/nanogpt/browserIdentity"
import { newApiBrowserIdentity } from "~/services/apiAdapters/newApi/account/browserIdentity"
import { nofxoneBrowserIdentity } from "~/services/apiAdapters/nofxone/browserIdentity"
import { novitaAccountDetectionPrivacy } from "~/services/apiAdapters/novita/accountDetection"
import { openRouterAccountDetectionPrivacy } from "~/services/apiAdapters/openrouter/account/accountDetection"
import { openRouterBrowserIdentity } from "~/services/apiAdapters/openrouter/account/browserIdentity"
import { pmApiBrowserIdentity } from "~/services/apiAdapters/pmapi/browserIdentity"
import { pmplanBrowserIdentity } from "~/services/apiAdapters/pmplan/browserIdentity"
import { refableBrowserIdentity } from "~/services/apiAdapters/refable/browserIdentity"
import { relayForBrowserIdentity } from "~/services/apiAdapters/relayfor/browserIdentity"
import { rightCodeBrowserIdentity } from "~/services/apiAdapters/rightcode/account/browserIdentity"
import { routerParkBrowserIdentity } from "~/services/apiAdapters/routerpark/browserIdentity"
import { sharedChatBrowserIdentity } from "~/services/apiAdapters/sharedchat/browserIdentity"
import { sub2ApiBrowserIdentity } from "~/services/apiAdapters/sub2api/auth/browserIdentity"
import { teamRouterBrowserIdentity } from "~/services/apiAdapters/teamorouter/browserIdentity"
import {
  vercelAccountDetectionPrivacy,
  vercelBrowserIdentity,
} from "~/services/apiAdapters/vercelAiGateway/browserIdentity"
import { voApiV2BrowserIdentity } from "~/services/apiAdapters/voapiV2/browserIdentity"
import { weiwanBrowserIdentity } from "~/services/apiAdapters/weiwan/browserIdentity"
import { workBuddyBrowserIdentity } from "~/services/apiAdapters/workbuddy/browserIdentity"
import { xiaoenBrowserIdentity } from "~/services/apiAdapters/xiaoen/browserIdentity"

import { aimlApiContentSessionExtractor } from "./contentSession/aimlapi"
import { apiyiContentSessionExtractor } from "./contentSession/apiyi"
import { bananaRouterContentSessionExtractor } from "./contentSession/bananarouter"
import { compatibleUserContentSessionExtractor } from "./contentSession/compatibleUser"
import { cubenceContentSessionExtractor } from "./contentSession/cubence"
import { dahlContentSessionExtractor } from "./contentSession/dahl"
import { dayaContentSessionExtractor } from "./contentSession/daya"
import { emRankContentSessionExtractor } from "./contentSession/emrank"
import { foxCodeContentSessionExtractor } from "./contentSession/foxcode"
import { freeModelContentSessionExtractor } from "./contentSession/freemodel"
import { gptGodContentSessionExtractor } from "./contentSession/gptgod"
import { grsaiContentSessionExtractor } from "./contentSession/grsai"
import { kimiOpenPlatformContentSessionExtractor } from "./contentSession/kimiOpenPlatform"
import { krillContentSessionExtractor } from "./contentSession/krill"
import { midcodeContentSessionExtractor } from "./contentSession/midcode"
import { nanoGptContentSessionExtractor } from "./contentSession/nanogpt"
import { newApiAuthBundleContentSessionExtractor } from "./contentSession/newApiAuthBundle"
import { novitaContentSessionExtractor } from "./contentSession/novita"
import { pmApiContentSessionExtractor } from "./contentSession/pmapi"
import { pmplanContentSessionExtractor } from "./contentSession/pmplan"
import { refableContentSessionExtractor } from "./contentSession/refable"
import { relayForContentSessionExtractor } from "./contentSession/relayfor"
import { rightCodeContentSessionExtractor } from "./contentSession/rightcode"
import { routerParkContentSessionExtractor } from "./contentSession/routerpark"
import { sharedChatContentSessionExtractor } from "./contentSession/sharedchat"
import { sub2ApiContentSessionExtractor } from "./contentSession/sub2api"
import { teamRouterContentSessionExtractor } from "./contentSession/teamorouter"
import { vApiContentSessionExtractor } from "./contentSession/vApi"
import { vercelContentSessionExtractor } from "./contentSession/vercel"
import { voApiV2ContentSessionExtractor } from "./contentSession/voapiV2"
import { weiwanContentSessionExtractor } from "./contentSession/weiwan"
import { xiaoenContentSessionExtractor } from "./contentSession/xiaoen"
import type {
  AccountDetectionPrivacyPolicy,
  ContentSessionExtractor,
} from "./contracts"

// Browser-context capabilities share one registration with session extraction.
// Passive identity checks never invoke extractors, which may refresh credentials.
const siteBrowserAdapters: readonly {
  sessionExtractor?: ContentSessionExtractor
  identity?: AccountBrowserIdentityCapability
  detectionPrivacy?: AccountDetectionPrivacyPolicy
}[] = [
  {
    sessionExtractor: pmplanContentSessionExtractor,
    identity: pmplanBrowserIdentity,
  },
  {
    sessionExtractor: krillContentSessionExtractor,
    identity: krillBrowserIdentity,
  },
  {
    sessionExtractor: dayaContentSessionExtractor,
    identity: dayaBrowserIdentity,
  },
  {
    sessionExtractor: pmApiContentSessionExtractor,
    identity: pmApiBrowserIdentity,
  },
  {
    sessionExtractor: bananaRouterContentSessionExtractor,
    identity: bananaRouterBrowserIdentity,
  },
  {
    sessionExtractor: refableContentSessionExtractor,
    identity: refableBrowserIdentity,
  },
  {
    sessionExtractor: xiaoenContentSessionExtractor,
    identity: xiaoenBrowserIdentity,
  },
  {
    sessionExtractor: weiwanContentSessionExtractor,
    identity: weiwanBrowserIdentity,
  },
  {
    sessionExtractor: foxCodeContentSessionExtractor,
    identity: foxCodeBrowserIdentity,
  },
  {
    sessionExtractor: cubenceContentSessionExtractor,
    identity: cubenceBrowserIdentity,
  },
  {
    sessionExtractor: freeModelContentSessionExtractor,
    identity: freeModelBrowserIdentity,
  },
  {
    sessionExtractor: dahlContentSessionExtractor,
    identity: dahlBrowserIdentity,
  },
  {
    sessionExtractor: emRankContentSessionExtractor,
    identity: emRankBrowserIdentity,
  },
  {
    sessionExtractor: sub2ApiContentSessionExtractor,
    identity: sub2ApiBrowserIdentity,
  },
  {
    sessionExtractor: sharedChatContentSessionExtractor,
    identity: sharedChatBrowserIdentity,
  },
  {
    sessionExtractor: voApiV2ContentSessionExtractor,
    identity: voApiV2BrowserIdentity,
  },
  {
    sessionExtractor: kimiOpenPlatformContentSessionExtractor,
    identity: kimiOpenPlatformBrowserIdentity,
  },
  {
    sessionExtractor: rightCodeContentSessionExtractor,
    identity: rightCodeBrowserIdentity,
  },
  {
    sessionExtractor: relayForContentSessionExtractor,
    identity: relayForBrowserIdentity,
  },
  {
    sessionExtractor: routerParkContentSessionExtractor,
    identity: routerParkBrowserIdentity,
  },
  {
    sessionExtractor: grsaiContentSessionExtractor,
  },
  {
    sessionExtractor: gptGodContentSessionExtractor,
    identity: gptGodBrowserIdentity,
  },
  {
    sessionExtractor: vercelContentSessionExtractor,
    identity: vercelBrowserIdentity,
    detectionPrivacy: vercelAccountDetectionPrivacy,
  },
  {
    sessionExtractor: nanoGptContentSessionExtractor,
    identity: nanoGptBrowserIdentity,
  },
  { sessionExtractor: vApiContentSessionExtractor },
  { sessionExtractor: apiyiContentSessionExtractor },
  { sessionExtractor: newApiAuthBundleContentSessionExtractor },
  { identity: aihubmixBrowserIdentity },
  {
    identity: openRouterBrowserIdentity,
    detectionPrivacy: openRouterAccountDetectionPrivacy,
  },
  {
    sessionExtractor: novitaContentSessionExtractor,
    detectionPrivacy: novitaAccountDetectionPrivacy,
  },
  {
    sessionExtractor: aimlApiContentSessionExtractor,
    detectionPrivacy: aimlApiAccountDetectionPrivacy,
  },
  {
    sessionExtractor: teamRouterContentSessionExtractor,
    identity: teamRouterBrowserIdentity,
  },
  {
    sessionExtractor: midcodeContentSessionExtractor,
    identity: midcodeBrowserIdentity,
  },
  { identity: nofxoneBrowserIdentity },
  { identity: workBuddyBrowserIdentity },
  {
    sessionExtractor: compatibleUserContentSessionExtractor,
    identity: newApiBrowserIdentity,
  },
]

/**
 * Returns domain-detection rules for account site onboarding.
 */
export function getAccountSiteDomainRules() {
  return getAccountSiteDomainRuleMetadata()
}

/**
 * Returns title-detection rules for account site onboarding.
 */
export function getAccountSiteTitleRules() {
  return getAccountSiteTitleRuleMetadata()
}

/**
 * Returns compat user-id header detection rules for account site onboarding.
 */
export function getAccountSiteCompatUserIdHeaderRules() {
  return getAccountSiteCompatUserIdHeaderRuleMetadata()
}

/**
 * Returns content-session extractors in account onboarding priority order.
 */
export function getContentSessionExtractors(): readonly ContentSessionExtractor[] {
  return siteBrowserAdapters.flatMap(({ sessionExtractor }) =>
    sessionExtractor ? [sessionExtractor] : [],
  )
}

/** Selects an implemented passive capability without executing an onboarding flow. */
export function getAccountBrowserIdentityCapability(
  context: AccountBrowserIdentityContext,
) {
  return siteBrowserAdapters.find(({ identity }) =>
    identity?.canObserve(context),
  )?.identity
}

/** Resolves disclosure policy from the requested URL, never a detected site hint. */
export function getAccountDetectionPrivacyPolicy(url: string) {
  return siteBrowserAdapters.find(({ detectionPrivacy }) =>
    detectionPrivacy?.matchesUrl(url),
  )?.detectionPrivacy
}
