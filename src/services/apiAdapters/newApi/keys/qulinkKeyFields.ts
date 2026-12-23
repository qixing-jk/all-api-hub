/** Qulink counts Unicode code points for both new names and renames. */
export const POINTS_KEY_NAME_MAX_LENGTH = 40

/** Shared by the points key editor, native facts and both inventory views. */
export const POINTS_KEY_FIELDS = {
  Name: "name",
  Models: "models",
  Unlimited: "unlimited_quota",
  Route: "pointsRoute",
  Cap: "pointsCap",
  Strategy: "strategy",
  Preference: "routingPreference",
  Choice: "routeChoice",
} as const

export const POINTS_KEY_STRATEGIES = {
  Marketplace: "marketplace",
  Fixed: "fixed",
} as const

export const POINTS_KEY_CAP_SCOPES = {
  Total: "total",
  Unlimited: "unlimited",
} as const
