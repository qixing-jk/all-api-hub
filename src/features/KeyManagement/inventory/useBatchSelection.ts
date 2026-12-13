import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"

import { getBatchSelectionChecked } from "~/features/KeyManagement/batchSelection"

/** Keeps selection across filters while dropping entries removed from the inventory. */
export function useBatchSelection<T extends { id: string }>(
  eligibleEntries: T[],
  filteredActionEntries: T[],
) {
  const { t } = useTranslation("keyManagement")
  const [selectedEntryIds, setSelectedEntryIds] = useState<Set<string>>(
    () => new Set(),
  )

  const eligibleEntryIds = useMemo(
    () => new Set(eligibleEntries.map((entry) => entry.id)),
    [eligibleEntries],
  )
  const filteredEligibleEntries = useMemo(
    () =>
      filteredActionEntries.filter((entry) => eligibleEntryIds.has(entry.id)),
    [eligibleEntryIds, filteredActionEntries],
  )
  const getGroupSelection = (entries: T[]) => {
    const selectedCount = entries.filter((entry) =>
      selectedEntryIds.has(entry.id),
    ).length
    const checked = getBatchSelectionChecked(selectedCount, entries.length)
    return {
      selectedCount,
      checked,
      onSelectionChange: (next: boolean) => toggleGroupSelection(entries, next),
    }
  }
  const visible = getGroupSelection(filteredEligibleEntries)
  const selectedEntries = useMemo(
    () => eligibleEntries.filter((entry) => selectedEntryIds.has(entry.id)),
    [eligibleEntries, selectedEntryIds],
  )
  useEffect(() => {
    setSelectedEntryIds((prev) => {
      const next = new Set(
        Array.from(prev).filter((entryId) => eligibleEntryIds.has(entryId)),
      )
      return next.size === prev.size ? prev : next
    })
  }, [eligibleEntryIds])

  const getSelectionProps = (entryId: string) => {
    const isBatchSelectable = eligibleEntryIds.has(entryId)
    return {
      isSelected: isBatchSelectable && selectedEntryIds.has(entryId),
      onSelectionChange: isBatchSelectable
        ? (checked: boolean) => toggleGroupSelection([{ id: entryId }], checked)
        : undefined,
      selectionDisabledReason: isBatchSelectable
        ? undefined
        : t("keyManagement:batchSelection.unavailableReason"),
    }
  }

  const toggleGroupSelection = (
    groupEntries: { id: string }[],
    checked: boolean,
  ) => {
    setSelectedEntryIds((prev) => {
      const next = new Set(prev)

      for (const entry of groupEntries) {
        if (checked) {
          next.add(entry.id)
        } else {
          next.delete(entry.id)
        }
      }

      return next
    })
  }

  const clearSelection = () => {
    setSelectedEntryIds(new Set())
  }

  return {
    getGroupSelection,
    filteredEligibleEntries,
    selectedVisibleCount: visible.selectedCount,
    visibleSelectionChecked: visible.checked,
    selectedEntries,
    getSelectionProps,
    toggleFilteredSelection: () =>
      visible.onSelectionChange(visible.checked !== true),
    clearSelection,
  }
}
