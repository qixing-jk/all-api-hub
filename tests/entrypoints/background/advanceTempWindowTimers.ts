import { vi } from "vitest"

const POLL_INTERVAL_MS = 50

/** Stop at the observed state or bound, leaving later pool cleanup timers pending. */
export async function advanceTempWindowTimersUntil(
  observed: () => boolean,
  timeoutMs: number,
) {
  for (
    let elapsed = 0;
    elapsed < timeoutMs && !observed();
    elapsed += POLL_INTERVAL_MS
  ) {
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL_MS)
  }
}
