import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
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
import { closeSelectAndWaitForFocus } from "~~/e2e/utils/selectFocus"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

test.use({
  isolatedProfile: true,
  contextOptions: { proxy: { server: "http://127.0.0.1:1" } },
})
const origin = "https://infistar.cc"
const generic = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn
const method = AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn
const PREVIOUS_MONTH_AGE_MS = 32 * 86_400_000
const available = {
  eligible: true,
  checked_today: false,
  reward_blocked: false,
  budget_used_up: false,
}
const states = {
  unpaid: { ...available, eligible: false },
  manual: available,
  checked: { ...available, checked_today: true },
  blocked: { ...available, reward_blocked: true },
  exhausted: { ...available, budget_used_up: true },
  unknown: { eligible: true },
  retry: available,
  retryList: available,
  override: available,
  retained: available,
  switch: available,
  revert: available,
}

const notice = {
  unpaid: "requires a qualifying payment",
  manual: "Daily check-in is available.",
  checked: "The last check found a completed daily check-in.",
  blocked: "This account cannot claim this reward.",
  exhausted: "The monthly rewards pool is empty.",
}
const description =
  "The extension reads the Rewards Center status and claims an eligible daily reward automatically."
for (const state of Object.keys(states) as (keyof typeof states)[]) {
  test(
    "Infistar " + state,
    async ({ page, context, extensionId, extensionDir }) => {
      const reverting = state === "revert"
      const retained = state === "retained" || reverting
      let rewards = states[state]
      const switching = state === "switch"
      const override = state === "override"
      const retry = state === "retry" || state === "retryList"
      const id = "rewards"
      const calls: string[] = []
      await stubLlmMetadataIndex(context)
      await stubNewApiSiteRoutes(context, {
        baseUrl: origin,
        systemName: "Infistar",
      })
      await context.route(origin + "/**", async (route) => {
        const request = route.request()
        const url = new URL(request.url())
        calls.push(request.method() + " " + url.pathname + url.search)
        if (request.method() !== "GET") return route.abort()
        if (url.pathname === "/api/status")
          return route.fulfill({
            json: {
              success: true,
              message: "",
              data: { system_name: "Infistar", checkin_enabled: false },
            },
          })
        if (
          url.pathname === "/api/user/checkin" ||
          url.pathname === "/api/user/xingya-checkin"
        )
          return route.fulfill({
            json: { success: false, message: "Check-in disabled" },
          })
        if (url.pathname === "/api/user/rewards")
          return route.fulfill({
            json: { success: true, message: "", data: rewards },
          })
        if (url.pathname.startsWith("/console/"))
          return route.fulfill({
            contentType: "text/html",
            body: "<main>Offline navigation fixture</main>",
          })
        return route.fallback()
      })
      const worker = await getServiceWorker(context)
      await seedUserPreferences(worker, {
        refreshOnOpen: false,
        autoCheckin: {
          globalEnabled: state === "manual",
          pretriggerDailyOnUiOpen: false,
        },
      })
      // Include a previously detected, disabled New API method as well as
      // older selections with no persisted discovery evidence.
      const evidence = { source: "probe", observedAt: Date.now() } as const
      await seedStoredAccounts(worker, [
        createStoredAccount({
          id,
          site_url: origin,
          site_name: "Infistar",
          site_type: SITE_TYPES.NEW_API,
          checkIn: {
            automaticExecutionEnabled: state !== "blocked",
            ...(override && { nativePagePath: "/console/personal" }),
            selection: {
              mode:
                state === "retained" || switching
                  ? CHECK_IN_SELECTION_MODES.Manual
                  : CHECK_IN_SELECTION_MODES.Automatic,
              methodId: generic,
            },
            methodKnowledge: {
              methods:
                switching || reverting
                  ? {
                      [generic]: {
                        detection: { outcome: "matched", evidence },
                        status: {
                          outcome: "known",
                          availability: "disabled",
                          evidence,
                        },
                      },
                    }
                  : {},
            },
          },
        }),
      ])
      await forceExtensionLanguage(page, "en")
      await page.emulateMedia({ reducedMotion: "reduce" })
      await page.setViewportSize({ width: 1280, height: 900 })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/" +
          OPTIONS_PAGE_PATH +
          "#account",
      )
      await waitForExtensionRoot(page)
      const row = page.getByTestId(getAccountManagementListItemTestId(id))
      const dialog = page.getByRole("dialog")
      const open = async () => {
        await row.hover()
        await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
        await expect(dialog).toBeVisible()
      }
      const save = async () => {
        await dialog
          .getByRole("button", { name: "Save Changes", exact: true })
          .click()
        await expect(dialog).toBeHidden()
      }
      const selection = dialog.locator("#account-check-in-method")
      const snap = (name: string) =>
        captureVisualViews({
          page,
          extensionDir,
          ready: name.endsWith("row") ? row : selection,
          id: `infistar-${state}-${name}`,
          preserveHover: name.endsWith("row"),
        })
      await open()
      const detect = dialog.getByRole("button", {
        name: "Detect method",
        exact: true,
      })
      await detect.click()
      await expect
        .poll(() => calls.some((c) => c.includes("user/checkin")))
        .toBeTruthy()
      await expect(detect).toBeEnabled()
      await selection.evaluate((e) => e.scrollIntoView({ block: "center" }))
      if (switching) {
        await expect(selection).toHaveAttribute("title", "Daily check-in")
        await selection.click()
        await page
          .getByRole("option", { name: "Infistar daily check-in", exact: true })
          .click()
        await expect(selection).toHaveAttribute(
          "title",
          "Infistar daily check-in",
        )
      }
      if (reverting) {
        await expect(dialog).toContainText(description)
        await selection.click()
        await page
          .getByRole("option", { name: "Daily check-in", exact: true })
          .click()
        await expect(dialog).not.toContainText(description)
        await expect(dialog).not.toContainText("Automatic selection updated")
      }
      const message =
        switching || override || retry || state === "manual"
          ? description
          : retained
            ? "this site has not enabled check-in"
            : state in notice
              ? notice[state as keyof typeof notice]
              : undefined
      expect(calls.filter((c) => c === "GET /api/user/rewards")).toHaveLength(1)
      if (state === "unknown") {
        await expect(dialog).toContainText(
          "The check-in method could not be confirmed.",
        )
        await expect(dialog).not.toContainText(description)
        expect(calls.every((c) => c.startsWith("GET "))).toBeTruthy()
        await snap("detect")
        return
      }
      if (!message) throw new Error("Missing expected notice for " + state)
      await expect(dialog).toContainText(message, { ignoreCase: true })
      if (!retained) {
        await expect(selection).toContainText("Infistar")
        await expect(dialog).toContainText(
          "claims an eligible daily reward automatically",
        )
        await expect(dialog).toContainText(
          "It does not affect the Rewards Center",
        )
        if (state === "checked") {
          await expect(
            dialog.locator("#check-in-method-status"),
          ).toHaveAttribute("data-tone", "success")
        }
      }
      if (switching)
        await expect(dialog).not.toContainText(
          /this site has not enabled check-in/i,
        )
      await snap("detect")
      await save()
      const read = async () => (await readStoredAccounts(worker))[0]!.checkIn
      const saved = await read()
      expect(saved.automaticExecutionEnabled).toBe(state !== "blocked")
      expect(saved.selection).toEqual({
        mode: retained || switching ? "manual" : "automatic",
        methodId: retained ? generic : method,
      })
      await open()
      await selection.evaluate((e) => e.scrollIntoView({ block: "center" }))
      if (!retained) {
        await expect(dialog).toContainText(message)
        const status = saved.methodKnowledge.methods[method]?.status
        if (status?.outcome !== "known") throw new Error("Missing saved status")
        expect(status.availability).toBe(
          state === "manual" || switching || override || retry
            ? "enabled"
            : "disabled",
        )
        expect(status.today).toBe(
          state === "checked"
            ? "checked"
            : state === "unpaid"
              ? undefined
              : "not_checked",
        )
      }
      await expect(selection).toContainText(
        retained ? "Daily check-in" : "Infistar",
      )
      await snap("reopen")
      if (retry) {
        rewards = states.unknown
        await detect.click()
        await expect(dialog).toContainText(
          "The check-in method could not be confirmed.",
        )
        await snap("unconfirmed")
        await expect(dialog.locator('[data-tone="warning"]')).toHaveCount(1)
        await expect(dialog).not.toContainText(description)
        await save()
        expect((await read()).selection).toEqual(saved.selection)
        const failed = row.getByRole("button", {
          name: /Could not update check-in status/,
        })
        await failed.focus()
        await failed.hover()
        await expect(
          page.getByRole("tooltip").filter({ hasText: "Click to retry" }),
        ).toBeVisible()
        await snap("failed-row")
        await open()
        await expect(dialog).not.toContainText(description)
        await selection.evaluate((el) => el.scrollIntoView({ block: "center" }))
        await snap("failed-reopen")
        rewards = available
        if (state === "retryList") {
          await page.keyboard.press("Escape")
          await expect(dialog).toBeHidden()
          const before = calls.length
          await failed.click()
          await expect(
            row.getByRole("button", {
              name: /Not checked in today, click to go/,
            }),
          ).toBeVisible()
          expect(calls.slice(before)).toContain("GET /api/user/rewards")
          expect((await read()).selection).toEqual(saved.selection)
          await open()
          await selection.evaluate((el) =>
            el.scrollIntoView({ block: "center" }),
          )
        } else {
          await detect.click()
        }
        await expect(dialog).toContainText(description)
        await snap("recovered")
        await expect(dialog).not.toContainText(/unconfirmed/i)
        expect(calls.filter((c) => !c.startsWith("GET "))).toEqual([])
        return
      }
      if (override) {
        expect(saved.nativePagePath).toBe("/console/personal")
        await expect(dialog).toContainText("by default")
        const path = dialog.locator("#account-check-in-page-path")
        await expect(path).toHaveValue("/console/personal")
        await path.evaluate((el) => el.scrollIntoView({ block: "center" }))
        await snap("path")
      }
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
      const claimableCurrent = state === "manual" || switching || override
      const button = row.getByRole("button", {
        name: retained
          ? /site has check-in disabled/i
          : state === "checked"
            ? /checked in today/i
            : claimableCurrent
              ? /Not checked in today, click to go/
              : message,
      })
      await button.focus()
      await button.hover()
      const hint = page
        .getByRole("tooltip")
        .filter({ hasText: (await button.getAttribute("aria-label")) ?? "" })
      await expect(hint).toBeVisible()
      if (!retained) {
        if (!claimableCurrent && state !== "checked")
          await expect(hint).toContainText("Click to open the check-in page")
      }
      if (override) await expect(hint).toContainText("custom check-in page")
      if (state === "unpaid") {
        const bounds = await hint.boundingBox()
        expect(bounds!.x).toBeGreaterThanOrEqual(0)
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(1280)
      }
      await snap("row")
      if (state === "manual" || state === "unpaid") {
        await page.getByTestId("account-filter-check-in").click()
        const listbox = page.getByRole("listbox")
        await expect(listbox).toBeVisible()
        await captureVisualViews({
          page,
          extensionDir,
          ready: listbox,
          id: `infistar-${state}-filter`,
        })
        const option = page.getByRole("option", {
          name: state === "manual" ? /Not checked in/ : /Reward unavailable/,
        })
        await expect(option).toHaveAttribute("data-count", "1")
        await option.click()
        await expect(row).toBeVisible()
        await page.getByTestId("account-filter-check-in").click()
        await page.getByRole("option", { name: /All check-in states/ }).click()
      }
      // Observe the requested tab without making a real visit to the provider.
      await context.setOffline(true)
      await button.click()

      const destination =
        origin +
        (retained || override
          ? "/console/personal"
          : "/console/rewards#rw-checkin")
      await expect
        .poll(
          () =>
            worker.evaluate(async () =>
              (await chrome.tabs.query({})).map((t) => t.pendingUrl || t.url),
            ),
          { timeout: 30000 },
        )
        .toContain(destination)
      await worker.evaluate(async (url) => {
        const tab = (await chrome.tabs.query({})).find(
          (t) => (t.pendingUrl || t.url) === url,
        )
        if (tab?.id !== undefined) await chrome.tabs.remove(tab.id)
      }, destination)
      await context.setOffline(false)
      if (state === "exhausted") {
        const [account] = await readStoredAccounts(worker)
        const status = account?.checkIn.methodKnowledge.methods[method]?.status
        if (
          !account ||
          status?.outcome !== "known" ||
          !("observedAt" in status.evidence)
        )
          throw new Error("Missing observation")
        status.evidence.observedAt -= PREVIOUS_MONTH_AGE_MS
        await seedStoredAccounts(worker, [account])
        await page.reload()
        await waitForExtensionRoot(page)
        const outdated = row.getByRole("button", {
          name: /Check-in status needs updating|monthly rewards pool/,
        })
        await outdated.focus()
        await outdated.hover()
        await expect(
          page.getByRole("tooltip").filter({
            hasText: /Check-in status needs updating|monthly rewards pool/,
          }),
        ).toBeVisible()
        await snap("expired-row")
        await open()
        await selection.evaluate((el) => el.scrollIntoView({ block: "center" }))
        await snap("expired")
        await expect(dialog).toContainText("The previous status has expired.")
        await expect(dialog).not.toContainText(notice.exhausted)
        await page.keyboard.press("Escape")
        await expect(outdated).toHaveAccessibleName(/Click to refresh/)
      }
      if (state === "manual") {
        // Model a later site response, without simulating a successful grant.
        rewards = states.checked
        const before = calls.length
        await open()
        await detect.click()
        await expect(dialog).toContainText(notice.checked)
        await expect(dialog).not.toContainText(notice.manual)
        expect(calls.slice(before)).toContain("GET /api/user/rewards")
        await selection.evaluate((e) => e.scrollIntoView({ block: "center" }))
        await expect(dialog.locator("#check-in-method-status")).toHaveAttribute(
          "data-tone",
          "success",
        )
        await snap("return")
        await save()
        await expect(
          row.getByRole("button", { name: /checked in today/i }),
        ).toBeVisible()
        expect(
          (await read()).methodKnowledge.methods[method]?.status,
        ).toMatchObject({ outcome: "known", today: "checked" })
      }
      expect(calls.filter((c) => !c.startsWith("GET "))).toEqual([])
      if (process.env.AAH_VISUAL_CAPTURE_DIR)
        console.log({ state, destination, calls, selection: saved.selection })
    },
  )
}

const claimableReward = {
  eligible: true,
  checked_today: false,
  reward_blocked: false,
  budget_used_up: false,
}

function createClaimableAccount(input: {
  id: string
  automaticExecutionEnabled?: boolean
  lastUnknownAttempt?: boolean
}) {
  const observedAt = Date.now()
  const evidence = { source: "probe", observedAt } as const
  return createStoredAccount({
    id: input.id,
    site_name: "Infistar " + input.id,
    site_url: origin,
    checkIn: {
      automaticExecutionEnabled: input.automaticExecutionEnabled !== false,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId: method },
      methodKnowledge: {
        methods: {
          [method]: {
            detection: {
              outcome: "matched",
              evidence,
              ...(input.lastUnknownAttempt && {
                lastUnknownAttempt: {
                  attemptedAt: observedAt,
                  reason: "timeout" as const,
                },
              }),
            },
            status: {
              outcome: "known",
              availability: "enabled",
              evidence,
              today: "not_checked",
              availabilityMessage: {
                messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
              },
            },
          },
        },
      },
    },
  })
}

function createRestrictedAccount(
  id: string,
  messageKey: (typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS)[keyof typeof CHECK_IN_AVAILABILITY_MESSAGE_KEYS],
) {
  const observedAt = Date.now()
  const evidence = { source: "probe", observedAt } as const
  return createStoredAccount({
    id,
    site_name: "Infistar " + id,
    site_url: origin,
    checkIn: {
      automaticExecutionEnabled: true,
      selection: { mode: CHECK_IN_SELECTION_MODES.Automatic, methodId: method },
      methodKnowledge: {
        methods: {
          [method]: {
            detection: { outcome: "matched", evidence },
            status: {
              outcome: "known",
              availability: "disabled",
              evidence,
              today: "not_checked",
              availabilityMessage: { messageKey },
            },
          },
        },
      },
    },
  })
}

test("Infistar run claims an available reward through the Rewards Center endpoint", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl: origin,
    systemName: "Infistar",
  })
  const requests: string[] = []
  let checked = false
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    requests.push(request.method() + " " + path)
    if (request.method() === "POST" && path === "/api/user/rewards/checkin") {
      checked = true
      return route.fulfill({
        json: {
          success: true,
          message: "签到成功",
          data: { amount: 0.1, streak: 1 },
        },
      })
    }
    if (request.method() === "GET" && path === "/api/user/rewards") {
      return route.fulfill({
        json: {
          success: true,
          message: "",
          data: { ...claimableReward, checked_today: checked },
        },
      })
    }
    return route.fallback()
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: true, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [createClaimableAccount({ id: "claim" })])
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#autoCheckin`,
  )
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: "Run now", exact: true }).click()
  const completed = page.getByText("Auto check-in completed.", { exact: true })
  await expect(completed).toBeVisible()
  await expect(completed).toBeHidden()
  const panel = page.getByRole("tabpanel")
  const row = panel.getByRole("row").filter({ hasText: "Infistar claim" })
  await expect(row).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: row,
    id: "infistar-claim-results",
  })
  const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
    worker,
    AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
  )
  expect(status?.summary).toMatchObject({
    executed: 1,
    successCount: 1,
    failedCount: 0,
    skippedCount: 0,
  })
  expect(status?.perAccount?.claim).toMatchObject({
    status: "success",
    methodId: method,
    rawMessage: "签到成功",
    awards: [
      {
        id: "reward",
        amount: { status: "known", value: "0.1" },
        asset: { kind: "currency", code: "CNY" },
      },
    ],
  })
  expect(
    requests.filter((entry) => entry === "POST /api/user/rewards/checkin"),
  ).toHaveLength(1)
  expect(requests.filter((entry) => entry.startsWith("POST "))).toEqual([
    "POST /api/user/rewards/checkin",
  ])
})

for (const [state, messageKey, data] of [
  [
    "paymentRequired",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
    { ...claimableReward, eligible: false },
  ],
  [
    "blocked",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
    { ...claimableReward, reward_blocked: true },
  ],
  [
    "exhausted",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
    { ...claimableReward, budget_used_up: true },
  ],
  [
    "checked",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked,
    { ...claimableReward, checked_today: true },
  ],
] as const) {
  test(`Infistar run skips ${state} without a claim request`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    await stubLlmMetadataIndex(context)
    await stubNewApiSiteRoutes(context, {
      baseUrl: origin,
      systemName: "Infistar",
    })
    const requests: string[] = []
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      requests.push(request.method() + " " + path)
      if (request.method() === "GET" && path === "/api/user/rewards") {
        return route.fulfill({ json: { success: true, message: "", data } })
      }
      if (request.method() !== "GET") {
        return route.fulfill({ status: 500, json: { success: false } })
      }
      return route.fallback()
    })
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: true, pretriggerDailyOnUiOpen: false },
    })
    await seedStoredAccounts(worker, [
      createRestrictedAccount("restricted", messageKey),
    ])
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#autoCheckin`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Run now", exact: true }).click()
    const completed = page.getByText("Auto check-in completed.", {
      exact: true,
    })
    await expect(completed).toBeVisible()
    await expect(completed).toBeHidden()
    const panel = page.getByRole("tabpanel")
    const row = panel
      .getByRole("row")
      .filter({ hasText: "Infistar restricted" })
    await expect(row).toBeVisible()
    await expect(row).toContainText(
      state === "paymentRequired" ? notice.unpaid : notice[state],
    )
    await captureVisualViews({
      page,
      extensionDir,
      ready: row,
      id: `infistar-restricted-${state}`,
    })
    const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
      worker,
      AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
    )
    expect(status?.summary).toMatchObject({
      executed: 0,
      skippedCount: 1,
      needsRetry: false,
    })
    expect(status?.perAccount?.restricted).toMatchObject({
      status: "skipped",
      reasonCode: "method_disabled",
      messageKey,
    })
    expect(requests.filter((entry) => entry.startsWith("POST "))).toEqual([])
  })
}

test("Infistar run re-reads after a failed check-in status and claims once it recovers", async ({
  context,
  page,
  extensionId,
  extensionDir,
}) => {
  await stubLlmMetadataIndex(context)
  await stubNewApiSiteRoutes(context, {
    baseUrl: origin,
    systemName: "Infistar",
  })
  const requests: string[] = []
  await context.route(origin + "/**", async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    requests.push(request.method() + " " + path)
    if (request.method() === "POST" && path === "/api/user/rewards/checkin") {
      return route.fulfill({
        json: {
          success: true,
          message: "",
          data: { amount: 0.1, streak: 1 },
        },
      })
    }
    if (request.method() === "GET" && path === "/api/user/rewards") {
      return route.fulfill({
        json: { success: true, message: "", data: claimableReward },
      })
    }
    return route.fallback()
  })
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: true, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    createClaimableAccount({ id: "recovered", lastUnknownAttempt: true }),
  ])
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 900 })
  const options = `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`
  await page.goto(options + "#account")
  await waitForExtensionRoot(page)
  await page
    .getByRole("button", { name: /Could not update check-in status/ })
    .click()
  await expect
    .poll(
      async () =>
        (await readStoredAccounts(worker))[0]?.checkIn.methodKnowledge.methods[
          method
        ]?.status,
    )
    .toMatchObject({ outcome: "known", availability: "enabled" })
  await page.goto(options + "#autoCheckin")
  await waitForExtensionRoot(page)
  await page.getByRole("button", { name: "Run now", exact: true }).click()
  const completed = page.getByText("Auto check-in completed.", { exact: true })
  await expect(completed).toBeVisible()
  await expect(completed).toBeHidden()
  const panel = page.getByRole("tabpanel")
  const row = panel.getByRole("row").filter({ hasText: "Infistar recovered" })
  await expect(row).toBeVisible()
  await captureVisualViews({
    page,
    extensionDir,
    ready: row,
    id: "infistar-recovered-claim",
  })
  const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
    worker,
    AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
  )
  expect(status?.summary).toMatchObject({
    executed: 1,
    successCount: 1,
    failedCount: 0,
  })
  expect(status?.perAccount?.recovered).toMatchObject({
    status: "success",
    methodId: method,
  })
  expect(
    requests.filter((entry) => entry === "POST /api/user/rewards/checkin"),
  ).toHaveLength(1)
})

test.describe("Infistar site day", () => {
  test.use({ timezoneId: "UTC" })
  const observedAt = Date.parse("2026-12-31T15:59:59Z")
  const evidence = { source: "probe", observedAt: observedAt - 60000 } as const
  const id = "pool"

  test.beforeEach(async ({ context, page }) => {
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: true, pretriggerDailyOnUiOpen: false },
    })
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id,
        site_name: "Infistar",
        site_url: origin,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: {
            mode: CHECK_IN_SELECTION_MODES.Manual,
            methodId: method,
          },
          methodKnowledge: {
            methods: {
              [method]: {
                detection: { outcome: "matched", evidence },
                status: {
                  outcome: "known",
                  availability: "disabled",
                  evidence,
                  today: "not_checked",
                  availabilityMessage: {
                    messageKey:
                      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
                  },
                },
              },
            },
          },
        },
      }),
    ])
    await forceExtensionLanguage(page, "en")
    await page.clock.setFixedTime(observedAt)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.setViewportSize({ width: 1280, height: 900 })
  })

  test("expires the open list and counts on focus at Beijing midnight", async ({
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
    )
    await waitForExtensionRoot(page)
    const row = page.getByTestId(getAccountManagementListItemTestId(id))
    const status = row.getByRole("button", {
      name: /monthly rewards pool|Check-in status needs updating/,
    })
    await expect(status).toHaveAccessibleName(/monthly rewards pool/)
    const filter = page.getByTestId("account-filter-check-in")
    const outdated = page.getByRole("option", { name: /Needs updating/ })
    await filter.click()
    await expect(
      page.getByRole("option", { name: /Reward unavailable/ }),
    ).toHaveAttribute("data-count", "1")
    await closeSelectAndWaitForFocus(filter, () =>
      page.keyboard.press("Escape"),
    )
    await page.clock.setFixedTime(observedAt + 1000)
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect.soft(status).toHaveAccessibleName(/Click to refresh/)
    await status.focus()
    await status.hover()
    await expect(
      page.getByRole("tooltip").filter({
        hasText: /Check-in status needs updating.*Click to refresh/,
      }),
    ).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: row,
      id: "infistar-midnight-row",
      preserveHover: true,
    })
    await filter.click()
    await expect(outdated).toBeVisible()
    await captureVisualViews({
      page,
      extensionDir,
      ready: page.getByRole("listbox"),
      id: "infistar-midnight-counts",
    })
    await expect(outdated).toHaveAttribute("data-count", "1")
    await expect(
      page.getByRole("option", { name: /Reward unavailable/ }),
    ).toHaveCount(0)
    await outdated.click()
    await expect(row).toBeVisible()
  })

  test("expires the open editor on resume before its timer fires", async ({
    page,
    extensionId,
    extensionDir,
  }) => {
    await page.clock.setFixedTime(evidence.observedAt)
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#account`,
    )
    await waitForExtensionRoot(page)
    const row = page.getByTestId(getAccountManagementListItemTestId(id))
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    const dialog = page.getByRole("dialog")
    const selection = dialog.locator("#account-check-in-method")
    await expect(dialog).toContainText(notice.exhausted)
    await selection.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.clock.setFixedTime(observedAt + 1000)
    await page.evaluate(() => window.dispatchEvent(new Event("focus")))
    await expect.soft(dialog).not.toContainText(notice.exhausted)
    await captureVisualViews({
      page,
      extensionDir,
      ready: selection,
      id: "infistar-midnight-editor",
    })
    await expect(dialog).toContainText("The previous status has expired.")
  })

  test("separates current readiness from historical eligibility after failure and reset", async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    const worker = await getServiceWorker(context)
    const [pool] = await readStoredAccounts(worker)
    const failed = structuredClone(pool!)
    failed.id = "failed"
    failed.site_name = "Infistar retry"
    const knowledge = failed.checkIn.methodKnowledge.methods[method]!
    knowledge.detection = {
      outcome: "matched",
      evidence,
      lastUnknownAttempt: { attemptedAt: observedAt, reason: "timeout" },
    }
    if (knowledge.status?.outcome !== "known")
      throw new Error("Missing pool status")
    knowledge.status.availabilityMessage = {
      messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
    }
    const accounts = [pool!, failed]
    await seedStoredAccounts(worker, accounts)
    const snapshots = accounts.map((account) => ({
      accountId: account.id,
      accountName: account.site_name,
      siteType: SITE_TYPES.NEW_API,
      detectionEnabled: true,
      autoCheckinEnabled: true,
      providerAvailable: false,
      skipReason: "method_disabled" as const,
      disabledMethodId: method,
      lastResult: {
        accountId: account.id,
        accountName: account.site_name,
        timestamp: observedAt,
        status: "skipped" as const,
        methodId: method,
        reasonCode: "method_disabled" as const,
        messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
      },
    }))
    await seedAutoCheckinStatus(worker, {
      lastRunAt: new Date(observedAt).toISOString(),
      perAccount: Object.fromEntries(
        snapshots.map((s) => [s.accountId, s.lastResult]),
      ),
      accountsSnapshot: snapshots,
    })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#autoCheckin`,
    )
    await waitForExtensionRoot(page)
    const history = page
      .getByRole("tabpanel")
      .filter({ hasText: notice.manual })
    await expect(history).toBeVisible()
    await page.getByRole("tab", { name: /Account readiness/ }).click()
    const panel = page.getByRole("tabpanel")
    await expect(panel).toContainText(notice.exhausted)
    const snap = (id: string) =>
      captureVisualViews({ page, extensionDir, ready: panel, id })
    await snap("infistar-readiness-failed")
    await expect.soft(panel).not.toContainText(notice.manual)
    await page.clock.setFixedTime(observedAt + 1000)
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    )
    await expect.soft(panel).not.toContainText(notice.exhausted)
    await snap("infistar-readiness-reset")
    await expect
      .soft(panel.getByText(/Reward eligibility is unconfirmed/))
      .toHaveCount(2)
    await expect(panel.getByText("Status check only")).toHaveCount(0)
    await expect(panel.getByText("Available", { exact: true })).toHaveCount(2)
    await page.getByRole("tab", { name: /Execution results/ }).click()
    await expect(history).toBeVisible()
    await snap("infistar-history")
  })
})
