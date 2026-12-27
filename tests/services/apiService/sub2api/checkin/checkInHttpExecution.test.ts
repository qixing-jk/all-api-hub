import { once } from "node:events"
import { createServer } from "node:http"
import { http, passthrough } from "msw"
import { afterEach, describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_DISCOVERY_DECISION_OUTCOMES,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
  CHECK_IN_METHOD_EXECUTION_RESULT_KINDS as resultKinds,
  CHECK_IN_EXECUTION_SKIP_REASONS as skipReasons,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import { getSiteCheckInDisplayState } from "~/features/AccountManagement/checkInStatus"
import { accountSub2ApiAuthSession } from "~/services/accounts/accountSiteProfile/sub2apiAuthSession"
import { accountCheckInState } from "~/services/accounts/accountStorage/accountCheckInState"
import { accountConfigStore } from "~/services/accounts/accountStorage/accountConfigStore"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { CURRENT_CONFIG_VERSION } from "~/services/accounts/migrations/accountDataMigration"
import { SUB2API_AUTH_PERSISTENCE_STATUSES } from "~/services/apiService/sub2api/auth/authSession"
import * as browserAuth from "~/services/apiService/sub2api/auth/browserAuth"
import { getChatflowsCheckInPeriodBounds } from "~/services/apiService/sub2api/checkin/chatflowsCheckInProtocol"
import * as limiter from "~/services/apiTransport/siteRequestLimiter"
import { buildAutoCheckinAccountSnapshot } from "~/services/checkin/autoCheckin/accountSnapshot"
import { resolveNewAccountAutomaticExecutionEnabled } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { discoverCheckInMethods } from "~/services/checkin/autoCheckin/discovery/discovery"
import { inspectAccountCheckIn } from "~/services/checkin/autoCheckin/discovery/inspection"
import { executeAccountCheckin } from "~/services/checkin/autoCheckin/execution/accountExecution"
import { canAutomaticallyRetryCheckinResult } from "~/services/checkin/autoCheckin/execution/resultPolicy"
import { verifyAccountStatus } from "~/services/checkin/autoCheckin/execution/runAccountActions"
import { executeSelectedCheckIn } from "~/services/checkin/autoCheckin/methods"
import { gogogoProvider } from "~/services/checkin/autoCheckin/providers/gogogo"
import { gugugaProvider } from "~/services/checkin/autoCheckin/providers/guguga"
import {
  AUTO_CHECKIN_METHOD_DEFINITIONS,
  isCheckInMethodId,
} from "~/services/checkin/autoCheckin/providers/registry"
import { toSub2ApiCheckInStatus } from "~/services/checkin/autoCheckin/providers/sub2apiShared"
import { wuxiankenengProvider } from "~/services/checkin/autoCheckin/providers/wuxiankeneng"
import { xishuApiProvider } from "~/services/checkin/autoCheckin/providers/xishuApi"
import { refreshSelectedStatus } from "~/services/checkin/autoCheckin/scheduling/refresh"
import { autoCheckinStorage } from "~/services/checkin/autoCheckin/storage"
import { PROTECTION_BYPASS_USER_COMMANDS } from "~/services/protectionBypass/contracts"
import type { SiteAccount } from "~/types"
import type { CheckInMethodId } from "~/types/checkIn"
import { TEMP_WINDOW_REQUEST_SOURCES } from "~/types/tempWindowFetch"
import {
  formatLocalDayKey,
  getDayKeyFromUnixSeconds,
} from "~/utils/core/dayKey"
import { server as interception } from "~~/tests/msw/server"
import { userCommandExecution } from "~~/tests/services/protectionBypass/fixtures"
import { buildCheckInConfig } from "~~/tests/test-utils/checkIn"
import { installCheckInPageFetch } from "~~/tests/test-utils/checkInPageFetch"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { availableHqbWidget } from "~~/tests/test-utils/hqbWidget"

type HttpReply = { status: number; body: unknown }

type HttpCheckInProtocol = {
  name: string
  methodId: CheckInMethodId
  statusPath: string
  /** Console first, followed by any separate API origin. All requests go to loopback. */
  routedHosts?: string[]
  unwrapped?: boolean
  status: (checked: boolean) => unknown
  statusFailure?: HttpReply
  siblingResponse?: HttpReply & { path?: string }
  claimPath?: string
  receipt?: () => unknown
  claimFailure?: HttpReply
}

// Sanitized status and receipt fields. The fixture controls the day and grant amount.
const gogogoStatus = (checked: boolean) => ({
  enabled: true,
  checked_in_today: checked,
  check_in_date: formatLocalDayKey(new Date()),
  current_streak: 2,
  streak_broken: false,
  next_streak: 3,
  today_reward: 10,
  base_reward: 10,
  streak_bonus_percent: 0,
  total_check_in_days: 2,
  total_reward: 20,
  login_prompt_enabled: true,
  entry_on_dashboard: true,
  balance: 30,
  makeup_enabled: true,
  makeup_max_days: 7,
  makeup_balance_cost: 5,
  makeup_cards: 0,
})

const gogogoProtocol = {
  name: "Gogogo",
  methodId: AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn,
  statusPath: "/api/v1/check-in/status",
  claimPath: "/api/v1/check-in",
  status: gogogoStatus,
  receipt: () => ({
    ...gogogoStatus(true),
    already_checked_in: false,
    reward_amount: 12,
    balance_after: 42,
  }),
} satisfies HttpCheckInProtocol

const linxiProtocol = {
  name: "Linxi",
  methodId: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
  statusPath: "/api/v1/check-in/status",
  claimPath: "/api/v1/check-in",
  status: (checked: boolean) => ({
    enabled: true,
    checked_in_today: checked,
    check_in_date: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
    turnstile_required: false,
  }),
  receipt: () => ({
    checked_in_today: true,
    check_in_date: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
    already_checked_in: false,
    reward_amount: 1,
    today_pool: "paid",
  }),
} satisfies HttpCheckInProtocol

function yboDailyRecord() {
  const server_date = getDayKeyFromUnixSeconds(
    Date.now() / 1000,
    "Asia/Shanghai",
  )
  return { server_date, record: { biz_date: server_date, reward_cents: 137 } }
}

const gugugaParticipation = () => ({
  participation_date: getDayKeyFromUnixSeconds(
    Date.now() / 1000,
    "Asia/Shanghai",
  ),
  outcome: {
    checkin: { streak_days: 3, expires_at: "2030-01-01T00:00:00+08:00" },
    reward_balance: "0.08765432",
  },
})

const gugugaProtocol = {
  name: "GuGuGa",
  methodId: AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn,
  statusPath: "/api/v1/activities/checkin",
  claimPath: "/api/v1/activities/109/participate",
  status: (checked: boolean) => ({
    id: 109,
    enabled: true,
    type: "daily_checkin",
    configuration_version: 4,
    checkin: { rules: { reward_mode: "legacy" } },
    can_participate: !checked,
    server_time: new Date(Date.now()).toISOString(),
    today_result: checked ? gugugaParticipation() : null,
  }),
  receipt: () => ({ participation: gugugaParticipation() }),
} satisfies HttpCheckInProtocol

const openMindsProtocol = {
  name: "OpenMinds",
  routedHosts: ["https://openminds.one"],
  methodId: AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn,
  statusPath: "/claim/api/status",
  claimPath: "/claim/api/daily",
  status: (checked: boolean) => ({
    enabled: true,
    claimed_today: checked,
    available: checked ? 0 : 1,
  }),
  receipt: () => ({ amount: 1 }),
} satisfies HttpCheckInProtocol

const xishuStatus = (checked: boolean) => ({
  today: formatLocalDayKey(new Date()),
  config: { enabled: true, checkin_enabled: true },
  checked_in_today: checked,
})

const xishuProtocol = {
  name: "Xishu API",
  methodId: AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn,
  statusPath: "/api/v1/activities",
  status: xishuStatus,
  claimPath: "/api/v1/activities/check-in",
  receipt: () => ({
    status: xishuStatus(true),
    record: { amount: "0.012300", bonus_spins_delta: 2 },
  }),
} as const satisfies HttpCheckInProtocol

const wuxiankenengProtocol = {
  routedHosts: ["https://api.wuxiankeneng.top"],
  name: "无限可能",
  methodId: AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn,
  statusPath: "/api/v1/user/daily-checkin",
  claimPath: "/api/v1/user/daily-checkin",
  status: (checked: boolean) => ({
    state: checked ? "claimed" : "available",
    days_claimed: checked ? 2 : 1,
    amount_cents: 50,
  }),
  receipt: () => ({ state: "claimed", credited: true, amount_cents: 37 }),
} satisfies HttpCheckInProtocol

const memberStatus = (checked: boolean) => {
  const timezone = "Asia/Shanghai"
  const day = getDayKeyFromUnixSeconds(Date.now() / 1000, timezone)
  return {
    day,
    timezone,
    eligible: !checked,
    reason: checked ? "claimed" : "available",
    next_refresh_at: new Date(
      Date.parse(day + "T00:00:00+08:00") + 86_400_000,
    ).toISOString(),
  }
}
const protocols = [
  gugugaProtocol,
  openMindsProtocol,
  xishuProtocol,
  wuxiankenengProtocol,
  {
    name: "Hanhegufei",
    methodId: AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
    statusPath: "/api/v1/user/checkin",
    claimPath: "/api/v1/user/checkin",
    status: memberStatus,
    receipt: () => {
      const status = memberStatus(true)
      return {
        ...status,
        granted: true,
        receipt: { day: status.day, amount: 0.37 },
      }
    },
  },
  {
    name: "VC",
    methodId: AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
    statusPath: "/api/v1/user/checkin",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => {
      const day = getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
      const next = new Date(`${day}T00:00:00+08:00`).getTime() + 86_400_000
      return {
        enabled: true,
        checked_in: checked,
        date: day,
        timezone: "Asia/Shanghai",
        resets_at: new Date(next).toISOString(),
      }
    },
    receipt: () => ({
      awarded: true,
      record: {
        id: 4812,
        date: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
        amount: 0.37,
      },
    }),
  },
  {
    name: "HUBWAY",
    methodId: AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn,
    statusPath: "/api/v1/checkins/overview",
    claimPath: "/api/v1/checkins/claim",
    status: (checked: boolean) => {
      const today = getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
      return {
        today,
        sandbox: false,
        portal: {
          rules: { enabled: true, daily: 50, visit: 0, milestones: [] },
        },
        state: {
          scenario: "empty",
          checkins: checked ? [{ date: today, source: "web" }] : [],
          grants: checked
            ? [
                { id: `daily:${today}`, date: today, cents: 50 },
                { id: `visit:${today}`, date: today, cents: 0 },
              ]
            : [],
        },
      }
    },
    receipt: () => ({
      alreadyClaimed: false,
      sandbox: false,
      awardedCents: 50,
    }),
  },
  {
    name: "Huihui",
    methodId: AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn,
    statusPath: "/api/v1/user/checkin/status",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => ({
      unlocked: true,
      checked_in_today: checked,
      invite_required: 5,
      redeem_required: 5,
      timezone: "Asia/Shanghai",
      today: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
    }),
    receipt: () => ({ reward_amount: 1 }),
  },
  {
    name: "Xingchi",
    methodId: AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn,
    statusPath: "/api/v1/user/checkin",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => ({
      enabled: true,
      claimed_today: checked,
      today: "2026-11-28",
    }),
    receipt: () => ({
      amount: 1,
      status: { enabled: true, claimed_today: true },
    }),
  },
  {
    name: "Clawhud",
    methodId: AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn,
    statusPath: "/api/v1/user/checkin/status",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => ({
      enabled: true,
      checked_in_today: checked,
    }),
    receipt: () => ({ checked_in_today: true, today_amount: 1 }),
  },
  {
    name: "ZDXJL",
    methodId: AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn,
    routedHosts: ["https://zdxjl.com"],
    statusPath: "/api/v1/activity/state",
    claimPath: "/api/v1/activity/checkin",
    status: (checked: boolean) => ({ checked_in_today: checked }),
    receipt: () => ({ already_checked_in: false, amount: 0.37 }),
  },
  {
    name: "BaiAPI",
    methodId: AUTO_CHECKIN_METHOD_IDS.BaiApiDailyCheckIn,
    statusPath: "/api/v1/daily-rewards/checkin/status",
    claimPath: "/api/v1/daily-rewards/checkin",
    status: (checked: boolean) => ({
      checked_today: checked,
      checkin_date: "2026-11-26",
    }),
    receipt: () => ({ checkin_date: "2026-11-26", cash_amount_usd: 1 }),
  },
  {
    name: "Casa",
    methodId: AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn,
    statusPath: "/api/v1/redeem/checkin",
    claimPath: "/api/v1/redeem/checkin",
    status: (checked: boolean) => ({ checked_in: checked, reward: 1 }),
    receipt: () => ({ checked_in: true, reward: 1 }),
  },
  {
    name: "FreeAPI",
    methodId: AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn,
    statusPath: "/api/v1/user/checkin",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => ({
      enabled: true,
      checked_in_today: checked,
    }),
    receipt: () => ({ amount: 1 }),
  },
  {
    name: "Pro",
    methodId: AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    statusPath: "/api/v1/redeem/checkin/status",
    claimPath: "/api/v1/redeem/checkin",
    status: (checked: boolean) => ({
      enabled: true,
      checked_in_today: checked,
      reward_min: 1,
      reward_max: 1,
    }),
    receipt: () => ({
      message: "ok",
      reward_amount: 1,
      new_balance: 2,
      checked_in_at: new Date().toISOString(),
    }),
  },
  linxiProtocol,
  gogogoProtocol,
  {
    name: "YBO",
    methodId: AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn,
    statusPath: "/api/v1/checkin",
    claimPath: "/api/v1/checkin",
    status: (checked: boolean) => {
      const { server_date, record } = yboDailyRecord()
      return {
        enabled: true,
        eligible: !checked,
        claimed_today: checked,
        today: checked ? record : null,
        server_date,
      }
    },
    receipt: () => ({ replayed: false, ...yboDailyRecord() }),
  },
  {
    name: "JarvisAI",
    routedHosts: ["https://jarvisai.to"],
    methodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
    statusPath: "/perks/api/status",
    claimPath: "/perks/api/checkin",
    status: (checked: boolean) => ({
      user: { id: 42, banned: false },
      checkin: {
        done: checked,
        today: formatLocalDayKey().replaceAll("-", ""),
      },
    }),
    receipt: () => ({ amount: 17.25, capped: true, streak: 3 }),
  },
  {
    name: "TokenFuture",
    methodId: AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
    statusPath: "/api/v1/user/checkin",
    claimPath: "/api/v1/user/checkin",
    status: (checked: boolean) => ({
      enabled: true,
      checked_in: checked,
      server_date: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
      timezone: "Asia/Shanghai",
    }),
    receipt: () => ({
      already_checked_in: false,
      record: {
        date: getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai"),
        amount: "1.00000000",
      },
    }),
  },
  {
    name: "NBAPI",
    routedHosts: ["https://nbapi.moyuhut.top"],
    methodId: AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn,
    statusPath: "/api/v1/user/daily-checkin",
    claimPath: "/api/v1/user/daily-checkin/claim",
    status: (checked: boolean) => ({
      checked_in: checked,
      balance: checked ? 23 : 10,
      reward: checked ? 13 : null,
      checkin_date: checked
        ? getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
        : null,
      next_reset_at: new Date(
        Date.parse(
          getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai") +
            "T00:00:00+08:00",
        ) + 86_400_000,
      ).toISOString(),
      min_reward: 5,
      max_reward: 20,
    }),
    receipt: () => ({
      claimed: true,
      already_checked_in: false,
      reward: 13,
      balance: 23,
      checked_in_at: new Date().toISOString(),
      next_reset_at: new Date(
        Date.parse(
          getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai") +
            "T00:00:00+08:00",
        ) + 86_400_000,
      ).toISOString(),
      min_reward: 5,
      max_reward: 20,
    }),
  },
]

const statusProtocols: HttpCheckInProtocol[] = [
  ...protocols,
  {
    name: "BizDecipher",
    methodId: AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn,
    statusPath: "/api/v1/user/checkin/status",
    status: (checked) => ({
      date: formatLocalDayKey(),
      free_claimed: checked,
      balance: 2,
      credit_balance: 3,
    }),
  },
  {
    name: "ChatflowsAI",
    methodId: AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
    statusPath: "/api/checkin/status",
    claimPath: "/api/checkin",
    status: (checked) => {
      const period = getChatflowsCheckInPeriodBounds(Date.now())
      return {
        can_checkin: !checked,
        period_key: period.periodKey,
        next_reset_at: new Date(period.nextResetAt).toISOString(),
        checked_in_at: checked ? new Date(Date.now()).toISOString() : null,
      }
    },
    receipt: () => ({ code: 0, data: { amount: 50 } }),
  },
  {
    name: "Huaqiangbei",
    methodId: AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn,
    statusPath: "/api/checkin/status",
    status: (checked) => ({
      ...availableHqbWidget,
      checked,
      today_amount: 8.75,
      balance: 12.75,
    }),
    receipt: () => ({ code: 0, data: { amount: 8.75, balance: 12.75 } }),
  },
  {
    name: "OmniAi",
    methodId: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
    statusPath: "/api/checkin/status",
    status: (checked) => {
      const day = getDayKeyFromUnixSeconds(Date.now() / 1000, "Asia/Shanghai")
      return {
        enabled: true,
        checked_in: checked,
        can_checkin: !checked,
        period_key: day,
        month: day.slice(0, 7),
        next_reset_at: new Date(
          Date.parse(day + "T00:00:00+08:00") + 86_400_000,
        ).toISOString(),
        history: checked
          ? [{ date: day, at: new Date().toISOString(), amount: 8.75 }]
          : [],
      }
    },
  },
  {
    name: "Genius Programmer",
    methodId: AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn,
    statusPath: "/api/v1/user/checkin/status",
    status: (checked) => ({ enabled: true, today_checked_in: checked }),
  },
  {
    name: "Toolcode",
    methodId: AUTO_CHECKIN_METHOD_IDS.ToolcodeDailyCheckIn,
    statusPath: "/api/v1/engagement/checkin/status",
    status: (checked) => ({
      checkin_enabled: true,
      checked_in_today: checked,
      can_checkin: !checked,
    }),
  },
  {
    name: "Hiyo",
    methodId: AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn,
    statusPath: "/api/v1/checkin",
    status: (checked) => ({
      enabled: true,
      daily_available: true,
      daily_claimed: checked,
      can_claim: true,
      tokens_met: true,
    }),
  },
  {
    name: "Sidrune",
    methodId: AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn,
    statusPath: "/api/v1/welfare/profile",
    status: (checked) => ({
      enabled: true,
      eligible: true,
      checked_in_today: checked,
    }),
  },
  {
    name: "DaiGua",
    methodId: AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn,
    statusPath: "/api/v1/checkin/status",
    status: (checked) => ({
      enabled: true,
      can_checkin: !checked,
      luck_enabled: false,
    }),
  },
  {
    name: "NexaVlinks",
    methodId: AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn,
    statusPath: "/api/v1/check-in",
    status: (checked) => ({ eligible: true, checked_in_today: checked }),
  },
  {
    name: "Denxio",
    methodId: AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn,
    statusPath: "/api/v1/tbe-sponsor-checkin/status",
    status: (checked) => ({
      config: { normal_checkin_enabled: true },
      normal_done: checked,
    }),
  },
  {
    name: "小白Code",
    methodId: AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn,
    statusPath: "/checkin/api/status",
    status: (checked) => ({ config: { enabled: true }, signedToday: checked }),
  },
  {
    name: "AI-ROUTER",
    routedHosts: ["https://ai-router.dev", "https://api.ai-router.dev"],
    methodId: AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn,
    statusPath: "/api/v1/user/daily-checkin",
    status: (checked) => ({
      enabled: true,
      checked_today: checked,
      reward_amount: 0.1,
    }),
  },
  {
    name: "Loxo",
    methodId: AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
    statusPath: "/api/v1/user/check-in",
    status: (checked) => ({
      enabled: true,
      checked_in_today: checked,
      captcha_required: false,
    }),
    claimPath: "/api/v1/user/check-in",
    receipt: () => ({ reward: 0.12, streak_days: 3 }),
  },
  {
    name: "Suixiang",
    routedHosts: ["https://sui-xiang.com"],
    methodId: AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn,
    statusPath: "/api/v1/user/check-in/status",
    status: (checked) => ({
      today_signed: checked,
      eligible: true,
      today_reward: 0.5,
    }),
  },
  {
    name: "Kakou AI",
    routedHosts: ["https://kakouai.com"],
    methodId: AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
    statusPath: "/api/v1/client/checkin/reward",
    status: (checked) => ({
      checked_in_today: checked,
      device_claimed_today: checked,
    }),
  },
  {
    name: "Luna AI",
    methodId: AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn,
    statusPath: "/api/v1/user/points",
    status: (checked) => ({
      checked_in_today: checked,
      checkin_turnstile_enabled: true,
    }),
  },
]

function getStatusProtocol(methodId: CheckInMethodId): HttpCheckInProtocol {
  const protocol = statusProtocols.find((entry) => entry.methodId === methodId)
  if (!protocol)
    throw new Error(`Missing HTTP check-in fixture for ${methodId}`)
  return protocol
}

const SCENARIOS = {
  Renew: "renew",
  PostUnauthorized: "postUnauthorized",
  PostMalformedAfterGrant: "postMalformedAfterGrant",
  Forbidden: "forbidden",
  RateLimited: "rateLimited",
  WrongIdentity: "wrongIdentity",
  PersistenceFailure: "persistenceFailure",
  RejectedAfterRotation: "rejectedAfterRotation",
  Healthy: "healthy",
  UnrelatedLinxiStatus: "unrelatedLinxiStatus",
  UnrelatedTokenFutureStatus: "unrelatedTokenFutureStatus",
  UnavailableTokenFutureStatus: "unavailableTokenFutureStatus",
  ExpiresAtClaim: "expiresAtClaim",
  AlreadyChecked: "alreadyChecked",
  DuplicateClaim: "duplicateClaim",
} as const
type Scenario = (typeof SCENARIOS)[keyof typeof SCENARIOS]

const refresh = "POST /api/v1/auth/refresh"
const identity = "GET /api/v1/auth/me"

async function withHttpSite<T>(
  protocol: HttpCheckInProtocol,
  scenario: Scenario,
  run: (account: SiteAccount) => Promise<T>,
) {
  const trace: string[] = []
  const openMinds = protocol.methodId === openMindsProtocol.methodId
  const jarvisAi =
    protocol.methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn
  let checked = scenario === SCENARIOS.AlreadyChecked
  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://localhost")
    const path = url.pathname
    trace.push(`${req.method} ${path}`)
    res.setHeader("content-type", "application/json")
    const reply = (status: number, body: unknown) =>
      res.writeHead(status).end(JSON.stringify(body))
    const ok = (data: unknown) => reply(200, { code: 0, message: "ok", data })
    const nativeReply = (data: unknown) =>
      openMinds || jarvisAi || protocol.unwrapped ? reply(200, data) : ok(data)
    const unauthorized = () =>
      reply(401, { code: "INVALID_TOKEN", message: "Invalid token" })
    if (
      path === "/api/v1/settings/public" &&
      protocol.methodId === AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn
    ) {
      if (req.headers.authorization || req.headers.cookie)
        return void reply(400, {
          code: 400,
          message: "Public settings must be credentialless",
        })
      return void ok({
        turnstile_enabled: false,
        tencent_captcha_enabled: false,
        aliyun_captcha_enabled: false,
      })
    }
    if (req.method === "POST" && path === "/api/v1/auth/refresh")
      return void ok({
        access_token: "renewed",
        refresh_token: "rotated",
        expires_in: 3600,
      })
    if (req.method === "GET" && path === protocol.statusPath) {
      if (protocol.statusFailure)
        return void reply(
          protocol.statusFailure.status,
          protocol.statusFailure.body,
        )
      if (protocol.methodId === gogogoProtocol.methodId && url.search)
        return void reply(400, { code: 400, message: "Unexpected query" })
      if (scenario === SCENARIOS.RejectedAfterRotation)
        return void unauthorized()
      if (scenario === SCENARIOS.Forbidden)
        return void reply(403, { code: "FORBIDDEN", message: "Forbidden" })
      if (scenario === SCENARIOS.RateLimited)
        return void reply(429, { code: "RATE_LIMITED", message: "Slow down" })
    }
    const firstTokenCanRead =
      scenario === SCENARIOS.ExpiresAtClaim &&
      req.method === "GET" &&
      req.headers.authorization === "Bearer expired"
    if (req.headers.authorization !== "Bearer renewed" && !firstTokenCanRead)
      return void unauthorized()
    if (path === "/api/v1/auth/me")
      return void ok({
        id: scenario === SCENARIOS.WrongIdentity ? 17 : 42,
        username: "test",
        balance: 1,
      })
    if (
      req.method === "GET" &&
      path === protocol.statusPath &&
      protocol.methodId === AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn
    )
      return void reply(200, { ok: true, data: protocol.status(checked) })
    if (req.method === "GET" && path === protocol.statusPath)
      return void nativeReply(protocol.status(checked))
    if (
      scenario === SCENARIOS.UnrelatedLinxiStatus &&
      req.method === "GET" &&
      path === linxiProtocol.statusPath
    )
      return void ok({ enabled: true, checked_in_today: false })
    if (
      req.method === "GET" &&
      path === "/api/v1/user/checkin" &&
      url.searchParams.get("history_page") === "1"
    ) {
      if (scenario === SCENARIOS.UnrelatedTokenFutureStatus)
        return void ok({ enabled: true, balance: 1 })
      if (scenario === SCENARIOS.UnavailableTokenFutureStatus)
        return void reply(503, { message: "Service unavailable" })
    }
    if (
      req.method === "POST" &&
      path === protocol.claimPath &&
      protocol.receipt
    ) {
      if (
        protocol.methodId === gogogoProtocol.methodId &&
        (url.search ||
          req.headers["transfer-encoding"] ||
          Number(req.headers["content-length"]) > 0)
      )
        return void reply(400, {
          code: 400,
          message: "Expected a bodyless claim",
        })
      if (scenario === SCENARIOS.PostUnauthorized) return void unauthorized()
      if (protocol.claimFailure)
        return void reply(
          protocol.claimFailure.status,
          protocol.claimFailure.body,
        )
      checked = true
      if (scenario === SCENARIOS.PostMalformedAfterGrant)
        return void reply(401, {})
      if (
        scenario === SCENARIOS.DuplicateClaim &&
        protocol.methodId === xishuProtocol.methodId
      )
        return void reply(409, {
          code: 409,
          message: "Conflict",
          reason: "ACTIVITY_ALREADY_CHECKED_IN",
        })
      if (scenario === SCENARIOS.DuplicateClaim)
        return void reply(200, { code: 0, data: protocol.receipt() })
      return void nativeReply(protocol.receipt())
    }
    const sibling = protocol.siblingResponse
    if (
      req.method === "GET" &&
      sibling &&
      (!sibling.path || path === sibling.path)
    )
      return void reply(sibling.status, sibling.body)
    res.writeHead(404).end()
  })
  server.listen(0, "127.0.0.1")
  try {
    await once(server, "listening")
    const addr = server.address()
    if (!addr || typeof addr === "string") throw new Error("No HTTP listener")
    const localOrigin = `http://127.0.0.1:${addr.port}`
    const routedHosts = protocol.routedHosts ?? []
    const origin = routedHosts[0] ?? localOrigin
    interception.use(http.all(`${localOrigin}/*`, () => passthrough()))
    if (jarvisAi) installCheckInPageFetch(origin)
    for (const host of routedHosts) {
      interception.use(
        http.all(`${host}/*`, async ({ request }) => {
          const url = new URL(request.url)
          return fetch(localOrigin + url.pathname + url.search, {
            method: request.method,
            headers: request.headers,
            body: request.method === "POST" ? await request.text() : undefined,
          })
        }),
      )
    }
    const { methodId } = protocol
    const account = buildSiteAccount({
      id: `fixture-${addr.port}`,
      site_url: origin,
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId },
        methodKnowledge: {
          methods: {
            [methodId]: {
              detection: {
                outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                evidence: {
                  source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                  observedAt: Date.now(),
                },
              },
            },
          },
        },
      },
    })
    account.account_info.id = "42"
    let accessToken =
      scenario === SCENARIOS.Healthy ||
      scenario === SCENARIOS.DuplicateClaim ||
      scenario === SCENARIOS.UnrelatedLinxiStatus ||
      scenario === SCENARIOS.UnrelatedTokenFutureStatus ||
      scenario === SCENARIOS.UnavailableTokenFutureStatus
        ? "renewed"
        : "expired"
    account.account_info.access_token = accessToken
    let refreshToken = "fixture-refresh"
    let tokenExpiresAt =
      scenario === SCENARIOS.RejectedAfterRotation ? Date.now() - 1 : undefined
    vi.spyOn(accountSub2ApiAuthSession, "getLatestAuth").mockImplementation(
      async () => ({
        origin,
        userId: "42",
        accessToken,
        sub2apiAuth: { refreshToken, tokenExpiresAt },
      }),
    )
    vi.spyOn(accountSub2ApiAuthSession, "persistAuthUpdate").mockImplementation(
      async (_id, update) => {
        if (scenario === SCENARIOS.PersistenceFailure)
          return { status: SUB2API_AUTH_PERSISTENCE_STATUSES.WRITE_FAILED }
        accessToken = update.accessToken
        refreshToken = update.refreshToken ?? ""
        tokenExpiresAt = update.tokenExpiresAt
        return { status: SUB2API_AUTH_PERSISTENCE_STATUSES.PERSISTED }
      },
    )
    const browserRecovery = vi
      .spyOn(browserAuth, "recoverSub2ApiBrowserAuth")
      .mockRejectedValue(
        new Error("No interactive session in the HTTP fixture"),
      )
    const result = await run(account)
    return { trace, result, browserRecovery }
  } finally {
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
}

const executionContext = () => ({
  tempWindowRequestSource: TEMP_WINDOW_REQUEST_SOURCES.Background,
  protectionBypassExecution: userCommandExecution(
    PROTECTION_BYPASS_USER_COMMANDS.ManualCheckin,
  ),
})

function executeHttpScenario(
  protocol: HttpCheckInProtocol,
  scenario: Scenario,
  needsConfirmation = false,
) {
  return withHttpSite(protocol, scenario, (account) => {
    if (needsConfirmation) account.checkIn.methodKnowledge.methods = {}
    return executeSelectedCheckIn({
      account,
      globalAutomaticExecutionEnabled: true,
      context: executionContext(),
    })
  })
}

afterEach(() => vi.restoreAllMocks())

const discover = (account: SiteAccount) =>
  discoverCheckInMethods({ account, config: buildCheckInConfig() })

/** Run through the account write and reload the normalized status from storage. */
async function executeStoredCheckIn(account: SiteAccount) {
  account.configVersion = CURRENT_CONFIG_VERSION
  await accountConfigStore.mutate((config) => {
    config.accounts = [account]
    return { changed: true, result: undefined }
  })
  const context = executionContext()
  const { result: history } = await executeAccountCheckin(
    account,
    account.site_name,
    context.tempWindowRequestSource,
    context.protectionBypassExecution,
  )
  const saved = await accountQueries.getAccountById(account.id)
  if (!saved) throw new Error("Expected a stored check-in account")
  const { methodId } = account.checkIn.selection
  if (!isCheckInMethodId(methodId))
    throw new Error("Expected a selected method")
  const selection = {
    config: saved.checkIn,
    siteType: saved.site_type,
    siteUrl: saved.site_url,
  }
  return {
    history,
    display: getSiteCheckInDisplayState({
      checkIn: saved.checkIn,
      siteType: saved.site_type,
      baseUrl: saved.site_url,
    }),
    eligible: inspectAccountCheckIn({
      ...selection,
      globalAutomaticExecutionEnabled: true,
    }).executionEligibility.eligible,
    saved: saved.checkIn.methodKnowledge.methods[methodId]?.status,
  }
}

it("does not send an OpenMinds claim if account revalidation crosses Shanghai midnight", async () => {
  const midnight = Date.parse("2026-12-23T00:00:00+08:00")
  const clock = vi.spyOn(Date, "now").mockReturnValue(midnight - 1)
  const { trace, result } = await withHttpSite(
    openMindsProtocol,
    SCENARIOS.Healthy,
    (account) =>
      executeSelectedCheckIn({
        account,
        globalAutomaticExecutionEnabled: true,
        context: executionContext(),
        revalidateAccount: async (checkIn) => {
          if (!checkIn) return account
          clock.mockReturnValue(midnight)
          return { ...account, checkIn }
        },
      }),
  )
  // Reconciliation can read the new day, but the first day's proof cannot spend it.
  expect(trace).toEqual([
    "GET " + openMindsProtocol.statusPath,
    "GET " + openMindsProtocol.statusPath,
  ])
  expect(result).toMatchObject({
    kind: "executed",
    result: { status: "failed" },
  })
})

it.each([
  { delayed: "receipt", siteDay: null },
  { delayed: "readback", siteDay: "2026-12-22" },
])(
  "keeps OpenMinds credit separate from today's eligibility after a late $delayed",
  async ({ delayed, siteDay }) => {
    const midnight = Date.parse("2026-12-23T00:00:00+08:00")
    const clock = vi.spyOn(Date, "now").mockReturnValue(midnight - 1)
    const { result, trace } = await withHttpSite(
      {
        ...openMindsProtocol,
        receipt: () => {
          if (delayed === "receipt") clock.mockReturnValue(midnight)
          return openMindsProtocol.receipt()
        },
        status: (claimed) => {
          if (claimed) clock.mockReturnValue(midnight)
          return openMindsProtocol.status(false)
        },
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace.filter((request) => request.startsWith("POST"))).toEqual([
      "POST " + openMindsProtocol.claimPath,
    ])
    expect(result.history).toMatchObject({
      status: "success",
      siteDay,
      timestamp: midnight,
      awards: [{ amount: { value: "1" } }],
    })
    expect(result.saved).toMatchObject({
      today: "not_checked",
      evidence: { observedAt: midnight },
    })
    expect(result.eligible).toBe(true)
  },
)

describe("GuGuGa activities", () => {
  it("uses a direct admission once and preserves undated credit when readback fails", async () => {
    const { trace, result } = await withHttpSite(
      {
        ...gugugaProtocol,
        status: (checked) => (checked ? {} : gugugaProtocol.status(false)),
        receipt: () => ({
          participation: {
            ...gugugaParticipation(),
            activity_id: 109,
            outcome: { reward_balance: "0.25", checkin: { streak_days: 1 } },
          },
        }),
      },
      SCENARIOS.Healthy,
      async (account) => {
        const proof = await gugugaProvider.getStatus!({
          account,
          observedAt: Date.now(),
        })
        if (proof?.outcome !== "known")
          throw new Error("Expected activity admission")
        const context = { ...executionContext(), statusProof: proof }
        const claim = await gugugaProvider.checkIn(account, context)
        const replay = await gugugaProvider.checkIn(account, context)
        return { claim, replay }
      },
    )
    expect(trace).toEqual([
      "GET " + gugugaProtocol.statusPath,
      "POST " + gugugaProtocol.claimPath,
      "GET " + gugugaProtocol.statusPath,
    ])
    expect(result.claim).toMatchObject({
      status: "success",
      awards: [{ amount: { value: "0.25" }, validity: { kind: "unknown" } }],
    })
    expect(result.replay).toMatchObject({
      status: "failed",
      reasonCode: "status_unavailable",
    })
  })

  it("dates a delayed readback of a lost claim to the original Shanghai day", async () => {
    const started = Date.parse("2026-12-22T23:59:59.500+08:00")
    const clock = vi.spyOn(Date, "now").mockReturnValue(started)
    const { result, trace } = await withHttpSite(
      {
        ...gugugaProtocol,
        status: (checked) => {
          const status = gugugaProtocol.status(checked)
          if (checked) clock.mockReturnValue(started + 1000)
          return status
        },
        receipt: () => ({}),
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace).toEqual([
      "GET " + gugugaProtocol.statusPath,
      "POST " + gugugaProtocol.claimPath,
      "GET " + gugugaProtocol.statusPath,
    ])
    expect(result.history).toMatchObject({
      status: "success",
      siteDay: "2026-12-22",
    })
    expect(result.eligible).toBe(true)
  })

  it("rechecks admission after Shanghai midnight and only claims the new activity", async () => {
    const started = Date.parse("2026-12-22T23:59:59.500+08:00")
    const clock = vi.spyOn(Date, "now").mockReturnValue(started)
    let firstRead = true
    const { result, trace } = await executeHttpScenario(
      {
        ...gugugaProtocol,
        status: (checked) => {
          const status = gugugaProtocol.status(checked)
          if (!firstRead) return status
          firstRead = false
          clock.mockReturnValue(started + 1000)
          return { ...status, id: 108 }
        },
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET " + gugugaProtocol.statusPath,
      "GET " + gugugaProtocol.statusPath,
      "POST " + gugugaProtocol.claimPath,
      "GET " + gugugaProtocol.statusPath,
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
  })

  it("keeps a late receipt on the submitted Shanghai day and leaves tomorrow eligible", async () => {
    const submitted = Date.parse("2026-12-22T23:59:59.500+08:00")
    const received = submitted + 1000
    const clock = vi.spyOn(Date, "now").mockReturnValue(submitted)
    const { result, trace } = await withHttpSite(
      {
        ...gugugaProtocol,
        status: () => gugugaProtocol.status(false),
        receipt: () => {
          const receipt = gugugaProtocol.receipt()
          clock.mockReturnValue(received)
          return receipt
        },
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace).toEqual([
      "GET " + gugugaProtocol.statusPath,
      "POST " + gugugaProtocol.claimPath,
      "GET " + gugugaProtocol.statusPath,
    ])
    expect(result.history).toMatchObject({
      status: "success",
      siteDay: "2026-12-22",
      timestamp: received,
      accountStateDurability: "persisted",
    })
    expect(result.saved).toMatchObject({
      today: "checked",
      evidence: { source: "execution", observedAt: submitted },
    })
    expect(result.display).toMatchObject({ kind: "outdated" })
    expect(result.eligible).toBe(true)
  })

  it("selects only from a read-only probe on a neutral origin", async () => {
    const { trace, result } = await withHttpSite(
      gugugaProtocol,
      SCENARIOS.Healthy,
      discover,
    )
    expect(trace.every((call) => call.startsWith("GET "))).toBe(true)
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: gugugaProtocol.methodId,
    })
  })
  it.each([
    { type: "lucky_wheel" },
    { id: "../other" },
    { configuration_version: 1.5 },
    { server_time: "2000-01-01T12:00:00+08:00" },
    { server_time: "2099-01-01T12:00:00+08:00" },
    { today_result: { ...gugugaParticipation(), activity_id: 108 } },
    { checkin: null },
    { can_participate: false },
    { enabled: false },
    { today_result: {} },
    {
      today_result: {
        ...gugugaParticipation(),
        participation_date: "2000-01-01",
      },
    },
  ])("never participates when the status is unsafe: %j", async (patch) => {
    const { trace, result } = await executeHttpScenario(
      {
        ...gugugaProtocol,
        status: () => ({ ...gugugaProtocol.status(false), ...patch }),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual(["GET " + gugugaProtocol.statusPath])
    expect(result.kind).not.toBe("executed")
  })
  it("does not substitute an estimated amount for a missing grant", async () => {
    const { result } = await executeHttpScenario(
      {
        ...gugugaProtocol,
        status: (checked) => ({
          ...gugugaProtocol.status(checked),
          today_result: checked
            ? {
                ...gugugaParticipation(),
                outcome: { checkin: { streak_days: 3 } },
              }
            : null,
        }),
        receipt: () => ({
          participation: {
            ...gugugaParticipation(),
            outcome: { checkin: { streak_days: 3 } },
          },
        }),
      },
      SCENARIOS.Healthy,
    )
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
    if (result.kind === "executed") expect(result.result.awards).toBeUndefined()
  })
  it("does not confirm a lost claim from another activity", async () => {
    const { result } = await executeHttpScenario(
      {
        ...gugugaProtocol,
        status: (checked) => ({
          ...gugugaProtocol.status(checked),
          id: checked ? 110 : 109,
        }),
      },
      SCENARIOS.PostMalformedAfterGrant,
    )
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "uncertain", retryable: false },
    })
  })
  it("does not attribute a stale receipt or replay when readback cannot confirm the grant", async () => {
    const { trace, result } = await executeHttpScenario(
      {
        ...gugugaProtocol,
        status: () => gugugaProtocol.status(false),
        receipt: () => ({
          participation: {
            ...gugugaParticipation(),
            participation_date: "2000-01-01",
          },
        }),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET " + gugugaProtocol.statusPath,
      "POST " + gugugaProtocol.claimPath,
      "GET " + gugugaProtocol.statusPath,
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: { retryable: false },
    })
    if (result.kind === "executed") {
      expect(result.result.status).not.toBe("success")
      expect(result.result.awards).toBeUndefined()
    }
  })
  it("retains the exact expiring award separately from wallet funds", async () => {
    const { result } = await executeHttpScenario(
      gugugaProtocol,
      SCENARIOS.Healthy,
    )
    expect(result).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            target: "wallet",
            scope: { walletId: "guguga:checkin_reward_balance" },
            kind: "gift-credit",
            amount: { status: "known", value: "0.08765432" },
            asset: { kind: "currency", code: "USD" },
            validity: {
              kind: "expires",
              at: Date.parse("2030-01-01T00:00:00+08:00"),
            },
          },
        ],
      },
    })
  })
})

describe("Xishu API daily check-in over HTTP", () => {
  const proof = (periodKey?: string) =>
    toSub2ApiCheckInStatus(
      { enabled: true, checkedInToday: false, periodKey },
      Date.now(),
    )

  it.each([undefined, proof()])(
    "refuses a direct claim without evidence of the admitted day (%j)",
    async (statusProof) => {
      const { result, trace } = await withHttpSite(
        xishuProtocol,
        SCENARIOS.Healthy,
        (account) =>
          xishuApiProvider.checkIn(account, {
            ...executionContext(),
            statusProof,
          }),
      )
      expect(result).toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
      expect(trace).toEqual([])
    },
  )

  it("stops a direct claim when the account is withdrawn before dispatch", async () => {
    const { result, trace } = await withHttpSite(
      xishuProtocol,
      SCENARIOS.Healthy,
      (account) =>
        xishuApiProvider.checkIn(account, {
          ...executionContext(),
          statusProof: proof(formatLocalDayKey()),
          beforeRecoveredMutation: async () => false,
        }),
    )
    expect(result).toMatchObject({
      status: "failed",
      reasonCode: "account_unavailable",
    })
    expect(trace).toEqual([])
  })

  it.each([false, true])(
    "rechecks Xishu admission after the claim waits for a slot (disabled: %s)",
    async (disableWhileQueued) => {
      let disabled = false
      const { result, trace } = await withHttpSite(
        {
          ...xishuProtocol,
          status: (checked) => {
            // The GET already owns its slot. Change the saved account before
            // releasing the next request to the real dispatch path.
            vi.spyOn(limiter, "withSiteApiRequestLease").mockImplementationOnce(
              async (_key, start) => {
                disabled = disableWhileQueued
                return start().result
              },
            )
            return xishuStatus(checked)
          },
        },
        SCENARIOS.Healthy,
        (account) =>
          executeSelectedCheckIn({
            account,
            revalidateAccount: async (config) => ({
              ...account,
              disabled,
              checkIn: config ?? account.checkIn,
            }),
            globalAutomaticExecutionEnabled: true,
            context: executionContext(),
          }),
      )
      expect(trace.filter((call) => call.startsWith("POST"))).toEqual(
        disableWhileQueued ? [] : ["POST /api/v1/activities/check-in"],
      )
      expect(result).toMatchObject({
        kind: "executed",
        result: disableWhileQueued
          ? {
              status: "failed",
              reasonCode: "account_unavailable",
              retryable: false,
            }
          : { status: "success" },
      })
    },
  )

  it("redacts the participation notice during detection and passive refresh", async () => {
    const { trace, result } = await withHttpSite(
      {
        ...xishuProtocol,
        status: () => ({
          ...xishuStatus(false),
          participation_blocked: true,
          participation_notice: "  Members only. renewed fixture-refresh  ",
        }),
      },
      SCENARIOS.Healthy,
      async (account) => {
        const { methodId } = xishuProtocol
        const detected = await discoverCheckInMethods({
          account,
          config: buildCheckInConfig(),
          methodIds: [methodId],
        })
        const refreshed = await refreshSelectedStatus({
          account,
          config: account.checkIn,
          siteType: account.site_type,
        })
        return [detected.config, refreshed].map(
          (config) => config.methodKnowledge.methods[methodId]?.status,
        )
      },
    )
    expect(trace).toEqual(["GET /api/v1/activities", "GET /api/v1/activities"])
    for (const status of result) {
      expect(status).toMatchObject({
        availability: "disabled",
        availabilityMessage: "Members only. [REDACTED] [REDACTED]",
      })
    }
  })

  it("redacts both credential pairs before persisting a blocked admission after renewal", async () => {
    const { trace, result } = await withHttpSite(
      {
        ...xishuProtocol,
        status: () => ({
          ...xishuStatus(false),
          participation_blocked: true,
          participation_notice:
            "Members only. expired fixture-refresh renewed rotated",
        }),
      },
      SCENARIOS.Renew,
      (account) => {
        account.sub2apiAuth = { refreshToken: "fixture-refresh" }
        return executeStoredCheckIn(account)
      },
    )
    const message = "Members only. [REDACTED] [REDACTED] [REDACTED] [REDACTED]"
    expect(trace).not.toContain("POST /api/v1/activities/check-in")
    expect(result.saved).toMatchObject({ availabilityMessage: message })
    expect(result.history).toMatchObject({ rawMessage: message })
  })

  it.each([
    [503, "source_unavailable"],
    [504, "timeout"],
    [403, "invalid_response"],
    [200, "invalid_response"],
  ])(
    "keeps the HTTP %i classification during activity detection",
    async (status, reason) => {
      const { result, trace } = await withHttpSite(
        {
          ...xishuProtocol,
          statusFailure: { status, body: { message: "Unavailable" } },
        },
        SCENARIOS.Healthy,
        (account) =>
          discoverCheckInMethods({
            account,
            config: buildCheckInConfig(),
            methodIds: [xishuProtocol.methodId],
          }),
      )
      expect(trace).toEqual(["GET /api/v1/activities"])
      expect(result.detections[xishuProtocol.methodId]).toMatchObject({
        outcome: "unknown",
        reason,
      })
    },
  )

  it("keeps an ambiguous POST 404 eligible for readback", async () => {
    const { result, trace } = await executeHttpScenario(
      {
        ...xishuProtocol,
        claimFailure: { status: 404, body: { message: "Not found" } },
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET /api/v1/activities",
      "POST /api/v1/activities/check-in",
      "GET /api/v1/activities",
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed", reconciliation: "not_checked" },
    })
  })

  it.each([
    {
      status: 200,
      body: { code: "ACTIVITY_DISABLED", message: "   " },
      reasonCode: "method_disabled",
      rawMessage: undefined,
    },
    {
      status: 403,
      body: { code: 403, reason: "ACTIVITY_MEMBERSHIP_REQUIRED", message: "" },
      reasonCode: "permission_denied",
      rawMessage: undefined,
    },
    {
      status: 403,
      body: {
        code: 403,
        reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
        message: 'Members only. {"refresh_token":"fixture-refresh"} renewed',
      },
      reasonCode: "permission_denied",
      rawMessage: 'Members only. {"refresh_token":"[REDACTED]"} [REDACTED]',
    },
    {
      status: 403,
      body: {
        code: 403,
        reason: "ACTIVITY_MEMBERSHIP_REQUIRED",
        message: "Members only. Bearer test-secret",
      },
      reasonCode: "permission_denied",
      rawMessage: "Members only. Bearer [REDACTED]",
    },
    {
      status: 200,
      body: {
        code: "ACTIVITY_DISABLED",
        message: "Daily event paused. refresh_token=private",
      },
      reasonCode: "method_disabled",
      rawMessage: "Daily event paused. refresh_token=[REDACTED]",
    },
  ])(
    "keeps only safe site text after admission ($reasonCode, HTTP $status, $body.message)",
    async ({ status, body, reasonCode, rawMessage }) => {
      const { result, trace } = await executeHttpScenario(
        { ...xishuProtocol, claimFailure: { status, body } },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([
        "GET /api/v1/activities",
        "POST /api/v1/activities/check-in",
        "GET /api/v1/activities",
      ])
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "failed", reasonCode },
      })
      if (result.kind === "executed") {
        expect(result.result.rawMessage).toBe(rawMessage)
        expect(result.result.messageKey).toBeUndefined()
        expect(
          canAutomaticallyRetryCheckinResult(result.result, result.methodId),
        ).toBe(false)
      }
    },
  )

  it.each([false, true])(
    "redacts saved and renewed credentials after admission refresh (revalidate account: %s)",
    async (revalidate) => {
      const { result } = await withHttpSite(
        {
          ...xishuProtocol,
          claimFailure: {
            status: 200,
            body: {
              code: "ACTIVITY_DISABLED",
              message: "Closed. expired fixture-refresh renewed rotated",
            },
          },
        },
        SCENARIOS.Renew,
        (account) => {
          account.sub2apiAuth = { refreshToken: "fixture-refresh" }
          return executeSelectedCheckIn({
            account,
            revalidateAccount: revalidate
              ? async (config) => {
                  const latest = await accountSub2ApiAuthSession.getLatestAuth(
                    account.id,
                  )
                  return {
                    ...account,
                    checkIn: config ?? account.checkIn,
                    account_info: {
                      ...account.account_info,
                      access_token: latest?.accessToken ?? "",
                    },
                    sub2apiAuth: latest?.sub2apiAuth,
                  }
                }
              : undefined,
            globalAutomaticExecutionEnabled: true,
            context: executionContext(),
          })
        },
      )
      expect(result).toMatchObject({
        kind: "executed",
        result: {
          reasonCode: "method_disabled",
          rawMessage: "Closed. [REDACTED] [REDACTED] [REDACTED] [REDACTED]",
        },
      })
    },
  )

  it("leaves missing credentials unresolved without renewing or opening a browser", async () => {
    const { trace, result, browserRecovery } = await withHttpSite(
      xishuProtocol,
      SCENARIOS.Healthy,
      async (account) => {
        account.account_info.access_token = ""
        vi.mocked(accountSub2ApiAuthSession.getLatestAuth).mockResolvedValue(
          null,
        )
        return discoverCheckInMethods({
          account,
          config: buildCheckInConfig(),
          methodIds: [xishuProtocol.methodId],
        })
      },
    )
    expect(trace).toEqual([])
    expect(browserRecovery).not.toHaveBeenCalled()
    expect(result.detections[xishuProtocol.methodId]?.outcome).toBe("unknown")
  })

  it("discovers the protocol by its response on an unrelated Sub2API origin", async () => {
    const { trace, result } = await withHttpSite(
      xishuProtocol,
      SCENARIOS.Healthy,
      discover,
    )
    expect(result.config.selection).toEqual({
      mode: "automatic",
      methodId: xishuProtocol.methodId,
    })
    expect(trace.filter((call) => call.startsWith("POST"))).toEqual([])
  })

  it("does not confirm a lost claim from a different activity day or queue a replay", async () => {
    const { result, trace } = await executeHttpScenario(
      {
        ...xishuProtocol,
        status: (checked) => ({
          ...xishuStatus(checked),
          today: checked ? "2026-12-23" : "2026-12-22",
        }),
        receipt: () => ({
          status: { ...xishuStatus(true), today: "2026-12-23" },
          record: { amount: "99" },
        }),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET /api/v1/activities",
      "POST /api/v1/activities/check-in",
      "GET /api/v1/activities",
    ])
    expect(result).toMatchObject({
      kind: "executed",
      siteDay: "2026-12-22",
      result: { status: "uncertain" },
    })
    expect(result).not.toHaveProperty("result.awards")
    if (result.kind === "executed")
      expect(
        canAutomaticallyRetryCheckinResult(result.result, result.methodId),
      ).toBe(false)
  })

  it.each([
    [{ amount: "0", bonus_spins_delta: 3 }, ["record.bonus_spins_delta"]],
    [{ amount: "0", bonus_spins_delta: 0 }, ["record.amount"]],
    [{ amount: "-1", bonus_spins_delta: 1.5 }, []],
    [undefined, []],
  ] as const)(
    "retains only the grant reported by the activity record %j",
    async (record, ids) => {
      const { result } = await executeHttpScenario(
        {
          ...xishuProtocol,
          receipt: () => ({ status: xishuStatus(true), record }),
        },
        SCENARIOS.Healthy,
      )
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "success" },
      })
      if (result.kind === "executed")
        expect(result.result.awards?.map((award) => award.id) ?? []).toEqual(
          ids,
        )
    },
  )

  it.each([
    ["duplicate", "2026-12-22"],
    ["duplicate", "2026-12-23"],
    ["lost", "2026-12-22"],
    ["lost", "2026-12-23"],
    ["confirmed", "2026-12-22"],
  ] as const)(
    "distinguishes a %s receipt from observed completion on verification for %s",
    async (receipt, day) => {
      let verifying = false
      const confirmed = receipt === "confirmed"
      const { trace } = await withHttpSite(
        {
          ...xishuProtocol,
          receipt: () =>
            confirmed
              ? {
                  ...xishuProtocol.receipt(),
                  status: { ...xishuStatus(true), today: "2026-12-22" },
                }
              : {},
          status: (checked) =>
            checked && !verifying
              ? {}
              : {
                  ...xishuStatus(checked),
                  today: verifying ? day : "2026-12-22",
                },
        },
        receipt === "duplicate" ? SCENARIOS.DuplicateClaim : SCENARIOS.Healthy,
        async (account) => {
          const { history } = await executeStoredCheckIn(account)
          expect(history.status).toBe(confirmed ? "success" : "uncertain")
          await autoCheckinStorage.updateStatus(() => ({
            patch: { perAccount: { [account.id]: history } },
          }))
          verifying = true
          const verify = async () => {
            const verification = await verifyAccountStatus(account.id, {
              clearRetryAlarm: vi.fn(),
              clearRetryAlarmAndState: vi.fn(),
              scheduleRetryAlarm: vi.fn(),
            })
            expect(verification).toMatchObject({
              outcome: "verified",
              verifiedStatus: "checked",
            })
            const status = await autoCheckinStorage.getStatus()
            const stored = status?.perAccount?.[account.id]
            if (day !== history.siteDay) {
              expect(stored).toEqual(history)
              return
            }
            if (confirmed) {
              expect(stored).toMatchObject({
                status: "success",
                messageKey: "autoCheckin:providerFallback.checkinSuccessful",
                awards: history.awards,
              })
              return
            }
            expect(stored).toMatchObject({
              status: "already_checked",
              messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
              siteDay: history.siteDay,
            })
            expect(stored?.awards).toBeUndefined()
          }
          await verify()
          await verify()
        },
      )
      expect(trace).toEqual([
        "GET /api/v1/activities",
        "POST /api/v1/activities/check-in",
        ...(confirmed ? [] : ["GET /api/v1/activities"]),
        "GET /api/v1/activities",
        "GET /api/v1/activities",
      ])
    },
  )

  it.each([
    ["same day", "already_checked"],
    ["next day", "uncertain"],
    ["unavailable", "uncertain"],
    ["not checked", "failed"],
  ] as const)(
    "verifies the day of an undated duplicate without replaying it (%s)",
    async (readback, expected) => {
      const { result, trace } = await withHttpSite(
        {
          ...xishuProtocol,
          status: (checked) => {
            if (checked && readback === "unavailable") return {}
            return {
              ...xishuStatus(checked && readback !== "not checked"),
              today:
                checked && readback === "next day"
                  ? "2026-12-23"
                  : "2026-12-22",
            }
          },
        },
        SCENARIOS.DuplicateClaim,
        executeStoredCheckIn,
      )
      expect(result.history).toMatchObject({
        status: expected,
        siteDay: "2026-12-22",
      })
      expect(result.history.awards).toBeUndefined()
      if (expected !== "already_checked")
        expect(result.history.retryable).toBe(false)
      if (readback === "next day")
        expect(result.saved).toMatchObject({
          today: "checked",
          evidence: { periodKey: "2026-12-23" },
        })
      expect(trace).toEqual([
        "GET /api/v1/activities",
        "POST /api/v1/activities/check-in",
        "GET /api/v1/activities",
      ])
    },
  )

  it.each([
    {
      participation_blocked: true,
      participation_notice: "Membership required",
    },
    { config: { enabled: false, checkin_enabled: true } },
    {
      config: { enabled: true, checkin_enabled: false, lottery_enabled: true },
    },
    { checked_in_today: "false" },
    { config: { enabled: true } },
    { today: "2026-02-30" },
  ])(
    "never submits for disabled or inconclusive activity status %j",
    async (fields) => {
      const { trace, result } = await executeHttpScenario(
        {
          ...xishuProtocol,
          status: () => ({ ...xishuStatus(false), ...fields }),
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual(["GET /api/v1/activities"])
      expect(result.kind).not.toBe("executed")
      if ("participation_notice" in fields)
        expect(result).toMatchObject({
          reason: "method_disabled",
          rawMessage: "Membership required",
        })
    },
  )

  it("records the admitted activity day and separates the grant from lottery spins", async () => {
    const { result, trace } = await executeHttpScenario(
      xishuProtocol,
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET /api/v1/activities",
      "POST /api/v1/activities/check-in",
    ])
    expect(result).toMatchObject({
      kind: "executed",
      siteDay: formatLocalDayKey(),
      result: {
        status: "success",
        awards: [
          {
            id: "record.amount",
            asset: { kind: "quota", displayLabel: "credits" },
            target: "wallet",
            fulfillment: "credited",
            amount: {
              value: "0.0123",
              source: { inputs: ["record.amount"] },
            },
          },
          {
            id: "record.bonus_spins_delta",
            asset: { kind: "quota", displayLabel: "spins" },
            target: "entitlement",
            fulfillment: "credited",
            amount: {
              value: "2",
              source: { inputs: ["record.bonus_spins_delta"] },
            },
          },
        ],
      },
      confirmation: { kind: "observed", status: { today: "checked" } },
    })
  })
})

describe("无限可能 seven-day check-in over HTTP", () => {
  const get = "GET /api/v1/user/daily-checkin"
  const post = "POST /api/v1/user/daily-checkin"

  it("accepts bare status and receipt objects but requires an available day before a direct claim", async () => {
    const { trace, result } = await withHttpSite(
      { ...wuxiankenengProtocol, unwrapped: true },
      SCENARIOS.Healthy,
      async (account) => {
        const context = executionContext()
        const missing = await wuxiankenengProvider.checkIn(account, context)
        const claim = async () => {
          const statusProof = await wuxiankenengProvider.getStatus!({
            account,
            observedAt: Date.now(),
          })
          if (statusProof?.outcome !== "known")
            throw new Error("Expected campaign status")
          return wuxiankenengProvider.checkIn(account, {
            ...context,
            statusProof,
          })
        }
        return { missing, first: await claim(), repeat: await claim() }
      },
    )
    const unavailable = { status: "failed", reasonCode: "status_unavailable" }
    expect(result.missing).toMatchObject(unavailable)
    expect(result.first).toMatchObject({
      status: "success",
      awards: [{ amount: { value: "0.37" } }],
    })
    expect(result.repeat).toMatchObject(unavailable)
    expect(trace).toEqual([get, post, get])
  })

  it.each([{ state: "claimed" }, { state: "available", credited: true }])(
    "rechecks an inconsistent receipt %j without inventing credit",
    async (receipt) => {
      const { trace, result } = await executeHttpScenario(
        {
          ...wuxiankenengProtocol,
          receipt: () => ({ ...receipt, amount_cents: 37 }),
          status: (claimed) => ({ state: claimed ? "completed" : "available" }),
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([get, post, get])
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "uncertain" },
        retryable: false,
      })
      expect(result).not.toHaveProperty("result.awards")
    },
  )

  it("retains campaign completion without inferring today's grant after a lost final receipt", async () => {
    const { trace, result } = await withHttpSite(
      {
        ...wuxiankenengProtocol,
        status: (claimed) =>
          claimed
            ? { state: "completed", days_claimed: 7 }
            : { state: "available", days_claimed: 6 },
        receipt: () => ({}),
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace).toEqual([get, post, get])
    expect(result.history).toMatchObject({
      status: "uncertain",
      messageKey: "autoCheckin:methods.wuxiankeneng.completed",
      reconciliation: "unknown",
      retryable: false,
    })
    expect(result.history.awards).toBeUndefined()
    expect(result.saved).toMatchObject({
      availability: "disabled",
      campaignEnd: "completed",
    })
    expect(result.saved).not.toHaveProperty("today")
    expect(result.eligible).toBe(false)
  })

  function executeAcrossMidnight(
    nextState: string,
    receipt: unknown = {},
    rollover: "beforeDispatch" | "afterDispatch" = "afterDispatch",
  ) {
    const clock = vi
      .spyOn(Date, "now")
      .mockReturnValue(Date.parse("2026-12-17T23:59:59+08:00"))
    if (rollover === "beforeDispatch") {
      // Admission saves the GET first. The provider then rechecks the account
      // immediately before submitting, which can finish on a different day.
      const prepare =
        accountCheckInState.prepareAccountForSelectedCheckIn.bind(
          accountCheckInState,
        )
      vi.spyOn(accountCheckInState, "prepareAccountForSelectedCheckIn")
        .mockImplementationOnce(prepare)
        .mockImplementationOnce(async (...args) => {
          const account = await prepare(...args)
          clock.mockReturnValue(Date.parse("2026-12-18T00:00:00.500+08:00"))
          return account
        })
    }
    return withHttpSite(
      {
        ...wuxiankenengProtocol,
        status: (claimed) => ({ state: claimed ? nextState : "available" }),
        receipt: () => {
          clock.mockReturnValue(Date.parse("2026-12-18T00:00:01+08:00"))
          return receipt
        },
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
  }

  it.each([
    ["claimed", "checked"],
    ["available", "not_checked"],
  ])(
    "does not settle a lost claim using the next day's %s status",
    async (state, today) => {
      const { trace, result } = await executeAcrossMidnight(state)
      expect(trace).toEqual([get, post, get])
      expect(result.history).toMatchObject({
        status: "uncertain",
        siteDay: "2026-12-17",
        resetTimeZone: "Asia/Shanghai",
        reconciliation: "unavailable",
        retryable: false,
      })
      expect(result.history.messageParams).toBeUndefined()
      expect(result.history.awards).toBeUndefined()
      expect(result.saved).toMatchObject({ today })
      expect(result.saved).not.toHaveProperty("campaignEnd")
    },
  )

  it.each(["completed", "missed"] as const)(
    "keeps %s separate from the lost claim across Beijing midnight",
    async (campaignEnd) => {
      const { trace, result } = await executeAcrossMidnight(campaignEnd)
      expect(trace).toEqual([get, post, get])
      expect(result.history).toMatchObject({
        status: "uncertain",
        siteDay: "2026-12-17",
        resetTimeZone: "Asia/Shanghai",
        timestamp: Date.now(),
        messageKey: `autoCheckin:methods.wuxiankeneng.${campaignEnd}`,
        messageParams: { day: "2026-12-17" },
        reconciliation: "unavailable",
        retryable: false,
      })
      expect(result.history.awards).toBeUndefined()
      expect(result.saved).toMatchObject({
        availability: "disabled",
        campaignEnd,
        evidence: { source: "probe", observedAt: Date.now() },
      })
      expect(result.saved).not.toHaveProperty("today")
      expect(result.eligible).toBe(false)
    },
  )

  it.each([
    ["afterDispatch", "2026-12-17"],
    ["beforeDispatch", "2026-12-18"],
  ] as const)(
    "dates credited rewards by dispatch when Beijing midnight falls %s",
    async (rollover, siteDay) => {
      const { trace, result } = await executeAcrossMidnight(
        "available",
        wuxiankenengProtocol.receipt(),
        rollover,
      )
      expect(trace).toEqual([get, post, get])
      expect(result.history).toMatchObject({
        status: "success",
        siteDay,
        resetTimeZone: "Asia/Shanghai",
        timestamp: Date.now(),
        awards: [{ amount: { value: "0.37" } }],
      })
      expect(result.history.messageParams).toBeUndefined()
      expect(result.saved).toMatchObject({
        today: "not_checked",
        evidence: { source: "probe", observedAt: Date.now() },
      })
      expect(result.eligible).toBe(true)
    },
  )

  it("reads the new day before saving a duplicate receipt across Beijing midnight", async () => {
    const { trace, result } = await executeAcrossMidnight("available", {
      state: "claimed",
      credited: false,
      amount_cents: 50,
    })
    expect(trace).toEqual([get, post, get])
    expect(result.history).toMatchObject({
      status: "already_checked",
      siteDay: "2026-12-17",
      resetTimeZone: "Asia/Shanghai",
      timestamp: Date.now(),
      messageKey: "autoCheckin:methods.wuxiankeneng.alreadyCheckedOn",
      messageParams: { day: "2026-12-17" },
    })
    expect(result.history.awards).toBeUndefined()
    expect(result.saved).toMatchObject({
      today: "not_checked",
      evidence: { source: "probe", observedAt: Date.now() },
    })
    expect(result.eligible).toBe(true)
  })

  it("describes a same-day duplicate as the site's reply to the attempt", async () => {
    vi.spyOn(Date, "now").mockReturnValue(
      Date.parse("2026-12-18T00:00:01+08:00"),
    )
    const { trace, result } = await withHttpSite(
      {
        ...wuxiankenengProtocol,
        receipt: () => ({ state: "claimed", credited: false }),
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace).toEqual([get, post])
    expect(result.history).toMatchObject({
      status: "already_checked",
      siteDay: "2026-12-18",
      messageKey: "autoCheckin:methods.wuxiankeneng.alreadyCheckedOn",
      messageParams: { day: "2026-12-18" },
    })
    expect(result.history.awards).toBeUndefined()
    expect(result.saved).toMatchObject({ today: "checked" })
  })

  it("dates a duplicate by dispatch when account revalidation crosses Beijing midnight", async () => {
    const { trace, result } = await executeAcrossMidnight(
      "claimed",
      { state: "claimed", credited: false },
      "beforeDispatch",
    )
    expect(trace).toEqual([get, post, get])
    expect(result.history).toMatchObject({
      status: "already_checked",
      siteDay: "2026-12-18",
      resetTimeZone: "Asia/Shanghai",
      timestamp: Date.now(),
      messageKey: "autoCheckin:methods.wuxiankeneng.alreadyCheckedOn",
      messageParams: { day: "2026-12-18" },
    })
    expect(result.history.awards).toBeUndefined()
    expect(result.saved).toMatchObject({
      today: "checked",
      evidence: { observedAt: Date.now() },
    })
    expect(result.eligible).toBe(false)
  })

  it.each(["completed", "missed"])(
    "keeps a lost receipt pending on the dispatch day when revalidation crosses midnight before %s",
    async (campaignEnd) => {
      const { trace, result } = await executeAcrossMidnight(
        campaignEnd,
        {},
        "beforeDispatch",
      )
      expect(trace).toEqual([get, post, get])
      expect(result.history).toMatchObject({
        status: "uncertain",
        siteDay: "2026-12-18",
        messageKey: `autoCheckin:methods.wuxiankeneng.${campaignEnd}`,
        retryable: false,
      })
      expect(result.history.messageParams).toBeUndefined()
      expect(result.history.awards).toBeUndefined()
      expect(result.saved).toMatchObject({
        availability: "disabled",
        campaignEnd,
      })
      expect(result.saved).not.toHaveProperty("today")
      expect(result.eligible).toBe(false)
    },
  )

  it("does not infer today's grant from a campaign that may have ended days ago", async () => {
    const { result } = await withHttpSite(
      {
        ...wuxiankenengProtocol,
        status: () => ({ state: "completed", days_claimed: 7 }),
      },
      SCENARIOS.Healthy,
      async (account) => {
        const checkIn = await refreshSelectedStatus({
          account,
          config: account.checkIn,
          siteType: account.site_type,
        })
        return {
          status:
            checkIn.methodKnowledge.methods[wuxiankenengProtocol.methodId]
              ?.status,
          snapshot: buildAutoCheckinAccountSnapshot(
            { ...account, checkIn },
            "Campaign",
          ),
        }
      },
    )
    expect(result.status).toMatchObject({
      outcome: "known",
      availability: "disabled",
    })
    expect(result.status).not.toHaveProperty("today")
    expect(result.snapshot).toMatchObject({
      skipReason: "method_disabled",
      campaignEnd: "completed",
    })
    expect(result.snapshot.isCheckedInToday).toBeUndefined()
  })
  it.each(["completed", "missed"])(
    "leaves the %s campaign disabled",
    async (state) => {
      const { trace, result } = await executeHttpScenario(
        {
          ...wuxiankenengProtocol,
          status: () => ({ state }),
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([get])
      expect(result).toMatchObject({
        kind: "skipped",
        reason: "method_disabled",
        messageKey: `autoCheckin:methods.wuxiankeneng.${state}`,
      })
    },
  )

  it.each([{ state: "unknown" }, { enabled: true, checked_today: false }])(
    "rejects unfamiliar status %j before claiming",
    async (data) => {
      const { trace, result } = await executeHttpScenario(
        {
          ...wuxiankenengProtocol,
          status: () => data,
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([get])
      expect(result.kind).not.toBe("executed")
    },
  )

  it("counts the last credit in native units even if the campaign ends on this claim", async () => {
    const { trace, result } = await executeHttpScenario(
      {
        ...wuxiankenengProtocol,
        receipt: () => ({
          state: "completed",
          credited: true,
          amount_cents: 37,
        }),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([get, post])
    expect(result).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            amount: { value: "0.37" },
            asset: { kind: "quota", id: "wuxiankeneng:balance-credit" },
            fulfillment: "credited",
            restrictions: ["non-withdrawable"],
          },
        ],
      },
    })
  })

  it.each([
    [
      { state: "claimed", credited: false, amount_cents: 50 },
      "already_checked",
    ],
    [{ state: "claimed", credited: true }, "success"],
    [{ state: "claimed", credited: true, amount_cents: -1 }, "success"],
  ] as const)(
    "does not invent a new grant amount for %j",
    async (receipt, status) => {
      const { trace, result } = await executeHttpScenario(
        {
          ...wuxiankenengProtocol,
          receipt: () => receipt,
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([get, post])
      expect(result).toMatchObject({ kind: "executed", result: { status } })
      expect(result).not.toHaveProperty("result.awards")
    },
  )

  it("rechecks an ambiguous receipt without queuing a replay when confirmation fails", async () => {
    const { trace, result } = await executeHttpScenario(
      {
        ...wuxiankenengProtocol,
        receipt: () => ({}),
        status: (checked) =>
          checked ? {} : wuxiankenengProtocol.status(false),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([get, post, get])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "uncertain" },
      retryable: false,
    })
    expect(result).not.toHaveProperty("result.awards")
  })
})

describe("Gogogo daily check-in over HTTP", () => {
  it("keeps the server date when the first status read already confirms completion", async () => {
    const { result } = await executeHttpScenario(
      {
        ...gogogoProtocol,
        status: () => ({ ...gogogoStatus(true), check_in_date: "2026-12-17" }),
      },
      SCENARIOS.Healthy,
    )
    expect(result).toMatchObject({
      kind: "skipped",
      reason: "already_checked",
      siteDay: "2026-12-17",
    })
  })
  it.each([
    ["fresh grant", false, "lagging", "checked", "2026-12-17"],
    ["duplicate", true, "unavailable", "checked", "2026-12-17"],
    ["reset before receipt", false, "new day", "not_checked", "2026-12-18"],
    [
      "another check-in after reset",
      true,
      "new day checked",
      "checked",
      "2026-12-18",
    ],
  ] as const)(
    "saves the server date independently of the device day for %s",
    async (_, duplicate, readback, today, periodKey) => {
      const day = "2026-12-17"
      const deviceTime = new Date(2026, 11, 18, 1).getTime()
      const clock = vi.spyOn(Date, "now").mockReturnValue(deviceTime)
      const { result, trace } = await withHttpSite(
        {
          ...gogogoProtocol,
          status: (claimed) => {
            if (claimed && readback === "unavailable") return {}
            return {
              ...gogogoStatus(claimed && readback === "new day checked"),
              check_in_date: claimed ? periodKey : day,
            }
          },
          receipt: () => {
            clock.mockReturnValue(deviceTime + 1000)
            return {
              ...gogogoProtocol.receipt(),
              already_checked_in: duplicate,
              check_in_date: day,
            }
          },
        },
        SCENARIOS.Healthy,
        executeStoredCheckIn,
      )
      const expectedStatus = {
        today,
        evidence: {
          periodKey,
          source: periodKey === day ? "execution" : "probe",
        },
      }
      if (readback === "unavailable") {
        expect(result.saved).toMatchObject({
          outcome: "unknown",
          lastKnown: expectedStatus,
        })
        expect(result.display).toMatchObject({
          kind: "failed",
          lastKnown: expectedStatus,
        })
        expect(result.eligible).toBe(true)
      } else expect(result.saved).toMatchObject(expectedStatus)
      expect(result.history).toMatchObject({
        status: duplicate ? "already_checked" : "success",
        siteDay: day,
        accountStateDurability: "persisted",
      })
      expect(trace.filter((request) => request.startsWith("POST"))).toEqual([
        "POST /api/v1/check-in",
      ])
    },
  )

  it("saves a newer server day even when both probes share the same millisecond", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.now())
    let reads = 0
    const { trace, result } = await withHttpSite(
      {
        ...gogogoProtocol,
        status: () => {
          const nextDay = reads++ > 0
          return {
            ...gogogoStatus(nextDay),
            check_in_date: nextDay ? "2026-12-18" : "2026-12-17",
          }
        },
      },
      SCENARIOS.Healthy,
      executeStoredCheckIn,
    )
    expect(trace).toEqual([
      "GET /api/v1/check-in/status",
      "GET /api/v1/check-in/status",
    ])
    expect(result.history).toMatchObject({
      status: "skipped",
      reasonCode: "status_unavailable",
      siteDay: "2026-12-17",
    })
    expect(result.saved).toMatchObject({
      today: "checked",
      evidence: { source: "probe", periodKey: "2026-12-18" },
    })
  })

  it("rejects direct claims with missing or undated admission evidence", async () => {
    const { trace, result } = await withHttpSite(
      gogogoProtocol,
      SCENARIOS.Healthy,
      async (account) => {
        const context = executionContext()
        return [
          await gogogoProvider.checkIn(account, context),
          await gogogoProvider.checkIn(account, {
            ...context,
            statusProof: {
              outcome: "known",
              availability: "enabled",
              today: "not_checked",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          }),
        ]
      },
    )
    expect(trace).toEqual([])
    for (const outcome of result)
      expect(outcome).toMatchObject({
        status: "failed",
        reasonCode: "status_unavailable",
      })
  })

  it.each([
    ["account intent changes", "account_unavailable"],
    ["the device day expires", "status_unavailable"],
  ] as const)(
    "blocks dispatch when %s after the final status read",
    async (change, reasonCode) => {
      const clock = vi
        .spyOn(Date, "now")
        .mockReturnValue(new Date(2026, 11, 17, 23, 59, 59).getTime())
      let reads = 0
      const { trace, result } = await withHttpSite(
        {
          ...gogogoProtocol,
          status: (checked) => {
            reads++
            return gogogoStatus(checked)
          },
        },
        SCENARIOS.Healthy,
        async (account) => {
          const proof = await gogogoProvider.getStatus!({
            account,
            observedAt: Date.now(),
          })
          if (proof?.outcome !== "known")
            throw new Error("Expected dated admission")
          return gogogoProvider.checkIn(account, {
            ...executionContext(),
            statusProof: proof,
            beforeRecoveredMutation: async () => {
              if (reads < 2) return true
              if (change === "account intent changes") return false
              clock.mockReturnValue(new Date(2026, 11, 18).getTime())
              return true
            },
          })
        },
      )
      expect(trace).toEqual([
        "GET /api/v1/check-in/status",
        "GET /api/v1/check-in/status",
      ])
      expect(result).toMatchObject({
        status: "failed",
        reasonCode,
      })
    },
  )

  it("discovers the read-only streak and makeup status without a timezone or Turnstile flag", async () => {
    const { result, trace } = await withHttpSite(
      gogogoProtocol,
      SCENARIOS.Healthy,
      discover,
    )
    expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: "gogogo:daily-checkin",
    })
    expect(result.config.selection).toEqual({
      mode: "automatic",
      methodId: "gogogo:daily-checkin",
    })
    expect(result.statuses?.[gogogoProtocol.methodId]).toMatchObject({
      availability: "enabled",
      today: "not_checked",
    })
  })

  it("does not renew credentials or open a browser during an unauthorized probe", async () => {
    const { result, trace, browserRecovery } = await withHttpSite(
      gogogoProtocol,
      SCENARIOS.Renew,
      (account) =>
        discoverCheckInMethods({
          account,
          config: buildCheckInConfig(),
          methodIds: [gogogoProtocol.methodId],
        }),
    )
    expect(trace).toEqual(["GET /api/v1/check-in/status"])
    expect(browserRecovery).not.toHaveBeenCalled()
    expect(result.detections[gogogoProtocol.methodId]?.outcome).toBe("unknown")
  })

  it.each([
    ["disabled", { enabled: false }, skipReasons.MethodDisabled],
    [
      "Linxi challenge",
      { turnstile_required: true },
      skipReasons.StatusUnavailable,
    ],
    [
      "Linxi without a challenge",
      { turnstile_required: false },
      skipReasons.StatusUnavailable,
    ],
    ["partial", { makeup_enabled: undefined }, skipReasons.StatusUnavailable],
    [
      "malformed day",
      { check_in_date: "2026-02-30" },
      skipReasons.StatusUnavailable,
    ],
  ] as const)("never posts for a %s response", async (_, fields, reason) => {
    const { result, trace } = await executeHttpScenario(
      {
        ...gogogoProtocol,
        status: () => ({ ...gogogoStatus(false), ...fields }),
      },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual(["GET /api/v1/check-in/status"])
    expect(result).toMatchObject({
      kind:
        reason === skipReasons.MethodDisabled
          ? resultKinds.Skipped
          : resultKinds.Blocked,
      reason,
    })
  })

  it.each([
    [
      "a new day",
      { check_in_date: "2026-12-18" },
      { status: "skipped", reasonCode: "status_unavailable" },
    ],
    [
      "a disabled method",
      { enabled: false },
      { status: "failed", reasonCode: "method_disabled" },
    ],
    [
      "a completed check-in",
      { checked_in_today: true },
      { status: "already_checked" },
    ],
  ] as const)(
    "does not submit when the final status shows %s",
    async (_, changed, outcome) => {
      let reads = 0
      const { result, trace } = await executeHttpScenario(
        {
          ...gogogoProtocol,
          status: () => ({
            ...gogogoStatus(false),
            check_in_date: "2026-12-17",
            ...(reads++ ? changed : {}),
          }),
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([
        "GET /api/v1/check-in/status",
        "GET /api/v1/check-in/status",
      ])
      expect(result).toMatchObject({
        kind: "executed",
        result: outcome,
        confirmation: { kind: "observed" },
      })
      expect(result).not.toHaveProperty("result.awards")
    },
  )

  it("submits one bodyless claim and retains only the reported grant without inventing a currency", async () => {
    const { result, trace } = await executeHttpScenario(
      gogogoProtocol,
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET /api/v1/check-in/status",
      "GET /api/v1/check-in/status",
      "POST /api/v1/check-in",
      "GET /api/v1/check-in/status",
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: {
        status: "success",
        awards: [
          {
            id: "reward_amount",
            asset: { kind: "unknown" },
            amount: {
              value: "12",
              source: {
                operation: "/api/v1/check-in",
                inputs: ["reward_amount"],
              },
            },
          },
        ],
      },
    })
  })

  it.each([
    [false, "success"],
    [true, "already_checked"],
  ] as const)(
    "keeps the receipt day for a late claim (duplicate=%s)",
    async (duplicate, outcome) => {
      const day = "2026-12-17"
      const clock = vi
        .spyOn(Date, "now")
        .mockReturnValue(new Date(2026, 11, 17, 23, 59, 59).getTime())
      const { result } = await executeHttpScenario(
        {
          ...gogogoProtocol,
          status: (claimed) => ({
            ...gogogoStatus(false),
            check_in_date: claimed ? "2026-12-18" : day,
          }),
          receipt: () => {
            clock.mockReturnValue(new Date(2026, 11, 18, 0, 0, 1).getTime())
            return {
              ...gogogoProtocol.receipt(),
              check_in_date: day,
              already_checked_in: duplicate,
            }
          },
        },
        SCENARIOS.Healthy,
      )
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: outcome },
        siteDay: day,
        confirmation: {
          kind: "observed",
          status: {
            today: "not_checked",
            evidence: { periodKey: "2026-12-18" },
          },
        },
      })
    },
  )

  it.each([
    [true, "checked"],
    [false, "not_checked"],
  ] as const)(
    "records the new day's status (%s) without settling yesterday's lost claim",
    async (today, expected) => {
      const { result, trace } = await executeHttpScenario(
        {
          ...gogogoProtocol,
          status: (claimed) =>
            claimed
              ? { ...gogogoStatus(today), check_in_date: "2026-12-18" }
              : { ...gogogoStatus(false), check_in_date: "2026-12-17" },
          receipt: () => ({}),
        },
        SCENARIOS.Healthy,
      )
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "uncertain", reconciliation: "unavailable" },
        retryable: false,
        confirmation: {
          kind: "observed",
          status: { today: expected, evidence: { periodKey: "2026-12-18" } },
        },
      })
      expect(result).not.toHaveProperty("result.awards")
      expect(trace.filter((request) => request.startsWith("POST"))).toEqual([
        "POST /api/v1/check-in",
      ])
    },
  )

  it("does not count the reward echoed by a duplicate receipt as a fresh grant", async () => {
    const { result, trace } = await executeHttpScenario(
      {
        ...gogogoProtocol,
        receipt: () => ({
          ...gogogoStatus(true),
          already_checked_in: true,
          reward_amount: 10,
          balance_after: 30,
        }),
      },
      SCENARIOS.DuplicateClaim,
    )
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "already_checked" },
    })
    expect(result).not.toHaveProperty("result.awards")
    expect(trace).toEqual([
      "GET /api/v1/check-in/status",
      "GET /api/v1/check-in/status",
      "POST /api/v1/check-in",
      "GET /api/v1/check-in/status",
    ])
  })

  it.each([
    ["incomplete", () => ({ checked_in_today: true, reward_amount: 10 })],
    [
      "different day",
      () => ({ ...gogogoProtocol.receipt(), check_in_date: "2000-01-01" }),
    ],
  ] as const)(
    "reads back an ambiguous receipt (%s) and never queues a repeated claim if readback fails",
    async (_, receipt) => {
      const { result, trace } = await executeHttpScenario(
        {
          ...gogogoProtocol,
          status: (checked) => (checked ? {} : gogogoStatus(false)),
          receipt,
        },
        SCENARIOS.Healthy,
      )
      expect(trace).toEqual([
        "GET /api/v1/check-in/status",
        "GET /api/v1/check-in/status",
        "POST /api/v1/check-in",
        "GET /api/v1/check-in/status",
      ])
      expect(result).toMatchObject({
        kind: "executed",
        result: { status: "uncertain" },
      })
      expect(result).not.toHaveProperty("result.awards")
      if (result.kind === resultKinds.Executed)
        expect(
          canAutomaticallyRetryCheckinResult(result.result, result.methodId),
        ).toBe(false)
    },
  )
})

describe("Sub2API sibling status routes", () => {
  const chatflows = getStatusProtocol(
    AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn,
  )
  const denxio = getStatusProtocol(AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn)
  const path = denxio.statusPath

  it.each([
    { path, status: 404, body: {} },
    { path, status: 404, body: { message: "Not found" } },
    { path, status: 404, body: { code: 404, message: "Not found" } },
    { path, status: 405, body: {} },
    { path, status: 405, body: { message: "Not allowed" } },
    { path, status: 405, body: { code: 404, message: "Not found" } },
    { status: 404, body: {} },
    { status: 405, body: { message: "Not allowed" } },
  ])(
    "selects the confirmed calendar with sibling response %j",
    async (siblingResponse) => {
      const { trace, result, browserRecovery } = await withHttpSite(
        { ...chatflows, siblingResponse },
        SCENARIOS.Healthy,
        discover,
      )
      expect(trace).toContain(`GET ${path}`)
      expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
      expect(browserRecovery).not.toHaveBeenCalled()
      expect(result.detections[denxio.methodId]?.outcome).toBe(
        CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
      )
      expect(result.decision).toEqual({
        outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Resolved,
        methodId: chatflows.methodId,
      })
      expect(result.config.selection.methodId).toBe(chatflows.methodId)
    },
  )

  it.each([404, 405])(
    "defaults new accounts to off when every route returns HTTP %i",
    async (status) => {
      const missing = { status, body: {} }
      const { result } = await withHttpSite(
        { ...chatflows, statusFailure: missing, siblingResponse: missing },
        SCENARIOS.Healthy,
        discover,
      )
      for (const [id, detection] of Object.entries(result.detections))
        expect(detection.outcome, id).toBe(
          CHECK_IN_METHOD_DETECTION_OUTCOMES.Unsupported,
        )
      expect(result.decision.outcome).toBe(
        CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unsupported,
      )
      expect(result.config.selection.methodId).toBeUndefined()
      const draft = {
        siteType: SITE_TYPES.SUB2API,
        currentAutomaticExecutionEnabled: true,
        checkIn: result.config,
      }
      expect(
        resolveNewAccountAutomaticExecutionEnabled({
          ...draft,
          userPreferenceChanged: false,
        }),
      ).toBe(false)
      expect(
        resolveNewAccountAutomaticExecutionEnabled({
          ...draft,
          userPreferenceChanged: true,
        }),
      ).toBe(true)
    },
  )

  it.each([
    { status: 200, body: {} },
    { status: 200, body: { code: 404, message: "Not found" } },
    { status: 401, body: { code: "INVALID_TOKEN", message: "Invalid token" } },
    { status: 403, body: {} },
    { status: 429, body: {} },
    { status: 503, body: { message: "404" } },
  ])(
    "keeps a genuinely inconclusive sibling unresolved for %j",
    async (response) => {
      const { result, trace, browserRecovery } = await withHttpSite(
        { ...chatflows, siblingResponse: { path, ...response } },
        SCENARIOS.Healthy,
        discover,
      )
      expect(result.decision).toEqual({
        outcome: CHECK_IN_DISCOVERY_DECISION_OUTCOMES.Unknown,
        matchedMethodIds: [chatflows.methodId],
        unknownMethodIds: [denxio.methodId],
      })
      expect(result.config.selection.methodId).toBeUndefined()
      expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
      expect(browserRecovery).not.toHaveBeenCalled()
    },
  )

  it("preserves a manual choice even when its route is absent and a sibling matches", async () => {
    const config = buildCheckInConfig({
      automaticExecutionEnabled: true,
      selection: {
        mode: CHECK_IN_SELECTION_MODES.Manual,
        methodId: denxio.methodId,
      },
    })
    const { result } = await withHttpSite(
      { ...chatflows, siblingResponse: { status: 404, body: {} } },
      SCENARIOS.Healthy,
      (account) => discoverCheckInMethods({ account, config }),
    )
    expect(result.decision).toMatchObject({ methodId: chatflows.methodId })
    expect(result.config.selection).toEqual(config.selection)
    expect(result.config.automaticExecutionEnabled).toBe(true)
  })

  it("reconciles a JSON 404 after a claim even when GET and POST share the path", async () => {
    const loxo = getStatusProtocol(AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn)
    const { result, trace } = await executeHttpScenario(
      { ...loxo, claimFailure: { status: 404, body: {} } },
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([
      "GET /api/v1/user/check-in",
      "POST /api/v1/user/check-in",
      "GET /api/v1/user/check-in",
    ])
    expect(result).toMatchObject({
      kind: resultKinds.Executed,
      result: { status: "failed", reconciliation: "not_checked" },
    })
  })

  it("keeps a malformed 404 inconclusive during a selected status refresh", async () => {
    const { result } = await withHttpSite(
      { ...denxio, statusFailure: { status: 404, body: {} } },
      SCENARIOS.Healthy,
      (account) =>
        refreshSelectedStatus({
          account,
          config: account.checkIn,
          siteType: account.site_type,
        }),
    )
    expect(result.methodKnowledge.methods[denxio.methodId]).toMatchObject({
      detection: { outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched },
      status: { outcome: CHECK_IN_METHOD_STATUS_OUTCOMES.Unknown },
    })
  })
})

describe("Linxi protocol discovery over HTTP", () => {
  it("selects Linxi by its status response on a new origin", async () => {
    const { trace, result } = await withHttpSite(
      linxiProtocol,
      SCENARIOS.Healthy,
      discover,
    )

    expect(trace).toContain("GET /api/v1/check-in/status")
    expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn,
    })
  })

  it("keeps a verified existing method selectable when the Linxi probe is inconclusive", async () => {
    const pro = protocols.find(
      ({ methodId }) =>
        methodId === AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    )!
    const { trace, result } = await withHttpSite(
      pro,
      SCENARIOS.UnrelatedLinxiStatus,
      discover,
    )

    expect(trace).toContain("GET /api/v1/check-in/status")
    expect(
      result.detections[AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn],
    ).toMatchObject({
      outcome: "unknown",
      reason: "invalid_response",
    })
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn,
    })
  })
})

describe("TokenFuture protocol discovery over HTTP", () => {
  const vc = protocols.find(
    ({ methodId }) => methodId === AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn,
  )!
  const tokenFuture = protocols.find(
    ({ methodId }) =>
      methodId === AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn,
  )!

  it.each([
    { native: vc, sibling: tokenFuture },
    { native: tokenFuture, sibling: vc },
  ])(
    "selects $native.name even when both methods read checked_in",
    async ({ native, sibling }) => {
      const { trace, result } = await withHttpSite(
        native,
        SCENARIOS.Healthy,
        discover,
      )

      expect(result.detections[sibling.methodId]).toMatchObject({
        outcome: "unsupported",
      })
      expect(result.decision).toEqual({
        outcome: "resolved",
        methodId: native.methodId,
      })
      expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
    },
  )

  it("keeps both methods inconclusive for a hybrid calendar response", async () => {
    const { trace, result } = await withHttpSite(
      {
        ...vc,
        status: (checked) => ({
          ...vc.status(checked),
          ...tokenFuture.status(checked),
        }),
      },
      SCENARIOS.Healthy,
      discover,
    )

    for (const { methodId } of [vc, tokenFuture]) {
      expect(result.detections[methodId]).toMatchObject({
        outcome: "unknown",
        reason: "invalid_response",
      })
    }
    expect(trace.every((request) => request.startsWith("GET "))).toBe(true)
  })

  it.each([
    SCENARIOS.UnrelatedTokenFutureStatus,
    SCENARIOS.UnavailableTokenFutureStatus,
  ] as const)("keeps verified Loxo selectable with %s", async (scenario) => {
    const loxo = getStatusProtocol(AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn)
    const { trace, result } = await withHttpSite(loxo, scenario, discover)

    expect(trace).toContain("GET /api/v1/user/checkin")
    expect(trace).toContain("GET /api/v1/user/check-in")
    expect(
      result.detections[AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn],
    ).toMatchObject({ outcome: "unknown" })
    expect(result.decision).toEqual({
      outcome: "resolved",
      methodId: AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn,
    })
  })
})

it("exercises first-request authentication for every registered Sub2API method", () => {
  const registered = Object.values(AUTO_CHECKIN_METHOD_DEFINITIONS)
    .filter((definition) =>
      definition.siteTypes.some((type) => type === SITE_TYPES.SUB2API),
    )
    .map((definition) => definition.id)
  expect(statusProtocols.map(({ methodId }) => methodId).sort()).toEqual(
    registered.sort(),
  )
})

describe.each(statusProtocols)("$name status over HTTP", (protocol) => {
  const get = `GET ${protocol.statusPath}`
  it.each([true, false])(
    "renews only for an explicit status verification (explicit=%s)",
    async (explicit) => {
      const { trace, result } = await withHttpSite(
        protocol,
        SCENARIOS.Renew,
        (account) =>
          refreshSelectedStatus({
            account,
            config: account.checkIn,
            siteType: account.site_type,
            ...(explicit
              ? {
                  verification: userCommandExecution(
                    PROTECTION_BYPASS_USER_COMMANDS.VerifyCheckinStatus,
                  ),
                }
              : {}),
          }),
      )
      expect(trace).toEqual(explicit ? [get, refresh, identity, get] : [get])
      expect(
        result.methodKnowledge.methods[protocol.methodId]?.status?.outcome,
      ).toBe(explicit ? "known" : "unknown")
    },
  )
  it("shares first-request renewal with confirmation of an imported selection", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.AlreadyChecked,
      true,
    )
    expect(trace).toEqual([get, refresh, identity, get, get])
    expect(result).toMatchObject({ kind: "skipped", reason: "already_checked" })
  })
  it("renews for the first check-in request and skips an already completed day", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.AlreadyChecked,
    )
    expect(trace).toEqual([get, refresh, identity, get])
    expect(result).toMatchObject({ kind: "skipped", reason: "already_checked" })
  })
})

describe.each(protocols)("$name check-in over HTTP", (protocol) => {
  const get = `GET ${protocol.statusPath}`
  const post = `POST ${protocol.claimPath}`
  const beforeClaim =
    protocol.methodId === AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn
      ? [get, "GET /api/v1/settings/public"]
      : protocol.methodId === gogogoProtocol.methodId
        ? [get]
        : []
  const afterClaim =
    protocol.methodId === openMindsProtocol.methodId ||
    protocol.methodId === AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn ||
    protocol.methodId === gugugaProtocol.methodId ||
    protocol.methodId === AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn ||
    protocol.methodId === AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn ||
    protocol.methodId === gogogoProtocol.methodId
      ? [get]
      : []
  it("reports authentication when a renewed imported selection is still rejected", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.RejectedAfterRotation,
      true,
    )
    expect(trace).toEqual([refresh, identity, get])
    expect(result).toMatchObject({
      kind: "skipped",
      reason: "authentication_required",
    })
  })
  it.each([
    [SCENARIOS.WrongIdentity, "skipped", "authentication_required"],
    [SCENARIOS.PersistenceFailure, "blocked", "account_unavailable"],
  ] as const)(
    "preserves the %s failure during imported method confirmation",
    async (scenario, kind, reason) => {
      const { trace, result } = await executeHttpScenario(
        protocol,
        scenario,
        true,
      )
      expect(trace).toEqual([get, refresh, identity])
      expect(result).toMatchObject({ kind, reason })
    },
  )
  it("recovers the first status read and sends the claim once", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.Renew,
    )
    expect(trace).toEqual([
      get,
      refresh,
      identity,
      get,
      ...beforeClaim,
      post,
      ...afterClaim,
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
  })
  it("stops credential recovery if the claim also receives a JWT rejection", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.PostUnauthorized,
    )
    expect(trace).toEqual([
      get,
      refresh,
      identity,
      get,
      ...beforeClaim,
      post,
      get,
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "authentication_required" },
    })
  })
  it("stops after one recovery if the renewed token still fails admission", async () => {
    const { trace, result, browserRecovery } = await executeHttpScenario(
      protocol,
      SCENARIOS.RejectedAfterRotation,
    )
    expect(trace).toEqual([refresh, identity, get])
    expect(browserRecovery).not.toHaveBeenCalled()
    expect(result).toMatchObject({
      kind: "skipped",
      reason: "authentication_required",
    })
  })
  it("sends no credential requests when the original token works", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.Healthy,
    )
    expect(trace).toEqual([get, ...beforeClaim, post, ...afterClaim])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "success" },
    })
  })
  it("does not start credential recovery on the claim after successful admission", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.ExpiresAtClaim,
    )
    expect(trace).toEqual([get, ...beforeClaim, post, get])
    expect(result).toMatchObject({
      kind: "executed",
      result: { status: "failed", reasonCode: "authentication_required" },
    })
  })
  it("reconciles a malformed 401 reply with the available status evidence", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.PostMalformedAfterGrant,
    )
    expect(trace).toEqual([
      get,
      refresh,
      identity,
      get,
      ...beforeClaim,
      post,
      get,
    ])
    expect(result).toMatchObject({
      kind: "executed",
      result:
        protocol.methodId === xishuProtocol.methodId ||
        protocol.methodId === AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn ||
        protocol.methodId === AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn
          ? {
              status: "already_checked",
              messageKey: "autoCheckin:providerFallback.alreadyCheckedToday",
            }
          : { status: "success" },
    })
    if (protocol.methodId === gugugaProtocol.methodId) {
      expect(result).toMatchObject({
        result: {
          awards: [
            {
              amount: {
                value: "0.08765432",
                source: { inputs: ["today_result.outcome.reward_balance"] },
              },
            },
          ],
        },
      })
    } else expect(result).not.toHaveProperty("result.awards")
  })
  it.each([SCENARIOS.Forbidden, SCENARIOS.RateLimited] as const)(
    "leaves authentication alone for a %s status",
    async (scenario) => {
      const { trace, result } = await executeHttpScenario(protocol, scenario)
      expect(trace).toEqual([get])
      expect(result.kind).not.toBe("executed")
    },
  )
  it("rejects a renewed credential belonging to another identity", async () => {
    const { trace, result } = await executeHttpScenario(
      protocol,
      SCENARIOS.WrongIdentity,
    )
    expect(trace).toEqual([get, refresh, identity])
    expect(result.kind).not.toBe("executed")
    expect(accountSub2ApiAuthSession.persistAuthUpdate).not.toHaveBeenCalled()
  })
})
