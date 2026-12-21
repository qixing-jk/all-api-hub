import {
  Ban,
  CheckCheck,
  ChevronUp,
  Eraser,
  ListChecks,
  SquareX,
  Trash2,
  UserPlus,
} from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { AccountSiteIcon } from "~/components/icons/productIcons"
import { SelectionDock, SelectionDockAction } from "~/components/SelectionDock"
import { Button, Checkbox, IconButton, Modal } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import type { DisplaySiteData } from "~/types"

// Let icon-only actions share any shortfall from wider digits or a scrollbar.
const compactAction =
  "max-[480px]:min-w-7 max-[480px]:shrink max-[400px]:size-8"
const labeledAction = `${compactAction} @min-[58rem]:w-auto @min-[58rem]:gap-1.5 @min-[58rem]:px-2`
const actionText = "hidden max-w-36 truncate text-xs @min-[58rem]:inline"

interface AccountBulkToolbarProps {
  selectedAccounts: DisplaySiteData[]
  visibleAccountIds: Set<string>
  isBusy: boolean
  isDisabling: boolean
  isCopying: boolean
  onSelectVisible: () => void
  onClearVisible: () => void
  onClearAll: () => void
  onDeselect: (id: string) => void
  onDisable: () => void
  onCopy: () => void
  onCopySiteUrls: () => void
  onDelete: () => void
  onExit: () => void
}

/** Wide and compact controls share the same visible-list actions. */
function AccountSelectionScope({
  isBusy,
  isListEmpty,
  selectedVisibleCount,
  onSelectVisible,
  onClearVisible,
}: Pick<
  AccountBulkToolbarProps,
  "isBusy" | "onSelectVisible" | "onClearVisible"
> & {
  isListEmpty: boolean
  selectedVisibleCount: number
}) {
  const { t } = useTranslation("account")
  const selectVisible = t("account:bulk.selectVisible")
  const clearVisible = t("account:bulk.clearVisible")
  return (
    <>
      <div className="hidden items-center min-[440px]:flex">
        <SelectionDockAction
          aria-label={selectVisible}
          onClick={onSelectVisible}
          disabled={isListEmpty || isBusy}
        >
          <CheckCheck className="size-4" />
        </SelectionDockAction>
        <SelectionDockAction
          aria-label={clearVisible}
          onClick={onClearVisible}
          disabled={selectedVisibleCount === 0 || isBusy}
        >
          <SquareX className="size-4" />
        </SelectionDockAction>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <IconButton
            variant="ghost"
            size="none"
            className="group/scope size-8 shrink-0 rounded-full min-[440px]:hidden"
            disabled={isBusy}
            aria-label={t("account:bulk.selectionScope")}
          >
            <CheckCheck className="size-4" />
            <ChevronUp
              aria-hidden="true"
              className="size-3 group-aria-expanded/scope:rotate-180"
            />
          </IconButton>
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start">
          <DropdownMenuItem onSelect={onSelectVisible} disabled={isListEmpty}>
            <CheckCheck aria-hidden="true" />
            {selectVisible}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={onClearVisible}
            disabled={selectedVisibleCount === 0}
          >
            <SquareX aria-hidden="true" />
            {clearVisible}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

/** Keeps selection scope, inspection, and account mutations visually separate. */
export function AccountBulkToolbar({
  selectedAccounts,
  visibleAccountIds,
  isBusy,
  isDisabling,
  isCopying,
  onSelectVisible,
  onClearVisible,
  onClearAll,
  onDeselect,
  onDisable,
  onCopy,
  onCopySiteUrls,
  onDelete,
  onExit,
}: AccountBulkToolbarProps) {
  const { t } = useTranslation(["account", "common"])
  const [isReviewOpen, setIsReviewOpen] = useState(false)
  const exitButtonRef = useRef<HTMLButtonElement>(null)
  const reviewButtonRef = useRef<HTMLButtonElement>(null)
  const selectedCount = selectedAccounts.length
  const selectedVisibleCount = selectedAccounts.filter((account) =>
    visibleAccountIds.has(account.id),
  ).length
  const hiddenCount = selectedCount - selectedVisibleCount
  const enabledCount = selectedAccounts.filter(
    (account) => account.disabled !== true,
  ).length

  const reviewSelection = t("account:bulk.reviewSelection")
  const clearAll = t("account:bulk.clearAll")
  const copyInviteLinks = t("account:bulk.copyInviteLinks")
  const copySiteUrls = t("account:bulk.copySiteUrls")
  const summary = t("account:bulk.selectedSummary", {
    count: selectedCount,
    selected: selectedCount,
  })
  return (
    <>
      <SelectionDock
        label={t("account:bulk.manage")}
        className="max-[480px]:max-w-[calc(100%-0.5rem)] max-[450px]:gap-0.5 max-[450px]:px-1 max-[340px]:gap-0"
        testId={ACCOUNT_MANAGEMENT_TEST_IDS.accountListBulkToolbar}
        closeLabel={t("account:bulk.exit")}
        onClose={onExit}
        closeDisabled={isBusy}
        closeRef={exitButtonRef}
        hint={
          hiddenCount > 0
            ? t("account:bulk.hiddenSelectedHint", { count: hiddenCount })
            : undefined
        }
        summary={
          <Button
            size="sm"
            variant="ghost"
            className="h-9 min-w-8 shrink-0 gap-1 rounded-full bg-primary-soft px-2 text-primary-soft-foreground hover:bg-primary-soft-hover hover:text-primary-soft-foreground max-[380px]:has-[>svg]:px-1"
            onClick={() => setIsReviewOpen(true)}
            ref={reviewButtonRef}
            disabled={selectedCount === 0 || isBusy}
            aria-label={reviewSelection}
            title={reviewSelection}
          >
            <ListChecks
              className="hidden size-4 @min-[36rem]:block"
              aria-hidden="true"
            />
            <span role="status" className="whitespace-nowrap tabular-nums">
              <span className="@max-[36rem]:sr-only">{summary}</span>
              <span aria-hidden="true" className="@min-[36rem]:hidden">
                {selectedCount}
              </span>
            </span>
            <ChevronUp
              aria-hidden="true"
              className="size-3.5 max-[380px]:hidden"
            />
          </Button>
        }
      >
        <AccountSelectionScope
          isBusy={isBusy}
          isListEmpty={visibleAccountIds.size === 0}
          selectedVisibleCount={selectedVisibleCount}
          onSelectVisible={onSelectVisible}
          onClearVisible={onClearVisible}
        />
        <SelectionDockAction
          className={labeledAction}
          aria-label={clearAll}
          onClick={onClearAll}
          disabled={selectedCount === 0 || isBusy}
        >
          <Eraser className="size-4" />
          <span className={actionText}>{clearAll}</span>
        </SelectionDockAction>
        <span aria-hidden="true" className="h-5 w-px shrink-0 bg-border" />
        <SelectionDockAction
          className="w-auto gap-1 px-2 text-xs tabular-nums max-[400px]:px-1 max-[360px]:gap-0.5"
          aria-label={`${isDisabling ? t("common:status.disabling") : t("account:bulk.disableSelected")} ${enabledCount}`}
          onClick={onDisable}
          disabled={enabledCount === 0 || isBusy}
          loading={isDisabling}
        >
          <Ban className="size-4" />
          {enabledCount}
        </SelectionDockAction>
        <SelectionDockAction
          className={labeledAction}
          aria-label={isCopying ? t("common:status.copying") : copyInviteLinks}
          onClick={onCopy}
          disabled={enabledCount === 0 || isBusy}
          loading={isCopying}
        >
          <UserPlus className="size-4" />
          <span className={actionText}>{copyInviteLinks}</span>
        </SelectionDockAction>
        {/* Stored addresses cover disabled accounts too. */}
        <SelectionDockAction
          className={labeledAction}
          aria-label={copySiteUrls}
          onClick={onCopySiteUrls}
          disabled={selectedCount === 0 || isBusy}
        >
          <AccountSiteIcon className="size-4" />
          <span className={actionText}>{copySiteUrls}</span>
        </SelectionDockAction>
        <SelectionDockAction
          variant="destructiveGhost"
          className={compactAction}
          aria-label={`${t("account:bulk.deleteSelected")} ${selectedCount}`}
          onClick={onDelete}
          disabled={selectedCount === 0 || isBusy}
        >
          <Trash2 className="size-4" />
        </SelectionDockAction>
      </SelectionDock>
      <Modal
        isOpen={isReviewOpen}
        onClose={() => setIsReviewOpen(false)}
        onCloseComplete={() => {
          if (reviewButtonRef.current?.disabled) exitButtonRef.current?.focus()
        }}
        title={reviewSelection}
        header={<h2 className="pr-8 text-sm font-medium">{reviewSelection}</h2>}
        size="md"
        focusFallbackKey={selectedCount}
        footer={
          <Button
            variant="ghost"
            size="sm"
            onClick={onClearAll}
            disabled={selectedCount === 0 || isBusy}
          >
            {clearAll}
          </Button>
        }
      >
        <div className="space-y-density-3 px-4 py-density-4">
          <p className="text-xs text-muted-foreground">
            {t("account:bulk.reviewHint")}
          </p>
          {selectedCount === 0 ? (
            <p className="py-density-6 text-center text-sm text-muted-foreground">
              {t("account:bulk.selectionEmpty")}
            </p>
          ) : (
            <div className="max-h-80 overflow-y-auto">
              {selectedAccounts.map((account) => (
                <label
                  key={account.id}
                  className="flex cursor-pointer items-center gap-x-3 gap-y-density-3 border-b border-border-subtle py-density-3 last:border-0 dark:border-foreground/5"
                >
                  <Checkbox
                    checked
                    onCheckedChange={() => onDeselect(account.id)}
                    disabled={isBusy}
                    aria-label={t("account:bulk.selectAccount", {
                      accountName: account.name,
                    })}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm break-words">
                      {account.name}
                    </span>
                    {!visibleAccountIds.has(account.id) && (
                      <span className="mt-0.5 block text-xs text-warning-text">
                        {t("account:bulk.hiddenAccount")}
                      </span>
                    )}
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </>
  )
}
