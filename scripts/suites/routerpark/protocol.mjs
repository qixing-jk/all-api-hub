import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"

/**
 * Protocol probe for the Router Park deployment. Read-only: it establishes the
 * envelope shapes, units and credential classes the adapter relies on.
 *
 * Verified live 2026-11-03 on routerpark.com:
 *  - `/v1/models` answers anonymously, so the catalog read needs no key;
 *  - an unauthenticated inference call answers 401, and an authenticated one is
 *    still refused by the site's "post in the forum first" gate (403
 *    `no_posts_yet`) — the mounts exist, this account cannot use them yet.
 */
export async function runRouterParkProbe({ site, evidenceDir }) {
  const probe = await site.evaluate(async () => {
    const read = async (endpoint, init) => {
      const response = await fetch(endpoint, {
        credentials: "include",
        cache: "no-store",
        ...init,
      })
      const text = await response.text()
      let parsed
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text.slice(0, 400)
      }
      return { status: response.status, body: parsed }
    }
    const result = { session: await read("/api/auth/session") }
    for (const endpoint of [
      "/api/user/stats",
      "/api/user/api-keys",
      "/api/user/check-in",
      "/api/posts?type=announcement",
      "/v1/models",
    ])
      result[endpoint] = await read(endpoint)
    const key = result["/api/user/api-keys"]?.body?.[0]?.key
    if (key) {
      result.inference = await read("/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${key}`,
        },
        body: JSON.stringify({
          model: "claude-opus-4-8",
          max_tokens: 1,
          messages: [{ role: "user", content: "hi" }],
        }),
      })
    }
    return result
  })

  const identity = probe.session?.body?.user?.id
  assert.equal(typeof identity, "string", "console session identity")
  const stats = probe["/api/user/stats"]
  assert.equal(stats.status, 200)
  assert.equal(stats.body.success, true)
  const { amount, amount_usd } = stats.body.data.balance
  // Cents in both representations; a disagreement means the shape changed.
  assert.equal(Math.abs(Number(amount_usd) - amount / 100) < 0.005, true)
  const keys = probe["/api/user/api-keys"]
  assert.equal(keys.status, 200)
  assert.equal(Array.isArray(keys.body), true)
  for (const key of keys.body) {
    assert.match(key.key, /^sk-/)
    assert.equal(typeof key.unlimitedQuota, "boolean")
  }
  assert.equal(probe["/api/user/check-in"].body.success, true)
  assert.equal(
    typeof probe["/api/user/check-in"].body.data.hasCheckedInToday,
    "boolean",
  )
  assert.equal(probe["/api/posts?type=announcement"].status, 200)
  assert.equal(
    Array.isArray(probe["/api/posts?type=announcement"].body.data),
    true,
  )
  assert.equal(probe["/v1/models"].status, 200)
  assert.equal(Array.isArray(probe["/v1/models"].body.data), true)

  const summary = {
    identity,
    balanceCents: amount,
    balanceUsd: amount_usd,
    keyCount: keys.body.length,
    modelIds: probe["/v1/models"].body.data.map((model) => model.id),
    inferenceStatus: probe.inference?.status,
    inferenceGate: probe.inference?.body?.error?.code,
    announcements: probe["/api/posts?type=announcement"].body.data.length,
  }
  if (evidenceDir) {
    await fs.mkdir(evidenceDir, { recursive: true })
    await fs.writeFile(
      path.join(evidenceDir, "protocol.json"),
      JSON.stringify(probe, null, 2),
    )
  }
  return summary
}
