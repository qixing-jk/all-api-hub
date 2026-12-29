import { SITE_TYPES } from "~/constants/siteType"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  APIONE_API_BASE_URL,
  APIONE_DISPLAY_NAME,
} from "~/services/accountSiteDefinitions/identifiers"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import type { AccountKeyResourceProviderFacts } from "~/services/apiAdapters/accountKeyResources/definition"
import { keyExpiryDisplayFact } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failures,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  APIONE_MODEL_ACCESS,
  createKey,
  deleteKey,
  listKeys,
  updateKey,
  type ApioneKey,
  type ApioneKeyChanges,
} from "~/services/apiService/apione/keys"
import { composeAbortSignals } from "~/services/apiTransport/abortableTask"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"

import { keyEditor, SECONDS_PER_DAY } from "./keyEditor"
import { APIONE_KEY_FIELD_IDS as ids } from "./keyResourceFields"

const ACCOUNT_SCOPE_KEY = "account"

/** APIONE starts the idle clock on first use, and resets it on every use. */
function keyExpiry(key: ApioneKey) {
  const lastUsed = Date.parse(key.lastUsedAt ?? "")
  const idle = key.inactiveExpirySeconds > 0
  const fixed = Date.parse(key.expiresAt ?? "")
  const deadline = Math.min(
    Number.isFinite(fixed) ? fixed : Infinity,
    idle && Number.isFinite(lastUsed)
      ? lastUsed + key.inactiveExpirySeconds * 1000
      : Infinity,
  )
  if (Number.isFinite(deadline))
    return {
      expired: deadline <= Date.now(),
      fact: keyExpiryDisplayFact(ids.ExpiresAt, deadline),
    }
  if (idle)
    return {
      expired: false,
      fact: {
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Expiry,
        fieldId: ids.ExpiresAt,
        timestampMs: null,
        idleDays: key.inactiveExpirySeconds / SECONDS_PER_DAY,
      },
    }
  return {
    expired: false,
    fact: keyExpiryDisplayFact(ids.ExpiresAt, key.expiresAt ?? 0),
  }
}

const facts = (
  key: ApioneKey,
  ref: AccountKeyResourceRef,
): AccountKeyResourceProviderFacts => {
  const expiry = keyExpiry(key)
  return {
    ref,
    runtimeSecret: undefined,
    displayName: key.name,
    maskedLabel: key.prefix + "••••" + key.last4,
    // APIONE appends a display ellipsis to the visible prefix in /api-keys.
    keyMask: {
      prefix: key.prefix?.endsWith("...")
        ? key.prefix.slice(0, -3)
        : key.prefix,
      suffix: key.last4,
    },
    status: !key.enabled
      ? statuses.Disabled
      : expiry.expired
        ? statuses.Expired
        : statuses.Enabled,
    runtimeKey: {
      modelAccess: {
        groups: [String(key.effectivePricingGroupId ?? key.pricingGroupId)],
        allowedModelIds:
          key.modelAccessMode === APIONE_MODEL_ACCESS.Allowlist
            ? key.allowedModels
            : null,
        suggestedModelIds: [],
      },
      baseUrl: APIONE_API_BASE_URL,
      createdAt: Date.parse(key.createdAt),
    },
    fields: [],
    displayFacts: [expiry.fact],
    searchValues: [key.name, key.prefix, key.last4, ...key.allowedModels],
    actions: { canUpdate: true, canDelete: true },
  }
}
type Detail = ApioneKey & { editor?: Awaited<ReturnType<typeof keyEditor>> }
const locator = (key: ApioneKey) => String(key.id)

/** Retain both the account request and operation cancellation until work settles. */
async function withSignal<T>(
  request: ApiServiceRequest,
  options: { signal?: AbortSignal } | undefined,
  run: (scoped: ApiServiceRequest) => Promise<T>,
): Promise<T> {
  const combined = composeAbortSignals([request.abortSignal, options?.signal])
  try {
    return await run({ ...request, abortSignal: combined.signal })
  } finally {
    combined.dispose()
  }
}

/** Both detail views resolve their locator against the current personal inventory. */
async function getKey(request: ApiServiceRequest, id: string): Promise<Detail> {
  const item = (await listKeys(request)).find((key) => locator(key) === id)
  if (!item) throw new AccountKeyResourceError({ code: failures.NotFound })
  return item
}

export const apioneKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.APIONE,
  requiresFreshUpdateDetail: () => false,
  checksModelGroups: true,
  defaultCreation: creationPolicies.EditorDefaults,
  inventorySecretAvailability:
    INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly,
  openConfig: async (input) => input,
  listScopes: async () => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: APIONE_DISPLAY_NAME,
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: locator,
  locatorFromDetail: locator,
  list: async ({ request }, _scope, _query, options) => {
    const items = await withSignal(request, options, listKeys)
    return { items, total: items.length }
  },
  get: ({ request }, _scope, id, options) =>
    withSignal(request, options, (scoped) => getKey(scoped, id)),
  toListFacts: facts,
  toDetailFacts: facts,
  createEditor: ({ request }, _scope, options, _inventory, intent) =>
    withSignal(request, options, (scoped) =>
      keyEditor(scoped, undefined, intent),
    ),
  getEditDetail: (config, _scope, id, options) =>
    withSignal(config.request, options, async (request) => {
      const item = await getKey(request, id)
      return { ...item, editor: await keyEditor(request, item) }
    }),
  editEditor: (_config, _scope, detail: Detail) => detail.editor!,
  create: ({ account, request }, scope, command: ApioneKeyChanges, options) =>
    withSignal(request, options, (active) =>
      runNativeResourceMutation({
        request: active,
        execute: async (scoped) => {
          const { apiKey, secret } = await createKey(scoped, command)
          return {
            detail: apiKey,
            createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
              ref: {
                accountId: account.id,
                siteType: SITE_TYPES.APIONE,
                scopeKey: scope.scopeKey,
                resourceId: locator(apiKey),
              },
              displayName: apiKey.name,
              secret,
              credential: {
                accountName: account.name ?? APIONE_DISPLAY_NAME,
                apiType: API_TYPES.OPENAI_COMPATIBLE,
                baseUrl: toProtocolRoot(
                  API_TYPES.OPENAI_COMPATIBLE,
                  APIONE_API_BASE_URL,
                )!,
                tagIds: [],
              },
            }),
          }
        },
        mapFailure: mapAccountKeyResourceFailure,
      }),
    ),
  update: (
    { request },
    _scope,
    { current },
    command: ApioneKeyChanges,
    options,
  ) =>
    withSignal(request, options, (active) =>
      runNativeResourceMutation({
        request: active,
        execute: async (scoped) =>
          Object.keys(command).length
            ? updateKey(scoped, current.id, command)
            : current,
        mapFailure: mapAccountKeyResourceFailure,
      }),
    ),
  delete: ({ request }, _scope, id, options) =>
    withSignal(request, options, (active) =>
      runNativeResourceMutation({
        request: active,
        execute: (scoped) => deleteKey(scoped, Number(id)),
        mapFailure: mapAccountKeyResourceFailure,
      }),
    ),
  mapFailure: mapAccountKeyResourceFailure,
})
