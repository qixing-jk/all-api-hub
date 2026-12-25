import type { ReactNode } from "react"

import AccountBalanceSummary from "~/features/AccountManagement/components/AccountBalanceSummary"
import { TokenStats } from "~/features/AccountManagement/components/TokenStats"
import { SITE_DAY_MODES } from "~/features/UsageAnalytics/siteDayUsageModel"

import { UpdateTimeAndWarning } from "./UpdateTimeAndWarning"

interface BalanceSectionProps {
  shareAction?: ReactNode
  /** Requests filtering the account list down to the currently detected site. */
  onFilterCurrentSiteAccounts?: (query: string) => void
}

/**
 * Account overview content for the popup.
 * Background and padding are owned by the parent container.
 */
const BalanceSection = ({
  shareAction,
  onFilterCurrentSiteAccounts,
}: BalanceSectionProps) => {
  return (
    <AccountBalanceSummary
      shareAction={shareAction}
      additionalSummary={<TokenStats compactCoverage />}
      additionalDetails={<TokenStats detailed />}
      telemetryFooter={
        <UpdateTimeAndWarning
          onFilterCurrentSiteAccounts={onFilterCurrentSiteAccounts}
        />
      }
      siteDaySummaryMode={SITE_DAY_MODES.Hotspot}
    />
  )
}

export default BalanceSection
