import type { TFunction } from "i18next"

import { getAutoCheckinActionLabel } from "~/features/OptionsOverview/automation/autoCheckinPanelText"
import {
  OPTIONS_OVERVIEW_AUTOMATION_STATUS_LABELS as AUTOMATION_STATUS_LABELS,
  OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS,
  OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS,
  OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS,
  OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_ROW_IDS as SUMMARY_ROW_IDS,
  OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_VALUE_TYPES as SUMMARY_VALUE_TYPES,
} from "~/features/OptionsOverview/ids"
import type { OptionsOverviewAutomationItem } from "~/features/OptionsOverview/types"
import {
  getTimeDisplay,
  TIME_DISPLAY_MODES,
  type TimeDisplayMode,
} from "~/utils/core/timeDisplay"
import i18n from "~/utils/i18n/core"

type AutomationItemId = OptionsOverviewAutomationItem["id"]
type AutomationSummaryRowId =
  OptionsOverviewAutomationItem["summaryRows"][number]["id"]
type AutomationActionId = OptionsOverviewAutomationItem["actions"][number]["id"]
type AutomationStatusLabel = OptionsOverviewAutomationItem["statusLabel"]
type AutomationTextResolver = (t: TFunction) => string

const automationDisabledDescriptionResolvers = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: (t: TFunction) =>
    t("optionsOverview:automation.empty.autoCheckin.disabled"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: (t: TFunction) =>
    t("optionsOverview:automation.empty.siteAnnouncements.disabled"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: (t: TFunction) =>
    t("optionsOverview:automation.empty.managedSiteModelSync.disabled"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: (t: TFunction) =>
    t("optionsOverview:automation.empty.webdavAutoSync.disabled"),
} as const satisfies Record<AutomationItemId, (t: TFunction) => string>

const automationItemLabelResolvers = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: (t: TFunction) =>
    t("optionsOverview:automation.items.autoCheckin.label"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: (t: TFunction) =>
    t("optionsOverview:automation.items.siteAnnouncements.label"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: (t: TFunction) =>
    t("optionsOverview:automation.items.managedSiteModelSync.label"),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: (t: TFunction) =>
    t("optionsOverview:automation.items.webdavAutoSync.label"),
} as const satisfies Record<AutomationItemId, (t: TFunction) => string>

const sharedSummaryRowLabelResolvers: Partial<
  Record<AutomationSummaryRowId, AutomationTextResolver>
> = {
  [SUMMARY_ROW_IDS.lastRun]: (t) => t("optionsOverview:autoCheckin.lastRun"),
  [SUMMARY_ROW_IDS.success]: (t) =>
    t("optionsOverview:automation.metrics.success"),
  [SUMMARY_ROW_IDS.failed]: (t) =>
    t("optionsOverview:automation.metrics.failed"),
  [SUMMARY_ROW_IDS.unsupported]: (t) =>
    t("optionsOverview:automation.metrics.unsupported"),
  [SUMMARY_ROW_IDS.skipped]: (t) =>
    t("optionsOverview:automation.metrics.skipped"),
}

const automationSummaryRowLabelResolvers: Record<
  AutomationItemId,
  Partial<Record<AutomationSummaryRowId, AutomationTextResolver>>
> = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: {
    [SUMMARY_ROW_IDS.nextRun]: (t: TFunction) =>
      t("optionsOverview:autoCheckin.nextRun"),
    [SUMMARY_ROW_IDS.nextRetry]: (t: TFunction) =>
      t("optionsOverview:autoCheckin.nextRetry"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: {
    [SUMMARY_ROW_IDS.interval]: (t: TFunction) =>
      t("optionsOverview:automation.items.siteAnnouncements.interval"),
    [SUMMARY_ROW_IDS.records]: (t: TFunction) =>
      t("optionsOverview:automation.items.siteAnnouncements.records"),
    [SUMMARY_ROW_IDS.unread]: (t: TFunction) =>
      t("optionsOverview:automation.items.siteAnnouncements.unread"),
    [SUMMARY_ROW_IDS.lastChecked]: (t: TFunction) =>
      t("optionsOverview:automation.items.siteAnnouncements.lastChecked"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: {
    [SUMMARY_ROW_IDS.interval]: (t: TFunction) =>
      t("optionsOverview:automation.items.managedSiteModelSync.interval"),
    [SUMMARY_ROW_IDS.concurrency]: (t: TFunction) =>
      t("optionsOverview:automation.items.managedSiteModelSync.concurrency"),
    [SUMMARY_ROW_IDS.allowedModels]: (t: TFunction) =>
      t("optionsOverview:automation.items.managedSiteModelSync.allowedModels"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: {
    [SUMMARY_ROW_IDS.interval]: (t: TFunction) =>
      t("optionsOverview:automation.items.webdavAutoSync.interval"),
    [SUMMARY_ROW_IDS.strategy]: (t: TFunction) =>
      t("optionsOverview:automation.items.webdavAutoSync.strategy"),
    [SUMMARY_ROW_IDS.domains]: (t: TFunction) =>
      t("optionsOverview:automation.items.webdavAutoSync.domains"),
  },
}

const automationActionLabelResolvers: Record<
  AutomationItemId,
  Partial<Record<AutomationActionId, AutomationTextResolver>>
> = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: {
    [OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS.openAutoCheckin]: (
      t: TFunction,
    ) =>
      getAutoCheckinActionLabel(
        OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS.openAutoCheckin,
        t,
      ),
    [OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS.retryFailed]: (t: TFunction) =>
      getAutoCheckinActionLabel(
        OPTIONS_OVERVIEW_AUTO_CHECKIN_ACTION_IDS.retryFailed,
        t,
      ),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: {
    [OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS.openAnnouncements]: (
      t: TFunction,
    ) => t("optionsOverview:automation.items.siteAnnouncements.openPage"),
    [OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS.openAnnouncementSettings]: (
      t: TFunction,
    ) => t("optionsOverview:automation.items.siteAnnouncements.openSettings"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: {
    [OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS.openManagedSiteModelSync]: (
      t: TFunction,
    ) => t("optionsOverview:automation.items.managedSiteModelSync.open"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: {
    [OPTIONS_OVERVIEW_AUTOMATION_ACTION_IDS.openImportExport]: (t: TFunction) =>
      t("optionsOverview:automation.items.webdavAutoSync.open"),
  },
}

const automationStatusLabelResolvers = {
  [AUTOMATION_STATUS_LABELS.ready]: (t: TFunction) =>
    t("optionsOverview:automation.status.ready"),
  [AUTOMATION_STATUS_LABELS.success]: (t: TFunction) =>
    t("optionsOverview:automation.status.success"),
  [AUTOMATION_STATUS_LABELS.partial]: (t: TFunction) =>
    t("optionsOverview:automation.status.partial"),
  [AUTOMATION_STATUS_LABELS.failed]: (t: TFunction) =>
    t("optionsOverview:automation.status.failed"),
  [AUTOMATION_STATUS_LABELS.skipped]: (t: TFunction) =>
    t("optionsOverview:automation.status.skipped"),
  [AUTOMATION_STATUS_LABELS.notRun]: (t: TFunction) =>
    t("optionsOverview:automation.status.notRun"),
  [AUTOMATION_STATUS_LABELS.running]: (t: TFunction) =>
    t("optionsOverview:automation.status.running"),
  [AUTOMATION_STATUS_LABELS.unknown]: (t: TFunction) =>
    t("optionsOverview:automation.status.unknown"),
  [AUTOMATION_STATUS_LABELS.unsupported]: (t: TFunction) =>
    t("optionsOverview:automation.status.unsupported"),
  [AUTOMATION_STATUS_LABELS.limited]: (t: TFunction) =>
    t("optionsOverview:automation.status.limited"),
  [AUTOMATION_STATUS_LABELS.disabled]: (t: TFunction) =>
    t("optionsOverview:automation.status.disabled"),
} as const satisfies Record<AutomationStatusLabel, AutomationTextResolver>

const automationSummaryFallbackResolvers: Record<
  AutomationItemId,
  Partial<Record<AutomationSummaryRowId, AutomationTextResolver>>
> = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: {
    [SUMMARY_ROW_IDS.nextRun]: (t: TFunction) =>
      t("optionsOverview:autoCheckin.notScheduled"),
    [SUMMARY_ROW_IDS.nextRetry]: (t: TFunction) =>
      t("optionsOverview:autoCheckin.notScheduled"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: {
    [SUMMARY_ROW_IDS.lastChecked]: (t: TFunction) =>
      t("optionsOverview:automation.neverChecked"),
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: {},
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: {},
}

const automationSummaryLineResolvers = {
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.autoCheckin]: (item, t) => {
    const lastRun = findSummaryRow(item, SUMMARY_ROW_IDS.lastRun)
    return lastRun?.value
      ? formatSummaryRow(item, lastRun, t)
      : t("optionsOverview:autoCheckin.notRunYet")
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.siteAnnouncements]: (item, t) => {
    const lastChecked = findSummaryRow(item, SUMMARY_ROW_IDS.lastChecked)
    const unread = findSummaryRow(item, SUMMARY_ROW_IDS.unread)
    const lastCheckedText = lastChecked?.value
      ? formatSummaryRow(item, lastChecked, t)
      : t("optionsOverview:automation.neverChecked")
    const unreadCount = Number(unread?.value ?? 0)

    return unreadCount > 0 && unread
      ? `${lastCheckedText} · ${formatSummaryRow(item, unread, t)}`
      : lastCheckedText
  },
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.managedSiteModelSync]: (item, t) =>
    joinSummaryRows(
      item,
      [
        findSummaryRow(item, SUMMARY_ROW_IDS.lastRun),
        findSummaryRow(item, SUMMARY_ROW_IDS.interval),
        findSummaryRow(item, SUMMARY_ROW_IDS.concurrency),
      ],
      t,
    ),
  [OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS.webdavAutoSync]: (item, t) =>
    joinSummaryRows(
      item,
      [
        findSummaryRow(item, SUMMARY_ROW_IDS.lastRun),
        findSummaryRow(item, SUMMARY_ROW_IDS.interval),
        findSummaryRow(item, SUMMARY_ROW_IDS.strategy),
      ],
      t,
    ),
} satisfies Record<
  AutomationItemId,
  (item: OptionsOverviewAutomationItem, t: TFunction) => string
>

/**
 * Explains disabled automation rows without treating them as failures.
 */
export function getAutomationDisabledDescription(
  itemId: AutomationItemId,
  t: TFunction,
) {
  return automationDisabledDescriptionResolvers[itemId](t)
}

/**
 * Formats summary row values without letting empty timestamps leak into the UI.
 */
export function formatSummaryValue(
  itemId: OptionsOverviewAutomationItem["id"],
  row: OptionsOverviewAutomationItem["summaryRows"][number],
  t: TFunction,
) {
  if (!row.value) {
    return getAutomationSummaryFallback(itemId, row.id, t)
  }

  if (row.valueType === SUMMARY_VALUE_TYPES.datetime) {
    return (
      getTimeDisplay(row.value, {
        mode: getAutomationTimeDisplayMode(row.id),
        locale: i18n.language,
      })?.text ?? getAutomationSummaryFallback(itemId, row.id, t)
    )
  }

  return row.value
}

/** Last-run/check times express freshness; scheduled runs must keep an exact date. */
export function getAutomationTimeDisplayMode(
  rowId: AutomationSummaryRowId,
): TimeDisplayMode {
  return rowId === SUMMARY_ROW_IDS.lastRun ||
    rowId === SUMMARY_ROW_IDS.lastChecked
    ? TIME_DISPLAY_MODES.Relative
    : TIME_DISPLAY_MODES.Absolute
}

/**
 * Resolves automation row labels from semantic automation ids.
 */
export function getAutomationItemLabel(id: AutomationItemId, t: TFunction) {
  return automationItemLabelResolvers[id](t)
}

/**
 * Resolves automation row status labels without dynamic translation keys.
 */
export function getAutomationStatusLabel(
  item: OptionsOverviewAutomationItem,
  t: TFunction,
) {
  return automationStatusLabelResolvers[item.statusLabel](t)
}

/**
 * Resolves automation summary row labels from item and row ids.
 */
export function getAutomationSummaryRowLabel(
  itemId: AutomationItemId,
  rowId: AutomationSummaryRowId,
  t: TFunction,
) {
  const resolve =
    sharedSummaryRowLabelResolvers[rowId] ??
    automationSummaryRowLabelResolvers[itemId][rowId]
  return resolve?.(t) ?? rowId
}

/**
 * Builds the single most useful runtime fact for a collapsed automation row.
 */
export function getAutomationItemSummaryLine(
  item: OptionsOverviewAutomationItem,
  t: TFunction,
) {
  return automationSummaryLineResolvers[item.id](item, t)
}

/**
 * Resolves empty-state fallbacks for automation summary rows.
 */
export function getAutomationSummaryFallback(
  itemId: AutomationItemId,
  rowId: AutomationSummaryRowId,
  t: TFunction,
) {
  if (rowId === SUMMARY_ROW_IDS.lastRun) {
    return t("optionsOverview:autoCheckin.notRunYet")
  }
  return automationSummaryFallbackResolvers[itemId][rowId]?.(t) ?? "-"
}

/**
 * Picks one summary row by its semantic id.
 */
function findSummaryRow(
  item: OptionsOverviewAutomationItem,
  rowId: AutomationSummaryRowId,
) {
  return item.summaryRows.find((row) => row.id === rowId)
}

/**
 * Formats one summary row as an inline "label: value" fact.
 */
function formatSummaryRow(
  item: OptionsOverviewAutomationItem,
  row: OptionsOverviewAutomationItem["summaryRows"][number],
  t: TFunction,
) {
  return `${getAutomationSummaryRowLabel(item.id, row.id, t)}: ${formatSummaryValue(item.id, row, t)}`
}

/**
 * Joins the meaningful rows of a compact summary line.
 */
function joinSummaryRows(
  item: OptionsOverviewAutomationItem,
  rows: Array<OptionsOverviewAutomationItem["summaryRows"][number] | undefined>,
  t: TFunction,
) {
  return rows
    .filter(
      (row): row is OptionsOverviewAutomationItem["summaryRows"][number] =>
        Boolean(row?.value),
    )
    .map((row) => formatSummaryRow(item, row, t))
    .join(" · ")
}

/**
 * Resolves automation action labels from item and action ids.
 */
export function getAutomationActionLabel(
  itemId: AutomationItemId,
  actionId: AutomationActionId,
  t: TFunction,
) {
  return automationActionLabelResolvers[itemId][actionId]?.(t) ?? actionId
}
