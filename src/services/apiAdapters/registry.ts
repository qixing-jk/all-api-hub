import { SITE_TYPES, type ManagedSiteType } from "~/constants/siteType"
import {
  ACCOUNT_SITE_ADAPTER_FAMILIES,
  getAccountSiteDefinition,
  type AccountSiteBackendFamily,
  type AccountSiteType,
} from "~/services/accountSiteDefinitions"
import { AGENT_ROUTER_ORIGINS } from "~/services/accountSiteDefinitions/deployments"
import { claudeCodeHubManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/claudeCodeHub"
import { gptLoadManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/gptLoad"
import { magpieManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/magpie"
import { newApiManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/newApi"
import { octopusManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/octopus"
import { omniRouteManagedSiteCapabilities } from "~/services/apiAdapters/managedSites/omniroute"
import { agentRouterAccountLogin } from "~/services/apiAdapters/newApi/account/agentRouterAccountLogin"
import type { ManagedSiteRuntimeConfigValueForType } from "~/services/managedSites/configuration/runtimeConfig"

import { aihubmixCapabilities } from "./aihubmix"
import { aimlApiCapabilities } from "./aimlapi"
import { apioneCapabilities } from "./apione"
import { bananaRouterCapabilities } from "./bananarouter"
import type {
  AccountLoginCapability,
  AccountLoginTarget,
} from "./contracts/accountLogin"
import type { ManagedSiteCapabilities } from "./contracts/managedSiteCapabilities"
import type {
  SiteType,
  SiteTypeCapabilities,
} from "./contracts/siteTypeCapabilities"
import { cubenceCapabilities } from "./cubence"
import { dahlCapabilities } from "./dahl"
import { dayaCapabilities } from "./daya"
import { emRankCapabilities } from "./emrank"
import { foxCodeCapabilities } from "./foxcode"
import { freeModelCapabilities } from "./freemodel"
import { gptGodCapabilities } from "./gptgod"
import { grsaiCapabilities } from "./grsai"
import { createKimiOpenPlatformCapabilities } from "./kimiOpenPlatform"
import { krillCapabilities } from "./krill"
import { axonHubManagedSiteCapabilities } from "./managedSites/axonHub"
import { cliProxyApiCapabilities } from "./managedSites/cliProxyApi"
import { doneHubManagedSiteCapabilities } from "./managedSites/doneHub"
import { sub2ApiManagedSiteCapabilities } from "./managedSites/sub2api"
import { veloeraManagedSiteCapabilities } from "./managedSites/veloera"
import { midcodeCapabilities } from "./midcode"
import { nanoGptCapabilities } from "./nanogpt"
import { createNewApiCapabilities } from "./newApi"
import { nofxoneCapabilities } from "./nofxone"
import { novitaCapabilities } from "./novita"
import { openRouterCapabilities } from "./openrouter"
import { pmApiCapabilities } from "./pmapi"
import { pmplanCapabilities } from "./pmplan"
import { refableCapabilities } from "./refable"
import { relayForCapabilities } from "./relayfor"
import { requestyCapabilities } from "./requesty"
import { rightCodeCapabilities } from "./rightcode"
import { routerParkCapabilities } from "./routerpark"
import { sharedChatCapabilities } from "./sharedchat"
import { createShellApiCapabilities } from "./shellApi"
import { sub2ApiCapabilities } from "./sub2api"
import { teamRouterCapabilities } from "./teamorouter"
import { trustedRouterCapabilities } from "./trustedrouter"
import { vercelAiGatewayCapabilities } from "./vercelAiGateway"
import { voApiV2Capabilities } from "./voapiV2"
import { weiwanCapabilities } from "./weiwan"
import { workBuddyCapabilities } from "./workbuddy"
import { xiaoenCapabilities } from "./xiaoen"

const managedSitesBySiteType = {
  [SITE_TYPES.CLI_PROXY_API]: cliProxyApiCapabilities,
  [SITE_TYPES.NEW_API]: newApiManagedSiteCapabilities,
  [SITE_TYPES.VELOERA]: veloeraManagedSiteCapabilities,
  [SITE_TYPES.DONE_HUB]: doneHubManagedSiteCapabilities,
  [SITE_TYPES.OCTOPUS]: octopusManagedSiteCapabilities,
  [SITE_TYPES.AXON_HUB]: axonHubManagedSiteCapabilities,
  [SITE_TYPES.CLAUDE_CODE_HUB]: claudeCodeHubManagedSiteCapabilities,
  [SITE_TYPES.SUB2API]: sub2ApiManagedSiteCapabilities,
  [SITE_TYPES.OMNIROUTE]: omniRouteManagedSiteCapabilities,
  [SITE_TYPES.MAGPIE]: magpieManagedSiteCapabilities,
  [SITE_TYPES.GPT_LOAD]: gptLoadManagedSiteCapabilities,
} satisfies Record<ManagedSiteType, ManagedSiteCapabilities>

const withManagedSites = (
  capabilities: SiteTypeCapabilities,
): SiteTypeCapabilities => {
  const managedSites = isManagedSiteCapabilityType(capabilities.siteType)
    ? managedSitesBySiteType[capabilities.siteType]
    : undefined

  if (!managedSites) {
    return capabilities
  }

  return {
    ...capabilities,
    managedSites,
  }
}

const isManagedSiteCapabilityType = (
  siteType: SiteType,
): siteType is ManagedSiteType =>
  Object.hasOwn(managedSitesBySiteType, siteType)

/** Every backend family declares its capability factory, including unsupported sites. */
const accountCapabilityFactories = {
  [ACCOUNT_SITE_ADAPTER_FAMILIES.NewApiFamily]: (siteType) =>
    createNewApiCapabilities(siteType as AccountSiteType),
  [ACCOUNT_SITE_ADAPTER_FAMILIES.ShellApiFamily]: (siteType) =>
    createShellApiCapabilities(siteType as AccountSiteType),
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Sub2Api]: () => sub2ApiCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.VoApiV2]: () => voApiV2Capabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Aihubmix]: () => aihubmixCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.SharedChat]: () => sharedChatCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.FreeModel]: () => freeModelCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Dahl]: () => dahlCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.FoxCode]: () => foxCodeCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Xiaoen]: () => xiaoenCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Weiwan]: () => weiwanCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Krill]: () => krillCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Apione]: () => apioneCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Daya]: () => dayaCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Pmapi]: () => pmApiCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Pmplan]: () => pmplanCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Cubence]: () => cubenceCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RightCode]: () => rightCodeCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RelayFor]: () => relayForCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Refable]: () => refableCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Requesty]: () => requestyCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.OpenRouter]: () => openRouterCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.TrustedRouter]: () =>
    trustedRouterCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Novita]: () => novitaCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Bananarouter]: () => bananaRouterCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.TeamRouter]: () => teamRouterCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Midcode]: () => midcodeCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Nofxone]: () => nofxoneCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.WorkBuddy]: () => workBuddyCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.KimiOpenPlatform]: (siteType) =>
    createKimiOpenPlatformCapabilities(siteType as AccountSiteType),
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Grsai]: () => grsaiCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.GptGod]: () => gptGodCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Emrank]: () => emRankCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.RouterPark]: () => routerParkCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.VercelAiGateway]: () =>
    vercelAiGatewayCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.AiMlApi]: () => aimlApiCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.NanoGPT]: () => nanoGptCapabilities,
  [ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported]: (siteType) => ({ siteType }),
} satisfies Record<
  AccountSiteBackendFamily,
  (siteType: SiteType) => SiteTypeCapabilities
>

/** Returns account capabilities through the family registration, then attaches managed support. */
export function getSiteTypeCapabilities(
  siteType: SiteType,
): SiteTypeCapabilities {
  const adapterFamily =
    getAccountSiteDefinition(siteType)?.adapterFamily ??
    ACCOUNT_SITE_ADAPTER_FAMILIES.Unsupported
  return withManagedSites(accountCapabilityFactories[adapterFamily](siteType))
}

/** Resolves a deployment override before the optional site-type login capability. */
export function getAccountLoginCapability(
  account: AccountLoginTarget,
): AccountLoginCapability | undefined {
  let hostname: string
  try {
    hostname = new URL(account.site_url).hostname
  } catch {
    return undefined
  }
  // Reserve the deployment even for an invalid scheme/port so it cannot fall
  // through to a generic New API protocol with different session semantics.
  const capability = AGENT_ROUTER_ORIGINS.some(
    (origin) => new URL(origin).hostname === hostname,
  )
    ? agentRouterAccountLogin
    : account.site_type
      ? getSiteTypeCapabilities(account.site_type).account?.login
      : undefined
  return capability?.supports(account) ? capability : undefined
}

/** Returns the registered managed-site capabilities without remapping their interfaces. */
export function getManagedSiteCapabilities<TSiteType extends ManagedSiteType>(
  siteType: TSiteType,
): ManagedSiteCapabilities<
  ManagedSiteRuntimeConfigValueForType<TSiteType>,
  TSiteType
> {
  const capabilities = managedSitesBySiteType[siteType]
  if (!capabilities) {
    throw new Error(
      `managedSites capabilities are not implemented for ${siteType}`,
    )
  }
  return capabilities as ManagedSiteCapabilities<
    ManagedSiteRuntimeConfigValueForType<TSiteType>,
    TSiteType
  >
}
