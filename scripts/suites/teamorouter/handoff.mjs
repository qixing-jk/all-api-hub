/* global chrome */
import { randomUUID } from "node:crypto"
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
  let popup
  let bridge
  let recoveryView
  let trackNativePage
  const nativePageCandidates = []
  let sidePanelWasOpen = false
  let sourceWindowId
  const draftApiKey = `sk-teamo-cdp-draft-${randomUUID()}`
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
    await expect
      .poll(
        async () =>
          (await dialog.getByTestId(accounts.accessTokenInput).inputValue()) ===
          "",
        { message: "Detection leaves the API key field empty" },
      )
      .toBe(true)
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
    trackNativePage = (page) => {
      nativePageCandidates.push(
        page.opener().then(
          (opener) => (opener === popup ? page : null),
          () => null,
        ),
      )
    }
    context.on("page", trackNativePage)
    await openKeys.click()
    await expect.poll(() => popup.isClosed(), { timeout: 60_000 }).toBe(true)
    await expect
      .poll(
        () =>
          bridge.evaluate(
            ({ ids, draftApiKey }) =>
              chrome.extension
                .getViews()
                .some(
                  (view) =>
                    ["/sidepanel.html", "/options.html"].includes(
                      view.location.pathname,
                    ) &&
                    view.document.querySelector(
                      `[data-testid="${ids.accountDialog}"] [data-testid="${ids.accessTokenInput}"]`,
                    )?.value === draftApiKey,
                ),
            { ids: accounts, draftApiKey },
          ),
        { timeout: 60_000 },
      )
      .toBe(true)
    recoveryView = await bridge.evaluateHandle(
      ({ ids, draftApiKey }) => {
        const view = chrome.extension
          .getViews()
          .find(
            (candidate) =>
              ["/sidepanel.html", "/options.html"].includes(
                candidate.location.pathname,
              ) &&
              candidate.document.querySelector(
                `[data-testid="${ids.accountDialog}"] [data-testid="${ids.accessTokenInput}"]`,
              )?.value === draftApiKey,
          )
        if (!view) throw new Error("Persistent credential draft unavailable")
        return view
      },
      { ids: accounts, draftApiKey },
    )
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
          scenarioDispatchedAccountSave: false,
          scenarioDispatchedNativeKeyCreate: false,
        },
        null,
        2,
      ),
    )
  } finally {
    let ownedSidePanel = false
    if (bridge) {
      ownedSidePanel = await bridge
        .evaluate(
          ({ ids, draftApiKey }) => {
            const dialogSelector = `[data-testid="${ids.accountDialog}"]`
            const inputSelector = `[data-testid="${ids.accessTokenInput}"]`
            const view = chrome.extension
              .getViews()
              .find(
                (view) =>
                  ["/sidepanel.html", "/options.html"].includes(
                    view.location.pathname,
                  ) &&
                  view.document.querySelector(
                    `${dialogSelector} ${inputSelector}`,
                  )?.value === draftApiKey,
              )
            if (!view) return false
            const dialog = view.document.querySelector(dialogSelector)
            const cancel = Array.from(
              dialog?.querySelectorAll("button") ?? [],
            ).find((button) =>
              /^(Cancel|Close)$/.test(button.textContent?.trim() ?? ""),
            )
            cancel?.click()
            return view.location.pathname === "/sidepanel.html"
          },
          { ids: accounts, draftApiKey },
        )
        .catch(() => false)
    }
    await recoveryView?.dispose().catch(() => {})
    if (
      bridge &&
      ownedSidePanel &&
      !sidePanelWasOpen &&
      sourceWindowId !== undefined
    ) {
      await bridge
        .evaluate(async (windowId) => {
          if (typeof chrome.sidePanel?.close === "function")
            await chrome.sidePanel.close({ windowId })
        }, sourceWindowId)
        .catch(() => {})
    }
    if (trackNativePage) context.off("page", trackNativePage)
    for (const page of await Promise.all(nativePageCandidates)) {
      if (page?.url() === expectedKeysUrl) await page.close().catch(() => {})
    }
    await popup?.close().catch(() => {})
    await bridge?.close().catch(() => {})
    await console_.close()
  }
  expect(
    (await getAccounts(serviceWorker)).map((account) => account.id).sort(),
  ).toEqual(initialAccountIds)
  return { ok: true }
}
