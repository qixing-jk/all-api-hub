import { AUTO_CHECKIN_METHOD_IDS } from "~/constants/checkIn"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  hqbWidgetStatus,
  openStandaloneCheckin,
  stubStandaloneCheckin,
} from "~~/e2e/scenarios/standaloneCheckin"

test.use({ isolatedProfile: true })

// Synthetic replay of the public /checkin/widget.js and observed status shape.
test("Huaqiangbei detects the widget and submits only one daily claim", async ({
  context,
  extensionDir,
  extensionId,
  page,
}) => {
  const origin = "https://widget.example"
  let checked = false
  const calls = await stubStandaloneCheckin(context, origin, {
    status: () => hqbWidgetStatus(checked),
    claim: () => {
      expect(checked).toBe(false)
      checked = true
      return { amount: 3.5, balance: 20 }
    },
  })
  const { dialog, method, capture, saveAndReopen, verifyClaimAndRepeat } =
    await openStandaloneCheckin({
      context,
      extensionDir,
      extensionId,
      page,
      origin,
      id: "widget",
      name: "华强北AI",
      methodId: AUTO_CHECKIN_METHOD_IDS.HqbDailyCheckIn,
      prefix: "hqb",
    })
  const feedback = dialog.getByText("已检测到可用的签到方式。", { exact: true })
  await expect(feedback).toBeVisible()
  await expect(method).toContainText("华强北AI")
  await capture("detect", feedback)
  expect(calls).toEqual(["GET"])
  await saveAndReopen()
  await verifyClaimAndRepeat(calls, "3.5 credits")
})
