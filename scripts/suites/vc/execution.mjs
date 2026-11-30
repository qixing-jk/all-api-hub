import assert from "node:assert/strict"
import { expect } from "@playwright/test"

import { ACCOUNT_MANAGEMENT_TEST_IDS as ids } from "../../../src/features/AccountManagement/testIds.ts"
import { AutoCheckinMessageTypes } from "../../../src/services/runtimeMessaging/messageTypes.ts"
import { UI_SCENARIO_STATUSES as statuses } from "../../cdp/ui-scenarios.mjs"
import { VC_ACCEPTANCE_CASES as cases } from "../vcCoverage.ts"

/** Claim through the saved account UI, then corroborate the receipt and repeat result. */
export async function runVcExecutionAcceptance({
  page,
  site,
  savedId,
  row,
  trace,
  result,
  passed,
  blocked,
  capture,
}) {
  const { requests, responses, pending, expectStatusRequest } = trace
  const readResult = () =>
    page.evaluate(
      async ({ id, type }) => {
        const { res } = await browser.runtime.sendMessage({
          type,
          timestamp: Date.now(),
        })
        if (!res?.success) throw new Error("Unable to load check-in results")
        return res.data?.perAccount?.[id]
      },
      { id: savedId, type: AutoCheckinMessageTypes.GetStatus },
    )
  const run = async () => {
    const before = await readResult()
    await page.reload({ waitUntil: "domcontentloaded" })
    await row.waitFor({ timeout: 60000 })
    await row.hover()
    await row.getByTestId(ids.rowMoreActionsButton).click()
    const start = requests.length
    await page.getByTestId(ids.rowQuickCheckinMenuItem).click()
    let latest
    await expect
      .poll(
        async () => {
          latest = await readResult()
          return Boolean(
            latest && JSON.stringify(latest) !== JSON.stringify(before),
          )
        },
        { timeout: 120000 },
      )
      .toBe(true)
    await expectStatusRequest(start)
    return latest
  }
  result.first = await run()
  const posts = requests.filter((r) => r.method === "POST").length
  assert(
    ["success", "already_checked", "skipped"].includes(result.first.status),
    `Check-in: ${result.first.status}/${result.first.reasonCode}`,
  )
  if (result.first.status === "success") {
    assert.equal(posts, 1, "Exactly one fresh claim")
    const award = result.first.awards?.find(
      (a) => a.scope?.walletId === "vc:gift",
    )
    assert.equal(award?.asset.code, "USD")
    assert.equal(award?.amount.status, "known")
    assert.equal(award?.kind, "gift-credit")
    assert.deepEqual(award?.restrictions, [
      "eligible-groups-only",
      "non-withdrawable",
      "non-transferable",
    ])
    passed(cases.Claim)
  } else {
    assert.equal(posts, 0)
    assert(
      result.first.status === "already_checked" ||
        result.first.reasonCode === "already_checked_today",
    )
    blocked(cases.Claim, "The account already checked in today")
  }
  await capture("first-result", row)
  result.repeat = await run()
  assert(
    result.repeat.status === "already_checked" ||
      result.repeat.reasonCode === "already_checked_today",
  )
  assert.equal(requests.filter((r) => r.method === "POST").length, posts)
  passed(cases.RepeatNoPost)
  result.nativeAfter = await site.evaluate(async () => {
    const r = await fetch("/api/v1/user/checkin", {
      credentials: "omit",
      redirect: "error",
      headers: {
        Authorization: "Bearer " + localStorage.getItem("auth_token"),
      },
    })
    return { status: r.status, body: await r.json() }
  })
  assert.equal(result.nativeAfter.status, 200)
  assert.equal(result.nativeAfter.body.data.checked_in, true)
  if (result.coverage[cases.Claim].status === statuses.Passed) {
    await Promise.allSettled(pending)
    const receipt = responses.find(
      (r) => r.method === "POST" && r.status === 200,
    )?.body.data?.record
    assert(receipt, "Retain a successful native claim receipt")
    const award = result.first.awards.find(
      (a) => a.scope?.walletId === "vc:gift",
    )
    assert.equal(Number(award.amount.value), Number(receipt.amount))
    assert.equal(award.event?.id, String(receipt.id))
    assert.equal(result.first.siteDay, receipt.date)
    const entry = result.nativeAfter.body.data.history.find(
      (item) => item.id === receipt.id && item.date === receipt.date,
    )
    assert.equal(entry?.amount, receipt.amount)
    passed(cases.NativeReadback)
  } else {
    blocked(
      cases.NativeReadback,
      "No fresh receipt to compare with native history",
    )
  }
  await page.evaluate(() => {
    location.hash = "autoCheckin"
  })
  await page.getByTestId("auto-checkin-run-now-button").waitFor()
  await expect(page.locator("body")).toContainText("VC")
  if (result.coverage[cases.Claim].status === statuses.Passed) {
    for (const text of [
      "Gift credit",
      "Eligible groups only",
      "Cannot be withdrawn",
      "Cannot be transferred",
    ])
      await expect(page.getByText(text, { exact: true })).toBeVisible()
  }
  await capture("checkin-results")
  if (result.coverage[cases.Claim].status === statuses.Passed)
    passed(cases.AwardDisplay)
  else blocked(cases.AwardDisplay, "No new award to inspect")
}
