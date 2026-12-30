import { DIALOG_MODES, type DialogMode } from "~/constants/dialogModes"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  BOOKMARK_IMPORT_ADD_ACCOUNT_PREFILL_SOURCE,
  type AddAccountPrefill,
} from "~/features/AccountManagement/sponsors/types"
import type { LoadedSub2ApiAuth } from "~/services/accounts/accountPersistence/request"
import type { AutoDetectError } from "~/services/accounts/utils/autoDetectUtils"
import { CONSOLE_API_KEY_CREDENTIAL_MODES } from "~/services/apiService/consoleApiKeyCredentials"
import type { NovitaCredentialMode } from "~/services/apiService/novita/constants"
import {
  createCompatibilityCheckInConfig,
  getNewAccountAutomaticExecutionDefault,
} from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import type { CheckInSelectionChange } from "~/services/checkin/autoCheckin/discovery/accountDiscovery"
import type {
  SiteTypeCheck,
  SiteTypeMismatch,
} from "~/services/siteDetection/siteTypeMismatch"
import {
  AuthTypeEnum,
  type CheckInConfig,
  type KimiOpenPlatformAuthConfig,
} from "~/types"
import type {
  CheckInAvailabilityMessage,
  CheckInCampaignEnd,
  CheckInDiscoveryDecision,
  CheckInMethodId,
  CheckInMethodUnknownReason,
} from "~/types/checkIn"

export const AUTO_CREATE_ACCESS_TOKEN_STATUSES = {
  Idle: "idle",
  Working: "working",
  Failed: "failed",
} as const

export const ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES = {
  Success: "success",
  Error: "error",
} as const

export const ACCOUNT_CREDENTIAL_OPERATIONS = {
  ...CONSOLE_API_KEY_CREDENTIAL_MODES,
  Account: "account",
} as const

export type AccountCredentialOperation =
  (typeof ACCOUNT_CREDENTIAL_OPERATIONS)[keyof typeof ACCOUNT_CREDENTIAL_OPERATIONS]

export type AccountCredentialVerificationStatus =
  (typeof ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES)[keyof typeof ACCOUNT_CREDENTIAL_VERIFICATION_STATUSES]

export const ACCOUNT_DIALOG_PHASES = {
  SITE_INPUT: "site-input",
  ACCOUNT_FORM: "account-form",
} as const

export type AccountDialogPhase =
  (typeof ACCOUNT_DIALOG_PHASES)[keyof typeof ACCOUNT_DIALOG_PHASES]

export const ACCOUNT_DIALOG_FORM_SOURCES = {
  MANUAL: "manual",
  DETECTED: "detected",
  EXISTING_ACCOUNT: "existing-account",
  SPONSOR: "sponsor",
  BOOKMARK_IMPORT: BOOKMARK_IMPORT_ADD_ACCOUNT_PREFILL_SOURCE,
} as const

export type AccountDialogFormSource =
  (typeof ACCOUNT_DIALOG_FORM_SOURCES)[keyof typeof ACCOUNT_DIALOG_FORM_SOURCES]

export interface AccountDialogDraft {
  login?: import("~/types/accountLogin").AccountLoginConfiguration
  /** Only explicit user edits may replace the latest saved login configuration. */
  loginChanged?: boolean
  siteName: string
  /** User edits own the name across asynchronous prefill and detection. */
  siteNameEdited?: boolean
  username: string
  accessToken: string
  /** Draft-only Novita acquisition choice; saved credentials carry their own kind. */
  novitaCredentialMode?: NovitaCredentialMode
  userId: string
  exchangeRate: string
  /** The site's default filled the rate, so another site may replace it. */
  exchangeRateAutomatic?: boolean
  manualBalanceUsd: string
  notes: string
  tagIds: string[]
  excludeFromTotalBalance: boolean
  excludeFromTodayIncome: boolean
  checkIn: CheckInConfig
  siteType: AccountSiteType
  authType: AuthTypeEnum
  cookieAuthSessionCookie: string
  sub2apiUseRefreshToken: boolean
  sub2apiRefreshToken: string
  sub2apiTokenExpiresAt: number | null
  kimiOpenPlatformAuth: KimiOpenPlatformAuthConfig | null
  /** Second static credential for sites whose console splits capabilities. */
  aimlApiKey: string
  gptGodBackupKey: string
  gptGodBackupKeyChanged: boolean
}

export const ACCOUNT_DIALOG_RECOVERY_ACTIONS = {
  Cookie: "cookie",
  Sub2ApiLogin: "sub2api-login",
  NewApiTokenCreate: "new-api-token-create",
  NewApiTokenSite: "new-api-token-site",
  AccessTokenSite: "access-token-site",
} as const

export type AccountDialogRecoveryAction =
  (typeof ACCOUNT_DIALOG_RECOVERY_ACTIONS)[keyof typeof ACCOUNT_DIALOG_RECOVERY_ACTIONS]

/** Form state carried from a popup into a persistent account editor. */
export interface AccountDialogRecoveryState {
  /** Local failure feedback retained independently of the recovery action. */
  detectionError?: Pick<AutoDetectError, "type" | "message">
  /** Resume the user-requested workflow only after the draft reaches a persistent view. */
  recoveryAction?: AccountDialogRecoveryAction
  url: string
  draft: AccountDialogDraft
  accountId?: string
  /** Original edit evidence, independent of the editable or reissued credentials. */
  loadedSub2ApiAuth?: LoadedSub2ApiAuth
  /** A policy reset can also leave the draft in Browser mode without a user choice. */
  sub2apiBrowserSelected?: true
  checkInSelectionChanged: boolean
  checkInDiscoveryBaseSelection: CheckInConfig["selection"] | null
}

export const PROTOCOL_TRANSITION_KINDS = {
  IdentityMismatch: "identity_mismatch",
  DetectedIdentityMissing: "detected_identity_missing",
  SavedIdentityMissing: "saved_identity_missing",
  PendingMigration: "pending_migration",
  StagedMigration: "staged_migration",
} as const

export type ProtocolTransitionFeedback =
  | {
      kind:
        | typeof PROTOCOL_TRANSITION_KINDS.IdentityMismatch
        | typeof PROTOCOL_TRANSITION_KINDS.DetectedIdentityMissing
        | typeof PROTOCOL_TRANSITION_KINDS.SavedIdentityMissing
      detectedUsername?: string
      detectedUserId?: string
      suggestedSiteType?: AccountSiteType
    }
  | {
      kind:
        | typeof PROTOCOL_TRANSITION_KINDS.PendingMigration
        | typeof PROTOCOL_TRANSITION_KINDS.StagedMigration
      fromSiteType: AccountSiteType
      toSiteType: AccountSiteType
      fromAuthType?: AuthTypeEnum
      toAuthType?: AuthTypeEnum
      clearsCookie?: boolean
      detectedUsername?: string
      detectedUserId: string
    }

export type AccountCheckInRedetectionFeedback =
  | {
      kind: "completed"
      decisionOutcome: CheckInDiscoveryDecision["outcome"]
      selectedMethodDisabled: boolean
      dailyBalanceFull?: true
      disabledMethodId?: CheckInMethodId
      selectedMethodUnavailableMessage?: CheckInAvailabilityMessage
      campaignEnd?: CheckInCampaignEnd
      saveRequired: boolean
      unknownReasons: CheckInMethodUnknownReason[]
      selectionMigration?: CheckInSelectionChange
      /** Present when the site itself resolves to a type other than the stored one. */
      siteTypeSuggestion?: SiteTypeMismatch
      /** The completed site-type reading, including agreement and inconclusive results. */
      siteTypeCheckOutcome?: SiteTypeCheck["outcome"]
    }
  | {
      kind: "failed"
      reason: "url-required"
    }
  | {
      kind: "failed"
      reason: "operation"
      diagnostic: string
    }

/**
 * Creates the default empty draft used before loading or detecting account data.
 */
export function createEmptyAccountDialogDraft(
  siteType: AccountSiteType = SITE_TYPES.UNKNOWN,
): AccountDialogDraft {
  return {
    siteName: "",
    username: "",
    accessToken: "",
    userId: "",
    exchangeRate: "",
    manualBalanceUsd: "",
    notes: "",
    tagIds: [],
    excludeFromTotalBalance: false,
    excludeFromTodayIncome: false,
    checkIn: createCompatibilityCheckInConfig({
      siteType,
      supported: false,
      automaticExecutionEnabled:
        getNewAccountAutomaticExecutionDefault(siteType),
      customCheckIn: {
        url: "",
        redeemUrl: "",
        openRedeemWithCheckIn: true,
        isCheckedInToday: false,
      },
    }),
    siteType,
    authType: AuthTypeEnum.AccessToken,
    cookieAuthSessionCookie: "",
    sub2apiUseRefreshToken: false,
    sub2apiRefreshToken: "",
    sub2apiTokenExpiresAt: null,
    kimiOpenPlatformAuth: null,
    aimlApiKey: "",
    gptGodBackupKey: "",
    gptGodBackupKeyChanged: false,
  }
}

export type { AddAccountPrefill }

/**
 * Determines the initial phase and provenance for add and edit dialogs.
 */
export function getInitialFlowState(mode: DialogMode): {
  phase: AccountDialogPhase
  formSource: AccountDialogFormSource
} {
  return mode === DIALOG_MODES.EDIT
    ? {
        phase: ACCOUNT_DIALOG_PHASES.ACCOUNT_FORM,
        formSource: ACCOUNT_DIALOG_FORM_SOURCES.EXISTING_ACCOUNT,
      }
    : {
        phase: ACCOUNT_DIALOG_PHASES.SITE_INPUT,
        formSource: ACCOUNT_DIALOG_FORM_SOURCES.MANUAL,
      }
}
