import { arrayMove } from "@dnd-kit/sortable"
import type { TFunction } from "i18next"
import { ArrowDown, ArrowUp } from "lucide-react"
import type { ReactNode } from "react"

import { IconButton, Input } from "~/components/ui"
import { RepeatableInput } from "~/components/ui/RepeatableInput"
import type { ResourceFieldOption } from "~/services/apiAdapters/contracts/resourceNative"

import type { useResourceSelectionFocus } from "./useResourceSelectionFocus"

/** A short list is quicker to scan; search becomes useful beyond five choices. */
const SEARCH_MIN_OPTIONS = 6

/** Edits one category while preserving the positions of every other category. */
export function GroupedResourceSelectionPanel({
  t,
  options,
  disabled,
  query,
  onQueryChange,
  selectedValues,
  onChange,
  focus,
  optionId,
  renderDetails,
}: {
  t: TFunction
  options: readonly ResourceFieldOption[]
  disabled: boolean
  query: string
  onQueryChange: (query: string) => void
  selectedValues: readonly string[]
  onChange: (values: string[]) => void
  focus: Pick<
    ReturnType<typeof useResourceSelectionFocus>,
    "changeMembership" | "registerOptionInput" | "searchInput"
  >
  optionId: (value: string) => string
  renderDetails: (option: ResourceFieldOption) => ReactNode
}) {
  const { changeMembership, registerOptionInput, searchInput } = focus
  const byId = new Map(options.map((option) => [option.value, option]))
  const selected = selectedValues.flatMap((id) => {
    const option = byId.get(id)
    return option ? [{ id, option }] : []
  })
  const selectedSet = new Set(selectedValues)
  const showSearch = options.length >= SEARCH_MIN_OPTIONS
  const showOrdering = selected.length > 1
  const searchTerm = showSearch ? query.trim().toLowerCase() : ""
  const remaining = options.filter(
    (option) =>
      !selectedSet.has(option.value) &&
      [
        option.value,
        option.displayLabel,
        option.secondaryLabel,
        option.description,
      ].some((text) => text?.toLowerCase().includes(searchTerm)),
  )
  const reorder = (next: typeof selected) => {
    if (
      selected.some(
        ({ id, option }, index) => option.disabled && next[index]?.id !== id,
      )
    )
      return
    let index = 0
    onChange(
      selectedValues.map((id) => (byId.has(id) ? next[index++]!.id : id)),
    )
  }
  return (
    <>
      {showSearch && (
        <Input
          ref={searchInput}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          aria-label={t("ui:resourceSelection.search")}
          placeholder={t("ui:resourceSelection.search")}
        />
      )}
      {selected.length > 0 && (
        <RepeatableInput
          className="space-y-0 divide-y divide-border"
          itemClassName="rounded-none border-0 bg-transparent px-0 py-density-3 shadow-none"
          items={selected}
          showRemoveButton={false}
          showDragHandle={showOrdering}
          isDragDisabled={disabled || !showOrdering}
          isItemDragDisabled={({ option }) => Boolean(option.disabled)}
          onChange={reorder}
          renderItem={({ item: { id, option }, index }) => {
            const name = option.displayLabel ?? id
            const move = (offset: -1 | 1) =>
              reorder(arrayMove(selected, index, index + offset))
            return (
              <div className="flex min-w-0 items-center gap-2">
                <input
                  id={optionId(id)}
                  type="checkbox"
                  ref={registerOptionInput(id)}
                  className="size-4 shrink-0 accent-primary"
                  checked
                  disabled={disabled || option.disabled}
                  aria-label={name}
                  onChange={() =>
                    changeMembership(
                      id,
                      selectedValues.filter((value) => value !== id),
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  {renderDetails(option)}
                  {showOrdering && (
                    <span className="mt-1 block text-xs font-medium text-theme-600 dark:text-theme-400">
                      {index === 0
                        ? t("ui:resourceSelection.primary")
                        : t("ui:resourceSelection.fallback", {
                            position: index,
                          })}
                    </span>
                  )}
                </div>
                {showOrdering && (
                  <div className="flex shrink-0 items-center">
                    <IconButton
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={t("common:actions.moveUpItem", {
                        name,
                      })}
                      disabled={
                        disabled ||
                        option.disabled ||
                        index === 0 ||
                        selected[index - 1]?.option.disabled
                      }
                      onClick={() => move(-1)}
                    >
                      <ArrowUp className="size-4" />
                    </IconButton>
                    <IconButton
                      type="button"
                      size="xs"
                      variant="ghost"
                      aria-label={t("common:actions.moveDownItem", {
                        name,
                      })}
                      disabled={
                        disabled ||
                        option.disabled ||
                        index === selected.length - 1 ||
                        selected[index + 1]?.option.disabled
                      }
                      onClick={() => move(1)}
                    >
                      <ArrowDown className="size-4" />
                    </IconButton>
                  </div>
                )}
              </div>
            )
          }}
        />
      )}
      <div className="divide-y divide-border">
        {remaining.map((option) => (
          <div
            key={option.value}
            className="flex items-start gap-3 py-density-3"
          >
            <input
              id={optionId(option.value)}
              type="checkbox"
              ref={registerOptionInput(option.value)}
              className="mt-1 size-4 shrink-0 accent-primary"
              checked={false}
              disabled={disabled || option.disabled || option.selectionDisabled}
              aria-label={option.displayLabel ?? option.value}
              onChange={() =>
                changeMembership(option.value, [
                  ...selectedValues,
                  option.value,
                ])
              }
            />
            {renderDetails(option)}
          </div>
        ))}
      </div>
      {!selected.length && !remaining.length && (
        <p className="text-sm text-muted-foreground">
          {t("ui:multiSelect.noOptions")}
        </p>
      )}
    </>
  )
}
