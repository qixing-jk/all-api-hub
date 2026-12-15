import assert from "node:assert/strict"

const CONSOLE_ORIGIN = "https://bananarouter.com"

async function getJson(path, token) {
  const response = await fetch(`${CONSOLE_ORIGIN}${path}`, {
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal: AbortSignal.timeout(20_000),
  })
  const text = await response.text()
  return { status: response.status, text }
}

/**
 * Read-only protocol checks against the live deployment.
 *
 * Establishes the public catalogue and, when a session bearer is available,
 * the account-scoped group schedule and profile identity. It performs no
 * writes; key mutation belongs to the UI suite.
 */
export async function runBananarouterProbe({ consoleToken: token = "" } = {}) {
  const models = await getJson("/api/models", "")
  assert.equal(models.status, 200, "public /api/models must answer 200")
  const catalogue = JSON.parse(models.text)
  assert.ok(Array.isArray(catalogue) && catalogue.length > 0)
  assert.ok(
    catalogue.every(
      (model) =>
        typeof model.modelCode === "string" &&
        Array.isArray(model.allowedPricingShapes),
    ),
    "every catalogue row must carry a code and its allowed pricing shapes",
  )

  // The console is not a One API/New API derivative; keep that distinction
  // live rather than relying on the historical capture.
  for (const path of ["/api/status", "/api/user/self", "/api/user/token"]) {
    const legacy = await getJson(path, token)
    assert.equal(
      legacy.status,
      404,
      `${path} must stay outside the New API family`,
    )
  }

  if (!token) {
    return {
      ok: true,
      skipped: true,
      reason:
        "No verified console session; account-scoped group and profile checks were not run",
      modelCount: catalogue.length,
    }
  }

  const profile = await getJson("/api/user/profile", token)
  assert.equal(profile.status, 200, "profile must answer 200 with the bearer")
  const identity = JSON.parse(profile.text)
  assert.ok(Number.isSafeInteger(identity.id) && identity.id > 0)

  const groups = await getJson("/api/tokens/group-options", token)
  assert.equal(groups.status, 200)
  const groupRows = JSON.parse(groups.text).groups
  assert.ok(Array.isArray(groupRows) && groupRows.length > 0)
  assert.ok(
    groupRows.every(
      (group) =>
        typeof group.code === "string" &&
        typeof group.pricingShape === "string" &&
        typeof group.modelCode === "string",
    ),
    "every group must identify its code, shape and model",
  )

  // A cookie-only request is rejected; the extension must keep the bearer as
  // the saved credential rather than relying on ambient browser state.
  const cookieOnly = await fetch(`${CONSOLE_ORIGIN}/api/user/profile`, {
    headers: {
      Accept: "application/json",
      Cookie: `nbp_access_token=${encodeURIComponent(token)}`,
    },
    signal: AbortSignal.timeout(20_000),
  })
  assert.equal(
    cookieOnly.status,
    401,
    "the console cookie alone must stay rejected",
  )

  return {
    ok: true,
    userId: String(identity.id),
    modelCount: catalogue.length,
    groupCount: groupRows.length,
    shapes: [...new Set(groupRows.map((group) => group.pricingShape))].sort(),
  }
}
