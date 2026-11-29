/** Native editor identities shared by descriptors and their presentation policy. */
export const MIDCODE_KEY_EDITOR_FIELDS = {
  Name: "name",
  Groups: "groups",
} as const

/** Inventory fact identities for the key's routing groups and spend counters. */
export const MIDCODE_KEY_FACT_FIELDS = {
  Groups: "groups",
  TodayConsumed: "todayConsumed",
  TotalConsumed: "totalConsumed",
} as const
