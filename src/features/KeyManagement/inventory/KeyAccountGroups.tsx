import { Fragment, type ReactNode } from "react"
import { Virtuoso } from "react-virtuoso"

const GROUP_LAYOUT = {
  maxUnvirtualized: 20,
  headerHeightPx: 64,
  expandedHeightPx: 250,
  overscanPx: 240,
} as const

/** Bound mounted key cards on large inventories while retaining small-list layout. */
export function KeyAccountGroups<Group extends { account: { id: string } }>({
  groups,
  renderGroup,
  hasNavigationTarget,
  collapsedAccountIds,
}: {
  groups: Group[]
  renderGroup: (group: Group) => ReactNode
  hasNavigationTarget: boolean
  collapsedAccountIds: ReadonlySet<string>
}) {
  // Targeted workflows locate and focus a concrete DOM row. Keep that row
  // mounted for their existing navigation and guided-action lifecycle.
  if (groups.length <= GROUP_LAYOUT.maxUnvirtualized || hasNavigationTarget) {
    return (
      <div className="space-y-density-3">
        {groups.map((group) => (
          <Fragment key={group.account.id}>{renderGroup(group)}</Fragment>
        ))}
      </div>
    )
  }

  // On search recovery, estimate one expanded card per group until Virtuoso
  // measures the actual content. Header height alone overmounts expensive cards.
  const allExpanded =
    collapsedAccountIds.size === 0 ||
    groups.every(({ account }) => !collapsedAccountIds.has(account.id))
  return (
    <Virtuoso
      data={groups}
      computeItemKey={(_, group) => group.account.id}
      defaultItemHeight={
        allExpanded
          ? GROUP_LAYOUT.expandedHeightPx
          : GROUP_LAYOUT.headerHeightPx
      }
      increaseViewportBy={GROUP_LAYOUT.overscanPx}
      useWindowScroll
      itemContent={(_, group) => (
        <div className="pb-density-3">{renderGroup(group)}</div>
      )}
    />
  )
}
