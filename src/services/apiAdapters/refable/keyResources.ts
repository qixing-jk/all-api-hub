import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  REFABLE_API_BASE_URL,
  REFABLE_DISPLAY_NAME,
} from "~/services/accountSiteDefinitions/identifiers"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import { subtractDecimal } from "~/services/amounts/decimal"
import {
  ASSET_KINDS,
  BUDGET_LIMIT_STATES,
  BUDGET_WINDOW_KINDS,
} from "~/services/amounts/financialConstants"
import {
  keyBudgetFact,
  keyRestrictionScope,
} from "~/services/apiAdapters/accountKeyResources/budgetFacts"
import type {
  AccountKeyFactContext,
  AccountKeyResourceProviderFacts,
} from "~/services/apiAdapters/accountKeyResources/definition"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS,
  AccountKeyResourceError,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS as factKinds,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
  ACCOUNT_KEY_RESTRICTION_ROLES as restrictionRoles,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceOpenInput,
  type AccountKeyResourceRef,
  type ResourceFailure,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  REFABLE_ENDPOINTS,
  REFABLE_KEY_STATUSES,
} from "~/services/apiService/refable/constants"
import {
  createRefableKey,
  deleteRefableKey,
  fetchRefableKeyOptions,
  fetchRefableKeys,
  setRefableKeyStatus,
  updateRefableKey,
  type RefableKey,
  type RefableKeyOptions,
  type RefableKeyPatch,
} from "~/services/apiService/refable/keys"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { normalizeToMs } from "~/utils/core/formatters"

import { createRefableKeyEditor, type RefableKeyCommand } from "./keyEditor"
import { REFABLE_KEY_FACT_FIELDS as factFields } from "./keyResourceFields"

const ACCOUNT_SCOPE_KEY = "account"

/** The inventory row plus the console catalogue an editor needs. */
type RefableKeyDetail = RefableKey & {
  editorOptions?: RefableKeyOptions
}

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
): ApiServiceRequest => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

const notFound = (): never => {
  throw new AccountKeyResourceError({
    code: failureCodes.NotFound,
  } satisfies ResourceFailure)
}

const toFactStatus = (status: RefableKey["status"]) =>
  status === REFABLE_KEY_STATUSES.Disabled
    ? statuses.Disabled
    : statuses.Enabled

/**
 * The inventory is masked (`key_prefix`) and the console has no reveal route,
 * so rows never project a `runtimeSecret`: plaintext exists only inside a
 * create response, and runtime-key resolution reports it unavailable.
 */
function buildFacts(
  key: RefableKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts {
  const remaining =
    key.quotaLimitUsd === null
      ? undefined
      : subtractDecimal(String(key.quotaLimitUsd), String(key.usedAmountUsd))
  const createdAt = normalizeToMs(key.createdAt)
  const lastUsedAt = key.lastUsedAt && normalizeToMs(key.lastUsedAt)
  return {
    ref,
    detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
    displayName: keyDisplayName(key),
    // `key_prefix` is the console's own mask (`sk-FIXTR`); re-masking it would
    // replace the only identifier the user can match against the console.
    maskedLabel: key.maskedKey,
    // The inventory is masked and the console has no reveal route; plaintext
    // exists only inside a create response.
    runtimeSecret: undefined,
    status: toFactStatus(key.status),
    runtimeKey: {
      modelAccess: {
        groups: key.groupId === null ? [] : [String(key.groupId)],
        // An empty console selection means every model the group serves; it is
        // not an empty allowlist.
        allowedModelIds: key.modelIds.length ? [...key.modelIds] : null,
        suggestedModelIds: [],
      },
      inference: true,
      baseUrl: REFABLE_API_BASE_URL,
      ...(createdAt ? { createdAt } : {}),
    },
    fields: [],
    displayFacts: [
      {
        fieldId: factFields.Group,
        kind: factKinds.Group,
        value:
          key.groupName || (key.groupId === null ? "" : String(key.groupId)),
        emptyValue: "ungrouped" as const,
      },
      ...(key.modelIds.length
        ? [
            {
              fieldId: factFields.Models,
              kind: factKinds.Restriction,
              role: restrictionRoles.Models,
              value: [...key.modelIds],
            },
          ]
        : []),
      ...(key.ipWhitelist.length
        ? [
            {
              fieldId: factFields.IpWhitelist,
              kind: factKinds.Restriction,
              role: restrictionRoles.Ip,
              value: [...key.ipWhitelist],
            },
          ]
        : []),
      keyBudgetFact(ref, context, {
        fieldId: factFields.Quota,
        operation: REFABLE_ENDPOINTS.Keys,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
        // `quota_limit: null` is the console's "no cap on this key" sentinel.
        // The key does not inherit the account balance, so it is unlimited
        // rather than "follows account".
        limitState:
          key.quotaLimitUsd === null
            ? BUDGET_LIMIT_STATES.Unlimited
            : BUDGET_LIMIT_STATES.Finite,
        limit: key.quotaLimitUsd,
        used: key.usedAmountUsd,
        ...(remaining !== undefined
          ? {
              remainingDerivation: {
                value: remaining.startsWith("-") ? "0" : remaining,
                inputs: {
                  quota_limit: String(key.quotaLimitUsd),
                  used_amount: String(key.usedAmountUsd),
                },
              },
            }
          : {}),
        scope: keyRestrictionScope({
          models: key.modelIds.length ? key.modelIds : null,
          groups: key.groupId === null ? undefined : [String(key.groupId)],
        }),
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
      }),
      ...(key.rpmLimit > 0 || key.concurrencyLimit > 0
        ? [
            {
              fieldId: factFields.RateLimit,
              kind: factKinds.RateLimit,
              rpm: key.rpmLimit,
              concurrency: key.concurrencyLimit,
            },
          ]
        : []),
      {
        fieldId: factFields.Expiry,
        kind: factKinds.Expiry,
        timestampMs: key.expiresAt
          ? (normalizeToMs(key.expiresAt) ?? null)
          : null,
      },
      ...(lastUsedAt
        ? [
            {
              fieldId: factFields.LastUsed,
              kind: factKinds.LastUsed,
              timestampMs: lastUsedAt,
            },
          ]
        : []),
    ],
    actions: {
      canUpdate: true,
      canDelete: true,
      canRevoke: key.status === REFABLE_KEY_STATUSES.Active,
    },
  }
}

const sameRestrictionValues = (
  a: readonly string[],
  b: readonly string[],
): boolean => {
  const left = new Set(a)
  const right = new Set(b)
  return (
    left.size === right.size && [...left].every((entry) => right.has(entry))
  )
}

const keyDisplayName = (key: RefableKey): string =>
  key.name || `Refable #${key.id}`

const findKey = (
  items: readonly RefableKey[],
  id: string | number,
): RefableKey =>
  items.find((key) => String(key.id) === String(id)) ?? notFound()

/** Preserve untouched fields and ignore restriction ordering when building a partial update. */
function buildKeyPatch(
  key: RefableKey,
  command: RefableKeyCommand,
): RefableKeyPatch {
  const patch: RefableKeyPatch = {}
  if (command.name !== key.name) patch.name = command.name
  if (command.groupId !== key.groupId) patch.groupId = command.groupId
  if (!sameRestrictionValues(command.modelIds, key.modelIds))
    patch.modelIds = command.modelIds
  if (command.quotaLimitUsd !== key.quotaLimitUsd)
    patch.quotaLimitUsd = command.quotaLimitUsd
  if (command.rpmLimit !== key.rpmLimit) patch.rpmLimit = command.rpmLimit
  if (command.concurrencyLimit !== key.concurrencyLimit)
    patch.concurrencyLimit = command.concurrencyLimit
  if (!sameRestrictionValues(command.ipWhitelist, key.ipWhitelist))
    patch.ipWhitelist = command.ipWhitelist
  if (command.expiresAt !== key.expiresAt) patch.expiresAt = command.expiresAt
  return patch
}

export const refableKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.REFABLE,
  // The console answers `PUT /api/keys/{id}` as a partial update, so the
  // accepted writable record is read fresh before every write.
  requiresFreshUpdateDetail: () => true,
  // Plaintext exists once, inside the create response.
  inventorySecretAvailability:
    INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly,
  openConfig: async (input: AccountKeyResourceOpenInput) => input,
  listScopes: async () => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: REFABLE_DISPLAY_NAME,
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: RefableKey) => String(key.id),
  locatorFromDetail: (key: RefableKeyDetail) => String(key.id),
  list: async (
    config: AccountKeyResourceOpenInput,
    _scope,
    _query,
    options,
  ) => {
    const items = await fetchRefableKeys(withSignal(config.request, options))
    return { items, total: items.length }
  },
  get: async (config: AccountKeyResourceOpenInput, _scope, id, options) => {
    // There is no `GET /api/keys/{id}`; the inventory is the read model.
    const items = await fetchRefableKeys(withSignal(config.request, options))
    return findKey(items, id)
  },
  getEditDetail: async (
    config: AccountKeyResourceOpenInput,
    _scope,
    id,
    options,
  ) => {
    const request = withSignal(config.request, options)
    const [items, editorOptions] = await Promise.all([
      fetchRefableKeys(request),
      fetchRefableKeyOptions(request),
    ])
    return { ...findKey(items, id), editorOptions }
  },
  toListFacts: buildFacts,
  toDetailFacts: (detail: RefableKeyDetail, ref, context) =>
    buildFacts(detail, ref, context),
  runtimeKey: {
    async resolve() {
      // An inventory row can never yield a usable inference credential.
      return {
        kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
        failure: { code: failureCodes.Unavailable } satisfies ResourceFailure,
      }
    },
  },
  createEditor: async (
    config: AccountKeyResourceOpenInput,
    _scope,
    options,
    _inventory,
    intent,
  ) => {
    const editorOptions = await fetchRefableKeyOptions(
      withSignal(config.request, options),
    )
    return createRefableKeyEditor({
      groups: editorOptions.groups,
      models: editorOptions.models,
      modelsByGroup: editorOptions.modelsByGroup,
      nameHint: intent?.nameHint,
    })
  },
  editEditor: (_config, _scope, detail: RefableKeyDetail) =>
    createRefableKeyEditor({
      groups: detail.editorOptions?.groups ?? [],
      models: detail.editorOptions?.models ?? [],
      modelsByGroup: detail.editorOptions?.modelsByGroup,
      detail,
    }),
  create: (config, scope, command: RefableKeyCommand, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const { secret, item } = await createRefableKey(request, {
          name: command.name,
          groupId: command.groupId,
          modelIds: command.modelIds,
          quotaLimitUsd: command.quotaLimitUsd,
          rpmLimit: command.rpmLimit,
          concurrencyLimit: command.concurrencyLimit,
          ipWhitelist: command.ipWhitelist,
          expiresAt: command.expiresAt,
        })
        return {
          detail: item,
          createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
            ref: {
              accountId: config.account.id,
              siteType: SITE_TYPES.REFABLE,
              scopeKey: scope.scopeKey,
              resourceId: String(item.id),
            },
            displayName: keyDisplayName(item),
            secret,
            credential: {
              accountName: config.account.name ?? REFABLE_DISPLAY_NAME,
              apiType: API_TYPES.OPENAI_COMPATIBLE,
              baseUrl: toProtocolRoot(
                API_TYPES.OPENAI_COMPATIBLE,
                REFABLE_API_BASE_URL,
              )!,
              tagIds: [],
            },
          }),
        }
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  update: (
    config,
    _scope,
    { baseline, current },
    command: RefableKeyCommand,
    options,
  ) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const key = baseline
        const patch = buildKeyPatch(key, command)
        const statusChanged =
          command.status !== undefined && command.status !== key.status
        const hasFieldChanges = Object.keys(patch).length > 0
        if (!hasFieldChanges && !statusChanged) return current
        const updated = hasFieldChanges
          ? await updateRefableKey(request, key.id, patch)
          : current
        if (!statusChanged) return updated
        return await setRefableKeyStatus(request, key.id, command.status!)
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  delete: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        await deleteRefableKey(request, id)
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  revoke: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const items = await fetchRefableKeys(request)
        const found = findKey(items, id)
        if (found.status === REFABLE_KEY_STATUSES.Disabled) return found
        return await setRefableKeyStatus(
          request,
          found.id,
          REFABLE_KEY_STATUSES.Disabled,
        )
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
