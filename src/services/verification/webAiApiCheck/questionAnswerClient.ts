import type { QuestionAnswerRequest } from "~/services/verification/modelQuality/questionAnswer"

import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "./messaging"
import { withProbeCancellation } from "./withProbeCancellation"

/** Delegate one question to background while retaining caller-owned cancellation. */
export async function runQuestionAnswerInBackground({
  abortSignal,
  onProgress,
  ...request
}: QuestionAnswerRequest) {
  return withProbeCancellation(abortSignal, onProgress, async (runId) => {
    const response = await sendWebAiApiCheckMessage(
      WebAiApiCheckMessageTypes.RunQuestionAnswer,
      { ...request, runId },
    )
    abortSignal?.throwIfAborted()
    if (!response.success) throw new Error(response.error)
    return response.result
  })
}
