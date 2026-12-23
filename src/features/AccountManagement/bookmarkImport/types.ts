import type { AccountSiteType } from "~/constants/siteType"
import type { AuthTypeEnum } from "~/types"
import type { BrowserBookmarkTreeNode } from "~/utils/browser/bookmarks"

export type BookmarkAccountImportCandidateStatus = "ready" | "duplicate"

export interface BookmarkAccountImportCandidate {
  id: string
  url: string
  normalizedOrigin: string
  status: BookmarkAccountImportCandidateStatus
  selectedByDefault: boolean
  sourceBookmarkCount: number
  existingAccountCount?: number
  detectedSiteType?: AccountSiteType
}

export interface BookmarkAccountImportIgnoredCounts {
  folder: number
  malformed: number
  nonWeb: number
  repeatedOrigin: number
  unsupported: number
}

export interface BookmarkAccountImportScanResult {
  candidates: BookmarkAccountImportCandidate[]
  ignoredCounts: BookmarkAccountImportIgnoredCounts
}

export interface BookmarkAccountImportScanSummary {
  candidateCount: number
  readyCount: number
  duplicateCount: number
  invalidCount: number
  ignoredCount: number
  selectedDefaultCount: number
}

export type NativeBookmarkTreeNode = Pick<
  BrowserBookmarkTreeNode,
  "id" | "title" | "url" | "children"
>

export type BookmarkAccountImportFailureCategory =
  "detection" | "login" | "verification" | "save" | "unknown"

export type BookmarkAccountImportFailureMessageKey =
  `account:bookmarkImport.failures.${BookmarkAccountImportFailureCategory}`

export interface BookmarkAccountImportProgress {
  completedCount: number
  totalCount: number
  currentCandidateId: string
}

export const BOOKMARK_IMPORT_ROW_STATUS = {
  Success: "success",
  Failed: "failed",
} as const

export type BookmarkAccountImportRowResult =
  | {
      candidateId: string
      url: string
      status: typeof BOOKMARK_IMPORT_ROW_STATUS.Success
      siteType?: AccountSiteType
      accountId: string | null
      failureCategory?: undefined
    }
  | {
      candidateId: string
      url: string
      status: typeof BOOKMARK_IMPORT_ROW_STATUS.Failed
      failureCategory: BookmarkAccountImportFailureCategory
      safeMessageKey: BookmarkAccountImportFailureMessageKey
      siteType?: AccountSiteType
      authType?: AuthTypeEnum
    }

export interface BookmarkAccountImportRunResult {
  rows: BookmarkAccountImportRowResult[]
  successCount: number
  failureCount: number
  skippedCount: number
}
