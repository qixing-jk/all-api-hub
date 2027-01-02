import { CheckCheck, ChevronDown, FlaskConical, ListX } from "lucide-react"
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import { SelectionDock, SelectionDockAction } from "~/components/SelectionDock"
import { Button, Checkbox } from "~/components/ui"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "~/components/ui/popover"

import {
  createModelOfferGroupLabel,
  getModelItemKey,
  getModelListSourceIdentityKey,
  getModelOfferKey,
  type CalculatedModelItem,
} from "../presentation/modelListItems"
import {
  BATCH_VERIFY_SCOPES,
  createBatchVerifyModelItems,
} from "../verification/batchVerification"
import {
  CopyModelNames,
  getModelActionSourceName,
  getModelActionUnavailableReason,
} from "./CopyModelNames"

type Selection = Map<string, CalculatedModelItem>

type GroupOverrides = Readonly<Record<string, string>>

/** Only explicit card overrides (including reset to automatic) move a selection. */
function refreshSelection(
  selection: Selection,
  previous: Selection,
  visible: Selection,
  previousOverrides?: GroupOverrides,
  overrides?: GroupOverrides,
) {
  if (!selection.size || !visible.size) return selection
  const cards = new Map<string, CalculatedModelItem>()
  for (const item of visible.values()) {
    if (item.comparisonGroup === undefined)
      cards.set(getModelItemKey(item), item)
  }
  const next: Selection = new Map()
  for (const [key, item] of selection) {
    // Switching between two already checked offers must retain both. A
    // previously hidden choice cannot follow an unrelated visible card.
    const cardKey = getModelItemKey(item)
    const card =
      previous.has(key) && previousOverrides?.[cardKey] !== overrides?.[cardKey]
        ? cards.get(cardKey)
        : undefined
    const current =
      visible.get(key) ??
      (card && !selection.has(getModelOfferKey(card)) ? card : item)
    next.set(getModelOfferKey(current), current)
  }
  return next
}

const SelectionContext = createContext<{
  selection: Selection | null
  toggle: (item: CalculatedModelItem) => void
  enter: () => void
  openSelectedBatch?: () => void
  selectionReason?: string
  batchOpen: boolean
  minimized: boolean
  minimize: (value: boolean) => void
  count: number
} | null>(null)

/** Restore the mounted dialog without resetting the frozen run. */
export function useModelBatchWindow() {
  return useContext(SelectionContext)
}

/** Mount only for rows in explicit selection mode. */
export function ModelSelectionCheckbox({
  item,
}: {
  item: CalculatedModelItem
}) {
  const state = useModelBatchWindow()
  const { t } = useTranslation("modelList")
  if (!state?.selection || state.batchOpen) return null
  return (
    <label className="flex cursor-pointer items-center gap-2 px-3 py-1 text-xs">
      <Checkbox
        checked={state.selection.has(getModelOfferKey(item))}
        onCheckedChange={() => state.toggle(item)}
      />
      {t("batchVerify.modelSelection.toggle", { model: item.model.model_name })}{" "}
      · {getModelActionSourceName(t, item)}
    </label>
  )
}

/** Retain each checked card's latest quote when filters hide it. */
export function ModelSelection({
  scope,
  groupOverrides,
  models,
  displayedBatchCount,
  supported,
  openBatch,
  batchOpen,
  children,
}: {
  scope?: string
  groupOverrides?: GroupOverrides
  models: CalculatedModelItem[]
  displayedBatchCount: number
  supported: boolean
  openBatch: (items: CalculatedModelItem[]) => void
  batchOpen: boolean
  children: ReactNode
}) {
  const { t } = useTranslation("modelList")
  const [saved, save] = useState<{
    scope?: string
    groupOverrides?: GroupOverrides
    visible: Selection
    items: Selection
  } | null>(null)
  const selection = saved?.items ?? null
  const [listOpen, setListOpen] = useState(false)
  const [minimized, minimize] = useState(false)
  if (!batchOpen && minimized) minimize(false)
  const selecting = selection !== null
  const visible = useMemo(
    () =>
      new Map(
        (selecting ? models : []).map((item) => [getModelOfferKey(item), item]),
      ),
    [selecting, models],
  )
  const setSelection = (items: Selection | null) =>
    save(items ? { scope, groupOverrides, visible, items } : null)
  if (saved && saved.scope !== scope) {
    save(null)
  } else if (
    saved &&
    (saved.visible !== visible || saved.groupOverrides !== groupOverrides)
  ) {
    setSelection(
      refreshSelection(
        saved.items,
        saved.visible,
        visible,
        saved.groupOverrides,
        groupOverrides,
      ),
    )
  }
  const selected = Array.from(selection?.values() ?? [])
  const groupLabel = createModelOfferGroupLabel(selected)
  const outside = selected.filter(
    (item) => !visible.has(getModelOfferKey(item)),
  ).length
  const groups = new Map<string, CalculatedModelItem[]>()
  for (const item of selected) {
    const name = JSON.stringify([
      item.source.kind,
      getModelListSourceIdentityKey(item),
      groupLabel(item),
    ])
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)?.push(item)
  }
  const toggle = (item: CalculatedModelItem) => {
    const next = new Map(selection)
    const id = getModelOfferKey(item)
    if (!next.delete(id)) next.set(id, item)
    setSelection(next)
  }
  const all =
    visible.size > 0 &&
    Array.from(visible.keys()).every((id) => selection?.has(id))
  const eligible = supported
    ? createBatchVerifyModelItems(selected, BATCH_VERIFY_SCOPES.Selection)
        .length
    : 0
  const hint = [
    outside ? t("tools.outside", { value: outside }) : null,
    selected.length && !eligible
      ? getModelActionUnavailableReason(t, selected)
      : eligible < selected.length
        ? t("tools.eligible", { value: eligible })
        : null,
  ]
    .filter(Boolean)
    .join(" · ")
  const label = t("tools.selected", { value: selected.length })
  return (
    <SelectionContext.Provider
      value={{
        selection,
        toggle,
        enter: () => {
          setListOpen(false)
          setSelection(selection ? null : new Map())
        },
        batchOpen,
        minimized,
        minimize,
        count: selection?.size ?? displayedBatchCount,
        selectionReason: !selected.length
          ? t("batchVerify.modelSelection.noneSelected")
          : !eligible
            ? getModelActionUnavailableReason(t, selected)
            : undefined,
        openSelectedBatch: eligible ? () => openBatch(selected) : undefined,
      }}
    >
      {children}
      {selection && !batchOpen && (
        <SelectionDock
          label={label}
          closeLabel={t("common:actions.close")}
          onClose={() => setSelection(null)}
          hint={!listOpen && hint}
          summary={
            <Popover open={listOpen} onOpenChange={setListOpen}>
              <PopoverTrigger asChild>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={label}
                  className="rounded-full"
                >
                  <span className="max-sm:hidden">{label}</span>
                  <span className="sm:hidden">{selected.length}</span>
                  <ChevronDown className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                side="top"
                align="start"
                className="max-h-[50vh] w-80 max-w-[calc(100vw-2rem)] overflow-auto wrap-anywhere"
              >
                <p>{label}</p>
                {hint && (
                  <p className="text-xs text-muted-foreground">{hint}</p>
                )}
                {Array.from(groups, ([name, items]) => (
                  <div key={name}>
                    <strong className="text-xs">
                      {getModelActionSourceName(
                        t,
                        items[0]!,
                        groupLabel(items[0]!),
                      )}
                    </strong>
                    {items.map((item) => (
                      <label
                        className="flex items-center gap-2 py-1 text-sm"
                        key={getModelOfferKey(item)}
                      >
                        <Checkbox
                          checked
                          onCheckedChange={() => toggle(item)}
                        />
                        {item.model.model_name}
                      </label>
                    ))}
                  </div>
                ))}
              </PopoverContent>
            </Popover>
          }
        >
          <SelectionDockAction
            aria-label={all ? t("tools.deselect") : t("tools.visible")}
            disabled={!visible.size}
            onClick={() => {
              const next = new Map(selection)
              for (const [id, item] of visible) {
                if (all) next.delete(id)
                else next.set(id, item)
              }
              setSelection(next)
            }}
          >
            <CheckCheck className="size-4" />
          </SelectionDockAction>
          <SelectionDockAction
            aria-label={t("batchVerify.modelSelection.clearAll")}
            disabled={!selected.length}
            onClick={() => setSelection(new Map())}
          >
            <ListX className="size-4" />
          </SelectionDockAction>
          <CopyModelNames
            models={selected.map((item) => {
              const group = groupLabel(item)
              return group === item.comparisonGroup
                ? item
                : { ...item, comparisonGroup: group }
            })}
            compact
          />
          <SelectionDockAction
            aria-label={t("batchVerify.actions.open")}
            disabled={!eligible}
            onClick={() => openBatch(selected)}
          >
            <FlaskConical className="size-4" />
          </SelectionDockAction>
        </SelectionDock>
      )}
    </SelectionContext.Provider>
  )
}
