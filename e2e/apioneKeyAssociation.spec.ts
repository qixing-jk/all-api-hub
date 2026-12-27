import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { TOKEN_PROVISIONING_TEST_IDS as provisioning } from "~/features/TokenProvisioning/testIds"
import {
  APIONE_BILLING_PATH,
  APIONE_ORIGIN,
} from "~/services/accountSiteDefinitions/identifiers"
import { AuthTypeEnum } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  getAccountKeyResourceRow,
  openKeyManagementForAccount,
} from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  installClipboardRecorder,
  readClipboardWrites,
} from "~~/e2e/utils/exportOutput"
import {
  getServiceWorker,
  holdExtensionTabNavigation,
} from "~~/e2e/utils/extensionState"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import { openNativeKeyEditor } from "~~/scripts/flows/native-key-editor.mjs"

test.use({
  isolatedProfile: true,
  contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
})

test("APIONE keeps a newly saved one-time key linked through a masked inventory refresh", async ({
  context,
  page,
  extensionDir,
  extensionId,
}) => {
  await holdExtensionTabNavigation(
    context,
    APIONE_ORIGIN + APIONE_BILLING_PATH + "?tab=topup",
  )
  const email = "alice@example.invalid"
  const account = createStoredAccount({
    site_name: "APIONE",
    site_type: SITE_TYPES.APIONE,
    site_url: APIONE_ORIGIN,
    authType: AuthTypeEnum.Cookie,
    account_info: { id: email, access_token: "" },
  })
  const key = {
    id: 17,
    name: "Personal key",
    prefix: "test_example...",
    last4: "abcd",
    enabled: true,
    pricingGroupId: 4,
    modelAccessMode: "all",
    allowedModels: [],
    inactiveExpirySeconds: 864000,
    createdAt: "2026-12-21T00:00:00Z",
  }
  let created = false
  await context.route(APIONE_ORIGIN + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    const send = (data: unknown) => route.fulfill({ json: { data } })
    if (path === APIONE_BILLING_PATH)
      return route.fulfill({
        contentType: "text/html",
        body: '<script>localStorage.setItem("apione.memberAccessToken","fixture")</script>',
      })
    if (path === "/maxx-api/auth/session")
      return send({ user: { email, id: 9 } })
    if (path === "/maxx-api/pricing-groups")
      return send({ items: [{ id: 4, name: "Standard" }], apiDefaultId: 4 })
    if (path === "/maxx-api/square/models") return send({ items: [] })
    if (path === "/maxx-api/api-keys") {
      if (request.method() === "POST") {
        created = true
        return send({ apiKey: key, secret: "test_example_hidden_abcd" })
      }
      return send({ items: created ? [key] : [] })
    }
    return route.fulfill({ status: 404 })
  })
  await stubLlmMetadataIndex(context)
  await seedStoredAccounts(await getServiceWorker(context), [account])
  await forceExtensionLanguage(page, "en")
  await installClipboardRecorder(page)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openKeyManagementForAccount({
    page,
    extensionId,
    accountId: account.id,
  })
  const editor = await openNativeKeyEditor(page, {
    trigger: page.getByTestId(keys.addTokenButton),
    readyField: "Token Name",
  })
  await editor.getByLabel("Token Name").fill(key.name)
  await editor.getByTestId(keys.nativeEditorSubmitButton).click()
  const save = page.getByTestId(provisioning.oneTimeKeySaveButton)
  await save.click()
  await expect(save).toBeDisabled()
  await page.getByTestId(provisioning.oneTimeKeyCloseButton).click()
  const row = getAccountKeyResourceRow(page, key.name)
  const link = row.getByTestId(keys.apiCredentialAssociationButton)
  const copy = row.getByRole("button", { name: "Copy Key", exact: true })
  await expect(copy).toBeVisible()
  await page.reload()
  await link.hover()
  const tooltip = page.getByRole("tooltip")
  await expect(tooltip).toBeVisible()
  await captureVisualViews({
    page,
    ready: row,
    extensionDir,
    id: "apione-saved",
    preserveHover: true,
  })
  await expect(tooltip).toHaveText("API credential")
  await copy.click()
  await expect
    .poll(() => readClipboardWrites(page))
    .toEqual(["test_example_hidden_abcd"])

  key.last4 = "wxyz"
  await page.reload()
  await expect(link).toHaveAccessibleName("Key differs")
  await expect(copy).toHaveCount(0)

  key.last4 = "abcd"
  // Matching edges alone must not give another resource access to the saved key.
  key.id = 18
  await page.reload()
  await expect(link).toBeVisible()
  await expect(copy).toHaveCount(0)

  key.id = 17
  await page.reload()
  await expect(copy).toBeVisible()
  await link.click()
  await page
    .getByRole("menuitem", { name: "View linked API credential" })
    .click()
  await expect(
    page.getByRole("heading", { name: "APIONE - Personal key" }),
  ).toBeVisible()
})
