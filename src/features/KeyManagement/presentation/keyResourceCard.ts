import type { ComponentProps } from "react"

import type { Badge } from "~/components/ui/badge"
import type { BudgetConstraint } from "~/services/amounts/budgets"
import type { InventorySecretAvailability } from "~/services/apiAdapters/contracts/inventorySecret"
import type { TimeDisplayMode } from "~/utils/core/timeDisplay"

export const KEY_RESOURCE_CARD_STATUSES = {
  Active: "active",
  Inactive: "inactive",
  Unknown: "unknown",
} as const

export const KEY_RESOURCE_DETAIL_STATUSES = {
  Ready: "ready",
  Loading: "loading",
  Error: "error",
} as const

export const KEY_RESOURCE_FACT_LAYOUTS = {
  Wide: "wide",
  Stacked: "stacked",
  Scrollable: "scrollable",
} as const

export type KeyResourceFact = {
  id: string
  label: string
  value: string
  /** Typed milliseconds or ISO date; the UI owns the live clock and disclosure. */
  timestamp?: { value: number | string; mode: TimeDisplayMode }
  /** Wide and scrollable facts span a row. Only the latter limits height. */
  layout?: (typeof KEY_RESOURCE_FACT_LAYOUTS)[keyof typeof KEY_RESOURCE_FACT_LAYOUTS]
  /** Full typed budget for aligned metrics; value remains the exact fallback. */
  budget?: BudgetConstraint
  /** Some providers expose cumulative precision that compact rounding would hide. */
  preserveExactBudgetSummary?: boolean
}

/** Highlighted metadata shown next to the key status, never a plain fact. */
export type KeyResourceBadge = {
  id: string
  label: string
  variant?: NonNullable<ComponentProps<typeof Badge>["variant"]>
  /** Explains the badge on hover; the label alone stays short. */
  title?: string
}

export type KeyResourceActionPolicy = {
  copySecret: boolean
  revealSecret: boolean
  verifySecret: boolean
  exportSecret: boolean
  edit: boolean
  delete: boolean
  /** Provider-declared lifecycle intent; only one direction is available at a time. */
  enable?: boolean
  disable?: boolean
  batchSelect: boolean
}

export type KeyResourceCardPresentation = {
  id: string
  title: string
  accountLabel: string
  status: (typeof KEY_RESOURCE_CARD_STATUSES)[keyof typeof KEY_RESOURCE_CARD_STATUSES]
  statusLabel: string
  secretAvailability: InventorySecretAvailability
  maskedLabel?: string
  secretAvailabilityMessage?: string
  /** Preferred compact-list context, such as a group or workspace. */
  contextFact?: KeyResourceFact
  /** Provider-declared highlights, rendered beside the status. */
  badges?: readonly KeyResourceBadge[]
  summaryFacts: KeyResourceFact[]
  /** Complete inventories supply only facts not already allocated to the summary. */
  detailFacts: KeyResourceFact[]
  actions: KeyResourceActionPolicy
}

export type KeyResourceDetailState =
  | {
      status: typeof KEY_RESOURCE_DETAIL_STATUSES.Ready
      facts: KeyResourceFact[]
    }
  | { status: typeof KEY_RESOURCE_DETAIL_STATUSES.Loading }
  | {
      status: typeof KEY_RESOURCE_DETAIL_STATUSES.Error
      message: string
      onRetry?: () => void
    }
