import type { AccountSiteType } from "~/constants/siteType"
import { withImportDispatch } from "~/services/apiAdapters/managedResources/shared/importCancellation"
import type { RequestScheduling } from "~/services/apiTransport/requestScheduling"
import { API_DIRECT_REQUEST_REASONS } from "~/services/apiTransport/type"
import type {
  ApiServiceRequest,
  ApiTransportRequestObserver,
} from "~/services/apiTransport/type"
import {
  type ManagedSiteMutationConfirmedEffect,
  type ManagedSiteMutationDiagnostic,
} from "~/services/managedSites/mutations/contracts"
import {
  runManagedSiteMutationStep,
  type ManagedSiteMutationSequence,
  type ManagedSiteMutationStepRunResult,
} from "~/services/managedSites/mutations/execution"
import { AuthTypeEnum } from "~/types"

type ManagedSiteApiServiceConfig = {
  baseUrl: string
  adminToken: string
  userId: string
}

type ManagedSiteApiServiceRequestOptions = {
  siteType?: AccountSiteType
  requestScheduling?: RequestScheduling
  signal?: AbortSignal | null
  beforeDispatchSignal?: AbortSignal
  bypassSiteRequestLimit?: boolean
  observer?: ApiTransportRequestObserver
}

/**
 * Converts persisted managed-site admin config into an API-service request.
 */
export function toManagedSiteApiServiceRequest(
  config: ManagedSiteApiServiceConfig,
  options?: ManagedSiteApiServiceRequestOptions,
) {
  return {
    directRequestReason: API_DIRECT_REQUEST_REASONS.CredentialIsolation,
    siteType: options?.siteType,
    baseUrl: config.baseUrl,
    auth: {
      authType: AuthTypeEnum.AccessToken,
      accessToken: config.adminToken,
      userId: config.userId,
    },
    ...(options?.requestScheduling
      ? { requestScheduling: options.requestScheduling }
      : {}),
    ...(options?.signal ? { abortSignal: options.signal } : {}),
    ...(options?.bypassSiteRequestLimit
      ? { bypassSiteRequestLimit: true }
      : {}),
    ...(options?.observer ? { observer: options.observer } : {}),
  }
}

/** Binds provider identity while retaining shared cancellation and scheduling options. */
export function createManagedSiteApiServiceRequest(siteType: AccountSiteType) {
  return (
    config: ManagedSiteApiServiceConfig,
    options?: ManagedSiteApiServiceRequestOptions,
  ) => toManagedSiteApiServiceRequest(config, { ...options, siteType })
}

type ManagedSiteApiServiceMutationAttempt<TResponse> =
  | { kind: "response"; response: TResponse }
  | { kind: "response-error"; error: unknown }

/**
 * Runs one REST mutation while preserving transport lifecycle evidence for the
 * provider-owned response and response-error classifiers.
 */
export async function runManagedSiteApiServiceMutationStep<
  TEffect extends ManagedSiteMutationConfirmedEffect,
  TResponse,
  TData,
>(input: {
  config: ManagedSiteApiServiceConfig
  siteType?: AccountSiteType
  options?: Omit<ManagedSiteApiServiceRequestOptions, "observer">
  sequence: ManagedSiteMutationSequence<TEffect>
  effect: NoInfer<TEffect>
  execute(request: ApiServiceRequest): Promise<TResponse>
  classifyResponse(
    response: TResponse,
  ):
    | { outcome: "applied"; data: TData }
    | { outcome: "rejected"; diagnostic: ManagedSiteMutationDiagnostic }
  classifyResponseError(error: unknown): {
    outcome: "rejected"
    diagnostic: ManagedSiteMutationDiagnostic
  }
}): Promise<ManagedSiteMutationStepRunResult<TData>> {
  return withImportDispatch(input.options, async (options) =>
    runManagedSiteMutationStep({
      sequence: input.sequence,
      effect: input.effect,
      execute: async (observer) => {
        let responseReceived = false
        const requestObserver: ApiTransportRequestObserver = {
          onDispatch() {
            options?.onMutationDispatch?.()
            observer.onDispatch()
          },
          onResponse() {
            responseReceived = true
            observer.onResponse()
          },
        }

        try {
          return {
            kind: "response",
            response: await input.execute(
              toManagedSiteApiServiceRequest(input.config, {
                ...options,
                siteType: input.siteType ?? input.options?.siteType,
                observer: requestObserver,
              }),
            ),
          } satisfies ManagedSiteApiServiceMutationAttempt<TResponse>
        } catch (error) {
          if (!responseReceived) throw error
          return {
            kind: "response-error",
            error,
          } satisfies ManagedSiteApiServiceMutationAttempt<TResponse>
        }
      },
      classifyResponse: (attempt) =>
        attempt.kind === "response"
          ? input.classifyResponse(attempt.response)
          : input.classifyResponseError(attempt.error),
    }),
  )
}
