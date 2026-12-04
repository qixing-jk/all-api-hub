import assert from "node:assert/strict"
import fs from "node:fs/promises"
import path from "node:path"
import { request } from "@playwright/test"

import { GPTGOD_WEB_ORIGIN } from "../../../src/services/accountSiteDefinitions/identifiers.ts"
import { assertGptGodIdentity } from "./resources.mjs"

/**
 * Read-only protocol probe for the GPT-GOD console.
 *
 * The adapter depends on facts that only the live deployment settles, so the
 * probe re-establishes them independently of the extension:
 *
 *   - the authenticated identity subset (`uid` + `email`) versus the public
 *     subset an unauthenticated `?lite=1` read still answers with;
 *   - the credit balance and today's check-in flag;
 *   - the metadata-only inventory shape and safe `secret_hint` where present;
 *   - the group catalogue that scopes a key's callable models.
 *
 * It never writes, never issues a credential and never claims a check-in. Values
 * that a later suite must compare against are written to the evidence directory
 * instead of the console output.
 */

const REQUEST_TIMEOUT_MS = 20_000

const readConsole = async (context, endpoint, init = {}) => {
  const response = await context.request.fetch(
    `${GPTGOD_WEB_ORIGIN}${endpoint}`,
    {
      ...init,
      headers: {
        origin: GPTGOD_WEB_ORIGIN,
        ...(init.data ? { "content-type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
      timeout: REQUEST_TIMEOUT_MS,
    },
  )
  const text = await response.text()
  let body
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = null
  }
  return { status: response.status(), body, text }
}

const envelope = (result, endpoint) => {
  assert.equal(
    result.status / 100,
    2,
    `${endpoint} answered HTTP ${result.status}`,
  )
  assert.equal(
    result.body?.code,
    0,
    `${endpoint} failed its envelope: ${JSON.stringify(result.body?.code)}`,
  )
  return result.body.data
}

/** Assert the deployment still reports the public subset without a session. */
async function probeAnonymousSubset() {
  // A fresh request context has no console cookies, unlike `context.request`.
  const anonymousContext = await request.newContext()
  try {
    const anonymous = await anonymousContext.fetch(
      `${GPTGOD_WEB_ORIGIN}/api/user/info?lite=1`,
      { timeout: REQUEST_TIMEOUT_MS },
    )
    const text = await anonymous.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      body = null
    }
    // The public answer is what makes "envelope present" a false login signal.
    assert.equal(
      typeof body?.code,
      "number",
      "Anonymous read lost its envelope",
    )
    if (body?.data && typeof body.data === "object") {
      assert.equal(
        "uid" in body.data,
        false,
        "Anonymous read now exposes uid; identity parsing must be revisited",
      )
    }
    return { status: anonymous.status(), hasEnvelope: body !== null }
  } finally {
    await anonymousContext.dispose()
  }
}

export async function runGptGodProbe({ context, evidenceDir, expectedUserId }) {
  await fs.mkdir(evidenceDir, { recursive: true })
  const anonymous = await probeAnonymousSubset()

  const info = envelope(
    await readConsole(context, "/api/user/info?lite=1"),
    "/api/user/info",
  )
  assert.equal(typeof info?.uid, "number", "Authenticated read has no uid")
  assertGptGodIdentity(info.uid, expectedUserId)
  assert.equal(
    typeof info?.email === "string" && info.email.trim().length > 0,
    true,
    "Authenticated read has no email",
  )
  assert.equal(
    Number.isFinite(info?.tokens) && info.tokens >= 0,
    true,
    "Authenticated read has no credit balance",
  )
  assert.equal(
    typeof info?.checkin,
    "boolean",
    "Authenticated read has no check-in flag",
  )

  const inventory = envelope(
    await readConsole(context, "/api/user/api/list", {
      method: "POST",
      data: JSON.stringify({ current: 0, pageSize: 50 }),
    }),
    "/api/user/api/list",
  )
  assert.equal(Array.isArray(inventory?.rows), true, "Key list has no rows")
  for (const row of inventory.rows) {
    for (const field of [
      "id",
      "title",
      "secret_hint",
      "tokens",
      "models",
      "is_admin",
      "group_code",
      "create_time",
      "ip_whitelist",
    ])
      assert.equal(
        field in row,
        true,
        `Key row ${row.id} lost its ${field} field`,
      )
    assert.equal(
      typeof row.secret_hint === "string" && !row.secret,
      true,
      "Key list must expose metadata without plaintext",
    )
  }

  const groups = envelope(
    await readConsole(context, "/api/user/groups"),
    "/api/user/groups",
  )
  assert.equal(Array.isArray(groups) && groups.length > 0, true, "No groups")
  for (const group of groups) {
    assert.equal(typeof group?.code === "string", true, "Group has no code")
    assert.equal(
      Array.isArray(group?.models),
      true,
      `Group ${group?.code} has no model list`,
    )
  }

  await fs.writeFile(
    path.join(evidenceDir, "protocol.json"),
    JSON.stringify(
      {
        capturedAt: new Date().toISOString(),
        origin: GPTGOD_WEB_ORIGIN,
        anonymous,
        identity: { uid: info.uid, email: info.email },
        credits: info.tokens,
        checkedInToday: info.checkin,
        checkInCredits: info.checkin_credits ?? null,
        inviteCode:
          typeof info.invite_code === "string" ? info.invite_code : "",
        keyCount: inventory.rows.length,
        keys: inventory.rows.map((row) => ({
          id: row.id,
          title: row.title,
          tokens: row.tokens,
          models: row.models,
          isAdmin: row.is_admin,
          groupCode: row.group_code,
          ipWhitelist: row.ip_whitelist,
          secretPresent: Boolean(row.secret),
          hintPresent: Boolean(row.secret_hint),
          state: row.state,
        })),
        groupCodes: groups.map((group) => group.code),
      },
      null,
      2,
    ),
  )
  return { ok: true }
}
