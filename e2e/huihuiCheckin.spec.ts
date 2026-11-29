import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { DEFAULT_PREFERENCES } from "~/services/preferences/preferencesDefaults"
import type { AutoCheckinStatus } from "~/types/autoCheckin"
import { getDayKeyFromUnixSeconds } from "~/utils/core/dayKey"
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
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

// Controlled extension fixtures: the locked DTO and POST/reward binding come
// from the hosted console. An unlocked fresh grant is not live-verified.
for (const scenario of [
  "locked",
  "award",
  "already_checked",
  "lost_response",
  "invalid_status",
] as const) {
  test(`Huihui daily check-in: ${scenario}`, async ({
    context,
    extensionId,
    extensionDir,
    page,
  }) => {
    const worker = await getServiceWorker(context)
    let checked = scenario === "already_checked"
    let posts = 0
    let statusReads = 0
    const lockedMessage =
      "签到未解锁。累计邀请 5 位好友，或累计兑换额度满 5 元即可开启签到"
    await stubLlmMetadataIndex(context)
    await context.route("https://huihui.example/**", async (route) => {
      const request = route.request()
      const url = new URL(request.url())
      if (url.pathname === "/api/v1/user/checkin/status") {
        statusReads++
        expect(request.method()).toBe("GET")
        expect(request.headers().authorization).toBe("Bearer e2e-token")
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            code: 0,
            message: "success",
            data: {
              checked_in_today: checked,
              unlocked:
                scenario === "invalid_status" ? "false" : scenario !== "locked",
              invite_required: 5,
              redeem_required: 5,
              invite_count: 0,
              redeemed_amount: 0,
              timezone: "Asia/Shanghai",
              today: getDayKeyFromUnixSeconds(
                Date.now() / 1000,
                "Asia/Shanghai",
              ),
              reward_amount: 0.4,
              locked_message: lockedMessage,
            },
          }),
        })
      } else if (
        url.pathname === "/api/v1/user/checkin" &&
        request.method() === "POST"
      ) {
        posts++
        expect(request.headers().authorization).toBe("Bearer e2e-token")
        expect(request.postData()).toBeNull()
        checked = true
        if (scenario === "lost_response") await route.abort("failed")
        else
          await route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify({
              code: 0,
              message: "success",
              data: { reward_amount: 0.73 },
            }),
          })
      } else await route.fulfill({ status: 404, body: "404 page not found" })
    })
    const methodId = AUTO_CHECKIN_METHOD_IDS.HuihuiDailyCheckIn
    await seedStoredAccounts(worker, [
      createStoredAccount({
        id: "huihui-e2e",
        site_name: "Huihui fixture",
        site_url: "https://huihui.example",
        site_type: SITE_TYPES.SUB2API,
        checkIn: {
          automaticExecutionEnabled: true,
          selection: { mode: "automatic", methodId },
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
      }),
    ])
    await seedUserPreferences(worker, {
      autoCheckin: {
        ...DEFAULT_PREFERENCES.autoCheckin!,
        globalEnabled: false,
        pretriggerDailyOnUiOpen: false,
        notifyUiOnCompletion: true,
      },
    })
    installExtensionPageGuards(page)
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
    )
    await waitForExtensionRoot(page)
    await page.getByRole("button", { name: "Run now", exact: true }).click()
    const readResult = async () => {
      const raw = await getPlasmoStorageRawValue<unknown>(
        worker,
        "autoCheckin_status",
      )
      return (
        typeof raw === "string" ? (JSON.parse(raw) as AutoCheckinStatus) : null
      )?.perAccount?.["huihui-e2e"]
    }
    const expected =
      scenario === "locked" || scenario === "already_checked"
        ? "skipped"
        : scenario === "invalid_status"
          ? "failed"
          : "success"
    await expect
      .poll(async () => (await readResult())?.status, { timeout: 20000 })
      .toBe(expected)
    expect(posts).toBe(
      scenario === "award" || scenario === "lost_response" ? 1 : 0,
    )
    expect(statusReads).toBeGreaterThan(0)
    const row = page.getByRole("row").filter({ hasText: "Huihui fixture" })
    await expect(row).toBeVisible()
    if (scenario === "locked") {
      await expect(row).toContainText(lockedMessage)
      expect((await readResult())?.rawMessage).toBe(lockedMessage)
    }
    if (scenario === "award") {
      expect((await readResult())?.awards).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            amount: expect.objectContaining({ status: "known", value: "0.73" }),
            asset: expect.objectContaining({
              kind: "quota",
              displayLabel: "元额度",
            }),
          }),
        ]),
      )
      await expect(row).toContainText("0.73")
    }
    if (scenario === "lost_response") {
      expect(statusReads).toBeGreaterThan(1)
      expect((await readResult())?.awards ?? []).toHaveLength(0)
    }
    await captureVisualViews({
      page,
      ready: row,
      captureTarget: page.getByRole("table"),
      extensionDir,
      id: `huihui-${scenario}`,
      beforeCapture: async () => {
        await expect(
          page.getByRole("button", { name: "Close", exact: true }),
        ).toHaveCount(0, { timeout: 15000 })
      },
    })
  })
}
