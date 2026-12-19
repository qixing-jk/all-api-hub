import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import { AuthTypeEnum } from "~/types"

import { expect, test } from "./extensionTest"

test("Luna offers Access Token and explains how to use a browser session", async ({
  firefoxExtension,
}, testInfo) => {
  const options = firefoxExtension.page("options.html")
  await options.openInTab(`#${MENU_ITEM_IDS.ACCOUNT}`)
  await options.click(ACCOUNT_MANAGEMENT_TEST_IDS.addAccountButton)
  await options.fill(
    ACCOUNT_MANAGEMENT_TEST_IDS.siteUrlInput,
    "https://luna-ai.shop",
  )
  const trigger = `document.querySelector('[data-testid="${ACCOUNT_MANAGEMENT_TEST_IDS.authTypeTrigger}"]')`
  await expect
    .poll(() => options.evaluate(`${trigger}?.dataset.authType`))
    .toBe(AuthTypeEnum.AccessToken)
  await expect.poll(() => options.evaluate(`${trigger}?.disabled`)).toBe(true)
  await expect
    .poll(() =>
      options.evaluate("document.querySelector('[role=\"dialog\"]').innerText"),
    )
    .toContain("Chrome or Edge")
  await options.screenshot(testInfo.outputPath("luna-access-token.png"))
})
