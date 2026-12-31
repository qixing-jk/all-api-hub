import type { TFunction } from "i18next"

import { isProviderConfirmedAccountCredential } from "~/services/accounts/keys/accountCredentialIdentityFacts"
import { getAccountKeyInventoryAvailability } from "~/services/accounts/keys/keyProductCapabilities"
import { isQulinkSiteType } from "~/services/accountSiteDefinitions/deployments"
import { BUDGET_AMOUNT_FIELDS } from "~/services/amounts/financialConstants"
import { hasAccountKeyManagementPermission } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_EXPIRY_STATES,
  ACCOUNT_KEY_FINANCIAL_FACT_KINDS,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_RESTRICTION_ROLES,
  type AccountKeyResourceFacts,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { RESOURCE_DISPLAY_FACT_KINDS } from "~/services/apiAdapters/contracts/resourceNative"
import { VERCEL_KEY_SPEND_ATTRIBUTIONS as attributions } from "~/services/apiService/vercelAiGateway/keys"
import { formatLocaleDateTime } from "~/utils/core/formatters"
import { TIME_DISPLAY_MODES } from "~/utils/core/timeDisplay"

import { buildAccountCredentialBadges } from "./accountCredentialBadges"
import {
  getAccountKeyResourceStatusPresentation,
  type AccountKeyResourceCardAdapter,
} from "./accountKeyResourceCardAdapter"
import { formatKeyFinancialFact } from "./keyBudgetPresentation"
import {
  KEY_RESOURCE_CARD_STATUSES,
  type KeyResourceActionPolicy,
  type KeyResourceBadge,
  type KeyResourceFact,
} from "./keyResourceCard"
import {
  KEY_RESOURCE_CARD_KINDS as cardKinds,
  getKeyResourcePresentationPolicy,
  KEY_RESOURCE_SCOPE_KINDS as scopeKinds,
  supportsKeyResourceScopeDiscovery,
} from "./keyResourcePresentationPolicy"
import { openRouterKeyResourceCardAdapter } from "./openRouterKeyResourceCard"
import { qulinkCardFacts } from "./qulinkCardFacts"

/** Omit the field entirely so cards without highlights keep no empty array. */
const badgesProp = (badges: KeyResourceBadge[]) =>
  badges.length ? { badges } : {}

/**
 * Secret actions follow the credential's role, not only its secret source.
 *
 * The account's own credential is readable because the extension already stores
 * it. Export stays limited to inference keys: a management key can answer
 * completions, but exporting it would hand every client authority over the
 * organization's other credentials.
 */
const secretActionPolicy = (params: {
  hasAssociatedSecret: boolean
  recoverable: boolean
  accountCredential: boolean
  inferenceCapable: boolean
}): Omit<KeyResourceActionPolicy, "edit" | "delete"> => {
  const readable =
    params.hasAssociatedSecret || params.recoverable || params.accountCredential
  const exportable = readable && params.inferenceCapable
  return {
    copySecret: readable,
    revealSecret: readable,
    verifySecret: readable,
    exportSecret: exportable,
    batchSelect: exportable,
  }
}

/** Common facts remain usable without interpreting an unregistered provider's fields. */
const genericKeyResourceCardAdapter: AccountKeyResourceCardAdapter = {
  buildPresentation(
    row,
    t,
    { hasAssociatedSecret, accountCredentialIdentity },
  ) {
    const availability =
      hasAssociatedSecret || Boolean(row.facts.runtimeSecret)
        ? INVENTORY_SECRET_AVAILABILITIES.Recoverable
        : getAccountKeyInventoryAvailability(
            row.facts.ref.siteType,
            row.facts.runtimeKey?.secretAvailable,
          )
    const contextFact = {
      id: "scope",
      label: t("keyManagement:native.scope.heading"),
      value: row.scopeName,
    }
    return {
      id: row.rowKey,
      title: row.facts.displayName,
      accountLabel: row.accountName,
      ...getAccountKeyResourceStatusPresentation(
        row.facts.status,
        t,
        KEY_RESOURCE_CARD_STATUSES.Inactive,
      ),
      secretAvailability: availability,
      maskedLabel: row.facts.maskedLabel,
      ...(availability === INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly
        ? {
            secretAvailabilityMessage: t(
              "keyManagement:keyDetails.createResponseOnlySecret",
            ),
          }
        : availability === INVENTORY_SECRET_AVAILABILITIES.WebsiteVerification
          ? {
              secretAvailabilityMessage: t(
                "keyManagement:keyDetails.websiteVerificationSecret",
              ),
            }
          : {}),
      contextFact,
      summaryFacts: [contextFact],
      detailFacts: [],
      ...badgesProp(
        buildAccountCredentialBadges(
          accountCredentialIdentity ?? row.facts.accountCredentialIdentity,
          hasAccountKeyManagementPermission(row.facts),
          t,
        ),
      ),
      actions: {
        copySecret: hasAssociatedSecret,
        revealSecret: hasAssociatedSecret,
        verifySecret: hasAssociatedSecret,
        exportSecret: hasAssociatedSecret,
        edit: row.facts.actions.canUpdate,
        delete: row.facts.actions.canDelete,
        enable: row.facts.actions.canEnable === true,
        disable: row.facts.actions.canDisable === true,
        batchSelect: false,
      },
    }
  },
  // Provider-specific labels and formatting must be explicitly registered.
  buildDetailFacts: () => [],
  getDetailsLoadFailedMessage: (t) =>
    t("keyManagement:native.detailsLoadFailed"),
}

const displayText = (value: string | readonly string[]) =>
  typeof value === "string" ? value : value.join(", ")

/** Format only semantics declared by the explicitly supported native providers. */
const nativeDetailFacts = (
  facts: AccountKeyResourceFacts,
  t: TFunction,
): KeyResourceFact[] => {
  const details: KeyResourceFact[] = []
  for (const fact of facts.displayFacts ?? []) {
    if (
      fact.kind === ACCOUNT_KEY_FINANCIAL_FACT_KINDS.BudgetConstraint ||
      fact.kind === ACCOUNT_KEY_FINANCIAL_FACT_KINDS.Allocation
    ) {
      const value = formatKeyFinancialFact(fact, t)
      details.push({
        id: fact.fieldId,
        label:
          fact.kind === ACCOUNT_KEY_FINANCIAL_FACT_KINDS.Allocation
            ? t("keyManagement:financial.allocation")
            : (getKeyResourcePresentationPolicy(
                facts.ref.siteType,
              ).factLabels?.[fact.fieldId]?.(t) ??
              (fact.metric
                ? t(
                    `keyManagement:financial.${fact.metric === BUDGET_AMOUNT_FIELDS.ByokUsed ? BUDGET_AMOUNT_FIELDS.Used : fact.metric}`,
                  )
                : t("keyManagement:financial.budget"))),
        value,
        ...(fact.kind === ACCOUNT_KEY_FINANCIAL_FACT_KINDS.BudgetConstraint &&
        !fact.metric
          ? { budget: fact.budget }
          : {}),
      })
    } else if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.RateLimit) {
      details.push({
        id: fact.fieldId,
        label: t("keyManagement:native.editor.budgetsAndLimits"),
        value: `RPM ${fact.rpm || t("keyManagement:native.editor.followsAccount")} · ${t("keyManagement:native.editor.keyConcurrency")}: ${fact.concurrency || t("keyManagement:native.editor.followsAccount")}`,
      })
    } else if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry) {
      const date =
        typeof fact.timestampMs === "number" ? new Date(fact.timestampMs) : null
      details.push({
        id: fact.fieldId,
        label: t("keyManagement:keyDetails.expireTime"),
        value:
          fact.idleDays !== undefined
            ? t("keyManagement:native.editor.apione.awaitingUse", {
                count: fact.idleDays,
              })
            : fact.timestampMs === ACCOUNT_KEY_EXPIRY_STATES.Never
              ? t("keyManagement:keyDetails.neverExpires")
              : date && Number.isFinite(date.getTime())
                ? formatLocaleDateTime(date)
                : t("common:labels.notAvailable"),
        ...(date && Number.isFinite(date.getTime()) && date.getTime() > 0
          ? {
              timestamp: {
                value: date.getTime(),
                mode: TIME_DISPLAY_MODES.Absolute,
              },
            }
          : {}),
      })
    } else if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Attribution) {
      details.push({
        id: fact.fieldId,
        label: t(
          "keyManagement:native.editor.vercelAiGateway.spendAttribution",
        ),
        // Provider-declared keys only; unknown values stay verbatim.
        value:
          fact.value === attributions.User
            ? t("keyManagement:native.editor.vercelAiGateway.attribution.user")
            : fact.value === attributions.Team
              ? t(
                  "keyManagement:native.editor.vercelAiGateway.attribution.team",
                )
              : fact.value,
      })
    } else if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.LastUsed) {
      details.push({
        id: fact.fieldId,
        label: t("keyManagement:keyDetails.lastUsedTime"),
        timestamp: {
          value: fact.timestampMs,
          mode: TIME_DISPLAY_MODES.Relative,
        },
        value: formatLocaleDateTime(
          new Date(fact.timestampMs),
          t("common:labels.notAvailable"),
        ),
      })
    }
  }
  for (const fact of facts.displayFacts ?? []) {
    if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Permission) {
      details.push({
        id: fact.fieldId,
        label: t("keyManagement:native.permission.manage"),
        value: fact.granted
          ? t("keyManagement:native.permission.manageGranted")
          : t("keyManagement:native.permission.manageNotGranted"),
      })
    } else if (fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction) {
      const value = displayText(fact.value)
      if (value)
        details.push({
          id: fact.fieldId,
          label:
            fact.role === ACCOUNT_KEY_RESTRICTION_ROLES.Models
              ? t("keyManagement:keyDetails.models")
              : fact.role === ACCOUNT_KEY_RESTRICTION_ROLES.Tools
                ? t("keyManagement:keyDetails.tools")
                : fact.role === ACCOUNT_KEY_RESTRICTION_ROLES.Subnet
                  ? t("keyManagement:dialog.subnetLimits")
                  : t("keyManagement:keyDetails.ipLimits"),
          value,
        })
    }
  }
  if (facts.runtimeKey?.createdAt)
    details.push({
      id: "createdAt",
      label: t("keyManagement:keyDetails.createTime"),
      timestamp: {
        value: facts.runtimeKey.createdAt,
        mode: TIME_DISPLAY_MODES.Auto,
      },
      value: formatLocaleDateTime(
        new Date(facts.runtimeKey.createdAt),
        t("common:labels.notAvailable"),
      ),
    })
  if (facts.runtimeKey?.notes)
    details.push({
      id: "note",
      label: t("keyManagement:keyDetails.note"),
      value: facts.runtimeKey.notes,
    })
  const labels = getKeyResourcePresentationPolicy(facts.ref.siteType).factLabels
  for (const field of facts.fields) {
    const label = labels?.[field.fieldId]
    if (
      label &&
      !details.some((detail) => detail.id === field.fieldId) &&
      (field.kind === RESOURCE_DISPLAY_FACT_KINDS.Text ||
        field.kind === RESOURCE_DISPLAY_FACT_KINDS.Number)
    )
      details.push({
        id: field.fieldId,
        label: label(t),
        value: String(field.value),
      })
  }
  return details
}

const DEFAULT_SUMMARY_SIZE = 4

/** Keep exact budget values and separate windows available in details. */
function nativeCardFacts(
  facts: AccountKeyResourceFacts,
  contextFact: KeyResourceFact | undefined,
  t: TFunction,
) {
  const details = nativeDetailFacts(facts, t)
  const context = contextFact ? [contextFact] : []
  const complete =
    facts.detailAvailability === ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete
  const ids = complete
    ? getKeyResourcePresentationPolicy(facts.ref.siteType).summaryFactIds
    : undefined
  const exactBudgetIds = getKeyResourcePresentationPolicy(
    facts.ref.siteType,
  ).exactBudgetSummaryFactIds

  if (!ids) {
    const count = DEFAULT_SUMMARY_SIZE - context.length
    return {
      summaryFacts: [...context, ...details.slice(0, count)].map((fact) =>
        exactBudgetIds?.includes(fact.id) && fact.budget
          ? { ...fact, preserveExactBudgetSummary: true }
          : fact,
      ),
      detailFacts: complete
        ? details.filter(
            (fact, index) => index >= count || Boolean(fact.budget),
          )
        : details,
    }
  }

  const summaryFacts = [...context]
  for (const id of ids) {
    const fact = details.find((item) => item.id === id)
    if (!fact) continue
    summaryFacts.push(
      exactBudgetIds?.includes(fact.id) && fact.budget
        ? { ...fact, preserveExactBudgetSummary: true }
        : fact,
    )
  }
  return {
    summaryFacts,
    detailFacts: details.filter(
      (fact) => !ids.includes(fact.id) || fact.budget,
    ),
  }
}

/** Share provider group and billing channel labels with repair verification. */
export function getAccountKeyContextFact(
  facts: AccountKeyResourceFacts,
  t: TFunction,
) {
  const group = facts.displayFacts?.find(
    (fact) =>
      fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group ||
      fact.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Channels,
  )
  if (!group) return
  const value = displayText(group.value)
  if (group.kind === ACCOUNT_KEY_DISPLAY_FACT_KINDS.Channels) {
    return {
      id: group.kind,
      label: t("keyManagement:keyDetails.channels"),
      value: group.usesDefault
        ? `${t("keyManagement:keyDetails.defaultChannels")}${group.value.length ? ` (${value})` : ""}`
        : value || t("common:labels.notAvailable"),
    }
  }
  return {
    id: group.kind,
    label: t("keyManagement:keyDetails.group"),
    value:
      value ||
      (group.emptyValue === ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup
        ? t("keyManagement:keyDetails.followsAccountGroup")
        : t("keyManagement:keyDetails.ungrouped")),
  }
}

const nativeKeyResourceCardAdapter: AccountKeyResourceCardAdapter = {
  buildPresentation(row, t, options) {
    const base = genericKeyResourceCardAdapter.buildPresentation(
      row,
      t,
      options,
    )
    const contextFact = getAccountKeyContextFact(row.facts, t)
    const secretActions = secretActionPolicy({
      hasAssociatedSecret: options.hasAssociatedSecret,
      recoverable:
        base.secretAvailability === INVENTORY_SECRET_AVAILABILITIES.Recoverable,
      accountCredential: isProviderConfirmedAccountCredential(
        row.facts.accountCredentialIdentity,
      ),
      inferenceCapable: row.facts.runtimeKey?.inference !== false,
    })
    return {
      ...base,
      contextFact,
      ...nativeCardFacts(row.facts, contextFact, t),
      actions: {
        ...base.actions,
        ...secretActions,
      },
    }
  },
  buildDetailFacts: nativeDetailFacts,
  getDetailsLoadFailedMessage: (t) =>
    t("keyManagement:native.detailsLoadFailed"),
}

const qulinkKeyResourceCardAdapter: AccountKeyResourceCardAdapter = {
  ...nativeKeyResourceCardAdapter,
  buildPresentation(row, t, options) {
    const base = nativeKeyResourceCardAdapter.buildPresentation(row, t, options)
    const points = qulinkCardFacts(row.facts, t)
    return {
      ...base,
      summaryFacts: [...points.summary, ...base.summaryFacts],
      detailFacts: [...points.details, ...base.detailFacts],
      ...(base.secretAvailability ===
      INVENTORY_SECRET_AVAILABILITIES.Unavailable
        ? {
            secretAvailabilityMessage: t(
              "keyManagement:keyDetails.secretUnavailable",
            ),
          }
        : {}),
    }
  },
  buildDetailFacts: (facts, t) => [
    ...qulinkCardFacts(facts, t).details,
    ...nativeDetailFacts(facts, t),
  ],
}

/** Resolve the Qulink deployment before falling back to the shared family policy. */
export function getAccountKeyResourceCardAdapter(siteType: string) {
  if (isQulinkSiteType(siteType)) return qulinkKeyResourceCardAdapter
  const adapters = {
    [cardKinds.Native]: nativeKeyResourceCardAdapter,
    [cardKinds.OpenRouter]: openRouterKeyResourceCardAdapter,
    [cardKinds.Generic]: genericKeyResourceCardAdapter,
  }
  return adapters[getKeyResourcePresentationPolicy(siteType).card]
}

/**
 * A sole account scope is implicit; OpenRouter keeps workspace context visible
 * even when its inventory is loading or only its default workspace is available.
 */
export function shouldShowAccountKeyScopeSelector(
  siteType: string | undefined,
  scopeCount: number,
) {
  return supportsKeyResourceScopeDiscovery(siteType) || scopeCount > 1
}

/** Workspace terminology belongs to OpenRouter; other scopes use neutral copy. */
export function getAccountKeyScopeMessages(
  siteType: string | undefined,
  t: TFunction,
) {
  if (
    getKeyResourcePresentationPolicy(siteType).scope === scopeKinds.Workspace
  ) {
    return {
      heading: t("keyManagement:openRouter.workspace.heading"),
      fallback: t("keyManagement:openRouter.workspace.fallback"),
      label: t("keyManagement:openRouter.workspace.label"),
      empty: t("keyManagement:openRouter.workspace.empty"),
      error: t("keyManagement:openRouter.workspace.error"),
      errorHelp: t("keyManagement:openRouter.workspace.errorHelp"),
      loading: t("keyManagement:openRouter.workspace.loading"),
      partial: t("keyManagement:openRouter.workspace.partial"),
      placeholder: t("keyManagement:openRouter.workspace.placeholder"),
      retry: t("keyManagement:openRouter.workspace.retry"),
    }
  }
  return {
    heading: t("keyManagement:native.scope.heading"),
    fallback: t("keyManagement:native.scope.fallback"),
    label: t("keyManagement:native.scope.label"),
    empty: t("keyManagement:native.scope.empty"),
    error: t("keyManagement:native.scope.error"),
    errorHelp: t("keyManagement:native.scope.errorHelp"),
    loading: t("keyManagement:native.scope.loading"),
    partial: t("keyManagement:native.scope.partial"),
    placeholder: t("keyManagement:native.scope.placeholder"),
    retry: t("keyManagement:native.scope.retry"),
  }
}
