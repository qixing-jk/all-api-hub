import { CURRENCIES } from "~/constants/money"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES,
  ACCOUNT_CREDENTIAL_IDENTITY_STATUSES,
  type AccountCredentialIdentity,
} from "~/services/accounts/keys/accountCredentialIdentityFacts"
import { createAccountKeyResourceCreatedRuntimeSecret } from "~/services/accounts/keys/createdRuntimeSecret"
import { MIDCODE_DISPLAY_NAME } from "~/services/accountSiteDefinitions/identifiers"
import { hasUsableApiTokenKey } from "~/services/accountTokens/apiTokenKey"
import { toProtocolRoot } from "~/services/aiApi/protocolAddress"
import {
  ASSET_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_LIMIT_STATES,
  BUDGET_PERIODS,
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
import { keyLastUsedDisplayFacts } from "~/services/apiAdapters/accountKeyResources/displayFacts"
import { defineAccountKeyResourceCapability } from "~/services/apiAdapters/accountKeyResources/factory"
import { mapAccountKeyResourceFailure } from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_DETAIL_AVAILABILITIES,
  ACCOUNT_KEY_DISPLAY_FACT_KINDS,
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  ACCOUNT_KEY_MUTATION_CERTAINTIES,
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
  MIDCODE_CREDITS_PER_CNY,
  MIDCODE_DAY_TIME_ZONE,
  MIDCODE_ENDPOINTS,
  resolveMidcodeApiKey,
} from "~/services/apiService/midcode/constants"
import { fetchMidcodeIdentity } from "~/services/apiService/midcode/identity"
import {
  createMidcodeKey,
  deleteMidcodeKey,
  fetchMidcodeKeys,
  fetchMidcodeModelGroups,
  findMidcodeKey,
  replaceMidcodeKeyGroups,
  type MidcodeKey,
  type MidcodeKeyInput,
  type MidcodeModelGroup,
} from "~/services/apiService/midcode/keys"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import { maskSecretForDisplay } from "~/utils/core/formatters"

import { createMidcodeKeyEditor, editMidcodeKeyEditor } from "./keyEditor"
import { MIDCODE_KEY_FACT_FIELDS as factFields } from "./keyResourceFields"

const ACCOUNT_SCOPE_KEY = "account"

type MidcodeKeyRow = MidcodeKey & {
  accountCredentialIdentity: AccountCredentialIdentity
  /** Loaded only when opening the editor; ordinary inventory rows omit it. */
  editorGroups?: readonly MidcodeModelGroup[]
}

/** Use the same fallback name in the inventory and created-key handoff. */
const keyDisplayName = (key: Pick<MidcodeKey, "id" | "name">) =>
  key.name || `${MIDCODE_DISPLAY_NAME} #${key.id}`

/** Exact provider plaintext identifies the access key; a prefix alone cannot. */
const toKeyRow = (
  key: MidcodeKey,
  request: ApiServiceRequest,
): MidcodeKeyRow => {
  const accountKey = resolveMidcodeApiKey(request.auth.accessToken)
  return {
    ...key,
    accountCredentialIdentity:
      accountKey && key.viewable
        ? {
            status:
              key.secret === accountKey
                ? ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Confirmed
                : ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Mismatch,
            source: ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES.Provider,
          }
        : {
            status: ACCOUNT_CREDENTIAL_IDENTITY_STATUSES.Unknown,
            source: ACCOUNT_CREDENTIAL_EVIDENCE_SOURCES.None,
          },
  }
}

const readKeyRow = async (request: ApiServiceRequest, id: string) =>
  toKeyRow(await findMidcodeKey(request, id), request)

const withSignal = (
  request: ApiServiceRequest,
  options?: { signal?: AbortSignal },
): ApiServiceRequest => ({
  ...request,
  ...(options?.signal ? { abortSignal: options.signal } : {}),
})

/** One correlation and credential projection for the created key. */
const createdSecret = (
  account: AccountKeyResourceOpenInput["account"],
  scopeKey: string,
  key: Pick<MidcodeKey, "id" | "name">,
  secret: string,
  baseUrl: string,
) =>
  createAccountKeyResourceCreatedRuntimeSecret({
    ref: {
      accountId: account.id,
      siteType: SITE_TYPES.MIDCODE,
      scopeKey,
      resourceId: String(key.id),
    },
    displayName: keyDisplayName(key),
    secret,
    credential: {
      accountName: account.name ?? MIDCODE_DISPLAY_NAME,
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      // Same-origin inference mount: the deployment origin owns `/v1`.
      baseUrl: toProtocolRoot(API_TYPES.OPENAI_COMPATIBLE, baseUrl)!,
      tagIds: [],
    },
  })

const keyGroupNames = (key: MidcodeKey): string[] =>
  key.groups.flatMap((group) => {
    const name = group.group?.name ?? ""
    return name ? [name] : []
  })

/**
 * The console reports plaintext for keys it can still decrypt (`viewable`) and
 * only a 12-character prefix otherwise; spend counters are native credits.
 */
const facts = (
  key: MidcodeKeyRow,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => {
  const groupNames = keyGroupNames(key)
  return {
    ref,
    displayName: keyDisplayName(key),
    maskedLabel: maskSecretForDisplay(key.secret || key.keyPrefix),
    runtimeSecret: key.viewable ? key.secret : undefined,
    accountCredentialIdentity: key.accountCredentialIdentity,
    status: key.isActive ? statuses.Enabled : statuses.Disabled,
    detailAvailability: ACCOUNT_KEY_DETAIL_AVAILABILITIES.Complete,
    runtimeKey: {
      secretAvailable: key.viewable,
      modelAccess: {
        // Selected groups restrict which routing pools the key may call.
        groups: groupNames,
        allowedModelIds: null,
        suggestedModelIds: [],
      },
      ...(key.createdAt ? { createdAt: Date.parse(key.createdAt) } : {}),
    },
    fields: [],
    displayFacts: [
      {
        fieldId: factFields.Groups,
        kind: ACCOUNT_KEY_DISPLAY_FACT_KINDS.Group,
        value: groupNames,
        // The console refuses to create a key without groups, so an empty list
        // means the binding was removed server-side rather than "inherits account".
        emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.Ungrouped,
      },
      keyBudgetFact(ref, context, {
        fieldId: factFields.TodayConsumed,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        used: keyProtocolAmount(key.todayConsumed, MIDCODE_CREDITS_PER_CNY),
        metric: BUDGET_AMOUNT_FIELDS.Used,
        limitState: BUDGET_LIMIT_STATES.Unknown,
        window: {
          kind: BUDGET_WINDOW_KINDS.Periodic,
          period: BUDGET_PERIODS.Day,
          timeZone: MIDCODE_DAY_TIME_ZONE,
        },
        operation: `${MIDCODE_ENDPOINTS.Keys}:today_consumed`,
      }),
      keyBudgetFact(ref, context, {
        fieldId: factFields.TotalConsumed,
        asset: { kind: ASSET_KINDS.Currency, code: CURRENCIES.CNY },
        used: keyProtocolAmount(key.totalConsumed, MIDCODE_CREDITS_PER_CNY),
        metric: BUDGET_AMOUNT_FIELDS.Used,
        limitState: BUDGET_LIMIT_STATES.Unknown,
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
        operation: `${MIDCODE_ENDPOINTS.Keys}:total_consumed`,
      }),
      ...(key.lastUsedAt
        ? keyLastUsedDisplayFacts(Date.parse(key.lastUsedAt))
        : []),
    ],
    searchValues: [String(key.id), key.name, key.keyPrefix, ...groupNames],
    actions: {
      canUpdate: true,
      canDelete: true,
    },
  }
}

export const midcodeKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.MIDCODE,
  // The group write replaces the whole ordered list, so a fresh read is required
  // before dispatching instead of trusting the dialog snapshot.
  requiresFreshUpdateDetail: () => true,
  inventorySecretAvailability: INVENTORY_SECRET_AVAILABILITIES.Recoverable,
  defaultCreation: creationPolicies.EditorDefaults,
  openConfig: async (input, options) => {
    await fetchMidcodeIdentity(withSignal(input.request, options))
    return input
  },
  listScopes: async () => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: MIDCODE_DISPLAY_NAME,
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => id,
  decodeLocator: (id: string) => id,
  locatorFromListItem: (key: MidcodeKey) => String(key.id),
  locatorFromDetail: (key: MidcodeKeyRow) => String(key.id),
  list: async (config, _scope, _query, options) => {
    const request = withSignal(config.request, options)
    const items = (await fetchMidcodeKeys(request)).map((key) =>
      toKeyRow(key, request),
    )
    return { items, total: items.length }
  },
  get: (config, _scope, id, options) =>
    readKeyRow(withSignal(config.request, options), id),
  toListFacts: facts,
  toDetailFacts: facts,
  runtimeKey: {
    async resolve(config, ref, options) {
      const key = await findMidcodeKey(
        withSignal(config.request, options),
        ref.resourceId,
      )
      if (!key.viewable || !hasUsableApiTokenKey(key.secret))
        return {
          kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Unavailable,
          failure: { code: failureCodes.Unavailable },
        }
      return {
        kind: ACCOUNT_KEY_RUNTIME_KEY_RESOLUTION_KINDS.Resolved,
        secret: key.secret,
      }
    },
  },
  createEditor: async (config, _scope, options, _inventory, intent) => {
    const groups = await fetchMidcodeModelGroups(
      withSignal(config.request, options),
    )
    return createMidcodeKeyEditor({ groups, nameHint: intent?.nameHint })
  },
  editEditor: (_config, _scope, detail, _intent) =>
    // Group options are loaded through `getEditDetail` so the editor always
    // lists the groups this account may currently select.
    editMidcodeKeyEditor(detail, detail.editorGroups ?? []),
  getEditDetail: async (config, _scope, id, options) => {
    const request = withSignal(config.request, options)
    const [detail, groups] = await Promise.all([
      readKeyRow(request, id),
      fetchMidcodeModelGroups(request),
    ])
    return { ...detail, editorGroups: groups }
  },
  create: (config, scope, command: MidcodeKeyInput, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      execute: async (request) => {
        const { secret, item } = await createMidcodeKey(request, command)
        const detail = toKeyRow(item, request)
        return {
          detail,
          // Recoverable keys use the normal inventory reveal/copy controls.
          ...(!detail.viewable
            ? {
                createdSecret: createdSecret(
                  config.account,
                  scope.scopeKey,
                  detail,
                  secret,
                  request.baseUrl,
                ),
              }
            : {}),
        }
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  update: (config, _scope, { baseline, current }, command, options) =>
    runNativeResourceMutation({
      request: withSignal(config.request, options),
      async execute(request) {
        // A group-ordering write replaces the whole list; refuse when the
        // resource moved under the open dialog instead of clobbering it.
        if (
          baseline.groups.length !== current.groups.length ||
          baseline.groups.some(
            (group, index) => group.groupId !== current.groups[index]?.groupId,
          )
        )
          throw new AccountKeyResourceError({
            code: failureCodes.ResourceChanged,
          })
        return toKeyRow(
          await replaceMidcodeKeyGroups(
            request,
            String(current.id),
            command.groupIds,
          ),
          request,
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
        await deleteMidcodeKey(request, id)
      },
      mapFailure: mapAccountKeyResourceFailure,
    }),
  mapFailure: mapAccountKeyResourceFailure,
})
