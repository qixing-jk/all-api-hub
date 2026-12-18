import { Ellipsis } from "lucide-react"
import { useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Button, IconButton } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"

interface UsageHistorySyncRowActionsProps {
  resume?: boolean
  retry?: boolean
  accountId: string
  isSyncing: boolean
  onSync: (accountId: string) => void | Promise<void>
}

/**
 * Row-level actions for the usage-history sync state table.
 */
export default function UsageHistorySyncRowActions({
  resume,
  retry,
  accountId,
  isSyncing,
  onSync,
}: UsageHistorySyncRowActionsProps) {
  const { t } = useTranslation("usageAnalytics")
  const [isActionPending, setIsActionPending] = useState(false)
  const isActionPendingRef = useRef(false)

  const handleSync = async () => {
    if (isActionPendingRef.current) return

    isActionPendingRef.current = true
    setIsActionPending(true)
    try {
      await onSync(accountId)
    } finally {
      isActionPendingRef.current = false
      setIsActionPending(false)
    }
  }

  if (resume || retry)
    return (
      <Button
        variant="outline"
        size="sm"
        disabled={isSyncing}
        loading={isActionPending}
        onClick={() => void handleSync()}
      >
        {retry ? t("common:actions.retry") : t("dashboard.resume")}
      </Button>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton
          size="default"
          variant="ghost"
          className="h-(--density-control-sm) w-(--density-control-sm)"
          aria-label={t("syncTab.table.rowActions")}
          disabled={isSyncing}
          loading={isActionPending}
        >
          <Ellipsis className="h-4 w-4" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        <DropdownMenuItem
          onClick={() => void handleSync()}
          disabled={isSyncing}
        >
          {isSyncing
            ? t("syncTab.actions.syncing")
            : t("syncTab.actions.syncAccount")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
