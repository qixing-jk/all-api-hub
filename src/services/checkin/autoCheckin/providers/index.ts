import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { agentRouterProvider } from "~/services/checkin/autoCheckin/providers/agentrouter"
import { newApiProvider } from "~/services/checkin/autoCheckin/providers/newApi"
import { sub2apiProProvider } from "~/services/checkin/autoCheckin/providers/sub2apiPro"
import { voApiV2Provider } from "~/services/checkin/autoCheckin/providers/voapiV2"
import type { CheckInMethodId } from "~/types/checkIn"

import { a6ApiProvider } from "./a6Api"
import { aiRouterProvider } from "./aiRouter"
import { anyrouterProvider } from "./anyrouter"
import { apiKeyCasaProvider } from "./apiKeyCasa"
import { baiApiProvider } from "./baiApi"
import { bizDecipherProvider } from "./bizdecipher"
import { chatflowsProvider } from "./chatflows"
import { clawhudProvider } from "./clawhud"
import type { AutoCheckinProvider } from "./contracts"
import { daiguaProvider } from "./daigua"
import { dayaProvider } from "./daya"
import { denxioProvider } from "./denxio"
import { emRankProvider } from "./emrank"
import { freeApiProvider } from "./freeApi"
import { freeggProvider } from "./freegg"
import { geniusProgrammerProvider } from "./geniusProgrammer"
import { gogogoProvider } from "./gogogo"
import { gptGodProvider } from "./gptgod"
import { gugugaProvider } from "./guguga"
import { hanhegufeiProvider } from "./hanhegufei"
import { hiyoProvider } from "./hiyo"
import { hqbProvider } from "./hqb"
import { hubwayProvider } from "./hubway"
import { huihuiProvider } from "./huihui"
import { infistarProvider } from "./infistar"
import { jarvisAiProvider } from "./jarvisAi"
import { kakouAiProvider } from "./kakouAi"
import { linxiProvider } from "./linxiCheckIn"
import { loxoProvider } from "./loxo"
import { lunaAiProvider } from "./lunaAi"
import { nbapiProvider } from "./nbapi"
import { nexavlinksProvider } from "./nexavlinks"
import { omniAiProvider } from "./omniAi"
import { openMindsProvider } from "./openMinds"
import { pmApiProvider } from "./pmapi"
import { pmplanProvider } from "./pmplan"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  createAutoCheckinMethodRegistry,
  isCheckInMethodId,
} from "./registry"
import { relayForProvider } from "./relayfor"
import { routerParkProvider } from "./routerpark"
import { sidruneProvider } from "./sidrune"
import { suixiangProvider } from "./suixiang"
import { tokenFutureProvider } from "./tokenFuture"
import { toolcodeProvider } from "./toolcode"
import { vcProvider } from "./vc"
import { veloeraProvider } from "./veloera"
import { weiwanProvider } from "./weiwan"
import { wongGongyiProvider } from "./wong"
import { workBuddyProvider } from "./workbuddy"
import { wuxiankenengProvider } from "./wuxiankeneng"
import { xiaobaiCodeProvider } from "./xiaobaiCode"
import { xiaoenProvider } from "./xiaoen"
import { xingchiProvider } from "./xingchi"
import { xingyaProvider } from "./xingya"
import { xishuApiProvider } from "./xishuApi"
import { xmiaomProvider } from "./xmiaom"
import { yboProvider } from "./ybo"
import { zdxjlProvider } from "./zdxjl"

const PROVIDER_BY_METHOD_ID = {
  [AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn]: infistarProvider,
  [AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn]: pmplanProvider,
  [AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn]: loxoProvider,
  [AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn]: jarvisAiProvider,
  [AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn]: sidruneProvider,
  [AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn]: xiaoenProvider,
  [AUTO_CHECKIN_METHOD_IDS.WeiwanDailyCheckIn]: weiwanProvider,
  [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: agentRouterProvider,
  [AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance]: freeggProvider,
  [AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn]: anyrouterProvider,
  [AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn]: veloeraProvider,
  [AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn]: wongGongyiProvider,
  [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]: newApiProvider,
  [AUTO_CHECKIN_METHOD_IDS.VoApiV2DailyCheckIn]: voApiV2Provider,
  [AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn]: sub2apiProProvider,
  [AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn]: linxiProvider,
  [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn]: gogogoProvider,
  [AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn]:
    geniusProgrammerProvider,
  [AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn]: denxioProvider,
  [AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn]: xiaobaiCodeProvider,
  [AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn]: nbapiProvider,
  [AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn]: wuxiankenengProvider,
  [AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn]: aiRouterProvider,
  [AUTO_CHECKIN_METHOD_IDS.ToolcodeDailyCheckIn]: toolcodeProvider,
  [AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn]: hiyoProvider,
  [AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn]: yboProvider,
  [AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn]: bizDecipherProvider,
  [AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn]: clawhudProvider,
  [AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn]: huihuiProvider,
  [AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn]: daiguaProvider,
  [AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn]: freeApiProvider,
  [AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn]: xingchiProvider,
  [AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn]: vcProvider,
  [AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn]: hanhegufeiProvider,
  [AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn]: tokenFutureProvider,
  [AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn]: nexavlinksProvider,
  [AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn]: chatflowsProvider,
  [AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn]: omniAiProvider,
  [AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn]: hqbProvider,
  [AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn]: workBuddyProvider,
  [AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn]: emRankProvider,
  [AUTO_CHECKIN_METHOD_IDS.RelayForDailyCheckIn]: relayForProvider,
  [AUTO_CHECKIN_METHOD_IDS.DayaDailyCheckIn]: dayaProvider,
  [AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn]: pmApiProvider,
  [AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn]: gugugaProvider,
  [AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn]: openMindsProvider,
  [AUTO_CHECKIN_METHOD_IDS.BaiApiDailyCheckIn]: baiApiProvider,
  [AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn]: zdxjlProvider,
  [AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn]: xishuApiProvider,
  [AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn]: apiKeyCasaProvider,
  [AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn]: hubwayProvider,
  [AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn]: xingyaProvider,
  [AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn]: xmiaomProvider,
  [AUTO_CHECKIN_METHOD_IDS.GptGodDailyCheckIn]: gptGodProvider,
  [AUTO_CHECKIN_METHOD_IDS.RouterParkDailyCheckIn]: routerParkProvider,
  [AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn]: kakouAiProvider,
  [AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn]: suixiangProvider,
  [AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn]: lunaAiProvider,
  [AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn]: a6ApiProvider,
} as const satisfies Record<CheckInMethodId, AutoCheckinProvider>

export const autoCheckinMethodRegistry = createAutoCheckinMethodRegistry(
  Object.values(AUTO_CHECKIN_METHOD_DEFINITIONS).map((definition) => ({
    id: definition.id,
    siteTypes: definition.siteTypes,
    ...("discoveryOrigins" in definition
      ? { discoveryOrigins: definition.discoveryOrigins }
      : {}),
    ...("origins" in definition ? { origins: definition.origins } : {}),
    ...("excludedOrigins" in definition
      ? { excludedOrigins: definition.excludedOrigins }
      : {}),
    provider: PROVIDER_BY_METHOD_ID[definition.id],
    compatibilityRegistration: definition.newAccountCompatibility,
  })),
)

/** Returns whether a method exposes a provider-owned read-only detection probe. */
export function supportsCheckInReadOnlyDetection(
  methodId: string | undefined,
): boolean {
  const registration = isCheckInMethodId(methodId)
    ? autoCheckinMethodRegistry.resolveById(methodId)
    : null
  return Boolean(
    registration?.provider.detect || registration?.provider.getStatus,
  )
}
