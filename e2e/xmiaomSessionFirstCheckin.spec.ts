import { SITE_TYPES } from "~/constants/siteType"
import {
  createCompatibilityCheckInConfig,
  createCompatibilityCheckInDetection,
} from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

const siteUrl = "https://ai.xmiaom.com"
const accountId = "xmiaom-session-first-fixture"
const accountName = "Xmiaom session-first fixture"

for (const viewport of [
  { name: "desktop", width: 1280, height: 900 },
  { name: "narrow", width: 390, height: 844 },
] as const) {
  test(`Xmiaom token account without dashboard session stops safely (${viewport.name})`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    const requests: string[] = []
    context.on("request", (request) => {
      if (new URL(request.url()).origin === siteUrl)
        requests.push(request.url())
    })
    await context.route(`${siteUrl}/**`, (route) => route.abort())
    await stubLlmMetadataIndex(context)

    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: true,
        pretriggerDailyOnUiOpen: false,
        notifyUiOnCompletion: false,
      },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: accountId,
        site_name: accountName,
        site_url: siteUrl,
        site_type: SITE_TYPES.NEW_API,
        account_info: {
          id: "82",
          username: "session-first-fixture",
          access_token: "fixture-token",
        },
        // Exercise both a retained generic selection and the new provider.
        checkIn:
          viewport.name === "narrow"
            ? {
                automaticExecutionEnabled: true,
                selection: {
                  mode: "automatic",
                  methodId: "xmiaom:daily-checkin",
                },
                methodKnowledge: {
                  methods: {
                    "xmiaom:daily-checkin": {
                      detection: createCompatibilityCheckInDetection(),
                    },
                  },
                },
              }
            : createCompatibilityCheckInConfig({
                siteType: SITE_TYPES.NEW_API,
                supported: true,
                automaticExecutionEnabled: true,
              }),
      }),
    ])

    await page.setViewportSize({
      width: viewport.width,
      height: viewport.height,
    })
    await forceExtensionLanguage(page, "en")
    installExtensionPageGuards(page)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(
      `chrome-extension://${extensionId}/options.html#autoCheckin`,
    )
    await waitForExtensionRoot(page)

    await page.getByRole("button", { name: "Run now", exact: true }).click()
    await expect
      .poll(() =>
        getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
        ),
      )
      .toMatchObject({
        perAccount: {
          [accountId]: {
            reasonCode: "authentication_required",
            messageKey: "autoCheckin:providerFallback.dashboardSessionRequired",
          },
        },
      })
    await page.getByRole("tab", { name: "Account readiness" }).click()
    const row = page.getByRole("row").filter({ hasText: accountName })
    await expect(row).toContainText("Setup required")
    await row.scrollIntoViewIfNeeded()
    const guidance = row.getByText(
      "Check-in requires a website session for this account. Edit the account to use Cookie Authentication or set up login.",
    )
    await expect(guidance).toBeVisible()
    expect(requests).toEqual([])
    expect(
      context
        .pages()
        .filter((candidate) => candidate.url().startsWith(siteUrl)),
    ).toEqual([])
    await captureVisualViews({
      page,
      ready: guidance,
      beforeCapture: async () => {
        await page
          .getByText("Auto check-in completed.")
          .waitFor({ state: "hidden" })
      },
      extensionDir,
      id: `xmiaom-${viewport.name}-safe-stop`,
    })
  })
}
