import { GPTGOD_INFERENCE_ORIGIN } from "~/services/accountSiteDefinitions/identifiers"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { fetchApiResponse } from "~/services/apiTransport/request"
import {
  API_DIRECT_REQUEST_REASONS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { isRecord } from "~/utils/core/object"
import { t } from "~/utils/i18n/core"

import { GPTGOD_GATEWAY_ACCOUNT_PATH as endpoint } from "./constants"
import { parseGptGodIdentity } from "./identity"

/** Used only for saved-account identity checks and read-only gateway fallback. */
export async function fetchGptGodGatewayAccount(
  key: string,
  expectedUserId: string,
  request?: Pick<
    ApiServiceRequest,
    "abortSignal" | "abortDeadline" | "requestTimeoutMs"
  >,
) {
  if (!expectedUserId.trim())
    throw new ApiError(
      t("accountDialog:form.credentials.gptgod.backupKeyMismatch"),
      undefined,
      endpoint,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  const { ok, status, body } = await fetchApiResponse<unknown>(
    {
      abortSignal: request?.abortSignal,
      abortDeadline: request?.abortDeadline,
      requestTimeoutMs: request?.requestTimeoutMs,
      baseUrl: GPTGOD_INFERENCE_ORIGIN,
      auth: { authType: AuthTypeEnum.None },
      directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
    },
    {
      endpoint,
      currentTabTransport: "disabled",
      options: {
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        headers: { Authorization: `Bearer ${key}` },
      },
    },
  )
  const failure = t("accountDialog:form.credentials.gptgod.backupKeyInvalid")
  if (!ok) throw new ApiError(failure, status, endpoint)
  const identity = parseGptGodIdentity(body)
  const data = isRecord(body) && isRecord(body.data) ? body.data : undefined
  if (
    !identity ||
    !data ||
    typeof data.tokens !== "number" ||
    !Number.isFinite(data.tokens) ||
    data.tokens < 0
  )
    throw new ApiError(
      failure,
      undefined,
      endpoint,
      API_ERROR_CODES.JSON_PARSE_ERROR,
    )
  if (identity.id !== expectedUserId.trim())
    throw new ApiError(
      t("accountDialog:form.credentials.gptgod.backupKeyMismatch"),
      undefined,
      endpoint,
      API_ERROR_CODES.ACCOUNT_IDENTITY_MISMATCH,
    )
  return {
    credits: data.tokens,
    inviteCode:
      typeof data.invite_code === "string" ? data.invite_code.trim() : "",
  }
}
