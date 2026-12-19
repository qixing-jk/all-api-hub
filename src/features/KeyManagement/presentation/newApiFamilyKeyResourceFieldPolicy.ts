import { type ResourceFieldPresentation } from "~/features/ResourceEditor/model/resourceFieldPolicy"
import {
  RESOURCE_FIELD_TYPES,
  type ResourceFieldDescriptor,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  POINTS_KEY_FIELDS,
  POINTS_KEY_STRATEGIES as strategies,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"

import {
  ACCOUNT_KEY_AUTOMATIC_NAME_KINDS,
  type AccountKeyResourceFieldConfiguration,
} from "./accountKeyResourceEditorPresentation"
import { laozhangDeploymentFields } from "./laozhangKeyResourceFieldPolicy"
import {
  expiry,
  group,
  groupNamePolicy,
  ips,
  issues,
  models,
  name,
  quota,
  quotaField,
} from "./nativeKeyResourceFieldPrimitives"
import { rixApiDeploymentFields } from "./rixApiKeyResourceFieldPolicy"

export const buildNewApiFamilyFields = (
  descriptors: readonly ResourceFieldDescriptor[],
): AccountKeyResourceFieldConfiguration => {
  const descriptorsById = new Map(
    descriptors.map((descriptor) => [descriptor.fieldId, descriptor]),
  )

  const pointsRoute = descriptorsById.get(POINTS_KEY_FIELDS.Route)
  if (pointsRoute?.type === RESOURCE_FIELD_TYPES.Select) {
    return {
      automaticName: { kind: ACCOUNT_KEY_AUTOMATIC_NAME_KINDS.Fixed },
      fields: [
        name,
        {
          fieldId: POINTS_KEY_FIELDS.Route,
          section: "basic",
          order: 10,
          renderer: RESOURCE_FIELD_TYPES.Select,
          resolveLabel: (t) => t("keyManagement:native.editor.qulinkRoute"),
          optionLabelResolvers: {
            [strategies.Marketplace]: (t) =>
              t("keyManagement:native.editor.qulinkMarketplace"),
          },
          resolveOptionFallback: (t, id = "") => {
            const facts = pointsRoute.options.find(
              (option) => option.value === id,
            )?.facts
            return typeof facts?.modelCount === "number"
              ? `${facts.code} · ${t("keyManagement:keyDetails.modelCount", { count: facts.modelCount })} (${id.slice(-6)})`
              : id
          },
          issueLabelResolvers: issues,
        },
        { ...models(POINTS_KEY_FIELDS.Models), section: "basic", order: 20 },
        ...quotaField(
          POINTS_KEY_FIELDS.Cap,
          POINTS_KEY_FIELDS.Unlimited,
          (t) => t("keyManagement:native.editor.qulinkCap"),
          undefined,
          null,
        ),
      ],
    }
  }
  const candidateFields: ResourceFieldPresentation[] = [
    name,
    group("group", false, true),
    ...(descriptorsById.has("quotaUsd")
      ? quota("quotaUsd", "unlimited_quota")
      : quotaField(
          "quota",
          "unlimited_quota",
          (t) => t("keyManagement:financial.nativeQuota"),
          undefined,
          (t) => t("keyManagement:financial.nativeQuota"),
        )),
    expiry,
    {
      fieldId: "model_limits_enabled",
      section: "advanced",
      order: 0,
      renderer: RESOURCE_FIELD_TYPES.Boolean,
      resolveLabel: (t) => t("keyManagement:dialog.modelLimits"),
      issueLabelResolvers: issues,
    },
    {
      ...models("model_limits"),
      visibleWhen: (values) => values.model_limits_enabled === true,
    },
    ips("allow_ips"),
    ...rixApiDeploymentFields(issues),
    ...laozhangDeploymentFields(issues),
  ]

  const fields = candidateFields
    .filter((field) => descriptorsById.has(field.fieldId))
    .map((field) =>
      field.renderer === RESOURCE_FIELD_TYPES.Select
        ? {
            ...field,
            resolveNullableOptionLabel: descriptorsById.get(field.fieldId)
              ?.nullable
              ? field.resolveNullableOptionLabel
              : undefined,
          }
        : field,
    )

  return {
    automaticName: groupNamePolicy("group"),
    fields,
  }
}
