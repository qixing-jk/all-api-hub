import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { ACCOUNT_LOGIN_PROVIDERS } from "~/constants/accountLogin"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  getAccountManagementListItemTestId,
  ACCOUNT_MANAGEMENT_TEST_IDS as ids,
} from "~/features/AccountManagement/testIds"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  E2E_BUILD_VARIANTS,
  readE2eBuildVariant,
} from "~~/e2e/utils/e2eBuildVariants"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

for (const mode of ["open", "cancel", "quiet"] as const) {
  test(`AnyRouter invite link recovery handles OAuth reminder: ${mode}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    test.skip(
      readE2eBuildVariant() !== E2E_BUILD_VARIANTS.DnrRequired,
      "Requires Cookie/DNR transport",
    )
    test.setTimeout(85_000)
    const requests: string[] = []
    const server = createServer((req, res) => {
      const path = new URL(req.url!, "http://localhost").pathname
      const renewed = req.headers.cookie?.includes("session=renewed")
      res.setHeader("Access-Control-Allow-Origin", "*")
      const json = (data: unknown, status = 200) => {
        res.writeHead(status, { "Content-Type": "application/json" })
        res.end(
          JSON.stringify({
            success: status === 200,
            message: status === 401 ? "login required" : "",
            data,
          }),
        )
      }
      if (path === "/api/user/aff") {
        requests.push(renewed ? "renewed" : "expired")
        return renewed ? json("affiliate") : json(null, 401)
      }
      if (path === "/api/status")
        return json({ github_oauth: true, github_client_id: "fixture" })
      if (path === "/api/user/auth/logout" || path === "/api/user/auth/refresh")
        return json(null, 404)
      if (path === "/api/user/logout") return json({})
      if (path === "/api/oauth/state") return json("signed")
      if (path === "/api/user/self")
        return renewed ? json({ id: 17, username: "member" }) : json(null, 401)
      res.setHeader("Content-Type", "text/html")
      if (path === "/oauth/github") {
        res.setHeader(
          "Set-Cookie",
          "session=renewed; Path=/; HttpOnly; SameSite=Lax",
        )
        return res.end(
          `<script>localStorage.setItem("user",'{"id":17}');location.replace("/console/token")</script>`,
        )
      }
      res.end("<title>AnyRouter</title>")
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
    const origin = "http://127.0.0.1:" + (server.address() as AddressInfo).port
    try {
      const worker = await getServiceWorker(context)
      await stubLlmMetadataIndex(context)
      await forceExtensionLanguage(page, "en")
      await page.setViewportSize({ width: 800, height: 600 })
      await page.emulateMedia({ reducedMotion: "reduce" })
      await seedUserPreferences(worker, {
        accountAutoRefresh: { enabled: false, refreshOnOpen: false },
        autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
        tempWindowFallback: {
          enabled: true,
          turnstileAssistPresentation: mode === "quiet" ? "quiet" : "page",
        },
      })
      const site = "AnyRouter · Singapore Research and Development Gateway"
      const member = "member-for-integration-testing@example.invalid"
      await seedStoredAccounts(worker, [
        createStoredAccount({
          id: "invite",
          site_type: SITE_TYPES.ANYROUTER,
          site_name: site,
          site_url: origin,
          authType: AuthTypeEnum.Cookie,
          cookieAuth: { sessionCookie: "session=original" },
          login: {
            methodId: ACCOUNT_LOGIN_PROVIDERS.Github,
            automaticRecovery: true,
          },
          account_info: { id: "17", username: member, access_token: "" },
        }),
      ])
      await context.route("https://github.com/**", (route) =>
        route.fulfill({
          status: 403,
          contentType: "text/html",
          body: '<title>Just a moment...</title><script type="application/json" src="/cdn-cgi/challenge-platform/fixture"></script>',
        }),
      )
      await page.goto(
        `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
      )
      const row = page.getByTestId(getAccountManagementListItemTestId("invite"))
      await row.hover()
      await row.getByTestId(ids.rowMoreActionsButton).click()
      await page
        .getByRole("menuitem", { name: "Share", exact: true })
        .press("ArrowRight")
      const popupPromise = context.waitForEvent("page", { timeout: 12000 })
      await page
        .getByRole("menuitem", { name: "Copy invite link", exact: true })
        .click()
      const popup = await popupPromise
      await popup.waitForURL("https://github.com/**")
      const started = Date.now()
      await page.bringToFront()
      const open = page.getByRole("button", { name: "Open login window" })
      if (mode === "quiet") {
        // Observe the window beyond the 20-second presentation delay.
        await expect
          .poll(() => Date.now() - started, {
            timeout: 26_000,
            intervals: [1000],
          })
          .toBeGreaterThan(22_000)
        await expect(open).toHaveCount(0)
      } else {
        await expect(open).toBeVisible({ timeout: 35_000 })
        await expect(
          page.getByText(`${site} sign-in · ${member}`),
        ).toBeVisible()
        await expect(
          page.getByText(/human verification on GitHub/),
        ).toBeVisible()
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(800)
      }
      await captureVisualViews({
        page,
        ready: mode === "quiet" ? row : open,
        id: `oauth-invite-${mode}`,
        extensionDir,
      })
      if (mode === "open") {
        await open.click()
        await expect
          .poll(() => popup.evaluate(() => document.hasFocus()))
          .toBe(true)
        await expect(open).toHaveCount(0)
        await expect
          .poll(() => Date.now() - started, {
            timeout: 32000,
            intervals: [1000],
          })
          .toBeGreaterThan(46000)
        // Only a successful reminder click can keep this popup past 45 seconds.
        await popup.goto(origin + "/oauth/github?code=fixture&state=signed")
        await expect.poll(() => requests).toEqual(["expired", "renewed"])
        await expect.poll(() => popup.isClosed()).toBe(true)
      } else {
        await popup.close()
        await expect(
          page.getByText(/Could not copy the invite link/),
        ).toBeVisible()
        await expect(open).toHaveCount(0)
        expect(requests).toEqual(["expired"])
      }
      expect(
        (await readStoredAccounts(worker))[0]?.cookieAuth?.sessionCookie,
      ).toBe(mode === "open" ? "session=renewed" : "session=original")
    } finally {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
}
