import type { TFunction } from "i18next"
import { useId, useState } from "react"

import {
  Badge,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "~/components/ui"
import type { ResourceFieldOption } from "~/services/apiAdapters/contracts/resourceNative"

import { GroupedResourceSelectionPanel } from "./GroupedResourceSelectionPanel"
import { ResourceSelectionOptionDetails } from "./ResourceSelectionOptionDetails"
import { useResourceSelectionFocus } from "./useResourceSelectionFocus"

type ResourceSelectionCategory = {
  id: string
  label: string
  order: number
  options: ResourceFieldOption[]
}

/** Include saved selections that the current catalog no longer lists. */
function groupOptions(
  t: TFunction,
  options: readonly ResourceFieldOption[],
  selectedValues: readonly string[],
) {
  const knownValues = new Set(options.map((option) => option.value))
  const allOptions: ResourceFieldOption[] = [
    ...options,
    ...selectedValues
      .filter((id) => !knownValues.has(id))
      .map((value) => ({ value, displayLabel: value })),
  ]
  const categories = new Map<string, ResourceSelectionCategory>()
  for (const option of allOptions) {
    const id = option.category?.id ?? ""
    const category: ResourceSelectionCategory = categories.get(id) ?? {
      id,
      label: option.category?.label || t("ui:resourceSelection.other"),
      order: option.category?.order ?? 0,
      options: [],
    }
    category.options.push(option)
    categories.set(id, category)
  }
  return [...categories.values()].sort(
    (a, b) =>
      a.order - b.order ||
      a.id.localeCompare(b.id, undefined, { numeric: true }),
  )
}

/** Keep native choice details and category-local priority in one shared control. */
export function GroupedResourceSelection({
  t,
  id,
  label,
  describedBy,
  invalid,
  busy,
  options,
  selectedValues,
  disabled,
  onChange,
}: {
  t: TFunction
  id: string
  label: string
  describedBy?: string
  invalid: boolean
  busy: boolean
  options: readonly ResourceFieldOption[]
  selectedValues: readonly string[]
  disabled: boolean
  onChange: (values: string[]) => void
}) {
  const [requestedCategory, setRequestedCategory] = useState("")
  const [query, setQuery] = useState("")
  const [expandedDescriptions, setExpandedDescriptions] = useState<
    ReadonlySet<string>
  >(new Set())
  const inputIdPrefix = useId()
  const optionId = (value: string) =>
    `${inputIdPrefix}-${encodeURIComponent(value)}`
  const focus = useResourceSelectionFocus(selectedValues, onChange)
  const groups = groupOptions(t, options, selectedValues)
  const selectedSet = new Set(selectedValues)
  const active = groups.some(({ id }) => id === requestedCategory)
    ? requestedCategory
    : groups[0]?.id
  const showTabs = groups.length > 1
  const renderDetails = (option: ResourceFieldOption) => (
    <ResourceSelectionOptionDetails
      t={t}
      option={option}
      inputId={optionId(option.value)}
      expanded={expandedDescriptions.has(option.value)}
      onToggleDescription={() =>
        setExpandedDescriptions((previous) => {
          const next = new Set(previous)
          if (next.has(option.value)) next.delete(option.value)
          else next.add(option.value)
          return next
        })
      }
    />
  )
  const content = (
    <div
      id={id}
      ref={focus.selectionRegion}
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      aria-invalid={invalid}
      aria-busy={busy}
      tabIndex={-1}
      className="min-w-0"
    >
      {groups.length === 0 && (
        <p className="text-sm text-muted-foreground">
          {t("ui:multiSelect.noOptions")}
        </p>
      )}
      {showTabs && (
        <div className="max-w-full overflow-x-auto">
          <TabsList variant="line" aria-label={label} className="min-w-max">
            {groups.map((group) => (
              <TabsTrigger key={group.id} value={group.id} className="gap-2">
                {group.label}
                <Badge variant="secondary" size="sm">
                  {
                    group.options.filter((option) =>
                      selectedSet.has(option.value),
                    ).length
                  }
                </Badge>
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
      )}
      {groups.map((group) => {
        const panel = (
          <GroupedResourceSelectionPanel
            t={t}
            options={group.options}
            disabled={disabled}
            query={query}
            onQueryChange={setQuery}
            selectedValues={selectedValues}
            onChange={onChange}
            focus={focus}
            optionId={optionId}
            renderDetails={renderDetails}
          />
        )
        return showTabs ? (
          <TabsContent
            key={group.id}
            value={group.id}
            className="mt-density-2 space-y-density-2"
          >
            {panel}
          </TabsContent>
        ) : (
          <div key={group.id} className="space-y-density-2">
            {panel}
          </div>
        )
      })}
    </div>
  )
  return showTabs ? (
    <Tabs
      value={active}
      onValueChange={(value) => {
        setRequestedCategory(value)
        setQuery("")
      }}
      className="min-w-0"
    >
      {content}
    </Tabs>
  ) : (
    content
  )
}
