/**
 * TeamoRouter automatic onboarding through the ordinary add-account flow.
 *
 * Exercises the real entrypoint end to end: fresh draft → site-type detection →
 * console-session acquisition → verify → save → reopen → refresh. Every boundary
 * asserts the machine site type, the account identity and the credential class
 * instead of merely "the dialog closed", and the wallet expectation comes from
 * the provider, not from the observed UI.
 */
import { parseDecimal } from "../../../src/services/amounts/decimal.ts"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"
import { withDetectedTeamorouterAccount } from "./account-fixture.mjs"
import { openConsole } from "./console.mjs"
import {
  TEAMO_ROUTER_CREDENTIAL_CLASSES,
  verifySavedTeamorouterAccount,
} from "./saved-account.mjs"

export async function runTeamorouterOnboarding({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
}) {
  console.log("  TeamoRouter: checking native identity and wallet")
  const console_ = await openConsole({ context, evidenceDir })
  let identity
  let availableUsd
  let orgId
  try {
    identity = await console_.identity()
    orgId = await console_.orgId()
    const balance = await console_.read(
      `/v1/billing/me/balance?org_id=${encodeURIComponent(orgId)}`,
    )
    availableUsd = parseDecimal(balance.available_balance)
  } finally {
    await console_.close()
  }
  if (typeof identity.user_id !== "string")
    throw new Error("Console identity is unavailable")
  if (availableUsd === undefined)
    throw new Error("Console wallet does not publish an available amount")

  const page = await openExtensionPage({
    context,
    extensionId,
    route: "options.html#account",
    language: "en",
    dismissUpdateLog: true,
  })
  await page.emulateMedia({ reducedMotion: "reduce" })
  console.log("  TeamoRouter: opening the normal detection flow")
  try {
    await withDetectedTeamorouterAccount({
      page,
      serviceWorker,
      identity,
      afterDetection: () =>
        page.screenshot({
          path: `${evidenceDir}/01-detection.png`,
          animations: "disabled",
        }),
      work: (account) =>
        verifySavedTeamorouterAccount({
          page,
          serviceWorker,
          account,
          identity,
          availableUsd,
          orgId,
          credentialClass: TEAMO_ROUTER_CREDENTIAL_CLASSES.Console,
          evidenceDir,
        }),
    })
  } finally {
    await page.close().catch(() => {})
  }
  return { ok: true }
}
