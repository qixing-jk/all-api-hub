import type { TFunction } from "i18next"

/** Compare what is visible without modifying provider IDs or key names. */
export function visibleOptionLabel(label: string) {
  return label
    .replace(/\p{Default_Ignorable_Code_Point}/gu, "")
    .normalize()
    .trim()
    .replace(/\s+/g, " ")
}

/** Keep group aliases distinct from other IDs, including before a multiplier is added. */
export function distinctModelOptions(
  options: readonly {
    value: string
    label: string
    alias?: string
    collisionLabel?: string
  }[],
  reservedLabels: readonly string[] = [],
) {
  const reserved = new Set(reservedLabels.map(visibleOptionLabel))
  const ids = new Set(options.map(({ value }) => visibleOptionLabel(value)))
  const duplicates = new Set<string>()
  for (const { value, label, alias } of options) {
    const key = visibleOptionLabel(label)
    if (
      reserved.has(key) ||
      (key !== visibleOptionLabel(value) && ids.has(key)) ||
      (alias !== undefined &&
        alias !== value &&
        ids.has(visibleOptionLabel(alias)))
    )
      duplicates.add(key)
    reserved.add(key)
  }
  for (const id of ids) reserved.add(id)
  return options.map(({ value, label, collisionLabel }) => {
    if (!duplicates.has(visibleOptionLabel(label))) return { value, label }
    let unique = collisionLabel ?? `${value} · ${label}`
    while (reserved.has(visibleOptionLabel(unique))) unique = `#${unique}`
    reserved.add(visibleOptionLabel(unique))
    return { value, label: unique }
  })
}

/** Returns a finite group ratio when the source provides one. */
export function resolveKnownGroupRatio(
  group: string,
  groupRatios: Record<string, number>,
) {
  const ratio = groupRatios[group]
  return typeof ratio === "number" && Number.isFinite(ratio) ? ratio : undefined
}

/** Formats a group name with its ratio for consistent UI display. */
export function formatGroupLabel(group: string, ratio: number) {
  return `${group} (${ratio}x)`
}

/** Formats a group name by resolving its ratio from the provided ratio map. */
export function formatGroupLabelFromRatios(
  group: string,
  groupRatios: Record<string, number>,
  displayNames?: Readonly<Record<string, string>>,
) {
  const ratio = resolveKnownGroupRatio(group, groupRatios)
  const name = resolveGroupDisplayName(group, displayNames)
  return ratio === undefined ? name : formatGroupLabel(name, ratio)
}

/** Group identifiers are provider input, including names shared with object prototype properties. */
export function resolveGroupDisplayName(
  group: string,
  displayNames?: Readonly<Record<string, string>>,
): string {
  return displayNames && Object.hasOwn(displayNames, group)
    ? (displayNames[group] ?? group)
    : group
}

/** Explain the ranking scope whether the best group appears in a chip or a price badge. */
export function optimalGroupTitle(
  t: TFunction<"modelList">,
  group: string | undefined,
  allAccounts: boolean,
  lowest: boolean,
) {
  if (lowest)
    return allAccounts
      ? t("optimalGroupLowestPriceWithinAccountFilters", { group })
      : t("optimalGroupLowestPriceWithinBillingMode", { group })
  return allAccounts
    ? t("optimalGroupWithinAccountFilters", { group })
    : t("optimalGroupWithinSelectedGroups", { group })
}
