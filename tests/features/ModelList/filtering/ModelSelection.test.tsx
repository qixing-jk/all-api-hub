import { act, renderHook } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { expect, it } from "vitest"

import {
  ModelActionHint,
  ModelActions,
} from "~/features/ModelList/filtering/ModelActions"
import {
  ModelSelection,
  ModelSelectionCheckbox,
} from "~/features/ModelList/filtering/ModelSelection"
import {
  getModelItemKey,
  type CalculatedModelItem,
} from "~/features/ModelList/presentation/modelListItems"
import { DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS } from "~/features/ModelList/pricing/priceComparison"
import { calculateModelListPrices } from "~/features/ModelList/pricing/priceEvaluation"
import { useModelListVerificationWorkflow } from "~/features/ModelList/verification/useModelListVerificationWorkflow"
import { createAccountRuntimeKeyModelListSourceIdentity } from "~/services/modelCatalog/sourceIdentity"
import { atIndex } from "~~/tests/test-utils/indexedAccess"
import { buildModelListItemFixture } from "~~/tests/test-utils/modelListSource"
import { render, screen, within } from "~~/tests/test-utils/render"

const account = buildModelListItemFixture("first", { a: 1, b: 2 })

function offers(group?: string, expandGroups = false, rawItems = [account]) {
  return calculateModelListPrices({
    rawItems,
    expandGroups,
    getGroupCandidates: () => (group ? [group] : undefined),
    comparisonCurrency: "USD",
    priceComparisonWeights: DEFAULT_MODEL_PRICE_COMPARISON_WEIGHTS,
  })
}

async function selectModels(initial: CalculatedModelItem[]) {
  const user = userEvent.setup()
  const workflow = renderHook(
    (displayedModels: CalculatedModelItem[]) =>
      useModelListVerificationWorkflow({
        selectedSource: account.source,
        sourceCapabilities: {
          ...account.source.capabilities,
          supportsCurrencyPricing:
            account.source.capabilities.supportsCurrencyPricing,
        },
        displayedModels,
      }),
    { initialProps: initial },
  )
  let overrides: Record<string, string> = {}
  const list = (models: CalculatedModelItem[]) => (
    <ModelSelection
      groupOverrides={overrides}
      models={models}
      displayedBatchCount={workflow.result.current.displayedBatchCount}
      supported
      openBatch={(items) =>
        workflow.result.current.handleOpenBatchVerify(items)
      }
      batchOpen={false}
    >
      <ModelActions models={models} />
      {models.map((item) => (
        <ModelSelectionCheckbox key={getModelItemKey(item)} item={item} />
      ))}
    </ModelSelection>
  )
  const { rerender } = render(list(initial))
  await user.click(
    await screen.findByRole("button", { name: "modelList:tools.select" }),
  )
  const dock = within(
    screen.getByRole("group", { name: "modelList:tools.selected" }),
  )
  const clickAction = (name: string) =>
    user.click(dock.getByRole("button", { name: "modelList:" + name }))
  return {
    workflow,
    user,
    clickAction,
    changeGroup: (models: CalculatedModelItem[], group?: string) => {
      overrides = group ? { [getModelItemKey(atIndex(models, 0))]: group } : {}
      workflow.rerender(models)
      rerender(list(models))
    },
    update: (models: CalculatedModelItem[]) => {
      workflow.rerender(models)
      rerender(list(models))
    },
    batch: async (outside?: number) => {
      await clickAction("batchVerify.actions.open")
      const snapshot = workflow.result.current.batchVerifyContext
      if (outside !== undefined) expect(snapshot?.outside).toBe(outside)
      act(() => workflow.result.current.handleCloseBatchVerification())
      return snapshot?.items
    },
  }
}

it("keeps the latest group for verification and key recovery after search hides a checked card", async () => {
  const { user, update, changeGroup, batch, workflow } =
    await selectModels(offers())
  expect(
    screen.getByRole("button", { name: "modelList:tools.testSelected 0" }),
  ).toBeDisabled()
  await user.click(screen.getByRole("checkbox"))
  changeGroup(offers("b"), "b")
  expect(screen.getByRole("checkbox")).toBeChecked()
  update([])
  expect(screen.getByText("modelList:tools.outside")).toBeVisible()
  expect(
    screen.getByRole("button", { name: "modelList:tools.testSelected 1" }),
  ).toBeEnabled()
  await user.click(
    screen.getByRole("button", { name: "modelList:tools.testSelected 1" }),
  )
  expect(workflow.result.current.batchVerifyContext?.items).toHaveLength(1)
  act(() => workflow.result.current.handleCloseBatchVerification())
  expect(await batch(1)).toMatchObject([
    { enableGroups: ["b"], keyRecovery: { groups: ["b"] } },
  ])
})

it("clears checks without leaving narrow selection mode, and closes from the dock", async () => {
  const user = userEvent.setup()
  const models = offers(undefined, false, [
    account,
    { ...account, model: { ...account.model, model_name: "second" } },
  ])
  render(
    <ModelSelection
      models={models}
      displayedBatchCount={models.length}
      supported
      openBatch={() => {}}
      batchOpen={false}
    >
      <ModelActions models={models} mobile />
      <ModelActionHint models={models} />
      {models.map((item) => (
        <ModelSelectionCheckbox key={getModelItemKey(item)} item={item} />
      ))}
    </ModelSelection>,
  )
  await user.click(
    await screen.findByRole("button", { name: "modelList:tools.select" }),
  )
  expect(
    screen.getByRole("button", { name: "modelList:tools.exit" }),
  ).toHaveTextContent("modelList:tools.shortExit")
  expect(screen.getByRole("status")).toHaveTextContent(
    "modelList:batchVerify.modelSelection.noneSelected",
  )
  const checkboxes = screen.getAllByRole("checkbox")
  for (const checkbox of checkboxes) {
    await user.click(checkbox)
    expect(checkbox).toBeChecked()
  }
  const dock = within(
    screen.getByRole("group", { name: "modelList:tools.selected" }),
  )
  await user.click(
    dock.getByRole("button", {
      name: "modelList:batchVerify.modelSelection.clearAll",
    }),
  )
  for (const checkbox of checkboxes) expect(checkbox).not.toBeChecked()
  expect(
    screen.getByRole("button", { name: "modelList:tools.testSelected 0" }),
  ).toBeDisabled()
  await user.click(dock.getByRole("button", { name: "common:actions.close" }))
  expect(
    screen.queryByRole("group", { name: "modelList:tools.selected" }),
  ).not.toBeInTheDocument()
  expect(
    screen.getByRole("button", { name: "modelList:tools.select" }),
  ).toHaveAttribute("aria-pressed", "false")
})

it("keeps a batch snapshot open when another nonempty action tries to replace it and ignores empty selections", () => {
  const models = offers()
  const { result, rerender } = renderHook(
    (supported: boolean) =>
      useModelListVerificationWorkflow({
        selectedSource: account.source,
        sourceCapabilities: {
          ...account.source.capabilities,
          supportsCurrencyPricing:
            account.source.capabilities.supportsCurrencyPricing,
          supportsBatchCredentialVerification: supported,
        },
        displayedModels: models,
      }),
    { initialProps: false },
  )
  act(() => result.current.handleOpenBatchVerify(models))
  expect(result.current.batchVerifyContext).toBeNull()
  rerender(true)
  act(() => result.current.handleOpenBatchVerify([]))
  expect(result.current.batchVerifyContext).toBeNull()
  act(() => result.current.handleOpenBatchVerify(models))
  const active = result.current.batchVerifyContext
  expect(active?.items).toHaveLength(1)
  const replacement = offers(undefined, false, [
    buildModelListItemFixture("second", { a: 1, b: 2 }),
  ])
  act(() => result.current.handleOpenBatchVerify(replacement))
  expect(result.current.batchVerifyContext).toBe(active)
  act(() => result.current.handleOpenBatchVerify([]))
  expect(result.current.batchVerifyContext).toBe(active)
})

it("keeps a checked offer selected exactly once across expansion, select visible and collapse", async () => {
  const { user, update, clickAction, batch } = await selectModels(offers())
  await user.click(screen.getByRole("checkbox"))
  update(offers(undefined, true))
  expect(screen.getByRole("checkbox", { name: / · a$/ })).toBeChecked()
  expect(screen.getByRole("checkbox", { name: / · b$/ })).not.toBeChecked()
  expect(screen.queryByText("modelList:tools.outside")).not.toBeInTheDocument()
  await clickAction("tools.visible")
  expect(await batch(0)).toMatchObject([
    { comparisonGroup: "a", enableGroups: ["a"] },
    { comparisonGroup: "b", enableGroups: ["b"] },
  ])

  update(offers())
  expect(screen.getByRole("checkbox")).toBeChecked()
  await clickAction("tools.deselect")
  expect(await batch(1)).toMatchObject([
    { comparisonGroup: "b", enableGroups: ["b"] },
  ])
  update(offers(undefined, true))
  expect(screen.getByRole("checkbox", { name: / · a$/ })).not.toBeChecked()
  expect(screen.getByRole("checkbox", { name: / · b$/ })).toBeChecked()
})

it("retains separately checked groups when the folded card switches between them", async () => {
  const { update, clickAction, batch } = await selectModels(
    offers(undefined, true),
  )
  await clickAction("tools.visible")
  update(offers())
  expect(screen.getByRole("checkbox")).toBeChecked()
  update(offers("b"))
  expect(screen.getByRole("checkbox")).toBeChecked()
  expect(await batch(1)).toMatchObject([
    { comparisonGroup: "a", enableGroups: ["a"] },
    { comparisonGroup: "b", enableGroups: ["b"] },
  ])
  await clickAction("tools.deselect")
  expect(await batch()).toMatchObject([{ enableGroups: ["a"] }])
})

it("keeps an unpriced multi-group scope separate and identifiable alongside individual offers", async () => {
  const unpriced = [buildModelListItemFixture("first", {})]
  const folded = offers(undefined, false, unpriced)
  expect(atIndex(folded, 0).activeGroupContext.actionGroups).toEqual(["a", "b"])
  const { update, clickAction, batch } = await selectModels(folded)
  await clickAction("tools.visible")
  update(offers(undefined, true, unpriced))
  expect(screen.getByRole("checkbox", { name: / · a$/ })).not.toBeChecked()
  expect(screen.getByRole("checkbox", { name: / · b$/ })).not.toBeChecked()
  await clickAction("tools.visible")
  await clickAction("tools.selected")
  expect(await screen.findByText(/ · \[a, b\]$/)).toBeVisible()
  expect(await batch(1)).toMatchObject([
    {
      comparisonGroup: "[a, b]",
      enableGroups: ["a", "b"],
      keyRecovery: { groups: ["a", "b"] },
    },
    { comparisonGroup: "a", enableGroups: ["a"] },
    { comparisonGroup: "b", enableGroups: ["b"] },
  ])
  update(folded)
  expect(screen.getByRole("checkbox")).toBeChecked()
  update(offers("a", false, unpriced))
  expect(screen.getByRole("checkbox")).toBeChecked()
  expect(await batch(2)).toMatchObject([
    { comparisonGroup: "[a, b]", enableGroups: ["a", "b"] },
    { comparisonGroup: "a", enableGroups: ["a"] },
    { comparisonGroup: "b", enableGroups: ["b"] },
  ])
  await clickAction("tools.deselect")
  expect(screen.getByRole("checkbox")).not.toBeChecked()
  update(folded)
  expect(screen.getByRole("checkbox")).toBeChecked()
  expect(await batch()).toMatchObject([
    { enableGroups: ["a", "b"] },
    { enableGroups: ["b"] },
  ])
})

it("matches by source binding as well as account, model and group", async () => {
  const sources = ["1", "2"].map((runtimeKeyId) => ({
    ...account,
    sourceIdentity: createAccountRuntimeKeyModelListSourceIdentity({
      accountId: "first",
      runtimeKeyId,
    }),
  }))
  const items = [
    ...sources,
    buildModelListItemFixture("second", { a: 1, b: 2 }),
  ]
  const { update, clickAction, batch } = await selectModels(
    offers(undefined, false, items),
  )
  await clickAction("tools.visible")
  update(offers(undefined, true, items))
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(3)
  await clickAction("tools.visible")
  const selected = await batch()
  expect(selected).toHaveLength(6)
  expect(new Set(selected?.map((row) => row.key)).size).toBe(6)
})

it.each([true, false])(
  "keeps the checked offer across filtering and folding (fold first %s)",
  async (foldFirst) => {
    const { user, update, batch, changeGroup } = await selectModels(
      offers(undefined, true),
    )
    await user.click(screen.getByRole("checkbox", { name: / · a$/ }))
    update(foldFirst ? offers() : offers("b", true))
    update(offers("b"))
    expect(screen.getByRole("checkbox")).not.toBeChecked()
    expect(await batch(1)).toMatchObject([
      { enableGroups: ["a"], keyRecovery: { groups: ["a"] } },
    ])
    update(offers())
    expect(screen.getByRole("checkbox")).toBeChecked()
    changeGroup(offers("b"), "b")
    expect(await batch(0)).toMatchObject([{ enableGroups: ["b"] }])
    changeGroup(offers())
    expect(await batch(0)).toMatchObject([{ enableGroups: ["a"] }])
  },
)

it("keeps a checked range intact when a group filter leaves another multi-group range", async () => {
  const original = atIndex(
    offers(undefined, false, [buildModelListItemFixture("first", {})]),
    0,
  )
  const full = {
    ...original,
    activeGroupContext: {
      ...original.activeGroupContext,
      actionGroups: ["a", "b", "c"],
    },
  }
  const { user, update, batch } = await selectModels([full])
  await user.click(screen.getByRole("checkbox"))
  update([original])
  expect(screen.getByRole("checkbox")).not.toBeChecked()
  await user.click(screen.getByRole("checkbox"))
  expect(await batch(1)).toMatchObject([
    { comparisonGroup: "[a, b, c]", enableGroups: ["a", "b", "c"] },
    { comparisonGroup: "[a, b]", enableGroups: ["a", "b"] },
  ])
})
