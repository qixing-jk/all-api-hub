import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { isSafeHttpMethod } from "~/services/apiTransport/httpMethods"
import { fetchApi } from "~/services/apiTransport/request"
import { notifyApiTransportObserver } from "~/services/apiTransport/requestExecution"
import type {
  ApiResponseErrorDecoder,
  ApiServiceRequest,
} from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types/auth"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import {
  allowsConsoleApiKeyReadRecovery,
  runConsoleApiKeyRequest,
} from "../consoleApiKeyCredentialRequest"
import {
  CONSOLE_API_KEY_CREDENTIAL_KINDS as credentialKinds,
  type ConsoleApiKeyCredentialKind,
} from "../consoleApiKeyCredentials"
import { TEAMO_ROUTER_ENDPOINTS } from "./constants"
import {
  encodeTeamorouterCredentials,
  isTeamorouterApiKey,
  parseTeamorouterCredentials,
} from "./credentials"
import {
  createTeamorouterIdentityMismatchError,
  invalidTeamorouterResponse,
  parseTeamorouterIdentity,
} from "./parsing"

/** Attribute rejection only to the gateway's credential error envelope. */
const decodeCredentialRejection: ApiResponseErrorDecoder = ({
  status,
  body,
}) => {
  if (status !== 401 || !isRecord(body) || !isRecord(body.error)) return null
  const { code, type } = body.error
  if (
    code !== 401 ||
    (type !== "invalid_api_key" && type !== "missing_auth_credential")
  )
    return null
  return { kind: "http", message: "TeamoRouter credential rejected" }
}

/**
 * Reads one gateway response.
 *
 * `/v1/*` answers `{code,message,data,request_id}` with `code` set to `"ok"` or
 * `0` on success; `/api/*` account routes answer their payload either raw
 * (`/api/user/me`, `/api/referrals/summary`) or wrapped in the same envelope
 * (`/api/announcement-center/feed`). A body without a `code` field is therefore
 * taken as the payload itself. Business failures can arrive with HTTP 200 and a
 * non-success `code`, so the status alone is not the contract.
 */
async function readTeamorouterPayload(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit,
): Promise<unknown> {
  const method = (options.method ?? "GET").toUpperCase()
  const isRead = isSafeHttpMethod(method)
  const body = await fetchApi<unknown>(
    {
      ...request,
      // Reads do not establish that a mutation was dispatched upstream.
      observer: isRead ? undefined : request.observer,
    },
    {
      endpoint,
      options: { cache: "no-store", ...options },
      currentTabTransport: "disabled",
      errorResponseDecoder: decodeCredentialRejection,
    },
    false,
  )
  if (!isRecord(body)) return body
  if (!("code" in body)) return body
  if (body.code !== 0 && body.code !== "ok") {
    const message = typeof body.message === "string" ? body.message : ""
    throw new ApiError(
      message || "TeamoRouter request failed",
      undefined,
      endpoint,
      API_ERROR_CODES.BUSINESS_ERROR,
    )
  }
  if (!("data" in body)) return invalidTeamorouterResponse(endpoint)
  if (!isRead)
    notifyApiTransportObserver(request.observer, "onMutationAccepted")
  return body.data
}

/** Validate the credential fields and unwrap the provider-selected bearer. */
function selectNativeCredential(request: ApiServiceRequest) {
  const { apiKey, consoleToken } = parseTeamorouterCredentials(
    request.auth.accessToken,
  )
  const accessToken = apiKey || consoleToken
  if (
    (apiKey && !isTeamorouterApiKey(apiKey)) ||
    consoleToken.startsWith("sk-teamo-")
  ) {
    throw new ApiError(
      t("accountDialog:teamoRouterCredentials.credentialFieldMismatch"),
      401,
      undefined,
      API_ERROR_CODES.HTTP_401,
    )
  }
  if (!accessToken) {
    throw new ApiError(
      "TeamoRouter credential required",
      401,
      undefined,
      API_ERROR_CODES.HTTP_401,
    )
  }
  return { ...request, auth: { ...request.auth, accessToken } }
}

/** Recover one account read operation without changing the saved credentials. */
export async function withTeamorouterReadCredentialRecovery<
  Request extends ApiServiceRequest,
  T,
>(request: Request, read: (selected: Request) => Promise<T>) {
  if (request.auth.authType === AuthTypeEnum.None)
    return { value: await read(request), usedFallback: false }
  selectNativeCredential(request)
  const credentials = parseTeamorouterCredentials(request.auth.accessToken)
  const expectedId = String(request.auth.userId ?? "").trim()
  const selectedRequest = (
    kind: ConsoleApiKeyCredentialKind,
    secret: string,
  ): Request => ({
    ...request,
    auth: {
      ...request.auth,
      accessToken: encodeTeamorouterCredentials({
        apiKey: "",
        consoleToken: "",
        [kind]: secret,
      }),
    },
  })
  return runConsoleApiKeyRequest({
    credentials,
    primary: credentials.apiKey
      ? credentialKinds.ApiKey
      : credentialKinds.ConsoleToken,
    allowFallback: Boolean(expectedId),
    signal: request.abortSignal,
    execute: (kind, secret) => read(selectedRequest(kind, secret)),
    beforeFallback: async (kind, secret) => {
      const identity = parseTeamorouterIdentity(
        await readTeamorouterPayload(
          selectNativeCredential(selectedRequest(kind, secret)),
          TEAMO_ROUTER_ENDPOINTS.Identity,
          { method: "GET" },
        ),
      )
      if (identity.userId !== expectedId)
        throw createTeamorouterIdentityMismatchError(
          TEAMO_ROUTER_ENDPOINTS.Identity,
        )
    },
  })
}

/** Account reads may recover once; mutations always use their selected credential once. */
export async function fetchTeamorouterPayload(
  request: ApiServiceRequest,
  endpoint: string,
  options: RequestInit = {},
): Promise<unknown> {
  const execute = (selected: ApiServiceRequest) =>
    readTeamorouterPayload(
      selected.auth.authType === AuthTypeEnum.None
        ? selected
        : selectNativeCredential(selected),
      endpoint,
      options,
    )
  if (allowsConsoleApiKeyReadRecovery(options.method ?? "GET"))
    return (await withTeamorouterReadCredentialRecovery(request, execute)).value
  return execute(request)
}
