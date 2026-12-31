import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  LinkedChannelCleanupOption,
  LinkedChannelCleanupPending,
} from "~/features/KeyManagement/managedSite/LinkedChannelCleanup"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

const mocks = vi.hoisted(() => ({
  config: vi.fn(),
  pending: vi.fn(),
  run: vi.fn(),
  watch: vi.fn(),
  unwatch: vi.fn(),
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
  getPendingLinkedChannelCleanupTasks: mocks.pending,
  runLinkedChannelCleanup: mocks.run,
}))

beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset())
  mocks.config.mockResolvedValue({})
  mocks.pending.mockResolvedValue([])
})

describe("linked cleanup controls", () => {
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

  it("hides active retries and restores only unfinished work after an error", async () => {
    const task = {
      id: "pending",
      siteType: "new-api",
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
    const { unmount } = render(<LinkedChannelCleanupPending />)
    const button = await screen.findByRole("button")
    expect(screen.getByText(/Pending channel/)).toBeInTheDocument()
    await userEvent.setup().click(button)
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
    await act(async () => reject(new Error("offline")))
    await screen.findByRole("button")
    expect(mocks.run).toHaveBeenCalledWith(task)
    mocks.run.mockResolvedValue(undefined)
    mocks.pending.mockResolvedValue([])
    await userEvent.setup().click(screen.getByRole("button"))
    await waitFor(() =>
      expect(screen.queryByText(/Pending channel/)).not.toBeInTheDocument(),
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

    // Title and description remain visible in the Notice hierarchy.
    expect(
      screen.getByRole("heading", {
        level: 5,
        name: "keyManagement:linkedCleanup.pending",
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:linkedCleanup.retryDescription"),
    ).toBeInTheDocument()

    // Managed site labels resolve via settings:managedSite.* rather than raw slugs.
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
