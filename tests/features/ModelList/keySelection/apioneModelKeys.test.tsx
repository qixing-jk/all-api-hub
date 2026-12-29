import userEvent from "@testing-library/user-event"
import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import ModelKeyDialog from "~/features/ModelList/keySelection"
import * as catalog from "~/services/apiService/apione/catalog"
import * as personal from "~/services/apiService/apione/personal"
import { AuthTypeEnum } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"
import { buildDisplaySiteData } from "~~/tests/test-utils/factories"
import { act, render, screen, waitFor } from "~~/tests/test-utils/render"

afterEach(() => {
  vi.restoreAllMocks()
})

function openDialog(
  groups = ["3"],
  items = [
    { id: 3, name: "Full" },
    { id: 4, name: "Standard" },
  ],
  beforeGroupRead?: () => Promise<void>,
) {
  const user = userEvent.setup()
  const write = vi.fn((body) => ({
    apiKey: {
      ...body,
      id: 42,
      enabled: true,
      prefix: "test",
      last4: "abcd",
      createdAt: "2026-12-21T00:00:00Z",
    },
    secret: "test_hidden_abcd",
  }))
  vi.spyOn(personal, "personalRequest").mockImplementation(
    async (_request, operation) => {
      if (operation.method) return write(operation.body)
      if (operation.path === "/pricing-groups") {
        await beforeGroupRead?.()
        return {
          items,
          apiDefaultId: 4,
          keyDefaultId: 3,
        }
      }
      return { items: [] }
    },
  )
  vi.spyOn(catalog, "fetchSquare").mockResolvedValue(
    catalog.parseSquare({
      items: [{ id: "deepseek-v4-flash" }, { id: "other" }],
    }),
  )
  render(
    <ModelKeyDialog
      isOpen
      onClose={vi.fn()}
      account={buildDisplaySiteData({
        siteType: SITE_TYPES.APIONE,
        baseUrl: "https://apione.ai",
        authType: AuthTypeEnum.Cookie,
      })}
      modelId="deepseek-v4-flash"
      compatibleGroups={groups}
      groupDisplayNames={{ "3": "Full", "4": "Standard" }}
    />,
  )
  return { user, write }
}

it.each([
  { phase: "loading", ready: false },
  { phase: "ready", ready: true },
])(
  "keeps a single editor when cancelling the $phase APIONE fallback",
  async ({ ready }) => {
    const quick = createDeferred<void>()
    const editor = createDeferred<void>()
    const read = vi
      .fn(() => Promise.resolve())
      .mockReturnValueOnce(quick.promise)
      .mockReturnValueOnce(editor.promise)
    const { user, write } = openDialog(["3"], undefined, read)
    const custom = await screen.findByRole("button", {
      name: "modelList:keyDialog.createCustomKey",
    })
    await user.click(screen.getByText("modelList:keyDialog.createKey"))
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1))
    expect(custom).toBeDisabled()
    await user.click(custom)
    expect(read).toHaveBeenCalledTimes(1)
    quick.resolve()
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    const group = { name: /keyManagement:dialog.groupLabel/ }
    if (ready) {
      editor.resolve()
      await screen.findByRole("combobox", group)
    }
    await user.click(
      await screen.findByRole("button", { name: "common:actions.cancel" }),
    )
    await waitFor(() => expect(custom).toBeEnabled())
    if (!ready) await act(async () => editor.resolve())
    expect(
      screen.queryByRole("button", { name: "common:actions.cancel" }),
    ).toBeNull()
    await user.click(custom)
    expect(await screen.findByRole("combobox", group)).toHaveTextContent(
      "Standard",
    )
    expect(read).toHaveBeenCalledTimes(3)
    expect(write).not.toHaveBeenCalled()
  },
)

it("restores custom creation after the APIONE default lookup fails", async () => {
  const read = vi
    .fn(() => Promise.resolve())
    .mockRejectedValueOnce(new Error("Offline"))
  const { user, write } = openDialog(["3"], undefined, read)
  await user.click(await screen.findByText("modelList:keyDialog.createKey"))
  await screen.findByText("modelList:keyDialog.createErrorTitle")
  await user.click(screen.getByText("modelList:keyDialog.createCustomKey"))
  expect(
    await screen.findByText("modelList:keyDialog.groupMismatch"),
  ).toBeVisible()
  expect(write).not.toHaveBeenCalled()
})

it("asks for input before quick creation when the API default misses the APIONE row", async () => {
  const { user, write } = openDialog()
  await user.click(await screen.findByText("modelList:keyDialog.createKey"))
  const group = await screen.findByRole("combobox", {
    name: /keyManagement:dialog.groupLabel/,
  })
  expect(group).toHaveTextContent("Standard")
  expect(write).not.toHaveBeenCalled()
  await user.click(group)
  await user.click(await screen.findByRole("option", { name: "Full" }))
  await user.click(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  )
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({
        pricingGroupId: 3,
        inactiveExpirySeconds: 864000,
      }),
    ),
  )
  expect(write).toHaveBeenCalledTimes(1)
})

it("updates APIONE group guidance without changing the chosen group or blocking a deliberate save", async () => {
  const { user, write } = openDialog()
  await user.click(
    await screen.findByText("modelList:keyDialog.createCustomKey"),
  )
  const group = await screen.findByRole("combobox", {
    name: /keyManagement:dialog.groupLabel/,
  })
  expect(group).toHaveTextContent("Standard")
  const warning = "modelList:keyDialog.groupMismatch"
  expect(screen.getByRole("alert")).toHaveTextContent(warning)
  expect(screen.getByRole("alert")).toHaveClass("bg-warning-soft")
  await user.click(group)
  await user.click(await screen.findByRole("option", { name: "Full" }))
  const match = screen
    .getByText("modelList:keyDialog.groupMatch")
    .closest('[role="status"]')
  expect(match).toHaveAttribute("aria-live", "polite")
  expect(screen.queryByRole("alert")).not.toBeInTheDocument()
  expect(screen.queryByText(warning)).toBeNull()
  await user.click(group)
  await user.click(await screen.findByRole("option", { name: "Standard" }))
  expect(screen.getByRole("alert")).toHaveTextContent(warning)
  expect(screen.getByRole("alert")).toHaveClass("bg-warning-soft")
  expect(write).not.toHaveBeenCalled()
  await user.click(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  )
  await waitFor(() =>
    expect(write).toHaveBeenCalledWith(
      expect.objectContaining({ pricingGroupId: 4 }),
    ),
  )
})

it("shows the row's groups and recovery path in place of a synthetic default", async () => {
  openDialog()
  const candidates = await screen.findByRole("definition")
  expect(candidates).toHaveTextContent("Full (3)")
  expect(screen.getByRole("term")).toHaveTextContent(
    "modelList:candidateGroups",
  )
  expect(screen.getByText("modelList:keyDialog.groupRecovery")).toBeVisible()
  expect(screen.queryByText("default")).toBeNull()
})

it.each([
  { scope: "a matching default", groups: ["3", "4"] },
  { scope: "no known candidate groups", groups: [] },
])(
  "keeps quick creation for $scope without changing group or model access",
  async ({ groups }) => {
    const { user, write } = openDialog(groups)
    await user.click(await screen.findByText("modelList:keyDialog.createKey"))
    await waitFor(() =>
      expect(write).toHaveBeenCalledWith(
        expect.objectContaining({
          pricingGroupId: 4,
          modelAccessMode: "all",
          allowedModels: [],
        }),
      ),
    )
    expect(write).toHaveBeenCalledTimes(1)
  },
)

it("distinguishes a row with no matching personal group", async () => {
  const { user, write } = openDialog(["5"])
  await user.click(await screen.findByText("modelList:keyDialog.createKey"))
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "modelList:keyDialog.groupUnavailable",
  )
  expect(screen.getByRole("alert")).toHaveClass("bg-warning-soft")
  expect(write).not.toHaveBeenCalled()
})

it("offers a manual APIONE override without preselecting the only mismatched group", async () => {
  const { user, write } = openDialog(["3"], [{ id: 5, name: "Other" }])
  await user.click(await screen.findByText("modelList:keyDialog.createKey"))
  const group = await screen.findByRole("combobox", {
    name: /keyManagement:dialog.groupLabel/,
  })
  const submit = screen.getByTestId(
    KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton,
  )
  const warning = "modelList:keyDialog.groupUnavailable"
  expect(screen.getByRole("alert")).toHaveTextContent(warning)
  expect(group).toHaveTextContent("modelList:keyDialog.createGroupPlaceholder")
  expect(submit).toBeDisabled()
  await user.click(group)
  await user.click(await screen.findByRole("option", { name: "Other" }))
  expect(screen.getByRole("alert")).toHaveTextContent(warning)
  expect(write).not.toHaveBeenCalled()
  await user.click(submit)
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  expect(write).toHaveBeenCalledWith(
    expect.objectContaining({ pricingGroupId: 5 }),
  )
})

it("shows no APIONE options when the personal directory is empty", async () => {
  const { user, write } = openDialog(["3"], [])
  await user.click(
    await screen.findByText("modelList:keyDialog.createCustomKey"),
  )
  expect(
    await screen.findByRole("combobox", {
      name: /keyManagement:dialog.groupLabel/,
    }),
  ).toHaveTextContent("ui:multiSelect.noOptions")
  expect(
    screen.getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeEditorSubmitButton),
  ).toBeDisabled()
  expect(write).not.toHaveBeenCalled()
})

it("warns when a matching group's model allowlist excludes this model", async () => {
  const { user } = openDialog(["4"])
  await user.click(
    await screen.findByText("modelList:keyDialog.createCustomKey"),
  )
  expect(
    await screen.findByText("modelList:keyDialog.groupMatch"),
  ).toBeVisible()
  await user.click(
    screen.getByPlaceholderText("keyManagement:dialog.selectModels"),
  )
  await user.click(await screen.findByRole("option", { name: "other" }))
  await user.keyboard("{Escape}")
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "modelList:keyDialog.modelExcluded",
  )
  expect(screen.getByRole("alert")).toHaveClass("bg-warning-soft")
})
