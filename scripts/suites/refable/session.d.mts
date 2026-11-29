import type { REFABLE_SESSION_STATUSES } from "./constants.mjs"

export interface RefableSession {
  status: (typeof REFABLE_SESSION_STATUSES)[keyof typeof REFABLE_SESSION_STATUSES]
  identity?: string
  reason?: string
}
export interface RefableConsoleResponse {
  status: number
  body: {
    code?: number
    message?: string
    data?: unknown
    error_key?: string
  } | null
  bodyStartedWith: string
}
export interface RefableConsoleSession extends RefableSession {
  request(path: string, method?: string): Promise<RefableConsoleResponse>
}
export declare const REFABLE_SITE_ORIGIN: string
export function withConsolePage<T>(
  context: unknown,
  work: (page: import("@playwright/test").Page) => Promise<T>,
): Promise<T>
export function withConsoleSession<T>(
  page: unknown,
  options: { expectedUserId?: string },
  work: (session: RefableConsoleSession) => T | Promise<T>,
): Promise<T>
export function readConsoleSession(
  context: unknown,
  options?: { expectedUserId?: string },
): Promise<RefableSession>
export function sessionBlocker(session: RefableSession): string
