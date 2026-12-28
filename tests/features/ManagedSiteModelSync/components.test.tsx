import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import type { ReactElement } from "react"
import { I18nextProvider } from "react-i18next"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { SiteRequestFeedback } from "~/components/SiteRequestFeedback"
import ActionBar, {
  ModelSyncSelectionDock,
} from "~/features/ManagedSiteModelSync/commands/ActionBar"
import { MANAGED_SITE_MODEL_SYNC_ACTIONS } from "~/features/ManagedSiteModelSync/commands/actionState"
import EmptyResults from "~/features/ManagedSiteModelSync/results/EmptyResults"
import FilterBar, {
  MODEL_SYNC_FILTER_STATUSES,
} from "~/features/ManagedSiteModelSync/results/FilterBar"
import ResultsTable from "~/features/ManagedSiteModelSync/results/ResultsTable"
import OverviewCard from "~/features/ManagedSiteModelSync/status/OverviewCard"
import ProgressCard from "~/features/ManagedSiteModelSync/status/ProgressCard"
import StatisticsCard from "~/features/ManagedSiteModelSync/status/StatisticsCard"
import type { ManagedResourceRef } from "~/services/apiAdapters/contracts/managedResourceNative"
import {
  SITE_REQUEST_SOURCES,
  SITE_REQUEST_WAIT_REASONS,
} from "~/services/apiTransport/requestScheduling"
import { getManagedResourceRefKey } from "~/services/managedSites/managedResourceIdentity"
import { sendModelSyncMessage } from "~/services/models/modelSync/messaging"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { testI18n } from "~~/tests/test-utils/i18n"
import { modelResourceRef } from "~~/tests/test-utils/managedModelResource"
import { render as renderWithProviders } from "~~/tests/test-utils/render"

vi.mock("~/services/models/modelSync/messaging", () => ({
  sendModelSyncMessage: vi.fn(),
}))

const { trackStartedMock } = vi.hoisted(() => ({
  trackStartedMock: vi.fn(),
}))

vi.mock("~/services/productAnalytics/actions", () => ({
  trackProductAnalyticsActionStarted: trackStartedMock,
}))

vi.mock("~/features/ManagedSiteWidgets/ManagedSiteChannelLinkButton", () => ({
  default: ({
    resourceRef,
    channelName,
    className,
  }: {
    resourceRef?: ManagedResourceRef
    channelName: string
    className?: string
  }) => (
    <button className={className} type="button">
      {channelName}#{resourceRef?.resourceId}
    </button>
  ),
}))

function render(ui: ReactElement) {
  return renderWithProviders(ui, {
    withUserPreferencesProvider: false,
    withThemeProvider: false,
  })
}

describe("ManagedSiteModelSync components", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    trackStartedMock.mockResolvedValue(undefined)
  })

  it("updates channel history and summary together as limits expire", () => {
    vi.useFakeTimers()
    try {
      const items = [10, 60].map((seconds) => ({
        resourceRef: modelResourceRef(seconds),
        channelName: String(seconds),
        ok: false,
        attempts: 1,
        finishedAt: Date.now(),
        retryAt: Date.now() + seconds * 1000,
        ...(seconds === 10
          ? { message: "common:siteWait.unsent" }
          : { httpStatus: 429, message: "HTTP rejection" }),
      }))
      render(
        <>
          <StatisticsCard
            statistics={{
              total: 2,
              successCount: 0,
              failureCount: 2,
              limitedCount: 2,
              durationMs: 1000,
              startedAt: Date.now() - 1000,
              endedAt: Date.now(),
            }}
            deadlines={items.map((item) => item.retryAt)}
          />
          <ResultsTable
            items={items}
            selectedKeys={new Set()}
            onSelectAll={vi.fn()}
            onSelectItem={vi.fn()}
            onRunSingle={vi.fn()}
            isRunning={false}
          />
        </>,
      )
      const pending = "common:siteWait.limited"
      const past = "common:siteWait.wasLimited"
      const table = within(screen.getByRole("table"))
      expect(table.getAllByText(pending)).toHaveLength(2)
      expect(
        table.getByText("common:siteWait.unsent").parentElement,
      ).toHaveClass("min-w-36")
      act(() => {
        vi.advanceTimersByTime(20000)
      })
      expect(table.getByText(pending)).toBeVisible()
      expect(table.getByText(past)).toBeVisible()
      expect(table.getByText("common:siteWait.unsentReady")).toBeVisible()
      expect(table.queryByText("common:siteWait.unsent")).toBeNull()
      const summary = within(
        screen.getByText("managedSiteModelSync:execution.lastExecution")
          .parentElement!,
      )
      expect(summary.getByText(pending).nextElementSibling).toHaveTextContent(
        "1",
      )
      expect(summary.getByText(past).nextElementSibling).toHaveTextContent("1")
      act(() => {
        vi.advanceTimersByTime(40000)
      })
      expect(screen.queryByText(pending)).toBeNull()
      expect(table.getAllByText(past)).toHaveLength(2)
      expect(table.getByText("HTTP rejection")).toBeVisible()
      expect(summary.getByText(past).nextElementSibling).toHaveTextContent("2")
      expect(summary.getByText("common:siteWait.ready")).toBeVisible()
    } finally {
      vi.useRealTimers()
    }
  })

  it("delays ordinary queue hints, cancels waiting work and reports the default retry state", () => {
    vi.useFakeTimers()
    try {
      const cancel = vi.fn()
      const { rerender } = render(
        <SiteRequestFeedback
          wait={{
            source: SITE_REQUEST_SOURCES.Detection,
            id: 1,
            reason: SITE_REQUEST_WAIT_REASONS.Capacity,
            queuedAt: Date.now(),
          }}
          onCancel={cancel}
        />,
      )
      expect(screen.queryByRole("note")).toBeNull()
      act(() => vi.advanceTimersByTime(1000))
      expect(screen.getByText("common:siteWait.queued")).toBeVisible()
      fireEvent.click(
        screen.getByRole("button", { name: "common:siteWait.cancel" }),
      )
      expect(cancel).toHaveBeenCalledOnce()
      rerender(<SiteRequestFeedback retryAt={Date.now() + 10000} />)
      expect(screen.getByText("common:siteWait.limited")).toBeVisible()
      rerender(<SiteRequestFeedback />)
      expect(screen.queryByRole("note")).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })

  it("shows the retrying label for unfinished channels", () => {
    render(
      <ActionBar
        isRunning
        includesLimited
        failedCount={1}
        activeAction={MANAGED_SITE_MODEL_SYNC_ACTIONS.RETRY_FAILED}
        onRunAll={vi.fn()}
        onRetryFailed={vi.fn()}
        onRefresh={vi.fn()}
      />,
    )
    expect(
      screen.getByRole("button", { name: "common:status.retrying" }),
    ).toBeDisabled()
  })

  it("shows a static inventory wait and a batch-wide cancellation action", () => {
    const { container } = render(
      <ProgressCard
        progress={{
          isRunning: true,
          total: 0,
          completed: 0,
          failed: 0,
          siteWait: {
            source: SITE_REQUEST_SOURCES.ModelSync,
            id: 4,
            queuedAt: Date.now(),
            reason: SITE_REQUEST_WAIT_REASONS.Cooldown,
            earliestAt: Date.now() + 15000,
          },
        }}
      />,
    )
    expect(
      screen.getByRole("button", { name: "common:siteWait.cancelBatch" }),
    ).toBeVisible()
    fireEvent.click(
      screen.getByRole("button", { name: "common:siteWait.cancelBatch" }),
    )
    expect(sendModelSyncMessage).toHaveBeenCalledWith("modelSync:cancelWait", {
      id: 4,
    })
    expect(container.querySelector(".animate-spin")).toBeNull()
    expect(container.querySelector('[data-slot="card"]')).toHaveClass(
      "bg-warning-soft",
      "border-warning-border",
    )
    expect(
      screen.queryByText("managedSiteModelSync:execution.progress.running"),
    ).toBeNull()
  })
  it("renders overview, progress, and statistics states", () => {
    const { rerender } = render(
      <OverviewCard
        enabled
        intervalMs={2 * 60 * 60 * 1000}
        nextScheduledAt="2026-03-28T10:00:00.000Z"
        lastRunAt="2026-03-28T08:00:00.000Z"
      />,
    )

    expect(
      screen.getByText("managedSiteModelSync:execution.overview.enabled"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("managedSiteModelSync:execution.overview.everyHours"),
    ).toBeInTheDocument()

    rerender(
      <I18nextProvider i18n={testI18n}>
        <OverviewCard
          enabled={false}
          intervalMs={30 * 60 * 1000}
          nextScheduledAt="not-a-date"
          lastRunAt={null}
        />
      </I18nextProvider>,
    )

    expect(
      screen.getByText("managedSiteModelSync:execution.overview.disabled"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("managedSiteModelSync:execution.overview.everyMinutes"),
    ).toBeInTheDocument()
    expect(
      screen.getByText(
        "managedSiteModelSync:execution.statistics.notScheduled",
      ),
    ).toBeInTheDocument()
    expect(
      screen.getByText("managedSiteModelSync:execution.overview.never"),
    ).toBeInTheDocument()

    const { rerender: rerenderProgress } = render(
      <ProgressCard
        progress={{
          isRunning: true,
          completed: 2,
          total: 5,
          failed: 0,
          currentChannel: "Alpha",
        }}
      />,
    )

    expect(
      screen.getByText("managedSiteModelSync:execution.status.running"),
    ).toBeInTheDocument()
    expect(
      screen.getByText(/managedSiteModelSync:execution.progress.running/),
    ).toHaveTextContent("Alpha")

    rerenderProgress(
      <I18nextProvider i18n={testI18n}>
        <ProgressCard
          progress={{
            isRunning: false,
            completed: 0,
            total: 0,
            failed: 0,
          }}
        />
      </I18nextProvider>,
    )

    expect(
      screen.queryByText("managedSiteModelSync:execution.status.running"),
    ).not.toBeInTheDocument()

    render(
      <StatisticsCard
        statistics={{
          total: 4,
          successCount: 3,
          failureCount: 1,
          durationMs: 4200,
          startedAt: 1_700_000_000_000,
          endedAt: 1_700_000_004_200,
        }}
      />,
    )

    expect(
      screen.getByText("managedSiteModelSync:execution.lastExecution"),
    ).toBeInTheDocument()
    expect(screen.getByText("4.2s")).toBeInTheDocument()
  })

  it("guides users to configure auto-sync when the scheduler is disabled", () => {
    const configureAutoSync = vi.fn()
    const analyticsAction = {
      featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ManagedSiteModelSync,
      actionId: PRODUCT_ANALYTICS_ACTION_IDS.OpenManagedSiteModelSyncSettings,
      surfaceId:
        PRODUCT_ANALYTICS_SURFACE_IDS.OptionsManagedSiteModelSyncActionBar,
      entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
    }

    render(
      <OverviewCard
        enabled={false}
        intervalMs={24 * 60 * 60 * 1000}
        nextScheduledAt={null}
        lastRunAt={null}
        onConfigureAutoSync={configureAutoSync}
        configureAutoSyncAnalyticsAction={analyticsAction}
      />,
    )

    expect(
      screen.getByText("managedSiteModelSync:execution.overview.disabledHint"),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.overview.enableAutoSync",
      }),
    )

    expect(configureAutoSync).toHaveBeenCalledTimes(1)
    expect(trackStartedMock).toHaveBeenCalledWith(analyticsAction)
  })

  it("hides auto-sync configuration guidance when no configuration callback is provided", () => {
    render(
      <OverviewCard
        enabled={false}
        intervalMs={24 * 60 * 60 * 1000}
        nextScheduledAt={null}
        lastRunAt={null}
      />,
    )

    expect(
      screen.queryByText(
        "managedSiteModelSync:execution.overview.disabledHint",
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "managedSiteModelSync:execution.overview.enableAutoSync",
      }),
    ).not.toBeInTheDocument()
    expect(trackStartedMock).not.toHaveBeenCalled()
  })

  it.each([
    [1, "bg-warning"],
    [2, "bg-destructive"],
  ] as const)(
    "distinguishes a limit-only filter from ordinary failures (%i unfinished)",
    (failureCount, tone) => {
      const onStatusChange = vi.fn()
      render(
        <FilterBar
          status={MODEL_SYNC_FILTER_STATUSES.Failed}
          statistics={{
            total: failureCount,
            successCount: 0,
            failureCount,
            limitedCount: 1,
            durationMs: 1000,
            startedAt: 0,
            endedAt: 1000,
          }}
          keyword=""
          onStatusChange={onStatusChange}
          onKeywordChange={vi.fn()}
        />,
      )
      const filter = screen.getByRole("button", {
        name: /common:siteWait.failedOrLimited/,
        pressed: true,
      })
      expect(filter).toHaveClass(tone)
      fireEvent.click(filter)
      expect(onStatusChange).toHaveBeenCalledWith(
        MODEL_SYNC_FILTER_STATUSES.Failed,
      )
    },
  )

  it("wires action and filter callbacks", () => {
    const onRunAll = vi.fn()
    const onRunSelected = vi.fn()
    const onRetryFailed = vi.fn()
    const onRefresh = vi.fn()
    const onStatusChange = vi.fn()
    const onKeywordChange = vi.fn()

    render(
      <>
        <ActionBar
          isRunning={false}
          failedCount={1}
          onRunAll={onRunAll}
          onRetryFailed={onRetryFailed}
          onRefresh={onRefresh}
        />
        <ModelSyncSelectionDock
          selectedCount={2}
          onRunSelected={onRunSelected}
          onClear={vi.fn()}
          disabled={false}
          loading={false}
        />
        <FilterBar
          status={MODEL_SYNC_FILTER_STATUSES.All}
          statistics={{
            total: 3,
            successCount: 2,
            failureCount: 1,
            durationMs: 1000,
            startedAt: 0,
            endedAt: 1000,
          }}
          keyword="Alpha"
          onStatusChange={onStatusChange}
          onKeywordChange={onKeywordChange}
        />
      </>,
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runAll",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.runSelected (2)",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.retryFailed",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: "managedSiteModelSync:execution.actions.refresh",
      }),
    )
    fireEvent.click(
      screen.getByRole("button", {
        name: /managedSiteModelSync:execution.filters.success/,
      }),
    )
    fireEvent.change(
      screen.getByPlaceholderText(
        "managedSiteModelSync:execution.filters.searchPlaceholder",
      ),
      { target: { value: "alpha" } },
    )

    expect(onRunAll).toHaveBeenCalledTimes(1)
    expect(onRunSelected).toHaveBeenCalledTimes(1)
    expect(onRetryFailed).toHaveBeenCalledTimes(1)
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onStatusChange).toHaveBeenCalledWith(
      MODEL_SYNC_FILTER_STATUSES.Success,
    )
    expect(onKeywordChange).toHaveBeenCalledWith("alpha")

    fireEvent.click(
      screen.getByRole("button", { name: "common:actions.clear" }),
    )
    expect(onKeywordChange).toHaveBeenCalledWith("")
  })

  it.each([
    [
      MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_ALL,
      "managedSiteModelSync:execution.actions.runningAll",
    ],
    [
      MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_SELECTED_HISTORY,
      "managedSiteModelSync:execution.actions.runningSelected",
    ],
    [
      MANAGED_SITE_MODEL_SYNC_ACTIONS.RETRY_FAILED,
      "managedSiteModelSync:execution.actions.retryingFailed",
    ],
  ])(
    "marks only action %s busy while locking sibling actions",
    (activeAction, pendingName) => {
      render(
        <>
          <ActionBar
            isRunning={false}
            activeAction={activeAction}
            failedCount={1}
            onRunAll={vi.fn()}
            onRetryFailed={vi.fn()}
            onRefresh={vi.fn()}
          />
          <ModelSyncSelectionDock
            selectedCount={2}
            onRunSelected={vi.fn()}
            onClear={vi.fn()}
            disabled
            loading={
              activeAction ===
              MANAGED_SITE_MODEL_SYNC_ACTIONS.RUN_SELECTED_HISTORY
            }
          />
        </>,
      )

      const activeButton = screen.getByRole("button", { name: pendingName })
      expect(activeButton).toBeDisabled()
      expect(activeButton).toHaveAttribute("aria-busy", "true")

      for (const siblingButton of screen
        .getAllByRole("button")
        .filter((button) => button !== activeButton)) {
        expect(siblingButton).toBeDisabled()
        expect(siblingButton).not.toHaveAttribute("aria-busy")
      }
    },
  )

  it("uses aggregate progress only as a sibling lock", () => {
    render(
      <ActionBar
        isRunning
        activeAction={null}
        failedCount={1}
        onRunAll={vi.fn()}
        onRetryFailed={vi.fn()}
        onRefresh={vi.fn()}
      />,
    )

    for (const button of screen.getAllByRole("button")) {
      expect(button).toBeDisabled()
      expect(button).not.toHaveAttribute("aria-busy")
    }
  })

  it.each([
    [
      MODEL_SYNC_FILTER_STATUSES.All,
      "bg-primary",
      "text-primary-foreground",
      3,
    ],
    [
      MODEL_SYNC_FILTER_STATUSES.Success,
      "bg-success",
      "text-success-foreground",
      2,
    ],
    [
      MODEL_SYNC_FILTER_STATUSES.Failed,
      "bg-destructive",
      "text-destructive-foreground",
      1,
    ],
  ] as const)(
    "pairs the selected %s filter with its own foreground",
    (status, background, foreground, count) => {
      render(
        <FilterBar
          status={status}
          statistics={{
            total: 3,
            successCount: 2,
            failureCount: 1,
            durationMs: 1000,
            startedAt: 0,
            endedAt: 1000,
          }}
          keyword=""
          onStatusChange={vi.fn()}
          onKeywordChange={vi.fn()}
        />,
      )

      for (const value of [
        MODEL_SYNC_FILTER_STATUSES.All,
        MODEL_SYNC_FILTER_STATUSES.Success,
        MODEL_SYNC_FILTER_STATUSES.Failed,
      ]) {
        expect(
          screen.getByRole("button", {
            name: new RegExp(`managedSiteModelSync:execution.filters.${value}`),
          }),
        ).toHaveAttribute("aria-pressed", String(value === status))
      }
      const selected = screen.getByRole("button", {
        name: new RegExp(`managedSiteModelSync:execution.filters.${status}`),
      })
      expect(selected).toHaveClass(background, foreground)
      const countBadge = within(selected).getByText(String(count))
      expect(countBadge).toHaveClass("bg-overlay/10")
      expect(countBadge).not.toHaveClass("text-primary-foreground")
    },
  )

  it("renders results and empty states across branches", async () => {
    const onSelectAll = vi.fn()
    const onSelectItem = vi.fn()
    const onRunSingle = vi.fn()

    render(
      <ResultsTable
        items={[
          {
            resourceRef: modelResourceRef(11),
            channelName: "Alpha",
            ok: false,
            message: "sync failed",
            httpStatus: 500,
            attempts: 2,
            finishedAt: 1_700_000_000_000,
          },
          {
            resourceRef: modelResourceRef(12),
            channelName: "Beta",
            ok: true,
            attempts: 1,
            finishedAt: 0,
          },
        ]}
        selectedKeys={new Set([getManagedResourceRefKey(modelResourceRef(11))])}
        onSelectAll={onSelectAll}
        onSelectItem={onSelectItem}
        onRunSingle={onRunSingle}
        isRunning={false}
        runningResourceKey={getManagedResourceRefKey(modelResourceRef(11))}
      />,
    )

    const selectAllCheckbox = screen.getByRole("checkbox", {
      name: "managedSiteModelSync:execution.table.selectAllChannels",
    }) as HTMLInputElement
    const alphaRow = screen.getByRole("row", { name: /Alpha#11/ })
    const firstRowCheckbox = within(alphaRow).getByRole("checkbox", {
      name: "managedSiteModelSync:execution.table.selectChannel",
    }) as HTMLInputElement
    const runningRetryButton = within(alphaRow).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })
    const betaRow = screen.getByRole("row", { name: /Beta#12/ })
    const idleRetryButton = within(betaRow).getByRole("button", {
      name: "managedSiteModelSync:execution.table.syncChannel",
    })

    expect(selectAllCheckbox).not.toBeChecked()
    expect(selectAllCheckbox.indeterminate).toBe(true)
    expect(runningRetryButton).toHaveAttribute("aria-busy", "true")
    expect(idleRetryButton).not.toHaveAttribute("aria-busy", "true")

    fireEvent.click(selectAllCheckbox)
    fireEvent.click(firstRowCheckbox)
    fireEvent.click(idleRetryButton)

    expect(
      screen.getByText("managedSiteModelSync:execution.status.failed"),
    ).toBeInTheDocument()
    expect(screen.getByText("sync failed")).toBeInTheDocument()
    expect(screen.getByText("HTTP: 500")).toBeInTheDocument()
    expect(screen.getByText("Alpha#11")).toBeInTheDocument()
    expect(onSelectAll).toHaveBeenCalledWith(true)
    expect(onSelectItem).toHaveBeenCalledWith(
      getManagedResourceRefKey(modelResourceRef(11)),
      false,
    )
    expect(onRunSingle).toHaveBeenCalledWith(modelResourceRef(12))
    expect(trackStartedMock).not.toHaveBeenCalled()

    render(<EmptyResults hasHistory={false} />)

    await waitFor(() => {
      expect(
        screen.getByText("managedSiteModelSync:execution.empty.noData"),
      ).toBeInTheDocument()
    })

    render(<EmptyResults hasHistory />)
    expect(
      screen.getByText("managedSiteModelSync:execution.empty.noResults"),
    ).toBeInTheDocument()
  })
})
