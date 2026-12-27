import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { isCheckInMethodId } from "~/services/checkin/autoCheckin/providers/registry"
import type { ProductAnalyticsActionDiagnostics } from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES,
  PRODUCT_ANALYTICS_AUTO_CHECKIN_SCHEDULE_MODES,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_EVENTS,
  PRODUCT_ANALYTICS_FAILURE_REASONS,
  PRODUCT_ANALYTICS_FAILURE_STAGES,
  PRODUCT_ANALYTICS_SETTING_IDS,
  type PRODUCT_ANALYTICS_ENTRYPOINTS,
  type ProductAnalyticsAutoCheckinMethodCategory,
  type ProductAnalyticsAutoCheckinRunKind,
  type ProductAnalyticsCheckInSelectionMode,
  type ProductAnalyticsEntrypoint,
  type ProductAnalyticsErrorCategory,
  type ProductAnalyticsEventPayload,
  type ProductAnalyticsFailureReason,
  type ProductAnalyticsFailureStage,
  type ProductAnalyticsModeId,
  type ProductAnalyticsRequestedAuthMode,
  type ProductAnalyticsSiteType,
  type ProductAnalyticsSourceKind,
} from "~/services/productAnalytics/contracts"
import { trackProductAnalyticsEvent } from "~/services/productAnalytics/runtime/dispatch"
import {
  ProductAnalyticsMessageTypes,
  sendProductAnalyticsMessage,
} from "~/services/productAnalytics/runtime/messaging"
import type { SiteAccount } from "~/types"
import { AuthTypeEnum } from "~/types"
import type {
  AutoCheckinAccountSnapshot,
  AutoCheckinPreferences,
} from "~/types/autoCheckin"
import {
  AUTO_CHECKIN_SCHEDULE_MODE,
  CHECKIN_ACCOUNT_STATE_DURABILITY,
  CHECKIN_RECONCILIATION_OUTCOME,
  CHECKIN_RESULT_STATUS,
} from "~/types/autoCheckin"
import type { CheckInMethodId } from "~/types/checkIn"

type AutoCheckinRunAnalyticsParams = {
  runKind: ProductAnalyticsAutoCheckinRunKind
  entrypoint: typeof PRODUCT_ANALYTICS_ENTRYPOINTS.Background
  snapshots: AutoCheckinAccountSnapshot[]
  retryEnabled: boolean
  retryPendingBefore: number
  retryAttempted: number
  retryRescued: number
  retryPendingAfter: number
  retryExhausted: number
}

type AutoCheckinAccountGroupAnalyticsParams = {
  runKind: ProductAnalyticsAutoCheckinRunKind
  entrypoint: typeof PRODUCT_ANALYTICS_ENTRYPOINTS.Background
  snapshots: AutoCheckinAccountSnapshot[]
  accountsById: Map<
    string,
    Pick<SiteAccount, "authType"> & {
      checkInSelectionMode?: ProductAnalyticsCheckInSelectionMode
    }
  >
}

type AutoCheckinDiagnosticsParams = {
  sourceKind: ProductAnalyticsSourceKind
  mode: ProductAnalyticsModeId
  summary: AutoCheckinRunSummaryLike
  siteType?: ProductAnalyticsSiteType
  requestedAuthMode?: ProductAnalyticsRequestedAuthMode
  backgroundExecution?: boolean
  retryAttempted?: boolean
  retryCount?: number
  tempContextUsed?: boolean
  incognitoContextUsed?: boolean
  failureCategory?: ProductAnalyticsErrorCategory
  failureStage?: ProductAnalyticsFailureStage
  failureReason?: ProductAnalyticsFailureReason
}

type AutoCheckinRunSummaryLike = {
  totalEligible?: number
  executed: number
  successCount: number
  failedCount: number
  skippedCount: number
  needsRetry?: boolean
}

type AutoCheckinAccountGroupAccumulator = ProductAnalyticsEventPayload<
  typeof PRODUCT_ANALYTICS_EVENTS.AutoCheckinAccountGroupCaptured
>

/** Checks whether a check-in status should count as successful analytics. */
function isSuccessfulCheckinStatus(status: unknown) {
  return (
    status === CHECKIN_RESULT_STATUS.SUCCESS ||
    status === CHECKIN_RESULT_STATUS.ALREADY_CHECKED
  )
}

/** Checks whether an account snapshot was eligible for provider execution. */
function isRunnableSnapshot(snapshot: AutoCheckinAccountSnapshot) {
  return (
    snapshot.detectionEnabled &&
    snapshot.autoCheckinEnabled &&
    snapshot.providerAvailable &&
    !snapshot.skipReason
  )
}

/** Resolves the account auth mode used for group analytics. */
function getSnapshotAuthMode(
  snapshot: AutoCheckinAccountSnapshot,
  accountsById: AutoCheckinAccountGroupAnalyticsParams["accountsById"],
) {
  return accountsById.get(snapshot.accountId)?.authType ?? AuthTypeEnum.None
}

/** Resolves the account's stored check-in selection mode for group analytics. */
function getSnapshotSelectionMode(
  snapshot: AutoCheckinAccountSnapshot,
  accountsById: AutoCheckinAccountGroupAnalyticsParams["accountsById"],
): ProductAnalyticsCheckInSelectionMode | undefined {
  return accountsById.get(snapshot.accountId)?.checkInSelectionMode
}

/** Builds the stable grouping key for site/auth/skip dimensions. */
function buildGroupKey(
  snapshot: AutoCheckinAccountSnapshot,
  authMode: AuthTypeEnum,
  methodCategory: ProductAnalyticsAutoCheckinMethodCategory | undefined,
  selectionMode: ProductAnalyticsCheckInSelectionMode | undefined,
) {
  return [
    snapshot.siteType,
    authMode,
    snapshot.skipReason ?? "",
    methodCategory ?? "",
    selectionMode ?? "",
  ].join("\u001f")
}

const AUTO_CHECKIN_METHOD_CATEGORY_BY_ID = {
  [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.AnyrouterDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.FreeGgDailyAllowance]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.VeloeraDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.VoApiV2DailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.WongGongyiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.Sub2ApiProDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.LinxiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.GogogoDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.GeniusProgrammerDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.DenxioDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XiaobaiCodeDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.NbapiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.WuxiankenengDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.AiRouterDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.ToolcodeDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.YboDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.HiyoDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.ClawhudDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.BizDecipherFreeCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.DaiguaDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XiaoenDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.WeiwanDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.LoxoDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.SidruneDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.FreeApiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XingchiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.VcDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.TokenFutureDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.NexaVlinksDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.WorkBuddyDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.EmrankDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.RelayForDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.DayaDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.PmplanDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.PmApiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.GugugaDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.OpenMindsDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.BaiApiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.ZdxjlDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XishuApiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.ChatflowsDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.ApiKeyCasaDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.HubwayDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XmiaomDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.XingyaDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.GptGodDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  // An unsupported challenge can require manual verification in the console.
  [AUTO_CHECKIN_METHOD_IDS.RouterParkDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.Compatibility,
  [AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.SuixiangDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.LunaAiDailyCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
  [AUTO_CHECKIN_METHOD_IDS.A6ApiFreeTokenCheckIn]:
    PRODUCT_ANALYTICS_AUTO_CHECKIN_METHOD_CATEGORIES.StrictReadback,
} as const satisfies Record<
  CheckInMethodId,
  ProductAnalyticsAutoCheckinMethodCategory
>

/** Collapses persisted method IDs into privacy-reviewed analytics categories. */
function getSnapshotMethodCategory(
  snapshot: AutoCheckinAccountSnapshot,
): ProductAnalyticsAutoCheckinMethodCategory | undefined {
  const methodId = snapshot.lastResult?.methodId
  return isCheckInMethodId(methodId)
    ? AUTO_CHECKIN_METHOD_CATEGORY_BY_ID[methodId]
    : undefined
}

/** Adds one account snapshot to an aggregate analytics group. */
function incrementGroupCounts(
  group: AutoCheckinAccountGroupAccumulator,
  snapshot: AutoCheckinAccountSnapshot,
) {
  group.total_accounts += 1
  if (isRunnableSnapshot(snapshot)) {
    group.runnable_accounts += 1
  }

  const status = snapshot.lastResult?.status
  if (isSuccessfulCheckinStatus(status)) {
    group.success_count += 1
  } else if (status === CHECKIN_RESULT_STATUS.FAILED) {
    group.failed_count += 1
  } else if (status === CHECKIN_RESULT_STATUS.SKIPPED || snapshot.skipReason) {
    group.skipped_count += 1
  }
}

/**
 * Builds a raw-count Auto Check-in run summary without account identifiers.
 */
export function buildAutoCheckinRunSummaryProperties(
  params: AutoCheckinRunAnalyticsParams,
) {
  const snapshots = params.snapshots
  return {
    run_kind: params.runKind,
    entrypoint: params.entrypoint,
    total_accounts: snapshots.length,
    detection_enabled_accounts: snapshots.filter(
      (snapshot) => snapshot.detectionEnabled,
    ).length,
    auto_checkin_enabled_accounts: snapshots.filter(
      (snapshot) => snapshot.autoCheckinEnabled,
    ).length,
    provider_available_accounts: snapshots.filter(
      (snapshot) => snapshot.providerAvailable,
    ).length,
    runnable_accounts: snapshots.filter(isRunnableSnapshot).length,
    success_count: snapshots.filter((snapshot) =>
      isSuccessfulCheckinStatus(snapshot.lastResult?.status),
    ).length,
    failed_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.status === CHECKIN_RESULT_STATUS.FAILED,
    ).length,
    uncertain_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.status === CHECKIN_RESULT_STATUS.UNCERTAIN,
    ).length,
    retryable_failure_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.status === CHECKIN_RESULT_STATUS.FAILED &&
        snapshot.lastResult.retryable === true,
    ).length,
    reconciliation_checked_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.reconciliation ===
        CHECKIN_RECONCILIATION_OUTCOME.CHECKED,
    ).length,
    reconciliation_not_checked_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.reconciliation ===
        CHECKIN_RECONCILIATION_OUTCOME.NOT_CHECKED,
    ).length,
    reconciliation_unknown_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.reconciliation ===
        CHECKIN_RECONCILIATION_OUTCOME.UNKNOWN,
    ).length,
    reconciliation_unavailable_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.reconciliation ===
        CHECKIN_RECONCILIATION_OUTCOME.UNAVAILABLE,
    ).length,
    account_state_durability_failure_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.accountStateDurability ===
        CHECKIN_ACCOUNT_STATE_DURABILITY.FAILED,
    ).length,
    skipped_count: snapshots.filter(
      (snapshot) =>
        snapshot.lastResult?.status === CHECKIN_RESULT_STATUS.SKIPPED ||
        snapshot.skipReason,
    ).length,
    retry_enabled: params.retryEnabled,
    retry_pending_before: params.retryPendingBefore,
    retry_attempted: params.retryAttempted,
    retry_rescued: params.retryRescued,
    retry_pending_after: params.retryPendingAfter,
    retry_exhausted: params.retryExhausted,
  } as const
}

/**
 * Builds low-cardinality Auto Check-in account group summaries.
 */
export function buildAutoCheckinAccountGroupProperties(
  params: AutoCheckinAccountGroupAnalyticsParams,
) {
  const groups = new Map<string, AutoCheckinAccountGroupAccumulator>()

  for (const snapshot of params.snapshots) {
    const authMode = getSnapshotAuthMode(snapshot, params.accountsById)
    const methodCategory = getSnapshotMethodCategory(snapshot)
    const selectionMode = getSnapshotSelectionMode(
      snapshot,
      params.accountsById,
    )
    const key = buildGroupKey(snapshot, authMode, methodCategory, selectionMode)
    const existing = groups.get(key)
    const group =
      existing ??
      ({
        run_kind: params.runKind,
        entrypoint: params.entrypoint,
        site_type: snapshot.siteType,
        requested_auth_mode: authMode,
        ...(snapshot.skipReason ? { skip_reason: snapshot.skipReason } : {}),
        ...(methodCategory ? { method_category: methodCategory } : {}),
        ...(selectionMode ? { check_in_selection_mode: selectionMode } : {}),
        total_accounts: 0,
        runnable_accounts: 0,
        success_count: 0,
        failed_count: 0,
        skipped_count: 0,
      } satisfies AutoCheckinAccountGroupAccumulator)

    incrementGroupCounts(group, snapshot)
    groups.set(key, group)
  }

  return Array.from(groups.values())
}

/**
 * Builds structured action diagnostics from already-aggregated Auto Check-in data.
 */
export function buildAutoCheckinDiagnostics({
  sourceKind,
  mode,
  summary,
  siteType,
  requestedAuthMode,
  backgroundExecution,
  retryAttempted,
  retryCount,
  tempContextUsed,
  incognitoContextUsed,
  failureCategory,
  failureStage,
  failureReason,
}: AutoCheckinDiagnosticsParams): ProductAnalyticsActionDiagnostics {
  const failed = summary.failedCount > 0

  return {
    context: {
      sourceKind,
      mode,
      ...(siteType ? { siteType } : {}),
      ...(requestedAuthMode ? { requestedAuthMode } : {}),
    },
    ...(typeof backgroundExecution === "boolean" ||
    typeof retryAttempted === "boolean" ||
    typeof retryCount === "number" ||
    typeof tempContextUsed === "boolean" ||
    typeof incognitoContextUsed === "boolean"
      ? {
          execution: {
            ...(typeof backgroundExecution === "boolean"
              ? { backgroundExecution }
              : {}),
            ...(typeof retryAttempted === "boolean" ? { retryAttempted } : {}),
            ...(typeof retryCount === "number" ? { retryCount } : {}),
            ...(typeof tempContextUsed === "boolean"
              ? { tempContextUsed }
              : {}),
            ...(typeof incognitoContextUsed === "boolean"
              ? { incognitoContextUsed }
              : {}),
          },
        }
      : {}),
    outcome: {
      itemCount:
        summary.totalEligible ?? summary.executed + summary.skippedCount,
      successCount: summary.successCount,
      failureCount: summary.failedCount,
      skippedCount: summary.skippedCount,
    },
    ...(failed
      ? {
          failure: {
            category:
              failureCategory ?? PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
            stage: failureStage ?? PRODUCT_ANALYTICS_FAILURE_STAGES.Execute,
            reason: failureReason ?? PRODUCT_ANALYTICS_FAILURE_REASONS.Unknown,
          },
        }
      : {}),
  }
}

/**
 * Emits Auto Check-in run and group summaries as best-effort analytics events.
 */
export function trackAutoCheckinRunAnalytics(
  params: AutoCheckinRunAnalyticsParams & {
    accountsById: Map<string, Pick<SiteAccount, "authType">>
  },
) {
  void trackProductAnalyticsEvent(
    PRODUCT_ANALYTICS_EVENTS.AutoCheckinRunSummaryCaptured,
    buildAutoCheckinRunSummaryProperties(params),
  )

  for (const group of buildAutoCheckinAccountGroupProperties(params)) {
    void trackProductAnalyticsEvent(
      PRODUCT_ANALYTICS_EVENTS.AutoCheckinAccountGroupCaptured,
      group,
    )
  }
}

/**
 * Parses a local HH:mm value so analytics can report exact local-minute offsets without raw strings.
 */
function parseTimeToMinutes(time: string): number | null {
  if (!/^\d{2}:\d{2}$/.test(time)) {
    return null
  }

  const [hour, minute] = time.split(":").map(Number)
  if (
    hour === undefined ||
    minute === undefined ||
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null
  }

  return hour * 60 + minute
}

/**
 * Normalizes retry interval minutes into a non-negative analytics value.
 */
function normalizeNonNegativeInteger(value: number | undefined) {
  const numberValue = Number(value)
  if (
    !Number.isFinite(numberValue) ||
    !Number.isInteger(numberValue) ||
    numberValue < 0
  ) {
    return 0
  }
  return numberValue
}

/**
 * Normalizes retry interval minutes into a non-negative analytics value.
 */
function normalizeRetryInterval(intervalMinutes: number | undefined) {
  const interval = Number(intervalMinutes)
  return Number.isFinite(interval) && interval >= 0 ? Math.round(interval) : 0
}

/**
 * Normalizes retry attempt limits into a non-negative analytics value.
 */
function normalizeRetryAttempts(maxAttempts: number | undefined) {
  return normalizeNonNegativeInteger(maxAttempts)
}

/**
 * Converts the configured daily check-in window length into minutes.
 */
function getWindowLengthMinutes(config: AutoCheckinPreferences) {
  const start = parseTimeToMinutes(config.windowStart)
  const end = parseTimeToMinutes(config.windowEnd)

  if (start === null || end === null || start === end) {
    return 0
  }

  return end > start ? end - start : 24 * 60 - start + end
}

/**
 * Converts deterministic run time into minutes from local midnight.
 */
function getDeterministicTimeMinutes(time: string | undefined) {
  if (!time) {
    return undefined
  }

  const minutes = parseTimeToMinutes(time)
  if (minutes === null) {
    return undefined
  }
  return minutes
}

/**
 * Builds a sanitized Auto Check-in strategy snapshot for PostHog.
 */
export function buildAutoCheckinConfigSnapshotProperties(
  preferences: AutoCheckinPreferences,
  entrypoint: ProductAnalyticsEntrypoint,
) {
  return {
    setting_id: PRODUCT_ANALYTICS_SETTING_IDS.AutoCheckinConfigSnapshot,
    entrypoint,
    global_enabled: preferences.globalEnabled === true,
    ui_pretrigger_enabled: preferences.pretriggerDailyOnUiOpen === true,
    notify_completion_enabled: preferences.notifyUiOnCompletion !== false,
    retry_enabled: preferences.retryStrategy?.enabled === true,
    schedule_mode:
      preferences.scheduleMode === AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC
        ? PRODUCT_ANALYTICS_AUTO_CHECKIN_SCHEDULE_MODES.Deterministic
        : PRODUCT_ANALYTICS_AUTO_CHECKIN_SCHEDULE_MODES.Random,
    retry_interval_minutes: normalizeRetryInterval(
      preferences.retryStrategy?.intervalMinutes,
    ),
    retry_max_attempts: normalizeRetryAttempts(
      preferences.retryStrategy?.maxAttemptsPerDay,
    ),
    window_length_minutes: getWindowLengthMinutes(preferences),
    ...(preferences.scheduleMode === AUTO_CHECKIN_SCHEDULE_MODE.DETERMINISTIC
      ? {
          deterministic_time_minutes: getDeterministicTimeMinutes(
            preferences.deterministicTime,
          ),
        }
      : {}),
  } as const
}

/**
 * Requests the cadence-gated Auto Check-in strategy snapshot from the background runtime.
 *
 * The snapshot is throttled centrally in the background (3-day cadence), so a
 * surface opening repeatedly no longer re-emits the same config event.
 */
export function trackAutoCheckinConfigSnapshot(
  entrypoint: ProductAnalyticsEntrypoint,
) {
  void sendProductAnalyticsMessage(
    ProductAnalyticsMessageTypes.TrackAutoCheckinConfigSnapshot,
    { entrypoint },
  ).catch(() => {
    // Best-effort: surfaces must not fail when the runtime is unavailable.
  })
}
