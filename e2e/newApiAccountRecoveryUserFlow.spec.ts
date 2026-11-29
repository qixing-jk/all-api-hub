import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { SITE_TYPES } from "~/constants/siteType"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  E2E_NEW_API_RC22_AUTH,
  forceExtensionLanguage,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { waitForSavedAccount } from "~~/e2e/utils/realSite/accountAdd"
import { createCompatibleRealSiteAccountFixturePreparer } from "~~/e2e/utils/realSite/compatibleAccountSaveFlow"
import type { CompatibleApiRealSiteConfig } from "~~/e2e/utils/realSite/compatibleApi"
import {
  createNewApiAccountRecovery,
  isUserFacingCredentialPage,
  waitForNewUserFacingCredentialPage,
} from "~~/e2e/utils/realSite/newApiAccountRecovery"
import {
  copyNewApiAccessToken,
  revokeNewApiAccessTokenFromUi,
} from "~~/scripts/flows/new-api-token-ui.mjs"

// Each case owns its browser context, dynamic-port server and page clipboard.
parallelizeShardableSpec()

const scenarios = [
  {
    name: "saves an automatically detected token without opening security settings",
    method: null,
    existingToken: false,
    clipboardWriteDelayMs: 0,
  },
  {
    name: "recovers a blocked token exchange through password verification and token regeneration",
    method: "password",
    existingToken: true,
    clipboardWriteDelayMs: 0,
  },
  {
    name: "recovers a blocked token exchange by generating a token with authenticator verification",
    method: "2fa",
    existingToken: false,
    clipboardWriteDelayMs: 0,
  },
  {
    name: "waits for a delayed clipboard copy to replace an old token before saving",
    method: "password",
    existingToken: true,
    clipboardWriteDelayMs: 500,
  },
] as const

const recoveryTest = test.extend<{
  securitySite: {
    baseUrl: string
    html: string
    requests: number
    pendingRequests: number
  }
}>({
  securitySite: async ({ extensionId }, runFixture) => {
    void extensionId
    const site = { baseUrl: "", html: "", requests: 0, pendingRequests: 0 }
    const server = createServer((request, response) => {
      if (request.url === "/pending-security") {
        response.writeHead(200, { "Content-Type": "text/html" })
        response.end(
          '<!doctype html><title>Inspection</title><script src="/pending-script"></script>',
        )
      } else if (request.url === "/pending-script") {
        site.pendingRequests++
        // Hold this inspection page before DOMContentLoaded.
      } else if (request.url === "/security") {
        site.requests += 1
        response.writeHead(200, { "Content-Type": "text/html" })
        response.end(site.html)
      } else {
        response.writeHead(404)
        response.end()
      }
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    site.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    try {
      await runFixture(site)
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      )
    }
  },
})

recoveryTest(
  "creates a scoped token with native expiry and revokes only its owned UI row",
  async ({ page, securitySite }) => {
    securitySite.html = `<!doctype html>
      <button onclick="document.getElementById('create').hidden=false">Create access token</button>
      <div role="dialog" aria-label="Create access token" id="create" hidden>
        <input name="name">
        <button onclick="document.body.dataset.permissions='all'">Select all</button>
        <button onclick="document.body.dataset.expiry='never'">Never expires</button>
        <button onclick="this.parentElement.hidden=true;document.getElementById('verify').hidden=false">Create access token</button>
      </div>
      <div role="dialog" aria-label="Security verification" id="verify" hidden>
        <button role="tab">Password</button>
        <label>Password<input type="password"></label>
        <button onclick="if(this.parentElement.querySelector('input').value==='fixture-password'){this.parentElement.hidden=true;document.getElementById('token').hidden=false}">Verify</button>
      </div>
      <div role="dialog" aria-label="Access tokens" id="token" hidden>
        This token will not be shown again.
        <input readonly value="fixture-issued-token">
        <button onclick="this.parentElement.hidden=true">Close</button>
      </div>`
    await page.goto(`${securitySite.baseUrl}/security`)
    let created = 0
    const token = await copyNewApiAccessToken(
      page,
      { password: "fixture-password" },
      {
        tokenName: "Owned test token",
        onScopedTokenCreated: () => {
          created++
        },
      },
    )
    expect(token).toBe("fixture-issued-token")
    expect(created).toBe(1)
    await expect(page.locator('input[name="name"]')).toHaveValue(
      "Owned test token",
    )
    await expect(page.locator("body")).toHaveAttribute(
      "data-permissions",
      "all",
    )
    await expect(page.locator("body")).not.toHaveAttribute("data-expiry")

    securitySite.html = `<!doctype html>
      <div><span>Unrelated token</span><button>Open menu</button></div>
      <div id="owned"><span>Owned test token</span>
        <button onclick="document.getElementById('menu').hidden=false">Open menu</button>
      </div>
      <div id="menu" hidden><button role="menuitem" onclick="this.parentElement.hidden=true;document.getElementById('verify').hidden=false">Revoke</button></div>
      <div role="dialog" aria-label="Security verification" id="verify" hidden>
        <button role="tab">Password</button>
        <label>Password<input type="password"></label>
        <button onclick="if(this.parentElement.querySelector('input').value==='fixture-password'){this.parentElement.hidden=true;document.getElementById('owned').remove()}">Verify</button>
      </div>`
    // Cleanup uses a separate site tab in the live runner; force navigation
    // instead of staying on the creation document with only a hash change.
    await page.goto("about:blank")
    await revokeNewApiAccessTokenFromUi(page, {
      origin: securitySite.baseUrl,
      tokenName: "Owned test token",
      password: "fixture-password",
    })
    await expect(
      page.getByText("Unrelated token", { exact: true }),
    ).toBeVisible()
    await expect(
      page.getByText("Owned test token", { exact: true }),
    ).toHaveCount(0)
  },
)

for (const challenge of [false, true]) {
  recoveryTest(
    `revokes a token after confirmation with delayed challenge ${challenge}`,
    async ({ page, securitySite }) => {
      securitySite.html = `<!doctype html>
      <div><span>Unrelated token</span><button>Open menu</button></div>
      <div id="owned"><span>Owned test token</span><button onclick="document.getElementById('menu').hidden=false">Open menu</button></div>
      <div id="menu" hidden><button role="menuitem" onclick="this.parentElement.hidden=true;document.getElementById('confirm').hidden=false">Revoke</button></div>
      <div role="alertdialog" id="confirm" hidden><button onclick="this.parentElement.hidden=true;setTimeout(() => { ${challenge ? "document.getElementById('verify').hidden=false" : "document.getElementById('owned').remove()"} }, 300)">Confirm</button></div>
      <div role="dialog" aria-label="Security verification" id="verify" hidden>
        <button role="tab">Password</button><label>Password<input type="password"></label>
        <button onclick="if(this.parentElement.querySelector('input').value==='fixture-password'){this.parentElement.hidden=true;document.getElementById('owned').remove()}">Verify</button>
      </div>`
      await revokeNewApiAccessTokenFromUi(page, {
        origin: securitySite.baseUrl,
        tokenName: "Owned test token",
        password: "fixture-password",
      })
      await expect(
        page.getByText("Owned test token", { exact: true }),
      ).toHaveCount(0)
      await expect(
        page.getByText("Unrelated token", { exact: true }),
      ).toBeVisible()
    },
  )
}

recoveryTest(
  "retains cleanup ownership when creation never exposes its plaintext dialog",
  async ({ page, securitySite }) => {
    securitySite.html = `<!doctype html>
    <button onclick="document.getElementById('create').hidden=false">Create access token</button>
    <div role="dialog" id="create" hidden><input name="name"><button>Select all</button>
      <button onclick="this.parentElement.hidden=true;document.body.dataset.created='true'">Create access token</button>
    </div>`
    await page.goto(`${securitySite.baseUrl}/security`)
    let attempted = false
    let confirmed = false
    await expect(
      copyNewApiAccessToken(
        page,
        { password: "fixture-password" },
        {
          tokenName: "Owned uncertain token",
          beforeCreateScopedToken: async () => {
            await expect(page.locator("body")).not.toHaveAttribute(
              "data-created",
            )
            attempted = true
          },
          onScopedTokenCreated: () => {
            confirmed = true
          },
        },
      ),
    ).rejects.toThrow()
    expect(attempted).toBe(true)
    expect(confirmed).toBe(false)
    await expect(page.locator("body")).toHaveAttribute("data-created", "true")
    securitySite.html = `<!doctype html><div><span>Unrelated token</span><button>Open menu</button></div>
    <div id="owned"><span>Owned uncertain token</span><button onclick="document.getElementById('menu').hidden=false">Open menu</button></div>
    <button role="menuitem" id="menu" hidden onclick="this.hidden=true;document.getElementById('confirm').hidden=false">Revoke</button>
    <div role="alertdialog" id="confirm" hidden><button onclick="this.parentElement.hidden=true;document.getElementById('owned').remove()">Confirm</button></div>`
    await page.goto("about:blank")
    await revokeNewApiAccessTokenFromUi(page, {
      origin: securitySite.baseUrl,
      tokenName: "Owned uncertain token",
      password: "fixture-password",
    })
    await expect(
      page.getByText("Owned uncertain token", { exact: true }),
    ).toHaveCount(0)
    await expect(
      page.getByText("Unrelated token", { exact: true }),
    ).toBeVisible()
  },
)

recoveryTest(
  "registers a created token for cleanup before validating its display copy",
  async ({ page, securitySite }) => {
    securitySite.html = `<!doctype html>
    <button onclick="document.getElementById('create').hidden=false">Create access token</button>
    <div role="dialog" id="create" hidden>
      <input name="name"><button>Select all</button>
      <button onclick="this.parentElement.hidden=true;document.getElementById('token').hidden=false">Create access token</button>
    </div>
    <div role="dialog" aria-label="Access tokens" id="token" hidden>
      Changed upstream display copy<input readonly value="fixture-issued-token">
    </div>`
    await page.goto(`${securitySite.baseUrl}/security`)
    let created = false
    await expect(
      copyNewApiAccessToken(
        page,
        { password: "fixture-password" },
        {
          onScopedTokenCreated: () => {
            created = true
          },
        },
      ),
    ).rejects.toThrow()
    expect(created).toBe(true)
  },
)

recoveryTest(
  "credential recovery matches the originating window when pages share a URL",
  async ({ context, page, securitySite }) => {
    securitySite.html = "<!doctype html><title>Security</title><p>Security</p>"
    const url = `${securitySite.baseUrl}/security`
    const worker = await getServiceWorker(context)
    await page.goto(url)
    const sourceWindowId = await worker.evaluate(
      async () => (await chrome.windows.getLastFocused()).id!,
    )
    const inspectionPagePromise = context.waitForEvent("page")
    const inspectionWindowId = await worker.evaluate(
      async (url) =>
        (await chrome.windows.create({ url, type: "popup", focused: true }))
          .id!,
      url,
    )
    const inspectionPage = await inspectionPagePromise
    await inspectionPage.waitForLoadState("domcontentloaded")
    // Chrome versions differ in whether creating this window moves OS focus.
    // Both documents must match only their own window regardless of that state.
    expect(await inspectionPage.evaluate(() => document.visibilityState)).toBe(
      "visible",
    )
    expect(
      await isUserFacingCredentialPage(
        inspectionPage,
        worker,
        inspectionWindowId,
      ),
    ).toBe(true)
    expect(
      await isUserFacingCredentialPage(inspectionPage, worker, sourceWindowId),
    ).toBe(false)
    expect(await isUserFacingCredentialPage(page, worker, sourceWindowId)).toBe(
      true,
    )
    await inspectionPage.close()
    expect(
      await isUserFacingCredentialPage(inspectionPage, worker, sourceWindowId),
    ).toBe(false)
  },
)

recoveryTest(
  "credential recovery rechecks a new page that becomes active after its first inspection",
  async ({ context, page, securitySite }) => {
    // tabs.create can load before Playwright installs init scripts. Serve the
    // observer with the document so every candidate records its first check.
    securitySite.html = `<!doctype html><title>Security</title><p>Security</p>
      <script>
        globalThis.credentialInspections = 0;
        new MutationObserver((records) => {
          if (records.some((record) =>
            record.attributeName?.startsWith("data-aah-credential-candidate-") &&
            !record.target.hasAttribute(record.attributeName)
          )) globalThis.credentialInspections++;
        }).observe(document, { attributes: true, subtree: true });
      </script>`
    const url = `${securitySite.baseUrl}/security`
    const worker = await getServiceWorker(context)
    await page.goto(url)
    const sourceWindowId = await worker.evaluate(
      async () => (await chrome.windows.getLastFocused()).id!,
    )
    const waiting = waitForNewUserFacingCredentialPage(
      context,
      worker,
      sourceWindowId,
      10_000,
    )
    void waiting.catch(() => {})
    const opened = context.waitForEvent("page")
    const tabId = await worker.evaluate(
      async (url) => (await chrome.tabs.create({ url, active: false })).id!,
      url,
    )
    const candidate = await opened
    await expect
      .poll(() =>
        candidate.evaluate(
          () =>
            (
              globalThis as typeof globalThis & {
                credentialInspections: number
              }
            ).credentialInspections,
        ),
      )
      .toBeGreaterThan(0)
    await worker.evaluate(
      (tabId) => chrome.tabs.update(tabId, { active: true }),
      tabId,
    )
    await expect(waiting).resolves.toBe(candidate)
    await candidate.close()
  },
)

recoveryTest(
  "credential recovery finds the active page while another candidate is still loading",
  async ({ context, page, securitySite }) => {
    securitySite.html = "<!doctype html><title>Security</title><p>Security</p>"
    await page.goto(`${securitySite.baseUrl}/security`)
    const worker = await getServiceWorker(context)
    const sourceWindowId = await worker.evaluate(
      async () => (await chrome.windows.getLastFocused()).id!,
    )
    const waiting = waitForNewUserFacingCredentialPage(
      context,
      worker,
      sourceWindowId,
      5000,
    )
    void waiting.catch(() => {})
    const pendingOpened = context.waitForEvent("page")
    await worker.evaluate(
      async ({ url, windowId }) =>
        chrome.tabs.create({ url, windowId, active: false }),
      {
        url: `${securitySite.baseUrl}/pending-security`,
        windowId: sourceWindowId,
      },
    )
    const pending = await pendingOpened
    await expect.poll(() => securitySite.pendingRequests).toBe(1)
    const activeOpened = context.waitForEvent("page")
    await worker.evaluate(
      async ({ url, windowId }) =>
        chrome.tabs.create({ url, windowId, active: true }),
      { url: `${securitySite.baseUrl}/security`, windowId: sourceWindowId },
    )
    const active = await activeOpened
    try {
      expect(await waiting).toBe(active)
    } finally {
      await pending.close()
      await active.close()
    }
  },
)

for (const scenario of scenarios) {
  recoveryTest(
    `New API real-site account flow ${scenario.name}`,
    async ({ context, page, extensionId, securitySite }) => {
      const { baseUrl } = securitySite
      // The controlled page must provide its own asynchronous clipboard even
      // when the host clipboard is unavailable.
      await context.addInitScript((origin) => {
        if (location.origin !== origin) return
        // Attaching after the document loads must not replace its own mock.
        if (Object.prototype.hasOwnProperty.call(navigator, "clipboard")) return
        Object.defineProperty(navigator, "clipboard", {
          configurable: true,
          value: {
            writeText: async () => {
              throw new Error(
                "Host clipboard unavailable in controlled fixture",
              )
            },
            readText: async () => {
              throw new Error(
                "Host clipboard unavailable in controlled fixture",
              )
            },
          },
        })
      }, baseUrl)
      securitySite.html = securityPageHtml(scenario)
      const managementToken = "e2e-account-management-token"
      const needsRecovery = scenario.method !== null
      const config: CompatibleApiRealSiteConfig = {
        baseUrl,
        loginUrl: `${baseUrl}/login`,
        loginApiUrl: `${baseUrl}/api/user/login`,
        login2faApiUrl: `${baseUrl}/api/user/login/2fa`,
        username: "e2e-user",
        password: "e2e-password",
        totpSecret: scenario.method === "2fa" ? "JBSWY3DPEHPK3PXP" : undefined,
      }
      let blockedTokenRequests = 0
      let verifiedTokenRequests = 0
      let verificationRequests = 0
      let automaticTokenRequests = 0

      await forceExtensionLanguage(page, "en")
      await stubLlmMetadataIndex(context)
      await stubNewApiSiteRoutes(context, {
        baseUrl,
        dashboardAuthMode: "auth-bundle",
        accessToken: managementToken,
      })
      await context.route(`${baseUrl}/api/user/token`, (route) => {
        const request = route.request()
        const verified =
          request.method() === "POST" &&
          request.headers()["x-security-proof"] === "verified"
        const automatic = !needsRecovery && request.method() === "GET"
        if (verified) verifiedTokenRequests += 1
        else if (automatic) automaticTokenRequests += 1
        else blockedTokenRequests += 1
        return route.fulfill({
          status: verified || automatic ? 200 : 403,
          json:
            verified || automatic
              ? { success: true, data: managementToken }
              : {
                  success: false,
                  code: "SECURITY_PROOF_REQUIRED",
                  message: "Security verification required",
                },
        })
      })
      await context.route(`${baseUrl}/api/verify`, (route) => {
        verificationRequests += 1
        const body = route.request().postDataJSON()
        const valid =
          body.method === scenario.method &&
          (scenario.method === "password"
            ? body.password === config.password
            : /^\d{6}$/u.test(body.code))
        return route.fulfill({
          status: valid ? 200 : 403,
          json: { success: valid },
        })
      })
      // tabs.create can start loading before Playwright attaches its routes.
      // Let the browser reach the local server without replaying the navigation.
      await context.route(`${baseUrl}/security`, (route) => route.continue())
      const serviceWorker = await getServiceWorker(context)
      await seedUserPreferences(serviceWorker, {
        autoFillCurrentSiteUrlOnAccountAdd: false,
        autoProvisionKeyOnAccountAdd: false,
        tempWindowFallback: { enabled: false },
      })
      const recovery = createNewApiAccountRecovery({
        page,
        config,
        tokenChannel: "official",
      })

      const prepareAccount = createCompatibleRealSiteAccountFixturePreparer({
        context,
        page,
        extensionId,
        serviceWorker,
        config,
        ...recovery,
        prepareDetectedDialog: async (dialog) => {
          if (
            scenario.method !== "password" ||
            scenario.clipboardWriteDelayMs !== 0
          ) {
            await recovery.prepareDetectedDialog(dialog)
            return
          }
          // Model another last-focused window without relying on OS focus,
          // whose headless behavior differs on Chrome 114.
          const foreignWindowId = await serviceWorker.evaluate(async () => {
            const foreignWindow = await chrome.windows.create({
              url: "about:blank",
              focused: false,
            })
            const scope = globalThis as any
            scope.__originalGetLastFocused = chrome.windows.getLastFocused
            ;(chrome.windows as any).getLastFocused = async () => foreignWindow
            return foreignWindow.id!
          })
          try {
            expect(
              await serviceWorker.evaluate(
                async () => (await chrome.windows.getLastFocused()).id,
              ),
            ).toBe(foreignWindowId)
            await recovery.prepareDetectedDialog(dialog)
          } finally {
            await serviceWorker.evaluate(async (windowId) => {
              chrome.windows.getLastFocused = (
                globalThis as any
              ).__originalGetLastFocused
              delete (globalThis as any).__originalGetLastFocused
              await chrome.windows.remove(windowId)
            }, foreignWindowId)
          }
        },
        siteType: SITE_TYPES.NEW_API,
        login: async (sitePage) => {
          await sitePage.goto(baseUrl)
          return { user: { id: 1, username: "e2e-user" } }
        },
      })

      const savedAccount = await prepareAccount()
      expect(savedAccount.accountId).toBeTruthy()
      const stored = await waitForSavedAccount({
        serviceWorker,
        siteType: SITE_TYPES.NEW_API,
        baseUrl,
      })
      expect(stored.account_info.access_token).toBe(managementToken)
      expect(stored.account_info.username).toBe("e2e-user")
      expect(JSON.stringify(stored)).not.toContain(
        E2E_NEW_API_RC22_AUTH.dashboardToken,
      )
      expect(blockedTokenRequests).toBe(needsRecovery ? 1 : 0)
      expect(verificationRequests).toBe(needsRecovery ? 1 : 0)
      expect(verifiedTokenRequests).toBe(needsRecovery ? 1 : 0)
      expect(automaticTokenRequests).toBe(needsRecovery ? 0 : 1)
      // One read-only capability inspection, then the user-facing token page.
      // Token acquisition and verification above still occur exactly once.
      expect(securitySite.requests).toBe(needsRecovery ? 2 : 0)
    },
  )
}

/**
 * Match the upstream's rotation, verification, and one-time copy UI, including
 * its labelled tabpanel and duplicate close actions. The extension stays real.
 * https://github.com/QuantumNous/new-api/tree/bee45b58a3c0b77e8dc81e6b5aeb4474aa9058d1/web/src/features/security
 */
function securityPageHtml(scenario: (typeof scenarios)[number]) {
  const method = scenario.method === "2fa" ? "2fa" : "password"
  const methodLabel = method === "2fa" ? "Authenticator code" : "Password"
  const inputLabel =
    method === "2fa" ? "Authenticator code or backup code" : "Password"
  return `<!doctype html><html><body>
  <section aria-labelledby="security-access"><h2 id="security-access">Sessions &amp; Access</h2>
    <div data-slot="card"><h4>Access Token</h4>
      <button id="generate">${scenario.existingToken ? "Regenerate" : "Generate"}</button>
    </div>
  </section>
  <div role="alertdialog" aria-label="Regenerate access token?" id="confirmation" hidden>
    <p>This will immediately invalidate your existing access token.</p>
    <button id="confirm">Regenerate token</button>
  </div>
  <div role="dialog" aria-label="Security verification" id="verification" hidden>
    <div role="tablist"><button role="tab" id="verification-tab" aria-selected="true">${methodLabel}</button></div>
    <form id="verify-form"><div role="tabpanel" aria-labelledby="verification-tab">
      <label for="verification-input">${inputLabel}</label>
      <input id="verification-input" type="${method === "password" ? "password" : "text"}" autocomplete="off">
      </div><button type="submit">Verify</button>
    </form>
  </div>
  <div role="dialog" aria-label="Access Token" id="token-dialog" hidden>
    <p>Save this token now. You won't be able to view it again after closing this dialog.</p>
    <label for="generated-access-token">Token</label><input id="generated-access-token" readonly>
    <button id="copy" aria-label="Copy token">Copy token</button>
    <button id="close">Close</button>
    <button data-slot="dialog-close" aria-label="Close" id="close-icon">×</button>
  </div>
  <script>
    // tabs.create can load this document before Playwright attaches init scripts.
    // Install the clipboard with the page so the controlled flow never reaches
    // the host OS clipboard, including during a delayed write.
    let clipboardText = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text) => { clipboardText = text; },
        readText: async () => clipboardText,
      },
    });
    const byId = (id) => document.getElementById(id);
    byId("generate").onclick = () => {
      byId("${scenario.existingToken ? "confirmation" : "verification"}").hidden = false;
    };
    byId("confirm").onclick = () => {
      byId("confirmation").hidden = true;
      byId("verification").hidden = false;
    };
    byId("verify-form").onsubmit = async (event) => {
      event.preventDefault();
      const proof = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method: "${method}", ${method === "2fa" ? "code" : "password"}: byId("verification-input").value }),
      }).then((response) => response.json());
      if (!proof.success) return;
      const token = await fetch("/api/user/token", {
        method: "POST", headers: { "X-Security-Proof": "verified" },
      }).then((response) => response.json());
      if (!token.success) return;
      if (${scenario.clipboardWriteDelayMs} > 0) {
        await navigator.clipboard.writeText("e2e-previous-clipboard-token");
      }
      byId("generated-access-token").value = token.data;
      byId("verification").hidden = true;
      byId("token-dialog").hidden = false;
    };
    byId("copy").onclick = async () => {
      // Model a clipboard write that completes after Playwright's click returns.
      if (${scenario.clipboardWriteDelayMs} > 0) {
        await new Promise((resolve) => setTimeout(resolve, ${scenario.clipboardWriteDelayMs}));
      }
      await navigator.clipboard.writeText(byId("generated-access-token").value);
    };
    byId("close").onclick = () => { byId("token-dialog").hidden = true; };
    byId("close-icon").onclick = byId("close").onclick;
  </script>
</body></html>`
}
