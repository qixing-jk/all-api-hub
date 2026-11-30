import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { UNRESTRICTED_RUNTIME_KEY_MODEL_ACCESS } from "~/services/accounts/keys/runtimeKeyModelAccess"
import {
  ROUTERPARK_DISPLAY_NAME,
  ROUTERPARK_OPENAI_BASE_URL,
} from "~/services/accountSiteDefinitions/identifiers"
import {
  ASSET_KINDS,
  BUDGET_LIMIT_STATES,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import {
  keyBudgetFact,
  keyProtocolAmount,
} from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import type {
  AccountKeyFactContext,
  AccountKeyResourceProviderFacts,
} from "~/services/apiAdapters/accountKeyResources/definition"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import { classifyResourceChangedMutation } from "~/services/apiAdapters/accountKeyResources/operationErrors"
import {
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failures,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  ROUTERPARK_CENTS_PER_USD,
  ROUTERPARK_ENDPOINTS,
  ROUTERPARK_KEY_STATUSES,
} from "~/services/apiService/routerpark/constants"
import {
  createKey,
  deleteKey,
  fetchKeys,
  updateKey,
  type RouterParkKey,
} from "~/services/apiService/routerpark/keys"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { maskSecretForDisplay } from "~/utils/core/formatters"

import {
  createRouterParkKeyEditor,
  toQuotaPayload,
  type RouterParkKeyCommand,
} from "./keyEditor"
import { ROUTERPARK_KEY_EDITOR_FIELDS as fields } from "./keyResourceFields"

const ACCOUNT_SCOPE_KEY = "account"

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
) => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

const findKey = async (request: ApiServiceRequest, id: string) => {
  const key = (await fetchKeys(request)).find((entry) => entry.id === id)
  if (!key) throw new AccountKeyResourceError({ code: failures.NotFound })
  return key
}

const editableKeyFields = (key: RouterParkKey) => ({
  name: key.name,
  quota: key.quota ?? 0,
  unlimitedQuota: key.unlimitedQuota,
  enabled: key.status === ROUTERPARK_KEY_STATUSES.Active,
})

const desiredKeyFields = (
  command: RouterParkKeyCommand,
  baseline: ReturnType<typeof editableKeyFields>,
) => ({
  name: command.name,
  ...toQuotaPayload(command),
  enabled: command.enabled ?? baseline.enabled,
})

const editableFields = ["name", "quota", "unlimitedQuota", "enabled"] as const

const hasKeyChanges = (command: RouterParkKeyCommand, key: RouterParkKey) => {
  const baseline = editableKeyFields(key)
  const desired = desiredKeyFields(command, baseline)
  return editableFields.some((field) => desired[field] !== baseline[field])
}

/**
 * The console's inventory already returns the full secret, so no reveal step
 * exists; `exhausted` is a derived site state with no user-toggleable flag.
 */
const facts = (
  key: RouterParkKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => ({
  ref,
  displayName: key.name || `Key ${maskSecretForDisplay(key.secret)}`,
  maskedLabel: maskSecretForDisplay(key.secret),
  runtimeSecret: key.secret,
  status:
    key.status === ROUTERPARK_KEY_STATUSES.Active
      ? statuses.Enabled
      : key.status === ROUTERPARK_KEY_STATUSES.Inactive
        ? statuses.Disabled
        : statuses.Unknown,
  runtimeKey: {
    modelAccess: UNRESTRICTED_RUNTIME_KEY_MODEL_ACCESS,
    baseUrl: ROUTERPARK_OPENAI_BASE_URL,
    createdAt: key.createdAt,
  },
  fields: [],
  displayFacts: [
    keyBudgetFact(ref, context, {
      fieldId: fields.Quota,
      operation: ROUTERPARK_ENDPOINTS.Keys,
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      limitState: key.unlimitedQuota
        ? BUDGET_LIMIT_STATES.Unlimited
        : BUDGET_LIMIT_STATES.Finite,
      limit: key.unlimitedQuota
        ? undefined
        : keyProtocolAmount(key.quota, ROUTERPARK_CENTS_PER_USD),
      used: keyProtocolAmount(key.usedQuota, ROUTERPARK_CENTS_PER_USD),
      window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
    }),
  ],
  searchValues: [key.name],
  actions: {
    canUpdate: key.status !== ROUTERPARK_KEY_STATUSES.Exhausted,
    canDelete: true,
  },
})

export const routerParkKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.ROUTERPARK,
  // PATCH is a merge of the fields this editor writes, so the inventory row is
  // enough to detect drift without a separate detail read (it answers 405).
  requiresFreshUpdateDetail: hasKeyChanges,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  defaultCreation: creationPolicies.EditorDefaults,
  openConfig: async (input) => input,
  listScopes: async () => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: ROUTERPARK_DISPLAY_NAME,
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: RouterParkKey) => key.id,
  locatorFromDetail: (key: RouterParkKey) => key.id,
  list: async (config, _scope, _query, options) => {
    const items = await fetchKeys(withSignal(config.request, options))
    return { items, total: items.length }
  },
  get: (config, _scope, id, options) =>
    findKey(withSignal(config.request, options), id),
  toListFacts: facts,
  toDetailFacts: facts,
  runtimeKey: {
    async resolve(config, ref, options) {
      try {
        const key = await findKey(
          withSignal(config.request, options),
          ref.resourceId,
        )
        return key.secret.trim()
          ? { kind: "resolved", secret: key.secret }
          : { kind: "unavailable", failure: { code: failures.Unavailable } }
      } catch (error) {
        return {
          kind: "unavailable",
          failure: mapAccountKeyResourceFailure(error),
        }
      }
    },
  },
  createEditor: async (_config, _scope, _options, _inventory, intent) =>
    createRouterParkKeyEditor(undefined, intent),
  editEditor: (_config, _scope, key) =>
    createRouterParkKeyEditor({
      name: key.name,
      quota: key.quota,
      unlimitedQuota: key.unlimitedQuota,
      status: key.status,
    }),
  create: (config, _scope, command: RouterParkKeyCommand, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        // The inventory re-reads the secret, so the new row is the handoff
        // rather than a one-time dialog.
        const key = await createKey(request, {
          name: command.name,
          ...toQuotaPayload(command),
        })
        return { detail: key }
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  update: (
    config,
    _scope,
    { baseline, current },
    command: RouterParkKeyCommand,
    options,
  ) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const before = editableKeyFields(baseline)
        const latest = editableKeyFields(current)
        const desired = desiredKeyFields(command, before)
        const changedFields = editableFields.filter(
          (field) => desired[field] !== before[field],
        )
        if (!changedFields.length) return current
        const hasConflict = changedFields.some(
          (field) =>
            latest[field] !== before[field] && latest[field] !== desired[field],
        )
        if (hasConflict)
          throw new AccountKeyResourceError({ code: failures.ResourceChanged })
        await updateKey(request, baseline.id, {
          ...(changedFields.includes("name") ? { name: desired.name } : {}),
          ...(changedFields.includes("quota") ||
          changedFields.includes("unlimitedQuota")
            ? { quota: desired.quota, unlimitedQuota: desired.unlimitedQuota }
            : {}),
          ...(changedFields.includes("enabled")
            ? {
                status: desired.enabled
                  ? ROUTERPARK_KEY_STATUSES.Active
                  : ROUTERPARK_KEY_STATUSES.Inactive,
              }
            : {}),
        })
        // The written state is confirmed by re-reading the inventory.
        return findKey(request, baseline.id)
      },
      mapFailure: mapAccountKeyResourceFailure,
      classifyError: classifyResourceChangedMutation,
    }),
  delete: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: (request) => deleteKey(request, id),
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
