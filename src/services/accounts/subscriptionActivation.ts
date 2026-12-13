import {
  ACCOUNT_SITE_ADAPTER_FAMILIES,
  getAccountSiteDefinition,
} from "~/services/accountSiteDefinitions"
import {
  isKnownOrStaleObservation,
  staleObservation,
  type EvidenceRef,
} from "~/services/amounts/balance"
import { observedBooleanSchema } from "~/services/amounts/budgets"
import { OBSERVATION_STATUSES } from "~/services/amounts/financialConstants"
import type { AccountSubscriptionSummary, SiteAccount } from "~/types"
import type { DeepPartial } from "~/types/utils"

/** Capture at the response that supplied the flag, independently of quota reads. */
export function subscriptionActivation(
  isActive: boolean | undefined,
  source: EvidenceRef,
  observedAt: number,
) {
  return {
    isActive,
    activation:
      isActive === undefined
        ? undefined
        : {
            status: OBSERVATION_STATUSES.Known,
            value: isActive,
            source,
            observedAt,
          },
  }
}

/** A legacy flag or a malformed observation has no reliable clock. */
export function readSubscriptionActivation(
  raw: DeepPartial<AccountSubscriptionSummary>,
) {
  if (!raw.activation) return undefined
  const observation = observedBooleanSchema.safeParse(raw.activation).data
  return isKnownOrStaleObservation(observation) &&
    observation.observedAt > 0 &&
    Number.isFinite(new Date(observation.observedAt).getTime()) &&
    (raw.isActive === undefined || observation.value === raw.isActive)
    ? observation
    : undefined
}

/** v4.13 could keep another plan's summary when replacing the allowance. */
export function isUnboundSharedChatSummary(
  siteType: SiteAccount["site_type"],
  summary: AccountSubscriptionSummary | undefined,
) {
  return (
    !!summary &&
    !summary.activationPlanId &&
    !summary.activation &&
    !summary.status &&
    getAccountSiteDefinition(siteType)?.adapterFamily ===
      ACCOUNT_SITE_ADAPTER_FAMILIES.SharedChat
  )
}

/** Apply only after refresh admission. Missing flags retain their original evidence. */
export function acceptSubscriptionActivation(
  previous: AccountSubscriptionSummary | undefined,
  incoming: DeepPartial<AccountSubscriptionSummary> | undefined,
) {
  // No response keeps historical evidence. A replacement summary must
  // match the previous plan before it can reuse an identified flag.
  const switched =
    !!incoming && incoming.activationPlanId !== previous?.activationPlanId
  // Resolve the name before handling a fresh flag. Both write paths use this
  // decision even if the response omitted the name but supplied activation.
  const summary = incoming?.activationPlanId
    ? {
        ...incoming,
        name: incoming.name ?? (switched ? undefined : previous?.name),
      }
    : incoming
  const activation = incoming && readSubscriptionActivation(incoming)
  if (activation || typeof incoming?.isActive === "boolean")
    return {
      ...summary,
      isActive: activation?.value ?? incoming?.isActive,
      activation,
    }
  if (switched)
    return { ...summary, isActive: undefined, activation: undefined }
  // A failed read can retain a name even when there was never a flag.
  const retainedName =
    !incoming && previous?.nameObserved ? { nameObserved: false } : undefined
  if (!previous || previous.isActive === undefined)
    return summary ? { ...summary, activation: undefined } : retainedName
  return {
    ...retainedName,
    ...summary,
    activationPlanId: previous.activationPlanId,
    isActive: previous.isActive,
    activation: previous.activation && staleObservation(previous.activation),
  }
}
