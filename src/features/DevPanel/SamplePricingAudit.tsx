import { useMemo, useState } from "react"

import { PricingFieldAudit } from "~/features/ModelList/pricing/PricingFieldAudit"

import {
  auditModelCardSamples,
  canSimulatePricingDrift,
} from "./modelCardAudit"
import type { ModelCardSample } from "./modelCardScenarios"

/** Only developer builds load raw-field diagnostics for the selected preview. */
export function SamplePricingAudit({
  samples,
}: {
  samples: readonly ModelCardSample[]
}) {
  const [simulationEnabled, setSimulationEnabled] = useState(false)
  const canSimulate = samples.some(canSimulatePricingDrift)
  const simulate = canSimulate && simulationEnabled
  const audit = useMemo(
    () => auditModelCardSamples(samples, simulate),
    [samples, simulate],
  )
  return (
    <PricingFieldAudit
      rows={audit}
      fixture
      simulate={simulate}
      onSimulate={
        canSimulate ? () => setSimulationEnabled((value) => !value) : undefined
      }
    />
  )
}
