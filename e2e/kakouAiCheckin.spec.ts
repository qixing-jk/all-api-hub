import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_STATUS_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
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

const methodId = AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn
const dayMs = 24 * 60 * 60 * 1000

for (const scenario of [
  "claim",
  "claim-top",
  "assist-off",
  "mismatch",
  "switched",
  "account-off",
  "global-off",
  "identity-account-off",
  "identity-global-off",
  "device",
  "unconfirmed",
] as const) {
  test(`Kakou AI daily web check-in: ${scenario}`, async ({
    page,
    context,
    extensionDir,
    extensionId,
  }) => {
    const origin =
      scenario === "claim-top" ? "https://kakouai.top" : "https://kakouai.com"
    const confirmedClaim = scenario === "claim" || scenario === "claim-top"
    const worker = await getServiceWorker(context)
    const account = createStoredAccount({
      id: "kakou-fixture",
      site_url: origin,
      site_name: "Kakou AI fixture",
      site_type: SITE_TYPES.SUB2API,
      checkIn: {
        automaticExecutionEnabled: true,
        selection: { mode: CHECK_IN_SELECTION_MODES.Automatic },
        methodKnowledge: { methods: {} },
      },
    })
    const calls: string[] = []
    let checked = false
    const revokeDuringLoad =
      scenario === "account-off" || scenario === "global-off"
    const delayed = scenario === "switched" || revokeDuringLoad
    let switched = false
    const revokeDuringIdentity =
      scenario === "identity-account-off" || scenario === "identity-global-off"
    async function revokeAssistance() {
      if (scenario === "global-off" || scenario === "identity-global-off")
        return setAssistance(false)
      const [saved] = await readStoredAccounts(worker)
      if (!saved) throw new Error("Missing account being edited")
      saved.checkIn.continueWhenVerificationRequired = false
      await seedStoredAccounts(worker, [saved])
    }
    await stubLlmMetadataIndex(context)
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      const ok = (data: unknown) =>
        route.fulfill({ json: { code: 0, message: "success", data } })
      if (url.pathname === "/api/v1/client/checkin/reward") {
        calls.push("status")
        expect(request.method()).toBe("GET")
        expect(url.searchParams.get("versionId")).toBe("web")
        expect(request.headers().authorization).toBe("Bearer e2e-token")
        return ok({
          versionId: "web",
          amount: 0.15,
          default_amount: 0.3,
          configured: true,
          checked_in_today: checked,
          device_claimed_today: checked || scenario === "device",
        })
      }
      if (url.pathname === "/welfare") {
        calls.push("page")
        expect(url.searchParams.get("tab")).toBe("checkin")
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><script>localStorage.setItem('auth_token','fixture-page')</script>
      <button ${delayed ? "disabled" : ""} data-testid="welfare-checkin-submit" onclick="fetch('/api/v1/client/checkin',{method:'POST',body:'{}'})">Check in</button>`,
        })
      }
      if (url.pathname === "/api/v1/auth/me") {
        const native = request.headers().authorization === "Bearer fixture-page"
        if (native) {
          calls.push("identity")
          if (
            revokeDuringIdentity &&
            calls.filter((c) => c === "identity").length === 2
          )
            await revokeAssistance()
        }
        return ok({
          id:
            native && (scenario === "mismatch" || switched)
              ? 99999
              : Number(account.account_info.id),
          username: "fixture",
          balance: 1,
        })
      }
      if (url.pathname === "/api/v1/client/checkin") {
        calls.push("claim")
        expect(request.frame().url()).toBe(origin + "/welfare?tab=checkin")
        checked = scenario !== "unconfirmed"
        return ok({ amount: 0.15 })
      }
      return route.fulfill({ status: 404, body: "404 page not found" })
    })
    const setAssistance = (enabled: boolean) =>
      seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: {
          ...DEFAULT_PREFERENCES.autoCheckin!,
          globalEnabled: false,
          pretriggerDailyOnUiOpen: false,
          continueWhenVerificationRequired: enabled,
        },
      })
    await setAssistance(scenario !== "assist-off")
    await seedStoredAccounts(worker, [account])
    installExtensionPageGuards(page, {
      ignoreConsoleError: (m) =>
        m.location().url.startsWith(origin) && /status of 404/.test(m.text()),
    })
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 900 })
    const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
    await page.goto(options + "#account")
    await waitForExtensionRoot(page)
    const row = page.getByTestId(getAccountManagementListItemTestId(account.id))
    const dialog = page.getByRole("dialog")
    async function edit() {
      await row.hover()
      await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
      await expect(dialog).toBeVisible()
    }
    await edit()
    const detect = dialog.getByRole("button", {
      name: "Detect method",
      exact: true,
    })
    await detect.click()
    await expect(detect).toBeEnabled({ timeout: 20000 })
    const method = dialog.locator("#account-check-in-method")
    await expect(method).toContainText(
      "Automatic selection: Kakou AI daily check-in",
    )
    await expect(
      dialog.getByText(/The desktop app may offer more/),
    ).toBeVisible()
    await expect(dialog.getByText(/This site requires a CAPTCHA/)).toHaveCount(
      0,
    )
    const notice = dialog.locator("#check-in-method-status")
    if (scenario === "device") {
      await expect(notice).toContainText("This device has already claimed")
      await expect(
        dialog.getByText(/This device has already claimed/),
      ).toHaveCount(1)
      await expect(
        dialog.getByText(/paused by the site|site has not enabled/i),
      ).toHaveCount(0)
      await notice.scrollIntoViewIfNeeded()
      await expect(notice).toBeInViewport()
    }
    if (confirmedClaim || scenario === "device")
      await captureVisualViews({
        page,
        ready: detect,
        captureTarget: dialog,
        id: "kakou-detection-" + scenario,
        extensionDir,
      })
    expect(calls).toEqual(["status"])
    await dialog
      .getByRole("button", { name: "Save Changes", exact: true })
      .click()
    await expect(dialog).toBeHidden()
    await expect
      .poll(
        async () => (await readStoredAccounts(worker))[0]?.checkIn.selection,
      )
      .toEqual({ mode: "automatic", methodId: "kakouai:daily-checkin" })
    if (scenario === "device") {
      const indicator = row.getByTestId(
        ACCOUNT_MANAGEMENT_TEST_IDS.siteCheckInStatusButton,
      )
      await expect(indicator).toHaveAccessibleName(
        /This device has already claimed/,
      )
      await indicator.focus()
      await indicator.hover()
      await expect(
        page.getByRole("tooltip").filter({ hasText: /^Edit$/ }),
      ).toBeHidden()
      await expect(
        page
          .getByRole("tooltip")
          .filter({ hasText: "This device has already claimed" }),
      ).toBeVisible()
      await captureVisualViews({
        page,
        ready: indicator,
        preserveHover: true,
        id: "kakou-indicator",
        extensionDir,
      })
    }
    await edit()
    await expect(method).toContainText("Kakou AI daily check-in")
    if (scenario === "device") {
      await expect(notice).toContainText("This device has already claimed")
      const [saved] = await readStoredAccounts(worker)
      const status = saved?.checkIn.methodKnowledge.methods[methodId]?.status
      if (
        !saved ||
        status?.outcome !== CHECK_IN_METHOD_STATUS_OUTCOMES.Known ||
        !("observedAt" in status.evidence)
      )
        throw new Error("Missing saved observation")
      status.evidence.observedAt -= dayMs
      await seedStoredAccounts(worker, [saved])
      await page.reload()
      await waitForExtensionRoot(page)
      const outdated = row.getByRole("button", {
        name: /Check-in status needs updating/,
      })
      await outdated.hover()
      await expect(
        page
          .getByRole("tooltip")
          .filter({ hasText: "Check-in status needs updating" }),
      ).toBeVisible()
      await captureVisualViews({
        page,
        ready: outdated,
        preserveHover: true,
        id: "kakou-outdated",
        extensionDir,
      })
      await edit()
      await expect(method).toContainText("Kakou AI daily check-in")
      await expect(
        dialog.getByText(/This device has already claimed/),
      ).toHaveCount(0)
      await captureVisualViews({
        page,
        ready: method,
        captureTarget: dialog,
        id: "kakou-expired-editor",
        extensionDir,
      })
    }
    await page.goto(options + "?run#" + MENU_ITEM_IDS.AUTO_CHECKIN)
    await waitForExtensionRoot(page)
    const run = page.getByRole("button", { name: "Run now", exact: true })
    const result = async () =>
      (
        await getPlasmoStorageJsonValue<AutoCheckinStatus>(
          worker,
          AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
        )
      )?.perAccount?.[account.id]
    await run.click()
    if (delayed) {
      await expect
        .poll(() => calls.includes("identity"), { timeout: 15000 })
        .toBe(true)
      const nativePage = context
        .pages()
        .find((tab) => tab.url().startsWith(origin + "/welfare"))
      if (!nativePage) throw new Error("Missing welfare page")
      if (scenario === "switched") switched = true
      else await revokeAssistance()
      await nativePage
        .getByTestId("welfare-checkin-submit")
        .evaluate((button: HTMLButtonElement) => {
          button.disabled = false
        })
    }
    await expect
      .poll(async () => (await result())?.status, { timeout: 25000 })
      .toBe(
        confirmedClaim
          ? "success"
          : scenario === "device"
            ? "skipped"
            : "failed",
      )
    const resultRow = page
      .getByRole("row")
      .filter({ hasText: account.site_name })
    await expect(resultRow).toBeVisible()
    if (scenario === "device") {
      await expect(resultRow).toContainText("This device has already claimed")
      expect(await result()).toMatchObject({
        reasonCode: "device_claimed_today",
        messageKey: "autoCheckin:skipReasons.device_claimed_today",
      })
      expect((await result())?.rawMessage).toBeUndefined()
      expect(calls.filter((c) => c === "status").length).toBeGreaterThan(1)
    }
    if (scenario === "assist-off" || revokeDuringIdentity || revokeDuringLoad)
      await expect(resultRow).toContainText("Wait for me to verify")
    if (scenario === "unconfirmed")
      await expect(resultRow).toContainText("not confirmed")
    if (scenario === "mismatch" || scenario === "switched")
      await expect(resultRow).toContainText("different account")
    if (confirmedClaim) {
      await expect(resultRow).toContainText("Checked in")
      expect((await result())?.awards).toBeUndefined()
    }
    await page.setViewportSize({ width: 1600, height: 1100 })
    await captureVisualViews({
      page,
      ready: resultRow,
      id: "kakou-result-" + scenario,
      extensionDir,
    })
    if (scenario === "device" || scenario === "assist-off") {
      // Reopen the same persisted result in a different UI language.
      const translations =
        scenario === "device"
          ? {
              "zh-CN": "这台设备今天已领取奖励",
              ru: "На этом устройстве",
            }
          : {
              "zh-TW": "等我完成驗證",
              de: "Auf mich warten",
              ja: "認証の完了を待つ",
              "es-419": "Esperar mi verificación",
              "pt-BR": "Aguardar minha verificação",
              vi: "Chờ tôi xác minh",
            }
      for (const [locale, expected] of Object.entries(translations)) {
        await forceExtensionLanguage(page, locale)
        const wide = ["ja", "es-419", "pt-BR", "vi"].includes(locale)
        await page.setViewportSize(
          wide ? { width: 1600, height: 1000 } : { width: 1280, height: 800 },
        )
        await page.reload()
        await waitForExtensionRoot(page)
        const message = resultRow.getByText(expected)
        await expect(message).toBeVisible()
        await expect(message).toContainText(expected)
        await captureVisualViews({
          page,
          ready: message,
          id: "kakou-" + scenario + "-" + locale,
          extensionDir,
        })
        if (locale === "ru")
          await captureVisualViews({
            page,
            ready: message,
            id: "kakou-device-ru",
            extensionDir,
            views: [{ id: "dark", width: 1600, height: 1000, theme: "dark" }],
          })
        if (locale === "zh-CN" || locale === "de") {
          await page.setViewportSize({ width: 390, height: 844 })
          await message.evaluate((el) =>
            el.scrollIntoView({ block: "center", inline: "end" }),
          )
          await captureVisualViews({
            page,
            ready: message,
            id: "kakou-narrow-" + locale,
            extensionDir,
          })
        }
      }
    }
    if (confirmedClaim) {
      expect(calls.filter((c) => c === "identity")).toHaveLength(2)
      expect(calls.indexOf("identity")).toBeLessThan(calls.indexOf("claim"))
      expect(calls.at(-1)).toBe("status")
      await run.click()
      await expect.poll(async () => (await result())?.status).toBe("skipped")
      await expect(resultRow).toContainText("Already checked today")
      await captureVisualViews({
        page,
        ready: resultRow,
        id: scenario === "claim-top" ? "kakou-repeat-top" : "kakou-repeat",
        extensionDir,
      })
    } else if (scenario === "mismatch" || delayed || revokeDuringIdentity) {
      expect(calls.filter((c) => c === "identity")).toHaveLength(
        scenario === "switched" || revokeDuringIdentity ? 2 : 1,
      )
    } else if (scenario !== "unconfirmed") expect(calls).not.toContain("page")
    expect(calls.filter((c) => c === "claim")).toHaveLength(
      confirmedClaim || scenario === "unconfirmed" ? 1 : 0,
    )
  })
}
