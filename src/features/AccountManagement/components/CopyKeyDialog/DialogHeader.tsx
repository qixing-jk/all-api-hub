import { KeyRound } from "lucide-react"
import { useTranslation } from "react-i18next"

import type { DisplaySiteData } from "~/types"

interface DialogHeaderProps {
  account: DisplaySiteData | null
}

/**
 * Header section for copy key dialog, rendering account name and iconography.
 */
export function DialogHeader({ account }: DialogHeaderProps) {
  const { t } = useTranslation("keyManagement")

  return (
    <div className="flex items-center justify-between">
      <div className="flex items-center space-x-3">
        <KeyRound className="h-5 w-5 text-theme-600 dark:text-theme-400" />
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {t("keyManagement:copyKeyDialog.title")}
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground dark:text-secondary-foreground">
            {account?.name}
          </p>
        </div>
      </div>
      {/* close button removed; Modal will provide it */}
    </div>
  )
}
