import { CURRENCIES, QUOTA_PER_USD } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import {
  ASSET_KINDS,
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
import {
  keyExpiryDisplayFact,
  keyLastUsedDisplayFacts,
} from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_MUTATION_CERTAINTIES,
  ACCOUNT_KEY_RESTRICTION_ROLES,
  ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS,
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
  ACCOUNT_KEY_RESOURCE_STATUSES as statuses,
  type AccountKeyResourceOpenInput,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  PMAPI_KEY_NEVER_EXPIRES,
  PMAPI_KEY_STATUSES,
} from "~/services/apiService/pmapi/constants"
import { fetchPmApiIdentity } from "~/services/apiService/pmapi/identity"
import {
  createPmApiKey,
  deletePmApiKey,
  fetchPmApiGroupCatalog,
  fetchPmApiKeys,
  fetchPmApiTokenGroups,
  findPmApiKey,
  PmApiInheritedGroupChangedError,
  regeneratePmApiKey,
  setPmApiKeyStatus,
  updatePmApiKey,
  type PmApiKey,
  type PmApiKeyInput,
} from "~/services/apiService/pmapi/keys"
import { fetchPmApiModels } from "~/services/apiService/pmapi/models"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { maskSecretForDisplay } from "~/utils/core/formatters"

import {
  createPmApiKeyEditor,
  editPmApiKeyEditor,
  type PmApiKeyEditCommand,
} from "./keyEditor"
import { PMAPI_KEY_FACT_FIELDS as factFields } from "./keyResourceFields"

const ACCOUNT_SCOPE_KEY = "account"

/**
 * The token form's usable groups joined with the pricing page's labels, so
 * the editor lists exactly the console's own names ("神秘免费分组喵") and
 * ratios instead of bare ids.
 */
const fetchEditorGroups = async (request: ApiServiceRequest) => {
  const [usable, catalog] = await Promise.all([
    fetchPmApiTokenGroups(request),
    fetchPmApiGroupCatalog(request).catch(() => []),
  ])
  const metadata = new Map(catalog.map((group) => [group.name, group]))
  return usable.map((group) => metadata.get(group.name) ?? group)
}

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
): ApiServiceRequest => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

/** One correlation and credential projection for create and rotation responses. */
const createdSecret = (
  account: AccountKeyResourceOpenInput["account"],
  scopeKey: string,
  key: Pick<PmApiKey, "id" | "name">,
  secret: string,
  baseUrl: string,
) =>
  createAccountKeyResourceCreatedRuntimeSecret({
    secretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
    ref: {
      accountId: account.id,
      siteType: SITE_TYPES.PMAPI,
      scopeKey,
      resourceId: String(key.id),
    },
    displayName: key.name || `PM-API #${key.id}`,
    secret,
    credential: {
      accountName: account.name ?? "PM-API",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      // Same-origin inference mount: the deployment origin owns `/v1`.
      baseUrl: toProtocolRoot(API_TYPES.OPENAI_COMPATIBLE, baseUrl)!,
      tagIds: [],
    },
  })

/**
 * The console's own status mapping: `1` stays enabled unless its expiry has
 * passed (the console renders 已过期 then), `3` is expired, `2`/`4` are not
 * usable.
 */
const toFactStatus = (key: PmApiKey) =>
  key.status === PMAPI_KEY_STATUSES.Expired ||
  (key.status === PMAPI_KEY_STATUSES.Enabled &&
    key.expiredAt !== PMAPI_KEY_NEVER_EXPIRES &&
    key.expiredAt > 0 &&
    key.expiredAt * 1000 < Date.now())
    ? statuses.Expired
    : key.status === PMAPI_KEY_STATUSES.Enabled
      ? statuses.Enabled
      : statuses.Disabled

const facts = (
  key: PmApiKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => ({
  ref,
  displayName: key.name || `PM-API #${key.id}`,
  maskedLabel: maskSecretForDisplay(key.key),
  runtimeSecret: key.key,
  status: toFactStatus(key),
  detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
  runtimeKey: {
    modelAccess: {
      groups: key.effectiveGroup ? [key.effectiveGroup] : [],
      allowedModelIds: key.models ? key.models.split(",") : null,
      suggestedModelIds: [],
    },
    createdAt: key.createdAt * 1000,
  },
  fields: [],
  displayFacts: [
    keyBudgetFact(ref, context, {
      fieldId: "quota",
      operation: "tokens",
      asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.USD },
      limitState: key.unlimited
        ? BUDGET_LIMIT_STATES.Unlimited
        : BUDGET_LIMIT_STATES.Finite,
      remaining: keyProtocolAmount(key.remainQuota, QUOTA_PER_USD),
      used: keyProtocolAmount(key.usedQuota, QUOTA_PER_USD),
      scope: keyRestrictionScope({
        models: key.models ? key.models.split(",") : null,
        groups: key.effectiveGroup ? [key.effectiveGroup] : undefined,
      }),
      window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
    }),
    keyExpiryDisplayFact("expiry", key.expiredAt),
    ...keyLastUsedDisplayFacts(key.accessedAt),
    {
      fieldId: factFields.Group,
      kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
      value: key.grp,
      emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup,
    },
    ...(key.models
      ? [
          {
            fieldId: factFields.Models,
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
            role: ACCOUNT_KEY_RESTRICTION_ROLES.Models,
            value: key.models.split(","),
          },
        ]
      : []),
    ...(key.subnet
      ? [
          {
            fieldId: factFields.Subnet,
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Restriction,
            role: ACCOUNT_KEY_RESTRICTION_ROLES.Subnet,
            value: key.subnet.split(","),
          },
        ]
      : []),
    ...(key.rpm > 0
      ? [
          {
            fieldId: factFields.Rpm,
            kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.RateLimit,
            rpm: key.rpm,
            concurrency: 0,
          },
        ]
      : []),
  ],
  searchValues: [
    String(key.id),
    key.name,
    maskSecretForDisplay(key.key),
    key.grp,
  ],
  actions: {
    canUpdate: true,
    canDelete: true,
    canRotate: true,
  },
})

/** Fields a full edit replaces; used to detect concurrent native edits. */
const editableProjection = (key: PmApiKey) => ({
  name: key.name,
  grp: key.grp,
  unlimited: key.unlimited,
  remainQuota: key.remainQuota,
  expiredAt: key.expiredAt,
  models: key.models,
  subnet: key.subnet,
  rpm: key.rpm,
  status: key.status,
})

export const pmApiKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.PMAPI,
  statusActions: {
    enable: {
      available: (key) => key.status === PMAPI_KEY_STATUSES.Disabled,
      buildCommand: () => ({
        rotate: false,
        payload: { status: PMAPI_KEY_STATUSES.Enabled },
      }),
    },
    disable: {
      available: (key) => key.status === PMAPI_KEY_STATUSES.Enabled,
      buildCommand: () => ({
        rotate: false,
        payload: { status: PMAPI_KEY_STATUSES.Disabled },
      }),
    },
  },
  // The update route merges partial payloads, so a fresh read is required
  // before every full-form write instead of trusting a UI snapshot.
  requiresFreshUpdateDetail: () => true,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  checksModelGroups: true,
  defaultCreation: creationPolicies.EditorDefaults,
  openConfig: async (input) => input,
  listScopes: async () => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: "PM-API",
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: PmApiKey) => String(key.id),
  locatorFromDetail: (key: PmApiKey) => String(key.id),
  list: async (config, _scope, _query, options) => {
    const items = await fetchPmApiKeys(withSignal(config.request, options))
    return { items, total: items.length }
  },
  get: (config, _scope, id, options) =>
    findPmApiKey(withSignal(config.request, options), id),
  getEditDetail: async (config, _scope, id, options) => {
    const request = withSignal(config.request, options)
    const [detail, groups, models] = await Promise.all([
      findPmApiKey(request, id),
      fetchEditorGroups(request),
      fetchPmApiModels(request),
    ])
    return { ...detail, editorGroups: groups, editorModels: models }
  },
  toListFacts: facts,
  toDetailFacts: facts,
  runtimeKey: {
    async resolve(config, ref, options) {
      const key = await findPmApiKey(
        withSignal(config.request, options),
        ref.resourceId,
      )
      if (!hasUsableApiTokenKey(key.key))
        return {
          kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
          failure: { code: failureCodes.Unavailable },
        }
      return {
        kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Resolved,
        secret: key.key,
      }
    },
  },
  createEditor: async (config, _scope, options, _inventory, intent) => {
    const request = withSignal(config.request, options)
    const [groups, models, identity] = await Promise.all([
      fetchEditorGroups(request),
      fetchPmApiModels(request),
      intent?.modelSupportedGroups ? fetchPmApiIdentity(request) : undefined,
    ])
    return createPmApiKeyEditor({
      groups,
      models,
      intent,
      inheritedGroup: identity?.group.trim(),
    })
  },
  editEditor: (_config, _scope, detail: PmApiKey, intent) =>
    editPmApiKeyEditor(detail, intent),
  create: (config, scope, command: PmApiKeyInput, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const { secret, item } = await createPmApiKey(request, command)
        return {
          detail: item,
          createdSecret: createdSecret(
            config.account,
            scope.scopeKey,
            item,
            secret,
            request.baseUrl,
          ),
        }
      },
      mapFailure: (error) =>
        error instanceof PmApiInheritedGroupChangedError
          ? { code: failureCodes.InheritedGroupChanged }
          : mapAccountKeyResourceFailure(error),
    }),
  update: (
    config,
    scope,
    { baseline, current },
    command: PmApiKeyEditCommand,
    options,
  ) => {
    // Deliver the rotated value immediately. The inventory also exposes it.
    let rotatedSecret: ReturnType<typeof createdSecret> | undefined
    return runNativeResourceMutation({
      request: withSignal(config.request, options),
      async execute(request) {
        if (command.rotate) {
          const secret = await regeneratePmApiKey(request, String(current.id))
          const rotated = await findPmApiKey(request, String(current.id))
          rotatedSecret = createdSecret(
            config.account,
            scope.scopeKey,
            rotated,
            secret,
            request.baseUrl,
          )
          return rotated
        }
        const payload = command.payload
        // Lifecycle toggles reuse the console's own minimal `{status}` write.
        if (payload.status !== undefined && Object.keys(payload).length === 1) {
          return setPmApiKeyStatus(request, String(current.id), payload.status)
        }
        // A full-form write replaces every editable field; refuse when the
        // resource moved under the open dialog instead of clobbering it.
        if (
          JSON.stringify(editableProjection(baseline)) !==
          JSON.stringify(editableProjection(current))
        )
          throw new AccountKeyResourceError({
            code: failureCodes.ResourceChanged,
          })
        // The console's own edit dialog never sends `status`; omitted fields
        // keep their server values.
        const full = payload as PmApiKeyInput
        return updatePmApiKey(request, String(current.id), full)
      },
      mapFailure: mapAccountKeyResourceFailure,
      classifyError: (error) =>
        error instanceof AccountKeyResourceError &&
        error.failure.code === failureCodes.ResourceChanged
          ? ACCOUNT_KEY_MUTATION_CERTAINTIES.NotApplied
          : undefined,
    }).then((result) => ({
      ...result,
      ...(rotatedSecret ? { createdSecret: rotatedSecret } : {}),
    }))
  },
  delete: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        await deletePmApiKey(request, id)
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
