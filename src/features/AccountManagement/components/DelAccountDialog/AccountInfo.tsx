import type { FC } from "react"
import { useTranslation } from "react-i18next"

import type { DisplaySiteData } from "~/types"

const AccountInfoDetail: FC<{
  label: string
  value: string
  isUrl?: boolean
}> = ({ label, value, isUrl }) => (
  <div className="flex flex-col gap-x-1 gap-y-density-1 sm:flex-row sm:items-start sm:justify-between sm:gap-x-3 sm:gap-y-density-3">
    <span className="shrink-0 text-muted-foreground dark:text-secondary-foreground">
      {label}：
    </span>
    {isUrl ? (
      <span
        className="min-w-0 font-medium break-all text-foreground"
        title={value}
      >
        {value}
      </span>
    ) : (
      <span className="min-w-0 font-medium [overflow-wrap:anywhere] text-foreground">
        {value}
      </span>
    )}
  </div>
)

export const AccountInfo: FC<{ account: DisplaySiteData }> = ({ account }) => {
  const { t } = useTranslation("account")

  return (
    <div className="space-y-density-1 rounded-lg bg-surface-subtle px-3 py-density-3 text-sm dark:bg-card">
      <AccountInfoDetail
        label={t("account:delete.siteName")}
        value={account.name}
      />
      <AccountInfoDetail
        label={t("account:delete.username")}
        value={account.username}
      />
      <AccountInfoDetail
        label={t("account:delete.siteUrl")}
        value={account.baseUrl}
        isUrl
      />
    </div>
  )
}
