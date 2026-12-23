import type { TFunction } from "i18next"

import {
  AUTO_CHECKIN_SKIP_CATEGORIES,
  AUTO_CHECKIN_SKIP_CATEGORY_REASONS,
} from "~/features/AutoCheckin/results/skipCategories"
import {
  countAutoCheckinResultReasonCategories,
  countAutoCheckinResultReasons,
  EMPTY_AUTO_CHECKIN_RESULT_FILTER,
  filterAutoCheckinResults,
  isAutoCheckinReasonFilterActive,
  resolveAutoCheckinReasonScope,
  type AutoCheckinResultFilter,
} from "~/features/AutoCheckin/utils/autoCheckin"
import { type AutoCheckinSkipCategory } from "~/services/checkin/autoCheckin/reasonCatalog"
import {
  translateAutoCheckinSkipReason,
  type AutoCheckinSkipReason,
  type CheckinAccountResult,
} from "~/types/autoCheckin"

interface ReasonFilterOption {
  value: AutoCheckinSkipReason
  label: string
  count: number
}

interface ReasonCategoryFilterOption {
  value: AutoCheckinSkipCategory
  label: string
  count: number
  selected: boolean
  /** Precise reasons this category resolves to, derived from the results. */
  reasons: ReasonFilterOption[]
  selectedReasonCount: number
}

// i18next-cli needs literal property names to extract these seven labels.
// The Record still checks that every category has a translation key.
const REASON_CATEGORY_LABEL_KEYS: Record<
  AutoCheckinSkipCategory,
  `autoCheckin:execution.filters.${string}`
> = {
  action_required: "autoCheckin:execution.filters.skipCategoryActionRequired",
  waiting: "autoCheckin:execution.filters.skipCategoryWaiting",
  account_disabled: "autoCheckin:execution.filters.skipCategoryAccountDisabled",
  disabled: "autoCheckin:execution.filters.skipCategoryDisabled",
  unsupported: "autoCheckin:execution.filters.skipCategoryUnsupported",
  expected: "autoCheckin:execution.filters.skipCategoryExpected",
  unclassified: "autoCheckin:execution.filters.skipCategoryUnclassified",
}

/** Compute the reason menu and its summary from the same filtered account evidence. */
export function getResultReasonOptions(
  t: TFunction,
  accountResults: readonly CheckinAccountResult[],
  filter: AutoCheckinResultFilter,
  keyword: string,
) {
  // The reason control narrows the reason-carrying statuses currently in the
  // result scope; without a status selection it covers all of them.
  const reasonScope = resolveAutoCheckinReasonScope(filter.statuses)
  const scopedResults =
    reasonScope.length > 0
      ? filterAutoCheckinResults(
          accountResults,
          { ...EMPTY_AUTO_CHECKIN_RESULT_FILTER, statuses: reasonScope },
          keyword,
          t,
        )
      : []
  const reasonCategoryCounts =
    countAutoCheckinResultReasonCategories(scopedResults)
  const reasonCounts = countAutoCheckinResultReasons(scopedResults)
  const reasonOptions: ReasonCategoryFilterOption[] =
    AUTO_CHECKIN_SKIP_CATEGORIES.map((category) => {
      const reasons = AUTO_CHECKIN_SKIP_CATEGORY_REASONS[category]
        .filter(
          (reason) =>
            reasonCounts[reason] > 0 || filter.reason.reasons.includes(reason),
        )
        .map((reason) => ({
          value: reason,
          label: translateAutoCheckinSkipReason(t, reason),
          count: reasonCounts[reason],
        }))

      return {
        value: category,
        label: t(REASON_CATEGORY_LABEL_KEYS[category]),
        count: reasonCategoryCounts[category],
        selected: filter.reason.categories.includes(category),
        reasons,
        selectedReasonCount: reasons.filter((reason) =>
          filter.reason.reasons.includes(reason.value),
        ).length,
      }
    }).filter(
      (option) =>
        option.count > 0 || option.selected || option.selectedReasonCount > 0,
    )
  const isReasonFilterActive = isAutoCheckinReasonFilterActive(filter)
  const selectedReasonFilterCount =
    filter.reason.categories.length + filter.reason.reasons.length
  const [singleReasonCategory] = filter.reason.categories
  const reasonSummary = !isReasonFilterActive
    ? t("autoCheckin:execution.filters.reasonAll")
    : filter.reason.reasons.length === 0 &&
        singleReasonCategory !== undefined &&
        filter.reason.categories.length === 1
      ? t(REASON_CATEGORY_LABEL_KEYS[singleReasonCategory])
      : t("autoCheckin:execution.filters.selectedReasons", {
          count: selectedReasonFilterCount,
        })
  const showsReasonControl = reasonOptions.length > 0 || isReasonFilterActive

  return {
    reasonScope,
    reasonOptions,
    isReasonFilterActive,
    selectedReasonFilterCount,
    reasonSummary,
    showsReasonControl,
  }
}
