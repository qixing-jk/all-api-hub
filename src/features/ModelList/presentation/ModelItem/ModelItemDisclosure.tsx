import { ChevronDown } from "lucide-react"
import {
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useTranslation } from "react-i18next"

import { Button, CardContent } from "~/components/ui"
import { MODEL_LIST_TEST_IDS } from "~/features/ModelList/testIds"
import { cn } from "~/lib/utils"
import type { ProductAnalyticsScopedActionConfig } from "~/services/productAnalytics/actionConfig"
import { revealNavigationTarget } from "~/utils/dom/navigationTarget"

import { LocalModelActions } from "../ModelCardActions"

/** Describe the available quotes or facts in one card-wide disclosure. */
export function ModelItemDisclosure({
  children,
  isExpanded,
  routeCount,
  groupCount,
  bound,
  specs,
  onToggle,
  analyticsAction,
}: {
  children: ReactNode
  isExpanded: boolean
  routeCount: number
  groupCount: number
  bound: boolean
  specs: boolean
  onToggle: () => void
  analyticsAction: ProductAnalyticsScopedActionConfig
}) {
  const { t } = useTranslation("modelList")
  const localActions = useContext(LocalModelActions)
  const panelId = useId()
  const disclosureRef = useRef<HTMLDivElement>(null)
  const [focusDisclosure, setFocusDisclosure] = useState(false)
  useEffect(() => {
    if (focusDisclosure && isExpanded && disclosureRef.current) {
      revealNavigationTarget(disclosureRef.current, {
        block: "nearest",
        focus: true,
      })
      setFocusDisclosure(false)
    }
  }, [focusDisclosure, isExpanded])

  const summaryId = `${panelId}-summary`
  const actionId = `${panelId}-action`
  const summary =
    routeCount > 1
      ? t("disclosure.routes", { count: routeCount })
      : groupCount > 1
        ? t("disclosure.groups", { count: groupCount })
        : bound
          ? t("disclosure.rates")
          : specs
            ? t("disclosure.specs")
            : t("disclosure.details")

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="w-full justify-between gap-3 rounded-none border-t border-border-subtle bg-surface-subtle px-4 py-density-2 text-left text-xs hover:bg-accent focus-visible:ring-inset aria-[expanded=false]:rounded-b-[var(--corner-inner-radius,0.45rem)]"
        aria-labelledby={`${summaryId} ${actionId}`}
        aria-controls={panelId}
        aria-expanded={isExpanded}
        data-testid={MODEL_LIST_TEST_IDS.modelExpandButton}
        onClick={(event) => {
          if (!isExpanded && event.detail === 0) setFocusDisclosure(true)
          onToggle()
        }}
        analyticsAction={localActions ? undefined : analyticsAction}
      >
        <span id={summaryId} className="min-w-0 wrap-break-word">
          {summary}
        </span>
        <span
          id={actionId}
          className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground"
        >
          {isExpanded ? t("disclosure.collapse") : t("disclosure.expand")}
          <ChevronDown
            aria-hidden="true"
            className={cn("size-3.5", isExpanded && "rotate-180")}
          />
        </span>
      </Button>
      <CardContent
        id={panelId}
        ref={disclosureRef}
        role="group"
        aria-labelledby={summaryId}
        tabIndex={-1}
        hidden={!isExpanded}
        className="@container/disclosure"
      >
        {isExpanded && (
          <div className="space-y-density-3 [counter-reset:model-band]">
            {children}
          </div>
        )}
      </CardContent>
    </>
  )
}
