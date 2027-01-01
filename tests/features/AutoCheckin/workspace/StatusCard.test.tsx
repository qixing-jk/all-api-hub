import { act, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import StatusCard from "~/features/AutoCheckin/workspace/StatusCard"
import {
  AUTO_CHECKIN_RUN_RESULT,
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinPreferences,
  type AutoCheckinRunSummary,
  type CheckinAccountResult,
} from "~/types/autoCheckin"
import { render } from "~~/tests/test-utils/render"

const preferences: AutoCheckinPreferences = {
  globalEnabled: true,
  pretriggerDailyOnUiOpen: true,
  notifyUiOnCompletion: true,
  windowStart: "08:00",
  windowEnd: "10:00",
  scheduleMode: "deterministic",
  deterministicTime: "09:00",
  retryStrategy: {
    enabled: false,
    intervalMinutes: 30,
    maxAttemptsPerDay: 3,
  },
}

const recordedResult = <
  Status extends Exclude<
    CheckinAccountResult["status"],
    typeof CHECKIN_RESULT_STATUS.UNCERTAIN
  >,
>(
  id: string,
  status: Status,
) => ({
  accountId: id,
  accountName: id,
  status,
  timestamp: 1,
})

const duplicateSkip = (id: string) => ({
  ...recordedResult(id, CHECKIN_RESULT_STATUS.SKIPPED),
  reasonCode: AUTO_CHECKIN_SKIP_REASON.ALREADY_CHECKED_TODAY,
})

const summaryValue = (key: string) =>
  screen.getByText("autoCheckin:status.summary." + key).nextElementSibling
    ?.textContent

describe("AutoCheckin StatusCard", () => {
  afterEach(() => vi.useRealTimers())

  it("emphasizes last-run age while keeping the next scheduled time exact", () => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date(2026, 10, 28, 14, 30))
    const next = new Date(2026, 10, 29, 9).getTime()
    render(
      <StatusCard
        preferences={preferences}
        status={{
          lastRunAt: new Date(Date.now() - 300_000).toISOString(),
          nextDailyScheduledAt: new Date(next).toISOString(),
        }}
      />,
      { withThemeProvider: false, withUserPreferencesProvider: false },
    )
    expect(screen.getByText("5 minutes ago")).toBeVisible()
    expect(screen.getByText(new Date(next).toLocaleString())).toBeVisible()
  })

  it.each([
    [
      AUTO_CHECKIN_RUN_RESULT.SUCCESS,
      "bg-success-soft text-success-soft-foreground",
    ],
    [
      AUTO_CHECKIN_RUN_RESULT.PARTIAL,
      "bg-warning-soft text-warning-soft-foreground",
    ],
    [
      AUTO_CHECKIN_RUN_RESULT.FAILED,
      "bg-destructive-soft text-destructive-soft-foreground",
    ],
    [AUTO_CHECKIN_RUN_RESULT.SKIPPED, "bg-muted text-secondary-foreground"],
  ] as const)(
    "shows a distinct label and color for a %s run",
    (result, colors) => {
      render(
        <StatusCard
          preferences={preferences}
          status={{ lastRunResult: result }}
        />,
        {
          withReleaseUpdateStatusProvider: false,
          withThemeProvider: false,
          withUserPreferencesProvider: false,
        },
      )

      const badge = screen.getByText(`autoCheckin:status.result.${result}`)
      expect(badge).toBeVisible()
      expect(badge).toHaveClass(colors)
    },
  )

  it.each([true, false])(
    "shows a warning for a failed run consisting only of limited accounts (saved summary: %s)",
    (withSummary) => {
      vi.useFakeTimers()
      render(
        <StatusCard
          preferences={preferences}
          status={{
            lastRunResult: AUTO_CHECKIN_RUN_RESULT.FAILED,
            summary: withSummary
              ? {
                  totalEligible: 1,
                  executed: 1,
                  successCount: 0,
                  alreadyCheckedCount: 0,
                  failedCount: 1,
                  uncertainCount: 0,
                  skippedCount: 0,
                  needsRetry: false,
                }
              : undefined,
            perAccount: {
              only: {
                accountId: "only",
                accountName: "Only",
                timestamp: Date.now(),
                status: CHECKIN_RESULT_STATUS.FAILED,
                messageParams: { siteRetryAt: Date.now() + 10000 },
              },
            },
          }}
        />,
        { withThemeProvider: false, withUserPreferencesProvider: false },
      )
      const result = screen.getByText(
        "autoCheckin:execution.statistics.result",
      ).parentElement!
      expect(result).toHaveTextContent("common:siteWait.limited")
      act(() => {
        vi.advanceTimersByTime(10000)
      })
      expect(result).toHaveTextContent("common:siteWait.wasLimited")
    },
  )

  it("moves each account from pending to past limits at its own deadline", () => {
    vi.useFakeTimers()
    const failed = (id: string, seconds?: number) => ({
      accountId: id,
      accountName: id,
      status: CHECKIN_RESULT_STATUS.FAILED,
      timestamp: Date.now(),
      messageParams: seconds
        ? { siteRetryAt: Date.now() + seconds * 1000 }
        : undefined,
    })
    render(
      <StatusCard
        preferences={preferences}
        status={{
          // Older summaries may lack the failed count. Derive it from these rows.
          summary: {
            totalEligible: 3,
            executed: 3,
            successCount: 0,
            skippedCount: 0,
            needsRetry: true,
          } as AutoCheckinRunSummary,
          perAccount: {
            early: failed("early", 10),
            late: failed("late", 60),
            other: failed("other"),
          },
        }}
      />,
      { withThemeProvider: false, withUserPreferencesProvider: false },
    )
    const count = (key: string) => screen.getByText(key).nextElementSibling
    const pending = "common:siteWait.limited"
    const past = "common:siteWait.wasLimited"
    expect(count(pending)).toHaveTextContent("2")
    expect(screen.queryByText(past)).toBeNull()
    act(() => {
      vi.advanceTimersByTime(20000)
    })
    expect(count(pending)).toHaveTextContent("1")
    expect(count(past)).toHaveTextContent("1")
    expect(count("autoCheckin:status.summary.failed")).toHaveTextContent("1")
    act(() => {
      vi.advanceTimersByTime(40000)
    })
    expect(screen.queryByText(pending)).toBeNull()
    expect(count(past)).toHaveTextContent("2")
  })

  it.each([true, false])(
    "shows skipped accounts confirmed checked as already checked (saved summary: %s)",
    (withSummary) => {
      render(
        <StatusCard
          preferences={preferences}
          status={{
            summary: withSummary
              ? {
                  totalEligible: 4,
                  executed: 2,
                  successCount: 2,
                  alreadyCheckedCount: 1,
                  failedCount: 0,
                  skippedCount: 2,
                  needsRetry: false,
                }
              : undefined,
            perAccount: {
              success: recordedResult("success", CHECKIN_RESULT_STATUS.SUCCESS),
              already: recordedResult(
                "already",
                CHECKIN_RESULT_STATUS.ALREADY_CHECKED,
              ),
              confirmed: duplicateSkip("confirmed"),
              waiting: {
                ...recordedResult("waiting", CHECKIN_RESULT_STATUS.SKIPPED),
                reasonCode: AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR,
              },
            },
          }}
        />,
        {
          withReleaseUpdateStatusProvider: false,
          withThemeProvider: false,
          withUserPreferencesProvider: false,
        },
      )
      expect(summaryValue("eligible")).toBe("4")
      expect(summaryValue("executed")).toBe(withSummary ? "2" : "4")
      expect(summaryValue("success")).toBe("1")
      expect(summaryValue("alreadyChecked")).toBe("2")
      expect(summaryValue("skipped")).toBe("1")
    },
  )

  it("does not add mapped duplicate skips twice when the run summary omits zero already-checked", () => {
    render(
      <StatusCard
        preferences={preferences}
        status={{
          summary: {
            totalEligible: 20,
            executed: 5,
            successCount: 5,
            failedCount: 0,
            skippedCount: 19,
            needsRetry: false,
          },
          perAccount: {
            success: recordedResult("success", CHECKIN_RESULT_STATUS.SUCCESS),
            ...Object.fromEntries(
              Array.from({ length: 19 }, (_, index) => [
                `duplicate-${index}`,
                duplicateSkip(`duplicate-${index}`),
              ]),
            ),
          },
        }}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    expect(summaryValue("success")).toBe("5")
    expect(summaryValue("alreadyChecked")).toBe("19")
    expect(summaryValue("skipped")).toBe("0")
  })

  it("shows successful, already-checked, and pending-confirmation counts separately", () => {
    render(
      <StatusCard
        preferences={preferences}
        status={{
          summary: {
            totalEligible: 5,
            executed: 4,
            successCount: 2,
            alreadyCheckedCount: 1,
            failedCount: 1,
            uncertainCount: 1,
            skippedCount: 1,
            needsRetry: true,
          },
        }}
      />,
      {
        withReleaseUpdateStatusProvider: false,
        withThemeProvider: false,
        withUserPreferencesProvider: false,
      },
    )

    const expectSummaryValue = (key: string, value: string) =>
      expect(screen.getByText(key).parentElement).toHaveTextContent(value)

    expectSummaryValue("autoCheckin:status.summary.success", "1")
    expectSummaryValue("autoCheckin:status.summary.alreadyChecked", "1")
    expectSummaryValue("autoCheckin:status.summary.failed", "1")
    expectSummaryValue("autoCheckin:status.summary.uncertain", "1")
    expectSummaryValue("autoCheckin:status.summary.skipped", "1")
  })
})
