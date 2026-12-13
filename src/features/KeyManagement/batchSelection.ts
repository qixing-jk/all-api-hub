/** Empty groups stay unchecked even when every eligible entry is selected. */
export function getBatchSelectionChecked(
  selected: number,
  total: number,
): boolean | "indeterminate" {
  if (selected === 0) return false
  return selected === total ? true : "indeterminate"
}
