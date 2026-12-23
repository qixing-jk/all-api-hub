import { DEFAULT_AUTO_PROVISION_KEY_NAME } from "~/services/accounts/keys/accountKeyNames"
import type { AccountKeyResourceEditorDefinition } from "~/services/apiAdapters/accountKeyResources/definition"
import type { AccountKeyCreationIntent } from "~/services/apiAdapters/contracts/accountKeyResource"
import {
  RESOURCE_FIELD_ISSUE_CODES as issues,
  RESOURCE_FIELD_TYPES as types,
  type ResourceValidationResult,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  POINTS_KEY_CAP_SCOPES as caps,
  POINTS_KEY_FIELDS as fields,
  POINTS_KEY_NAME_MAX_LENGTH,
  POINTS_KEY_STRATEGIES as strategies,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"
import {
  POINTS_KEY_ASSET,
  type QulinkRoute,
} from "~/services/apiService/newApiFamily/variants/qulinkKeys"

const DEFAULT_CAP = 100

type Creation = {
  name: string
  asset: typeof POINTS_KEY_ASSET
  models: string[]
  capScope: (typeof caps)[keyof typeof caps]
  cap: number | null
} & (
  | { strategy: typeof strategies.Marketplace }
  | {
      strategy: typeof strategies.Fixed
      routeChoice: string
      billingMode: "auto"
      sticky: true
      fallback: false
    }
)
export type PointsKeyEdit = { name: string } | { enabled: boolean }
const invalid = (fieldId: string): ResourceValidationResult => ({
  valid: false,
  issues: [{ fieldId, code: issues.InvalidValue }],
})

/** The console only accepts name changes after creation. */
export function renamePointsKey(
  name: string,
): AccountKeyResourceEditorDefinition<PointsKeyEdit> {
  return {
    fields: [{ fieldId: fields.Name, type: types.Text, required: true }],
    initialValues: { [fields.Name]: name },
    validate: ({ [fields.Name]: value }) =>
      typeof value === "string" &&
      value.trim() &&
      [...value.trim()].length <= POINTS_KEY_NAME_MAX_LENGTH
        ? { valid: true }
        : invalid(fields.Name),
    buildCommand: (values) => ({ name: String(values[fields.Name]).trim() }),
  }
}

/** Mirror the points console's all-provider selection, model scope and 100 point lifetime cap. */
export function createPointsKeyEditor(
  { routes, maxPoints }: { routes: QulinkRoute[]; maxPoints: number },
  intent?: AccountKeyCreationIntent,
): AccountKeyResourceEditorDefinition<Creation> {
  const rename = renamePointsKey(
    intent?.nameHint?.trim() || DEFAULT_AUTO_PROVISION_KEY_NAME,
  )
  const all = [...new Set(routes.flatMap((route) => route.models))].sort()
  const available = (route: unknown) =>
    route === strategies.Marketplace
      ? all
      : (routes.find((r) => r.id === route)?.models ?? [])
  const initialRoute = intent?.preferredGroup?.trim() || strategies.Marketplace
  const options = (ids: string[]) => ids.map((value) => ({ value }))
  return {
    fields: [
      ...rename.fields,
      {
        fieldId: fields.Route,
        type: types.Select,
        required: true,
        options: [
          { value: strategies.Marketplace },
          ...routes.map((r) => ({
            value: r.id,
            ...(routes.some(
              (other) =>
                other.id !== r.id && other.public_code === r.public_code,
            )
              ? { facts: { code: r.public_code, modelCount: r.models.length } }
              : { displayLabel: r.public_code || r.id }),
          })),
        ],
      },
      {
        fieldId: fields.Models,
        type: types.MultiSelect,
        required: true,
        options: options(all),
        optionLoader: {
          dependsOn: [fields.Route],
          selectAllOnDependencyChange: true,
        },
      },
      { fieldId: fields.Unlimited, type: types.Boolean },
      {
        fieldId: fields.Cap,
        type: types.Number,
        min: 0,
        max: maxPoints,
        step: 0.000001,
      },
    ],
    initialValues: {
      ...rename.initialValues,
      [fields.Route]: initialRoute,
      [fields.Models]: intent?.modelContext
        ? [intent.modelContext.modelId]
        : available(initialRoute),
      [fields.Unlimited]: false,
      [fields.Cap]: Math.min(DEFAULT_CAP, maxPoints),
    },
    loadOptions: async (_field, values) =>
      options(available(values[fields.Route])),
    validate(values) {
      const check = rename.validate(values)
      if (!check.valid) return check
      const models = available(values[fields.Route])
      const selected = values[fields.Models]
      if (
        !Array.isArray(selected) ||
        !selected.length ||
        !selected.every((id) => models.includes(id))
      )
        return invalid(fields.Models)
      if (!values[fields.Unlimited]) {
        const cap = Number(values[fields.Cap])
        if (!(cap > 0 && cap <= maxPoints)) return invalid(fields.Cap)
      }
      return { valid: true }
    },
    buildCommand: (values) => ({
      name: String(values[fields.Name]).trim(),
      asset: POINTS_KEY_ASSET,
      models: [...(values[fields.Models] as string[])].sort(),
      capScope: values[fields.Unlimited] ? caps.Unlimited : caps.Total,
      cap: values[fields.Unlimited] ? null : Number(values[fields.Cap]),
      ...(values[fields.Route] === strategies.Marketplace
        ? { strategy: strategies.Marketplace }
        : {
            strategy: strategies.Fixed,
            routeChoice: String(values[fields.Route]),
            billingMode: "auto" as const,
            sticky: true as const,
            fallback: false as const,
          }),
    }),
  }
}
