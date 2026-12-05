import { ChevronDown } from "lucide-react"
import { Fragment, type ComponentType } from "react"

import { Button } from "~/components/ui"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"

type ActionIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>

export interface MenuAction {
  id: string
  label: string
  icon: ActionIcon
  disabled?: boolean
  count?: string
  onSelect: () => void
}

export interface ActionMenuGroup {
  id: string
  label?: string
  actions: readonly MenuAction[]
}

/** Counts visible actions, keeping temporarily disabled actions in their usual place. */
export function ActionMenu({
  label,
  icon: Icon,
  groups,
  side = "bottom",
  description,
  showChevron = false,
}: {
  label: string
  icon: ActionIcon
  groups: readonly ActionMenuGroup[]
  side?: "top" | "right" | "bottom" | "left"
  description?: string
  showChevron?: boolean
}) {
  const visibleGroups = groups.filter((group) => group.actions.length > 0)
  const actions = visibleGroups.flatMap((group) => group.actions)
  const [single] = actions
  if (!single) return null
  if (actions.length === 1) {
    const SingleIcon = single.icon
    return (
      <Button
        size="sm"
        variant="outline"
        disabled={single.disabled}
        onClick={single.onSelect}
        leftIcon={<SingleIcon className="h-4 w-4" aria-hidden />}
      >
        {single.label}
      </Button>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="outline"
          className={showChevron ? "gap-0 p-0" : undefined}
          disabled={actions.every((action) => action.disabled)}
          leftIcon={
            showChevron ? undefined : <Icon className="h-4 w-4" aria-hidden />
          }
        >
          {showChevron ? (
            <>
              <span className="flex min-w-0 items-center gap-1.5 px-3 py-density-1">
                <Icon className="size-4" aria-hidden />
                {label}
              </span>
              <span className="flex items-center self-stretch border-l px-2">
                <ChevronDown className="size-4" aria-hidden />
              </span>
            </>
          ) : (
            label
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side={side}>
        {visibleGroups.map((group, index) => (
          <Fragment key={group.id}>
            {index > 0 ? <DropdownMenuSeparator /> : null}
            {group.label ? (
              <DropdownMenuLabel className="max-w-64 text-xs font-normal whitespace-normal text-muted-foreground">
                {group.label}
              </DropdownMenuLabel>
            ) : null}
            {group.actions.map((action) => {
              const ActionIcon = action.icon
              return (
                <DropdownMenuItem
                  key={action.id}
                  disabled={action.disabled}
                  onSelect={action.onSelect}
                >
                  <ActionIcon className="h-4 w-4" aria-hidden />
                  <span className="min-w-0 flex-1">{action.label}</span>
                  {action.count ? (
                    <span className="ml-3 shrink-0 text-xs text-muted-foreground">
                      {action.count}
                    </span>
                  ) : null}
                </DropdownMenuItem>
              )
            })}
          </Fragment>
        ))}
        {description ? (
          <>
            <DropdownMenuSeparator />
            <p className="max-w-64 px-2 py-1 text-xs leading-relaxed text-muted-foreground">
              {description}
            </p>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
