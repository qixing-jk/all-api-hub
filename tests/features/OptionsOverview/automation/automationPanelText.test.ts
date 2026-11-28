import type { TFunction } from "i18next"
import { describe, expect, it, vi } from "vitest"

import {
  formatSummaryValue,
  getAutomationActionLabel,
  getAutomationDisabledDescription,
  getAutomationItemLabel,
  getAutomationStatusLabel,
  getAutomationSummaryRowLabel,
} from "~/features/OptionsOverview/automation/automationPanelText"
import {
  OPTIONS_OVERVIEW_AUTOMATION_ITEM_IDS as ITEM_IDS,
  OPTIONS_OVERVIEW_SEVERITIES,
  OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_ROW_IDS as ROW_IDS,
  OPTIONS_OVERVIEW_AUTOMATION_STATUS_LABELS as STATUS_LABELS,
  OPTIONS_OVERVIEW_AUTOMATION_SUMMARY_VALUE_TYPES as SUMMARY_VALUE_TYPES,
} from "~/features/OptionsOverview/ids"
import type { OptionsOverviewAutomationItem } from "~/features/OptionsOverview/types"

const t = ((key: string) => key) as TFunction

it("uses age for automation freshness while retaining scheduled dates", () => {
  const now = new Date(2026, 10, 28, 14, 30)
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(now)
  try {
    expect(
      formatSummaryValue(
        "autoCheckin",
        {
          id: ROW_IDS.lastRun,
          value: new Date(now.getTime() - 300_000).toISOString(),
          valueType: SUMMARY_VALUE_TYPES.datetime,
        },
        t,
      ),
    ).toBe("5 minutes ago")
    expect(
      formatSummaryValue(
        "autoCheckin",
        {
          id: ROW_IDS.nextRun,
          value: new Date(2026, 10, 29, 9).toISOString(),
          valueType: SUMMARY_VALUE_TYPES.datetime,
        },
        t,
      ),
    ).toBe("2026/11/29 09:00:00")
  } finally {
    vi.useRealTimers()
  }
})

const baseAutomationItem: OptionsOverviewAutomationItem = {
  id: "siteAnnouncements",
  status: "success",
  statusLabel: STATUS_LABELS.success,
  primaryTarget: { menuItemId: "account" },
  summaryRows: [],
  actions: [],
  defaultExpanded: false,
}

describe("automation panel text helpers", () => {
  it.each([
    ["ready", "ready"],
    ["success", "success"],
    ["partial", "partial"],
    ["failed", "failed"],
    ["skipped", "skipped"],
    ["not_run", "notRun"],
    ["running", "running"],
    ["unknown", "unknown"],
    ["unsupported", "unsupported"],
    ["limited", "limited"],
    ["disabled", "disabled"],
  ] as const)("labels the %s execution outcome", (statusLabel, label) => {
    expect(
      getAutomationStatusLabel({ ...baseAutomationItem, statusLabel }, t),
    ).toBe(`optionsOverview:automation.status.${label}`)
  })

  it.each(["success", "failed", "unsupported", "skipped"] as const)(
    "uses the shared %s result count label across automations",
    (rowId) => {
      for (const itemId of Object.values(ITEM_IDS)) {
        expect(getAutomationSummaryRowLabel(itemId, rowId, t)).toBe(
          `optionsOverview:automation.metrics.${rowId}`,
        )
      }
    },
  )

  it.each(Object.values(ITEM_IDS))(
    "shares last-run labels and empty timestamp fallbacks for %s",
    (itemId) => {
      expect(getAutomationSummaryRowLabel(itemId, ROW_IDS.lastRun, t)).toBe(
        "optionsOverview:autoCheckin.lastRun",
      )
      expect(
        formatSummaryValue(itemId, { id: ROW_IDS.lastRun, value: "" }, t),
      ).toBe("optionsOverview:autoCheckin.notRunYet")
    },
  )

  it("resolves automation item labels and disabled descriptions from item ids", () => {
    expect(getAutomationItemLabel("autoCheckin", t)).toBe(
      "optionsOverview:automation.items.autoCheckin.label",
    )
    expect(getAutomationItemLabel("siteAnnouncements", t)).toBe(
      "optionsOverview:automation.items.siteAnnouncements.label",
    )
    expect(getAutomationItemLabel("managedSiteModelSync", t)).toBe(
      "optionsOverview:automation.items.managedSiteModelSync.label",
    )
    expect(getAutomationItemLabel("webdavAutoSync", t)).toBe(
      "optionsOverview:automation.items.webdavAutoSync.label",
    )

    expect(getAutomationDisabledDescription("autoCheckin", t)).toBe(
      "optionsOverview:automation.empty.autoCheckin.disabled",
    )
    expect(getAutomationDisabledDescription("siteAnnouncements", t)).toBe(
      "optionsOverview:automation.empty.siteAnnouncements.disabled",
    )
    expect(getAutomationDisabledDescription("managedSiteModelSync", t)).toBe(
      "optionsOverview:automation.empty.managedSiteModelSync.disabled",
    )
    expect(getAutomationDisabledDescription("webdavAutoSync", t)).toBe(
      "optionsOverview:automation.empty.webdavAutoSync.disabled",
    )
  })

  it("resolves summary row labels within each automation item", () => {
    expect(getAutomationSummaryRowLabel("autoCheckin", "lastRun", t)).toBe(
      "optionsOverview:autoCheckin.lastRun",
    )
    expect(getAutomationSummaryRowLabel("autoCheckin", "nextRun", t)).toBe(
      "optionsOverview:autoCheckin.nextRun",
    )
    expect(getAutomationSummaryRowLabel("autoCheckin", "nextRetry", t)).toBe(
      "optionsOverview:autoCheckin.nextRetry",
    )
    expect(
      getAutomationSummaryRowLabel("siteAnnouncements", "lastChecked", t),
    ).toBe("optionsOverview:automation.items.siteAnnouncements.lastChecked")
    expect(
      getAutomationSummaryRowLabel("siteAnnouncements", "interval", t),
    ).toBe("optionsOverview:automation.items.siteAnnouncements.interval")
    expect(
      getAutomationSummaryRowLabel("managedSiteModelSync", "allowedModels", t),
    ).toBe(
      "optionsOverview:automation.items.managedSiteModelSync.allowedModels",
    )
    expect(
      getAutomationSummaryRowLabel("managedSiteModelSync", "interval", t),
    ).toBe("optionsOverview:automation.items.managedSiteModelSync.interval")
    expect(
      getAutomationSummaryRowLabel("managedSiteModelSync", "concurrency", t),
    ).toBe("optionsOverview:automation.items.managedSiteModelSync.concurrency")
    expect(getAutomationSummaryRowLabel("webdavAutoSync", "domains", t)).toBe(
      "optionsOverview:automation.items.webdavAutoSync.domains",
    )
  })

  it("falls back to row ids for summary labels not owned by an item", () => {
    expect(getAutomationSummaryRowLabel("autoCheckin", "domains", t)).toBe(
      "domains",
    )
  })

  it("resolves the shared operational status for every automation item", () => {
    expect(getAutomationStatusLabel(baseAutomationItem, t)).toBe(
      "optionsOverview:automation.status.success",
    )
    expect(
      getAutomationStatusLabel(
        { ...baseAutomationItem, statusLabel: STATUS_LABELS.disabled },
        t,
      ),
    ).toBe("optionsOverview:automation.status.disabled")
    expect(
      getAutomationStatusLabel(
        {
          ...baseAutomationItem,
          id: "autoCheckin",
          statusLabel: STATUS_LABELS.partial,
          autoCheckinPanel: {
            status: "partial",
            severity: OPTIONS_OVERVIEW_SEVERITIES.Warning,
            totalEligible: 3,
            executed: 3,
            successCount: 2,
            failedCount: 1,
            skippedCount: 0,
            needsRetry: true,
            actions: [],
          },
        },
        t,
      ),
    ).toBe("optionsOverview:automation.status.partial")
  })

  it("formats summary values and empty fallbacks", () => {
    expect(
      formatSummaryValue("autoCheckin", { id: "lastRun", value: "" }, t),
    ).toBe("optionsOverview:autoCheckin.notRunYet")
    expect(
      formatSummaryValue("autoCheckin", { id: "nextRun", value: "" }, t),
    ).toBe("optionsOverview:autoCheckin.notScheduled")
    expect(
      formatSummaryValue("autoCheckin", { id: "nextRetry", value: "" }, t),
    ).toBe("optionsOverview:autoCheckin.notScheduled")
    expect(
      formatSummaryValue(
        "autoCheckin",
        {
          id: "lastRun",
          value: "invalid",
          valueType: SUMMARY_VALUE_TYPES.datetime,
        },
        t,
      ),
    ).toBe("optionsOverview:autoCheckin.notRunYet")
    expect(
      formatSummaryValue(
        "autoCheckin",
        {
          id: "lastRun",
          value: new Date(Date.now() - 300_000).toISOString(),
          valueType: SUMMARY_VALUE_TYPES.datetime,
        },
        t,
      ),
    ).toBe("5 minutes ago")
    expect(
      formatSummaryValue(
        "siteAnnouncements",
        { id: "lastChecked", value: "" },
        t,
      ),
    ).toBe("optionsOverview:automation.neverChecked")
    expect(
      formatSummaryValue("webdavAutoSync", { id: "domains", value: "" }, t),
    ).toBe("-")
    expect(
      formatSummaryValue(
        "webdavAutoSync",
        {
          id: "interval",
          value: "30",
          valueType: SUMMARY_VALUE_TYPES.text,
        },
        t,
      ),
    ).toBe("30")
  })

  it("resolves action labels and falls back to unknown item/action pairs", () => {
    expect(getAutomationActionLabel("autoCheckin", "openAutoCheckin", t)).toBe(
      "optionsOverview:autoCheckin.actions.open",
    )
    expect(getAutomationActionLabel("autoCheckin", "retryFailed", t)).toBe(
      "optionsOverview:autoCheckin.actions.retryFailed",
    )
    expect(
      getAutomationActionLabel("siteAnnouncements", "openAnnouncements", t),
    ).toBe("optionsOverview:automation.items.siteAnnouncements.openPage")
    expect(
      getAutomationActionLabel(
        "siteAnnouncements",
        "openAnnouncementSettings",
        t,
      ),
    ).toBe("optionsOverview:automation.items.siteAnnouncements.openSettings")
    expect(
      getAutomationActionLabel(
        "managedSiteModelSync",
        "openManagedSiteModelSync",
        t,
      ),
    ).toBe("optionsOverview:automation.items.managedSiteModelSync.open")
    expect(
      getAutomationActionLabel("webdavAutoSync", "openImportExport", t),
    ).toBe("optionsOverview:automation.items.webdavAutoSync.open")
    expect(getAutomationActionLabel("autoCheckin", "openImportExport", t)).toBe(
      "openImportExport",
    )
  })
})
