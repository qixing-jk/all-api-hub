/**
 * Shared read-only console access for every TeamoRouter suite.
 *
 * The console session is read from the isolated dev profile's own
 * `localStorage`; it is never printed, logged, or written into account storage
 * by hand. Each suite talks to the same-origin gateway exactly as the console
 * does, so a passing assertion reflects the provider contract rather than a
 * re-implementation of it.
 */
import { TEAMO_ROUTER_TOKEN_STORAGE_KEY } from "../../../src/services/apiService/teamorouter/constants.ts"

export const TEAMO_ROUTER_ORIGIN = "https://teamorouter.com"

export class MissingTeamorouterConsoleSession extends Error {
  constructor() {
    super("TeamoRouter console session is missing from the selected profile")
  }
}

/** Accepts raw responses and successful provider envelopes. */
export function readConsolePayload(body, endpoint) {
  if (!body || typeof body !== "object" || !("code" in body)) return body
  if ((body.code !== 0 && body.code !== "ok") || !("data" in body))
    throw new Error(`Invalid TeamoRouter response for ${endpoint}`)
  return body.data
}

/** Open the console as the session carrier and expose the read helpers. */
export async function openConsole({ context, evidenceDir: _evidenceDir }) {
  const page = await context.newPage()
  try {
    await page.goto(`${TEAMO_ROUTER_ORIGIN}/dashboard`, {
      waitUntil: "domcontentloaded",
      timeout: 120_000,
    })
    const token = await page.evaluate(
      (key) => localStorage.getItem(key),
      TEAMO_ROUTER_TOKEN_STORAGE_KEY,
    )
    if (!token) throw new MissingTeamorouterConsoleSession()

    const request = async (path, options = {}) => {
      const outcome = await page.evaluate(
        async ({ path, method, body, token }) => {
          const response = await fetch(path, {
            method: method ?? "GET",
            headers: {
              Authorization: `Bearer ${token}`,
              ...(body ? { "Content-Type": "application/json" } : {}),
            },
            ...(body ? { body: JSON.stringify(body) } : {}),
            cache: "no-store",
            signal: AbortSignal.timeout(30_000),
          })
          const text = await response.text()
          let payload
          try {
            payload = text ? JSON.parse(text) : null
          } catch {
            payload = text
          }
          return { status: response.status, payload }
        },
        { path, method: options.method, body: options.body, token },
      )
      return outcome
    }

    /** Unwraps `{code,data}` envelopes; `/api/*` account routes answer raw. */
    const read = async (path) => {
      const outcome = await request(path)
      if (outcome.status !== 200)
        throw new Error(`Console read failed: ${path} (${outcome.status})`)
      return readConsolePayload(outcome.payload, path)
    }

    return {
      page,
      token,
      origin: TEAMO_ROUTER_ORIGIN,
      read,
      request,
      identity: async () => await read("/api/user/me"),
      orgId: async () => (await read("/v1/orgs/current")).current_org.org_id,
      async close() {
        await page.close().catch(() => {})
      },
    }
  } catch (error) {
    await page.close().catch(() => {})
    throw error
  }
}

/** Keeps evidence free of long secrets while still recording their shape. */
export function summarize(value, depth = 0) {
  if (depth > 4) return "…"
  if (Array.isArray(value))
    return value.slice(0, 3).map((v) => summarize(v, depth + 1))
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        typeof item === "string" && item.length > 60
          ? `${item.slice(0, 40)}…`
          : summarize(item, depth + 1),
      ]),
    )
  return value
}
