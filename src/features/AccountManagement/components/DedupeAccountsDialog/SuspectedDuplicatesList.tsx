import type { TFunction } from "i18next"
import { useId } from "react"

import { DateTime } from "~/components/DateTime"
import { Badge, Button } from "~/components/ui"
import type { SuspectedDuplicateAccountGroup } from "~/services/accounts/identity/accountDedupe"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

/** Cross-domain matches with explicit per-account actions, outside bulk cleanup. */
export function SuspectedDuplicatesList({
  groups,
  accountLabelById,
  isWorking,
  separated,
  onReviewAccount,
  onDeleteAccount,
  t,
}: {
  groups: SuspectedDuplicateAccountGroup[]
  accountLabelById: Map<string, string>
  isWorking: boolean
  separated: boolean
  onReviewAccount?: (accountId: string) => void
  onDeleteAccount?: (accountId: string) => void
  t: TFunction
}) {
  const headingId = useId()
  if (groups.length === 0) return null
  return (
    <section
      aria-labelledby={headingId}
      className={
        separated
          ? "mt-density-6 space-y-density-3 border-t border-border pt-density-5"
          : "space-y-density-3"
      }
    >
      <h3 id={headingId} className="text-sm font-semibold text-foreground">
        {t("ui:dialog.dedupeAccounts.suspected.title")}
      </h3>
      <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
        {t("ui:dialog.dedupeAccounts.suspected.description")}
      </p>
      {groups.map((group) => (
        <div
          key={group.id}
          className="overflow-hidden rounded-lg border border-border bg-card"
        >
          <div className="space-y-density-1 bg-warning-soft px-3 py-density-3 text-sm [overflow-wrap:anywhere] break-words text-warning-soft-foreground">
            <div>
              {t("ui:dialog.dedupeAccounts.userId", { userId: group.userId })}
            </div>
            {group.siteName && (
              <div>
                {t("ui:dialog.dedupeAccounts.suspected.sameName", {
                  name: group.siteName,
                })}
              </div>
            )}
            {group.rootDomain && (
              <div>
                {t("ui:dialog.dedupeAccounts.suspected.sameDomain", {
                  domain: group.rootDomain,
                })}
              </div>
            )}
          </div>
          <ul className="divide-y divide-border-subtle dark:divide-border">
            {group.accounts.map((account) => (
              <li
                key={account.id}
                className="min-w-0 space-y-density-2 px-3 py-density-3 text-sm"
              >
                <div className="flex flex-wrap items-start justify-between gap-density-2">
                  <div className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere] text-foreground">
                    {accountLabelById.get(account.id) ?? account.site_name}
                  </div>
                  {account.disabled && (
                    <Badge size="sm" variant="secondary">
                      {t("account:list.site.disabled")}
                    </Badge>
                  )}
                </div>
                <div className="break-all text-muted-foreground dark:text-secondary-foreground">
                  {account.site_url}
                </div>
                <div className="flex flex-wrap items-end justify-between gap-density-2">
                  <div className="min-w-0 text-xs [overflow-wrap:anywhere] text-muted-foreground">
                    {t("ui:dialog.dedupeAccounts.details.lastSync")}:{" "}
                    <DateTime
                      value={account.last_sync_time}
                      mode={TIME_DISPLAY_MODES.Relative}
                      fallback={t("common:labels.notAvailable")}
                    />
                  </div>
                  <div className="flex flex-wrap gap-density-2">
                    {onReviewAccount && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isWorking}
                        onClick={() => onReviewAccount(account.id)}
                        aria-label={t(
                          "ui:dialog.dedupeAccounts.suspected.reviewAccount",
                          {
                            name:
                              accountLabelById.get(account.id) ??
                              account.site_name,
                          },
                        )}
                      >
                        {t("ui:dialog.dedupeAccounts.suspected.review")}
                      </Button>
                    )}
                    {onDeleteAccount && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-destructive-text hover:text-destructive-text"
                        disabled={isWorking}
                        onClick={() => onDeleteAccount(account.id)}
                        aria-label={t(
                          "ui:dialog.dedupeAccounts.suspected.deleteAccount",
                          {
                            name:
                              accountLabelById.get(account.id) ??
                              account.site_name,
                          },
                        )}
                      >
                        {t("common:actions.delete")}
                      </Button>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
