import type { Locator } from "@playwright/test"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_AVAILABILITY_MESSAGE_KEYS,
} from "~/constants/checkIn"
import { SITE_TYPES, type AccountSiteType } from "~/constants/siteType"
import {
  ACCOUNT_MANAGEMENT_LIST_ITEM_TEST_ID_PREFIX,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import { createCompatibilityCheckInConfig } from "~/services/checkin/autoCheckin/configuration/compatibilityConfig"
import type {
  CheckInAvailabilityMessage,
  CheckInAvailabilityMessageKey,
  CheckInMethodId,
  CheckInMethodStatus,
} from "~/types/checkIn"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"

type KnownStatus = Extract<CheckInMethodStatus, { outcome: "known" }>

async function expectDetailsToFitViewport(details: Locator) {
  await expect
    .poll(() =>
      details.evaluate((element) => {
        const bounds = element.getBoundingClientRect()
        return (
          bounds.left >= -1 &&
          bounds.top >= -1 &&
          bounds.right <= window.innerWidth + 1 &&
          bounds.bottom <= window.innerHeight + 1 &&
          element.scrollWidth <= element.clientWidth + 1 &&
          document.documentElement.scrollWidth <= window.innerWidth + 1
        )
      }),
    )
    .toBe(true)
}

function knownCheckIn({
  siteType,
  methodId,
  status,
  automaticExecutionEnabled = false,
}: {
  siteType: AccountSiteType
  methodId: CheckInMethodId
  status: Omit<KnownStatus, "outcome" | "evidence">
  automaticExecutionEnabled?: boolean
}) {
  const observedAt = Date.now()
  const checkIn = createCompatibilityCheckInConfig({
    siteType,
    supported: true,
    automaticExecutionEnabled,
  })
  checkIn.selection = { mode: "manual", methodId }
  checkIn.methodKnowledge.methods[methodId] = {
    detection: {
      outcome: "matched",
      evidence: { source: "probe", observedAt },
    },
    status: {
      outcome: "known",
      ...status,
      evidence: { source: "probe", observedAt },
    },
  }
  return checkIn
}

function infistarAccount(
  id: string,
  siteName: string,
  messageKey: CheckInAvailabilityMessageKey,
  today?: "checked" | "not_checked",
) {
  const availabilityMessage: CheckInAvailabilityMessage = { messageKey }
  return createStoredAccount({
    id,
    site_name: siteName,
    site_url: "https://infistar.cc",
    checkIn: knownCheckIn({
      siteType: SITE_TYPES.NEW_API,
      methodId: AUTO_CHECKIN_METHOD_IDS.InfistarDailyCheckIn,
      status: {
        availability: "disabled",
        availabilityMessage,
        ...(today ? { today } : {}),
      },
    }),
  })
}

const mainSampleAccounts = () => [
  infistarAccount(
    "infistar-restricted",
    "奖励受限",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
    "not_checked",
  ),
  createStoredAccount({
    id: "hanhe-restricted",
    site_name: "寒鹤条件受限",
    site_url: "https://panel.hanhegufei.online",
    site_type: SITE_TYPES.SUB2API,
    checkIn: knownCheckIn({
      siteType: SITE_TYPES.SUB2API,
      methodId: AUTO_CHECKIN_METHOD_IDS.HanhegufeiDailyCheckIn,
      status: {
        availability: "disabled",
        availabilityMessage: {
          messageKey: CHECK_IN_AVAILABILITY_MESSAGE_KEYS.HanhegufeiIneligible,
        },
        today: "not_checked",
      },
    }),
  }),
  createStoredAccount({
    id: "manual-only",
    site_name: "NofxOne 手动签到",
    site_url: "https://nofxone.example",
    site_type: SITE_TYPES.NOFXONE,
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NOFXONE,
      supported: false,
      automaticExecutionEnabled: false,
    }),
  }),
  createStoredAccount({
    id: "site-disabled",
    site_name: "站点暂停签到",
    site_url: "https://omniai.example",
    site_type: SITE_TYPES.SUB2API,
    checkIn: knownCheckIn({
      siteType: SITE_TYPES.SUB2API,
      methodId: AUTO_CHECKIN_METHOD_IDS.OmniAiDailyCheckIn,
      status: { availability: "disabled" },
    }),
  }),
  createStoredAccount({
    id: "device-todo",
    site_name: "设备已领，账号待办",
    site_url: "https://kakouai.com",
    site_type: SITE_TYPES.SUB2API,
    checkIn: knownCheckIn({
      siteType: SITE_TYPES.SUB2API,
      methodId: AUTO_CHECKIN_METHOD_IDS.KakouAiDailyCheckIn,
      status: {
        availability: "enabled",
        today: "not_checked",
        deviceClaimedToday: true,
      },
    }),
  }),
]

const filterButtonTestId = "account-filter-check-in"
const rowTestId = (id: string) => getAccountManagementListItemTestId(id)

test.use({ contextOptions: { hasTouch: true } })

test("gated and manual-only filters match the five-row sample and remain usable on narrow screens", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    language: "zh-CN",
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, mainSampleAccounts())
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const filterButton = page.getByTestId(filterButtonTestId)
  const optionFor = (label: string) =>
    page.getByRole("option").filter({ hasText: label, visible: true }).first()
  await filterButton.click()
  const isCandidate = process.env.AAH_GATED_CHECKIN_CAPTURE_BASELINE !== "1"
  const counts: [string, number][] = isCandidate
    ? [
        ["未签到", 1],
        ["暂不可领取", 2],
        ["仅手动", 1],
        ["站点未开启", 1],
      ]
    : [
        ["未签到", 1],
        ["暂不可领取", 1],
        ["无法查询", 1],
        ["站点未开启", 2],
        ["站点未开启", 2],
      ]

  let menuOpen = true
  for (const [label, count] of counts) {
    if (!menuOpen) await filterButton.click()
    const option = optionFor(label)
    await expect(option).toHaveAttribute("data-count", String(count))
    await option.click()
    await expect(filterButton).toHaveAttribute("aria-expanded", "false")
    menuOpen = false
    await expect(
      page.locator(
        `[data-testid^="${ACCOUNT_MANAGEMENT_LIST_ITEM_TEST_ID_PREFIX}"]`,
      ),
    ).toHaveCount(count)
  }

  await filterButton.click()
  const restrictedOption = optionFor("暂不可领取")
  await expect(restrictedOption).toHaveAttribute(
    "data-count",
    isCandidate ? "2" : "1",
  )
  await captureVisualViews({
    page,
    ready: restrictedOption,
    extensionDir,
    id: "gated-check-in-filter-menu",
  })
  await page.keyboard.press("Escape")
  await filterButton.click()
  await restrictedOption.click()
  await expect(page.getByTestId(rowTestId("infistar-restricted"))).toBeVisible()
  await expect(page.getByTestId(rowTestId("hanhe-restricted"))).toHaveCount(
    isCandidate ? 1 : 0,
  )
  await captureVisualViews({
    page,
    ready: page.getByTestId(rowTestId("infistar-restricted")),
    extensionDir,
    id: "gated-check-in-filtered-rows",
  })

  await filterButton.click()
  await page
    .getByRole("option")
    .filter({ hasText: "全部签到状态", visible: true })
    .click()
  const hanheRow = page.getByTestId(rowTestId("hanhe-restricted"))
  await captureVisualViews({
    page,
    ready: hanheRow,
    extensionDir,
    id: "gated-check-in-all-rows",
  })

  if (isCandidate) {
    const row = hanheRow
    await expect(row.getByText("暂不符合条件")).toHaveCount(0)
    const details = row.getByRole("button", { name: "签到详情" })
    const disclosure = page.getByRole("dialog", { name: "签到详情" })
    const assertDetails = async () => {
      await expect(disclosure).toBeVisible()
      await expect(disclosure).toContainText("暂不符合条件")
      await expect(disclosure).toContainText("当前账号暂不符合签到条件")
      await expect(disclosure).toContainText("确认时间")
      await expect(
        disclosure.getByRole("button", { name: "点击打开签到页" }),
      ).toBeVisible()
    }
    await details.focus()
    await assertDetails()
    await captureVisualViews({
      page,
      ready: disclosure,
      extensionDir,
      id: "gated-check-in-reason-details",
    })
    await page.keyboard.press("Escape")
    await expect(disclosure).toBeHidden()
  }
  await page.setViewportSize({ width: 390, height: 900 })
  const mobileToggle = page.getByRole("button", { name: /^筛选/ })
  await mobileToggle.click()
  await filterButton.click()
  const manualOnlyOption = optionFor(isCandidate ? "仅手动" : "无法查询")
  const beforeManualOption = optionFor("手动签到")
  await expect(
    isCandidate ? manualOnlyOption : beforeManualOption,
  ).toHaveAttribute("data-count", "1")
  await (isCandidate ? manualOnlyOption : beforeManualOption).tap()
  const manualOnlyRow = page.getByTestId(rowTestId("manual-only"))
  await expect(manualOnlyRow).toBeVisible()
  await captureVisualViews({
    page,
    ready: manualOnlyRow,
    extensionDir,
    id: "manual-only-row-mobile-light",
  })
  if (isCandidate) {
    await filterButton.click()
    await restrictedOption.tap()
    await expect(hanheRow).toBeVisible()
    await captureVisualViews({
      page,
      ready: page.getByTestId(rowTestId("infistar-restricted")),
      extensionDir,
      id: "gated-check-in-filtered-rows-mobile-light",
    })
    await hanheRow.getByRole("button", { name: "签到详情" }).tap()
    const disclosure = page.getByRole("dialog", { name: "签到详情" })
    await expect(disclosure).toBeVisible()
    await expectDetailsToFitViewport(disclosure)
    await captureVisualViews({
      page,
      ready: disclosure,
      extensionDir,
      id: "gated-check-in-reason-details-mobile-light",
    })
  }
})

test("Infistar still separates three unavailable rewards from checked and ordinary unclaimed samples", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    language: "zh-CN",
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  await seedStoredAccounts(worker, [
    infistarAccount(
      "infistar-blocked",
      "账号受限",
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
      "not_checked",
    ),
    infistarAccount(
      "infistar-payment",
      "付费条件未满足",
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarPaymentRequired,
    ),
    infistarAccount(
      "infistar-exhausted",
      "奖池已空",
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarExhausted,
      "not_checked",
    ),
    infistarAccount(
      "infistar-checked",
      "今日已领",
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarChecked,
      "checked",
    ),
    infistarAccount(
      "infistar-unclaimed",
      "奖励可领",
      CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarManual,
      "not_checked",
    ),
  ])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const filterButton = page.getByTestId(filterButtonTestId)
  await filterButton.click()
  const option = (label: string) =>
    page.getByRole("option").filter({ hasText: label, visible: true }).first()
  await expect(option("暂不可领取")).toHaveAttribute("data-count", "3")
  await expect(option("已签到")).toHaveAttribute("data-count", "1")
  await expect(option("未签到")).toHaveAttribute("data-count", "1")
  await captureVisualViews({
    page,
    ready: option("暂不可领取"),
    extensionDir,
    id: "infistar-filter-menu",
  })
  await option("暂不可领取").click()
  await expect(page.getByTestId(rowTestId("infistar-blocked"))).toBeVisible()
  await expect(page.getByTestId(rowTestId("infistar-payment"))).toBeVisible()
  await expect(page.getByTestId(rowTestId("infistar-exhausted"))).toBeVisible()
  await expect(page.getByTestId(rowTestId("infistar-checked"))).toHaveCount(0)
  await expect(page.getByTestId(rowTestId("infistar-unclaimed"))).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: page.getByTestId(rowTestId("infistar-blocked")),
    extensionDir,
    id: "infistar-filtered-rows",
  })
})

test("manual-only row keeps distinct, usable status and details actions", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    language: "zh-CN",
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const manualOnlyAccount = mainSampleAccounts()[2]!
  await seedStoredAccounts(worker, [manualOnlyAccount])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const filterButton = page.getByTestId(filterButtonTestId)
  await filterButton.click()
  const manualOnlyOption = page
    .getByRole("option")
    .filter({ hasText: "仅手动", visible: true })
    .first()
  await expect(manualOnlyOption).toHaveAttribute("data-count", "1")
  await manualOnlyOption.click()
  const row = page.getByTestId(rowTestId("manual-only"))
  await expect(row).toBeVisible()
  await expect(row.getByText("仅手动", { exact: true })).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: row,
    extensionDir,
    id: "manual-only-row-desktop-light-r1",
  })

  const statusAction = row.getByRole("button", {
    name: /^请从账号列表打开站点任务页/,
  })
  const details = row.getByRole("button", { name: "签到详情" })
  await expect(statusAction).toBeEnabled()
  await expect(details).toBeEnabled()
  await expect(statusAction.locator("svg")).not.toHaveJSProperty(
    "innerHTML",
    await details.locator("svg").evaluate((icon) => icon.innerHTML),
  )

  await details.focus()
  const disclosure = page.getByRole("dialog", { name: "签到详情" })
  await expect(disclosure).toBeVisible()
  await expect(disclosure).toContainText("仅手动")
  const openCheckInPage = disclosure.getByRole("button", {
    name: "点击打开签到页",
  })
  await expect(openCheckInPage).toBeVisible()
  await captureVisualViews({
    page,
    ready: disclosure,
    extensionDir,
    id: "manual-only-details-desktop-light-r1",
  })
  await expect(openCheckInPage).toBeEnabled()
  await page.keyboard.press("Tab")
  await expect(disclosure.getByRole("button", { name: "关闭" })).toBeFocused()
  await page.keyboard.press("Shift+Tab")
  await expect(details).toBeFocused()
  await page.keyboard.press("Tab")
  await page.keyboard.press("Tab")
  await expect(openCheckInPage).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(disclosure).toBeHidden()
  await expect(details).not.toBeFocused()
  await expect(statusAction).toBeEnabled()

  await page.setViewportSize({ width: 390, height: 900 })
  await page.getByRole("button", { name: /^筛选/ }).click()
  await filterButton.click()
  const narrowManualOption = page
    .getByRole("option")
    .filter({ hasText: "仅手动", visible: true })
    .first()
  await narrowManualOption.tap()
  await expect(row).toBeVisible()
  await details.tap()
  await expect(disclosure).toBeVisible()
  await expectDetailsToFitViewport(disclosure)
  await captureVisualViews({
    page,
    ready: disclosure,
    extensionDir,
    id: "manual-only-details-mobile-light-r1",
  })
})

test("disabled manual-only and unavailable-reward accounts remain filterable with clear details", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    language: "zh-CN",
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const disabledManualOnly = createStoredAccount({
    id: "disabled-manual-only",
    site_name: "禁用仅手动账号",
    site_url: "https://nofxone.example",
    site_type: SITE_TYPES.NOFXONE,
    disabled: true,
    checkIn: createCompatibilityCheckInConfig({
      siteType: SITE_TYPES.NOFXONE,
      supported: false,
      automaticExecutionEnabled: false,
    }),
  })
  const disabledUnavailableReward = infistarAccount(
    "disabled-unavailable-reward",
    "禁用受限账号",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
  )
  disabledUnavailableReward.disabled = true
  await seedStoredAccounts(worker, [
    disabledManualOnly,
    disabledUnavailableReward,
  ])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const disabledFilter = page.getByTestId("account-filter-disabled")
  await disabledFilter.click()
  const disabledOption = page.getByRole("option", { name: "已禁用" })
  await expect(disabledOption).toHaveAttribute("data-count", "2")
  await disabledOption.click()
  const rows = page.locator(
    `[data-testid^="${ACCOUNT_MANAGEMENT_LIST_ITEM_TEST_ID_PREFIX}"]`,
  )
  await expect(rows).toHaveCount(2)

  const filterButton = page.getByTestId(filterButtonTestId)
  await filterButton.click()
  const optionFor = (label: string) =>
    page.getByRole("option").filter({ hasText: label, visible: true }).first()
  const manualOnlyOption = optionFor("仅手动")
  const unavailableOption = optionFor("暂不可领取")
  await expect(manualOnlyOption).toHaveAttribute("data-count", "1")
  await expect(unavailableOption).toHaveAttribute("data-count", "1")
  await captureVisualViews({
    page,
    ready: manualOnlyOption,
    extensionDir,
    id: "disabled-check-in-filter-menu-r1",
  })

  await manualOnlyOption.click()
  const manualRow = page.getByTestId(rowTestId("disabled-manual-only"))
  const unavailableRow = page.getByTestId(
    rowTestId("disabled-unavailable-reward"),
  )
  await expect(manualRow).toBeVisible()
  await expect(unavailableRow).toHaveCount(0)
  await expect(manualRow.getByText("仅手动", { exact: true })).toHaveCount(0)
  await expect(
    manualRow.getByRole("button", { name: /账号已禁用/ }),
  ).toBeDisabled()
  const manualDetails = manualRow.getByRole("button", { name: "签到详情" })
  await expect(manualDetails).toBeEnabled()
  await manualDetails.focus()
  const manualDialog = page.getByRole("dialog", { name: "签到详情" })
  await expect(manualDialog).toContainText("仅手动")
  await expect(manualDialog).toContainText("账号已禁用")
  await expect(manualDialog).toContainText("启用后")
  await expect(
    manualDialog.getByRole("button", { name: "点击打开签到页" }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: manualDialog,
    extensionDir,
    id: "disabled-manual-only-details-desktop-r1",
  })

  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 390, height: 900 })
  await page.getByRole("button", { name: /^筛选/ }).click()
  await filterButton.click()
  const narrowManualOption = optionFor("仅手动")
  await expect(narrowManualOption).toHaveAttribute("data-count", "1")
  await captureVisualViews({
    page,
    ready: narrowManualOption,
    extensionDir,
    id: "disabled-check-in-filter-menu-mobile-r1",
  })
  await narrowManualOption.tap()
  await expect(manualRow).toBeVisible()
  await captureVisualViews({
    page,
    ready: manualRow,
    extensionDir,
    id: "disabled-manual-only-row-mobile-r1",
  })
  await manualDetails.tap()
  await expect(manualDialog).toBeVisible()
  await expectDetailsToFitViewport(manualDialog)
  await captureVisualViews({
    page,
    ready: manualDialog,
    extensionDir,
    id: "disabled-manual-only-details-mobile-r1",
  })

  await page.keyboard.press("Escape")
  await filterButton.click()
  await optionFor("暂不可领取").tap()
  await expect(unavailableRow).toBeVisible()
  await expect(manualRow).toHaveCount(0)
  await expect(
    unavailableRow.getByText("奖励受限", { exact: true }),
  ).toHaveCount(0)
  const rewardStatusAction = unavailableRow.getByRole("button", {
    name: /当前账号暂时无法领取/,
  })
  await expect(rewardStatusAction).toBeDisabled()
  const rewardDetails = unavailableRow.getByRole("button", {
    name: "签到详情",
  })
  await expect(rewardDetails).toBeEnabled()
  await rewardDetails.tap()
  const rewardDialog = page.getByRole("dialog", { name: "签到详情" })
  await expect(rewardDialog).toContainText("奖励受限")
  await expectDetailsToFitViewport(rewardDialog)
  await expect(rewardDialog).toContainText("当前账号暂时无法领取这项奖励")
  await expect(
    rewardDialog.getByRole("button", { name: "点击打开签到页" }),
  ).toHaveCount(0)
  await captureVisualViews({
    page,
    ready: rewardDialog,
    extensionDir,
    id: "disabled-reward-unavailable-details-mobile-r1",
  })
})

test("a gated built-in status does not hide a pending external check-in todo", async ({
  page,
  context,
  extensionId,
  extensionDir,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await page.setViewportSize({ width: 1280, height: 900 })
  await forceExtensionLanguage(page, "zh-CN")
  await stubLlmMetadataIndex(context)
  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    language: "zh-CN",
    refreshOnOpen: false,
    autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
  })
  const externalTodo = infistarAccount(
    "restricted-with-external-todo",
    "受限但有外部待办",
    CHECK_IN_AVAILABILITY_MESSAGE_KEYS.InfistarBlocked,
    "not_checked",
  )
  externalTodo.checkIn.customCheckIn = {
    url: "https://example.invalid/custom-check-in",
    isCheckedInToday: false,
  }
  await seedStoredAccounts(worker, [externalTodo])
  await page.goto(`chrome-extension://${extensionId}/options.html#account`)
  await waitForExtensionRoot(page)

  const filterButton = page.getByTestId(filterButtonTestId)
  await filterButton.click()
  const isCandidate = process.env.AAH_GATED_CHECKIN_CAPTURE_BASELINE !== "1"
  const targetLabel = isCandidate ? "未签到" : "暂不可领取"
  const option = page.getByRole("option").filter({ hasText: targetLabel })
  await expect(option).toHaveAttribute("data-count", "1")
  await option.click()
  const row = page.getByTestId(rowTestId("restricted-with-external-todo"))
  await expect(row).toBeVisible()
  await expect(
    row.getByTestId("account-management-custom-check-in-status-button"),
  ).toBeVisible()
  await captureVisualViews({
    page,
    ready: row,
    extensionDir,
    id: "restricted-with-external-todo",
  })
})

for (const [language, gatedLabel, manualLabel, detailsLabel, shortReason] of [
  [
    "en",
    "Reward unavailable",
    "Manual only",
    "Check-in details",
    "Not eligible",
  ],
  ["ja", "報酬を受け取れません", "手動のみ", "チェックイン詳細", "条件未達"],
] as const) {
  test(`displays localized restriction filters and details in ${language}`, async ({
    page,
    context,
    extensionId,
    extensionDir,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
    await page.setViewportSize({ width: 390, height: 900 })
    await forceExtensionLanguage(page, language)
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    await seedUserPreferences(worker, {
      language,
      refreshOnOpen: false,
      autoCheckin: { globalEnabled: false, pretriggerDailyOnUiOpen: false },
    })
    const samples = mainSampleAccounts()
    await seedStoredAccounts(worker, [
      { ...samples[0]!, site_name: "Infistar" },
      { ...samples[1]!, site_name: "Hanhe" },
      { ...samples[2]!, site_name: "NofxOne" },
    ])
    await page.goto(`chrome-extension://${extensionId}/options.html#account`)
    await waitForExtensionRoot(page)
    await page
      .getByRole("button", {
        name: language === "en" ? "Filters" : "絞り込み",
        exact: true,
      })
      .click()
    await page.getByTestId(filterButtonTestId).click()
    const options = page.getByRole("option").filter({ visible: true })
    await expect(options.filter({ hasText: manualLabel })).toHaveAttribute(
      "data-count",
      "1",
    )
    const gated = options.filter({ hasText: gatedLabel })
    await expect(gated).toHaveAttribute("data-count", "2")
    await gated.tap()
    const row = page.getByTestId(rowTestId("hanhe-restricted"))
    await expect(row.getByText(shortReason, { exact: true })).toHaveCount(0)
    await row.getByRole("button", { name: detailsLabel }).tap()
    const dialog = page.getByRole("dialog", { name: detailsLabel })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(shortReason)
    await expectDetailsToFitViewport(dialog)
    await captureVisualViews({
      page,
      ready: dialog,
      extensionDir,
      id: `gated-check-in-details-${language}-mobile-light`,
    })
  })
}
