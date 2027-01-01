import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  LinkedChannelCleanupOption,
  LinkedChannelCleanupPending,
} from "~/features/KeyManagement/managedSite/LinkedChannelCleanup"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

const mocks = vi.hoisted(() => ({
  config: vi.fn(),
  pending: vi.fn(),
  stored: vi.fn(),
  run: vi.fn(),
  watch: vi.fn(),
  unwatch: vi.fn(),
  dismiss: vi.fn(),
}))
vi.mock("~/lib/notify", () => ({
  default: { dismiss: mocks.dismiss },
}))
vi.mock("@plasmohq/storage", () => ({
  Storage: class {
    watch = mocks.watch
    unwatch = mocks.unwatch
  },
}))
vi.mock("~/services/apiAdapters/registry", () => ({
  getManagedSiteCapabilities: () => ({ config: { get: mocks.config } }),
}))
vi.mock("~/services/managedSites/configuration/runtimeConfig", () => ({
  getCurrentManagedSiteType: async () => "new-api",
}))
vi.mock("~/services/managedSites/linkedChannelCleanup", () => ({
  getLinkedChannelCleanupSnapshot: async () => {
    const pending = await mocks.pending()
    return { pending, stored: mocks.stored() ?? pending }
  },
  runLinkedChannelCleanup: mocks.run,
}))

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset())
  mocks.config.mockResolvedValue({})
  mocks.pending.mockResolvedValue([])
})

const noticesFor = (...tasks: { id: string; targets: unknown[] }[]) => ({
  current: new Map(
    tasks.map(
      (task) =>
        [
          task.id,
          {
            id: "linked-channel-cleanup-pending:" + task.id,
            count: task.targets.length,
          },
        ] as const,
    ),
  ),
})

describe("linked cleanup controls", () => {
  it("keeps a new notice through an older read, a rejected read and another tab's lock", async () => {
    const task = {
      id: "B",
      targets: [{ name: "First" }, { name: "Second" }],
    }
    const notices = noticesFor()
    const early = createDeferred<unknown[]>()
    mocks.pending.mockReturnValueOnce(early.promise)
    render(<LinkedChannelCleanupPending cleanupNotices={notices} />)
    await waitFor(() => expect(mocks.pending).toHaveBeenCalledOnce())
    const refresh = mocks.watch.mock.calls.find(
      ([callbacks]) => LINKED_CHANNEL_CLEANUP_STORAGE_KEY in callbacks,
    )![0][LINKED_CHANNEL_CLEANUP_STORAGE_KEY]
    notices.current.set("B", { id: "issued-B", count: 2 })
    await act(async () => early.resolve([]))
    mocks.pending.mockRejectedValueOnce(new Error("unreadable"))
    await act(async () => refresh())
    expect(screen.getByRole("button")).toBeEnabled()
    mocks.stored.mockReturnValueOnce([task])
    await act(async () => refresh())
    expect(screen.queryByRole("button")).toBeNull()
    expect(mocks.dismiss).not.toHaveBeenCalled()

    // The first visible snapshot already has fewer targets than the notice.
    mocks.pending.mockResolvedValue([
      {
        ...task,
        siteType: "new-api",
        sourceDeleted: true,
        targets: [{ name: "Second", ref: { resourceId: "2" } }],
      },
    ])
    await act(async () => refresh())
    expect(screen.getByText(/Second/)).toBeVisible()
    expect(mocks.dismiss).toHaveBeenCalledWith("issued-B")
    await act(async () => refresh())
    expect(mocks.dismiss).toHaveBeenCalledOnce()
  })

  it("lets users deselect the available cleanup option", async () => {
    function Option() {
      const [checked, setChecked] = useState(false)
      return (
        <LinkedChannelCleanupOption
          checked={checked}
          onCheckedChange={setChecked}
        />
      )
    }
    render(<Option />)
    const checkbox = await screen.findByRole("checkbox")
    expect(checkbox).toBeChecked()
    await userEvent.setup().click(checkbox)
    expect(checkbox).not.toBeChecked()
  })

  it("hides cleanup when configuration cannot be loaded", async () => {
    mocks.config.mockRejectedValue(new Error("unavailable"))
    const change = vi.fn()
    render(<LinkedChannelCleanupOption checked onCheckedChange={change} />)
    await waitFor(() => expect(change).toHaveBeenCalledWith(false))
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()
  })

  it.each([true, false])(
    "bases retry guidance on the attempted source after readback (confirmed=%s)",
    async (confirmed) => {
      const task = {
        id: "source",
        siteType: "new-api",
        sourceDeleted: false,
        targets: [{ name: "Original", ref: { resourceId: "1" } }],
      }
      mocks.pending.mockResolvedValue([task])
      mocks.run.mockImplementationOnce(async () => {
        // Another key enters the list after this attempt, with the opposite status.
        mocks.pending.mockResolvedValue([
          { ...task, sourceDeleted: confirmed },
          { ...task, id: "other", sourceDeleted: !confirmed },
        ])
      })
      render(<LinkedChannelCleanupPending />)
      const user = userEvent.setup()
      const retry = await screen.findByRole("button")
      await user.click(retry)
      expect(
        screen.getByText(
          confirmed
            ? "keyManagement:linkedCleanup.retryFailed"
            : "keyManagement:linkedCleanup.retrySourceUnconfirmed",
        ),
      ).toBeVisible()
      mocks.pending.mockResolvedValue([])
      await user.click(retry)
      expect(screen.queryByRole("button")).toBeNull()
    },
  )

  it("distinguishes source-deleted, unconfirmed, and mixed pending descriptions", async () => {
    const task = (id: string, sourceDeleted: boolean) => ({
      id,
      siteType: "new-api",
      sourceDeleted,
      targets: [{ name: `Channel ${id}`, ref: { resourceId: id } }],
    })
    mocks.pending.mockResolvedValue([task("a", true)])
    const first = render(<LinkedChannelCleanupPending />)
    expect(
      await screen.findByText(
        "keyManagement:linkedCleanup.retryDescriptionAfterSourceDeleted",
      ),
    ).toBeVisible()
    first.unmount()

    mocks.pending.mockResolvedValue([task("b", false)])
    const second = render(<LinkedChannelCleanupPending />)
    expect(
      await screen.findByText("keyManagement:linkedCleanup.retryDescription"),
    ).toBeVisible()
    second.unmount()

    mocks.pending.mockResolvedValue([task("a", true), task("b", false)])
    render(<LinkedChannelCleanupPending />)
    expect(
      await screen.findByText(
        "keyManagement:linkedCleanup.retryDescriptionMixed",
      ),
    ).toBeVisible()
  })

  it.each([
    [true, false, "retryMixedRevocation"],
    [false, true, "retryMixedRevocation"],
    [true, true, "retryAfterRevocation"],
    [false, false, "retryBeforeRevocation"],
  ] as const)(
    "describes Dahl sources with confirmation states %s and %s as %s",
    async (first, second, description) => {
      mocks.pending.mockResolvedValue(
        [first, second].map((sourceDeleted, index) => ({
          id: String(index),
          siteType: "new-api",
          source: { ref: { siteType: "dahl" } },
          sourceDeleted,
          targets: [
            { name: `Channel ${index}`, ref: { resourceId: String(index) } },
          ],
        })),
      )
      render(<LinkedChannelCleanupPending />)
      await screen.findByRole("button")
      expect(
        screen.getByText(`keyManagement:linkedCleanup.${description}`),
      ).toBeVisible()
      if (!first || !second)
        expect(
          screen.queryByText(
            "keyManagement:linkedCleanup.retryAfterRevocation",
          ),
        ).toBeNull()
    },
  )

  it("describes mixed Dahl revocation and deleted-key cleanup by actual source state", async () => {
    mocks.pending.mockResolvedValue([
      {
        id: "dahl-revoked",
        siteType: "dahl",
        source: { ref: { siteType: "dahl" } },
        sourceDeleted: true,
        targets: [{ name: "Dahl channel", ref: { resourceId: "1" } }],
      },
      {
        id: "ordinary-deleted",
        siteType: "new-api",
        sourceDeleted: true,
        targets: [{ name: "Ordinary channel", ref: { resourceId: "2" } }],
      },
    ])
    render(<LinkedChannelCleanupPending />)
    expect(
      await screen.findByText(
        "keyManagement:linkedCleanup.retryAfterInvalidation",
      ),
    ).toBeVisible()
    expect(
      screen.queryByText("keyManagement:linkedCleanup.retryMixedRevocation"),
    ).toBeNull()
  })

  it.each([false, true])(
    "refreshes the retry batch before executing it (read rejected: %s)",
    async (rejectRead) => {
      const task = (id: string) => ({
        id,
        siteType: "new-api",
        sourceDeleted: true,
        targets: [{ name: "Channel " + id, ref: { resourceId: id } }],
      })
      const a = task("A")
      const b = task("B")
      const stored = [a]
      mocks.pending.mockImplementation(async () => [...stored])
      mocks.run.mockImplementation(async (item) => {
        stored.splice(stored.indexOf(item), 1)
      })
      const notices = noticesFor(a)
      render(<LinkedChannelCleanupPending cleanupNotices={notices} />)
      const retry = await screen.findByRole("button")
      stored.push(b)
      notices.current.set("B", {
        id: "linked-channel-cleanup-pending:B",
        count: 1,
      })
      if (rejectRead) mocks.pending.mockRejectedValueOnce(new Error("offline"))
      await userEvent.setup().click(retry)
      expect(mocks.run.mock.calls.map(([item]) => item.id)).toEqual(
        rejectRead ? ["A"] : ["A", "B"],
      )
      expect(stored).toEqual(rejectRead ? [b] : [])
      expect(
        screen.queryByText("keyManagement:linkedCleanup.retryFailed"),
      ).toBeNull()
      expect(mocks.dismiss).toHaveBeenCalledWith(
        "linked-channel-cleanup-pending:A",
      )
      if (rejectRead) {
        expect(screen.getByText(/Channel B/)).toBeVisible()
        expect(mocks.dismiss).not.toHaveBeenCalledWith(
          "linked-channel-cleanup-pending:B",
        )
      } else {
        expect(mocks.dismiss).toHaveBeenCalledWith(
          "linked-channel-cleanup-pending:B",
        )
      }
    },
  )

  it("keeps retries visible while running and surfaces feedback when retry still leaves pending work", async () => {
    const task = {
      id: "pending",
      siteType: "new-api",
      sourceDeleted: true,
      targets: [{ name: "Pending channel", ref: { resourceId: "1" } }],
    }
    mocks.pending.mockResolvedValue([task])
    let reject!: (reason: Error) => void
    mocks.run.mockImplementation(
      () =>
        new Promise((_resolve, rejectRun) => {
          reject = rejectRun
        }),
    )
    const { unmount } = render(
      <LinkedChannelCleanupPending cleanupNotices={noticesFor(task)} />,
    )
    const button = await screen.findByRole("button")
    expect(screen.getByText(/Pending channel/)).toBeInTheDocument()
    await userEvent.setup().click(button)
    expect(
      screen.getByRole("button", {
        name: "keyManagement:linkedCleanup.retrying",
      }),
    ).toBeDisabled()
    await act(async () => reject(new Error("offline")))
    await screen.findByRole("button", {
      name: "keyManagement:linkedCleanup.retry",
    })
    expect(
      screen.getByText("keyManagement:linkedCleanup.retryFailed"),
    ).toBeVisible()
    expect(mocks.run).toHaveBeenCalledWith(task)
    mocks.run.mockResolvedValue(undefined)
    mocks.pending.mockResolvedValue([])
    await userEvent.setup().click(
      screen.getByRole("button", {
        name: "keyManagement:linkedCleanup.retry",
      }),
    )
    await waitFor(() =>
      expect(screen.queryByText(/Pending channel/)).not.toBeInTheDocument(),
    )
    expect(mocks.dismiss).toHaveBeenCalledWith(
      "linked-channel-cleanup-pending:pending",
    )
    unmount()
    // The shared preferences provider also owns a storage subscription.
    const cleanupSubscriptions = mocks.watch.mock.calls.filter(
      ([callbacks]) => LINKED_CHANNEL_CLEANUP_STORAGE_KEY in callbacks,
    )
    expect(cleanupSubscriptions).toHaveLength(1)
    expect(
      mocks.unwatch.mock.calls.filter(
        ([callbacks]) =>
          callbacks[LINKED_CHANNEL_CLEANUP_STORAGE_KEY] ===
          atIndex(cleanupSubscriptions, 0)[0][
            LINKED_CHANNEL_CLEANUP_STORAGE_KEY
          ],
      ),
    ).toHaveLength(1)
  })

  it("keeps the warning and retry action during an active polling refresh", async () => {
    let poll!: () => void
    const setIntervalSpy = vi
      .spyOn(globalThis, "setInterval")
      .mockImplementation(((callback: TimerHandler) => {
        poll = callback as () => void
        return 1 as unknown as ReturnType<typeof setInterval>
      }) as unknown as typeof setInterval)
    const task = {
      id: "polling-pending",
      siteType: "new-api",
      sourceDeleted: true,
      targets: [{ name: "Pending channel", ref: { resourceId: "1" } }],
    }
    mocks.pending.mockResolvedValue([task])
    let resolveRun!: () => void
    mocks.run.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveRun = resolve
        }),
    )
    render(<LinkedChannelCleanupPending />)
    const button = await screen.findByRole("button", {
      name: "keyManagement:linkedCleanup.retry",
    })
    await userEvent.setup().click(button)
    mocks.pending.mockResolvedValue([])
    await act(async () => {
      poll()
      await Promise.resolve()
    })
    expect(screen.getByText(/Pending channel/)).toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:linkedCleanup.retrying",
      }),
    ).toBeDisabled()
    await act(async () => resolveRun())
    setIntervalSpy.mockRestore()
  })

  it("keeps the pending row when polling sees it before a retry failure", async () => {
    let poll!: () => void
    const setIntervalSpy = vi
      .spyOn(globalThis, "setInterval")
      .mockImplementation(((callback: TimerHandler) => {
        poll = callback as () => void
        return 1 as unknown as ReturnType<typeof setInterval>
      }) as unknown as typeof setInterval)
    const task = {
      id: "poll-before-failure",
      siteType: "new-api",
      sourceDeleted: true,
      targets: [{ name: "Pending channel", ref: { resourceId: "2" } }],
    }
    mocks.pending.mockResolvedValue([task])
    let rejectRun!: (reason: Error) => void
    mocks.run.mockImplementation(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectRun = reject
        }),
    )
    render(<LinkedChannelCleanupPending />)
    const button = await screen.findByRole("button", {
      name: "keyManagement:linkedCleanup.retry",
    })
    await act(async () => {
      poll()
      await Promise.resolve()
    })
    await userEvent.setup().click(button)
    await act(async () => rejectRun(new Error("offline")))
    expect(screen.getByText(/Pending channel/)).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:linkedCleanup.retryFailed"),
    ).toBeVisible()
    setIntervalSpy.mockRestore()
  })

  it.each([
    ["empty", "before"],
    ["empty", "after"],
    ["partial", "before"],
    ["partial", "after"],
  ])(
    "restores all tasks when an in-flight %s poll resolves %s the retry readback rejection",
    async (snapshot, pollOrder) => {
      let poll!: () => void
      const setInterval = globalThis.setInterval
      const interval = vi.spyOn(globalThis, "setInterval").mockImplementation(((
        callback: () => void,
        delay?: number,
      ) => {
        if (delay !== 1000) return setInterval(callback, delay)
        poll = callback
        return 1
      }) as unknown as typeof setInterval)
      const task = {
        id: "readback-pending",
        siteType: "new-api",
        sourceDeleted: true,
        targets: [{ name: "Pending channel", ref: { resourceId: "1" } }],
      }
      const other = {
        ...task,
        id: "other",
        targets: [{ name: "Second channel", ref: { resourceId: "2" } }],
      }
      const stored = snapshot === "partial" ? [task, other] : [task]
      const visibleWhileLocked = stored.slice(0, -1)
      const run = createDeferred<void>()
      const pollRead = createDeferred<unknown[]>()
      const retryRead = createDeferred<unknown[]>()
      mocks.pending.mockImplementation(async () => [...stored])
      if (snapshot === "partial")
        mocks.run.mockRejectedValueOnce(new Error("offline"))
      mocks.run.mockReturnValueOnce(run.promise)
      try {
        render(
          <LinkedChannelCleanupPending
            cleanupNotices={noticesFor(...stored)}
          />,
        )
        const retryName = "keyManagement:linkedCleanup.retry"
        const user = userEvent.setup()
        await user.click(await screen.findByRole("button", { name: retryName }))
        const pendingReads = mocks.pending.mock.calls.length
        mocks.pending.mockReturnValueOnce(pollRead.promise)
        act(() => poll())
        expect(mocks.pending).toHaveBeenCalledTimes(pendingReads + 1)
        mocks.pending.mockReturnValueOnce(retryRead.promise)
        expect(mocks.run.mock.calls.map(([item]) => item)).toEqual(stored)
        if (pollOrder === "before")
          await act(async () => pollRead.resolve(visibleWhileLocked))
        expect.soft(screen.getAllByRole("listitem")).toHaveLength(stored.length)
        await act(async () => run.reject(new Error("offline")))
        expect(mocks.pending).toHaveBeenCalledTimes(pendingReads + 2)
        expect(
          screen.getByRole("button", {
            name: "keyManagement:linkedCleanup.retrying",
          }),
        ).toBeDisabled()
        await act(async () => retryRead.reject(new Error("read unavailable")))
        if (pollOrder === "after")
          await act(async () => pollRead.resolve(visibleWhileLocked))
        expect.soft(screen.getAllByRole("listitem")).toHaveLength(stored.length)
        expect(screen.getByText(/Pending channel/)).toBeVisible()
        expect(
          screen.getByText("keyManagement:linkedCleanup.retryReadbackFailed"),
        ).toBeVisible()
        expect(mocks.dismiss).not.toHaveBeenCalled()

        const expected = [...stored, ...stored].map((item) => item.id)
        mocks.run.mockImplementation(async (item) => {
          stored.splice(stored.indexOf(item), 1)
        })
        await user.click(screen.getByRole("button", { name: retryName }))
        expect
          .soft(mocks.run.mock.calls.map(([item]) => item.id))
          .toEqual(expected)
        expect.soft(stored).toEqual([])
        await waitFor(() =>
          expect(screen.queryByText(/Pending channel/)).not.toBeInTheDocument(),
        )
        expect(mocks.dismiss).toHaveBeenCalledWith(
          "linked-channel-cleanup-pending:readback-pending",
        )
      } finally {
        interval.mockRestore()
      }
    },
  )

  it.each([true, false])(
    "replaces unknown status on a successful refresh (empty: %s)",
    async (empty) => {
      function Pending() {
        const [unknown, setUnknown] = useState(true)
        return (
          <LinkedChannelCleanupPending
            unconfirmedCleanup={
              unknown
                ? { acknowledge: () => setUnknown(false), revoked: false }
                : null
            }
          />
        )
      }
      mocks.pending.mockRejectedValue(new Error("offline"))
      render(<Pending />)
      const notice = await screen.findByText(
        "keyManagement:linkedCleanup.cleanupUnconfirmed",
      )
      expect(notice).toBeVisible()
      mocks.pending.mockResolvedValue(
        empty
          ? []
          : [
              {
                id: "pending",
                siteType: "new-api",
                sourceDeleted: true,
                targets: [{ name: "Remaining", ref: { resourceId: "1" } }],
              },
            ],
      )
      await waitFor(() => expect(notice).not.toBeInTheDocument(), {
        timeout: 3000,
      })
      if (empty) expect(screen.queryByRole("button")).toBeNull()
      else expect(screen.getByText(/Remaining/)).toBeVisible()
    },
  )

  it("retires the old count after partial success and retries only the remaining channel", async () => {
    const task = {
      id: "pending",
      siteType: "new-api",
      sourceDeleted: true,
      targets: [
        { name: "First", ref: { resourceId: "1" } },
        { name: "Second", ref: { resourceId: "2" } },
      ],
    }
    const remaining = { ...task, targets: task.targets.slice(1) }
    mocks.pending.mockResolvedValue([task])
    render(<LinkedChannelCleanupPending cleanupNotices={noticesFor(task)} />)
    const user = userEvent.setup()
    const retry = await screen.findByRole("button")
    expect(mocks.dismiss).not.toHaveBeenCalled()
    mocks.run.mockImplementationOnce(async () => {
      mocks.pending.mockResolvedValue([remaining])
    })
    await user.click(retry)
    expect(screen.queryByText(/First/)).toBeNull()
    expect(screen.getByText(/Second/)).toBeVisible()
    expect(
      screen.getByText("keyManagement:linkedCleanup.retryFailed"),
    ).toBeVisible()
    expect(mocks.dismiss).toHaveBeenCalledWith(
      "linked-channel-cleanup-pending:pending",
    )
    mocks.run.mockImplementationOnce(async () => {
      mocks.pending.mockResolvedValue([])
    })
    await user.click(retry)
    expect(mocks.run).toHaveBeenCalledTimes(2)
    expect(mocks.run).toHaveBeenLastCalledWith(remaining)
    expect(screen.queryByRole("button")).toBeNull()
  })

  it("can retry an unreadable first snapshot without assuming a deletion", async () => {
    mocks.pending.mockRejectedValue(new Error("offline"))
    render(<LinkedChannelCleanupPending />)
    expect(
      await screen.findByText("keyManagement:linkedCleanup.statusUnavailable"),
    ).toBeVisible()
    expect(
      screen.queryByText("keyManagement:linkedCleanup.cleanupUnconfirmed"),
    ).toBeNull()
    const user = userEvent.setup()
    await user.click(screen.getByRole("button"))
    expect(
      await screen.findByText(
        "keyManagement:linkedCleanup.retryReadbackFailed",
      ),
    ).toBeVisible()
    mocks.pending.mockResolvedValue([])
    await user.click(screen.getByRole("button"))
    expect(screen.queryByRole("button")).toBeNull()
    expect(mocks.run).not.toHaveBeenCalled()
  })

  it("ignores a failed snapshot that resolves after the panel unmounts", async () => {
    const pendingSnapshot = createDeferred<unknown[]>()
    mocks.pending.mockReturnValueOnce(pendingSnapshot.promise)
    const { unmount } = render(<LinkedChannelCleanupPending />)
    await waitFor(() => expect(mocks.pending).toHaveBeenCalledOnce())

    unmount()
    await act(async () => {
      pendingSnapshot.reject(new Error("snapshot became unreadable"))
      await pendingSnapshot.promise.catch(() => undefined)
    })
    expect(mocks.run).not.toHaveBeenCalled()
  })

  it.each([false, true])(
    "keeps source-state guidance accurate beside an unconfirmed result (source deleted: %s)",
    async (sourceDeleted) => {
      const task = {
        id: "unconfirmed-task",
        siteType: "new-api",
        sourceDeleted,
        targets: [{ name: "Remaining channel", ref: { resourceId: "1" } }],
      }
      mocks.pending.mockResolvedValue([task])
      render(
        <LinkedChannelCleanupPending
          unconfirmedCleanup={{ acknowledge: vi.fn(), revoked: false }}
        />,
      )

      expect(
        await screen.findByText(
          "keyManagement:linkedCleanup.cleanupUnconfirmed",
        ),
      ).toBeVisible()
      expect(await screen.findByText(/Remaining channel/)).toBeVisible()
      if (sourceDeleted)
        expect(
          screen.queryByText(
            "keyManagement:linkedCleanup.retryDescriptionAfterSourceDeleted",
          ),
        ).toBeNull()
      else
        expect(
          screen.getByText("keyManagement:linkedCleanup.retryDescription"),
        ).toBeVisible()
    },
  )

  it.each([
    [false, "keyManagement:linkedCleanup.cleanupUnconfirmed"],
    [true, "keyManagement:linkedCleanup.revokedUnconfirmed"],
  ] as const)(
    "offers the appropriate retry after unconfirmed deletion or revocation (revoked: %s)",
    async (revoked, message) => {
      const acknowledgeUnconfirmedCleanup = vi.fn()
      mocks.pending.mockRejectedValueOnce(new Error("read unavailable"))
      render(
        <LinkedChannelCleanupPending
          unconfirmedCleanup={{
            acknowledge: acknowledgeUnconfirmedCleanup,
            revoked,
          }}
        />,
      )
      expect(await screen.findByText(message)).toBeVisible()
      await userEvent.setup().click(
        screen.getByRole("button", {
          name: "keyManagement:linkedCleanup.retry",
        }),
      )
      expect(acknowledgeUnconfirmedCleanup).toHaveBeenCalledOnce()
      expect(mocks.run).not.toHaveBeenCalled()
    },
  )

  it("renders pending tasks in a spaced warning Notice with formatted site labels and an outline retry button", async () => {
    mocks.pending.mockResolvedValue([
      {
        id: "task-1",
        siteType: "cli-proxy-api",
        targets: [
          { name: "Target", ref: { resourceId: "ch-1" } },
          { name: "OpenAI Prod Pool", ref: { resourceId: "ch-2" } },
        ],
      },
      {
        id: "task-2",
        siteType: "new-api",
        targets: [{ name: "Claude Backup", ref: { resourceId: "42" } }],
      },
    ])

    render(<LinkedChannelCleanupPending />)

    const button = await screen.findByRole("button", {
      name: "keyManagement:linkedCleanup.retry",
    })
    const banner = screen.getByRole("alert")
    expect(banner).toContainElement(button)
    expect(banner).toHaveAttribute("aria-live", "assertive")
    expect(banner).toHaveAttribute("data-tone", "warning")
    expect(banner).toHaveClass("mb-density-4")
    expect(button).toHaveAttribute("data-variant", "outline")

    expect(
      screen.getByRole("heading", {
        level: 5,
        name: "keyManagement:linkedCleanup.pending",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:linkedCleanup.retryDescription"),
    ).toBeInTheDocument()

    const items = screen.getAllByRole("listitem")
    expect(items).toHaveLength(3)
    expect(items[0]).toHaveTextContent("settings:managedSite.cliProxyApi")
    expect(items[0]).toHaveTextContent("Target")
    expect(items[1]).toHaveTextContent("settings:managedSite.cliProxyApi")
    expect(items[1]).toHaveTextContent("OpenAI Prod Pool")
    expect(items[2]).toHaveTextContent("settings:managedSite.newApi")
    expect(items[2]).toHaveTextContent("Claude Backup")
  })

  it("keeps the full channel name available when a narrow chip truncates it", async () => {
    const name = "OpenAI Production Pool / Asia Pacific / Secondary Route"
    mocks.pending.mockResolvedValue([
      {
        id: "pending",
        siteType: "new-api",
        targets: [{ name, ref: { resourceId: "1" } }],
      },
    ])
    render(<LinkedChannelCleanupPending />)
    expect(await screen.findByText(name)).toHaveAttribute("title", name)
  })

  it("keeps every pending target in normal page flow without clipping the list", async () => {
    mocks.pending.mockResolvedValue([
      {
        id: "many-targets",
        siteType: "gpt-load",
        targets: Array.from({ length: 10 }, (_, index) => ({
          name: `Channel ${index + 1}`,
          ref: { resourceId: `channel-${index + 1}` },
        })),
      },
    ])

    render(<LinkedChannelCleanupPending />)

    const items = await screen.findAllByRole("listitem")
    expect(items).toHaveLength(10)
    const list = items[0]!.closest("ul")
    expect(list).not.toHaveClass("max-h-40")
    expect(list).not.toHaveClass("overflow-y-auto")
  })
})
