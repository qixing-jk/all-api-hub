/**
 * Persisted backup and synchronization contracts. Protocol splits add a new
 * ID instead of renaming an existing value.
 */
export const CHECK_IN_ROUTE_OVERRIDE_SOURCES = {
  /** Entered in the account dialog by the user. */
  Manual: "manual",
  /** Verified by a redetection probe against the deployment's own assets. */
  Discovery: "discovery",
} as const

export const AUTO_CHECKIN_METHOD_IDS = {
  NewApiDailyCheckIn: "new-api:daily-checkin",
  VeloeraDailyCheckIn: "veloera:daily-checkin",
  WongGongyiDailyCheckIn: "wong-gongyi:daily-checkin",
  AnyrouterDailyCheckIn: "anyrouter:daily-checkin",
  AgentRouterLoginCheckIn: "agentrouter:login-checkin",
  FreeGgDailyAllowance: "freegg:daily-allowance",
  VoApiV2DailyCheckIn: "voapi-v2:daily-checkin",
  Sub2ApiProDailyCheckIn: "sub2api-pro:daily-checkin",
  LinxiDailyCheckIn: "linxi:daily-checkin",
  GogogoDailyCheckIn: "gogogo:daily-checkin",
  GeniusProgrammerDailyCheckIn: "genius-programmer:daily-checkin",
  DenxioDailyCheckIn: "denxio:daily-checkin",
  XiaobaiCodeDailyCheckIn: "xiaobai-code:daily-checkin",
  NbapiDailyCheckIn: "nbapi:daily-checkin",
  WuxiankenengDailyCheckIn: "wuxiankeneng:daily-checkin",
  AiRouterDailyCheckIn: "ai-router:daily-checkin",
  ToolcodeDailyCheckIn: "toolcode:daily-checkin",
  HiyoDailyCheckIn: "hiyo:daily-checkin",
  YboDailyCheckIn: "ybo:daily-checkin",
  BizDecipherFreeCheckIn: "bizdecipher:free-checkin",
  ClawhudDailyCheckIn: "clawhud:daily-checkin",
  HuihuiDailyCheckIn: "huihui:daily-checkin",
  DaiguaDailyCheckIn: "daigua:daily-checkin",
  XiaoenDailyCheckIn: "xiaoen:daily-checkin",
  WeiwanDailyCheckIn: "weiwan:daily-checkin",
  LoxoDailyCheckIn: "loxo:daily-checkin",
  JarvisAiDailyCheckIn: "jarvisai:daily-checkin",
  SidruneDailyCheckIn: "sidrune:daily-checkin",
  FreeApiDailyCheckIn: "freeapi:daily-checkin",
  XingchiDailyCheckIn: "xingchi:daily-checkin",
  VcDailyCheckIn: "vc:daily-checkin",
  HanhegufeiDailyCheckIn: "hanhegufei:daily-checkin",
  TokenFutureDailyCheckIn: "tokenfuture:daily-checkin",
  NexaVlinksDailyCheckIn: "nexavlinks:daily-checkin",
  ChatflowsDailyCheckIn: "chatflows:daily-checkin",
  OmniAiDailyCheckIn: "omniai:daily-checkin",
  HqbDailyCheckIn: "hqb:daily-checkin",
  WorkBuddyDailyCheckIn: "workbuddy:daily-checkin",
  EmrankDailyCheckIn: "emrank:daily-checkin",
  RelayForDailyCheckIn: "relayfor:daily-checkin",
  DayaDailyCheckIn: "daya:daily-checkin",
  PmApiDailyCheckIn: "pmapi:daily-checkin",
  GugugaDailyCheckIn: "guguga:daily-checkin",
  OpenMindsDailyCheckIn: "openminds:daily-checkin",
  BaiApiDailyCheckIn: "bai-api:daily-checkin",
  ZdxjlDailyCheckIn: "zdxjl:daily-checkin",
  XishuApiDailyCheckIn: "xishuapi:daily-checkin",
  ApiKeyCasaDailyCheckIn: "apikey-casa:daily-checkin",
  HubwayDailyCheckIn: "hubway:daily-checkin",
  InfistarDailyCheckIn: "infistar:daily-checkin",
  XingyaDailyCheckIn: "xingya:daily-checkin",
  XmiaomDailyCheckIn: "xmiaom:daily-checkin",
  PmplanDailyCheckIn: "pmplan:daily-checkin",
  GptGodDailyCheckIn: "gptgod:daily-checkin",
  RouterParkDailyCheckIn: "routerpark:daily-checkin",
  KakouAiDailyCheckIn: "kakouai:daily-checkin",
  SuixiangDailyCheckIn: "suixiang:daily-checkin",
  LunaAiDailyCheckIn: "luna-ai:daily-checkin",
  A6ApiFreeTokenCheckIn: "a6api:free-token-checkin",
} as const

export const OAUTH_VERIFICATION_MESSAGE_KEY =
  "autoCheckin:providerFallback.oauthVerification"

export const AGENT_ROUTER_AUTHORIZATION_MESSAGES = {
  Verification: "autoCheckin:providerFallback.authorizationVerification",
  LegacyLinuxDoVerification: "autoCheckin:providerFallback.linuxDoVerification",
  Login: "autoCheckin:providerFallback.linuxDoLogin",
  Timeout: "autoCheckin:providerFallback.linuxDoTimeout",
} as const

export const JARVIS_AI_CHECK_IN_MESSAGE_KEYS = {
  Capped: "autoCheckin:providerJarvisAi.capped",
  Partial: "autoCheckin:providerJarvisAi.partial",
} as const

export const CHECK_IN_METHOD_UNKNOWN_REASON_CODES = {
  Network: "network",
  Timeout: "timeout",
  AuthenticationRequired: "authentication_required",
  PermissionDenied: "permission_denied",
  SourceUnavailable: "source_unavailable",
  IdentityMismatch: "identity_mismatch",
  InvalidResponse: "invalid_response",
  CredentialPersistenceFailed: "credential_persistence_failed",
} as const

export const CHECK_IN_METHOD_UNKNOWN_REASONS = [
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Network,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.Timeout,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.AuthenticationRequired,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.PermissionDenied,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.SourceUnavailable,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.IdentityMismatch,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.InvalidResponse,
  CHECK_IN_METHOD_UNKNOWN_REASON_CODES.CredentialPersistenceFailed,
] as const

export const CHECK_IN_PROVIDER_READINESS_REASONS = {
  AuthenticationRequired: "authentication_required",
  AccountDataMissing: "account_data_missing",
  CredentialsMissing: "credentials_missing",
} as const

/** Protocol specificity, independent of enablement or execution readiness. */
export const CHECK_IN_DISCOVERY_PRIORITIES = {
  Generic: 0,
  Specific: 1,
} as const
export const CHECK_IN_DISCOVERY_METADATA_MAX_HOSTS = 32

/** How an executable method uses account login, independently of API auth. */
export const CHECK_IN_ACCOUNT_LOGIN_MODES = {
  Login: "login",
  Session: "session",
  NativePage: "native-page",
} as const

export type CheckInAccountLoginMode =
  (typeof CHECK_IN_ACCOUNT_LOGIN_MODES)[keyof typeof CHECK_IN_ACCOUNT_LOGIN_MODES]

export const CHECK_IN_METHOD_DETECTION_OUTCOMES = {
  Matched: "matched",
  Unsupported: "unsupported",
  Unknown: "unknown",
} as const

export const CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES = {
  Probe: "probe",
  LegacyMigration: "legacy_migration",
  CompatibilityRegistration: "compatibility_registration",
} as const

export const CHECK_IN_METHOD_STATUS_OUTCOMES = {
  Known: "known",
  Unknown: "unknown",
} as const

export const CHECK_IN_METHOD_STATUS_EVIDENCE_SOURCES = {
  Probe: "probe",
  Execution: "execution",
  LegacyMigration: "legacy_migration",
} as const

export const CHECK_IN_CAMPAIGN_END_MESSAGES = {
  completed: "autoCheckin:methods.wuxiankeneng.completed",
  missed: "autoCheckin:methods.wuxiankeneng.missed",
} as const

/** Localizable explanations accepted from saved check-in status. */
export const CHECK_IN_AVAILABILITY_MESSAGE_KEYS = {
  MonthlyRechargeRequired: "autoCheckin:methods.stellaisle.monthlyRecharge",
  InfistarBlocked: "autoCheckin:methods.infistar.blocked",
  InfistarChecked: "autoCheckin:methods.infistar.checked",
  InfistarExhausted: "autoCheckin:methods.infistar.exhausted",
  InfistarManual: "autoCheckin:methods.infistar.manual",
  InfistarPaymentRequired: "autoCheckin:methods.infistar.paymentRequired",
  HanhegufeiHold: "autoCheckin:methods.hanhegufei.hold",
  HanhegufeiMigration: "autoCheckin:methods.hanhegufei.migration",
  HanhegufeiIneligible: "autoCheckin:methods.hanhegufei.ineligible",
} as const

export const CHECK_IN_VERIFICATION_COOLDOWN_UNITS = {
  Minute: "minute",
  Second: "second",
} as const

export const CHECK_IN_METHOD_AVAILABILITIES = {
  Enabled: "enabled",
  Disabled: "disabled",
} as const

export const CHECK_IN_METHOD_TODAY_STATUSES = {
  Checked: "checked",
  NotChecked: "not_checked",
} as const

export const CHECK_IN_SELECTION_MODES = {
  Automatic: "automatic",
  Manual: "manual",
} as const

/** Minimum interval between unattended full-discovery attempts for an account. */
export const AUTOMATIC_CHECK_IN_DISCOVERY_COOLDOWN_MS = 24 * 60 * 60 * 1_000

/** A full discovery round allows browser startup and protection recovery before timing out. */
export const FULL_CHECK_IN_DISCOVERY_TIMEOUT_MS = 60_000

export const CHECK_IN_DISCOVERY_DECISION_OUTCOMES = {
  Resolved: "resolved",
  Ambiguous: "ambiguous",
  Unknown: "unknown",
  Unsupported: "unsupported",
} as const

export const CHECK_IN_SELECTION_STATUSES = {
  None: "none",
  Selected: "selected",
  Stale: "stale",
} as const

export const CHECK_IN_SELECTION_STALE_REASONS = {
  MethodUnavailable: "method_unavailable",
  MethodNotMatched: "method_not_matched",
  MethodUnsupported: "method_unsupported",
} as const

export const CHECK_IN_EXECUTION_SKIP_REASONS = {
  /** Another enabled account holds this account's browser login context. */
  LoginProviderInUse: "login_provider_in_use",
  AccountDisabled: "account_disabled",
  GlobalAutomaticExecutionDisabled: "global_automatic_execution_disabled",
  AutomaticExecutionDisabled: "automatic_execution_disabled",
  NoSelectedMethod: "no_selected_method",
  NoAvailableMethod: "no_available_method",
  MethodUnavailable: CHECK_IN_SELECTION_STALE_REASONS.MethodUnavailable,
  MethodNotMatched: CHECK_IN_SELECTION_STALE_REASONS.MethodNotMatched,
  MethodUnsupported: CHECK_IN_SELECTION_STALE_REASONS.MethodUnsupported,
  DailyBalanceFull: "daily_balance_full",
  MethodDisabled: "method_disabled",
  AlreadyChecked: "already_checked",
  StatusUnavailable: "status_unavailable",
  NoProvider: "no_provider",
  AccountDataMissing: CHECK_IN_PROVIDER_READINESS_REASONS.AccountDataMissing,
  AuthenticationRequired:
    CHECK_IN_PROVIDER_READINESS_REASONS.AuthenticationRequired,
  CredentialsMissing: CHECK_IN_PROVIDER_READINESS_REASONS.CredentialsMissing,
  NetworkError: "network_error",
  SourceUnavailable: "source_unavailable",
  PermissionDenied: "permission_denied",
  Timeout: "timeout",
  AccountUnavailable: "account_unavailable",
} as const

export const CHECK_IN_METHOD_EXECUTION_RESULT_KINDS = {
  Executed: "executed",
  Pending: "pending",
  Skipped: "skipped",
  Blocked: "blocked",
} as const

export const CHECK_IN_STATUS_REFRESH_OUTCOMES = {
  Read: "read",
  Unavailable: "unavailable",
  Unsupported: "unsupported",
  NoSelection: "no_selection",
} as const
