import type { AccountGroupOption } from "~/features/ModelList/presentation/modelListItems"
import { normalizeGroupNames } from "~/services/modelCatalog/groupFacts"

interface GroupAvailabilityInput {
  sourceId: string
  accountId: string
  usableGroups: readonly string[]
  groupDisplayNames?: Readonly<Record<string, string>>
  /** Ratio keys are normalized by the group-context boundary. */
  groupRatios: Readonly<Record<string, number>>
}

interface GroupAvailability {
  availableGroupsBySourceId: Record<string, string[]>
  availableAccountGroupsByAccountId: Record<string, string[]>
  availableAccountGroupOptionsByAccountId: Record<string, AccountGroupOption[]>
}

/** Keeps each immutable dictionary at the position of its last row. */
function recordGroupDisplayNames(
  ordered: Set<Readonly<Record<string, string>>>,
  dictionary: Readonly<Record<string, string>> | undefined,
) {
  if (!dictionary) return
  ordered.delete(dictionary)
  ordered.add(dictionary)
}

/** Merge each immutable dictionary once, preserving the last row's overrides. */
export function mergeGroupDisplayNames(
  dictionaries: Iterable<Readonly<Record<string, string>> | undefined>,
): Record<string, string> {
  const ordered = new Set<Readonly<Record<string, string>>>()
  for (const dictionary of dictionaries) {
    recordGroupDisplayNames(ordered, dictionary)
  }
  return Object.fromEntries([...ordered].flatMap(Object.entries))
}

/** Derives ordered access indexes and conservative account-level display ratios. */
export function deriveGroupAvailability(
  items: readonly GroupAvailabilityInput[],
): GroupAvailability {
  const namesByAccount = new Map<
    string,
    Set<Readonly<Record<string, string>>>
  >()
  const groupsBySourceId = new Map<string, Set<string>>()
  const ratiosByAccountId = new Map<string, Map<string, number | undefined>>()

  for (const item of items) {
    const names = namesByAccount.get(item.accountId) ?? new Set()
    recordGroupDisplayNames(names, item.groupDisplayNames)
    namesByAccount.set(item.accountId, names)
    const sourceGroups =
      groupsBySourceId.get(item.sourceId) ?? new Set<string>()
    const accountRatios =
      ratiosByAccountId.get(item.accountId) ??
      new Map<string, number | undefined>()

    for (const group of normalizeGroupNames(item.usableGroups)) {
      sourceGroups.add(group)
      const ratio = item.groupRatios[group]
      const finiteRatio = Number.isFinite(ratio) ? ratio : undefined
      if (!accountRatios.has(group)) {
        accountRatios.set(group, finiteRatio)
      } else if (accountRatios.get(group) !== finiteRatio) {
        // Once any row disagrees or lacks a ratio, later rows cannot restore it.
        accountRatios.set(group, undefined)
      }
    }

    groupsBySourceId.set(item.sourceId, sourceGroups)
    ratiosByAccountId.set(item.accountId, accountRatios)
  }

  return {
    availableGroupsBySourceId: Object.fromEntries(
      Array.from(groupsBySourceId, ([sourceId, groups]) => [
        sourceId,
        [...groups],
      ]),
    ),
    availableAccountGroupsByAccountId: Object.fromEntries(
      Array.from(ratiosByAccountId, ([accountId, ratios]) => [
        accountId,
        [...ratios.keys()],
      ]),
    ),
    availableAccountGroupOptionsByAccountId: Object.fromEntries(
      Array.from(ratiosByAccountId, ([accountId, ratios]) => {
        const names = mergeGroupDisplayNames(
          namesByAccount.get(accountId) ?? [],
        )
        return [
          accountId,
          Array.from(ratios, ([name, ratio]): AccountGroupOption => ({
            name,
            ...(Object.hasOwn(names, name) ? { displayName: names[name] } : {}),
            ...(ratio === undefined ? {} : { ratio }),
          })),
        ]
      }),
    ),
  }
}
