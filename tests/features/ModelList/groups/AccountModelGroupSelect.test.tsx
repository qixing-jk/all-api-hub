import userEvent from "@testing-library/user-event"
import { expect, it, vi } from "vitest"

import { AccountModelGroupSelect } from "~/features/ModelList/groups/AccountModelGroupSelect"
import { MODEL_OFFER_SCOPE_KINDS as OFFER_SCOPE } from "~/services/modelPricing/pricingConstants"
import { screen } from "~~/tests/test-utils/render"
import { renderModelList as render } from "~~/tests/test-utils/renderModelList"

vi.mock("react-i18next", async (original) => ({
  ...(await original<typeof import("react-i18next")>()),
  useTranslation: () => ({
    t: (
      key: string,
      params?: { selected: number; total: number; group?: string },
    ) =>
      params?.group ??
      (params ? `${params.selected}/${params.total}` : `modelList:${key}`),
  }),
}))

it.each([
  { excluded: ["c"], expected: "modelList:allAccountGroups (2)", title: "2/2" },
  { excluded: ["a", "b", "c"], expected: "0/0", title: "0/0" },
])(
  "shows the selected count when no single group describes the selection: $expected",
  ({ excluded, expected, title }) => {
    render(
      <AccountModelGroupSelect
        groups={["a", "b", "c"]}
        excludedGroups={excluded}
        groupRatios={{ a: 1, b: 2, c: 3 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole("combobox")).toHaveTextContent(expected)
    expect(screen.getByRole("combobox")).toHaveAttribute("title", title)
  },
)

it.each([
  { groups: ["default"], excludedGroups: [] },
  { groups: ["default", "vip"], excludedGroups: ["vip"] },
])(
  "shows the only eligible group as a non-interactive badge",
  ({ groups, excludedGroups }) => {
    render(
      <AccountModelGroupSelect
        groups={groups}
        excludedGroups={excludedGroups}
        groupRatios={{ default: 1 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument()
    expect(screen.getByText("default (1x)")).toBeVisible()
  },
)

it("truncates a long label when only one account group remains", () => {
  const label =
    "A long default route name that must remain bounded by the model row"
  render(
    <AccountModelGroupSelect
      groups={["default"]}
      excludedGroups={[]}
      groupRatios={{ default: 1 }}
      displayNames={{ default: label }}
      onChange={vi.fn()}
    />,
  )

  expect(screen.getByText(`${label} (1x)`)).toHaveClass("truncate")
})

it("shows how many model groups are included by all groups", () => {
  render(
    <AccountModelGroupSelect
      groups={["a", "b"]}
      excludedGroups={[]}
      groupRatios={{ a: 1, b: 3 }}
      onChange={vi.fn()}
    />,
  )
  expect(screen.getByRole("combobox")).toHaveTextContent(
    "modelList:allAccountGroups (2)",
  )
})

it("keeps repeated aliases distinct from each other and the all-groups option", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  render(
    <AccountModelGroupSelect
      groups={["default", "vip", "third"]}
      excludedGroups={[]}
      groupRatios={{ default: 1, vip: 1 }}
      displayNames={{
        default: "Gold",
        vip: "Gold",
        third: "modelList:allAccountGroups (3)",
      }}
      onChange={onChange}
    />,
  )
  await user.click(screen.getByRole("combobox"))
  expect(
    screen.getByRole("option", {
      name: "third · modelList:allAccountGroups (3)",
    }),
  ).toBeVisible()
  await user.click(screen.getByRole("option", { name: "vip · Gold (1x)" }))
  expect(onChange).toHaveBeenCalledWith({ kind: "group", group: "vip" })
})

it("keeps alias targets identifiable after other groups are excluded", async () => {
  const user = userEvent.setup()
  const props = {
    groups: ["default", "vip"],
    groupRatios: { default: 1, vip: 1 },
    displayNames: { default: "vip", vip: "default" },
    onChange: vi.fn(),
  }
  const view = render(
    <AccountModelGroupSelect {...props} excludedGroups={[]} />,
  )
  await user.click(screen.getByRole("combobox"))
  expect(screen.getByText("vip · default (1x)")).toHaveClass("wrap-anywhere")
  await user.click(screen.getByRole("option", { name: "vip · default (1x)" }))
  expect(props.onChange).toHaveBeenCalledWith({ kind: "group", group: "vip" })
  view.rerender(
    <AccountModelGroupSelect {...props} excludedGroups={["default"]} />,
  )
  expect(screen.getByText("vip · default (1x)")).toBeVisible()
})

it("selects one account group and restores all groups", async () => {
  const user = userEvent.setup()
  const onChange = vi.fn()
  const props = {
    groups: ["a", "b"],
    excludedGroups: [],
    groupRatios: { a: 1, b: 3 },
    onChange,
  }
  const view = render(<AccountModelGroupSelect {...props} />)
  await user.click(screen.getByRole("combobox"))
  await user.click(screen.getByRole("option", { name: "b (3x)" }))
  expect(onChange).toHaveBeenLastCalledWith({ kind: "group", group: "b" })
  view.rerender(<AccountModelGroupSelect {...props} selectedGroup="b" />)
  expect(screen.getByRole("combobox")).toHaveAttribute("title", "1/2")
  await user.click(screen.getByRole("combobox"))
  await user.click(
    screen.getByRole("option", { name: "modelList:allAccountGroups (2)" }),
  )
  expect(onChange).toHaveBeenLastCalledWith({ kind: "group", group: undefined })
})

it("announces all routes before a route is selected", async () => {
  const onChange = vi.fn()
  const user = userEvent.setup()
  render(
    <AccountModelGroupSelect
      groups={["standard", "premium"]}
      excludedGroups={[]}
      groupRatios={{}}
      selectionKind={OFFER_SCOPE.ROUTE}
      onChange={onChange}
    />,
  )
  const picker = screen.getByRole("combobox")
  expect(picker).toHaveAccessibleName("modelList:allAccountGroups")
  await user.click(picker)
  await user.click(screen.getByRole("option", { name: /premium/ }))
  expect(onChange).toHaveBeenCalledWith({ kind: "route", route: "premium" })
})
