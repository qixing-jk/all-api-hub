import type { Locator, Page } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { getApiCredentialProfileRowTestId } from "~/features/ApiCredentialProfiles/testIds"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { ACCOUNT_RUNTIME_KEY_SOURCES } from "~/services/accounts/keys/accountRuntimeKeys"
import {
  EMRANK_WEB_ORIGIN,
  MIDCODE_WEB_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import {
  API_CREDENTIAL_PROFILE_LINK_SOURCES,
  API_CREDENTIAL_PROFILE_LINK_STATES,
} from "~/types/apiCredentialProfiles"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { getAccountKeyResourceRow } from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  createStoredApiCredentialProfile,
  createStubApiToken,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedApiCredentialProfiles,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  installClipboardRecorder,
  readClipboardWrites,
} from "~~/e2e/utils/exportOutput"
import {
  expectPermissionOnboardingHidden,
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { parallelizeShardableSpec } from "~~/e2e/utils/parallelizeShardableSpec"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { createDeferred } from "~~/tests/test-utils/deferred"

parallelizeShardableSpec()
const surfaces = { List: "list", Management: "management" } as const
type Surface = (typeof surfaces)[keyof typeof surfaces]

test.beforeEach(async ({ context, page }, testInfo) => {
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      testInfo.title.startsWith("checks revealable full keys by ID in key ") &&
      message.location().url === "https://example.com/api/token/4" &&
      message.text().includes("429 (Too Many Requests)"),
  })
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
})

test("finds a full key in the local API credential library", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const profile = createStoredApiCredentialProfile({
    apiKey: "sk-library-unique-1024",
  })
  const other = createStoredApiCredentialProfile({
    id: "other",
    name: "Other",
    apiKey: "sk-library-second-1024",
  })
  await seedApiCredentialProfiles(await getServiceWorker(context), [
    profile,
    other,
  ])
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#apiCredentialProfiles`,
  )
  await waitForExtensionRoot(page)
  const row = page.getByTestId(getApiCredentialProfileRowTestId(profile.id))
  const otherRow = page.getByTestId(getApiCredentialProfileRowTestId(other.id))
  await expect(otherRow).toBeVisible()
  const search = page.getByPlaceholder(/name, base URL/)
  await expect(search).toHaveAttribute("placeholder", /key fragment/)
  await captureVisualViews({
    page,
    extensionDir,
    ready: search,
    id: "library-prompt",
  })
  await search.fill(profile.apiKey)
  await expect(otherRow).toHaveCount(0)
  await expect(row).toBeVisible()
  await expect(row).not.toContainText(profile.apiKey)
  await captureVisualViews({
    page,
    extensionDir,
    ready: row,
    id: "library-key",
  })
  await search.fill("NiQu")
  await expect(row).toBeVisible()
  await expect(otherRow).toHaveCount(0)
  await expect(row).not.toContainText(profile.apiKey)
  await captureVisualViews({
    page,
    extensionDir,
    ready: row,
    id: "library-fragment",
  })
  await search.fill("")
  await expect(otherRow).toBeVisible()
})

async function openKeySearch(
  page: Page,
  extensionId: string,
  accountId: string,
  surface: Surface,
) {
  const isList = surface === surfaces.List
  const route = isList ? "account" : `keys?accountId=${accountId}`
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${route}`,
  )
  await waitForExtensionRoot(page)
  await expectPermissionOnboardingHidden(page)
  if (isList) {
    const row = page.getByTestId(getAccountManagementListItemTestId(accountId))
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowCopyKeyButton).click()
  }
  const dialog = page.getByRole("dialog")
  const search = isList
    ? dialog.getByPlaceholder("Search keys")
    : page.getByPlaceholder(/Search names, full keys/)
  return { isList, dialog, search }
}

for (const siteType of [SITE_TYPES.EMRANK, SITE_TYPES.MIDCODE]) {
  for (const surface of Object.values(surfaces)) {
    test(`honors per-key read permissions on ${siteType} in key ${surface}`, async ({
      context,
      extensionDir,
      extensionId,
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: "reduce" })
      const emrank = siteType === SITE_TYPES.EMRANK
      const baseUrl = emrank ? EMRANK_WEB_ORIGIN : MIDCODE_WEB_ORIGIN
      const account = createStoredAccount({
        site_type: siteType,
        site_url: baseUrl,
        site_name: siteType,
        authType: emrank ? AuthTypeEnum.Cookie : AuthTypeEnum.AccessToken,
        account_info: { access_token: emrank ? "" : "a".repeat(64) },
      })
      const worker = await getServiceWorker(context)
      const profile = createStoredApiCredentialProfile({
        baseUrl,
        apiKey: "sk-SyntheticLocalOnly1234",
      })
      let reads = 0
      const keys = [
        { id: 1, name: "Restricted" },
        { id: 2, name: "Linked" },
      ]
      await context.route(baseUrl + "/**", async (route) => {
        const { pathname } = new URL(route.request().url())
        const user = { id: 1, username: "e2e-user" }
        if (pathname === "/api/access-keys/secrets") reads++
        if (pathname === "/api/auth/session")
          return route.fulfill({ json: { authenticated: true, user } })
        if (pathname === "/api/user/profile")
          return route.fulfill({ json: user })
        if (pathname === "/api/access-keys") {
          reads++
          return route.fulfill({
            json: {
              total: keys.length,
              data: keys.map((key) => ({
                ...key,
                suffix: "1234",
                can_copy: false,
                enabled: true,
                status: "enabled",
                created_at: 1700000000,
                expires_at: null,
                used_quota: 0,
                total_quota: null,
              })),
            },
          })
        }
        if (pathname === "/api/user/apikeys") {
          reads++
          return route.fulfill({
            json: {
              api_keys: keys.map((key) => ({
                ...key,
                key_prefix: "sk-Synthetic",
                viewable: false,
                raw_key: "",
                is_active: true,
              })),
            },
          })
        }
        return route.fulfill({ json: {} })
      })
      await seedStoredAccounts(worker, [account])
      await seedApiCredentialProfiles(
        worker,
        [profile],
        [
          {
            id: "fixture-link",
            profileId: profile.id,
            state: API_CREDENTIAL_PROFILE_LINK_STATES.Active,
            linkedBy: API_CREDENTIAL_PROFILE_LINK_SOURCES.User,
            createdAt: profile.createdAt,
            updatedAt: profile.updatedAt,
            locator: {
              source: ACCOUNT_RUNTIME_KEY_SOURCES.AccountKeyResource,
              ref: {
                accountId: account.id,
                siteType,
                scopeKey: "account",
                resourceId: "2",
              },
            },
          },
        ],
      )
      await installClipboardRecorder(page)
      if (emrank) {
        await context.addCookies([
          {
            url: baseUrl,
            name: "__Host-gateway_session",
            value: "fixture",
            secure: true,
          },
        ])
        await page.goto(
          `chrome-extension://${extensionId}/options.html#account`,
        )
        await requestAndExpectOptionalPermissions(page, ["cookies"])
      }
      const { search, dialog, isList } = await openKeySearch(
        page,
        extensionId,
        account.id,
        surface,
      )
      const restricted = page.getByText("Restricted", { exact: true })
      const linked = page.getByText("Linked", { exact: true })
      await expect(restricted).toBeVisible()
      await expect(linked).toBeVisible()
      const capture = (state: string, ready: Locator) =>
        captureVisualViews({
          page,
          extensionDir,
          ready,
          captureTarget: isList ? dialog : undefined,
          id: `permissions-${siteType}-${surface}-${state}`,
        })
      await capture("rows", restricted)
      if (!isList) {
        const row = getAccountKeyResourceRow(page, "Restricted")
        await expect(
          row.getByRole("button", { name: "Edit key" }),
        ).toBeVisible()
        await expect(
          row.getByRole("button", { name: "Delete key" }),
        ).toBeVisible()
        await expect(row.getByRole("checkbox")).toBeDisabled()
        await expect(
          getAccountKeyResourceRow(page, "Linked").getByRole("checkbox"),
        ).toBeEnabled()
      }
      const inventory = isList ? dialog : page
      const copy = inventory.getByRole("button", {
        name: "Copy Key",
        exact: true,
      })
      const initialReads = reads
      await search.fill("hidden")
      const empty = page.getByText("No matching keys found")
      await expect(page.getByText(/Checking full keys/)).toHaveCount(0)
      await expect(empty).toBeVisible()
      await capture("empty", search)
      await expect(
        page.getByText(/Some keys could not be checked/),
      ).toHaveCount(0)
      await expect(
        page.getByRole("button", { name: "Search all keys" }),
      ).toHaveCount(0)
      await search.fill("Restricted")
      await expect(restricted).toBeVisible()
      await expect(linked).toHaveCount(0)
      await expect(
        page.getByRole("button", { name: "Show Key", exact: true }),
      ).toHaveCount(0)
      await expect(copy).toHaveCount(0)
      await search.fill("ocalOn")
      await expect(linked).toBeVisible()
      await expect(restricted).toHaveCount(0)
      await expect(page.getByText(profile.apiKey)).toHaveCount(0)
      await capture("linked", linked)
      await page.getByRole("button", { name: "Show Key", exact: true }).click()
      await expect(
        page.getByText(profile.apiKey, { exact: true }),
      ).toBeVisible()
      await page.getByRole("button", { name: "Hide Key", exact: true }).click()
      await expect(page.getByText(profile.apiKey, { exact: true })).toHaveCount(
        0,
      )
      await copy.click()
      await expect
        .poll(() => readClipboardWrites(page))
        .toEqual([profile.apiKey])
      expect(reads).toBe(initialReads)
    })
  }
}

for (const surface of Object.values(surfaces)) {
  test(`checks revealable full keys by ID in key ${surface}`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    const account = createStoredAccount()
    await seedStoredAccounts(await getServiceWorker(context), [account])
    await stubNewApiSiteRoutes(context, {
      initialTokens: [
        createStubApiToken({ id: 1, name: "First", key: "DemoAB******5678" }),
        createStubApiToken({ id: 2, name: "Second", key: "DemoAB******5678" }),
        createStubApiToken({ id: 3, name: "Opaque", key: "********" }),
        createStubApiToken({ id: 4, name: "Limited", key: "DemoCD******5678" }),
      ],
    })
    const reveals: number[] = []
    let leaked = false
    const checkOutput = (text: string) => {
      if (/DemoABSecond5678|OpaqueFixture123|DemoCDMissing5678/.test(text))
        leaked = true
    }
    page.on("console", (message) => checkOutput(message.text()))
    context.on("request", (request) => {
      checkOutput(request.url())
      checkOutput(request.postData() ?? "")
      checkOutput(JSON.stringify(request.headers()))
    })
    const release = createDeferred<void>()
    const values = [
      "DemoABFirst5678",
      "DemoABSecond5678",
      "OpaqueFixture123",
      "DemoCDActual5678",
    ]
    await context.route("**/api/token/*/key", async (route) => {
      const request = route.request()
      const id = Number(new URL(request.url()).pathname.split("/")[3])
      expect(request.method()).toBe("POST")
      expect(request.postData()).toBeNull()
      reveals.push(id)
      await release.promise
      await route.fulfill({
        json: { success: true, data: { key: values[id - 1] } },
      })
    })
    const { isList, dialog, search } = await openKeySearch(
      page,
      extensionId,
      account.id,
      surface,
    )
    const first = page.getByText("First", { exact: true })
    const second = page.getByText("Second", { exact: true })
    const opaque = page.getByText("Opaque", { exact: true })
    await expect(first).toBeVisible()
    await expect(second).toBeVisible()
    await expect(opaque).toBeVisible()
    expect(reveals).toEqual([])
    await search.fill("sk-DemoABSecond5678")
    const checking = page.getByText(/Checking full keys/)
    try {
      await expect.poll(() => reveals.length).toBeGreaterThan(0)
      await expect(checking).toBeVisible()
      await expect(first).toHaveCount(0)
      await expect(second).toHaveCount(0)
      await expect(page.getByText("No matching keys found")).toHaveCount(0)
      await captureVisualViews({
        page,
        extensionDir,
        ready: checking,
        captureTarget: isList ? dialog : undefined,
        id: `checking-${surface}`,
      })
    } finally {
      release.resolve()
    }
    await expect(checking).toHaveCount(0)
    await expect(first).toHaveCount(0)
    await expect(second).toBeVisible()
    await expect(opaque).toHaveCount(0)
    await expect.poll(() => reveals.length).toBe(3)
    expect(reveals.sort()).toEqual([1, 2, 3])
    await expect(page.getByText(/DemoABSecond5678/)).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: second,
      captureTarget: isList ? dialog : undefined,
      id: `resolved-${surface}`,
    })
    await search.fill("sk-OpaqueFixture123")
    await expect(opaque).toBeVisible()
    await expect(second).toHaveCount(0)
    await expect(page.getByText(/OpaqueFixture123/)).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: opaque,
      captureTarget: isList ? dialog : undefined,
      id: `opaque-${surface}`,
    })
    await page.getByRole("button", { name: "Show Key", exact: true }).click()
    await expect(
      page.getByText("sk-OpaqueFixture123", { exact: true }),
    ).toBeVisible()
    await page.getByRole("button", { name: "Hide Key", exact: true }).click()
    let throttled = 0
    await context.route("**/api/token/4", async (route) => {
      throttled++
      if (throttled > 1) return route.fallback()
      await route.fulfill({
        status: 429,
        json: { success: false, message: "sensitive provider response" },
      })
    })
    await search.fill("sk-DemoCDMissing5678")
    const warning = page.getByText(/Some keys could not be checked/)
    await expect(warning).toBeVisible()
    await expect(page.getByText("Limited", { exact: true })).toBeVisible()
    await expect(first).toHaveCount(0)
    await expect(second).toHaveCount(0)
    await expect(page.getByText(/sensitive provider response/)).toHaveCount(0)
    expect(throttled).toBe(1)
    await captureVisualViews({
      page,
      extensionDir,
      ready: warning,
      captureTarget: isList ? dialog : undefined,
      id: `limited-${surface}`,
    })
    const retry = page.getByRole("button", { name: "Retry unchecked keys" })
    await expect(retry).toBeVisible()
    await retry.click()
    await expect(retry).toHaveCount(0)
    await expect(page.getByText("No matching keys found")).toBeVisible()
    await expect(warning).toHaveCount(0)
    await expect(
      page.getByRole("button", { name: "Search all keys" }),
    ).toHaveCount(0)
    expect(throttled).toBe(2)
    expect(reveals).toEqual([1, 2, 3, 4])
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByText("No matching keys found"),
      captureTarget: isList ? dialog : undefined,
      id: `retried-${surface}`,
    })
    await search.fill("")
    await expect(warning).toHaveCount(0)
    await expect(opaque).toBeVisible()
    expect(leaked).toBe(false)
  })

  test(`searches pasted full keys and hidden fragments in key ${surface}`, async ({
    context,
    extensionDir,
    extensionId,
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 860 })
    const account = createStoredAccount()
    await seedStoredAccounts(await getServiceWorker(context), [account])
    await stubNewApiSiteRoutes(context, {
      initialTokens: [
        createStubApiToken({
          id: 1,
          name: "Raw key",
          key: "DemoRawFixture1234",
        }),
        createStubApiToken({
          id: 2,
          name: "Masked key",
          key: "DemoAB******5678",
        }),
        createStubApiToken({
          id: 3,
          name: "Other key",
          key: "DemoCD******5678",
        }),
      ],
    })
    await context.route("**/api/token/2/key", (route) =>
      route.fulfill({
        json: { success: true, data: { key: "DemoABFixture5678" } },
      }),
    )
    const release = createDeferred<void>()
    await context.route("**/api/token/3/key", async (route) => {
      await release.promise
      await route.fulfill({
        json: { success: true, data: { key: "DemoCDNeedlePart5678" } },
      })
    })
    const { isList, dialog, search } = await openKeySearch(
      page,
      extensionId,
      account.id,
      surface,
    )
    const raw = page.getByText("Raw key", { exact: true })
    const masked = page.getByText("Masked key", { exact: true })
    const other = page.getByText("Other key", { exact: true })
    await expect(raw).toBeVisible()
    await expect(masked).toBeVisible()
    await expect(other).toBeVisible()
    const requests: string[] = []
    context.on("request", (request) => {
      const url = new URL(request.url())
      if (url.pathname.startsWith("/api/token/")) requests.push(url.pathname)
    })
    for (const [kind, query, match, excluded] of [
      ["raw", "sk-DemoRawFixture1234", raw, masked],
      ["masked", "sk-DemoABFixture5678", masked, raw],
    ] as const) {
      await search.fill(query)
      if (kind === "masked") {
        await expect
          .poll(() => requests)
          .toEqual(["/api/token/2", "/api/token/2/key"])
      } else {
        expect(requests).toEqual([])
      }
      await expect(match).toBeVisible()
      await expect(excluded).toHaveCount(0)
      await expect(other).toHaveCount(0)
      await expect(
        page.getByText(/DemoRawFixture1234|DemoABFixture5678/),
      ).toHaveCount(0)
      expect(page.url()).not.toContain("Fixture")
      await captureVisualViews({
        page,
        extensionDir,
        ready: search,
        captureTarget: isList ? dialog : undefined,
        id: `key-${surface}-${kind}`,
      })
    }
    await search.fill("sk-DemoABFixture9999")
    await expect(page.getByText("No matching keys found")).toBeVisible()
    await search.fill("NeedlePart")
    const empty = page.getByText("No matching keys found")
    await expect(empty).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: empty,
      captureTarget: isList ? dialog : undefined,
      id: `fragment-empty-${surface}`,
      views: [
        { id: "desktop", width: 1280, height: 860, theme: "light" },
        { id: "narrow", width: 380, height: 800, theme: "dark" },
      ],
      assertView: async () => {
        await expect(
          page.getByRole("button", { name: "Search all keys" }),
        ).toBeVisible()
        if (!isList) {
          await expect(
            page.getByRole("button", { name: "Clear", exact: true }),
          ).toBeInViewport()
        }
      },
    })
    expect(requests).toEqual(["/api/token/2", "/api/token/2/key"])
    try {
      await page.getByRole("button", { name: "Search all keys" }).click()
      await expect(page.getByText(/Checking full keys/)).toBeVisible()
      await expect(empty).toHaveCount(0)
      await expect
        .poll(() => requests)
        .toEqual([
          "/api/token/2",
          "/api/token/2/key",
          "/api/token/3",
          "/api/token/3/key",
        ])
    } finally {
      release.resolve()
    }
    await expect(other).toBeVisible()
    await expect(masked).toHaveCount(0)
    await expect(page.getByText(/NeedlePart/)).toHaveCount(0)
    await captureVisualViews({
      page,
      extensionDir,
      ready: other,
      captureTarget: isList ? dialog : undefined,
      id: `fragment-result-${surface}`,
    })
    await search.fill("eEdLe")
    await expect(other).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Search all keys" }),
    ).toHaveCount(0)
    expect(requests).toHaveLength(4)
    await search.fill("OTHER KEY")
    await expect(other).toBeVisible()
    await expect(masked).toHaveCount(0)
    await search.fill("5678")
    await expect(masked).toBeVisible()
    await expect(other).toBeVisible()
    await expect(raw).toHaveCount(0)
    await search.fill("DemoR")
    await expect(raw).toBeVisible()
    await expect(masked).toHaveCount(0)
    await expect(other).toHaveCount(0)
    await search.fill("")
    await expect(raw).toBeVisible()
    await expect(masked).toBeVisible()
    await expect(other).toBeVisible()
    expect(requests).toEqual([
      "/api/token/2",
      "/api/token/2/key",
      "/api/token/3",
      "/api/token/3/key",
    ])
  })
}

test("shares source reads both ways between key search and managed-site checks", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const worker = await getServiceWorker(context)
  const account = createStoredAccount()
  await seedStoredAccounts(worker, [account])
  const second = createStubApiToken({
    id: 2,
    name: "New key",
    key: "Bravo******5678",
  })
  await stubNewApiSiteRoutes(context, {
    initialTokens: [
      createStubApiToken({ id: 1, name: "Imported", key: "Alpha******1234" }),
      second,
    ],
  })
  const baseUrl = "https://managed-search.example.invalid"
  await seedUserPreferences(worker, {
    managedSiteType: SITE_TYPES.CLI_PROXY_API,
    cliProxyApi: { baseUrl, adminToken: "fixture-admin" },
  })
  const keys = ["sk-AlphaFragmentOne1234", "sk-BravoFragmentTwo5678"]
  const managedKeys = [...keys]
  let imported = 1
  await context.route(`${baseUrl}/**`, async (route) => {
    const kind = new URL(route.request().url()).pathname.split("/").at(-1)!
    const providers = managedKeys.slice(0, imported).map((key, index) => ({
      name: `Provider ${index}`,
      "base-url": "https://example.com/v1",
      "api-key-entries": [{ "api-key": key }],
      models: [{ name: "model-a" }],
    }))
    await route.fulfill({
      json: { [kind]: kind === "openai-compatibility" ? providers : [] },
    })
  })
  const reads: string[] = []
  context.on("request", (request) => {
    const { pathname } = new URL(request.url())
    if (/^\/api\/token\/\d+/.test(pathname)) reads.push(pathname)
  })
  await context.route("**/api/token/*/key", async (route) => {
    const id = Number(new URL(route.request().url()).pathname.split("/")[3])
    await route.fulfill({
      json: { success: true, data: { key: keys[id - 1] } },
    })
  })
  const { search } = await openKeySearch(
    page,
    extensionId,
    account.id,
    surfaces.Management,
  )
  const badge = (name: string) =>
    getAccountKeyResourceRow(page, name).getByTestId(
      KEY_MANAGEMENT_TEST_IDS.managedSiteStatusBadge,
    )
  await expect(badge("Imported")).toContainText("Added")
  await expect(badge("New key")).toContainText("Not added")
  expect(reads).toEqual(["/api/token/1", "/api/token/1/key"])
  await search.fill("FragmentOne")
  await expect(badge("Imported")).toBeVisible()
  await expect(badge("New key")).toHaveCount(0)
  await search.fill("FragmentTwo")
  await page.getByRole("button", { name: "Search all keys" }).click()
  await expect(badge("New key")).toBeVisible()
  imported = 2
  await page
    .getByRole("button", { name: "Refresh Managed-Site Channel Status" })
    .click()
  await expect(badge("New key")).toContainText("Added")
  await getAccountKeyResourceRow(page, "New key")
    .getByTestId("managed-site-status-details")
    .click()
  const cachedNotice = page.getByText("Compared with a cached source key.", {
    exact: false,
  })
  await expect(cachedNotice).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: cachedNotice,
    id: "managed-cached-source",
  })
  await page.keyboard.press("Escape")
  await captureVisualViews({
    page,
    extensionDir,
    ready: badge("New key"),
    id: "managed-shared-result",
  })
  const initialReads = [
    "/api/token/1",
    "/api/token/1/key",
    "/api/token/2",
    "/api/token/2/key",
  ]
  expect(reads).toEqual(initialReads)

  const refresh = page.getByRole("button", {
    name: "Refresh Key List",
    exact: true,
  })
  await search.clear()
  second.name = "Renamed key"
  await refresh.click()
  await expect(badge(second.name)).toContainText("Added")
  await search.fill("FragmentTwo")
  await expect(badge(second.name)).toBeVisible()
  await expect(badge("Imported")).toHaveCount(0)
  expect(reads).toEqual(initialReads)

  await search.clear()
  second.name = "Rotated key"
  second.key = "Delta******9012"
  keys[1] = "sk-DeltaReplacement9012"
  await refresh.click()
  await expect(badge(second.name)).toContainText("Not added")
  await search.fill("FragmentTwo")
  await expect(badge(second.name)).toHaveCount(0)
  await search.fill("Replacement")
  await page.getByRole("button", { name: "Search all keys" }).click()
  await expect(badge(second.name)).toBeVisible()
  await search.fill("FragmentTwo")
  await expect(badge(second.name)).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: "Search all keys" }),
  ).toHaveCount(0)
  expect(reads).toEqual([...initialReads, "/api/token/2", "/api/token/2/key"])
})
