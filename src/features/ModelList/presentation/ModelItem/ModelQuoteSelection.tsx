import type { ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Button } from "~/components/ui"
import { cn } from "~/lib/utils"

import type { compareRoutes } from "./modelRouteComparison"

/** Keep quick selection local, including when group access is unconfirmed. */
export function ModelGroupChips({
  chips,
  optimalGroup,
  candidateOnly,
  truncated,
  onSelect,
  more,
}: {
  optimalGroup?: { label: string; title: string }
  chips: ReturnType<typeof compareRoutes>
  candidateOnly: boolean
  truncated: boolean
  onSelect: (id: string) => void
  more: ReactNode
}) {
  const { t } = useTranslation("modelList")
  const label = candidateOnly
    ? t("candidateGroups")
    : t("modelGroupQuickSelect")
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center gap-1.5"
    >
      <span className="text-muted-foreground">{label}</span>
      {chips.map(({ scope, row, selected, lowest, status, text, title }) => {
        const optimal = selected && optimalGroup
        return (
          <Button
            key={scope.id}
            type="button"
            variant="ghost"
            size="xs"
            aria-pressed={selected}
            title={optimal ? optimal.title : title}
            className="min-w-0 flex-wrap gap-x-1.5 rounded-full bg-muted px-2.5 py-1 wrap-anywhere whitespace-normal aria-pressed:bg-primary-soft aria-pressed:text-link aria-pressed:ring-1 aria-pressed:ring-primary/30 aria-pressed:ring-inset"
            onClick={() => {
              if (!selected) onSelect(scope.id)
            }}
          >
            <span>
              {optimal ? optimal.label : scope.label}
              {!optimal &&
                row.offer.multiplier !== undefined &&
                ` (${row.offer.multiplier}×)`}
            </span>
            {lowest && !truncated && (
              <span className="text-success-text">
                {t("groupQuotes.lowest")}
              </span>
            )}
            {selected && status}
            <span className="tabular-nums">{text}</span>
          </Button>
        )
      })}
      {more}
    </div>
  )
}

/** Show lock state and restore the automatic choice without closing the card. */
export function ModelQuoteSelection({
  label,
  candidateOnly,
  onReset,
}: {
  label: string
  candidateOnly: boolean
  onReset?: () => void
}) {
  const { t } = useTranslation("modelList")
  return (
    <div
      className={cn(
        "inline-flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1",
        onReset &&
          "rounded-xl border border-warning-border bg-warning-soft py-0.5 ps-2 pe-1 text-warning-text",
      )}
    >
      {candidateOnly && (
        <span className="rounded-full border border-dashed border-warning-border px-2 py-0.5 text-warning-text">
          {t("groupQuotes.candidate")}
        </span>
      )}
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
