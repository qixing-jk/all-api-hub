import { SITE_TYPES } from "~/constants/siteType"
import {
  accountBalanceObservation,
  accountBalanceScope,
} from "~/services/accounts/balanceSnapshot"
import { balancePosition } from "~/services/amounts/balance"
import { addDecimal, parseDecimal } from "~/services/amounts/decimal"
import {
  BALANCE_LABEL_KEYS,
  BALANCE_RELATIONS,
  BALANCE_VALIDITY_KINDS,
  EVIDENCE_KINDS,
  FINANCIAL_ENUMERATION,
} from "~/services/amounts/financialConstants"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { isRecord } from "~/utils/core/object"

import {
  WORKBUDDY_CREDITS,
  WORKBUDDY_ENDPOINTS,
  WORKBUDDY_PACKAGE_STATUS,
} from "./constants"

const MAX_DATE_TIMESTAMP_MS = 8_640_000_000_000_000
const TOTAL_POSITION_ID = "credits"

const groupLabels = new Map([
  ["plan_base", BALANCE_LABEL_KEYS.PlanBase],
  ["plan_bonus", BALANCE_LABEL_KEYS.PlanBonus],
  ["addon", BALANCE_LABEL_KEYS.AddOn],
  ["benefit", BALANCE_LABEL_KEYS.Reward],
  ["model_exclusive", BALANCE_LABEL_KEYS.ModelExclusive],
])

/** Merge both package types ending at the same instant, only when all active rows are understood. */
function nextExpiry(packages: unknown, now: number) {
  if (!Array.isArray(packages)) return
  let next: { at: number; value: string } | undefined
  for (const pkg of packages) {
    if (!isRecord(pkg)) return
    if (
      pkg.Status === WORKBUDDY_PACKAGE_STATUS.Expired ||
      pkg.Status === WORKBUDDY_PACKAGE_STATUS.UsedUp
    )
      continue
    // Annual plans reset monthly. The package balance can include future cycles.
    const multipleCycles = Number(pkg.TotalCycles) > 1
    const precise = pkg.CycleCapacityRemainPrecise
    const remaining =
      precise == null || precise === "" ? pkg.CycleCapacityRemain : precise
    const hasCycle =
      multipleCycles || pkg.CycleEndTime != null || remaining != null
    const value = parseDecimal(hasCycle ? remaining : pkg.CapacityRemain)
    if (value === undefined) return
    if (Number(value) <= 0) continue
    if (multipleCycles && pkg.CycleEndTime == null) return
    const at = Number(pkg.CycleEndTime ?? pkg.DeductionEndTime)
    if (!Number.isSafeInteger(at) || at <= 0 || at > MAX_DATE_TIMESTAMP_MS)
      return
    if (at <= now) continue
    if (!next || at < next.at) next = { at, value }
    else if (at === next.at) next.value = addDecimal(next.value, value)
  }
  return next
}

/** The total, groups and expiring subset overlap. Only the total is a wallet. */
export function buildWorkBuddyBalance(
  request: ApiServiceRequest,
  total: string,
  groups: unknown,
  packages: unknown,
) {
  const scope = accountBalanceScope(request)
  const observedAt = Date.now()
  const common = { scope, observedAt, asset: WORKBUDDY_CREDITS }
  const source = {
    adapter: SITE_TYPES.WORKBUDDY,
    operation: WORKBUDDY_ENDPOINTS.Summary,
    contractVersion: "1",
    kind: EVIDENCE_KINDS.Reported,
  } as const
  const positions = [
    balancePosition({
      ...common,
      id: TOTAL_POSITION_ID,
      value: total,
      source: { ...source, inputs: ["TotalCredits"] },
    }),
  ]
  const component = {
    ...common,
    parentId: TOTAL_POSITION_ID,
    relation: BALANCE_RELATIONS.Component,
  }
  if (Array.isArray(groups)) {
    for (const [kind, labelKey] of groupLabels) {
      const matches = groups.filter(
        (group) => isRecord(group) && group.Kind === kind,
      )
      const value =
        matches.length === 1
          ? parseDecimal(matches[0].CycleRemainCapacity)
          : undefined
      if (value === undefined || value === "0") continue
      positions.push(
        balancePosition({
          ...component,
          id: kind,
          labelKey,
          value,
          source: {
            ...source,
            inputs: ["CreditGroups", kind, "CycleRemainCapacity"],
          },
        }),
      )
    }
  }
  const expiry = nextExpiry(packages, observedAt)
  if (expiry)
    positions.push(
      balancePosition({
        ...component,
        id: "next-expiry",
        labelKey: BALANCE_LABEL_KEYS.ExpiringCredits,
        value: expiry.value,
        validity: { kind: BALANCE_VALIDITY_KINDS.Expires, at: expiry.at },
        source: {
          ...source,
          kind: EVIDENCE_KINDS.Derived,
          inputs: [
            WORKBUDDY_ENDPOINTS.PaidPackages,
            WORKBUDDY_ENDPOINTS.FreePackages,
            "Accounts.Status",
            "Accounts.TotalCycles",
            "Accounts.CycleCapacityRemainPrecise",
            "Accounts.CycleCapacityRemain",
            "Accounts.CycleEndTime",
            "Accounts.CapacityRemain",
            "Accounts.DeductionEndTime",
          ],
        },
      }),
    )
  return accountBalanceObservation(
    scope,
    positions,
    observedAt,
    FINANCIAL_ENUMERATION.Complete,
  )
}
