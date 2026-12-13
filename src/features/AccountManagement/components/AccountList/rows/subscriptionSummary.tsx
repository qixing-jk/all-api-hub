import type { TFunction } from "i18next"

import { ALLOWANCE_IDENTITY_KINDS } from "~/services/accounts/allowances"
import { isUnboundSharedChatSummary } from "~/services/accounts/subscriptionActivation"
import {
  ACCOUNT_SITE_ADAPTER_FAMILIES,
  getAccountSiteDefinition,
} from "~/services/accountSiteDefinitions"
import { isKnownOrStaleObservation } from "~/services/amounts/balance"
import type { BudgetConstraint } from "~/services/amounts/budgets"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import {
  SHAREDCHAT_CODEX_QUOTA_ENDPOINT,
  SHAREDCHAT_SUBSCRIPTION_COLLECTION,
} from "~/services/apiService/sharedchat/constants"
import {
  ACCOUNT_SUBSCRIPTION_STATUSES as subscriptionStatuses,
  type DisplaySiteData,
} from "~/types"

import {
  matchesAllowanceObservation,
  previousActivation,
} from "./allowanceObservation"
import { formatAccountCount } from "./formatAccountCount"

type SubscriptionSite = Pick<
  DisplaySiteData,
  "siteType" | "subscription" | "allowances"
>
const SAVED_SUBSCRIPTION = "saved"

/**
 * Only SharedChat's singleton quota response mirrors the subscription flag
 * into the same plan. Independent billing and usage reads need both labels.
 */
function getSubscriptionStatus(
  { siteType, subscription, allowances }: SubscriptionSite,
  asOf: number,
) {
  const activation = subscription?.activation
  if (subscription?.status) return subscription.status
  if (
    ((subscription?.name && !subscription.nameObserved) ||
      subscription?.isActive !== undefined) &&
    isUnboundSharedChatSummary(siteType, subscription)
  )
    return SAVED_SUBSCRIPTION
  if (
    subscription?.isActive &&
    subscription.expireTime &&
    Date.parse(subscription.expireTime) <= asOf
  )
    return subscriptionStatuses.Expired
  if (subscription?.isActive !== false)
    return subscription?.isActive ? subscriptionStatuses.Active : undefined

  const plan =
    allowances?.entries.length === 1 ? allowances.entries[0] : undefined
  if (
    plan?.collectionKey === SHAREDCHAT_SUBSCRIPTION_COLLECTION &&
    (subscription.activationPlanId
      ? plan.identityKind === ALLOWANCE_IDENTITY_KINDS.Upstream &&
        plan.id === subscription.activationPlanId
      : plan.label === subscription.name) &&
    getAccountSiteDefinition(siteType)?.adapterFamily ===
      ACCOUNT_SITE_ADAPTER_FAMILIES.SharedChat
  ) {
    const { enabled } = plan.constraint
    if (
      enabled.source.adapter === siteType &&
      enabled.source.operation === SHAREDCHAT_CODEX_QUOTA_ENDPOINT &&
      isKnownOrStaleObservation(enabled) &&
      !enabled.value &&
      activation &&
      matchesAllowanceObservation(enabled, activation)
    )
      return undefined
  }
  return subscriptionStatuses.Inactive
}

/** Explicit lifecycle takes precedence. Old flags without a clock cannot establish current activity. */
function getSubscriptionStatusText(
  status: ReturnType<typeof getSubscriptionStatus>,
  activation: BudgetConstraint["enabled"] | undefined,
  t: TFunction,
  language: string,
) {
  const current = activation?.status === OBSERVATION_STATUSES.Known
  switch (status) {
    case SAVED_SUBSCRIPTION:
      return t("account:financial.allowanceStatus.stale")
    case subscriptionStatuses.Active:
      return current && activation.value
        ? t("account:stats.subscriptionState.active")
        : previousActivation(
            t("account:stats.subscriptionState.previouslyActive"),
            activation,
            language,
          )
    case subscriptionStatuses.Inactive:
      return current && !activation.value
        ? t("account:stats.subscriptionState.inactive")
        : previousActivation(
            t("account:financial.allowanceStatus.previouslyInactive"),
            activation,
            language,
          )
    case subscriptionStatuses.Grace:
      return t("account:stats.subscriptionState.grace")
    case subscriptionStatuses.Expired:
      return t("account:stats.subscriptionState.expired")
    case subscriptionStatuses.Unavailable:
      return t("account:stats.subscriptionState.unavailable")
  }
}

/** Show saved counters only when no current allowance entries describe the plan. */
export function renderSubscriptionSummary(
  site: SubscriptionSite,
  asOf: number,
  t: TFunction<"account">,
  language: string,
) {
  const subscriptionStatus = getSubscriptionStatus(site, asOf)
  const subscriptionStatusLabel = getSubscriptionStatusText(
    subscriptionStatus,
    site.subscription?.activation,
    t,
    language,
  )
  const savedAllowance =
    !site.allowances?.entries.length &&
    (subscriptionStatus === subscriptionStatuses.Active ||
      subscriptionStatus === subscriptionStatuses.Grace) &&
    !(
      site.subscription?.expireTime &&
      Date.parse(site.subscription.expireTime) <= asOf
    )
      ? site.subscription
      : undefined
  const remaining = (value: number | undefined) =>
    value !== undefined && Number.isFinite(value) && value >= 0
      ? value
      : undefined
  const remainingTokens = remaining(savedAllowance?.remainingTokens)
  const remainingCount = remaining(savedAllowance?.remainingCount)
  if (
    !site.subscription?.name &&
    !subscriptionStatusLabel &&
    remainingTokens === undefined &&
    remainingCount === undefined
  )
    return null
  const mutedSubscription =
    subscriptionStatus === subscriptionStatuses.Active ||
    subscriptionStatus === SAVED_SUBSCRIPTION ||
    (subscriptionStatus === subscriptionStatuses.Inactive &&
      site.subscription?.activation?.status !== OBSERVATION_STATUSES.Known)
  return (
    <div className="flex max-w-full min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs text-muted-foreground">
      {site.subscription?.name && (
        <span
          className="max-w-full truncate"
          title={t("stats.subscriptionTitle")}
        >
          {site.subscription.name}
        </span>
      )}
      {subscriptionStatusLabel && (
        <span
          className={`min-w-0 break-words whitespace-normal ${mutedSubscription ? "text-muted-foreground" : "text-warning-text"}`}
          title={t("stats.subscriptionStatus")}
        >
          {subscriptionStatusLabel}
        </span>
      )}
      {(remainingTokens !== undefined || remainingCount !== undefined) && (
        <span className="inline-flex flex-wrap justify-start gap-x-1">
          <span>{t("financial.lastKnown")}</span>
          {remainingTokens !== undefined && (
            <span title={t("stats.subscriptionRemainingTokens")}>
              {formatAccountCount(remainingTokens)} {t("stats.tokenCredit")}
            </span>
          )}
          {remainingCount !== undefined && (
            <span title={t("stats.subscriptionRemainingCount")}>
              {formatAccountCount(remainingCount)}
            </span>
          )}
        </span>
      )}
    </div>
  )
}
