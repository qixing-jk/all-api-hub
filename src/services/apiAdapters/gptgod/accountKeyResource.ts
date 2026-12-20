import { SITE_TYPES } from "~/constants/siteType"
import {
  createAccountKeyResourceCreatedRuntimeSecret,
  createUnattributedAccountCreatedRuntimeSecret,
} from "~/services/accounts/keys/createdRuntimeSecret"
import {
  GPTGOD_API_BASE_URL,
  GPTGOD_CREDIT_ASSET,
} from "~/services/accountSiteDefinitions/identifiers"
import { readEdgeKeyMask } from "~/services/accountTokens/keyMaskEvidence"
import {
  ASSET_KINDS,
  BUDGET_AMOUNT_FIELDS,
  BUDGET_ENFORCEMENT,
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
import {
  mapAccountKeyResourceFailure,
  mapAccountKeyResourceUncertainFailure,
} from "~/services/apiAdapters/accountKeyResources/failure"
import {
  ACCOUNT_KEY_GROUP_EMPTY_VALUES,
  AccountKeyResourceError,
  ACCOUNT_KEY_DEFAULT_CREATION_POLICIES as creationPolicies,
  type AccountKeyResourceOpenInput,
  type AccountKeyResourceRef,
  type ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { INVENTORY_SECRET_AVAILABILITIES } from "~/services/apiAdapters/contracts/inventorySecret"
import {
  RESOURCE_DISPLAY_FACT_KINDS,
  RESOURCE_FAILURE_CODES,
} from "~/services/apiAdapters/contracts/resourceNative"
import {
  mergeResourceEdits,
  resourceValuesEqual,
} from "~/services/apiAdapters/nativeResources/editableChanges"
import { runNativeResourceMutation } from "~/services/apiAdapters/nativeResources/mutation"
import {
  createGptGodKey,
  deleteGptGodKey,
  fetchGptGodGroups,
  fetchGptGodKeyInventory,
  fetchGptGodKeys,
  updateGptGodKey,
} from "~/services/apiService/gptgod/keys"
import {
  splitGptGodList,
  type GptGodApiKey,
  type GptGodApiKeyWrite,
  type GptGodGroup,
} from "~/services/apiService/gptgod/type"
import type { ApiServiceRequest } from "~/services/apiTransport/type"
import { API_TYPES } from "~/services/verification/aiApiVerification"

import {
  createGptGodKeyEditor,
  GPTGOD_KEY_FIELD_IDS as field,
  toGptGodKeySnapshot,
  toGptGodKeyWrite,
  type GptGodKeyEditCommand,
} from "./keyResourceEditor"

const ACCOUNT_SCOPE_KEY = "account"

type Config = {
  account: AccountKeyResourceOpenInput["account"]
  request: ApiServiceRequest
}

/** Edit detail carries the group catalogue so the editor needs no extra read. */
type GptGodKeyEditDetail = GptGodApiKey & {
  editorGroups?: readonly GptGodGroup[]
}

const requireId = (id: string) => {
  const trimmed = id.trim()
  if (!trimmed) throw new Error("invalid_gptgod_key_id")
  return trimmed
}

const withOptions = (
  request: ApiServiceRequest,
  options?: ResourceOperationOptions,
): ApiServiceRequest =>
  options?.signal ? { ...request, abortSignal: options.signal } : request

/** Keep a missing list endpoint distinct from a missing key on either scan. */
function readInventory(request: ApiServiceRequest) {
  return fetchGptGodKeyInventory(request).catch((error: unknown) => {
    if (
      mapAccountKeyResourceFailure(error).code ===
      RESOURCE_FAILURE_CODES.NotFound
    )
      throw new AccountKeyResourceError({
        code: RESOURCE_FAILURE_CODES.Unavailable,
      })
    throw error
  })
}

/** Offset pagination can skip a key even if the total stays constant. */
async function readKey(request: ApiServiceRequest, id: string) {
  const matches = (key: GptGodApiKey) => String(key.id) === id
  const first = await readInventory(request)
  const found = first.keys.find(matches)
  if (found) return found

  let confirmed = first.complete
  if (first.complete && first.paginated) {
    const second = await readInventory(request)
    const recovered = second.keys.find(matches)
    if (recovered) return recovered
    const ids = new Set(first.keys.map((key) => key.id))
    confirmed =
      second.complete &&
      second.keys.length === ids.size &&
      second.keys.every((key) => ids.has(key.id))
  }
  throw new AccountKeyResourceError({
    code: confirmed
      ? RESOURCE_FAILURE_CODES.NotFound
      : RESOURCE_FAILURE_CODES.Unavailable,
  })
}

const toFacts = (
  key: GptGodApiKey,
  ref: AccountKeyResourceRef,
  context: AccountKeyFactContext,
): AccountKeyResourceProviderFacts => {
  const snapshot = toGptGodKeySnapshot(key)
  const createdAt = Date.parse(key.create_time.replace(" ", "T") + "+08:00")

  return {
    ref,
    displayName: snapshot.name || `Key ${key.id}`,
    maskedLabel: key.secret_hint || "",
    runtimeSecret: undefined,
    keyMask: readEdgeKeyMask(key.secret_hint),
    status:
      key.state === "active"
        ? "enabled"
        : key.state === "disabled"
          ? "disabled"
          : key.state === "expired"
            ? "expired"
            : "unknown",
    runtimeKey: {
      // Keys are redeemed against the site's own OpenAI-compatible gateway.
      baseUrl: GPTGOD_API_BASE_URL,
      modelAccess: {
        groups: snapshot.groupCode ? [snapshot.groupCode] : null,
        allowedModelIds: snapshot.models.length ? snapshot.models : null,
        suggestedModelIds: [],
      },
      ...(Number.isFinite(createdAt) ? { createdAt } : {}),
    },
    displayFacts: [
      keyBudgetFact(ref, context, {
        fieldId: field.Credits,
        operation: "api/user/api/list:tokens",
        metric: BUDGET_AMOUNT_FIELDS.Remaining,
        limitState: snapshot.unlimited
          ? BUDGET_LIMIT_STATES.Unlimited
          : BUDGET_LIMIT_STATES.Finite,
        remaining: snapshot.unlimited ? undefined : snapshot.credits,
        asset: { kind: ASSET_KINDS.Quota, ...GPTGOD_CREDIT_ASSET },
        enforcement: BUDGET_ENFORCEMENT.Hard,
        window: { kind: BUDGET_WINDOW_KINDS.Lifetime },
        scope: keyRestrictionScope({
          models: snapshot.models.length ? snapshot.models : undefined,
          groups: snapshot.groupCode ? [snapshot.groupCode] : undefined,
        }),
      }),
      {
        fieldId: field.Group,
        kind: "group",
        value: snapshot.groupCode,
        emptyValue: ACCOUNT_KEY_GROUP_EMPTY_VALUES.AccountGroup,
      },
      {
        fieldId: field.Models,
        kind: "restriction",
        role: "models",
        value: snapshot.models,
      },
      {
        fieldId: field.IpWhitelist,
        kind: "restriction",
        role: "ip",
        value: splitGptGodList(snapshot.ipWhitelist),
      },
      {
        fieldId: field.Admin,
        kind: "permission",
        role: "manage",
        granted: key.is_admin === 1,
      },
    ],
    fields: [
      {
        fieldId: field.Unlimited,
        kind: RESOURCE_DISPLAY_FACT_KINDS.Boolean,
        value: snapshot.unlimited,
      },
      {
        fieldId: field.Credits,
        kind: RESOURCE_DISPLAY_FACT_KINDS.Number,
        value: snapshot.credits,
      },
      {
        fieldId: field.Group,
        kind: RESOURCE_DISPLAY_FACT_KINDS.Text,
        value: snapshot.groupCode,
      },
      {
        fieldId: field.Models,
        kind: RESOURCE_DISPLAY_FACT_KINDS.List,
        value: snapshot.models,
      },
      {
        fieldId: field.IpWhitelist,
        kind: RESOURCE_DISPLAY_FACT_KINDS.Text,
        value: snapshot.ipWhitelist,
      },
    ],
    searchValues: [snapshot.name, String(key.id), snapshot.groupCode],
    actions: { canUpdate: true, canDelete: true },
  }
}

/**
 * GPT-GOD native key management.
 *
 * The inventory contains metadata only. Preserve the one-time create secret
 * through the shared acknowledgement flow; never offer a hint as a credential.
 */
export const gptGodAccountKeyResources = defineAccountKeyResourceCapability({
  siteType: SITE_TYPES.GPTGOD,
  requiresFreshUpdateDetail: (command: GptGodKeyEditCommand) =>
    !resourceValuesEqual(command.baseline, command.values),
  inventorySecretAvailability:
    INVENTORY_SECRET_AVAILABILITIES.CreateResponseOnly,
  defaultCreation: creationPolicies.EditorDefaults,
  openConfig: async (input): Promise<Config> => ({
    account: input.account,
    request: input.request,
  }),
  listScopes: async (config) => [
    {
      scopeKey: ACCOUNT_SCOPE_KEY,
      routeKey: ACCOUNT_SCOPE_KEY,
      displayName: config.account.name?.trim() || config.request.baseUrl,
      isDefault: true,
    },
  ],
  defaultScopeKey: () => ACCOUNT_SCOPE_KEY,
  encodeLocator: (id: string) => requireId(id),
  decodeLocator: (id: string) => requireId(id),
  locatorFromListItem: (key: GptGodApiKey) => requireId(String(key.id)),
  locatorFromDetail: (key: GptGodApiKey) => requireId(String(key.id)),
  list: async (config, _scope, _query, options) => {
    const items = await fetchGptGodKeys(withOptions(config.request, options))
    return { items, total: items.length }
  },
  // The deployment exposes no per-key detail endpoint; the inventory row is the
  // whole record.
  get: (config, _scope, id, options) =>
    readKey(withOptions(config.request, options), id),
  toListFacts: toFacts,
  toDetailFacts: toFacts,
  runtimeKey: {
    resolve: async () => ({
      kind: "unavailable",
      failure: { code: "unavailable" },
    }),
  },
  // Group options are provider-scoped facts, so the catalogue is read once per
  // detail load and carried on the detail the editor is built from.
  getEditDetail: async (
    config,
    _scope,
    id,
    options,
  ): Promise<GptGodKeyEditDetail> => {
    const request = withOptions(config.request, options)
    const [found, editorGroups] = await Promise.all([
      readKey(request, id),
      fetchGptGodGroups(request),
    ])
    return { ...found, editorGroups }
  },
  createEditor: async (config, _scope, options, _inventory, intent) =>
    createGptGodKeyEditor({
      request: withOptions(config.request, options),
      groups: await fetchGptGodGroups(withOptions(config.request, options)),
      intent,
    }),
  editEditor: (config, _scope, detail: GptGodKeyEditDetail) =>
    createGptGodKeyEditor({
      request: config.request,
      groups: detail.editorGroups ?? [],
      key: detail,
    }),
  create: async (config, scope, command: GptGodKeyEditCommand, options) => {
    const request = withOptions(config.request, options)
    const result = await runNativeResourceMutation({
      request,
      execute: (mutationRequest) =>
        createGptGodKey(mutationRequest, toGptGodKeyWrite(command.values)),
      mapFailure: mapAccountKeyResourceFailure,
    })
    if (result.certainty !== "applied") return result

    const secretInput = {
      displayName: command.values.name,
      secret: result.value.secret,
      credential: {
        accountName: config.account.name || "GPT-GOD",
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        baseUrl: new URL(GPTGOD_API_BASE_URL).origin,
        tagIds: [],
      },
    }
    if (result.value.id === null) {
      return {
        certainty: "applied" as const,
        value: {
          detail: null,
          createdSecret: createUnattributedAccountCreatedRuntimeSecret({
            accountId: config.account.id,
            ...secretInput,
          }),
        },
      }
    }

    // A later inventory failure must never discard this response-only secret.
    // The accepted create supplies identity; the submitted fields describe the
    // confirmed resource until the normal inventory refresh supplies metadata.
    return {
      certainty: "applied" as const,
      value: {
        detail: {
          ...toGptGodKeyWrite(command.values),
          id: result.value.id,
          create_time: "",
        },
        createdSecret: createAccountKeyResourceCreatedRuntimeSecret({
          ref: {
            accountId: config.account.id,
            siteType: SITE_TYPES.GPTGOD,
            scopeKey: scope.scopeKey,
            resourceId: String(result.value.id),
          },
          ...secretInput,
        }),
      },
    }
  },
  update: async (
    config,
    _scope,
    { current: detail },
    command: GptGodKeyEditCommand,
    options,
  ) => {
    const latest = toGptGodKeySnapshot(detail)
    const previousWrite = toGptGodKeyWrite(latest)
    // Unlimited and remaining credits are one native `tokens` field. Merge
    // that field atomically so a concurrent budget cannot replace an explicit
    // zero while the independent unlimited toggle appears unchanged.
    const mergedWrite = mergeResourceEdits(
      toGptGodKeyWrite(command.baseline),
      toGptGodKeyWrite(command.values),
      previousWrite,
    )
    if (!mergedWrite) {
      return {
        certainty: "not-applied" as const,
        failure: { code: RESOURCE_FAILURE_CODES.ResourceChanged },
      }
    }

    const changed = (
      Object.keys(mergedWrite) as (keyof GptGodApiKeyWrite)[]
    ).filter(
      (key) => !resourceValuesEqual(mergedWrite[key], previousWrite[key]),
    )
    if (changed.length === 0) {
      return { certainty: "applied" as const, value: detail }
    }

    // The console accepts no version or conditional write. Same-field edits
    // made after the fresh read remain last-writer-wins, even with readback.
    const patch = Object.fromEntries(
      changed.map((key) => [key, mergedWrite[key]]),
    )
    const request = withOptions(config.request, options)
    const result = await runNativeResourceMutation({
      request,
      execute: (mutationRequest) =>
        updateGptGodKey(mutationRequest, detail.id, patch),
      mapFailure: mapAccountKeyResourceFailure,
    })
    if (result.certainty === "not-applied") return result

    try {
      const keys = await fetchGptGodKeys(request)
      const actual = keys.find((key) => key.id === detail.id)
      if (actual) {
        const applied = toGptGodKeyWrite(toGptGodKeySnapshot(actual))
        if (
          changed.every((key) =>
            resourceValuesEqual(applied[key], mergedWrite[key]),
          )
        ) {
          return { certainty: "applied" as const, value: actual }
        }
      }
      return {
        certainty: "possibly-applied" as const,
        failure: mapAccountKeyResourceUncertainFailure(undefined),
      }
    } catch (error) {
      return {
        certainty: "possibly-applied" as const,
        failure: mapAccountKeyResourceUncertainFailure(error),
      }
    }
  },
  delete: async (config, _scope, id, options) => {
    const result = await runNativeResourceMutation({
      request: withOptions(config.request, options),
      execute: (request) => deleteGptGodKey(request, Number(id)),
      mapFailure: mapAccountKeyResourceFailure,
    })
    return result.certainty === "applied"
      ? { certainty: "applied", value: undefined }
      : result
  },
  mapFailure: mapAccountKeyResourceFailure,
})
