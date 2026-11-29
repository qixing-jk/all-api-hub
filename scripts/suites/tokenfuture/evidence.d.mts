import type { EventEmitter } from "node:events"

type CheckInEvidence = {
  code?: number
  data: {
    enabled?: boolean
    checked_in?: boolean
    server_date?: string
    already_checked_in?: boolean
    record?: { amount?: string }
  }
}

type RequestRecord = {
  method: string
  url: string
  emptyJsonBody?: boolean
  status?: number
  body?: CheckInEvidence
  error?: "unreadable_response" | "request_failed"
}

export function summarizeCheckInEnvelope(body: unknown): CheckInEvidence

type RequestMatcher = (url: URL) => boolean
type RouteHandler = (route: {
  request(): { method(): string }
  fallback(): Promise<void>
  abort(code: string): Promise<void>
}) => Promise<void>

export function guardCheckInPosts(
  context: {
    route(match: RequestMatcher, handler: RouteHandler): Promise<void>
    unroute(match: RequestMatcher, handler: RouteHandler): Promise<void>
  },
  endpoint: string,
  canSubmit: () => boolean,
): Promise<() => Promise<void>>

export function walletMatchesGrant(
  before: unknown,
  after: unknown,
  grant: unknown,
): boolean

export function observeCheckInRequests(
  context: Pick<EventEmitter, "on" | "off">,
  endpoint: string,
): {
  records: RequestRecord[]
  posts(): RequestRecord[]
  flush(): Promise<unknown[]>
  stop(): Promise<void>
}

export function findOwnedAccount<
  T extends {
    id: string
    site_name: string
    site_url: string
    account_info: { id: string | number }
  },
>(
  accounts: T[],
  baselineIds: ReadonlySet<string>,
  runName: string,
  origin: string,
  userId: string,
): T | undefined
