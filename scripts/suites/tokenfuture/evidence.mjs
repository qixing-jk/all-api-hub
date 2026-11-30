import {
  parseDecimal,
  subtractDecimal,
} from "../../../src/services/amounts/decimal.ts"

export function summarizeCheckInEnvelope(body) {
  const data = body?.data
  return {
    code: typeof body?.code === "number" ? body.code : undefined,
    data: {
      enabled: typeof data?.enabled === "boolean" ? data.enabled : undefined,
      checked_in:
        typeof data?.checked_in === "boolean" ? data.checked_in : undefined,
      server_date:
        typeof data?.server_date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(data.server_date)
          ? data.server_date
          : undefined,
      already_checked_in:
        typeof data?.already_checked_in === "boolean"
          ? data.already_checked_in
          : undefined,
      record: data?.record
        ? { amount: parseDecimal(data.record.amount) }
        : undefined,
    },
  }
}

function hasEmptyJsonBody(request) {
  try {
    const body = JSON.parse(request.postData() ?? "null")
    return (
      body !== null &&
      typeof body === "object" &&
      !Array.isArray(body) &&
      Object.keys(body).length === 0
    )
  } catch {
    return false
  }
}

/** Capture only the request and receipt facts used in acceptance. */
export function observeCheckInRequests(context, endpoint) {
  const records = []
  const byRequest = new Map()
  const pending = []
  const onRequest = (request) => {
    const { origin, pathname } = new URL(request.url())
    if (origin + pathname !== endpoint) return
    const record = {
      method: request.method(),
      url: request.url(),
      ...(request.method() === "POST"
        ? { emptyJsonBody: hasEmptyJsonBody(request) }
        : {}),
    }
    records.push(record)
    byRequest.set(request, record)
  }
  const onResponse = (response) => {
    const record = byRequest.get(response.request())
    if (!record) return
    record.status = response.status()
    pending.push(
      response
        .text()
        .then((body) => {
          record.body = summarizeCheckInEnvelope(JSON.parse(body))
        })
        .catch(() => {
          record.error = "unreadable_response"
        }),
    )
  }
  const onRequestFailed = (request) => {
    const record = byRequest.get(request)
    if (record) record.error = "request_failed"
  }
  context.on("request", onRequest)
  context.on("response", onResponse)
  context.on("requestfailed", onRequestFailed)
  return {
    records,
    posts: () => records.filter((record) => record.method === "POST"),
    flush: () => Promise.all(pending),
    async stop() {
      context.off("request", onRequest)
      context.off("response", onResponse)
      context.off("requestfailed", onRequestFailed)
      await Promise.all(pending)
    },
  }
}

/** Locate the saved account for the current scenario. */
export function findOwnedAccount(
  accounts,
  baselineIds,
  runName,
  origin,
  userId,
) {
  return accounts.find(
    (account) =>
      !baselineIds.has(account.id) &&
      account.site_name === runName &&
      account.site_url === origin &&
      String(account.account_info.id) === userId,
  )
}

export async function guardCheckInPosts(context, endpoint, canSubmit) {
  const matches = (url) => url.origin + url.pathname === endpoint
  const handle = (route) =>
    route.request().method() === "POST" && !canSubmit()
      ? route.abort("blockedbyclient")
      : route.fallback()
  await context.route(matches, handle)
  return () => context.unroute(matches, handle)
}

export function walletMatchesGrant(before, after, grant) {
  const previous = parseDecimal(before)
  const current = parseDecimal(after)
  const amount = parseDecimal(grant)
  return (
    previous !== undefined &&
    current !== undefined &&
    amount !== undefined &&
    subtractDecimal(current, previous) === amount
  )
}
