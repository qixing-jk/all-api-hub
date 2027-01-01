import { describe, expect, it, vi } from "vitest"

import { SUB2API_PANEL_PROOF_REASONS } from "~/constants/sub2api"
import {
  getFirstModelDataDisplayErrorReason,
  getModelDataDisplayErrorReason,
  getModelDataFailureReason,
  isAccountVisiblePlazaProofError,
} from "~/features/ModelList/catalog/modelDataDiagnostics"
import { SUB2API_MODEL_PLAZA_ENDPOINT } from "~/services/apiService/sub2api/type"
import { API_ERROR_CODES, ApiError } from "~/services/apiTransport/errors"
import { MODEL_LIST_DATA_ERROR_CODES } from "~/services/modelCatalog/errors"

it("keeps the site's recovery instructions for partial catalog failures", () => {
  const message = "credential: expired. Sign in again to restore access."
  const error = new ApiError(message, 503, "/api/pricing")

  expect(getFirstModelDataDisplayErrorReason([error], vi.fn() as never)).toBe(
    message,
  )
})

describe("account-visible plaza failure messages", () => {
  it.each([
    [
      MODEL_LIST_DATA_ERROR_CODES.NO_AVAILABLE_KEYS,
      "status.fallback.noKeysTitle",
    ],
    [
      MODEL_LIST_DATA_ERROR_CODES.UNSUPPORTED_SOURCE,
      "accountSummary.failureReasons.unsupportedSource",
    ],
  ] as const)("localizes model data error %s", (code, expected) => {
    const translate = vi.fn((key: string) => key)
    const error = new ApiError("failure", 400, "/models", code as never)
    expect(getModelDataDisplayErrorReason(error, translate as never)).toBe(
      expected,
    )
  })

  it.each([
    [{ code: API_ERROR_CODES.TEMP_WINDOW_PERMISSION_REQUIRED }, "permission"],
    [{ statusCode: 408 }, "timeout"],
    [{ statusCode: 429 }, "rateLimit"],
    [{ statusCode: 422 }, "validation"],
    ["private upstream response", "unknown"],
  ] as const)(
    "localizes %j without echoing raw diagnostics",
    (error, reason) => {
      const translate = vi.fn((key: string) => key)
      expect(getModelDataFailureReason(error, translate as never, true)).toBe(
        `status.failureReasons.${reason}`,
      )
    },
  )

  it("explains how to recover when the website session proof is rejected", () => {
    const translate = vi.fn((key: string) => key)
    const error = new ApiError(
      "messages:errors.api.browserProofRejected",
      401,
      SUB2API_MODEL_PLAZA_ENDPOINT,
      API_ERROR_CODES.REQUEST_PROOF_INVALID,
    )

    expect(getModelDataFailureReason(error, translate as never, true)).toBe(
      "status.browserProofDescription",
    )
    expect(translate).toHaveBeenCalledExactlyOnceWith(
      "status.browserProofDescription",
    )
  })

  it.each(Object.values(SUB2API_PANEL_PROOF_REASONS))(
    "recognizes %s from upstream",
    (reason) => {
      const translate = vi.fn((key: string) => key)
      const error = new ApiError(
        "Invalid browser request proof",
        401,
        SUB2API_MODEL_PLAZA_ENDPOINT,
        API_ERROR_CODES.HTTP_401,
        reason,
      )

      expect(getModelDataFailureReason(error, translate as never, true)).toBe(
        "status.browserProofDescription",
      )
      expect(isAccountVisiblePlazaProofError(error)).toBe(true)
    },
  )

  it("does not classify an ordinary unauthorized response as a proof failure", () => {
    const error = new ApiError(
      "Unauthorized",
      401,
      SUB2API_MODEL_PLAZA_ENDPOINT,
      API_ERROR_CODES.HTTP_401,
    )

    expect(isAccountVisiblePlazaProofError(error)).toBe(false)
  })

  it("uses account-neutral recovery copy for unauthorized requests", () => {
    const translate = vi.fn((key: string) => key)
    const error = new ApiError(
      "messages:sub2api.loginRequired",
      401,
      SUB2API_MODEL_PLAZA_ENDPOINT,
      API_ERROR_CODES.HTTP_401,
    )

    expect(getModelDataFailureReason(error, translate as never)).toBe(
      "status.failureReasons.auth",
    )
  })
})
