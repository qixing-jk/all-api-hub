import type { TFunction } from "i18next"

import type { AccountKeyResourceFacts } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  POINTS_KEY_FIELDS as fields,
  POINTS_KEY_STRATEGIES as strategies,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"

import {
  KEY_RESOURCE_FACT_LAYOUTS as layouts,
  type KeyResourceFact,
} from "./keyResourceCard"

const preferences = {
  Price: "price_first",
  Stability: "stability_first",
} as const

/** Keep model counts visible in both inventories and disclose the full scope on demand. */
export function qulinkCardFacts(facts: AccountKeyResourceFacts, t: TFunction) {
  const text = (id: string) => {
    const field = facts.fields.find((f) => f.fieldId === id)
    return field?.kind === "text" ? field.value : undefined
  }
  const strategy = text(fields.Strategy)
  const preference = text(fields.Preference)
  const route =
    strategy === strategies.Marketplace
      ? [
          t("keyManagement:native.editor.qulinkMarketplace"),
          preference === preferences.Price
            ? t("keyManagement:keyDetails.priceFirst")
            : preference === preferences.Stability
              ? t("keyManagement:keyDetails.stabilityFirst")
              : undefined,
        ]
      : strategy === strategies.Fixed
        ? [t("keyManagement:keyDetails.fixedProvider"), text(fields.Choice)]
        : []
  const models = facts.runtimeKey?.modelAccess.allowedModelIds
  const label = t("keyManagement:keyDetails.models")
  const summary: KeyResourceFact[] = []
  if (route.length)
    summary.push({
      id: fields.Route,
      layout: layouts.Stacked,
      label: t("keyManagement:native.editor.qulinkRoute"),
      value: route.filter(Boolean).join(" · "),
    })
  summary.push({
    id: "modelCount",
    label,
    value: models
      ? t("keyManagement:keyDetails.modelCount", { count: models.length })
      : t("common:labels.notAvailable"),
  })
  const details: KeyResourceFact[] = models?.length
    ? [
        {
          id: fields.Models,
          label,
          value: models.join(", "),
          layout: layouts.Scrollable,
        },
      ]
    : []
  return { summary, details }
}
