import { safeRandomUUID } from "~/utils/core/identifier"

import type { VerificationProgressCallback } from "../aiApiVerification/generationProgress"
import { subscribeGenerationProgress } from "./generationProgress"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "./messaging"

/** Cancel exactly the dispatched step, with no replay on transport failure. */
export async function withProbeCancellation<T>(
  signal: AbortSignal | undefined,
  onProgress: VerificationProgressCallback | undefined,
  dispatch: (runId: string) => Promise<T>,
) {
  signal?.throwIfAborted()
  const runId = safeRandomUUID()
  const unsubscribe = onProgress
    ? subscribeGenerationProgress(runId, (progress) => {
        if (!signal?.aborted) onProgress(progress)
      })
    : undefined
  const cancel = () => {
    void sendWebAiApiCheckMessage(WebAiApiCheckMessageTypes.CancelRunProbe, {
      runId,
    }).catch(() => undefined)
  }
  signal?.addEventListener("abort", cancel, { once: true })
  try {
    return await dispatch(runId)
  } finally {
    unsubscribe?.()
    signal?.removeEventListener("abort", cancel)
  }
}
