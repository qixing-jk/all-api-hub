import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import { BANANAROUTER_API_BASE_URL } from "~/services/accountSiteDefinitions/identifiers"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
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
  BANANAROUTER_KEY_FACT_FIELDS as factFields,
  toKeyFactStatus,
} from "~/services/apiAdapters/bananarouter/keyResourceFields"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_MUTATION_CERTAINTIES,
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES as failureCodes,
  type AccountKeyResourceRef,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  BANANAROUTER_ENDPOINTS,
  BANANAROUTER_KEY_STATUSES,
  BANANAROUTER_QUOTA_MODES,
} from "~/services/apiService/bananarouter/constants"
import {
  createBananaRouterKey,
  deleteBananaRouterKey,
  fetchBananaRouterKeys,
  fetchBananaRouterKeySecret,
  findBananaRouterKey,
  setBananaRouterKeyStatus,
  updateBananaRouterKey,
  type BananaRouterKey,
  type BananaRouterKeyInput,
} from "~/services/apiService/bananarouter/keys"
import { fetchBananaRouterGroups } from "~/services/apiService/bananarouter/models"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"

import {
  createBananaRouterKeyEditor,
  editBananaRouterKeyEditor,
  type BananaRouterKeyCommand,
} from "./keyEditor"

const KEY_SCOPE = "account"

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
): ApiServiceRequest => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

/**
 * The console stores its token secret and can reveal it on demand, so the
 * inventory is recoverable rather than create-response-only.
 */
const facts = (
  key: BananaRouterKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => ({
  ref,
  displayName: key.name || `BananaRouter #${key.id}`,
  maskedLabel: key.keyMasked,
  // The reveal route is a separate read; the inventory row's mask is the
  // display label until a caller resolves the runtime secret.
  runtimeSecret: undefined,
  status: toKeyFactStatus(key),
  detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
  runtimeKey: {
    modelAccess: {
      groups: key.groups.map((group) => group.groupCode),
      allowedModelIds: null,
      suggestedModelIds: [],
    },
    createdAt: new Date(key.createdAt).getTime() || undefined,
    baseUrl: BANANAROUTER_API_BASE_URL,
  },
  fields: [],
  displayFacts: [
    keyBudgetFact(ref, context, {
      fieldId:
        key.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
          ? factFields.AmountLimit
          : factFields.RequestLimit,
      operation: BANANAROUTER_ENDPOINTS.Tokens,
      scope: keyRestrictionScope({
        groups: key.groups.map((group) => group.groupCode),
      }),
      asset:
        key.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
          ? { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY }
          : {
              kind: ASSET_KINDS.Quota,
              id: "bananarouter:requests",
              label: "requests",
              displayScale: 1,
              displayLabel: "requests",
            },
      limitState:
        (key.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
          ? key.quotaAmountLimit
          : key.quotaLimit) === 0
          ? BUDGET_LIMIT_STATES.Unlimited
          : BUDGET_LIMIT_STATES.Finite,
      limit:
        key.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
          ? key.quotaAmountLimit
          : key.quotaLimit,
      used:
        key.quotaMode === BANANAROUTER_QUOTA_MODES.Amount
          ? key.quotaAmountUsed
          : key.quotaUsed,
      window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
    }),
    {
      fieldId: "expiry",
      kind: "expiry" as const,
      timestampMs: key.expiredAt
        ? new Date(key.expiredAt).getTime() || null
        : ("never" as const),
    },
    {
      fieldId: factFields.Groups,
      kind: "group" as const,
      value: key.groups.map((group) => group.groupName || group.groupCode),
      emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.Ungrouped,
    },
  ],
  searchValues: [
    String(key.id),
    key.name,
    key.keyMasked,
    ...key.groups.map((group) => group.groupName),
  ],
  actions: {
    canUpdate: true,
    canDelete: true,
    canRotate: false,
  },
})

/** Fields a full edit replaces; used to detect concurrent native edits. */
const editableProjection = (key: BananaRouterKey) => ({
  name: key.name,
  maxRetries: key.maxRetries,
  quotaMode: key.quotaMode,
  quotaLimit: key.quotaLimit,
  quotaAmountLimit: key.quotaAmountLimit,
  remark: key.remark,
  expiredAt: key.expiredAt,
  status: key.status,
  groups: key.groups.map(({ groupId, priority }) => ({ groupId, priority })),
})

export const bananaRouterKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.BANANAROUTER,
  // A lifecycle toggle is the console's own minimal `{status}` write, so it
  // needs no dialog fields and no fresh read of the other editable fields.
  statusActions: {
    enable: {
      available: (key) => key.status === BANANAROUTER_KEY_STATUSES.Disabled,
      buildCommand: () => ({
        payload: {} as BananaRouterKeyInput,
        statusOnly: BANANAROUTER_KEY_STATUSES.Active,
      }),
    },
    disable: {
      available: (key) => key.status === BANANAROUTER_KEY_STATUSES.Active,
      buildCommand: () => ({
        payload: {} as BananaRouterKeyInput,
        statusOnly: BANANAROUTER_KEY_STATUSES.Disabled,
      }),
    },
  },
  // The update route accepts partial payloads, so a fresh read is required
  // before every full-form write instead of trusting a UI snapshot.
  requiresFreshUpdateDetail: () => true,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  defaultCreation: creationPolicies.RequiresInput,
  openConfig: async (input) => input,
  listScopes: async () => [
    {
      scopeKey: KEY_SCOPE,
      routeKey: KEY_SCOPE,
      displayName: "BananaRouter",
      isDefault: true,
    },
  ],
  defaultScopeKey: () => KEY_SCOPE,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: BananaRouterKey) => String(key.id),
  locatorFromDetail: (key: BananaRouterKey) => String(key.id),
  list: async (config, _scope, _query, options) => {
    const items = await fetchBananaRouterKeys(
      withSignal(config.request, options),
    )
    return { items, total: items.length }
  },
  get: (config, _scope, id, options) =>
    findBananaRouterKey(withSignal(config.request, options), id),
  getEditDetail: async (config, _scope, id, options) => {
    const request = withSignal(config.request, options)
    const [detail, groups] = await Promise.all([
      findBananaRouterKey(request, id),
      fetchBananaRouterGroups(request),
    ])
    return { ...detail, editorGroups: groups }
  },
  toListFacts: facts,
  toDetailFacts: facts,
  runtimeKey: {
    async resolve(config, ref, options) {
      const request = withSignal(config.request, options)
      try {
        await findBananaRouterKey(request, ref.resourceId)
        const secret = await fetchBananaRouterKeySecret(request, ref.resourceId)
        if (!hasUsableApiTokenKey(secret))
          return {
            kind: "unavailable" as const,
            failure: { code: failureCodes.Unavailable },
          }
        return { kind: "resolved" as const, secret }
      } catch (error) {
        const failure = mapAccountKeyResourceFailure(error)
        // Only the console's explicit unavailable-secret answer overrides the
        // shared classification; retain its diagnostic and all other failures.
        if (
          error instanceof ApiError &&
          error.statusCode === 409 &&
          error.upstreamCode === API_ERROR_CODES.TOKEN_SECRET_UNAVAILABLE
        ) {
          failure.code = failureCodes.Unavailable
        }
        return {
          kind: "unavailable" as const,
          failure,
        }
      }
    },
  },
  createEditor: async (config, _scope, options, _inventory, intent) => {
    const request = withSignal(config.request, options)
    return createBananaRouterKeyEditor({
      groups: await fetchBananaRouterGroups(request),
      nameHint: intent?.nameHint,
      preferredGroup: intent?.preferredGroup,
      allowedGroups: intent?.allowedGroups,
    })
  },
  editEditor: (
    _config,
    _scope,
    detail: BananaRouterKey & {
      editorGroups?: Awaited<ReturnType<typeof fetchBananaRouterGroups>>
    },
  ) => editBananaRouterKeyEditor(detail),
  create: (config, _scope, command: BananaRouterKeyCommand, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const { secret, item } = await createBananaRouterKey(
          request,
          command.payload,
        )
        return {
          detail: item,
          createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
            ref: {
              accountId: config.account.id,
              siteType: SITE_TYPES.BANANAROUTER,
              scopeKey: KEY_SCOPE,
              resourceId: String(item.id),
            },
            displayName: item.name || `BananaRouter #${item.id}`,
            secret,
            secretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
            credential: {
              accountName: config.account.name ?? "BananaRouter",
              apiType: API_TYPES.OPENAI_COMPATIBLE,
              baseUrl: BANANAROUTER_API_BASE_URL,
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
    command: BananaRouterKeyCommand,
    options,
  ) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      async execute(request) {
        // Lifecycle toggles reuse the console's own minimal `{status}` write.
        if (
          command.statusOnly !== undefined &&
          Object.keys(command.payload).length === 0
        )
          return setBananaRouterKeyStatus(
            request,
            String(current.id),
            command.statusOnly,
          )
        // A full-form write replaces every editable field; refuse when the
        // resource moved under the open dialog instead of clobbering it.
        if (
          JSON.stringify(editableProjection(baseline)) !==
          JSON.stringify(editableProjection(current))
        )
          throw new AccountKeyResourceError({
            code: failureCodes.ResourceChanged,
          })
        return updateBananaRouterKey(
          request,
          String(current.id),
          command.payload,
        )
      },
      mapFailure: mapAccountKeyResourceFailure,
      classifyError: (error) =>
        error instanceof AccountKeyResourceError &&
        error.failure.code === failureCodes.ResourceChanged
          ? ACCOUNT_KEY_MUTATION_CERTAINTIES.NotApplied
          : undefined,
    }),
  delete: (config, _scope, id, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        await deleteBananaRouterKey(request, id)
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
