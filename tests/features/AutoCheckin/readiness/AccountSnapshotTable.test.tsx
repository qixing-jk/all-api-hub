import { screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import { SITE_TYPES } from "~/constants/siteType"
import AccountSnapshotTable from "~/features/AutoCheckin/readiness/AccountSnapshotTable"
import { refreshAutoCheckinAccountSnapshots } from "~/services/checkin/autoCheckin/accountSnapshot"
import { AuthTypeEnum } from "~/types"
import {
  AUTO_CHECKIN_SKIP_REASON,
  CHECKIN_RESULT_STATUS,
  type AutoCheckinAccountSnapshot,
} from "~/types/autoCheckin"
import { buildSiteAccount } from "~~/tests/test-utils/factories"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { render } from "~~/tests/test-utils/render"

vi.mock("~/components/AccountLinkButton", () => ({
  default: ({ accountName }: { accountName: string }) => (
    <button type="button">{accountName}</button>
  ),
}))

const renderSnapshotTable = (snapshots: AutoCheckinAccountSnapshot[]) =>
  render(<AccountSnapshotTable snapshots={snapshots} />, {
    withReleaseUpdateStatusProvider: false,
    withThemeProvider: false,
    withUserPreferencesProvider: false,
  })

describe("AutoCheckin AccountSnapshotTable", () => {
  it("explains Stellaisle's monthly top-up requirement on the saved account", () => {
    renderSnapshotTable([
      {
        accountId: "stellaisle",
        accountName: "Stellaisle",
        siteType: SITE_TYPES.NEW_API,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        skipReason: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
        disabledMethodId: AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn,
        skipMessage: {
          messageKey:
            CHECK_IN_AVAILABILITY_MESSAGE_KEYS.MonthlyRechargeRequired,
        },
      },
    ])
    expect(
      screen.getByText("autoCheckin:methods.stellaisle.monthlyRecharge"),
    ).toBeVisible()
  })

  it.each([
    [true, true],
    [false, true],
    [true, false],
    [false, false],
  ])(
    "keeps a claimable reward ready with global %s and account %s switches",
    (globalEnabled, automaticExecutionEnabled) => {
      const methodId = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
      const evidence = { source: "probe", observedAt: Date.now() } as const
      const account = buildSiteAccount({
        site_url: "https://infistar.cc",
        site_type: SITE_TYPES.NEW_API,
        checkIn: {
          automaticExecutionEnabled,
          selection: { mode: "automatic", methodId },
          methodKnowledge: {
            methods: {
              [methodId]: {
                detection: { outcome: "matched", evidence },
                status: {
                  outcome: "known",
                  availability: "enabled",
                  today: "not_checked",
                  evidence,
                  availabilityMessage: {
                    messageKey:
                      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
                  },
                },
              },
            },
          },
        },
      })
      renderSnapshotTable(
        refreshAutoCheckinAccountSnapshots(
          [
            {
              accountId: account.id,
              accountName: "Rewards",
              siteType: SITE_TYPES.NEW_API,
              detectionEnabled: false,
              autoCheckinEnabled: false,
              providerAvailable: false,
            },
          ],
          [account],
          {},
          globalEnabled,
        ),
      )
      expect(
        screen.getByText("autoCheckin:snapshot.badges.providerAvailable"),
      ).toBeVisible()
      expect(
        screen.queryByText("autoCheckin:snapshot.badges.statusOnly"),
      ).toBeNull()
      if (globalEnabled && automaticExecutionEnabled) {
        expect(
          screen.queryByText("autoCheckin:skipReasons.auto_checkin_disabled"),
        ).toBeNull()
      } else {
        expect(
          screen.getByText("autoCheckin:skipReasons.auto_checkin_disabled"),
        ).toBeVisible()
      }
    },
  )

  it("keeps an unconfirmed reward restriction on the claim provider badge", () => {
    renderSnapshotTable([
      {
        accountId: "manual",
        accountName: "Rewards",
        siteType: SITE_TYPES.NEW_API,
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        skipReason: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
        disabledMethodId: AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn,
      },
    ])
    expect(
      screen.getByText("autoCheckin:snapshot.badges.providerAvailable"),
    ).toBeVisible()
    expect(
      screen.queryByText("autoCheckin:snapshot.badges.statusOnly"),
    ).toBeNull()
    expect(
      screen.getByText("autoCheckin:snapshot.manualRewardUnconfirmed"),
    ).toBeVisible()
  })

  it("searches the same-day login remedy for the current account authentication", async () => {
    const user = userEvent.setup()
    const account = { accountId: "daily", accountName: "Daily" }
    render(
      <AccountSnapshotTable
        dailyLoginAccounts={{ daily: { authType: AuthTypeEnum.AccessToken } }}
        snapshots={[
          {
            ...account,
            siteType: SITE_TYPES.NEW_API,
            detectionEnabled: true,
            autoCheckinEnabled: true,
            providerAvailable: true,
            lastResult: {
              ...account,
              status: "failed",
              reasonCode: "authentication_required",
              messageKey: "autoCheckin:providerFallback.dailyLoginRequired",
              timestamp: 1,
            },
          },
        ]}
      />,
    )
    const search = await screen.findByRole("textbox")
    await user.type(search, "dailyLoginToken")
    expect(
      screen.getByText("autoCheckin:providerFallback.dailyLoginToken"),
    ).toBeVisible()
    await user.clear(search)
    await user.type(search, "dailyLoginCookie")
    expect(screen.queryByText("Daily")).not.toBeInTheDocument()
  })

  it.each([
    [CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiHold, "hold"],
    [CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiMigration, "migration"],
    [CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible, "ineligible"],
  ] as const)(
    "shows the current %s restriction ahead of a prior JarvisAI failure",
    (messageKey, reason) => {
      const account = { accountId: "changed", accountName: "Changed" }
      renderSnapshotTable([
        {
          ...account,
          siteType: SITE_TYPES.SUB2API,
          detectionEnabled: true,
          autoCheckinEnabled: true,
          providerAvailable: true,
          skipReason: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
          disabledMethodId: AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
          skipMessage: { messageKey },
          lastResult: {
            ...account,
            methodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
            status: CHECKIN_RESULT_STATUS.FAILED,
            reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
            timestamp: 1,
          },
        },
      ])
      expect(
        screen.getByText("autoCheckin:methods.hanhegufei." + reason),
      ).toBeVisible()
    },
  )

  it("shows and searches the current restriction without translating site text or hiding other reasons", async () => {
    const user = userEvent.setup()
    const snapshot = {
      accountId: "locked",
      accountName: "Locked",
      siteType: SITE_TYPES.SUB2API,
      detectionEnabled: true,
      autoCheckinEnabled: true,
      providerAvailable: true,
      skipReason: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
      skipMessage: "Minimum activity required",
    } as const
    renderSnapshotTable([
      snapshot,
      {
        ...snapshot,
        accountId: "other",
        accountName: "Other",
        skipReason: AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING,
      },
      {
        ...snapshot,
        accountId: "generic",
        accountName: "Generic",
        skipMessage: undefined,
      },
    ])
    expect(screen.getByText("Minimum activity required")).toBeVisible()
    expect(
      screen.getByText("autoCheckin:skipReasons.credentials_missing"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:skipReasons.method_disabled"),
    ).toBeVisible()
    await user.type(screen.getByRole("textbox"), "activity")
    expect(screen.getByText("Locked")).toBeVisible()
    expect(screen.queryByText("Other")).not.toBeInTheDocument()
  })

  it("shows and searches for an account restriction separately from a site pause", async () => {
    const user = userEvent.setup()
    const paused = {
      accountId: "paused",
      accountName: "Paused site",
      siteType: "sub2api",
      detectionEnabled: true,
      autoCheckinEnabled: true,
      providerAvailable: true,
      skipReason: AUTO_CHECKIN_SKIP_REASON.METHOD_DISABLED,
    } as const
    renderSnapshotTable([
      paused,
      {
        ...paused,
        accountId: "restricted",
        accountName: "Restricted account",
        disabledMethodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
      },
    ])
    expect(
      screen.getByText("autoCheckin:providerJarvisAi.disabled"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:skipReasons.method_disabled"),
    ).toBeVisible()
    await user.type(screen.getByRole("textbox"), "providerJarvisAi")
    expect(screen.getByText("Restricted account")).toBeVisible()
    expect(screen.queryByText("Paused site")).toBeNull()
  })

  it.each([CHECKIN_RESULT_STATUS.FAILED, CHECKIN_RESULT_STATUS.UNCERTAIN])(
    "shows a manual JarvisAI %s reason when participation is off",
    (status) => {
      const account = { accountId: "manual", accountName: "Manual" }
      renderSnapshotTable([
        {
          ...account,
          siteType: "sub2api",
          detectionEnabled: true,
          autoCheckinEnabled: false,
          providerAvailable: true,
          skipReason: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
          lastResult: {
            ...account,
            methodId: AUTO_CHECKIN_METHOD_IDS.JarvisAiDailyCheckIn,
            ...(status === CHECKIN_RESULT_STATUS.UNCERTAIN
              ? { status, reconciliation: "unknown" as const }
              : { status }),
            reasonCode: AUTO_CHECKIN_SKIP_REASON.CHECKIN_UNCONFIRMED,
            timestamp: 1,
          },
        },
      ])
      expect(
        screen.getByText("autoCheckin:skipReasons.checkin_unconfirmed"),
      ).toBeVisible()
    },
  )
  it.each([true, false])(
    "uses spending advice only for a current full balance (current: %s)",
    (current) => {
      const reason = AUTO_CHECKIN_SKIP_REASON.DAILY_BALANCE_FULL
      const account = { accountId: "om", accountName: "OpenMinds" }
      renderSnapshotTable([
        {
          ...account,
          siteType: "sub2api",
          detectionEnabled: true,
          autoCheckinEnabled: true,
          providerAvailable: true,
          skipReason: current ? reason : undefined,
          lastResult: {
            ...account,
            status: CHECKIN_RESULT_STATUS.SKIPPED,
            reasonCode: reason,
            timestamp: 1,
          },
        },
      ])
      expect(
        screen.getByText(
          current
            ? "autoCheckin:providerFallback.openMindsFullHint"
            : "autoCheckin:providerFallback.openMindsFull",
        ),
      ).toBeVisible()
    },
  )

  it("shows and filters uncertain check-ins separately from confirmed failures", async () => {
    const user = userEvent.setup()
    renderSnapshotTable([
      {
        accountId: "uncertain",
        accountName: "Uncertain account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        lastResult: {
          accountId: "uncertain",
          accountName: "Uncertain account",
          status: CHECKIN_RESULT_STATUS.UNCERTAIN,
          reconciliation: "unknown",
          timestamp: 1,
        },
      },
    ])
    expect(
      screen.getByText("autoCheckin:execution.status.uncertain"),
    ).toHaveClass("bg-warning-soft")
    const filter = screen.getByRole("combobox", {
      name: "autoCheckin:snapshot.filters.statusLabel",
    })
    await user.click(filter)
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:execution.status.uncertain",
      }),
    )
    expect(screen.getByText("Uncertain account")).toBeVisible()
    await user.click(filter)
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:execution.status.failed",
      }),
    )
    expect(screen.queryByText("Uncertain account")).not.toBeInTheDocument()
  })
  it.each([
    [AUTO_CHECKIN_SKIP_REASON.NO_SELECTED_METHOD, "feedback"],
    [AUTO_CHECKIN_SKIP_REASON.CREDENTIALS_MISSING, "feedback"],
    [AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED, "feedback"],
    [AUTO_CHECKIN_SKIP_REASON.STATUS_UNAVAILABLE, "feedback"],
    [AUTO_CHECKIN_SKIP_REASON.METHOD_UNSUPPORTED, "request"],
    [AUTO_CHECKIN_SKIP_REASON.NO_AVAILABLE_METHOD, "request"],
    [AUTO_CHECKIN_SKIP_REASON.NO_PROVIDER, "request"],
  ] as const)("offers appropriate feedback for %s", (skipReason, action) => {
    renderSnapshotTable([
      {
        accountId: "feedback",
        accountName: "Feedback",
        siteType: "new-api",
        detectionEnabled: false,
        autoCheckinEnabled: true,
        providerAvailable: false,
        skipReason,
      },
    ])
    expect(
      screen.getByRole("button", {
        name: `accountDialog:checkInFeedback.${action}`,
      }),
    ).toBeVisible()
  })

  it("sorts snapshots from the updated column header", async () => {
    const user = userEvent.setup()
    renderSnapshotTable([
      {
        accountId: "older",
        accountName: "Alpha Older",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        lastResult: {
          accountId: "older",
          accountName: "Alpha Older",
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          timestamp: 1,
        },
      },
      {
        accountId: "newer",
        accountName: "Zulu Newer",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        lastResult: {
          accountId: "newer",
          accountName: "Zulu Newer",
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          timestamp: 2,
        },
      },
    ])

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:snapshot.table.lastResult",
      }),
    )

    const rows = screen.getAllByRole("row")
    expect(rows[1]).toHaveTextContent("Zulu Newer")
  })

  it("sorts snapshots by whether automatic check-in is enabled", async () => {
    const user = userEvent.setup()
    renderSnapshotTable([
      {
        accountId: "enabled",
        accountName: "Enabled Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
      {
        accountId: "disabled",
        accountName: "Disabled Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: false,
        providerAvailable: true,
      },
    ])

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:snapshot.table.autoCheckin",
      }),
    )

    expect(screen.getAllByRole("row")[1]).toHaveTextContent("Enabled Account")
  })

  it("paginates long readiness lists", async () => {
    const user = userEvent.setup()
    renderSnapshotTable(
      Array.from({ length: 26 }, (_, index) => ({
        accountId: `snapshot-${index + 1}`,
        accountName: `Snapshot ${index + 1}`,
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      })),
    )

    expect(screen.getByText("Snapshot 1")).toBeVisible()
    expect(screen.queryByText("Snapshot 26")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:execution.pagination.next",
      }),
    )

    expect(screen.getByText("Snapshot 26")).toBeVisible()

    await user.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:execution.pagination.rowsPerPage",
      }),
    )
    await user.click(screen.getByRole("option", { name: "10" }))

    expect(screen.getByText("Snapshot 1")).toBeVisible()
    expect(screen.queryByText("Snapshot 26")).not.toBeInTheDocument()
  })

  it("renders sorted snapshot rows with status badges and skip reasons", () => {
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "snapshot-beta",
        accountName: "Beta Snapshot",
        siteType: "new-api",
        detectionEnabled: false,
        autoCheckinEnabled: true,
        providerAvailable: true,
        lastResult: {
          accountId: "snapshot-beta",
          accountName: "Beta Snapshot",
          status: CHECKIN_RESULT_STATUS.SUCCESS,
          message: "ok",
          timestamp: Date.UTC(2026, 4, 13, 1, 0, 0),
        },
      },
      {
        accountId: "snapshot-alpha",
        accountName: "Alpha Snapshot",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: false,
        providerAvailable: false,
        skipReason: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      },
    ]

    renderSnapshotTable(snapshots)

    const rows = screen.getAllByRole("row")

    expect(
      within(atIndex(rows, 1)).getByText("Alpha Snapshot"),
    ).toBeInTheDocument()
    expect(
      within(atIndex(rows, 1)).getByText(
        "autoCheckin:snapshot.badges.methodSelected",
      ),
    ).toBeVisible()
    expect(
      within(atIndex(rows, 1)).getByText(
        "autoCheckin:snapshot.badges.disabled",
      ),
    ).toBeInTheDocument()
    expect(
      within(atIndex(rows, 1)).getByText(
        "autoCheckin:skipReasons.auto_checkin_disabled",
      ),
    ).toBeInTheDocument()
    expect(
      within(atIndex(rows, 2)).getByText("Beta Snapshot"),
    ).toBeInTheDocument()
    expect(
      within(atIndex(rows, 2)).getByText(
        "autoCheckin:snapshot.badges.methodNotSelected",
      ),
    ).toBeVisible()
    expect(
      within(atIndex(rows, 2)).getByText(
        "autoCheckin:execution.status.success",
      ),
    ).toBeInTheDocument()
    expect(
      within(atIndex(rows, 2)).getAllByRole("cell").at(-1),
    ).not.toHaveTextContent("-")
  })

  it("filters snapshots by execution readiness", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "ready",
        accountName: "Ready Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
      {
        accountId: "attention",
        accountName: "Needs Attention Account",
        siteType: "new-api",
        detectionEnabled: false,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:snapshot.filters.readinessLabel",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:snapshot.filters.readinessSetupRequired",
      }),
    )

    expect(screen.getByText("Needs Attention Account")).toBeVisible()
    expect(screen.queryByText("Ready Account")).not.toBeInTheDocument()
  })

  it("filters snapshots by their latest displayed status", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "skipped",
        accountName: "Skipped Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: false,
        providerAvailable: true,
        skipReason: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      },
      {
        accountId: "pending",
        accountName: "Pending Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:snapshot.filters.statusLabel",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:execution.status.skipped",
      }),
    )

    expect(screen.getByText("Skipped Account")).toBeVisible()
    expect(screen.queryByText("Pending Account")).not.toBeInTheDocument()
  })

  it("searches snapshots by localized skip reason", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "disabled",
        accountName: "Disabled Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: false,
        providerAvailable: true,
        skipReason: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      },
      {
        accountId: "ready",
        accountName: "Ready Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.type(
      screen.getByRole("textbox", {
        name: "autoCheckin:snapshot.filters.searchLabel",
      }),
      "autoCheckin:skipReasons.auto_checkin_disabled",
    )

    expect(screen.getByText("Disabled Account")).toBeVisible()
    expect(screen.queryByText("Ready Account")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )

    expect(screen.getByText("Ready Account")).toBeVisible()
  })

  it("searches snapshots by the latest classified failure reason", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "network",
        accountName: "Network Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
        lastResult: {
          accountId: "network",
          accountName: "Network Account",
          status: CHECKIN_RESULT_STATUS.FAILED,
          reasonCode: AUTO_CHECKIN_SKIP_REASON.NETWORK_ERROR,
          timestamp: 1,
        },
      },
      {
        accountId: "ready",
        accountName: "Ready Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.type(
      screen.getByRole("textbox", {
        name: "autoCheckin:snapshot.filters.searchLabel",
      }),
      "autoCheckin:skipReasons.network_error",
    )

    expect(screen.getByText("Network Account")).toBeVisible()
    expect(screen.queryByText("Ready Account")).not.toBeInTheDocument()
  })

  it("shows the matching count and clears filters from the no-match state", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "alpha",
        accountName: "Alpha Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
      {
        accountId: "beta",
        accountName: "Beta Account",
        siteType: "new-api",
        detectionEnabled: false,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.type(
      screen.getByRole("textbox", {
        name: "autoCheckin:snapshot.filters.searchLabel",
      }),
      "missing account",
    )

    expect(
      screen.getByText("autoCheckin:snapshot.filters.countFiltered"),
    ).toBeVisible()
    expect(
      screen.getByText("autoCheckin:snapshot.filters.noMatches"),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", {
        name: "autoCheckin:snapshot.filters.clearAll",
      }),
    )

    expect(screen.getByText("Alpha Account")).toBeVisible()
    expect(screen.getByText("Beta Account")).toBeVisible()
  })

  it("combines readiness and latest-status filters", async () => {
    const user = userEvent.setup()
    const snapshots: AutoCheckinAccountSnapshot[] = [
      {
        accountId: "skipped-attention",
        accountName: "Skipped Attention Account",
        siteType: "new-api",
        detectionEnabled: true,
        autoCheckinEnabled: false,
        providerAvailable: true,
        skipReason: AUTO_CHECKIN_SKIP_REASON.AUTO_CHECKIN_DISABLED,
      },
      {
        accountId: "pending-attention",
        accountName: "Pending Attention Account",
        siteType: "new-api",
        detectionEnabled: false,
        autoCheckinEnabled: true,
        providerAvailable: true,
      },
    ]

    renderSnapshotTable(snapshots)

    await user.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:snapshot.filters.readinessLabel",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:snapshot.filters.readinessSetupRequired",
      }),
    )
    await user.click(
      screen.getByRole("combobox", {
        name: "autoCheckin:snapshot.filters.statusLabel",
      }),
    )
    await user.click(
      screen.getByRole("option", {
        name: "autoCheckin:snapshot.badges.pending",
      }),
    )

    expect(screen.getByText("Pending Attention Account")).toBeVisible()
    expect(
      screen.queryByText("Skipped Attention Account"),
    ).not.toBeInTheDocument()
  })
})
