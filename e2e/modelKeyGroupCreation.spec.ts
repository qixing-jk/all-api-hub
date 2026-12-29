import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS as keys } from "~/features/KeyManagement/testIds"
import { MODEL_LIST_TEST_IDS as ids } from "~/features/ModelList/testIds"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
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
import { getServiceWorker } from "~~/e2e/utils/extensionState"

test.use({ isolatedProfile: true })
test.describe.configure({ mode: "parallel" })
const model = "group-chat"
const origin = "https://model-groups.example.invalid"
const secret = "sk-test-model-group-fixture-123456"
const entries = {
  LimitsEmpty: "limits empty",
  LimitsOther: "limits other",
  LimitsAddTarget: "limits add target",
  LimitsDisable: "limits disable",
  Card: "card",
  OptionsChange: "options change",
  EmptyDirectory: "empty directory",
  NullQuick: "null quick",
  NullCustom: "null custom",
  NullSecond: "null second",
  Matching: "matching",
  BeforeOpening: "before opening",
  Stable: "stable",
  BeforeQuick: "before quick",
  DuringQuick: "during quick",
  Changed: "changed",
  Recovery: "recovery",
} as const
const limitCases = [
  {
    entry: entries.LimitsEmpty,
    custom: true,
    enabled: true,
    models: "",
    compatible: false,
  },
  {
    entry: entries.LimitsOther,
    custom: false,
    enabled: true,
    models: "other",
    compatible: false,
  },
  {
    entry: entries.LimitsAddTarget,
    custom: true,
    enabled: true,
    models: "other,group-chat",
    compatible: true,
  },
  {
    entry: entries.LimitsDisable,
    custom: false,
    enabled: false,
    models: "other",
    compatible: true,
  },
] as const
const scenarios = [
  ...limitCases.map(
    (limits) =>
      ({
        site: SITE_TYPES.NEW_API,
        entry: limits.entry,
        limits,
        target: "vip",
        choose: true,
      }) as const,
  ),
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.Card,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.OptionsChange,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.EmptyDirectory,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.NullQuick,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.NullCustom,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.NullSecond,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.NEW_API,
    entry: entries.Matching,
    target: "default",
    choose: false,
  },
  {
    site: SITE_TYPES.PMAPI,
    entry: entries.BeforeOpening,
    target: "vip",
    choose: true,
  },
  { site: SITE_TYPES.PMAPI, entry: entries.Stable, target: "", choose: false },
  {
    site: SITE_TYPES.PMAPI,
    entry: entries.BeforeQuick,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.PMAPI,
    entry: entries.DuringQuick,
    target: "vip",
    choose: true,
  },
  {
    site: SITE_TYPES.PMAPI,
    entry: entries.Changed,
    target: "vip",
    choose: true,
  },
  { site: SITE_TYPES.PMAPI, entry: entries.Card, target: "vip", choose: false },
  {
    site: SITE_TYPES.SUB2API,
    entry: entries.Recovery,
    target: 7,
    choose: true,
  },
] as const
for (const scenario of scenarios) {
  const { site, entry, target, choose } = scenario
  const limits = "limits" in scenario ? scenario.limits : undefined
  test(`model keys on ${site} from ${entry} use the effective model group`, async ({
    context,
    page,
    extensionId,
  }, testInfo) => {
    const writes: (number | string)[] = []
    let personalReads = 0
    const events: string[] = []
    const rows: Record<string, unknown>[] = []
    const sub = site === SITE_TYPES.SUB2API
    const pm = site === SITE_TYPES.PMAPI
    const inventory = sub ? "/api/v1/keys" : pm ? "/api/tokens" : "/api/token/"
    const candidateOnly = pm && entry !== entries.Card
    const user = {
      id: 1,
      username: "e2e-user",
      group: candidateOnly ? "vip" : "base",
    }
    const groups = [
      { id: 3, name: "default", ratio: 1 },
      { id: 7, name: "VIP", ratio: 2 },
      { id: 8, name: "VIP", ratio: 3 },
    ]
    await installClipboardRecorder(page)
    await stubLlmMetadataIndex(context)
    await forceExtensionLanguage(page, "en")
    await page.emulateMedia({ reducedMotion: "reduce" })
    await seedStoredAccounts(await getServiceWorker(context), [
      createStoredAccount({
        id: site,
        site_type: site,
        site_name: site,
        site_url: origin,
      }),
    ])
    await context.route(origin + "/**", async (route) => {
      const request = route.request()
      const path = new URL(request.url()).pathname
      const reply = (data: unknown) =>
        route.fulfill({
          json: sub
            ? { code: 0, message: "success", data }
            : { success: true, message: "", data },
        })
      if (path === inventory) {
        if (request.method() === "POST") {
          const body = request.postDataJSON()
          const group = body.group_id ?? body.grp ?? body.group
          writes.push(group)
          events.push(`POST group=${group || "(inherit)"}`)
          const row = {
            ...body,
            id: 41,
            user_id: 1,
            key: secret,
            status: sub ? "active" : 1,
            created_at: 1,
            accessed_at: 1,
            used_quota: 0,
            request_count: 0,
            created_time: 1,
            accessed_time: 1,
            quota_used: 0,
            group_name: group === 7 ? "VIP" : "default",
          }
          rows.push(row)
          return reply(pm ? { keys: [secret] } : sub ? row : true)
        }
        return reply({
          items: rows,
          total: rows.length,
          page: 1,
          pages: 1,
          page_size: 100,
        })
      }
      if (path === inventory + "/41") return reply(rows[0])
      if (path === "/api/me" || path === "/api/user/self") {
        // The editor has read vip and requested its directory. The next
        // identity check runs immediately before the inherited write.
        if (
          entry === entries.DuringQuick &&
          personalReads >= 2 &&
          user.group === "vip"
        ) {
          user.group = "base"
          events.push("account changed before write")
        }
        if (pm) events.push(`identity=${user.group}`)
        return reply(user)
      }
      if (path === "/api/pricing") {
        if (pm)
          return reply({
            groups: [{ name: "vip", ratio: 2 }],
            models: [
              {
                model,
                available: true,
                billing: "per_token",
                groups: ["vip"],
                input_per_m: 2,
                output_per_m: 6,
                vendor: "Example",
              },
            ],
          })
        return route.fulfill({
          json: {
            success: true,
            usable_group: {},
            group_ratio: { default: 1, vip: 2 },
            data: [
              {
                model_name: model,
                owner_by: "Example",
                quota_type: 0,
                model_ratio: 1,
                completion_ratio: 2,
                model_price: 0,
                enable_groups:
                  entry === entries.Matching ? ["default", "vip"] : ["vip"],
              },
            ],
          },
        })
      }
      if (path === "/api/token-groups") {
        // A failed catalog membership lookup leaves price candidates only.
        if (candidateOnly && ++personalReads === 1) {
          events.push("catalog groups unavailable")
          return reply(null)
        }
        events.push("editor groups=base,vip")
        return reply([
          { name: "base", ratio: 1 },
          { name: "vip", ratio: 2 },
        ])
      }
      if (path === "/api/user/self/groups") {
        // The account loses access between preflight and opening the editor.
        ++personalReads
        events.push(`personal directory #${personalReads}`)
        if (
          (entry === entries.NullSecond && personalReads === 2) ||
          ((entry === entries.NullQuick || entry === entries.NullCustom) &&
            personalReads === 1)
        ) {
          events.push("null")
          return reply(null)
        }
        if (entry === entries.EmptyDirectory && personalReads === 2)
          return reply({})
        if (entry === entries.OptionsChange && personalReads === 2)
          return reply({ default: { ratio: 1 } })
        return reply({ default: { ratio: 1 }, vip: { ratio: 2 } })
      }
      if (path === "/api/me/models" || path === "/api/user/models")
        return reply(limits ? [model, "other"] : [model])
      if (path === "/api/v1/model-plaza")
        return reply({
          groups: [{ id: 7, name: "VIP", models: [{ name: model }] }],
        })
      if (path === "/api/v1/groups/available") return reply(groups)
      if (path === "/api/v1/groups/rates") return reply({ "7": 2 })
      return route.abort()
    })
    const open = async () => {
      await page.goto(
        `chrome-extension://${extensionId}/options.html?accountId=${site}#models`,
      )
      await expect(page.getByRole("heading", { name: model })).toBeVisible()
    }
    await open()
    const dialog = page.getByTestId(ids.modelKeyDialog)
    const card = page.getByTestId(ids.modelKeyDialogButton)
    const quick = dialog.getByRole("button", { name: "Quick create" })
    const editor = page.getByTestId(keys.nativeEditor)
    if (entry === entries.Recovery) {
      await page.getByTestId(ids.verifyApiButton).click()
      await page
        .getByRole("button", { name: "Open model key setup" })
        .first()
        .click()
    } else await card.click()
    await expect(quick).toBeEnabled()
    await expect(page.getByText("Model data loaded successfully")).toBeHidden()
    await dialog.screenshot({
      path: testInfo.outputPath("start.png"),
      animations: "disabled",
    })
    if (candidateOnly || site === SITE_TYPES.NEW_API)
      await expect(dialog).toContainText("preselected group")
    if (entry === entries.BeforeOpening || entry === entries.BeforeQuick) {
      user.group = "base"
      events.push("account changed before editor")
    }
    const custom = dialog.getByRole("button", { name: "Create custom key" })
    if (
      limits?.custom ||
      entry === entries.NullCustom ||
      entry === entries.Changed ||
      entry === entries.BeforeOpening
    )
      await custom.click()
    else await quick.click()
    if (choose) {
      const submit = editor.getByTestId(keys.nativeEditorSubmitButton)
      if (entry === entries.DuringQuick) {
        await expect(dialog).toContainText("account group changed")
        await expect(editor).toHaveCount(0)
        await expect(custom).toBeEnabled()
        expect(writes).toEqual([])
        events.push("quick rejected without a write or editor")
        await dialog.screenshot({
          path: testInfo.outputPath("quick-rejected.png"),
          animations: "disabled",
        })
        await expect(dialog.getByRole("alert")).toContainText(
          "Create custom key",
        )
        await expect(dialog.getByRole("alert")).not.toContainText(
          "reopen the editor",
        )
        await custom.click()
      }
      if (entry === entries.NullQuick) {
        await expect(dialog).toContainText("temporarily unavailable")
        await expect(dialog).not.toContainText("Create failed:")
        await dialog.screenshot({
          path: testInfo.outputPath("failed.png"),
          animations: "disabled",
        })
        expect(writes).toEqual([])
        await quick.click()
      }
      if (entry === entries.NullCustom || entry === entries.NullSecond) {
        await expect(editor).toContainText("temporarily unavailable")
        await editor.screenshot({
          path: testInfo.outputPath("failed.png"),
          animations: "disabled",
        })
        expect(writes).toEqual([])
        expect(personalReads).toBe(entry === entries.NullCustom ? 1 : 2)
        await editor.getByRole("button", { name: /Retry|Try again/i }).click()
      }
      const name = editor.getByLabel(/Token Name/)
      if (entry === entries.Changed) {
        await expect(editor).toContainText("matches the group")
        await name.fill("Personal draft")
        events.push("account changed after editor")
        user.group = "base"
        await submit.click()
        await expect(editor.getByRole("alert")).toBeVisible()
        await expect(editor.getByRole("alert")).toContainText(
          "account group changed",
        )
        await expect(editor).not.toContainText("matches the group")
        await expect(name).toHaveValue("Personal draft")
      }
      await expect(submit).toBeDisabled()
      if (entry === entries.OptionsChange || entry === entries.EmptyDirectory) {
        await expect(editor.getByRole("alert")).toContainText(
          "None of the available groups",
        )
        await expect(
          editor.getByRole("combobox", { name: /Group/ }),
        ).toContainText("No options available")
        await expect(submit).toBeDisabled()
        await editor.screenshot({
          path: testInfo.outputPath("unavailable.png"),
          animations: "disabled",
        })
        await editor.getByRole("button", { name: "Cancel" }).click()
        await expect(editor).toHaveCount(0)
        expect(writes).toEqual([])
        await quick.click()
      }
      if (entry !== entries.Changed) {
        await expect(editor.getByRole("alert")).toContainText("Choose a group")
        await expect(
          editor.getByRole("combobox", { name: /Group/ }),
        ).toContainText("Select a group")
        await expect(name).toHaveValue("default key (auto)")
      }
      expect(writes).toEqual([])
      await editor.screenshot({
        path: testInfo.outputPath("choose.png"),
        animations: "disabled",
      })
      const captureNarrow = async (state: string) => {
        const viewport = page.viewportSize()!
        await page.setViewportSize({ width: 420, height: 844 })
        if (state === "other") {
          await expect(editor.getByRole("alert")).toBeInViewport({ ratio: 1 })
          await expect(submit).toBeInViewport({ ratio: 1 })
        }
        await expect
          .poll(() =>
            editor.evaluate(
              (node) =>
                node.scrollWidth <= node.clientWidth &&
                node.getBoundingClientRect().right <= innerWidth,
            ),
          )
          .toBe(true)
        await editor.screenshot({
          path: testInfo.outputPath(`${state}-narrow.png`),
          animations: "disabled",
        })
        await page.setViewportSize(viewport)
      }
      if (entry === entries.Changed || entry === entries.Card || sub)
        await captureNarrow("choose")
      await editor.getByRole("combobox", { name: /Group/ }).click()
      const option = page.getByRole("option")
      if (entry !== entries.Changed) await expect(option).toHaveCount(1)
      const match = option.filter({ hasText: sub ? "VIP" : "vip" })
      await expect(match).toHaveCount(1)
      await match.click()
      events.push(`selected=${target}`)
      await expect(editor.getByRole("alert")).toHaveCount(0)
      await expect(
        editor.getByRole("status").filter({ hasText: "matches the group" }),
      ).toBeVisible()
      await expect(name).toHaveValue(
        entry === entries.Changed
          ? "Personal draft"
          : pm
            ? "default key (auto)"
            : sub
              ? "VIP group (auto)"
              : "vip group (auto)",
      )
      await expect(submit).toBeEnabled()
      expect(writes).toEqual([])
      await editor.screenshot({
        path: testInfo.outputPath("chosen.png"),
        animations: "disabled",
      })
      if (limits) {
        await page.setViewportSize({ width: 1280, height: 720 })
        const toggle = editor.getByRole("switch", { name: /Model Limits/ })
        const warning = editor.getByRole("alert")
        const pick = async (id: string) => {
          await editor
            .getByPlaceholder(/^(Select models|Search\.\.\.)$/)
            .click()
          await page.getByRole("option", { name: id, exact: true }).click()
          await page.keyboard.press("Escape")
        }
        const checkDraft = async (state: string, excluded: boolean) => {
          const notice = excluded
            ? warning
            : editor
                .getByRole("status")
                .filter({ hasText: "matches the group" })
          await expect(notice).toBeVisible()
          if (excluded) {
            await expect(notice).toBeInViewport({ ratio: 1 })
            await expect(notice).toContainText("Add group-chat")
            await expect(notice).toContainText("turn off Model Limits")
            await expect(editor).not.toContainText("clear the list")
            await expect(editor).not.toContainText(
              "matches the group requirements",
            )
          } else await expect(warning).toHaveCount(0)
          await expect(submit).toBeEnabled()
          expect(writes).toEqual([])
          events.push(state + (excluded ? ": warning" : ": match"))
          await expect(submit).toBeInViewport({ ratio: 1 })
          await expect(toggle).toBeInViewport()
          await editor.screenshot({
            path: testInfo.outputPath(state + ".png"),
            animations: "disabled",
          })
          if (entry === entries.LimitsAddTarget && state !== "empty")
            await captureNarrow(state)
        }
        await expect(toggle).not.toBeChecked()
        events.push("off: match")
        await editor.getByText("Advanced Settings", { exact: true }).hover()
        await page.mouse.wheel(0, 900)
        await expect(toggle).toBeInViewport()
        await toggle.click()
        await checkDraft("empty", true)
        if (limits.models) {
          await pick("other")
          await checkDraft("other", true)
        }
        if (entry === entries.LimitsAddTarget) {
          await pick(model)
          await checkDraft("included", false)
        } else if (!limits.enabled) {
          await toggle.click()
          await checkDraft("disabled", false)
        }
      }
      await submit.click()
    }
    await expect.poll(() => writes).toEqual([target])
    if (site === SITE_TYPES.NEW_API) {
      expect(rows[0]).toMatchObject({
        model_limits_enabled: limits?.enabled ?? false,
        model_limits: limits?.models ?? "",
      })
      events.push(
        `limits=${rows[0]?.model_limits_enabled}, list=${rows[0]?.model_limits}`,
      )
    }
    if (entry === entries.Changed) expect(rows[0]?.name).toBe("Personal draft")
    if (pm) {
      // Model-key creation copies the secret before showing the one-time dialog.
      await expect.poll(() => readClipboardWrites(page)).toEqual([secret])
      await page.getByRole("button", { name: "Copy full key" }).click()
      await expect
        .poll(() => readClipboardWrites(page))
        .toEqual([secret, secret])
      await page.getByTestId("key-management-one-time-key-close-button").click()
    }
    const copy = dialog.getByRole("button", { name: "Copy Key", exact: true })
    if (limits && !limits.compatible) {
      await expect(dialog).toContainText("Key created, but no compatible key")
      await page.reload()
      await card.click()
      await expect(quick).toBeEnabled()
      await expect(copy).toHaveCount(0)
      expect(writes).toEqual([target])
      await dialog.screenshot({
        path: testInfo.outputPath("excluded.png"),
        animations: "disabled",
      })
      events.push("reopened without compatible key")
    } else {
      await expect(copy).toBeEnabled()
      await page.reload()
      await card.click()
      await expect(copy).toBeEnabled()
      await expect(
        dialog.getByRole("combobox", { name: "Compatible key" }),
      ).toContainText(String(target || "vip"))
      await dialog.screenshot({
        path: testInfo.outputPath("reopened.png"),
        animations: "disabled",
      })
      await copy.click()
      await expect.poll(() => readClipboardWrites(page)).toEqual([secret])
      expect(writes).toEqual([target])
      events.push("reopened and copied issued value")
    }
    await testInfo.attach("model-key-events", {
      body: JSON.stringify({ site, entry, events, writes }),
      contentType: "application/json",
    })
  })
}
