import { useTranslation } from "react-i18next"

import { Badge, SearchableSelect } from "~/components/ui"
import {
  distinctModelOptions,
  formatGroupLabelFromRatios,
  resolveGroupDisplayName,
} from "~/features/ModelList/groups/groupLabels"
import { cn } from "~/lib/utils"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"

const GROUP_SELECT_VALUES = {
  ALL: "all",
  GROUP_PREFIX: "group:",
  EMPTY: "",
} as const

/** Selects the quote group for one account model within the active account filter. */
export function AccountModelGroupSelect({
  selectedGroup,
  groups,
  excludedGroups,
  groupRatios,
  displayNames,
  selectionKind = OFFER_SCOPE.GROUP,
  segmented = false,
  onChange,
}: {
  selectedGroup?: string
  groups: string[]
  excludedGroups: string[]
  groupRatios: Record<string, number>
  displayNames?: Record<string, string>
  selectionKind?: typeof OFFER_SCOPE.GROUP | typeof OFFER_SCOPE.ROUTE
  segmented?: boolean
  onChange: (
    selection:
      | { kind: typeof OFFER_SCOPE.GROUP; group: string | undefined }
      | { kind: typeof OFFER_SCOPE.ROUTE; route: string | undefined },
  ) => void
}) {
  const { t } = useTranslation("modelList")
  const included = new Set(
    groups.filter((group) => !excludedGroups.includes(group)),
  )
  const segmentClass =
    segmented &&
    "h-full rounded-full rounded-s-none border-0 bg-surface-subtle px-2.25 py-0 text-foreground"
  const allLabel = `${t("allAccountGroups")} (${included.size})`
  // A label must not change to the ID of a group the user just excluded.
  const options = distinctModelOptions(
    groups.map((group) => ({
      value: group,
      alias: resolveGroupDisplayName(group, displayNames),
      label: formatGroupLabelFromRatios(group, groupRatios, displayNames),
    })),
    [allLabel],
  ).filter(({ value }) => included.has(value))
  const [onlyGroup] = options
  if (options.length === 1 && onlyGroup !== undefined) {
    return (
      <Badge
        variant="secondary"
        size="sm"
        className={cn(
          "max-w-full min-w-0 text-xs font-medium whitespace-nowrap",
          segmentClass,
        )}
        title={t("modelList:accountGroupFilter.selectedSummary", {
          selected: 1,
          total: 1,
        })}
      >
        <span className="truncate">{onlyGroup.label}</span>
      </Badge>
    )
  }
  const selected = options.find(({ value }) => value === selectedGroup)
  const hasOverride = selected !== undefined
  const selectedCount = hasOverride ? 1 : included.size
  const activeLabel = selected?.label ?? t("allAccountGroups")
  return (
    <SearchableSelect
      wrapOptionLabels
      className={cn(
        "h-auto min-h-0 w-auto max-w-full min-w-0 gap-1 rounded-full border-transparent bg-secondary px-2 py-0.5 text-xs font-medium whitespace-nowrap text-secondary-foreground shadow-none hover:bg-secondary/80 dark:hover:bg-secondary/80 [&_svg]:size-3",
        segmentClass,
        segmented && "hover:bg-secondary dark:hover:bg-secondary",
      )}
      contentClassName="w-64 max-w-[calc(100vw-2rem)]"
      aria-label={
        selectionKind === OFFER_SCOPE.ROUTE
          ? t("groupQuotes.currentRoute", { group: activeLabel })
          : t("modelGroupQuickSelect")
      }
      title={t("modelList:accountGroupFilter.selectedSummary", {
        selected: selectedCount,
        total: included.size,
      })}
      value={
        hasOverride
          ? `${GROUP_SELECT_VALUES.GROUP_PREFIX}${selectedGroup}`
          : included.size > 0
            ? GROUP_SELECT_VALUES.ALL
            : GROUP_SELECT_VALUES.EMPTY
      }
      placeholder={t("modelList:accountGroupFilter.selectedSummary", {
        selected: selectedCount,
        total: included.size,
      })}
      options={[
        {
          value: GROUP_SELECT_VALUES.ALL,
          label: allLabel,
        },
        ...options.map(({ value, label }) => ({
          value: `${GROUP_SELECT_VALUES.GROUP_PREFIX}${value}`,
          label,
        })),
      ]}
      onChange={(value) => {
        const selection =
          value === GROUP_SELECT_VALUES.ALL
            ? undefined
            : value.slice(GROUP_SELECT_VALUES.GROUP_PREFIX.length)
        onChange(
          selectionKind === OFFER_SCOPE.ROUTE
            ? { kind: OFFER_SCOPE.ROUTE, route: selection }
            : { kind: OFFER_SCOPE.GROUP, group: selection },
        )
      }}
    />
  )
}
