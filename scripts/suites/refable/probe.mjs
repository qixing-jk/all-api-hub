import assert from "node:assert/strict"

import {
  REFABLE_PROBE_STATUSES,
  REFABLE_SESSION_STATUSES,
} from "./constants.mjs"
import {
  sessionBlocker,
  withConsolePage,
  withConsoleSession,
} from "./session.mjs"

/**
 * Read-only Refable protocol probe.
 *
 * Refable answers `{code:1,message,data}` and codes refusals with `code:0` plus
 * an `error_key`; Cloudflare fronts the origin and replies to bursts with HTML
 * pages, so a non-JSON body must be reported as a transport failure rather than
 * parsed as console data.
 *
 * Everything here is a read. The key round trip and the console's own writes
 * live in the `keys` suite, which mutates only the run-owned disposable key.
 */

const push = (rows, name, status, reason) =>
  rows.push({ name, status, ...(reason ? { reason } : {}) })

function expectOk(rows, name, result) {
  if (result.status !== 200 || !result.body || result.body.code !== 1) {
    const detail =
      result.body === null
        ? `non-JSON body (${result.bodyStartedWith})`
        : `HTTP ${result.status} code ${result.body?.code}`
    push(rows, name, REFABLE_PROBE_STATUSES.Failed, detail)
    return null
  }
  if (!result.body.data || typeof result.body.data !== "object") {
    push(
      rows,
      name,
      REFABLE_PROBE_STATUSES.Failed,
      "missing or invalid data payload",
    )
    return null
  }
  push(rows, name, REFABLE_PROBE_STATUSES.Passed)
  return result.body.data
}

/**
 * Run the read-only protocol probe.
 * @param options Probe options.
 * @param options.context CDP browser context holding the console session.
 * @param options.expectedUserId Optional identity the session must match.
 */
export async function runRefableProbe({ context, expectedUserId } = {}) {
  if (!context) throw new Error("Refable probe requires a CDP browser context")
  const rows = []
  return withConsolePage(context, (page) =>
    withConsoleSession(page, { expectedUserId }, async (session) => {
      if (session.status !== REFABLE_SESSION_STATUSES.Authenticated)
        return { skipped: true, reason: sessionBlocker(session) }
      const me = expectOk(
        rows,
        "identity /api/auth/me",
        await session.request("/api/auth/me"),
      )
      if (me) assert.equal(String(me.id), session.identity)

      const account = expectOk(
        rows,
        "account /api/account",
        await session.request("/api/account"),
      )
      if (account) assert.ok("has_password" in account)

      const usage = expectOk(
        rows,
        "usage summary /api/usage/summary?range=30d",
        await session.request("/api/usage/summary?range=30d"),
      )
      if (usage) assert.ok(usage.totals && Array.isArray(usage.series))

      const logs = expectOk(
        rows,
        "usage logs /api/usage/logs",
        await session.request("/api/usage/logs?page=1&size=5"),
      )
      // The account read model derives today's split counts from this summary.
      if (logs) assert.ok(logs.summary && typeof logs.summary.cost === "number")

      const keys = expectOk(
        rows,
        "key inventory /api/keys",
        await session.request("/api/keys?size=50"),
      )
      if (keys) {
        assert.ok(Array.isArray(keys.list))
        for (const key of keys.list) {
          // The inventory is masked; a plaintext field would be a contract change.
          assert.equal(typeof key.key_prefix, "string")
          assert.equal(key.raw_key, undefined)
        }
      }

      const options = expectOk(
        rows,
        "key options /api/keys/options",
        await session.request("/api/keys/options"),
      )
      if (options) {
        assert.ok(
          Array.isArray(options.models) && Array.isArray(options.groups),
        )
        assert.equal(typeof options.models_by_group, "object")
      }

      const models = expectOk(
        rows,
        "model catalog /api/models/available",
        await session.request("/api/models/available"),
      )
      if (models) {
        assert.ok(Array.isArray(models.list) && models.list.length > 0)
        for (const model of models.list) {
          // Prices are published per million tokens; a row without them must say
          // so with null rather than a fabricated zero.
          assert.ok("input_price" in model && "output_price" in model)
        }
      }

      const invite = expectOk(
        rows,
        "invite /api/invite",
        await session.request("/api/invite"),
      )
      if (invite) {
        assert.match(invite.code, /^[A-Z0-9]+$/)
        assert.match(invite.invite_url, /^https:\/\/refable\.ai\/signup\?ref=/)
      }

      expectOk(
        rows,
        "notices /api/notices",
        await session.request("/api/notices?page=1&size=20"),
      )

      const checkIn = expectOk(
        rows,
        "check-in status /api/checkin/status",
        await session.request("/api/checkin/status"),
      )
      // Whether the deployment enables check-in is a per-deployment fact; the
      // adapter must report whatever this answers instead of assuming either way.
      if (checkIn) assert.equal(typeof checkIn.enabled, "boolean")

      // Feature-gated routes: a refusal is the documented state, not a failure.
      for (const [name, path] of [
        ["subscription plans /api/billing/plans", "/api/billing/plans"],
        ["channel status /api/status/channels", "/api/status/channels"],
      ]) {
        const result = await session.request(path)
        if (result.status === 200 && result.body?.code === 1)
          push(rows, name, REFABLE_PROBE_STATUSES.Passed)
        else if (
          result.body &&
          result.body.code === 0 &&
          result.body.error_key === "featureDisabled"
        )
          push(rows, name, REFABLE_PROBE_STATUSES.Passed)
        else
          push(
            rows,
            name,
            REFABLE_PROBE_STATUSES.Failed,
            `expected a feature-disabled refusal, saw HTTP ${result.status}`,
          )
      }

      // Inference keys are not console credentials; the adapter depends on that.
      const consoleWithApiKey = await page.evaluate(async () => {
        const response = await fetch("/api/auth/me", {
          headers: { Authorization: "Bearer sk-not-a-console-credential" },
          signal: AbortSignal.timeout(15000),
        })
        return response.status
      })
      if (consoleWithApiKey === 401)
        push(rows, "sk- key rejected by console", REFABLE_PROBE_STATUSES.Passed)
      else
        push(
          rows,
          "sk- key rejected by console",
          REFABLE_PROBE_STATUSES.Failed,
          `expected 401, saw ${consoleWithApiKey}`,
        )

      const failed = rows.filter(
        (row) => row.status === REFABLE_PROBE_STATUSES.Failed,
      )
      if (failed.length)
        throw new Error(
          `Refable protocol probe failed: ${failed
            .map((row) => `${row.name} (${row.reason})`)
            .join(", ")}`,
        )
      console.log(`Refable protocol probe passed ${rows.length} checks`)
      return rows
    }),
  )
}
