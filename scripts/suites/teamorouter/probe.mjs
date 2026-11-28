import { TEAMO_ROUTER_BILLING_MODES } from "../../../src/services/apiService/teamorouter/constants.ts"
import { formatLocalDayKey } from "../../../src/utils/core/dayKey.ts"
/**
 * Read-only protocol probation for TeamoRouter against the live deployment.
 *
 * Answers the questions the adapter depends on, one account surface at a time:
 *
 *   - does `/api/user/me` still identify the account and `/v1/orgs/current`
 *     still own the scope every org route needs?
 *   - does the USD wallet still publish its four decimal strings?
 *   - does `/usage/summary` accept the calendar-date window the adapter sends?
 *   - do key inventory, the referral summary and the announcement feed keep
 *     their published shapes?
 *   - does the public price table still carry charged and list rates?
 *
 * Never prints a credential value or a whole account identifier.
 */
import { openConsole } from "./console.mjs"

const DATE = /^\d{4}-\d{2}-\d{2}$/

export async function runTeamorouterProbe({ context, evidenceDir }) {
  const console_ = await openConsole({ context, evidenceDir })
  const rows = []
  const record = (name, ok, detail) => {
    rows.push({ name, ok, detail })
    console.log(`  ${ok ? "✅" : "❌"} ${name}: ${detail}`)
  }

  try {
    const identity = await console_.identity()
    const hasIdentity =
      typeof identity.user_id === "string" && identity.user_id.trim().length > 0
    record(
      "Identity route keeps `user_id`",
      hasIdentity,
      `user_id type=${typeof identity.user_id}, nonblank=${hasIdentity}`,
    )

    const orgId = await console_.orgId()
    record(
      "Current organisation is numeric",
      /^\d+$/.test(orgId),
      `org present (${orgId.length} digits)`,
    )

    const balance = await console_.read(
      `/v1/billing/me/balance?org_id=${encodeURIComponent(orgId)}`,
    )
    const usdStrings = [
      "total_balance",
      "available_balance",
      "frozen_balance",
      "lifetime_spent",
    ].every(
      (field) =>
        typeof balance[field] === "string" &&
        /^\d+(?:\.\d+)?$/.test(balance[field]),
    )
    const usdCurrency = balance.currency === "USD"
    record(
      "Wallet publishes USD decimal strings",
      usdStrings && usdCurrency,
      `currency=${balance.currency}, available present=${typeof balance.available_balance === "string"}`,
    )

    const day = formatLocalDayKey(new Date())
    record(
      "Usage window is expressed as calendar dates",
      DATE.test(day),
      `${day} → ${day}`,
    )
    const usage = await console_.read(
      `/v1/orgs/${orgId}/usage/summary?start=${day}&end=${day}`,
    )
    record(
      "Usage summary accepts the calendar-date window",
      typeof usage.total_cost === "string" &&
        Number.isInteger(usage.total_prompt_tokens) &&
        !("total_requests" in usage),
      `total_cost present=${typeof usage.total_cost === "string"}, prompt tokens=${usage.total_prompt_tokens}`,
    )

    const keys = await console_.read(`/v1/orgs/${orgId}/api-keys?page_size=100`)
    const keyShape =
      Array.isArray(keys?.items) &&
      keys.items.every(
        (key) =>
          Number.isInteger(key?.api_key_record_id) &&
          typeof key.key_prefix === "string" &&
          typeof key.status === "string",
      )
    record(
      "Key inventory keeps the masked record set",
      keyShape,
      Array.isArray(keys?.items)
        ? `${keys.items.length} rows`
        : "Missing inventory array",
    )

    const referral = await console_.read("/api/referrals/summary")
    let inviteUrl
    try {
      inviteUrl = new URL(referral?.invite_url)
    } catch {
      // Keep the failure in the probe report and continue the remaining checks.
    }
    record(
      "Referral summary carries the native invite URL",
      typeof referral?.invite_code === "string" &&
        ["http:", "https:"].includes(inviteUrl?.protocol),
      inviteUrl?.hostname
        ? `invite_url host=${inviteUrl.hostname}`
        : "Invalid invite URL",
    )

    const announcements = await console_.read("/api/announcement-center/feed")
    const feed = Array.isArray(announcements.items) ? announcements.items : []
    record(
      "Announcement feed publishes localized items",
      feed.length > 0 &&
        feed.every(
          (item) =>
            typeof item?.id === "string" &&
            (typeof item.title === "string"
              ? Boolean(item.title.trim())
              : item.title &&
                typeof item.title === "object" &&
                Object.values(item.title).some(
                  (value) => typeof value === "string" && value.trim(),
                )),
        ),
      `${feed.length} items`,
    )

    const pricing = await console_.read("/v1/models/pricing")
    const models = Array.isArray(pricing.models) ? pricing.models : []
    const priced = models.filter(
      (model) =>
        model.cost &&
        typeof model.cost.input === "number" &&
        model.list_cost &&
        typeof model.list_cost.input === "number",
    )
    const tiered = models.filter((model) => model.context_tier_pricing)
    const perImage = models.filter(
      (model) => model.billing_mode === TEAMO_ROUTER_BILLING_MODES.PerImage,
    )
    record(
      "Public price table carries charged and list rates",
      models.length > 0 && priced.length === models.length,
      `${models.length} models, ${tiered.length} context-tiered, ${perImage.length} per-image`,
    )

    const failed = rows.filter((row) => !row.ok)
    if (failed.length)
      throw new Error(
        `Protocol probe failed: ${failed.map((row) => `${row.name} (${row.detail})`).join("; ")}`,
      )
    return { ok: true, checked: rows.length }
  } finally {
    await console_.close()
  }
}
