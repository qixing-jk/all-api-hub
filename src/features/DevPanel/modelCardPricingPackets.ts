import { imagePricing } from "./modelCardProtocolResponses"
import {
  bananaGroupOptions,
  bananaModels,
  meterGroups,
  meterModels,
  sub2Api,
} from "./modelCardResponses"
import type { ModelCardSample } from "./modelCardScenarios"

export const PRICING_SAMPLES = {
  Route: "route",
  Meters: "meters",
  Plaza: "sub2api",
  Image: "sub-image",
  Missing: "sub-missing",
  Ids: "sub-ids",
} as const satisfies Record<string, ModelCardSample>

// Both card loaders and offline checks must start from these wire fixtures.
export const routerPackets = {
  [PRICING_SAMPLES.Route]: { models: bananaModels, groups: bananaGroupOptions },
  [PRICING_SAMPLES.Meters]: { models: meterModels, groups: meterGroups },
}
export const stationPackets = {
  [PRICING_SAMPLES.Plaza]: sub2Api,
  [PRICING_SAMPLES.Image]: imagePricing,
  [PRICING_SAMPLES.Missing]: sub2Api,
  [PRICING_SAMPLES.Ids]: sub2Api,
}
