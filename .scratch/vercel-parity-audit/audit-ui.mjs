// Read-only parity inspection. Requires the current worktree's CDP browser,
// a logged-in Vercel tab, and an existing extension keys workspace.
// Opens create dialogs but never submits. Screenshots/text stay local.
/* global chrome */
import fs from "node:fs/promises"
import path from "node:path"

import { connectWorktreeExtension } from "../../scripts/cdp/client.mjs"
import { applyIsolateFlag } from "../../scripts/cdp/dev-profile.mjs"
import { createCdpRunDirectory } from "../../scripts/cdp/run-directory.mjs"
import { loadLocalEnv } from "../../scripts/utils/local-env.mjs"
import {
  SITE_TYPES,
  VERCEL_WEB_ORIGIN,
} from "../../src/services/accountSiteDefinitions/identifiers.ts"
import { STORAGE_KEYS } from "../../src/services/core/storageKeys.ts"

loadLocalEnv()
const args = process.argv.slice(2)
applyIsolateFlag(args)
function selectedUrl(flag) {
  const prefix = `--${flag}=`
  const value = args.find((arg) => arg.startsWith(prefix))?.slice(prefix.length)
  if (!value) throw new Error(`Supply --${flag} with the open Keys tab URL`)
  return new URL(value)
}
const nativeUrl = selectedUrl("native-url")
const extensionUrl = selectedUrl("extension-url")
if (
  nativeUrl.origin !== VERCEL_WEB_ORIGIN ||
  !/^\/[^/]+\/~\/ai-gateway\/api-keys\/?$/u.test(nativeUrl.pathname) ||
  nativeUrl.username ||
  nativeUrl.password
)
  throw new Error("--native-url must select a Vercel AI Gateway Keys tab")
const accountIds = extensionUrl.searchParams.getAll("accountId")
const [accountId] = accountIds
if (
  extensionUrl.protocol !== "chrome-extension:" ||
  extensionUrl.pathname !== "/options.html" ||
  extensionUrl.hash !== "#keys" ||
  accountIds.length !== 1 ||
  !accountId
)
  throw new Error("--extension-url must select an account's Keys tab")

const out = await createCdpRunDirectory("vercel-ai-gateway", "cdp-parity-ui")
const dev = await connectWorktreeExtension({
  extensionPath: path.resolve(".output/chrome-mv3-dev"),
})
const { context, extensionId } = dev
const results = {}
try {
  if (extensionUrl.hostname !== extensionId)
    throw new Error("--extension-url must select this worktree's extension")
  const siteType = await dev.serviceWorker.evaluate(
    async ({ accountId, storageKey }) => {
      const raw = (await chrome.storage.local.get(storageKey))[storageKey]
      const stored = typeof raw === "string" ? JSON.parse(raw) : raw
      return stored?.accounts?.find(({ id }) => id === accountId)?.site_type
    },
    { accountId, storageKey: STORAGE_KEYS.ACCOUNTS },
  )
  if (siteType !== SITE_TYPES.VERCEL_AI_GATEWAY)
    throw new Error("--extension-url must select a Vercel AI Gateway account")
  const originals = context.pages()
  for (const [kind, url] of [
    ["native", nativeUrl.href],
    ["extension", extensionUrl.href],
  ]) {
    if (!originals.some((page) => page.url() === url)) {
      results[kind] = { error: "Selected source tab is not open" }
      continue
    }
    let page
    try {
      page = await context.newPage()
      await page.setViewportSize({ width: 1440, height: 1000 })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.goto(url, {
        waitUntil: "domcontentloaded",
        timeout: 60000,
      })
      if (kind === "native") {
        results.identity = await page.evaluate(async () => {
          const response = await fetch("/api/user", {
            credentials: "include",
            cache: "no-store",
          })
          const body = await response.json()
          return {
            status: response.status,
            hasUser: !!(body.user?.uid || body.user?.id),
          }
        })
        await page
          .getByRole("button", { name: "Create API Key", exact: true })
          .first()
          .click({ timeout: 30000 })
      } else {
        await page.getByTestId("options-app").waitFor({ timeout: 30000 })
        await page
          .locator(
            '[data-testid="key-management-add-token-button"], [data-testid="key-management-empty-state-add-token-button"]',
          )
          .first()
          .click({ timeout: 30000 })
      }
      const dialog = page.getByRole("dialog").last()
      await dialog.waitFor({ timeout: 30000 })
      await dialog.locator("input").first().waitFor({ timeout: 30000 })
      if (kind === "native") {
        const advanced = dialog.getByText("Advanced Configuration", {
          exact: true,
        })
        if (await advanced.count()) await advanced.click()
        await dialog.getByText("Spend Budget", { exact: true }).click()
        await dialog.getByText("Spend Budget ($)", { exact: true }).waitFor()
        await dialog
          .locator('input[type="number"]')
          .waitFor({ state: "visible" })
      } else {
        await dialog
          .getByRole("switch", { name: "Spend budget", exact: true })
          .waitFor({ timeout: 30000 })
      }
      await page.screenshot({
        animations: "allow",
        path: `${out}/${kind}-create.png`,
      })
      results[kind] = {
        text: await dialog.innerText(),
        controls: await dialog
          .locator("input,select,textarea")
          .evaluateAll((els) =>
            els.map((el) => ({
              tag: el.tagName,
              type: el.type,
              placeholder: el.getAttribute("placeholder"),
              value: el.type === "password" ? "[redacted]" : el.value,
            })),
          ),
      }
    } catch (error) {
      results[kind] = { error: error.message }
    } finally {
      await page?.close().catch((error) => {
        results[kind].error ??= error.message
      })
    }
  }
  const report = path.join(out, "result.json")
  await fs.writeFile(report, JSON.stringify(results, null, 2))
  console.log(JSON.stringify({ ...results, output: out }, null, 2))
  if (Object.values(results).some(({ error }) => error))
    throw new Error(`Vercel parity inspection incomplete. Report: ${report}`)
} finally {
  await dev.close()
}
