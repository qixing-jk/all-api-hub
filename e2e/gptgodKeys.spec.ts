import type { BrowserContext, Locator, Page } from "@playwright/test"

import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "~/features/TokenProvisioning/testIds"
import type { GptGodApiKey } from "~/services/apiService/gptgod/type"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { getAccountKeyResourceRow } from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  forceExtensionLanguage,
  installExtensionPageGuards,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getServiceWorker,
  requestAndExpectOptionalPermissions,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { openNativeKeyEditor } from "~~/scripts/flows/native-key-editor.mjs"

const ORIGIN = "https://gptgod.online"
const ACCOUNT_ID = "gptgod-keys-fixture"
const USER_ID = 66348
const CREATED_SECRET = "sk-gptgod-fixture-created-once"
const EXISTING_KEY: GptGodApiKey = {
  id: 29735,
  title: "Metadata-only key",
  secret_hint: "sk-fixture...hint",
  state: "active",
  tokens: null,
  models: "",
  is_admin: 0,
  group_code: "default",
  create_time: "2026-10-28 20:25:29",
  ip_whitelist: "",
}

type Session = "authenticated" | "unauthenticated" | "mismatched"

const envelope = (data: unknown) => ({ code: 0, msg: "ok", data })

/** Synthetic console only: every GPT-GOD request is fulfilled locally. */
async function installKeyRoutes(context: BrowserContext) {
  let session: Session = "authenticated"
  let failInventory = false
  let failInventoryAfterCreate = false
  const inventory = [
    { ...EXISTING_KEY },
    { ...EXISTING_KEY, id: 29734, title: "Default group (auto)" },
  ]
  const mutations: { path: string; body: unknown }[] = []
  const unexpected: string[] = []
  const identityChecks: Session[] = []
  const inventoryFailures: string[] = []
  await context.route(`${ORIGIN}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (path === "/api/user/info") {
      identityChecks.push(session)
      await route.fulfill({
        json: envelope(
          session === "unauthenticated"
            ? { feature: {}, settings: {}, models: [] }
            : {
                uid: session === "mismatched" ? USER_ID + 1 : USER_ID,
                email: "gptgod-keys@example.invalid",
                tokens: 10_000,
                checkin: false,
              },
        ),
      })
      return
    }
    if (path === "/api/user/api/list") {
      if (failInventory) inventoryFailures.push(path)
      await route.fulfill({
        status: failInventory ? 503 : 200,
        json: failInventory
          ? { code: -1, msg: "Synthetic inventory outage" }
          : envelope({ rows: inventory, total: inventory.length }),
      })
      return
    }
    if (path === "/api/user/groups") {
      await route.fulfill({
        json: envelope([
          {
            code: "default",
            name: "Default",
            is_default: 1,
            model_count: 1,
            models: ["gpt-4o-mini"],
          },
          {
            code: "p1",
            name: "Priority",
            is_default: 0,
            model_count: 1,
            models: ["gpt-4o-mini"],
          },
        ]),
      })
      return
    }
    if (/^\/api\/user\/api\/(create|update|delete)$/.test(path)) {
      const body = request.postDataJSON()
      mutations.push({ path, body })
      if (path.endsWith("/create")) {
        inventory.push({
          ...EXISTING_KEY,
          ...body,
          id: 29736,
          secret_hint: "sk-gptgod...once",
        })
        failInventory = failInventoryAfterCreate
        await route.fulfill({
          // The console may omit the new resource id; refresh must not lose
          // this one-time credential while trying to discover its metadata.
          json: envelope({ secret: CREATED_SECRET }),
        })
      } else {
        await route.fulfill({ json: envelope(null) })
      }
      return
    }
    unexpected.push(`${request.method()} ${path}`)
    await route.fulfill({
      status: 404,
      json: { code: -2, msg: "Unexpected synthetic route" },
    })
  })
  return {
    mutations,
    unexpected,
    identityChecks,
    inventoryFailures,
    setSession: (value: Session) => {
      session = value
    },
    failInventoryAfterCreate: () => {
      failInventoryAfterCreate = true
    },
    restoreInventory: () => {
      failInventory = false
    },
  }
}

async function openKeyManagement(
  context: BrowserContext,
  page: Page,
  extensionId: string,
  { expectInventoryOutage = false } = {},
) {
  await stubLlmMetadataIndex(context)
  const site = await installKeyRoutes(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    tempWindowFallback: { enabled: false },
  })
  installExtensionPageGuards(page, {
    ignoreConsoleError: (message) =>
      expectInventoryOutage &&
      message.location().url === `${ORIGIN}/api/user/api/list` &&
      message.text().includes("status of 503 (Service Unavailable)"),
  })
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await requestAndExpectOptionalPermissions(page, ["cookies"])
  await context.addCookies([
    {
      name: "EGG_SESS",
      value: "fixture-only",
      url: ORIGIN,
      sameSite: "None",
      secure: true,
      httpOnly: true,
    },
  ])
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: ACCOUNT_ID,
      site_name: "GPT-GOD fixture",
      site_type: SITE_TYPES.GPTGOD,
      site_url: ORIGIN,
      authType: AuthTypeEnum.Cookie,
      account_info: {
        id: String(USER_ID),
        access_token: "",
        username: "gptgod-keys@example.invalid",
      },
    }),
  ])
  await page.goto(
    `chrome-extension://${extensionId}/options.html#keys?accountId=${ACCOUNT_ID}`,
  )
  await waitForExtensionRoot(page)
  await expect(getAccountKeyResourceRow(page, EXISTING_KEY.title)).toBeVisible()
  return site
}

async function expectMetadataOnly(row: Locator) {
  await expect(row).toContainText(
    "This site shows the full key only when it is created.",
  )
  await expect(
    row.getByRole("button", { name: "Show Key", exact: true }),
  ).toHaveCount(0)
  await expect(
    row.getByRole("button", { name: "Copy Key", exact: true }),
  ).toHaveCount(0)
  await expect(row.getByTestId(keys.verifyTokenApiButton)).toHaveCount(0)
  await expect(row.getByTestId(keys.exportMenuButton)).toHaveCount(0)
}

for (const { mode, title, expected } of [
  { mode: "create", title: "", expected: "Priority group (auto)" },
  {
    mode: "edit",
    title: "Default group (auto)",
    expected: "Priority group (auto)",
  },
  {
    mode: "edit custom key",
    title: EXISTING_KEY.title,
    expected: EXISTING_KEY.title,
  },
]) {
  test(`GPT-GOD follows group labels until a manual rename during ${mode}`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await openKeyManagement(context, page, extensionId)
    const editor = await openNativeKeyEditor(page, {
      trigger:
        mode === "create"
          ? page.getByTestId(keys.addTokenButton)
          : getAccountKeyResourceRow(page, title).getByRole("button", {
              name: "Edit key",
              exact: true,
            }),
      readyField: "Token Name",
    })
    const name = editor.getByRole("textbox", { name: "Token Name" })
    const group = editor.getByLabel(/^Group/)
    await group.click()
    await page.getByRole("option", { name: "Priority (p1)" }).click()
    await captureVisualViews({
      page,
      extensionDir,
      ready: editor,
      captureTarget: editor,
      id: `gptgod-${mode.replaceAll(" ", "-")}-group`,
    })
    await expect(name).toHaveValue(expected)
    await name.fill("Work key")
    await group.click()
    await page.getByRole("option", { name: "Default (default)" }).click()
    await expect(name).toHaveValue("Work key")
    await captureVisualViews({
      page,
      extensionDir,
      ready: editor,
      captureTarget: editor,
      id: `gptgod-${mode.replaceAll(" ", "-")}-manual`,
    })
  })
}

test("GPT-GOD keeps the create-only secret through an inventory outage and requires acknowledgement", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  // Reject the automatic copy at the browser boundary so the user still has
  // an unhandled one-time secret and closing must ask for acknowledgement.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async () => {
          throw new DOMException(
            "Synthetic clipboard refusal",
            "NotAllowedError",
          )
        },
      },
    })
  })
  const site = await openKeyManagement(context, page, extensionId, {
    expectInventoryOutage: true,
  })
  const existing = getAccountKeyResourceRow(page, EXISTING_KEY.title)
  await expectMetadataOnly(existing)
  await captureVisualViews({
    page,
    extensionDir,
    ready: existing,
    captureTarget: existing,
    id: "gptgod-metadata-only",
  })
  const editor = await openNativeKeyEditor(page, {
    trigger: page.getByTestId(keys.addTokenButton),
    readyField: "Token Name",
  })
  await editor
    .getByRole("textbox", { name: "Token Name" })
    .fill("Created fixture key")
  site.failInventoryAfterCreate()
  await editor.getByTestId(keys.nativeEditorSubmitButton).click()
  const secret = page.getByTestId(provisioning.oneTimeKeyInput)
  await expect(secret).toHaveValue(CREATED_SECRET)
  await expect(secret).toHaveAttribute("readonly", "")
  await expect.poll(() => site.inventoryFailures.length).toBeGreaterThan(0)
  expect(site.mutations).toEqual([
    {
      path: "/api/user/api/create",
      body: {
        title: "Created fixture key",
        is_admin: 0,
        group_code: "default",
      },
    },
  ])
  const captureTarget = page.getByRole("dialog").filter({ has: secret })
  await captureVisualViews({
    page,
    extensionDir,
    ready: captureTarget,
    captureTarget: captureTarget,
    id: "gptgod-one-time-secret",
  })
  await page.getByTestId(provisioning.oneTimeKeyCloseButton).click()
  await expect(
    page.getByTestId(provisioning.oneTimeKeyConfirmCloseButton),
  ).toBeVisible()
  await expect(secret).toHaveValue(CREATED_SECRET)
  site.restoreInventory()
  await page.getByTestId(provisioning.oneTimeKeyConfirmCloseButton).click()
  await expect(secret).toHaveCount(0)
  await page.reload()
  const created = getAccountKeyResourceRow(page, "Created fixture key")
  await expect(created).toBeVisible()
  await expectMetadataOnly(created)
  await expect(page.locator("body")).not.toContainText(CREATED_SECRET)
  expect(site.unexpected).toEqual([])
})

for (const session of ["unauthenticated", "mismatched"] as const) {
  for (const operation of ["create", "update", "delete"] as const) {
    test(`GPT-GOD blocks ${operation} when the console session becomes ${session}`, async ({
      context,
      page,
      extensionId,
      extensionDir,
    }) => {
      const site = await openKeyManagement(context, page, extensionId)
      const row = getAccountKeyResourceRow(page, EXISTING_KEY.title)
      let dialog: Locator
      let submit: Locator
      if (operation === "delete") {
        await row
          .getByRole("button", { name: "Delete key", exact: true })
          .click()
        submit = page.getByTestId(keys.nativeDeleteConfirmButton)
        dialog = page.getByRole("dialog").filter({ has: submit })
        await expect(submit).toBeEnabled()
      } else {
        dialog = await openNativeKeyEditor(page, {
          trigger:
            operation === "create"
              ? page.getByTestId(keys.addTokenButton)
              : row.getByRole("button", { name: "Edit key", exact: true }),
          readyField: "Token Name",
        })
        await dialog
          .getByRole("textbox", { name: "Token Name" })
          .fill("Blocked fixture change")
        submit = dialog.getByTestId(keys.nativeEditorSubmitButton)
      }
      site.setSession(session)
      await submit.click()
      await expect.poll(() => site.identityChecks).toContain(session)
      expect(site.mutations).toEqual([])
      await expect(dialog.getByRole("alert")).toContainText(
        /sign in|credentials/i,
      )
      await expect(submit).toBeEnabled()
      expect(site.identityChecks).toContain(session)
      expect(site.mutations).toEqual([])
      await expect(page.getByTestId(provisioning.oneTimeKeyInput)).toHaveCount(
        0,
      )
      await captureVisualViews({
        page,
        extensionDir,
        ready: dialog,
        captureTarget: dialog,
        id: `gptgod-${session}-${operation}`,
      })
      expect(site.unexpected).toEqual([])
    })
  }
}
