import { Info } from "lucide-react"
import { useId, useLayoutEffect, useRef, type ReactNode } from "react"
import { useTranslation } from "react-i18next"

import { DateTime } from "~/components/DateTime"
import Tooltip from "~/components/Tooltip"
import {
  Badge,
  Button,
  Card,
  CardContent,
  Heading6,
  IconButton,
  Spinner,
} from "~/components/ui"
import { CredentialAssociationMenu } from "~/features/ApiCredentialProfiles/associations/CredentialAssociationMenu"
import type { KeyCredentialAssociationStatus } from "~/features/KeyManagement/associations/credentialAssociations"
import { BatchSelectionControl } from "~/features/KeyManagement/inventory/BatchSelectionControl"
import {
  isCapOnlyBudgetSummary,
  KeyBudgetDetails,
} from "~/features/KeyManagement/inventory/KeyBudgetDetails"
import {
  KEY_RESOURCE_CARD_STATUSES,
  KEY_RESOURCE_DETAIL_STATUSES,
  KEY_RESOURCE_FACT_LAYOUTS,
  type KeyResourceCardPresentation,
  type KeyResourceDetailState,
  type KeyResourceFact,
} from "~/features/KeyManagement/presentation/keyResourceCard"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { cn } from "~/lib/utils"

export const KEY_RESOURCE_CONTENT_LAYOUTS = {
  Default: "default",
  Adaptive: "adaptive",
} as const

type KeyResourceContentLayout =
  (typeof KEY_RESOURCE_CONTENT_LAYOUTS)[keyof typeof KEY_RESOURCE_CONTENT_LAYOUTS]

export type KeyResourceCredentialAssociation = {
  status: KeyCredentialAssociationStatus
  label: string
  actionLabel: string
  triggerAriaLabel?: string
  saveAndAssociateLabel?: string
  associateLabel?: string
  onSaveAndAssociate?: () => void | Promise<void>
  onAssociate?: () => void
  onOpen?: () => void
  onUnlink?: () => void
  unlinkLabel?: string
}

export type KeyResourceCardProps = {
  /** Render as a flat row inside an account group. */
  embedded?: boolean
  presentation: KeyResourceCardPresentation
  secret?: ReactNode
  secretControls?: ReactNode
  actions?: ReactNode
  details?: KeyResourceDetailState
  showDetails?: boolean
  isDetailsExpanded: boolean
  onDetailsExpandedChange: (isExpanded: boolean) => void
  isSelected?: boolean
  onSelectionChange?: (checked: boolean) => void
  selectionLabel?: string
  selectionDisabledReason?: string
  renderHeader?: (props: KeyResourceCardHeaderRenderProps) => ReactNode
  testId?: string
  resourceId?: string
  /** Stable local target used by asynchronous in-page navigation. */
  targetId?: string
  /** Whether this card is the current route navigation target. */
  isNavigationTarget?: boolean
  association?: KeyResourceCredentialAssociation
}

export type KeyResourceCardHeaderRenderProps = {
  presentation: KeyResourceCardPresentation
  selection?: ReactNode
  detailsTrigger: ReactNode
  actions?: ReactNode
  association?: ReactNode
  providerBadges?: ReactNode
}

export type KeyResourceCardHeaderProps = {
  presentation: KeyResourceCardPresentation
  actions?: ReactNode
  association?: ReactNode
  providerBadges?: ReactNode
  selection?: ReactNode
  detailsTrigger?: ReactNode
}

export type KeyResourceFactListProps = {
  facts: KeyResourceFact[]
  testId?: string
  layout?: KeyResourceContentLayout
  compact?: boolean
}

export type KeyResourceSecretDisplayProps = {
  label?: ReactNode
  secret?: ReactNode
  controls?: ReactNode
  message?: string
  messageAction?: ReactNode
  layout?: KeyResourceContentLayout
}

/**
 * Maps the provider-neutral status to the shared semantic badge variants.
 */
function getStatusBadgeVariant(status: KeyResourceCardPresentation["status"]) {
  switch (status) {
    case KEY_RESOURCE_CARD_STATUSES.Active:
      return "success"
    case KEY_RESOURCE_CARD_STATUSES.Inactive:
      return "destructive"
    case KEY_RESOURCE_CARD_STATUSES.Unknown:
      return "outline"
  }
}

/**
 * Renders the shared title, status, account, and action area for a key resource.
 */
export function KeyResourceCardHeader({
  presentation,
  actions,
  association,
  providerBadges,
  selection,
  detailsTrigger,
}: KeyResourceCardHeaderProps) {
  const { t } = useTranslation(["keyManagement"])
  const actionsRef = useKeyResourceActionRows()

  return (
    <div className="flex min-w-0 flex-col gap-x-2 gap-y-density-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-density-2">
        {selection}
        <Heading6 className="min-w-0 text-sm break-words sm:text-base">
          {presentation.title}
        </Heading6>
        <Badge variant={getStatusBadgeVariant(presentation.status)} size="sm">
          {presentation.statusLabel}
        </Badge>
        <Badge
          variant="outline"
          size="sm"
          className="max-w-full break-words whitespace-normal"
        >
          {presentation.accountLabel}
        </Badge>
        {presentation.badges?.map((badge) => {
          const badgeNode = (
            <Badge
              variant={badge.variant ?? "outline"}
              size="sm"
              data-testid={KEY_MANAGEMENT_TEST_IDS.keyResourceBadge}
              data-badge={badge.id}
            >
              {badge.label}
            </Badge>
          )
          return badge.title ? (
            // The tooltip anchors on a native span: Badge does not forward refs.
            <Tooltip key={badge.id} content={badge.title} anchorAsChild>
              <span className="inline-flex">{badgeNode}</span>
            </Tooltip>
          ) : (
            <span key={badge.id} className="inline-flex">
              {badgeNode}
            </span>
          )
        })}
        {providerBadges}
      </div>
      <div
        ref={actionsRef}
        className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-density-1-5 [--key-action-separator-left:-0.1875rem]"
      >
        {association ? (
          <KeyResourceActionGroup
            label={t("keyManagement:actionToolbar.apiCredential")}
          >
            {association}
          </KeyResourceActionGroup>
        ) : null}
        {detailsTrigger ? detailsTrigger : null}
        {actions}
      </div>
    </div>
  )
}

type KeyResourceCredentialAssociationControlProps = {
  association: KeyResourceCredentialAssociation
}

/** Renders a credential relationship as one compact action menu. */
export function KeyResourceCredentialAssociationControl({
  association,
}: KeyResourceCredentialAssociationControlProps) {
  const { t } = useTranslation(["keyManagement"])

  return (
    <CredentialAssociationMenu
      status={association.status}
      items={[
        {
          id: "credential-association",
          testId: association.onSaveAndAssociate
            ? KEY_MANAGEMENT_TEST_IDS.saveToApiProfilesButton
            : undefined,
          onSaveAndAssociate: association.onSaveAndAssociate,
          onAssociate: association.onAssociate,
          onOpen: association.onOpen,
          onUnlink: association.onUnlink,
        },
      ]}
      labels={{
        saveAndAssociate: association.saveAndAssociateLabel,
        associate: association.associateLabel,
        open: association.actionLabel,
        unlink: association.unlinkLabel,
      }}
      triggerAriaLabel={
        association.triggerAriaLabel ??
        t("keyManagement:actionToolbar.apiCredential")
      }
      testId={KEY_MANAGEMENT_TEST_IDS.apiCredentialAssociationButton}
    />
  )
}

type KeyResourceActionToolbarProps = {
  label: string
  children: ReactNode
  testId?: string
}

/** Measures every flex item, including ungrouped header details controls. */
function useKeyResourceActionRows() {
  const toolbarRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const toolbar = toolbarRef.current
    if (!toolbar) return
    const groups = Array.from(toolbar.children) as HTMLElement[]
    const measureRows = () => {
      let previousCenter: number | undefined
      for (const group of groups) {
        const position = getComputedStyle(group).position
        // Tooltip descriptions remain accessible but do not occupy a flex row.
        if (position === "absolute" || position === "fixed") continue
        const bounds = group.getBoundingClientRect()
        if (bounds.width === 0) continue
        const center = bounds.top + bounds.height / 2
        group.dataset.rowStart = String(
          previousCenter === undefined || Math.abs(center - previousCenter) > 1,
        )
        previousCenter = center
      }
    }
    measureRows()
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(measureRows)
    observer.observe(toolbar)
    groups.forEach((group) => observer.observe(group))
    return () => observer.disconnect()
  })

  return toolbarRef
}

/** Groups dense row actions into a wrapping, accessible toolbar. */
export function KeyResourceActionToolbar({
  label,
  children,
  testId,
}: KeyResourceActionToolbarProps) {
  const toolbarRef = useKeyResourceActionRows()

  return (
    <div
      ref={toolbarRef}
      role="toolbar"
      aria-label={label}
      data-testid={testId}
      className="flex w-full flex-wrap items-center justify-start gap-x-4 gap-y-density-1 [--key-action-separator-left:-0.5rem] sm:w-auto sm:shrink-0 sm:justify-end"
    >
      {children}
    </div>
  )
}

type KeyResourceActionGroupProps = {
  label: string
  separated?: boolean
  children: ReactNode
  testId?: string
}

/** Shows a boundary only between action groups sharing the same rendered row. */
function KeyResourceActionSeparator() {
  return (
    <span
      aria-hidden="true"
      className="absolute top-1/2 left-[var(--key-action-separator-left,-0.5rem)] h-4 w-px -translate-y-1/2 bg-border group-data-[row-start=true]/key-actions:invisible"
    />
  )
}

/** Keeps each semantic action group and its separator together when wrapping. */
export function KeyResourceActionGroup({
  label,
  separated = false,
  children,
  testId,
}: KeyResourceActionGroupProps) {
  return (
    <div
      data-key-action-group
      className="group/key-actions relative inline-flex shrink-0 items-center"
    >
      {separated ? <KeyResourceActionSeparator /> : null}
      <div
        role="group"
        aria-label={label}
        data-testid={testId}
        className="inline-flex items-center gap-0.5"
      >
        {children}
      </div>
    </div>
  )
}

/**
 * Renders label and value facts in a responsive, wrapping grid.
 */
export function KeyResourceFactList({
  facts,
  testId,
  layout = KEY_RESOURCE_CONTENT_LAYOUTS.Default,
  compact = false,
}: KeyResourceFactListProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        compact
          ? "flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-density-3-5"
          : "grid",
        layout === KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive
          ? !compact &&
              "grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-x-3.5 gap-y-density-3-5"
          : !compact &&
              "grid-cols-1 gap-x-2.5 gap-y-density-2-5 xs:grid-cols-2 sm:grid-cols-4 sm:gap-x-3.5 sm:gap-y-density-3-5",
      )}
    >
      {facts.map((fact) => (
        <div
          key={fact.id}
          role={fact.budget ? "group" : undefined}
          aria-label={fact.budget ? fact.label : undefined}
          className={
            fact.budget
              ? compact
                ? "flex min-w-0 flex-wrap items-baseline gap-x-2"
                : "col-span-full min-w-0 space-y-2"
              : fact.layout
                ? cn(
                    "flex min-w-0 flex-col gap-1",
                    fact.layout !== KEY_RESOURCE_FACT_LAYOUTS.Stacked &&
                      "col-span-full",
                  )
                : "flex min-w-0 flex-wrap items-baseline gap-x-2 break-words"
          }
        >
          {!(compact && fact.budget && isCapOnlyBudgetSummary(fact.budget)) ? (
            <span className="text-xs text-muted-foreground sm:text-sm">
              {fact.label}
            </span>
          ) : null}
          {fact.budget ? (
            <KeyBudgetDetails
              budget={fact.budget}
              compact={compact}
              preserveExactSummary={fact.preserveExactBudgetSummary}
            />
          ) : (
            <span
              className={cn(
                "min-w-0 text-xs font-medium break-words text-foreground sm:text-sm",
                fact.layout === KEY_RESOURCE_FACT_LAYOUTS.Scrollable &&
                  "block max-h-36 overflow-y-auto pr-2",
              )}
            >
              {fact.timestamp ? (
                <DateTime
                  value={new Date(fact.timestamp.value)}
                  mode={fact.timestamp.mode}
                  fallback={fact.value}
                  label={fact.label}
                />
              ) : (
                fact.value
              )}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

/**
 * Renders the shared secret label, caller-owned content and availability guidance.
 */
export function KeyResourceSecretDisplay({
  label,
  secret,
  controls,
  message,
  messageAction,
  layout = KEY_RESOURCE_CONTENT_LAYOUTS.Default,
}: KeyResourceSecretDisplayProps) {
  if (!secret && !controls && !message) {
    return null
  }

  const labelContent = label ? (
    <span className="shrink-0 whitespace-nowrap text-muted-foreground">
      {label}
    </span>
  ) : null
  const secretContent = secret ? (
    <div className="max-w-full min-w-0 font-mono text-xs break-all">
      {secret}
    </div>
  ) : null
  const controlsContent = controls ? (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-density-1-5">
      {controls}
    </div>
  ) : null
  const messageContent = message ? (
    <div className="flex min-w-0 flex-col items-start gap-y-density-1-5 text-xs text-muted-foreground">
      <span className="inline-flex min-w-0 items-start gap-x-1.5">
        <Info aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        <span role="note" className="min-w-0 break-words">
          {message}
        </span>
      </span>
      {messageAction}
    </div>
  ) : null

  if (layout === KEY_RESOURCE_CONTENT_LAYOUTS.Adaptive) {
    return (
      <div
        data-testid={KEY_MANAGEMENT_TEST_IDS.keyResourceSecretDisplay}
        className="grid min-w-0 grid-cols-1 gap-x-2 gap-y-density-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
      >
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-2">
          {labelContent}
          {secretContent}
          {messageContent}
        </div>
        {controlsContent ? (
          <div className="min-w-0 sm:justify-self-end">{controlsContent}</div>
        ) : null}
      </div>
    )
  }

  return (
    <div
      data-testid={KEY_MANAGEMENT_TEST_IDS.keyResourceSecretDisplay}
      className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-2"
    >
      {labelContent}
      {secretContent}
      {messageContent}
      {controlsContent}
    </div>
  )
}

/**
 * Renders a provider-neutral key resource summary with controlled detail disclosure.
 */
export function KeyResourceCard({
  embedded = false,
  presentation,
  secret,
  secretControls,
  actions,
  details,
  showDetails = true,
  isDetailsExpanded,
  onDetailsExpandedChange,
  isSelected,
  onSelectionChange,
  selectionLabel,
  selectionDisabledReason,
  renderHeader,
  resourceId,
  testId,
  targetId,
  isNavigationTarget = false,
  association,
}: KeyResourceCardProps) {
  const { t } = useTranslation(["keyManagement", "common"])
  const detailsPanelId = useId()
  const detailsTriggerId = useId()
  const detailState = details ?? {
    status: KEY_RESOURCE_DETAIL_STATUSES.Ready,
    facts: presentation.detailFacts,
  }
  const detailsLabel = t("actions.details")
  const detailsAriaLabel = t("actions.detailsFor", {
    name: presentation.title,
  })

  // Expansion is local disclosure state, so it intentionally emits no analytics.
  const detailsTrigger = showDetails ? (
    <Tooltip content={detailsLabel} anchorAsChild>
      <IconButton
        id={detailsTriggerId}
        type="button"
        aria-label={detailsAriaLabel}
        aria-controls={detailsPanelId}
        aria-expanded={isDetailsExpanded}
        size="sm"
        variant="ghost"
        onClick={() => onDetailsExpandedChange(!isDetailsExpanded)}
      >
        <Info aria-hidden="true" className="h-4 w-4" />
      </IconButton>
    </Tooltip>
  ) : null
  const selection = (
    <BatchSelectionControl
      checked={isSelected === true}
      label={selectionLabel ?? presentation.title}
      onSelectionChange={onSelectionChange}
      disabledReason={selectionDisabledReason}
    />
  )
  const headerProps: KeyResourceCardHeaderRenderProps = {
    presentation,
    selection,
    detailsTrigger,
    actions,
    association: association ? (
      <KeyResourceCredentialAssociationControl association={association} />
    ) : undefined,
  }
  const Container = embedded ? "div" : Card

  return (
    <Container
      id={targetId}
      data-resource-id={resourceId}
      data-testid={testId}
      data-navigation-target={isNavigationTarget ? "true" : undefined}
      tabIndex={targetId ? -1 : undefined}
      className={cn(
        isNavigationTarget &&
          "ring-2 ring-theme-500 ring-offset-2 ring-offset-background dark:ring-offset-surface-subtle",
        embedded && "ring-offset-0 ring-inset",
      )}
    >
      <CardContent
        padding="default"
        spacing="default"
        className={embedded ? "px-3" : undefined}
      >
        <div className="flex min-w-0 flex-col gap-density-3">
          {renderHeader ? (
            renderHeader(headerProps)
          ) : (
            <KeyResourceCardHeader {...headerProps} />
          )}
          <KeyResourceSecretDisplay
            label={t("keyDetails.key")}
            secret={secret}
            controls={secretControls}
            message={presentation.secretAvailabilityMessage}
          />
          <KeyResourceFactList
            facts={presentation.summaryFacts}
            testId={KEY_MANAGEMENT_TEST_IDS.keyResourceSummaryFacts}
            compact
          />
          {showDetails && isDetailsExpanded ? (
            <div
              id={detailsPanelId}
              role="region"
              aria-labelledby={detailsTriggerId}
              className="flex min-w-0 flex-col gap-density-3 border-t border-border pt-density-3"
            >
              {detailState.status === KEY_RESOURCE_DETAIL_STATUSES.Loading ? (
                <div
                  role="status"
                  className="flex items-center gap-x-2 gap-y-density-2 text-sm"
                >
                  <Spinner aria-hidden="true" size="sm" />
                  <span>{t("details.loading")}</span>
                </div>
              ) : null}
              {detailState.status === KEY_RESOURCE_DETAIL_STATUSES.Error ? (
                <div
                  role="alert"
                  className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-density-2 text-sm"
                >
                  <span className="min-w-0 break-words">
                    {detailState.message || t("details.unavailable")}
                  </span>
                  {detailState.onRetry ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={detailState.onRetry}
                    >
                      {t("common:actions.retry")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {detailState.status === KEY_RESOURCE_DETAIL_STATUSES.Ready ? (
                detailState.facts.length > 0 ? (
                  <KeyResourceFactList facts={detailState.facts} />
                ) : (
                  <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
                    {t("details.empty")}
                  </p>
                )
              ) : null}
            </div>
          ) : null}
        </div>
      </CardContent>
    </Container>
  )
}
