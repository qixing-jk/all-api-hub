/* global chrome */
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "@playwright/test"

import { ACCOUNT_MANAGEMENT_TEST_IDS as accounts } from "../../../src/features/AccountManagement/testIds.ts"
import { getAccounts } from "../../cdp/sandbox.mjs"
import { openExtensionPage } from "../../cdp/ui-driver.mjs"
import {
  detectAccountSiteType,
  openAccountAddDialog,
} from "../../flows/auto-detect.mjs"
import { openConsole, TEAMO_ROUTER_ORIGIN } from "./console.mjs"

/**
 * Start in the real popup UI, then preserve its draft while opening API Keys.
 * The API field uses a draft-only marker typed through the UI; it is never saved,
 * verified or used to create a native key. Native side panels are extension views,
 * so the Options bridge observes their DOM through chrome.extension.getViews().
 */
export async function runTeamorouterPopupHandoff({
  context,
  extensionId,
  serviceWorker,
  evidenceDir,
}) {
  const initialAccountIds = (await getAccounts(serviceWorker))
    .map((account) => account.id)
    .sort()
  const console_ = await openConsole({ context, evidenceDir })
  const ownedPages = new Set()
  let popup
  let bridge
  let recoveryView
  let sidePanelWasOpen = false
  let sourceWindowId
  const draftApiKey = "sk-teamo-cdp-draft-only"
  const expectedKeysUrl = `${TEAMO_ROUTER_ORIGIN}/dashboard?tab=api-keys`
  try {
    const identity = await console_.identity()
    popup = await openExtensionPage({
      context,
      extensionId,
      route: "popup.html",
      language: "en",
      viewport: { width: 480, height: 900 },
      dismissUpdateLog: true,
    })
    await popup.emulateMedia({ reducedMotion: "reduce" })
    await console_.page.bringToFront()
    const dialog = await openAccountAddDialog({
      page: popup,
      targetUrl: TEAMO_ROUTER_ORIGIN,
    })
    await detectAccountSiteType({
      page: popup,
      expectedType: "teamorouter",
      timeoutMs: 60_000,
    })
    const consoleField = dialog.getByLabel(/^Console token\*?$/)
    await expect(consoleField).not.toHaveValue("")
    await expect(dialog.getByTestId(accounts.userIdInput)).toHaveValue(
      identity.user_id,
    )
    const consoleToken = await consoleField.inputValue()
    await expect(dialog.getByTestId(accounts.accessTokenInput)).toHaveValue("")
    await dialog.getByTestId(accounts.accessTokenInput).fill(draftApiKey)

    bridge = await openExtensionPage({
      context,
      extensionId,
      route: "options.html#about",
      language: "en",
      dismissUpdateLog: true,
    })
    sidePanelWasOpen = await bridge.evaluate(() =>
      chrome.extension
        .getViews()
        .some((view) => view.location.pathname === "/sidepanel.html"),
    )
    sourceWindowId = await popup.evaluate(
      async () => (await chrome.windows.getCurrent()).id,
    )
    await popup.bringToFront()
    const openKeys = dialog.getByRole("button", {
      name: "Open TeamoRouter API Keys",
      exact: true,
    })
    await expect(openKeys).toBeEnabled({ timeout: 30_000 })
    await dialog.getByTestId(accounts.accessTokenInput).scrollIntoViewIfNeeded()
    await popup.screenshot({
      path: path.join(evidenceDir, "popup-before-handoff.png"),
      animations: "disabled",
    })

    const beforeHandoff = new Set(context.pages())
    const trackPage = (page) => ownedPages.add(page)
    context.on("page", trackPage)
    try {
      await openKeys.click()
      await expect.poll(() => popup.isClosed(), { timeout: 60_000 }).toBe(true)
      await expect
        .poll(
          () =>
            bridge.evaluate(
              (ids) =>
                chrome.extension
                  .getViews()
                  .some(
                    (view) =>
                      ["/sidepanel.html", "/options.html"].includes(
                        view.location.pathname,
                      ) &&
                      view.document.querySelector(
                        `[data-testid="${ids.accountDialog}"]`,
                      ),
                  ),
              accounts,
            ),
          { timeout: 60_000 },
        )
        .toBe(true)
      recoveryView = await bridge.evaluateHandle((ids) => {
        const view = chrome.extension
          .getViews()
          .find(
            (candidate) =>
              ["/sidepanel.html", "/options.html"].includes(
                candidate.location.pathname,
              ) &&
              candidate.document.querySelector(
                `[data-testid="${ids.accountDialog}"]`,
              ),
          )
        if (!view) throw new Error("Persistent credential draft unavailable")
        return view
      }, accounts)
      await expect
        .poll(
          () =>
            recoveryView.evaluate(
              (view, { ids, consoleToken, draftApiKey, userId }) => {
                const dialog = view.document.querySelector(
                  `[data-testid="${ids.accountDialog}"]`,
                )
                const consoleInput = dialog?.querySelector(
                  'input[placeholder="Console token"]',
                )
                const apiInput = dialog?.querySelector(
                  `[data-testid="${ids.accessTokenInput}"]`,
                )
                return {
                  identityMatches:
                    dialog?.querySelector(`[data-testid="${ids.userIdInput}"]`)
                      ?.value === userId,
                  consoleRetained: consoleInput?.value === consoleToken,
                  apiKeyRetained: apiInput?.value === draftApiKey,
                  consoleProtected: consoleInput?.type === "password",
                  apiKeyProtected: apiInput?.type === "password",
                }
              },
              {
                ids: accounts,
                consoleToken,
                draftApiKey,
                userId: identity.user_id,
              },
            ),
          { timeout: 60_000 },
        )
        .toEqual({
          identityMatches: true,
          consoleRetained: true,
          apiKeyRetained: true,
          consoleProtected: true,
          apiKeyProtected: true,
        })
      await expect
        .poll(
          () =>
            context
              .pages()
              .some(
                (page) =>
                  !beforeHandoff.has(page) && page.url() === expectedKeysUrl,
              ),
          { timeout: 60_000 },
        )
        .toBe(true)
      const nativePage = context
        .pages()
        .find(
          (page) => !beforeHandoff.has(page) && page.url() === expectedKeysUrl,
        )
      await nativePage.waitForLoadState("domcontentloaded")
      const destination = await recoveryView.evaluate(
        (view) => view.location.pathname,
      )
      await fs.writeFile(
        path.join(evidenceDir, "popup-handoff.json"),
        JSON.stringify(
          {
            destination,
            nativeKeysPageOpened: true,
            nativeKeysPageUrl: expectedKeysUrl,
            identityPreserved: true,
            consoleTokenPreserved: true,
            draftOnlyApiKeyPreserved: true,
            accountSavePerformed: false,
            nativeKeyCreated: false,
          },
          null,
          2,
        ),
      )
    } finally {
      context.off("page", trackPage)
    }
  } finally {
    if (recoveryView) {
      await recoveryView
        .evaluate((view, ids) => {
          const dialog = view.document.querySelector(
            `[data-testid="${ids.accountDialog}"]`,
          )
          const cancel = Array.from(
            dialog?.querySelectorAll("button") ?? [],
          ).find((button) =>
            /^(Cancel|Close)$/.test(button.textContent?.trim() ?? ""),
          )
          cancel?.click()
        }, accounts)
        .catch(() => {})
      await recoveryView.dispose()
    }
    if (bridge && !sidePanelWasOpen && sourceWindowId !== undefined) {
      await bridge
        .evaluate(async (windowId) => {
          if (typeof chrome.sidePanel?.close === "function")
            await chrome.sidePanel.close({ windowId })
        }, sourceWindowId)
        .catch(() => {})
    }
    for (const page of ownedPages) await page.close().catch(() => {})
    await popup?.close().catch(() => {})
    await bridge?.close().catch(() => {})
    await console_.close()
  }
  expect(
    (await getAccounts(serviceWorker)).map((account) => account.id).sort(),
  ).toEqual(initialAccountIds)
  return { ok: true }
}
