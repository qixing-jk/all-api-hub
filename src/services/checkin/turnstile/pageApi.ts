/**
 * Reads the official Cloudflare Turnstile client API in the page world.
 *
 * New API renders the widget explicitly and receives the token in `callback`
 * (`web/src/components/turnstile.tsx`). The default response field is still
 * `cf-turnstile-response`, but forks can disable it. `getResponse()` observes
 * the token the site's own widget already created. `execute()` is the
 * documented client API for widgets rendered with `execution: "execute"` and
 * is attempted once when a rendered widget still has no token, including quiet background checks. This does not send
 * the site key or challenge to a solver.
 *
 * The function is injected via `scripting.executeScript`, so it must not close
 * over module bindings. Everything it needs lives in this function body.
 */
export type TurnstilePageApiProbe = {
  hasApi: boolean
  token: string | null
  executed: boolean
}

/** Presence-only result for callers that keep the response inside the page. */
export type TurnstilePageStatusProbe = {
  hasApi: boolean
  hasToken: boolean
  executed: boolean
}

/**
 * Observes the page's Turnstile client. Safe to inject into the page world.
 */
export function probeTurnstilePageApi(
  allowExecute: boolean,
): TurnstilePageApiProbe {
  const maxTokenLength = 4096
  const target = window as Window & {
    turnstile?: {
      getResponse?: (widgetId?: string) => unknown
      execute?: (container?: unknown) => unknown
    }
    __aahTurnstileExecuteAttempted?: boolean
  }
  const api = target.turnstile
  if (!api || typeof api.getResponse !== "function") {
    return { hasApi: false, token: null, executed: false }
  }

  let token: string | null
  try {
    const value = api.getResponse()
    token =
      typeof value === "string" &&
      value.trim().length > 0 &&
      value.trim().length <= maxTokenLength
        ? value.trim()
        : null
  } catch {
    token = null
  }

  if (token) {
    return { hasApi: true, token, executed: false }
  }

  const alreadyAttempted = target.__aahTurnstileExecuteAttempted === true
  if (!allowExecute || alreadyAttempted || typeof api.execute !== "function") {
    return { hasApi: true, token: null, executed: alreadyAttempted }
  }

  target.__aahTurnstileExecuteAttempted = true
  try {
    api.execute()
  } catch {
    // The widget decides whether execute applies to its current mode.
  }

  return { hasApi: true, token: null, executed: true }
}

/**
 * Reports whether the page's Turnstile widget has produced a response without
 * returning the response value to the extension.
 *
 * Like `probeTurnstilePageApi`, this is injected into the page world and must
 * not close over module bindings.
 */
export function probeTurnstilePageStatus(
  allowExecute: boolean,
): TurnstilePageStatusProbe {
  const maxTokenLength = 4096
  const target = window as Window & {
    turnstile?: {
      getResponse?: (widgetId?: string) => unknown
      execute?: (container?: unknown) => unknown
    }
    __aahTurnstileExecuteAttempted?: boolean
  }
  const api = target.turnstile
  if (!api || typeof api.getResponse !== "function") {
    return { hasApi: false, hasToken: false, executed: false }
  }

  let hasToken = false
  try {
    const value = api.getResponse()
    hasToken =
      typeof value === "string" &&
      value.trim().length > 0 &&
      value.trim().length <= maxTokenLength
  } catch {
    // A destroyed widget has no usable response.
  }

  if (hasToken) {
    return { hasApi: true, hasToken: true, executed: false }
  }

  const alreadyAttempted = target.__aahTurnstileExecuteAttempted === true
  if (!allowExecute || alreadyAttempted || typeof api.execute !== "function") {
    return { hasApi: true, hasToken: false, executed: alreadyAttempted }
  }

  target.__aahTurnstileExecuteAttempted = true
  try {
    api.execute()
  } catch {
    // The widget decides whether execute applies to its current mode.
  }

  return { hasApi: true, hasToken: false, executed: true }
}
