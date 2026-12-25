import type { AccountSiteType } from "~/constants/siteType"
import { CREATED_RUNTIME_SECRET_CORRELATION_KINDS as correlationKinds } from "~/services/accounts/keys/createdRuntimeSecret"
import {
  ACCOUNT_KEY_RESOURCE_FAILURE_CODES,
  ACCOUNT_KEY_RESOURCE_LOCAL_METADATA,
  AccountKeyResourceError,
  ACCOUNT_KEY_RESOURCE_EDIT_ACTIONS as editActions,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import type {
  AccountKeyResourceCollection,
  AccountKeyResourceFacts,
  AccountKeyResourceRef,
  AccountKeyScope,
  ResourceFailure,
  ResourceOperationOptions,
} from "~/services/apiAdapters/contracts/accountKeyResource"
import { NATIVE_RESOURCE_MUTATION_CERTAINTIES } from "~/services/apiAdapters/contracts/resourceNative"
import {
  assertNativeResourceFacts,
  createNativeResourceRefBoundary,
  isNativeResourceBoundaryError,
  NATIVE_RESOURCE_MUTATION_RESOLUTION_STATUSES,
  resolveNativeResourceMutation,
} from "~/services/apiAdapters/nativeResources/factory"

import type { AccountKeyResourceDefinition } from "./definition"
import { createAccountKeyResourceEditor } from "./editor"
import {
  mapMutationOperation,
  mapOperation,
  toAccountKeyResourceError,
  unexpectedFailure,
  validationFailure,
} from "./operationErrors"
import { isAccountKeyResourceRefFor } from "./ref"
import { cloneScope } from "./scopeInventory"

/** Correlates all collection reads and mutations with one frozen account/site/scope identity. */
export function createAccountKeyResourceCollection<
  TConfig,
  TLocator,
  TListItem,
  TDetail,
  TUpdateCommand,
  TFailure,
>({
  definition,
  config,
  accountId,
  siteType,
  resolvedScope,
  mapFailure,
}: {
  definition: Pick<
    AccountKeyResourceDefinition<
      TConfig,
      TLocator,
      TListItem,
      TDetail,
      never,
      TUpdateCommand,
      TFailure
    >,
    | "encodeLocator"
    | "decodeLocator"
    | "locatorFromListItem"
    | "locatorFromDetail"
    | "list"
    | "get"
    | "editEditor"
    | "statusActions"
    | "getEditDetail"
    | "update"
    | "requiresFreshUpdateDetail"
    | "delete"
    | "revoke"
  > & {
    toListFacts(
      item: TListItem,
      ref: AccountKeyResourceRef,
    ): AccountKeyResourceFacts
    toDetailFacts(
      detail: TDetail,
      ref: AccountKeyResourceRef,
    ): AccountKeyResourceFacts
  }
  config: TConfig
  accountId: string
  siteType: AccountSiteType
  resolvedScope: AccountKeyScope
  mapFailure: (error: unknown) => ResourceFailure
}): AccountKeyResourceCollection {
  const canonicalScopeKey = resolvedScope.scopeKey
  const canonicalRouteKey = resolvedScope.routeKey
  const providerScope = cloneScope({
    ...resolvedScope,
    scopeKey: canonicalScopeKey,
    routeKey: canonicalRouteKey,
  })
  const publicScope = cloneScope({
    ...resolvedScope,
    scopeKey: canonicalScopeKey,
    routeKey: canonicalRouteKey,
  })
  const refBoundary = createNativeResourceRefBoundary<
    AccountKeyResourceRef,
    TLocator
  >({
    scopeKey: canonicalScopeKey,
    encodeLocator: definition.encodeLocator,
    decodeLocator: definition.decodeLocator,
    buildRef: (resourceId) =>
      Object.freeze({
        accountId,
        siteType,
        scopeKey: canonicalScopeKey,
        resourceId,
      }),
    matchesRef: (value): value is AccountKeyResourceRef =>
      isAccountKeyResourceRefFor(value, {
        accountId,
        siteType,
        scopeKey: canonicalScopeKey,
      }),
  })
  const createRef = (locator: TLocator) => {
    try {
      return refBoundary.createRef(locator)
    } catch (error) {
      if (isNativeResourceBoundaryError(error)) throw unexpectedFailure()
      throw error
    }
  }
  const decodeRef = (ref: unknown) => {
    try {
      return refBoundary.decodeRef(ref)
    } catch (error) {
      if (isNativeResourceBoundaryError(error)) throw validationFailure()
      throw error
    }
  }
  const projectFacts = (
    facts: AccountKeyResourceFacts,
    ref: AccountKeyResourceRef,
  ) => {
    try {
      return assertNativeResourceFacts(facts, ref, refBoundary.refsMatch)
    } catch (error) {
      if (isNativeResourceBoundaryError(error)) throw unexpectedFailure()
      throw error
    }
  }
  const readDetail = async (
    ref: unknown,
    readOptions?: ResourceOperationOptions,
  ) => {
    const decoded = decodeRef(ref)
    const detail = await definition.get(
      config,
      providerScope,
      decoded.locator,
      readOptions,
    )
    const actualRef = createRef(definition.locatorFromDetail(detail))
    if (!refBoundary.refsMatch(actualRef, decoded.ref)) {
      throw unexpectedFailure()
    }
    return { detail, ref: decoded.ref }
  }
  return {
    ...(definition.revoke
      ? {
          revoke: (
            ref: AccountKeyResourceRef,
            options?: ResourceOperationOptions,
          ) =>
            mapOperation(async () => {
              const decoded = decodeRef(ref)
              const resolution = resolveNativeResourceMutation(
                await mapMutationOperation(
                  () =>
                    definition.revoke!(
                      config,
                      providerScope,
                      decoded.locator,
                      options,
                    ),
                  mapFailure,
                ),
              )
              if (
                resolution.status ===
                NATIVE_RESOURCE_MUTATION_RESOLUTION_STATUSES.NotApplied
              )
                throw new AccountKeyResourceError(
                  mapFailure(resolution.failure),
                )
              if (
                resolution.status ===
                NATIVE_RESOURCE_MUTATION_RESOLUTION_STATUSES.Uncertain
              )
                throw new AccountKeyResourceError({
                  ...mapFailure(resolution.failure),
                  code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
                })
              const actualRef = createRef(
                definition.locatorFromDetail(resolution.value),
              )
              if (!refBoundary.refsMatch(actualRef, decoded.ref))
                throw unexpectedFailure()
              return projectFacts(
                definition.toDetailFacts(resolution.value, actualRef),
                actualRef,
              )
            }, mapFailure),
        }
      : {}),
    scope: publicScope,
    list: (query, listOptions) =>
      mapOperation(async () => {
        const page = await definition.list(
          config,
          providerScope,
          query,
          listOptions,
        )
        return {
          items: page.items.map((item) => {
            const ref = createRef(definition.locatorFromListItem(item))
            return projectFacts(definition.toListFacts(item, ref), ref)
          }),
          ...(page.total === undefined ? {} : { total: page.total }),
          ...(page.nextCursor === undefined
            ? {}
            : { nextCursor: page.nextCursor }),
        }
      }, mapFailure),
    get: (ref, getOptions) =>
      mapOperation(async () => {
        const current = await readDetail(ref, getOptions)
        return projectFacts(
          definition.toDetailFacts(current.detail, current.ref),
          current.ref,
        )
      }, mapFailure),
    openEditEditor: (ref, editorOptions, intent) =>
      mapOperation(async () => {
        const decoded = decodeRef(ref)
        if (intent?.snapshot) projectFacts(intent.snapshot, decoded.ref)
        const current = definition.getEditDetail
          ? {
              ref: decoded.ref,
              detail: await definition.getEditDetail(
                config,
                providerScope,
                decoded.locator,
                editorOptions,
                intent,
              ),
            }
          : await readDetail(ref, editorOptions)
        if (
          !refBoundary.refsMatch(
            createRef(definition.locatorFromDetail(current.detail)),
            current.ref,
          )
        )
          throw unexpectedFailure()
        const statusAction =
          intent?.action === editActions.Enable ||
          intent?.action === editActions.Disable
            ? intent.action
            : undefined
        const handler = statusAction
          ? definition.statusActions?.[statusAction]
          : undefined
        if (statusAction && (!handler || !handler.available(current.detail)))
          throw validationFailure()
        const editorDefinition = handler
          ? {
              action: statusAction,
              fields: [],
              initialValues: {},
              validate: () => ({ valid: true as const }),
              buildCommand: () =>
                handler.buildCommand(config, providerScope, current.detail),
            }
          : definition.editEditor(config, providerScope, current.detail, intent)
        return createAccountKeyResourceEditor({
          mapFailure,
          editorDefinition,
          resolveDestinationScopeKey: () => canonicalScopeKey,
          mutate: async (command, submitOptions) => {
            let latest = current
            try {
              if (
                editorDefinition.mutationKind !==
                  ACCOUNT_KEY_RESOURCE_LOCAL_METADATA &&
                definition.requiresFreshUpdateDetail(command, current.detail)
              )
                latest = await readDetail(current.ref, submitOptions)
            } catch (error) {
              // No provider mutation has run: retain actionable read failures
              // and allow the same draft to be retried after access recovers.
              throw new AccountKeyResourceError(
                toAccountKeyResourceError(error, mapFailure).failure,
                NATIVE_RESOURCE_MUTATION_CERTAINTIES.NotApplied,
              )
            }
            const result = await definition.update(
              config,
              providerScope,
              { baseline: current.detail, current: latest.detail },
              command,
              submitOptions,
            )
            if (
              result.certainty !== NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied
            )
              return result
            return {
              certainty: NATIVE_RESOURCE_MUTATION_CERTAINTIES.Applied,
              value: {
                detail: result.value,
                createdSecret: result.createdSecret,
              },
            }
          },
          projectApplied: ({ detail, createdSecret }) => {
            const returnedRef = createRef(definition.locatorFromDetail(detail))
            if (!refBoundary.refsMatch(returnedRef, current.ref)) {
              throw unexpectedFailure()
            }
            if (
              createdSecret &&
              (createdSecret.correlation.kind !==
                correlationKinds.AccountKeyResource ||
                !refBoundary.refsMatch(
                  createdSecret.correlation.ref,
                  returnedRef,
                ))
            ) {
              throw unexpectedFailure()
            }
            return {
              ...(createdSecret ? { createdSecret } : {}),
              ...(editorDefinition.mutationKind ===
              ACCOUNT_KEY_RESOURCE_LOCAL_METADATA
                ? { refreshPolicy: ACCOUNT_KEY_RESOURCE_LOCAL_METADATA }
                : {}),
              facts: projectFacts(
                definition.toDetailFacts(detail, returnedRef),
                returnedRef,
              ),
            }
          },
        })
      }, mapFailure),
    delete: (ref, deleteOptions) =>
      mapOperation(async () => {
        const { locator } = decodeRef(ref)
        const resolution = resolveNativeResourceMutation(
          await mapMutationOperation(
            () =>
              definition.delete(config, providerScope, locator, deleteOptions),
            mapFailure,
          ),
        )
        if (
          resolution.status ===
          NATIVE_RESOURCE_MUTATION_RESOLUTION_STATUSES.NotApplied
        ) {
          throw new AccountKeyResourceError(mapFailure(resolution.failure))
        }
        if (
          resolution.status ===
          NATIVE_RESOURCE_MUTATION_RESOLUTION_STATUSES.Uncertain
        ) {
          const failure = mapFailure(resolution.failure)
          throw new AccountKeyResourceError({
            code: ACCOUNT_KEY_RESOURCE_FAILURE_CODES.MutationStateUncertain,
            ...(failure.rateLimited ? { rateLimited: true } : {}),
            ...(failure.message ? { message: failure.message } : {}),
            ...(failure.upstreamCode
              ? { upstreamCode: failure.upstreamCode }
              : {}),
          })
        }
      }, mapFailure),
  }
}
