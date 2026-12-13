import { SITE_TYPES } from "~/constants/siteType"
import { getAccountManagementListItemTestId } from "~/features/AccountManagement/testIds"
import { subscriptionActivation } from "~/services/accounts/subscriptionActivation"
import { EVIDENCE_KINDS } from "~/services/amounts/financialConstants"
import { ACCOUNT_SUBSCRIPTION_STATUSES as statuses } from "~/types"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"

test("NanoGPT preserves independent XNO with zero USD after reload", async ({
  page,
  context,
  extensionId,
}, testInfo) => {
  await forceExtensionLanguage(page, "en")
  await stubLlmMetadataIndex(context)
  await page.emulateMedia({ reducedMotion: "reduce" })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, { themeMode: "light" })
  const subscriptions = [
    [statuses.Active, "Subscription active", true],
    [statuses.Grace, "Subscription grace period", undefined],
    [statuses.Inactive, "No active subscription", false],
    [statuses.Expired, "Subscription expired", undefined],
    [statuses.Unavailable, "Subscription status unavailable", undefined],
  ] as const
  await seedStoredAccounts(worker, [
    ...subscriptions.map(([status, , active]) =>
      createStoredAccount({
        id: `nano-${status}`,
        site_type: SITE_TYPES.NANOGPT,
        site_name: `NanoGPT ${status}`,
        site_url: "https://nano-gpt.com",
        account_info: {
          subscription: {
            status,
            remainingTokens: 123,
            ...subscriptionActivation(
              active,
              {
                adapter: SITE_TYPES.NANOGPT,
                operation: "subscription",
                contractVersion: "1",
                kind: EVIDENCE_KINDS.Reported,
              },
              Date.now(),
            ),
          },
        },
      }),
    ),
    createStoredAccount({
      id: "nano-balance",
      site_type: SITE_TYPES.NANOGPT,
      site_name: "NanoGPT",
      site_url: "https://nano-gpt.com",
      account_info: {
        quota: 0,
        nativeBalance: { unit: "USD_XNO", total: 0, nanoBalance: 26.71801147 },
      },
    }),
  ])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  const row = page.getByTestId(
    getAccountManagementListItemTestId("nano-balance"),
  )
  await expect(row).toContainText("+1")
  await expect(row).toContainText("$0.00")
  const stored = (await readStoredAccounts(worker)).find(
    ({ id }) => id === "nano-balance",
  )
  expect(stored?.account_info.balance?.positions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        asset: { kind: "crypto", id: "XNO" },
        amount: expect.objectContaining({ value: "26.71801147" }),
      }),
    ]),
  )
  await page.reload()
  await expect(row).toContainText("+1")
  await expect(
    row.getByRole("img", { name: "Last known value", exact: true }),
  ).toBeVisible()
  await row
    .getByRole("button", { name: "Balance details", exact: true })
    .click()
  const details = page.getByRole("region", {
    name: "Balance details",
    exact: true,
  })
  const xnoAmount = details.locator("dd").getByText(/^26\.71801147\s+XNO$/)
  await expect(xnoAmount).toHaveCount(1)
  await expect(xnoAmount).toBeVisible()
  await page.keyboard.press("Escape")
  for (const [status, label] of subscriptions) {
    const statusRow = page.getByTestId(
      getAccountManagementListItemTestId(`nano-${status}`),
    )
    await statusRow.getByRole("button", { name: "Balance details" }).click()
    await expect(statusRow).toContainText(label)
    if (status !== statuses.Active && status !== statuses.Grace)
      await expect(statusRow).not.toContainText("123")
    await page.keyboard.press("Escape")
  }
  for (const width of [1280, 380]) {
    await page.setViewportSize({ width, height: 900 })
    // Narrow rows can put the final account outside Virtuoso's mounted range.
    await expect
      .poll(async () => {
        await page.evaluate(() =>
          window.scrollTo({ top: document.documentElement.scrollHeight }),
        )
        return row.getByText("$0.00", { exact: true }).isVisible()
      })
      .toBe(true)
    await expect(row.getByText("$0.00", { exact: true })).toBeVisible()
    await page.screenshot({
      path: testInfo.outputPath(`balance-${width}.png`),
      animations: "disabled",
    })
  }
})
