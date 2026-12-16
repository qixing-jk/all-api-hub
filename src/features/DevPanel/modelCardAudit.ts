import {
  AUDIT_KINDS,
  AUDIT_SOURCES,
  AUDIT_STATUS,
  AUDIT_VERSION,
  type AuditRow,
} from "~/services/modelPricing/audit/report"
import { scanPricingPacket } from "~/services/modelPricing/audit/scan"

import { auditPackets } from "./auditPackets"
import { PRICING_SAMPLES } from "./modelCardPricingPackets"
import { modelCardFixtures, type ModelCardSample } from "./modelCardScenarios"

/** Only offer the demo for samples with a matching audit mutation. */
export function canSimulatePricingDrift(fixture: ModelCardSample) {
  return fixture === PRICING_SAMPLES.Route || fixture === PRICING_SAMPLES.Plaza
}

/** Drift is injected into throwaway packets, before parsing and projection. */
export function samplePricingPackets(
  fixture: ModelCardSample,
  simulate = false,
): Record<string, unknown> {
  const packets = auditPackets[fixture]
  if (!simulate) return packets
  if (fixture === PRICING_SAMPLES.Route) {
    const { groups } = auditPackets.route[AUDIT_SOURCES.Groups]
    return {
      ...packets,
      [AUDIT_SOURCES.Groups]: {
        groups: groups.map((row, i) =>
          i
            ? row
            : { ...row, priceCacheWrite24hTokens: 0, pricePer1kTokens: 1 },
        ),
      },
    }
  }
  if (fixture === PRICING_SAMPLES.Plaza) {
    const { groups } = auditPackets.sub2api[AUDIT_SOURCES.Plaza]
    return {
      ...packets,
      [AUDIT_SOURCES.Plaza]: {
        groups: groups.map((group, i) =>
          i
            ? group
            : {
                ...group,
                models: group.models.map((model) => ({
                  ...model,
                  pricing: {
                    ...model.pricing,
                    cache_write_24h_price: 0,
                    max_reasoning_effort_multiplier: 1,
                  },
                })),
              },
        ),
      },
    }
  }
  return packets
}

/** A declaration check only. Offline lint additionally verifies the consumer by replay. */
export function auditModelCardSamples(
  ids: readonly ModelCardSample[],
  simulate = false,
): AuditRow[] {
  return ids.flatMap((fixture): AuditRow[] => {
    const { site } = modelCardFixtures[fixture]
    const entries = Object.entries(samplePricingPackets(fixture, simulate))
    if (!entries.length)
      return [
        {
          v: AUDIT_VERSION,
          site,
          source: AUDIT_SOURCES.Catalog,
          fixture,
          code: AUDIT_STATUS.NoPricing,
          path: "",
          kind: AUDIT_KINDS.Fixture,
          count: 1,
          reason: fixture === "routerpark" ? "disabled" : "ids-only",
        },
      ]
    return entries.flatMap(([source, body]) =>
      scanPricingPacket(site, source, body).map((row) => ({ ...row, fixture })),
    )
  })
}
