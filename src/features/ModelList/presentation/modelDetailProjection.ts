import {
  MODEL_GROUP_ACCESS_STATES,
  type ModelGroupContext,
} from "~/features/ModelList/groups/groupContext"
import type { ModelPricing } from "~/services/modelList/pricingModel"
import type { CalculatedPrice } from "~/services/models/utils/modelPricing"

export interface ModelDetailOptions {
  groupContext: ModelGroupContext
  showGroupDetails: boolean
  showEndpointTypes: boolean
  showPricingDetails: boolean
  /** Standalone drawers default to the same gate for quotes and rates. */
  showQuoteDetails?: boolean
}

/** Resolve usable detail data for both model cards and standalone drawers. */
export function projectModelDetails(
  model: ModelPricing,
  price: CalculatedPrice,
  options: ModelDetailOptions,
) {
  const { accessState, usableGroups, supportedGroups } = options.groupContext
  const endpoints = model.supported_endpoint_types
  const showQuote = options.showQuoteDetails ?? options.showPricingDetails
  let groups
  if (
    options.showGroupDetails &&
    accessState !== MODEL_GROUP_ACCESS_STATES.NOT_APPLICABLE
  ) {
    const usable = new Set(usableGroups)
    groups = {
      usableGroups,
      supportedOnlyGroups: supportedGroups.filter(
        (group) => !usable.has(group),
      ),
    }
  }
  return {
    groups,
    showPricingDetails: options.showPricingDetails,
    endpointTypes:
      options.showEndpointTypes && endpoints?.some((value) => value.trim())
        ? endpoints
        : undefined,
    quote:
      showQuote && price.isComparisonActive !== false ? price.quote : undefined,
  }
}

export type ModelDetails = ReturnType<typeof projectModelDetails>

/** The disclosure and its body must agree on whether there is any content. */
export function visibleModelDetails(details: ModelDetails) {
  const { groups, endpointTypes, quote, showPricingDetails } = details
  return groups || endpointTypes || quote || showPricingDetails
    ? details
    : undefined
}
