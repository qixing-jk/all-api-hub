import { ChevronDown, ChevronRight } from "lucide-react"
import { useId, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { Badge } from "~/components/ui"
import {
  KEY_RESOURCE_CONTENT_LAYOUTS,
  KeyResourceFactList,
  KeyResourceSecretDisplay,
} from "~/features/KeyManagement/inventory/KeyResourceCard"
import type { KeyResourceCardPresentation } from "~/features/KeyManagement/presentation/keyResourceCard"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"

type QuickKeyResourceCardProps = {
  presentation: KeyResourceCardPresentation
  secret?: ReactNode
  secretControls?: ReactNode
  messageAction?: ReactNode
  isExpanded: boolean
  onExpandedChange: (isExpanded: boolean) => void
  testId?: string
}

const getStatusVariant = (
  status: KeyResourceCardPresentation["status"],
): "success" | "secondary" | "outline" => {
  switch (status) {
    case "active":
      return "success"
    case "inactive":
      return "secondary"
    default:
      return "outline"
  }
}

/**
 * Keeps the quick-list density and disclosure interaction while rendering the
 * normalized facts and capability-governed controls owned by each provider.
 */
export function QuickKeyResourceCard({
  presentation,
  secret,
  secretControls,
  messageAction,
  isExpanded,
  onExpandedChange,
  testId,
}: QuickKeyResourceCardProps) {
  const { t } = useTranslation(["keyManagement", "ui"])
  const detailsPanelId = useId()
  const detailsTriggerId = useId()
  const headerFact = presentation.contextFact
  const expandedSummaryFacts = presentation.summaryFacts.filter(
    (fact) => fact.id !== headerFact?.id,
  )
  const summaryFactIds = new Set(
    presentation.summaryFacts.map((fact) => fact.id),
  )
  const expandedDetailFacts = presentation.detailFacts.filter(
    (fact) => !summaryFactIds.has(fact.id),
  )

  return (
    <div
      className="min-w-0 py-density-2 first:pt-0 last:pb-0"
      data-testid={testId}
    >
      <div className="flex min-w-0 items-center gap-x-2">
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${presentation.status === "active" ? "bg-success-indicator" : "bg-muted-foreground/50"}`}
          aria-hidden="true"
        />
        <button
          id={detailsTriggerId}
          type="button"
          className="flex min-w-0 flex-1 items-center gap-x-2 rounded-sm text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          aria-label={t("actions.detailsFor", { name: presentation.title })}
          aria-controls={detailsPanelId}
          aria-expanded={isExpanded}
          onClick={() => onExpandedChange(!isExpanded)}
        >
          <span className="min-w-0 truncate text-sm font-medium text-foreground">
            {presentation.title}
          </span>
          {headerFact ? (
            <Badge
              variant="outline"
              size="sm"
              className="max-w-[35%] shrink-0 truncate"
              title={`${headerFact.label}: ${headerFact.value}`}
            >
              {headerFact.value}
            </Badge>
          ) : null}
        </button>
        <Badge
          variant={getStatusVariant(presentation.status)}
          size="sm"
          className={
            presentation.status === "active"
              ? "shrink-0"
              : "shrink-0 opacity-70"
          }
        >
          {presentation.statusLabel}
        </Badge>
        <button
          type="button"
          className="shrink-0 rounded-sm p-1 text-muted-foreground hover:bg-surface-subtle focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none dark:hover:bg-secondary"
          aria-label={
            isExpanded ? t("ui:dialog.collapse") : t("ui:dialog.expand")
          }
          aria-controls={detailsPanelId}
          aria-expanded={isExpanded}
          onClick={() => onExpandedChange(!isExpanded)}
        >
          {isExpanded ? (
            <ChevronDown aria-hidden="true" className="h-4 w-4" />
          ) : (
            <ChevronRight aria-hidden="true" className="h-4 w-4" />
          )}
        </button>
      </div>
      <div className="mt-density-1 ml-4">
        <KeyResourceSecretDisplay
          secret={secret}
          controls={secretControls}
          // Creation-only guidance is shown once in the dialog overview.
          message={
            presentation.secretAvailability ===
              INVENTORY_SECRET_AVAILABILITIES.WebsiteVerification ||
            presentation.secretAvailability ===
              INVENTORY_SECRET_AVAILABILITIES.Unavailable
              ? presentation.secretAvailabilityMessage
              : undefined
          }
          messageAction={messageAction}
          layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
        />
      </div>

      {isExpanded ? (
        <div
          id={detailsPanelId}
          role="region"
          aria-labelledby={detailsTriggerId}
          className="mt-density-2 ml-4 border-l-2 border-border-subtle py-density-1 pl-density-3 dark:border-border-strong"
        >
          {expandedSummaryFacts.length > 0 ? (
            <KeyResourceFactList
              facts={expandedSummaryFacts}
              layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
            />
          ) : null}
          {expandedDetailFacts.length > 0 ? (
            <div className="border-t border-border pt-density-3 dark:border-border-strong">
              <KeyResourceFactList
                facts={expandedDetailFacts}
                layout={KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
