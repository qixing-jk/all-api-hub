import type {
  ApiCheckCandidate,
  ApiCheckExtractionSummary,
} from "~/services/verification/webAiApiCheck/credentialExtraction/candidateContract"

// Keep selections in the content script. Only lifecycle notifications use the page DOM.
type OpenListener = (detail: ApiCheckOpenModalDetail) => void
const openListeners = new Set<OpenListener>()

/** Receive selections from the content script until the modal host unsubscribes. */
export function subscribeToApiCheckOpen(listener: OpenListener) {
  openListeners.add(listener)
  return () => {
    openListeners.delete(listener)
  }
}

export const API_CHECK_MODAL_CLOSED_EVENT = "all-api-hub:api-check:closed-modal"
export const API_CHECK_MODAL_HOST_READY_EVENT =
  "all-api-hub:api-check:modal-host-ready"

export const API_CHECK_MODAL_CLOSE_REASONS = {
  Completed: "completed",
  Dismissed: "dismissed",
  Closed: "closed",
} as const

export type ApiCheckModalCloseReason =
  (typeof API_CHECK_MODAL_CLOSE_REASONS)[keyof typeof API_CHECK_MODAL_CLOSE_REASONS]

let isModalHostReady = false

export const API_CHECK_OPEN_TRIGGERS = {
  ContextMenu: "contextMenu",
  AutoDetect: "autoDetect",
} as const

export interface ApiCheckOpenModalDetail {
  sourceText: string
  pageUrl: string
  trigger: (typeof API_CHECK_OPEN_TRIGGERS)[keyof typeof API_CHECK_OPEN_TRIGGERS]
  apiKeyCleanupPatterns?: string[]
  extraction?: {
    candidates: {
      baseUrls: ApiCheckCandidate[]
      apiKeys: ApiCheckCandidate[]
    }
    summary: ApiCheckExtractionSummary
  }
}

export interface ApiCheckModalClosedDetail {
  pageUrl: string
  trigger: ApiCheckOpenModalDetail["trigger"]
  reason: ApiCheckModalCloseReason
}

/**
 * Open the API Check modal in the current page.
 */
export function dispatchOpenApiCheckModal(detail: ApiCheckOpenModalDetail) {
  for (const listener of openListeners) listener(detail)
}

/**
 * Mark the React modal host as ready to receive open events.
 *
 * This is used by non-React content logic to avoid racing an "open" event
 * against the initial ShadowRoot UI mount.
 */
export function dispatchApiCheckModalHostReady() {
  isModalHostReady = true
  window.dispatchEvent(new CustomEvent(API_CHECK_MODAL_HOST_READY_EVENT))
}

/**
 * Waits for the API check modal host to be ready.
 */
export function waitForApiCheckModalHostReady(options?: {
  timeoutMs?: number
}) {
  const timeoutMs = Math.max(0, options?.timeoutMs ?? 1500)
  if (isModalHostReady) return Promise.resolve()

  return new Promise<void>((resolve) => {
    let done = false
    const finish = () => {
      if (done) return
      done = true
      window.removeEventListener(
        API_CHECK_MODAL_HOST_READY_EVENT,
        onReady as any,
      )
      resolve()
    }

    const onReady = () => finish()

    window.addEventListener(API_CHECK_MODAL_HOST_READY_EVENT, onReady as any)

    window.setTimeout(() => {
      // Avoid hanging forever if something goes wrong; callers can still
      // dispatch the open event and rely on a manual retry.
      finish()
    }, timeoutMs)
  })
}

/**
 * Notify listeners that the API Check modal has been closed.
 */
export function dispatchApiCheckModalClosed(detail: ApiCheckModalClosedDetail) {
  window.dispatchEvent(
    new CustomEvent<ApiCheckModalClosedDetail>(API_CHECK_MODAL_CLOSED_EVENT, {
      detail,
    }),
  )
}
