import { SITE_TYPES } from "~/constants/siteType"
import {
  BUDGET_LIMIT_STATES,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import {
  keyBudgetFact,
  keyProtocolAmount,
  keyRestrictionScope,
} from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import type {
  AccountKeyFactContext,
  AccountKeyResourceProviderFacts,
} from "~/services/apiAdapters/accountKeyResources/definition"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure as mapFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import { accountKeyDefaultScopes } from "~/services/apiAdapters/accountKeyResources/scopeInventory"
import {
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES,
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS as resolution,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  POINTS_KEY_CAP_SCOPES as caps,
  POINTS_KEY_FIELDS,
  POINTS_KEY_STRATEGIES,
} from "~/services/apiAdapters/newApi/keys/qulinkKeyFields"
import { QULINK_POINTS_ASSET } from "~/services/apiService/newApiFamily/quotaAsset"
import {
  POINTS_KEY_ACTIONS as actions,
  getPointsRoutes,
  isPointsKeyId,
  listPointsKeys,
  pointsKeyAction,
  type QulinkKey,
} from "~/services/apiService/newApiFamily/variants/qulinkKeys"
import type { ApiServiceRequest } from "~/services/apiTransport/type"

import { ACCOUNT_SCOPE_KEY } from "./accountKeyIdentity"
import { requestWithOptions } from "./accountKeyInventory"
import {
  createPointsKeyEditor,
  renamePointsKey,
  type PointsKeyEdit,
} from "./qulinkEditor"

/** Project the native model scope and lifetime points budget without revealing a secret. */
function facts(
  key: QulinkKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts {
  const createdAt = Date.parse(key.created ?? "")
  const fields: AccountKeyResourceProviderFacts["fields"][number][] = []
  if (key.models)
    fields.push({
      fieldId: POINTS_KEY_FIELDS.Models,
      kind: "list",
      value: key.models,
    })
  for (const fieldId of [
    POINTS_KEY_FIELDS.Strategy,
    POINTS_KEY_FIELDS.Preference,
    POINTS_KEY_FIELDS.Choice,
  ] as const) {
    const value = key[fieldId]
    if (value) fields.push({ fieldId, kind: "text", value })
  }
  return {
    ref,
    displayName: key.name,
    maskedLabel: key.hint,
    status: key.enabled ? statuses.Enabled : statuses.Disabled,
    detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
    runtimeSecret: undefined,
    runtimeKey: {
      secretAvailable: key.secretAvailable,
      createdAt: Number.isFinite(createdAt) ? createdAt : undefined,
      baseUrl: "https://qulink.cyou/v1",
      modelAccess: {
        groups:
          key.strategy === POINTS_KEY_STRATEGIES.Fixed && key.routeChoice
            ? [key.routeChoice]
            : null,
        allowedModelIds: key.models,
        suggestedModelIds: [],
      },
    },
    fields,
    displayFacts: [
      keyBudgetFact(ref, context, {
        fieldId: "remainingQuota",
        operation: "points/keys",
        asset: QULINK_POINTS_ASSET,
        limitState:
          key.capScope === caps.Unlimited
            ? BUDGET_LIMIT_STATES.Unlimited
            : key.cap !== null
              ? BUDGET_LIMIT_STATES.Finite
              : BUDGET_LIMIT_STATES.Unknown,
        limit: key.cap ?? undefined,
        remaining: keyProtocolAmount(key.remainingScopeMicro, key.scale),
        used: keyProtocolAmount(key.spentTotalMicro, key.scale),
        scope: keyRestrictionScope({ models: key.models }),
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      }),
    ],
    actions: { canDelete: true, canUpdate: true },
  }
}

const checkedId = (id: string) => {
  if (!isPointsKeyId(id)) throw new Error("invalid_points_key_id")
  return id
}

/** Refresh the requested key from the account inventory before an edit. */
async function readKey(request: ApiServiceRequest, id: string) {
  const key = (await listPointsKeys(request)).find((k) => k.id === id)
  if (!key) throw new Error("points_key_not_found")
  return key
}

export const qulinkKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.QULINK,
  requiresFreshUpdateDetail: () => false,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  requiresCookiePage: true,
  defaultCreation: ACCOUNT_KEY_DEFAULT_CREATION_POLICIES.EditorDefaults,
  openConfig: async (input) => input,
  listScopes: async (config) =>
    accountKeyDefaultScopes(ACCOUNT_SCOPE_KEY, config),
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: checkedId,
  decodeLocator: checkedId,
  locatorFromListItem: (key: QulinkKey) => key.id,
  locatorFromDetail: (key: QulinkKey) => key.id,
  toListFacts: facts,
  toDetailFacts: facts,
  list: async (config, _scope, _query, options) => ({
    items: await listPointsKeys(requestWithOptions(config, options)),
  }),
  get: async (config, _scope, id, options) =>
    readKey(requestWithOptions(config, options), id),
  runtimeKey: {
    resolve: async (config, ref, options) => {
      const request = requestWithOptions(config, options)
      try {
        // Resolution can run in a new session with only an opaque reference.
        const keyId = checkedId(ref.resourceId)
        if ((await readKey(request, keyId)).secretAvailable === false)
          return { kind: resolution.Unavailable }
        const secret = await pointsKeyAction(request, actions.Reveal, {
          keyId,
        })
        if (typeof secret !== "string") throw new Error("missing_points_secret")
        return { kind: resolution.Resolved, secret }
      } catch (error) {
        return { kind: resolution.Unavailable, failure: mapFailure(error) }
      }
    },
  },
  statusActions: {
    enable: {
      available: (key) => !key.enabled,
      buildCommand: () => ({ enabled: true }),
    },
    disable: {
      available: (key) => key.enabled,
      buildCommand: () => ({ enabled: false }),
    },
  },
  createEditor: async (config, _scope, options, _inventory, intent) =>
    createPointsKeyEditor(
      await getPointsRoutes(requestWithOptions(config, options)),
      intent,
    ),
  editEditor: (_config, _scope, key) => renamePointsKey(key.name),
  create: (config, _scope, command, options) =>
    runNativeResourceMutation({
      request: requestWithOptions(config, options),
      mapFailure,
      execute: async (request) => {
        const detail = await pointsKeyAction(request, actions.Create, command)
        if (!detail || typeof detail === "string")
          throw new Error("missing_points_key")
        return { detail }
      },
    }),
  update: (config, _scope, { baseline }, command: PointsKeyEdit, options) =>
    runNativeResourceMutation({
      request: requestWithOptions(config, options),
      mapFailure,
      execute: async (request) => {
        await pointsKeyAction(
          request,
          "enabled" in command ? actions.Status : actions.Rename,
          { keyId: baseline.id, ...command },
        )
        // Rename and status receipts only confirm the field written by this operation.
        return readKey(request, baseline.id)
      },
    }),
  delete: (config, _scope, keyId, options) =>
    runNativeResourceMutation({
      request: requestWithOptions(config, options),
      mapFailure,
      execute: async (request) => {
        await pointsKeyAction(request, actions.Delete, { keyId })
      },
    }),
  mapFailure,
})
