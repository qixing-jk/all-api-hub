// In-memory admission for explicit in-page actions only. Browser history and
// external identity changes retain their existing invalidation behavior.
const protections = new Set<() => boolean>()

/** Register a mounted workflow's synchronous admission check, without retaining its result. */
export function registerOptionsNavigationProtection(canLeave: () => boolean) {
  protections.add(canLeave)
  return () => {
    protections.delete(canLeave)
  }
}

/** Ask before changing either local page state or the URL; blocked actions are never queued. */
export function canLeaveOptionsWorkflow() {
  for (const canLeave of protections) {
    if (!canLeave()) return false
  }
  return true
}
