import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { ACCOUNT_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import { AuthTypeEnum, type AccountStorageConfig } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedAutoCheckinStatus,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test("OAuth selection follows destination origin and verified mirrors", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  installExtensionPageGuards(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    preferencesVersion: DEFAULT_PREFERENCES.preferencesVersion,
    openChangelogOnUpdate: false,
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
    },
  })
  const scenarios = [
    {
      id: "other",
      origin: "https://other.example",
      conflict: false,
      automatic: true,
    },
    {
      id: "mirror",
      origin: "https://ps.air-outer.com",
      conflict: true,
      automatic: true,
    },
    {
      id: "manual",
      origin: "https://agentrouter.org",
      conflict: false,
      automatic: false,
    },
    {
      id: "recovery",
      origin: "https://recovery.example",
      conflict: true,
      automatic: false,
    },
  ]
  for (const { origin } of scenarios) {
    await stubNewApiSiteRoutes(context, {
      baseUrl: origin,
      userId: 17,
      systemName: "New API",
    })
  }
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: "owner",
      site_name: "AgentRouter owner",
      site_url: "https://agentrouter.org",
      login: { methodId: "linuxdo" },
      checkIn: { automaticExecutionEnabled: true },
    }),
    createStoredAccount({
      id: "a-recovery-owner",
      site_name: "Recovery owner",
      site_url: "https://recovery.example",
      site_type: SITE_TYPES.ANYROUTER,
      authType: AuthTypeEnum.Cookie,
      cookieAuth: { sessionCookie: "session=owner" },
      login: { methodId: "linuxdo", automaticRecovery: true },
    }),
    ...scenarios.map(({ id, origin, automatic }) =>
      createStoredAccount({
        id,
        site_name: `OAuth ${id}`,
        site_url: origin,
        site_type:
          id === "other" || id === "recovery"
            ? SITE_TYPES.ANYROUTER
            : SITE_TYPES.NEW_API,
        authType:
          id === "other" || id === "recovery"
            ? AuthTypeEnum.Cookie
            : AuthTypeEnum.AccessToken,
        cookieAuth:
          id === "other" || id === "recovery"
            ? { sessionCookie: "session=fixture" }
            : undefined,
        ...(id === "recovery"
          ? { login: { methodId: "github", automaticRecovery: true } }
          : {}),
        account_info: { id: "17" },
        checkIn: {
          automaticExecutionEnabled: automatic,
          ...(id === "manual" || id === "mirror"
            ? {
                selection: {
                  mode: "automatic",
                  methodId: AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn,
                },
                methodKnowledge: {
                  methods: {
                    [AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn]: {
                      detection: {
                        outcome: "matched",
                        evidence: { source: "probe", observedAt: Date.now() },
                      },
                    },
                  },
                },
              }
            : {}),
        },
      }),
    ),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  for (const scenario of scenarios) {
    const row = page.getByTestId(
      getAccountManagementListItemTestId(scenario.id),
    )
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    // Radix hides the underlying dialog from the accessibility tree while its select is open.
    const dialog = page.getByRole("dialog", { includeHidden: true })
    const section = dialog.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin,
    )
    const method = section.getByRole("combobox", {
      name: "Login method",
      exact: true,
    })
    await expect(method).toBeVisible()
    if (scenario.conflict) {
      await captureVisualViews({
        page,
        ready: section,
        captureTarget: dialog,
        id: `oauth-scope-${scenario.id}-explanation`,
        extensionDir,
      })
    }
    await method.click()
    const linuxDo = page.getByRole("option", {
      name: /^Linux DO(?: \(used by .+\))?$/,
    })
    const owner =
      scenario.id === "mirror" ? "AgentRouter owner" : "Recovery owner"
    const ownerAction = section.getByRole("button", {
      name: `Edit ${owner} (Linux DO)`,
      exact: true,
      includeHidden: true,
    })
    if (scenario.conflict) {
      await expect(linuxDo).toHaveText(`Linux DO (used by ${owner})`)
      await expect(linuxDo).toHaveAttribute("aria-disabled", "true")
      await expect(ownerAction).toBeVisible()
    } else {
      await expect(linuxDo).toHaveText("Linux DO")
      await expect(linuxDo).toBeEnabled()
      await expect(ownerAction).toHaveCount(0)
    }
    await captureVisualViews({
      page,
      ready: linuxDo,
      captureTarget: page.getByRole("dialog", { includeHidden: true }),
      id: `oauth-scope-${scenario.id}`,
      extensionDir,
    })
    if (scenario.id === "recovery") {
      await page.keyboard.press("Escape")
      await section.getByRole("switch").click()
      await method.click()
      await expect(linuxDo).toHaveText("Linux DO")
      await expect(linuxDo).toBeEnabled()
      await expect(ownerAction).toHaveCount(0)
      await captureVisualViews({
        page,
        ready: linuxDo,
        captureTarget: page.getByRole("dialog", { includeHidden: true }),
        id: "oauth-scope-recovery-released",
        extensionDir,
      })
    }
    if (scenario.conflict && scenario.id !== "recovery") {
      await page.keyboard.press("Escape")
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
    } else {
      await linuxDo.click()
      await dialog
        .getByRole("button", { name: "Save Changes", exact: true })
        .click()
      await expect(dialog).toBeHidden()
      await expect
        .poll(async () => {
          const stored = await getPlasmoStorageJsonValue<AccountStorageConfig>(
            worker,
            ACCOUNT_STORAGE_KEYS.ACCOUNTS,
          )
          return stored?.accounts.find((account) => account.id === scenario.id)
            ?.login?.methodId
        })
        .toBe("linuxdo")
      if (scenario.id === "recovery") {
        const stored = await getPlasmoStorageJsonValue<AccountStorageConfig>(
          worker,
          ACCOUNT_STORAGE_KEYS.ACCOUNTS,
        )
        expect(
          stored?.accounts.find((account) => account.id === scenario.id)?.login
            ?.automaticRecovery,
        ).toBe(false)
      }
    }
    await expect(dialog).toBeHidden()
  }
})

// Synthetic failures belong in the disposable browser, never the shared CDP profile.
test("saved login failure links to the selector and explains the evidence", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context, { rejectUnmatchedRequests: true })
  installExtensionPageGuards(page)
  await forceExtensionLanguage(page, "en")
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    preferencesVersion: DEFAULT_PREFERENCES.preferencesVersion,
    openChangelogOnUpdate: false,
    autoCheckin: {
      ...DEFAULT_PREFERENCES.autoCheckin!,
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
    },
  })
  const siteUrl = "https://agentrouter.org"
  await stubNewApiSiteRoutes(context, {
    baseUrl: siteUrl,
    userId: 17,
    systemName: "New API",
  })
  const methodId = AUTO_CHECKIN_METHOD_IDS.AgentRouterLoginCheckIn
  const account = createStoredAccount({
    id: "guidance-result",
    site_name: "Login guidance",
    site_url: siteUrl,
    site_type: SITE_TYPES.NEW_API,
    authType: AuthTypeEnum.Cookie,
    account_info: { id: "17" },
    login: { methodId: "linuxdo" },
    checkIn: {
      automaticExecutionEnabled: false,
      selection: { mode: "manual", methodId },
      methodKnowledge: {
        methods: {
          [methodId]: {
            detection: {
              outcome: "matched",
              evidence: { source: "probe", observedAt: Date.now() },
            },
          },
        },
      },
    },
  })
  await seedStoredAccounts(worker, [account])
  await seedAutoCheckinStatus(worker, {
    perAccount: {
      [account.id]: {
        accountId: account.id,
        accountName: account.site_name,
        status: "failed",
        reasonCode: "authentication_required",
        rawMessage: "Synthetic acceptance result",
        timestamp: Date.now(),
      },
    },
  })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getAccountManagementListItemTestId(account.id))
  await row.hover()
  await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
  const section = page
    .getByRole("dialog")
    .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionLogin)
  await expect(
    section.getByText("Synthetic acceptance result", { exact: true }),
  ).toBeVisible()
  await section
    .getByRole("button", { name: "Change login", exact: true })
    .click()
  await expect(
    section.getByRole("combobox", { name: "Login method" }),
  ).toBeFocused()
  await section.getByRole("button", { name: "View details" }).click()
  await expect(
    section.getByText(/Only an observed login verifies the account/),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: section,
    captureTarget: section,
    id: "saved-login-failure",
    extensionDir,
  })
})
