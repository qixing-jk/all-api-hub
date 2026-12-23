import { isAccountSiteType, SITE_TYPES } from "~/constants/siteType"
import { createEmptyAccountDialogDraft } from "~/features/AccountManagement/components/AccountDialog/models"
import { autoDetectAccount as defaultAutoDetectAccount } from "~/services/accounts/accountAutoDetection"
import { validateAndSaveAccount as defaultValidateAndSaveAccount } from "~/services/accounts/editing/accountCreation"
import {
  AUTO_DETECT_FAILURE_REASONS,
  AutoDetectErrorType,
} from "~/services/accounts/utils/autoDetectUtils"
import type { ProtectionBypassExecution } from "~/services/protectionBypass/contracts"
import { AuthTypeEnum, type CheckInConfig } from "~/types"
import type {
  AccountAutoDetectResponse,
  AccountSaveResponse,
} from "~/types/serviceResponse"

import {
  BOOKMARK_IMPORT_ROW_STATUS,
  type BookmarkAccountImportCandidate,
  type BookmarkAccountImportFailureCategory,
  type BookmarkAccountImportProgress,
  type BookmarkAccountImportRowResult,
  type BookmarkAccountImportRunResult,
} from "./types"

interface RunBookmarkAccountImportInput {
  candidates: BookmarkAccountImportCandidate[]
  autoDetectAccount?: (
    url: string,
    authType: AuthTypeEnum,
    protectionBypassExecution?: ProtectionBypassExecution,
  ) => Promise<AccountAutoDetectResponse>
  validateAndSaveAccount?: typeof defaultValidateAndSaveAccount
  onProgress?: (progress: BookmarkAccountImportProgress) => void
  protectionBypassExecution?: ProtectionBypassExecution
}

/**
 * Falls back to the generic account-site bucket for unknown detection output.
 */
function resolveSiteType(value: unknown) {
  return isAccountSiteType(value) ? value : SITE_TYPES.UNKNOWN
}

/**
 * Defaults bookmark imports to access-token auth when detection omits a mode.
 */
function resolveAuthType(value: unknown) {
  return Object.values(AuthTypeEnum).includes(value as AuthTypeEnum)
    ? (value as AuthTypeEnum)
    : AuthTypeEnum.AccessToken
}

/**
 * Preserves detected check-in config or supplies the account-dialog default.
 */
function resolveCheckIn(value: unknown): CheckInConfig {
  if (value && typeof value === "object") {
    return value as CheckInConfig
  }

  return createEmptyAccountDialogDraft().checkIn
}

/**
 * Creates a result row that exposes only local, safe failure message keys.
 */
function createFailureRow(
  candidate: BookmarkAccountImportCandidate,
  failureCategory: BookmarkAccountImportFailureCategory,
  hints?: { siteType?: unknown; authType?: unknown },
): BookmarkAccountImportRowResult {
  return {
    candidateId: candidate.id,
    url: candidate.url,
    status: BOOKMARK_IMPORT_ROW_STATUS.Failed,
    failureCategory,
    safeMessageKey: `account:bookmarkImport.failures.${failureCategory}`,
    ...(isAccountSiteType(hints?.siteType) ? { siteType: hints.siteType } : {}),
    ...(Object.values(AuthTypeEnum).includes(hints?.authType as AuthTypeEnum)
      ? { authType: hints?.authType as AuthTypeEnum }
      : {}),
  }
}

/**
 * Imports bookmark candidates one at a time through detection and deferred save.
 */
export async function runBookmarkAccountImport({
  candidates,
  autoDetectAccount = defaultAutoDetectAccount,
  validateAndSaveAccount = defaultValidateAndSaveAccount,
  onProgress,
  protectionBypassExecution,
}: RunBookmarkAccountImportInput): Promise<BookmarkAccountImportRunResult> {
  const rows: BookmarkAccountImportRowResult[] = []
  let completedCount = 0

  for (const candidate of candidates) {
    try {
      const detection = await autoDetectAccount(
        candidate.url,
        AuthTypeEnum.AccessToken,
        protectionBypassExecution,
      )

      if (!detection.success || !detection.data) {
        const failureCategory =
          detection.autoDetectFailureReason ===
          AUTO_DETECT_FAILURE_REASONS.AccessTokenVerificationRequired
            ? "verification"
            : detection.detailedError?.type === AutoDetectErrorType.UNAUTHORIZED
              ? "login"
              : "detection"
        rows.push(
          createFailureRow(candidate, failureCategory, detection.recoveryData),
        )
        continue
      }

      const data = detection.data
      const siteType = resolveSiteType(data.siteType)
      const authType = resolveAuthType(data.authType)
      const saveResult: AccountSaveResponse = await validateAndSaveAccount({
        url: candidate.url,
        siteName: data.siteName.trim(),
        username: data.username.trim(),
        accessToken: data.accessToken.trim(),
        userId: data.userId.trim(),
        exchangeRate:
          data.exchangeRate === null || data.exchangeRate === undefined
            ? ""
            : String(data.exchangeRate),
        notes: "",
        tagIds: [],
        checkInConfig: resolveCheckIn(data.checkIn),
        siteType: siteType,
        authType: authType,
        cookieAuthSessionCookie: "",
        manualBalanceUsd: "",
        excludeFromTotalBalance: false,
        excludeFromTodayIncome: false,
        sub2apiAuth: data.sub2apiAuth,
        options: {
          deferDataRefresh: true,
          ...(data.kimiOpenPlatformAuth
            ? { kimiOpenPlatformAuth: data.kimiOpenPlatformAuth }
            : {}),
        },
      })

      if (!saveResult.success) {
        rows.push(createFailureRow(candidate, "save", data))
        continue
      }

      rows.push({
        candidateId: candidate.id,
        url: candidate.url,
        status: BOOKMARK_IMPORT_ROW_STATUS.Success,
        siteType,
        accountId:
          typeof saveResult.accountId === "string" &&
          saveResult.accountId.trim()
            ? saveResult.accountId.trim()
            : null,
        failureCategory: undefined,
      })
    } catch {
      rows.push(createFailureRow(candidate, "unknown"))
    } finally {
      completedCount += 1
      onProgress?.({
        completedCount,
        totalCount: candidates.length,
        currentCandidateId: candidate.id,
      })
    }
  }

  return summarizeBookmarkAccountImport(rows, 0)
}

/** Count the final rows after a first import or a retry of failed rows. */
export function summarizeBookmarkAccountImport(
  rows: BookmarkAccountImportRowResult[],
  skippedCount: number,
): BookmarkAccountImportRunResult {
  return {
    rows,
    successCount: rows.filter(
      (row) => row.status === BOOKMARK_IMPORT_ROW_STATUS.Success,
    ).length,
    failureCount: rows.filter(
      (row) => row.status === BOOKMARK_IMPORT_ROW_STATUS.Failed,
    ).length,
    skippedCount,
  }
}
