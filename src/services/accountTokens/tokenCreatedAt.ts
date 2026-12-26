import { normalizeToMs } from "~/utils/core/formatters"

export type TokenCreationTime = {
  created_time?: number
  createdAt?: number | string
  created_at?: number | string
}

/** Normalize the timestamp variants returned by token-compatible providers. */
export function projectTokenCreatedAt(
  token: TokenCreationTime,
): number | undefined {
  return (
    normalizeToMs(token.createdAt ?? token.created_at ?? token.created_time) ??
    undefined
  )
}
