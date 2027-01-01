import { RuntimeActionIds } from "~/constants/runtimeActions"
import { sendTabMessageWithRetry } from "~/utils/browser/runtimeMessages"

/** The page did not become ready and no protection page was confirmed. */
export class TabLoadTimeoutError extends Error {}

/** A loaded protection page remained blocked throughout the bounded wait. */
export class ProtectionPageTimeoutError extends Error {
  constructor(
    message = "Protection page did not clear",
    /** Whether a blocking reply came from the requested site. */
    readonly verificationMatchesOrigin = true,
  ) {
    super(message)
    this.name = "ProtectionPageTimeoutError"
  }
}

type GuardCheckMessageResponse = {
  success: boolean
  passed: boolean
  origin?: string
  detection?: unknown
  error?: string
}

type TempContextProtectionGuardStatus = {
  passed: boolean
  capPassed: boolean
  cloudflarePassed: boolean
  aliyunPassed: boolean
  verificationRequired: boolean
  verificationMatchesOrigin?: boolean
  cap?: GuardCheckMessageResponse | null
  cloudflare?: GuardCheckMessageResponse | null
  aliyun?: GuardCheckMessageResponse | null
}

/** Parses an untrusted guard-check result into a stable status. */
function parseGuardCheckResult(result: PromiseSettledResult<any>): {
  passed: boolean
  response: GuardCheckMessageResponse | null
} {
  if (result.status === "rejected") {
    return { passed: false, response: null }
  }

  const response = result.value as GuardCheckMessageResponse | null | undefined
  const isValid =
    !!response &&
    typeof response === "object" &&
    typeof response.success === "boolean" &&
    typeof response.passed === "boolean"

  if (!isValid) {
    return { passed: false, response: null }
  }

  return { passed: Boolean(response.success && response.passed), response }
}

/** Checks protection-page readiness for a temporary-context tab. */
export async function checkTempContextProtectionGuards(params: {
  tabId: number
  requestId?: string
  expectedOrigin?: string
  abortSignal?: AbortSignal
}): Promise<TempContextProtectionGuardStatus> {
  params.abortSignal?.throwIfAborted()
  const request = {
    requestId: params.requestId,
    ...(params.expectedOrigin && { includeOrigin: true }),
  }
  const [capResult, cloudflareResult, aliyunResult] = await Promise.allSettled([
    sendTabMessageWithRetry(
      params.tabId,
      {
        action: RuntimeActionIds.ContentCheckCapGuard,
        ...request,
      },
      params.abortSignal ? { abortSignal: params.abortSignal } : undefined,
    ),
    sendTabMessageWithRetry(
      params.tabId,
      {
        action: RuntimeActionIds.ContentCheckCloudflareGuard,
        ...request,
      },
      params.abortSignal ? { abortSignal: params.abortSignal } : undefined,
    ),
    sendTabMessageWithRetry(
      params.tabId,
      {
        action: RuntimeActionIds.ContentCheckAliyunGuard,
        ...request,
      },
      params.abortSignal ? { abortSignal: params.abortSignal } : undefined,
    ),
  ])
  params.abortSignal?.throwIfAborted()

  const cap = parseGuardCheckResult(capResult)
  const cloudflare = parseGuardCheckResult(cloudflareResult)
  const aliyun = parseGuardCheckResult(aliyunResult)
  const blocked = [cap, cloudflare, aliyun].filter(
    ({ response }) => response?.success === true && response.passed === false,
  )

  return {
    passed: cap.passed && cloudflare.passed && aliyun.passed,
    verificationRequired: blocked.length > 0,
    ...(params.expectedOrigin && {
      verificationMatchesOrigin: blocked.some(
        ({ response }) => response?.origin === params.expectedOrigin,
      ),
    }),
    capPassed: cap.passed,
    cloudflarePassed: cloudflare.passed,
    aliyunPassed: aliyun.passed,
    cap: cap.response,
    cloudflare: cloudflare.response,
    aliyun: aliyun.response,
  }
}
