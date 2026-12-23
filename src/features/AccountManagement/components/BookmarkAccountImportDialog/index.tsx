import type { TFunction } from "i18next"
import {
  BookmarkPlus,
  CircleAlert,
  CircleCheck,
  FolderOpen,
  ListChecks,
  Loader2,
  ShieldCheck,
} from "lucide-react"
import { useTranslation } from "react-i18next"

import { ActionGroup } from "~/components/ui/ActionGroup"
import { Alert } from "~/components/ui/Alert"
import { Badge } from "~/components/ui/badge"
import { Button } from "~/components/ui/button"
import { Checkbox } from "~/components/ui/checkbox"
import { Modal } from "~/components/ui/Dialog/Modal"
import { InlineMessage } from "~/components/ui/InlineMessage"
import { isUnknownAccountSiteType } from "~/constants/siteType"
import { cn } from "~/lib/utils"

import {
  BOOKMARK_IMPORT_ROW_STATUS,
  type BookmarkAccountImportFailureCategory,
} from "../../bookmarkImport/types"
import {
  useBookmarkAccountImportDialog,
  type BookmarkAccountImportDialogRuntime,
} from "../../bookmarkImport/useBookmarkAccountImportDialog"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "../../testIds"
import { BookmarkTreeSelector } from "./BookmarkTreeSelector"

interface BookmarkAccountImportDialogProps {
  isOpen: boolean
  onClose: () => void
  runtime?: BookmarkAccountImportDialogRuntime
  devNotice?: string
}

const errorMessageKeys = {
  "permission-denied": "account:bookmarkImport.permissionDenied",
  "api-unavailable": "account:bookmarkImport.apiUnavailable",
  "read-failed": "account:bookmarkImport.readFailed",
  empty: "account:bookmarkImport.empty",
  "no-candidates": "account:bookmarkImport.noCandidates",
  "import-failed": "account:bookmarkImport.importFailed",
  "reload-failed": "account:bookmarkImport.reloadFailed",
} as const

/** Resolves the import action label with its selected count. */
function translateImportCount(t: TFunction, count: number) {
  return t("account:bookmarkImport.actions.importSelected", {
    count,
  })
}

/** Resolves the selected bookmark count shown before scanning. */
function translateSelectedBookmarkCount(t: TFunction, count: number) {
  return t("account:bookmarkImport.selectedBookmarkCount", {
    count,
  })
}

/** Resolves duplicate candidate status with the existing-account count. */
function translateDuplicateStatus(t: TFunction, count: number) {
  return t("account:bookmarkImport.status.duplicate", {
    count,
  })
}

/** Resolves a safe localized failure message for an import row. */
function translateFailureCategory(
  t: TFunction,
  category: BookmarkAccountImportFailureCategory,
) {
  switch (category) {
    case "detection":
      return t("account:bookmarkImport.failures.detection")
    case "login":
      return t("account:bookmarkImport.failures.login")
    case "verification":
      return t("account:bookmarkImport.failures.verification")
    case "save":
      return t("account:bookmarkImport.failures.save")
    case "unknown":
      return t("account:bookmarkImport.failures.unknown")
  }
}

/** Renders the review status for a bookmark import candidate. */
function CandidateStatusBadge({
  status,
  count,
}: {
  status: "ready" | "duplicate"
  count?: number
}) {
  const { t } = useTranslation()

  if (status === "duplicate") {
    return (
      <Badge variant="warning">{translateDuplicateStatus(t, count ?? 1)}</Badge>
    )
  }

  return (
    <Badge variant="secondary">
      {t("account:bookmarkImport.status.ready")}
    </Badge>
  )
}

/** Renders the account import workflow backed by native browser bookmarks. */
export default function BookmarkAccountImportDialog({
  isOpen,
  onClose,
  runtime,
  devNotice,
}: BookmarkAccountImportDialogProps) {
  const { t } = useTranslation()
  const dialog = useBookmarkAccountImportDialog(runtime)
  const unknownCount = dialog.result.rows.filter(
    (row) =>
      row.status === BOOKMARK_IMPORT_ROW_STATUS.Success &&
      isUnknownAccountSiteType(row.siteType),
  ).length
  const importCount = dialog.selectedCandidates.length
  const batchImportSteps = [
    {
      icon: FolderOpen,
      label: t("account:bookmarkImport.initialSteps.chooseScope"),
    },
    {
      icon: ListChecks,
      label: t("account:bookmarkImport.initialSteps.review"),
    },
    {
      icon: ShieldCheck,
      label: t("account:bookmarkImport.initialSteps.skipExisting"),
    },
  ]

  const header = (
    <div className="flex min-w-0 items-start gap-x-3 gap-y-density-3 pr-8">
      <div className="mt-0.5 rounded-lg bg-primary-soft px-2 py-density-2 text-primary-soft-foreground">
        <BookmarkPlus className="h-5 w-5" aria-hidden="true" />
      </div>
      <div className="min-w-0 space-y-density-1">
        <h2 className="text-base font-semibold text-foreground">
          {t("account:bookmarkImport.title")}
        </h2>
        <p className="text-sm leading-5 text-muted-foreground dark:text-secondary-foreground">
          {t("account:bookmarkImport.description")}
        </p>
      </div>
    </div>
  )

  const footer =
    dialog.stage === "review" ? (
      <ActionGroup layout="stack-on-narrow" className="sm:justify-between">
        <Button
          type="button"
          variant="secondary"
          onClick={dialog.backToBookmarkScopeSelection}
          data-testid={
            ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportBackToScopeButton
          }
        >
          {t("account:bookmarkImport.actions.backToScope")}
        </Button>
        <Button
          type="button"
          onClick={() => void dialog.startImport()}
          disabled={importCount === 0}
          data-testid={ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportImportButton}
        >
          {translateImportCount(t, importCount)}
        </Button>
      </ActionGroup>
    ) : dialog.stage === "results" && dialog.result.failureCount > 0 ? (
      <Button
        type="button"
        variant="secondary"
        onClick={() => void dialog.startImport(true)}
      >
        {t("account:bookmarkImport.actions.retryFailed")}
      </Button>
    ) : null

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      panelTestId={ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportDialog}
      showCloseButton={!dialog.isBusy}
      closeOnEsc={!dialog.isBusy}
      closeOnBackdropClick={!dialog.isBusy}
      size={dialog.stage === "select-scope" ? "xl" : "lg"}
      panelClassName={
        dialog.stage === "select-scope" ? "h-[86vh] max-h-[86vh]" : undefined
      }
      header={header}
      footer={footer}
    >
      {devNotice && <Alert compact variant="warning" description={devNotice} />}
      {dialog.stage === "permission-needed" && (
        <div className="space-y-density-4">
          {dialog.error ? (
            <Alert
              compact
              variant={
                dialog.error === "empty" || dialog.error === "no-candidates"
                  ? "warning"
                  : "destructive"
              }
              description={t(errorMessageKeys[dialog.error])}
            />
          ) : (
            <div className="space-y-density-3">
              <p className="text-sm leading-6 text-muted-foreground dark:text-secondary-foreground">
                {t("account:bookmarkImport.initialValue")}
              </p>
              <div className="grid gap-x-2 gap-y-density-2 sm:grid-cols-3">
                {batchImportSteps.map(({ icon: Icon, label }) => (
                  <div
                    key={label}
                    className="flex items-center gap-x-2 gap-y-density-2 rounded-lg border border-border bg-surface-subtle px-3 py-density-3 text-sm dark:bg-card"
                  >
                    <Icon
                      className="size-4 shrink-0 text-theme-600 dark:text-theme-300"
                      aria-hidden="true"
                    />
                    <span className="text-secondary-foreground">{label}</span>
                  </div>
                ))}
              </div>
              <p className="text-xs leading-5 text-muted-foreground">
                {t("account:bookmarkImport.permissionNeeded")}
              </p>
            </div>
          )}
          <div className="flex justify-end">
            <Button
              type="button"
              onClick={() => void dialog.startScan()}
              leftIcon={<BookmarkPlus className="h-4 w-4" />}
              data-testid={
                ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportAllowScanButton
              }
            >
              {t("account:bookmarkImport.actions.allowAndScan")}
            </Button>
          </div>
        </div>
      )}

      {dialog.stage === "scanning" && (
        <div className="flex items-center gap-x-3 gap-y-density-3 rounded-lg border border-primary-soft-border bg-primary-soft px-4 py-density-4 text-sm text-primary-soft-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>{t("account:bookmarkImport.scanning")}</span>
        </div>
      )}

      {dialog.stage === "select-scope" && (
        <div className="flex min-h-0 flex-1 flex-col gap-x-4 gap-y-density-4">
          {dialog.error === "no-candidates" && (
            <InlineMessage tone="warning" role="alert">
              {t(errorMessageKeys["no-candidates"])}
            </InlineMessage>
          )}
          <InlineMessage tone="neutral" role="note">
            {t("account:bookmarkImport.scopeHelp")}
          </InlineMessage>
          <BookmarkTreeSelector
            tree={dialog.bookmarkTree}
            selectedNodeIds={dialog.selectedBookmarkNodeIds}
            onToggleNode={dialog.toggleBookmarkNode}
            onSetNodeSelection={dialog.setBookmarkNodeSelection}
            className="min-h-0 flex-1"
          />
          <div className="flex shrink-0 flex-col gap-x-2 gap-y-density-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              {translateSelectedBookmarkCount(
                t,
                dialog.selectedBookmarkUrlCount,
              )}
            </p>
            <Button
              type="button"
              onClick={() => dialog.scanSelectedBookmarks()}
              disabled={!dialog.canScanSelectedBookmarks}
              data-testid={
                ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportScanSelectedButton
              }
            >
              {t("account:bookmarkImport.actions.scanSelected")}
            </Button>
          </div>
        </div>
      )}

      {dialog.stage === "review" && (
        <div className="space-y-density-4">
          <InlineMessage tone="neutral" role="note">
            {t("account:bookmarkImport.bestEffortHelp")}
          </InlineMessage>
          {dialog.error === "import-failed" && (
            <Alert
              compact
              variant="destructive"
              description={t(errorMessageKeys["import-failed"])}
            />
          )}
          <label className="flex items-start gap-x-3 gap-y-density-3 rounded-lg border border-border px-3 py-density-3 text-sm">
            <Checkbox
              checked={dialog.includeExisting}
              onCheckedChange={(checked) =>
                dialog.toggleIncludeExisting(checked === true)
              }
              data-testid={
                ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportIncludeExistingCheckbox
              }
            />
            <span className="leading-5 text-secondary-foreground">
              {t("account:bookmarkImport.includeExisting")}
            </span>
          </label>

          <div className="space-y-density-2">
            {dialog.candidates.map((candidate) => {
              const checked = dialog.selectedCandidateIds.has(candidate.id)
              const disabled =
                candidate.status === "duplicate" && !dialog.includeExisting

              return (
                <div
                  key={candidate.id}
                  data-testid={
                    ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportCandidateRow
                  }
                  className={cn(
                    "flex items-start gap-x-3 gap-y-density-3 rounded-lg border px-3 py-density-3",
                    disabled
                      ? "border-warning-border bg-warning-soft"
                      : "border-border bg-card",
                  )}
                >
                  <Checkbox
                    checked={checked}
                    disabled={disabled}
                    onCheckedChange={() => dialog.toggleCandidate(candidate.id)}
                    aria-label={candidate.url}
                    className="mt-density-1"
                  />
                  <div className="min-w-0 flex-1 space-y-density-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-2">
                      <span className="min-w-0 text-sm font-medium break-all text-foreground">
                        {candidate.url}
                      </span>
                      <CandidateStatusBadge
                        status={candidate.status}
                        count={candidate.existingAccountCount}
                      />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      {dialog.stage === "importing" && (
        <div className="flex items-center gap-x-3 gap-y-density-3 rounded-lg border border-primary-soft-border bg-primary-soft px-4 py-density-4 text-sm text-primary-soft-foreground">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          <span>
            {t("account:bookmarkImport.importing", {
              completed: dialog.progress.completedCount,
              total: dialog.progress.totalCount,
            })}
          </span>
        </div>
      )}

      {dialog.stage === "results" && (
        <div className="space-y-density-4">
          {dialog.error === "import-failed" && (
            <Alert
              compact
              variant="warning"
              description={t(errorMessageKeys["import-failed"])}
            />
          )}
          {dialog.result.failureCount > 0 && (
            <Alert
              compact
              variant="default"
              description={t("account:bookmarkImport.recoveryHelp")}
            />
          )}
          {dialog.error === "reload-failed" && (
            <Alert
              compact
              variant="warning"
              description={t(errorMessageKeys["reload-failed"])}
            />
          )}
          <InlineMessage
            tone={dialog.result.failureCount > 0 ? "warning" : "success"}
            role="alert"
          >
            {t("account:bookmarkImport.resultSummary", {
              success: dialog.result.successCount,
              failed: dialog.result.failureCount,
              skipped: dialog.result.skippedCount,
            })}
          </InlineMessage>
          {unknownCount > 0 && (
            <InlineMessage tone="info">
              {t("account:bookmarkImport.unknownSummary", {
                count: unknownCount,
              })}
            </InlineMessage>
          )}
          <div className="space-y-density-2">
            {dialog.result.rows.map((row) => (
              <div
                key={row.candidateId}
                className="flex items-start justify-between gap-x-3 gap-y-density-3 rounded-lg border border-border px-3 py-density-3"
              >
                <div className="min-w-0 space-y-density-1">
                  <div className="flex items-center gap-x-2 gap-y-density-2">
                    {row.status === BOOKMARK_IMPORT_ROW_STATUS.Success ? (
                      <CircleCheck
                        className="h-4 w-4 text-success-text"
                        aria-hidden="true"
                      />
                    ) : (
                      <CircleAlert
                        className="h-4 w-4 text-warning-text"
                        aria-hidden="true"
                      />
                    )}
                    <span className="text-sm font-medium break-all text-foreground">
                      {row.url}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground dark:text-secondary-foreground">
                    {row.status === BOOKMARK_IMPORT_ROW_STATUS.Success
                      ? t("account:bookmarkImport.status.imported")
                      : translateFailureCategory(t, row.failureCategory)}
                  </p>
                </div>
                {row.status === BOOKMARK_IMPORT_ROW_STATUS.Failed && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => dialog.openFailedAddAccount(row)}
                    data-testid={
                      ACCOUNT_MANAGEMENT_TEST_IDS.bookmarkImportOpenFailedAddAccountButton
                    }
                  >
                    {t("account:bookmarkImport.actions.openAddAccount")}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  )
}
