import type { createModel } from "~/services/verification/aiApiVerification/providers"
import { prepareVerificationProfileHeaders } from "~/services/verification/aiApiVerification/requestProfiles"
import {
  getProbeSecrets,
  toSanitizedErrorSummary,
} from "~/services/verification/aiApiVerification/utils"

/** Keep each attempt's generated client identity paired with its own redaction values. */
export function prepareQualityRequest(
  params: Parameters<typeof createModel>[0],
) {
  const profile = prepareVerificationProfileHeaders(
    params.requestProfile,
    params.requestHeaders,
    params.modelId,
    params.requestProfileEnhanced,
  )
  return {
    connection: { ...params, requestHeaders: profile.requestHeaders },
    secrets: getProbeSecrets({ apiKey: params.apiKey, ...profile }),
  }
}

/** Avoid masking replacement markers again when a short custom header matches them. */
export class QuestionAnswerGenerationError extends Error {
  constructor(error: unknown, secrets: string[]) {
    super(toSanitizedErrorSummary(error, secrets))
  }
}
