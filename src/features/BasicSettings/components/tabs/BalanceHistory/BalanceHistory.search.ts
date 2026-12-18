import { END_OF_DAY_REFRESH_TIME_LABEL } from "~/features/BalanceHistory/contracts"
import {
  buildControlDefinition,
  buildSectionDefinition,
  DEFAULT_BREADCRUMBS,
} from "~/features/OptionsSearch/registryHelpers"
import type { OptionsSearchItemDefinition } from "~/features/OptionsSearch/types"

export const balanceHistorySearchSections: OptionsSearchItemDefinition[] = [
  buildSectionDefinition(
    "section:balance-history",
    "balanceHistory",
    "balance-history",
    "balanceHistory:title",
    280,
    { keywordKeys: ["common:actions.reset"] },
  ),
]

export const balanceHistorySearchControls: OptionsSearchItemDefinition[] = [
  buildControlDefinition(
    "control:balance-history-enabled",
    "balanceHistory",
    "balance-history-enabled",
    "balanceHistory:settings.enabled",
    580,
    {
      descriptionKey: "balanceHistory:settings.enabledHint",
      breadcrumbsKeys: [
        ...DEFAULT_BREADCRUMBS,
        "settings:tabs.balanceHistory",
        "balanceHistory:title",
      ],
      keywords: ["balance history", "history"],
    },
  ),
  buildControlDefinition(
    "control:balance-history-end-of-day-capture",
    "balanceHistory",
    "balance-history-end-of-day-capture",
    "balanceHistory:settings.endOfDayCapture",
    581,
    {
      descriptionKey: "balanceHistory:settings.endOfDayCaptureHint",
      breadcrumbsKeys: [
        ...DEFAULT_BREADCRUMBS,
        "settings:tabs.balanceHistory",
        "balanceHistory:title",
      ],
      keywords: [
        "balance history",
        "end of day",
        "capture",
        END_OF_DAY_REFRESH_TIME_LABEL,
      ],
    },
  ),
  buildControlDefinition(
    "control:balance-history-estimated-today-income",
    "balanceHistory",
    "balance-history-estimated-today-income",
    "balanceHistory:settings.estimatedTodayIncome",
    582,
    {
      descriptionKey: "balanceHistory:settings.estimatedTodayIncomeHint",
      breadcrumbsKeys: [
        ...DEFAULT_BREADCRUMBS,
        "settings:tabs.balanceHistory",
        "balanceHistory:title",
      ],
      keywords: [
        "balance history",
        "estimated today income",
        "estimated income",
        "today income",
        "income",
      ],
    },
  ),
  buildControlDefinition(
    "control:balance-history-retention-days",
    "balanceHistory",
    "balance-history-retention-days",
    "balanceHistory:settings.retentionDays",
    583,
    {
      breadcrumbsKeys: [
        ...DEFAULT_BREADCRUMBS,
        "settings:tabs.balanceHistory",
        "balanceHistory:title",
      ],
      keywords: ["balance history", "retention", "days"],
    },
  ),
  buildControlDefinition(
    "control:balance-history-apply-settings",
    "balanceHistory",
    "balance-history-apply-settings",
    "balanceHistory:actions.applySettings",
    584,
    {
      breadcrumbsKeys: [
        ...DEFAULT_BREADCRUMBS,
        "settings:tabs.balanceHistory",
        "balanceHistory:title",
      ],
      keywords: ["balance history", "save", "apply settings"],
    },
  ),
]
