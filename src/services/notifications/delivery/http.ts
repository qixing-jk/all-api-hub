import { runAbortableTask } from "~/services/apiTransport/abortableTask"
import { fetchWithHeaderOverrides } from "~/services/apiTransport/headerOverrides"

export const NOTIFICATION_REQUEST_TIMEOUT_MS = 30_000

export interface NotificationDispatch {
  signal?: AbortSignal
  beforeDispatch?: () => Promise<void>
}

/** Bound notification header waits and abort stalled fetches holding a shared lock. */
export function fetchNotification(
  url: string,
  { beforeDispatch, ...init }: RequestInit & NotificationDispatch,
): Promise<Response> {
  return runAbortableTask(
    (signal) =>
      fetchWithHeaderOverrides(url, { ...init, signal }, undefined, {
        beforeDispatch,
      }),
    {
      signals: [init.signal ?? undefined],
      // The caller's deadline must remain connected to the response stream.
      timeoutMs: init.signal ? undefined : NOTIFICATION_REQUEST_TIMEOUT_MS,
    },
  )
}
