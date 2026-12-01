/** Site scope sentinel; independent of the read-state scope. */
export const ALL_ANNOUNCEMENT_SITES = "all"

export const ANNOUNCEMENT_READ_FILTERS = {
  All: "all",
  Unread: "unread",
} as const

/** Read-state scope applied by the announcement overview statistics. */
export type UnreadFilter =
  (typeof ANNOUNCEMENT_READ_FILTERS)[keyof typeof ANNOUNCEMENT_READ_FILTERS]
