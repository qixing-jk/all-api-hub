import { AnimatePresence, motion, useReducedMotion } from "framer-motion"
import type { TFunction } from "i18next"

import { Badge, Separator } from "~/components/ui"
import type { SiteAccount } from "~/types"

import { DedupeAccountCard } from "./DedupeAccountCard"
import type {
  DedupeAccountsDialogGroup,
  DedupeAccountsKeepChangeInput,
} from "./types"
import { formatDedupeGroupIdentityLabel } from "./utils"

export interface DedupeAccountsGroupsListProps {
  groups: DedupeAccountsDialogGroup[]
  accountLabelById: Map<string, string>
  orderedIndexByAccountId: Map<string, number>
  pinnedAccountIds: string[]
  detailsOpenByAccountId: Record<string, true>
  isWorking: boolean
  t: TFunction
  onKeepChange: (input: DedupeAccountsKeepChangeInput) => void
  onToggleDetails: (accountId: string) => void
}

/**
 * Renders scanned duplicate groups and their accounts for a keep/delete preview.
 */
export function DedupeAccountsGroupsList({
  groups,
  accountLabelById,
  orderedIndexByAccountId,
  pinnedAccountIds,
  detailsOpenByAccountId,
  isWorking,
  t,
  onKeepChange,
  onToggleDetails,
}: DedupeAccountsGroupsListProps) {
  const shouldReduceMotion = useReducedMotion()
  const transition = {
    duration: shouldReduceMotion ? 0 : 0.2,
    ease: "easeOut",
  } as const

  return (
    <div className="space-y-density-3">
      <AnimatePresence initial={false}>
        {groups.map((group) => (
          <motion.div
            key={group.groupId}
            layout="position"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition}
          >
            <DedupeAccountsGroupCard
              group={group}
              accountLabelById={accountLabelById}
              orderedIndexByAccountId={orderedIndexByAccountId}
              pinnedAccountIds={pinnedAccountIds}
              detailsOpenByAccountId={detailsOpenByAccountId}
              isWorking={isWorking}
              t={t}
              onKeepChange={onKeepChange}
              onToggleDetails={onToggleDetails}
            />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}

/**
 * Stable ordering for displaying accounts in a group: prefer user-defined order when available.
 */
function sortAccountsByOrder({
  accounts,
  orderedIndexByAccountId,
}: {
  accounts: SiteAccount[]
  orderedIndexByAccountId: Map<string, number>
}) {
  return [...accounts].sort((a, b) => {
    const aOrder = orderedIndexByAccountId.get(a.id)
    const bOrder = orderedIndexByAccountId.get(b.id)
    if (aOrder !== undefined && bOrder !== undefined) {
      return aOrder - bOrder
    }
    if (aOrder !== undefined) return -1
    if (bOrder !== undefined) return 1
    return 0
  })
}

/**
 * One duplicate group fieldset, including per-account selection and details toggles.
 */
function DedupeAccountsGroupCard({
  group,
  accountLabelById,
  orderedIndexByAccountId,
  pinnedAccountIds,
  detailsOpenByAccountId,
  isWorking,
  t,
  onKeepChange,
  onToggleDetails,
}: {
  group: DedupeAccountsDialogGroup
  accountLabelById: Map<string, string>
  orderedIndexByAccountId: Map<string, number>
  pinnedAccountIds: string[]
  detailsOpenByAccountId: Record<string, true>
  isWorking: boolean
  t: TFunction
  onKeepChange: (input: DedupeAccountsKeepChangeInput) => void
  onToggleDetails: (accountId: string) => void
}) {
  const shouldReduceMotion = useReducedMotion()
  const transition = {
    duration: shouldReduceMotion ? 0 : 0.2,
    ease: "easeOut",
  } as const
  const orderedGroupAccounts = sortAccountsByOrder({
    accounts: group.accounts,
    orderedIndexByAccountId,
  })
  const identityLabel = formatDedupeGroupIdentityLabel(group.key, t)

  return (
    <fieldset
      disabled={isWorking}
      className="rounded-lg border border-border bg-card px-4 py-density-4"
    >
      <legend className="sr-only">
        {group.key.origin} · {identityLabel}
      </legend>
      <div className="flex flex-wrap items-start justify-between gap-density-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-foreground">
            {group.key.origin}
          </div>
          <div className="text-xs text-muted-foreground">{identityLabel}</div>
        </div>
        <Badge variant="danger">
          {t("account:dedupe.duplicateCount", {
            count: group.accounts.length,
          })}
        </Badge>
      </div>

      <Separator className="my-density-3" />

      <div className="space-y-density-2">
        <AnimatePresence initial={false}>
          {orderedGroupAccounts.map((account) => (
            <motion.div
              key={account.id}
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={transition}
            >
              <DedupeAccountCard
                account={account}
                group={{ ...group, reason: group.key.reason }}
                accountLabelById={accountLabelById}
                pinnedAccountIds={pinnedAccountIds}
                detailsOpenByAccountId={detailsOpenByAccountId}
                isWorking={isWorking}
                t={t}
                onKeepChange={onKeepChange}
                onToggleDetails={onToggleDetails}
              />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </fieldset>
  )
}
