import { VirtuosoMockContext } from "react-virtuoso"
import { describe, expect, it, vi } from "vitest"

import { KeyAccountGroups } from "~/features/KeyManagement/inventory/KeyAccountGroups"
import { fireEvent, render, screen } from "~~/tests/test-utils/render"

const isolated = {
  withUserPreferencesProvider: false,
  withThemeProvider: false,
}

describe("KeyAccountGroups", () => {
  it.each([
    { collapsed: "hidden", mounted: 3 },
    { collapsed: "account-1", mounted: 9 },
  ])(
    "estimates visible groups with $collapsed collapsed",
    async ({ collapsed, mounted }) => {
      const groups = Array.from({ length: 100 }, (_, index) => ({
        account: { id: `account-${index}` },
      }))
      const offset = vi
        .spyOn(HTMLElement.prototype, "offsetParent", "get")
        .mockReturnValue(document.body)
      vi.stubGlobal("innerHeight", 300)
      try {
        render(
          <KeyAccountGroups
            groups={groups}
            collapsedAccountIds={new Set([collapsed])}
            hasNavigationTarget={false}
            renderGroup={({ account }) => <button>{account.id}</button>}
          />,
          isolated,
        )
        fireEvent.resize(window)
        expect(await screen.findAllByRole("button")).toHaveLength(mounted)
      } finally {
        offset.mockRestore()
        vi.unstubAllGlobals()
      }
    },
  )

  it("mounts a bounded viewport for a large inventory and updates visible data", async () => {
    const groups = Array.from({ length: 100 }, (_, index) => ({
      account: { id: `account-${index}` },
    }))
    const view = (items: typeof groups) => (
      <VirtuosoMockContext.Provider
        value={{ viewportHeight: 300, itemHeight: 64 }}
      >
        <KeyAccountGroups
          groups={items}
          collapsedAccountIds={new Set(items.map(({ account }) => account.id))}
          hasNavigationTarget={false}
          renderGroup={({ account }) => <button>{account.id}</button>}
        />
      </VirtuosoMockContext.Provider>
    )
    const { rerender } = render(view(groups), isolated)
    expect(
      await screen.findByRole("button", { name: "account-0" }),
    ).toBeVisible()
    expect(screen.getAllByRole("button").length).toBeLessThan(20)
    expect(screen.queryByRole("button", { name: "account-99" })).toBeNull()
    rerender(view(groups.slice(1)))
    expect(
      await screen.findByRole("button", { name: "account-1" }),
    ).toBeVisible()
    expect(screen.queryByRole("button", { name: "account-0" })).toBeNull()
  })

  it.each([
    { count: 20, hasNavigationTarget: false },
    { count: 100, hasNavigationTarget: true },
  ])(
    "keeps every row reachable for $count accounts with navigation target $hasNavigationTarget",
    ({ count, hasNavigationTarget }) => {
      const groups = Array.from({ length: count }, (_, index) => ({
        account: { id: `account-${index}` },
      }))
      render(
        <KeyAccountGroups
          groups={groups}
          collapsedAccountIds={new Set()}
          hasNavigationTarget={hasNavigationTarget}
          renderGroup={({ account }) => <button>{account.id}</button>}
        />,
        isolated,
      )
      expect(screen.getAllByRole("button")).toHaveLength(count)
      expect(
        screen.getByRole("button", {
          name: `account-${count - 1}`,
        }),
      ).toBeVisible()
    },
  )
})
