import { useTranslation } from "react-i18next"

import { Card, Label, TagFilter } from "~/components/ui"
import { BoundedDateField } from "~/components/ui/BoundedDateField"

type UsageAnalyticsFilterOption = {
  value: string
  label: string
  title?: string
  count?: number
}

interface UsageAnalyticsFiltersCardProps {
  siteOptions: UsageAnalyticsFilterOption[]
  selectedSiteIds: string[]
  onSiteChange: (value: string[]) => void
  accountOptions: UsageAnalyticsFilterOption[]
  selectedAccountIds: string[]
  onAccountChange: (value: string[]) => void
  isAccountFilterDisabled: boolean
  tokenOptions: UsageAnalyticsFilterOption[]
  selectedTokenIds: string[]
  onTokenChange: (value: string[]) => void
  startDay: string
  endDay: string
  minDay: string
  maxDay: string
  onStartDayChange: (value: string) => void
  onEndDayChange: (value: string) => void
}

/**
 * Renders the usage analytics filters card.
 */
export default function UsageAnalyticsFiltersCard({
  siteOptions,
  selectedSiteIds,
  onSiteChange,
  accountOptions,
  selectedAccountIds,
  onAccountChange,
  isAccountFilterDisabled,
  tokenOptions,
  selectedTokenIds,
  onTokenChange,
  startDay,
  endDay,
  minDay,
  maxDay,
  onStartDayChange,
  onEndDayChange,
}: UsageAnalyticsFiltersCardProps) {
  const { t } = useTranslation("usageAnalytics")

  return (
    <Card padding="md">
      <div className="space-y-density-3">
        {/*site filter*/}
        <div>
          <Label className="text-sm font-medium">{t("filters.sites")}</Label>
          <div className="text-xs text-muted-foreground">
            {t("filters.sitesHint")}
          </div>
        </div>
        <TagFilter
          className="[&_[data-tag-filter-chip]]:max-w-full"
          options={siteOptions}
          value={selectedSiteIds}
          onChange={onSiteChange}
          includeAllOption
          allLabel={t("filters.allSites")}
          maxVisibleLines={2}
          disabled={siteOptions.length === 0}
        />

        {/*account filter*/}
        <div>
          <Label className="text-sm font-medium">{t("filters.accounts")}</Label>
          <div className="text-xs text-muted-foreground">
            {t("filters.accountsHint")}
          </div>
        </div>
        <TagFilter
          className="[&_[data-tag-filter-chip]]:max-w-full"
          options={accountOptions}
          value={selectedAccountIds}
          onChange={onAccountChange}
          includeAllOption
          allLabel={t("filters.allAccounts")}
          maxVisibleLines={2}
          disabled={isAccountFilterDisabled}
        />

        {/*API token filter*/}
        <div>
          <Label className="text-sm font-medium">{t("filters.tokens")}</Label>
          <div className="text-xs text-muted-foreground">
            {t("filters.tokensHint")}
          </div>
        </div>
        <TagFilter
          className="[&_[data-tag-filter-chip]]:max-w-full"
          options={tokenOptions}
          value={selectedTokenIds}
          onChange={onTokenChange}
          includeAllOption
          allLabel={t("filters.allTokens")}
          maxVisibleLines={2}
          disabled={tokenOptions.length === 0}
        />

        {/*Date range filter*/}
        <div className="grid grid-cols-1 gap-x-3 gap-y-density-3 md:grid-cols-2">
          <BoundedDateField
            label={t("filters.startDay")}
            value={startDay}
            min={minDay}
            max={maxDay}
            onChange={onStartDayChange}
          />
          <BoundedDateField
            label={t("filters.endDay")}
            value={endDay}
            min={minDay}
            max={maxDay}
            onChange={onEndDayChange}
          />
        </div>
      </div>
    </Card>
  )
}
