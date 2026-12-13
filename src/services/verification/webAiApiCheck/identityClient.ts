import type { IdentityRunner } from "../modelQuality/modelAuthenticity"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "./messaging"
import { withProbeCancellation } from "./withProbeCancellation"

/** Send only the selected connection to the extension background. */
export const runIdentityInBackground: IdentityRunner = (
  { abortSignal, ...request },
  onProgress,
) =>
  withProbeCancellation(
    abortSignal,
    onProgress && (({ step }) => onProgress(step)),
    async (runId) => {
      const response = await sendWebAiApiCheckMessage(
        WebAiApiCheckMessageTypes.RunIdentityProbe,
        { ...request, runId },
      )
      if (!response.success) throw new Error("Identity probe failed")
      return response.result
    },
  )
