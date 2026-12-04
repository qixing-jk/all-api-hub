import {
  MODEL_LIST_BILLING_MODES,
  type ModelListBillingMode,
} from "~/features/ModelList/pricing/billingModes"
import {
  MODEL_DISPLAY_FACT_TYPES,
  type ModelPresentation,
  type ModelPublishedGroupRate,
} from "~/services/models/modelDisplayFacts"

/** Finds groups with published rates matching the current billing filter. */
export function getPublishedRateGroups(
  presentation: ModelPresentation | undefined,
  mode: ModelListBillingMode,
  freeOnly: boolean,
) {
  const groups = new Set<string>()
  for (const section of presentation?.sections ?? []) {
    for (const fact of section.facts) {
      if (fact.type !== MODEL_DISPLAY_FACT_TYPES.PriceTable) continue
      for (const entry of fact.entries) {
        if (!entry.groupId) continue
        if ("quota" in entry) {
          const { unit } = entry.quota
          if (
            freeOnly &&
            ("tokenRates" in entry.quota
              ? entry.quota.conditional ||
                entry.quota.tokenRates.input?.amount !== 0 ||
                entry.quota.tokenRates.output?.amount !== 0 ||
                Object.values(entry.quota.tokenRates).some(
                  (rate) => rate && rate.amount !== 0,
                )
              : entry.quota.amount !== 0)
          )
            continue
          if (
            mode === MODEL_LIST_BILLING_MODES.ALL ||
            (unit === "request" &&
              mode === MODEL_LIST_BILLING_MODES.PER_CALL) ||
            (unit === "token" && mode === MODEL_LIST_BILLING_MODES.TOKEN_BASED)
          )
            groups.add(entry.groupId)
        } else if (
          mode !== MODEL_LIST_BILLING_MODES.PER_CALL &&
          (!freeOnly ||
            (!entry.conditional &&
              !entry.rulesUnavailable &&
              entry.rates.input?.amount === 0 &&
              entry.rates.output?.amount === 0 &&
              Object.values(entry.rates).every(
                (rate) =>
                  !rate || (rate.amount === 0 && !rate.unverifiedReason),
              )))
        ) {
          groups.add(entry.groupId)
        }
      }
    }
  }
  return groups
}

/** Keeps the selected public rates visible without creating an account price quote. */
export function selectPublishedGroupRates(
  presentation: ModelPresentation,
  groups: readonly string[],
): ModelPresentation {
  const selection = new Set(groups)
  const ratesByGroup = new Map<string, ModelPublishedGroupRate>()
  const sections = presentation.sections?.flatMap((section) => {
    const facts = section.facts.flatMap((fact): typeof section.facts => {
      if (fact.type !== MODEL_DISPLAY_FACT_TYPES.PriceTable) return [fact]
      const entries = fact.entries.filter(
        (entry) => entry.groupId === undefined || selection.has(entry.groupId),
      )
      for (const entry of entries) {
        const { groupId, label } = entry
        if (groupId && !ratesByGroup.has(groupId)) {
          ratesByGroup.set(groupId, {
            groupId,
            group: label,
            ...("quota" in entry
              ? entry.quota
              : { rates: entry.rates, conditional: entry.conditional }),
          })
        }
      }
      return entries.length ? [{ ...fact, entries }] : []
    })
    return facts.length ? [{ ...section, facts }] : []
  })
  const reference = presentation.publishedRate
  const publishedRate =
    reference?.groupId && selection.has(reference.groupId)
      ? reference
      : groups
          .map((group) => ratesByGroup.get(group))
          .find((rate) => rate !== undefined)
  return { ...presentation, publishedRate, sections }
}
