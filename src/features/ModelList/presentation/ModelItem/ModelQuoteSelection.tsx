import { ChevronUp, Pin, Plus } from "lucide-react"
import { useId, useLayoutEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { Badge, Button } from "~/components/ui"
import {
  formatGroupLabel,
  optimalGroupTitle,
} from "~/features/ModelList/groups/groupLabels"
import { cn } from "~/lib/utils"

import {
  DIRECTORY_ESCAPE,
  QUICK_SWITCH_LIMIT,
  quickSwitchPreview,
  searchDirectory,
} from "./modelDirectory"
import { CopyQuoteId, QuoteSearchInput } from "./ModelQuoteControls"
import type { compareRoutes } from "./modelRouteComparison"

export type OptimalGroup = {
  ratio: number | undefined
  allAccounts: boolean
  lowest: boolean
}

/** Keep quick selection local, including when group access is unconfirmed. */
export function ModelGroupChips({
  chips,
  total,
  expanded,
  onExpandedChange,
  optimalGroup,
  candidateOnly,
  onSelect,
}: {
  optimalGroup?: OptimalGroup
  total: number
  expanded: boolean
  onExpandedChange: (open: boolean) => void
  chips: ReturnType<typeof compareRoutes>
  candidateOnly: boolean
  onSelect: (id: string) => void
}) {
  const { t } = useTranslation("modelList")
  const large = total > QUICK_SWITCH_LIMIT
  const open = large && expanded
  const [query, setQuery] = useState("")
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const clear = useRef<HTMLButtonElement>(null)
  const selectedChip = chips.find((chip) => chip.selected)
  const current = selectedChip?.scope
  const results = open
    ? searchDirectory(chips, query)
    : quickSwitchPreview(chips, selectedChip)
  const restore = useRef(false)
  useLayoutEffect(() => {
    if (open) input.current?.focus({ preventScroll: true })
    else if (restore.current) {
      trigger.current?.focus()
      restore.current = false
    }
  }, [open])
  /** Restore focus to the shortcut after the search field unmounts. */
  function collapse() {
    restore.current = true
    setQuery("")
    onExpandedChange(false)
  }
  const groupLabel = candidateOnly
    ? t("candidateGroups")
    : t("modelGroupQuickSelect")
  return (
    <div
      role="group"
      aria-label={groupLabel}
      id={id}
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1.5",
        large && "w-full",
      )}
      onKeyDown={(event) => {
        if (
          !open ||
          event.key !== DIRECTORY_ESCAPE ||
          event.defaultPrevented ||
          event.nativeEvent.isComposing
        )
          return
        event.preventDefault()
        event.stopPropagation()
        if (!query) return collapse()
        // The empty-state action disappears when the query is cleared.
        if (event.target === clear.current) input.current?.focus()
        setQuery("")
      }}
    >
      {open && (
        <div className="flex w-full items-center gap-2">
          <QuoteSearchInput ref={input} value={query} onChange={setQuery} />
          <span role="status" className="text-muted-foreground tabular-nums">
            {results.length} / {chips.length}
          </span>
          <Button
            type="button"
            variant="link"
            size="xs"
            aria-expanded
            aria-controls={id}
            onClick={collapse}
          >
            {t("disclosure.collapse")} <ChevronUp aria-hidden />
          </Button>
        </div>
      )}
      <span className="text-muted-foreground">{groupLabel}</span>
      {results.map(
        ({
          scope,
          row,
          selected,
          lowest,
          completeRatesOnly,
          status,
          text,
          title,
        }) => {
          const optimal = selected ? optimalGroup : undefined
          // Keep the disambiguated name. Large lists render the multiplier separately.
          const withRatio =
            optimal?.ratio === undefined
              ? scope.label
              : formatGroupLabel(scope.label, optimal.ratio)
          const label = optimal
            ? t("optimalGroup", { group: large ? scope.label : withRatio })
            : scope.label
          return (
            <Button
              key={scope.id}
              type="button"
              variant="ghost"
              size="xs"
              aria-pressed={selected}
              title={
                optimal
                  ? optimalGroupTitle(
                      t,
                      withRatio,
                      optimal.allAccounts,
                      optimal.lowest,
                    )
                  : title
              }
              className="min-w-0 flex-wrap gap-x-1.5 rounded-full bg-muted px-2.5 py-1 wrap-anywhere whitespace-normal aria-pressed:bg-primary-soft aria-pressed:text-link aria-pressed:ring-1 aria-pressed:ring-primary/30 aria-pressed:ring-inset"
              onClick={() => {
                if (!selected) onSelect(scope.id)
              }}
            >
              <span>
                {label}
                {(!optimal || large) &&
                  row.offer.multiplier !== undefined &&
                  ` (${row.offer.multiplier}×)`}
              </span>
              {lowest && (!large || (open && chips.length === total)) && (
                <span className="text-success-text">
                  {t(
                    large && completeRatesOnly
                      ? "groupQuotes.lowestComplete"
                      : "groupQuotes.lowest",
                  )}
                </span>
              )}
              {selected && status}
              <span
                className={cn(
                  "tabular-nums",
                  large && text === t("groupQuotes.samePrice") && "sr-only",
                )}
              >
                {text}
              </span>
            </Button>
          )
        },
      )}
      {large && !open && (
        <Button
          type="button"
          ref={trigger}
          aria-expanded={false}
          aria-controls={id}
          size="xs"
          variant="ghost"
          className="rounded-full bg-primary-soft px-2.5 text-link"
          onClick={() => onExpandedChange(true)}
        >
          <Plus aria-hidden />
          {t("directory.expand")} ({total})
        </Button>
      )}
      {!results.length && (
        <>
          <span className="text-muted-foreground">
            {t("ui:searchableSelect.empty")}
          </span>
          <Button
            type="button"
            ref={clear}
            variant="link"
            size="xs"
            onClick={() => {
              setQuery("")
              input.current?.focus()
            }}
          >
            {t("common:actions.clear")}
          </Button>
        </>
      )}
      {current && current.id !== current.label && (
        <div className="flex w-full items-center gap-1 text-muted-foreground">
          <span className="shrink-0">{t("directory.originalId")}</span>
          <span className="font-mono wrap-anywhere">{current.id}</span>
          <CopyQuoteId id={current.id} />
        </div>
      )}
    </div>
  )
}

/** A manual route stays editable and is independent of the price delta. */
export function RoutePin({ label }: { label?: string }) {
  const { t } = useTranslation("modelList")
  return (
    <Badge
      variant="secondary"
      size="sm"
      className="max-w-full self-start wrap-anywhere"
    >
      <Pin aria-hidden="true" />
      <span>
        {t("groupQuotes.routePinned")}
        {label && " · " + label}
      </span>
    </Badge>
  )
}

/** Show lock state and restore the automatic choice without closing the card. */
export function ModelQuoteSelection({
  label,
  candidateOnly,
  onReset,
  pinnedRoute,
}: {
  label: string
  candidateOnly: boolean
  onReset?: () => void
  pinnedRoute?: boolean
}) {
  const { t } = useTranslation("modelList")
  return (
    <div
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1",
        onReset &&
          !pinnedRoute &&
          "rounded-xl border border-warning-border bg-warning-soft py-0.5 ps-2 pe-1 text-warning-text",
      )}
    >
      {candidateOnly && (
        <span className="rounded-full border border-dashed border-warning-border px-2 py-0.5 text-warning-text">
          {t("groupQuotes.candidate")}
        </span>
      )}
      {pinnedRoute ? (
        <RoutePin label={label} />
      ) : (
        <span
          className={cn(
            "wrap-anywhere",
            !onReset && "rounded-full px-2 py-0.5",
            !onReset &&
              (candidateOnly
                ? "bg-warning-soft text-warning-text"
                : "bg-success-soft text-success-text"),
          )}
        >
          {t(onReset ? "groupQuotes.lockedRoute" : "groupQuotes.autoRoute", {
            group: label,
          })}
        </span>
      )}
      {onReset && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="min-h-0 rounded-full bg-card text-link shadow-xs hover:bg-primary-soft"
          onClick={onReset}
        >
          {t("groupQuotes.restoreAuto")}
        </Button>
      )}
    </div>
  )
}
