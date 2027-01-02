import { readFile, writeFile } from "node:fs/promises"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SUPPORTED_UI_LANGUAGES } from "~/constants/i18n"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import {
  ACCOUNT_MANAGEMENT_TEST_IDS,
  getAccountManagementListItemTestId,
} from "~/features/AccountManagement/testIds"
import en from "~/locales/en/accountDialog.json" with { type: "json" }
import zh from "~/locales/zh-CN/accountDialog.json" with { type: "json" }
import { CHECK_IN_EVIDENCE_SCAN_SESSION_TIMEOUT_MS } from "~/services/checkin/discovery/evidence/scanTypes"
import {
  CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
  CHECKIN_FEEDBACK_ISSUE_URL,
} from "~/services/checkin/feedback/githubIssue"
import { CHECKIN_FEEDBACK_TAB_HINT_PREFIX } from "~/services/core/storageKeys"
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
  expectPermissionOnboardingHidden,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import {
  readVisualThemeRoleColor,
  setVisualDarkMode,
} from "~~/e2e/utils/visualTheme"
import { createUiCapture } from "~~/scripts/cdp/ui-driver.mjs"
import { createDeferred } from "~~/tests/test-utils/deferred"

// Only the tab and runtime methods stubbed or read by this Chromium fixture.
type FeedbackApi = {
  tabs: { create: (properties: { url: string }) => Promise<{ id: number }> }
  runtime: {
    sendMessage: (message: {
      action: string
      url?: string
      hint?: { report: string; feedback: string }
    }) => Promise<{ success: boolean; presented?: boolean }>
  }
  storage: {
    session: { get: (keys: null) => Promise<Record<string, unknown>> }
  }
}
type FeedbackGlobals = { browser?: FeedbackApi; chrome: FeedbackApi }

for (const { width, language } of [
  { width: 1100, language: "en" },
  { width: 390, language: "en" },
  { width: 1100, language: "zh-CN" },
  { width: 390, language: "zh-CN" },
]) {
  const copy = (language === "en" ? en : zh).checkInFeedback
  test(`check-in feedback preserves account edits and exports clues at ${width}px (${language})`, async ({
    context,
    page,
    extensionId,
    extensionDir,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 850 })
    installExtensionPageGuards(page)
    await forceExtensionLanguage(page, language)
    await stubLlmMetadataIndex(context)
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            window.sessionStorage.setItem("feedback-copy", text)
          },
        },
      })
    })
    const baseUrl = "https://feedback.example.invalid"
    const siteHost = new URL(baseUrl).host
    const draftSiteName = "Unsaved account name"
    const getCapturedIssueUrl = () =>
      page.evaluate(() => sessionStorage.getItem("feedback-github-url"))
    const requests: string[] = []
    const pageNavigations: string[] = []
    await context.route(`${baseUrl}/**`, async (route) => {
      requests.push(
        `${route.request().method()} ${new URL(route.request().url()).pathname}`,
      )
      const path = new URL(route.request().url()).pathname
      if (route.request().isNavigationRequest()) pageNavigations.push(path)
      const isPage = path === "/" || path === "/console/personal"
      const cleared = (await route.request().allHeaders()).cookie?.includes(
        "cf_clearance=feedback-test",
      )
      if (isPage && !cleared)
        return route.fulfill({
          contentType: "text/html",
          body: '<html><title>Just a moment...</title><form id="challenge-form"></form><script>setTimeout(() => { document.cookie = "cf_clearance=feedback-test; path=/; SameSite=Lax"; location.reload() }, 750)</script></html>',
        })
      if (isPage)
        return route.fulfill({
          contentType: "text/html",
          body: '<html><script src="/app.js"></script></html>',
        })
      if (path.endsWith(".js") && !cleared)
        return route.fulfill({
          status: 403,
          body: "Page verification required",
        })
      if (path === "/app.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: `import("/active.js"); const optional = ["/unloaded.js"];`,
        })
      if (path === "/active.js")
        return route.fulfill({
          contentType: "text/javascript",
          body: `const routes = ['/custom/checkin?token=do-not-copy'];`,
        })
      return route.fulfill({
        contentType: "application/json",
        body: JSON.stringify({
          success: true,
          data: { enabled: true, checked_in_today: false },
        }),
      })
    })
    const serviceWorker = await getServiceWorker(context)
    await seedStoredAccounts(serviceWorker, [
      createStoredAccount({
        id: "feedback-account",
        site_name: "Feedback Account",
        site_url: baseUrl,
      }),
    ])
    await page.goto(
      `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.ACCOUNT}`,
    )
    await waitForExtensionRoot(page)
    await expectPermissionOnboardingHidden(page)
    const row = page
      .getByTestId(new RegExp(`^${getAccountManagementListItemTestId("")}`))
      .filter({ hasText: "Feedback Account" })
    await row.hover()
    await row
      .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowMoreActionsButton)
      .click()
    await page
      .getByRole("menuitem", {
        name: new RegExp(`${copy.feedback}|${copy.request}`),
      })
      .click()
    let feedback = page.getByRole("dialog", {
      name: copy.title,
      exact: true,
    })
    await expect(feedback.getByLabel(copy.notes)).toBeVisible()
    await feedback
      .getByLabel(copy.notes)
      .fill("Website check-in works; extension cannot detect it.")
    await expect(feedback.getByText(copy.scanCompleted)).toBeVisible({
      timeout: CHECK_IN_EVIDENCE_SCAN_SESSION_TIMEOUT_MS + 1000,
    })
    await feedback.getByText(copy.preview, { exact: true }).click()
    await expect(
      feedback
        .getByTestId("checkin-feedback-preview")
        .getByRole("heading", { name: copy.reportProblem }),
    ).toBeVisible()
    const report = await feedback.getByLabel(copy.fullReport).inputValue()
    await writeFile(testInfo.outputPath("feedback-report.md"), report, "utf8")
    expect(report).toContain("route_hint: /custom/checkin")
    expect(pageNavigations).toContain("/console/personal")
    expect(requests).not.toContain("GET /unloaded.js")
    expect(report).not.toContain("do-not-copy")
    expect(report).not.toContain("e2e-token")
    await feedback.getByRole("button", { name: copy.copy, exact: true }).click()
    expect(
      await page.evaluate(() => sessionStorage.getItem("feedback-copy")),
    ).toBe(report)
    // Record the browser API boundary without contacting GitHub or relying on login redirects.
    await page.evaluate(() => {
      const api =
        (globalThis as unknown as FeedbackGlobals).browser ??
        (globalThis as unknown as FeedbackGlobals).chrome
      api.tabs.create = async (properties: { url: string }) => {
        sessionStorage.setItem("feedback-github-url", properties.url)
        return { id: 12345, ...properties }
      }
    })
    await feedback.getByRole("button", { name: copy.open }).click()
    await expect.poll(getCapturedIssueUrl).not.toBeNull()
    const issueUrl = await getCapturedIssueUrl()
    const issueParams = new URL(issueUrl!).searchParams
    const browserInfo = issueParams.get("browser-info")
    expect(browserInfo).toMatch(/^(Chrome|Chromium|Headless Chrome) \d+/)
    expect(report).toContain(`browser: ${browserInfo}`)
    expect(issueParams.get("summary")).toBe(
      "Website check-in works; extension cannot detect it.",
    )
    expect(issueParams.get("title")).toBe(
      `${copy.issueTitle} ${siteHost} · Website check-in works; extension cannot detect it.`,
    )
    expect(issueParams.get("site-url")).toBe(baseUrl)
    const issueFeedback = issueParams.get("feedback")!
    expect(issueFeedback).not.toContain(
      "Website check-in works; extension cannot detect it.",
    )
    expect(issueFeedback).not.toContain(`## ${copy.reportSite}`)
    expect(issueFeedback).toContain("route_hint: /custom/checkin")
    expect(report).toContain(issueFeedback)
    const exitSample = await feedback.evaluate(async (dialog) => {
      return new Promise<{
        duration: number
        opacity: number
        connected: boolean
      }>((resolve, reject) => {
        const timeout = window.setTimeout(
          () => reject(new Error("Feedback exit fade did not start")),
          2000,
        )
        dialog.addEventListener("animationstart", (event) => {
          if (
            event.target !== dialog ||
            (event as AnimationEvent).animationName !== "fadeOut"
          )
            return
          const animation = dialog
            .getAnimations()
            .find(
              (item) =>
                item instanceof CSSAnimation &&
                item.animationName === "fadeOut",
            )!
          animation.pause()
          const duration = Number(
            animation.effect!.getComputedTiming().duration,
          )
          animation.currentTime = duration / 2
          const sample = {
            duration,
            opacity: Number(getComputedStyle(dialog).opacity),
            connected: dialog.isConnected,
          }
          animation.play()
          window.clearTimeout(timeout)
          resolve(sample)
        })
        dialog
          .querySelector<HTMLButtonElement>(
            'button[aria-label="Close"], button[aria-label="关闭"]',
          )!
          .click()
      })
    })
    expect(exitSample.duration).toBe(120)
    expect(exitSample.connected).toBe(true)
    expect(exitSample.opacity).toBeGreaterThan(0)
    expect(exitSample.opacity).toBeLessThan(1)
    await expect(feedback).toBeHidden()
    await row.hover()
    await row.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.rowEditButton).click()
    const editor = page.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.accountDialog)
    await editor
      .getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput)
      .fill(draftSiteName)
    const section = editor.getByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.accountFormSectionCheckIn,
    )
    const requestButton = section.getByRole("button", {
      name: copy.feedback,
      exact: true,
    })
    if (!(await requestButton.isVisible()))
      await section
        .getByRole("button", { name: language === "en" ? /Check-in/i : /签到/ })
        .first()
        .click()
    await page.emulateMedia({ reducedMotion: "reduce" })
    await section.screenshot({
      path: testInfo.outputPath("checkin-settings.png"),
      animations: "disabled",
    })
    await requestButton.click()
    feedback = page.getByRole("dialog", {
      name: copy.title,
      exact: true,
    })
    await expect(feedback.getByLabel(copy.notes)).toHaveValue("")
    await feedback.getByLabel(copy.notes).fill("Second report")
    await expect(
      feedback.getByRole("button", { name: copy.open }),
    ).toBeInViewport()
    const bounds = await feedback.boundingBox()
    expect(bounds?.width).toBeLessThanOrEqual(width)
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath(`feedback-${language}-${width}.png`),
    })
    const addressSwitch = feedback.getByRole("switch", {
      name: copy.includeAddress,
    })
    await addressSwitch.click()
    await expect(addressSwitch).not.toBeChecked()
    await expect(
      feedback.getByText(copy.titleSiteName.replace("{{name}}", draftSiteName)),
    ).toBeVisible()
    const capture = createUiCapture({ page, directory: testInfo.outputDir })
    await capture(`feedback-site-name-${language}-${width}.png`, feedback)
    await feedback.getByRole("button", { name: copy.open }).click()
    await expect
      .poll(async () => {
        const capturedUrl = await getCapturedIssueUrl()
        if (!capturedUrl) return null
        const params = new URL(capturedUrl).searchParams
        return { title: params.get("title"), siteUrl: params.get("site-url") }
      })
      .toEqual({
        title: `${copy.issueTitle} ${draftSiteName} · Second report`,
        siteUrl: null,
      })
    await addressSwitch.click()
    await feedback.getByText(copy.preview, { exact: true }).click()
    await expect(
      feedback.getByText(copy.titlePreview, { exact: true }),
    ).toBeVisible()
    const titlePreview = feedback.getByText(
      `${copy.issueTitle} ${siteHost} · Second report`,
      { exact: true },
    )
    await expect(titlePreview).toBeVisible()
    await titlePreview.scrollIntoViewIfNeeded()
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath(`feedback-preview-${language}-${width}.png`),
    })
    const renderedReport = feedback.getByTestId("checkin-feedback-preview")
    const diagnosticSummary = renderedReport.getByText(copy.details, {
      exact: true,
    })
    await diagnosticSummary.focus()
    await page.keyboard.press("Enter")
    await expect(diagnosticSummary).toBeFocused()
    const diagnostics = renderedReport
      .locator("pre")
      .filter({ hasText: "app: " })
    await expect(diagnostics).toBeVisible()
    await renderedReport.getByText(copy.clues, { exact: true }).click()
    const clues = renderedReport
      .locator("pre")
      .filter({ hasText: "GET /api/status:" })
    await expect(clues).toBeVisible()
    await expect(renderedReport.locator("pre")).toHaveCount(2)
    await feedback.getByLabel(copy.notes).fill("Revised report")
    await expect(diagnostics).toBeVisible()
    await clues.scrollIntoViewIfNeeded()
    await feedback.screenshot({
      path: testInfo.outputPath(`markdown-report-${language}-${width}.png`),
      animations: "disabled",
    })
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath(`feedback-report-${language}-${width}.png`),
    })
    if (language === "zh-CN") {
      for (const dark of [false, true]) {
        await setVisualDarkMode(page, dark)
        const background = await readVisualThemeRoleColor(page, "--muted")
        const color = await readVisualThemeRoleColor(page, "--foreground")
        for (const block of [diagnostics, clues]) {
          await expect(block).toHaveCSS("background-color", background)
          await expect(block.locator("code")).toHaveCSS("color", color)
        }
        if (dark)
          await page.screenshot({
            animations: "disabled",
            path: testInfo.outputPath(`feedback-dark-${width}.png`),
          })
      }
      await setVisualDarkMode(page, false)
    }
    await feedback.getByLabel(copy.notes).fill("Long report ".repeat(800))
    await expect(
      feedback.getByRole("button", { name: copy.copyAndOpen }),
    ).toBeInViewport()
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath(`feedback-long-${language}-${width}.png`),
    })
    await page.evaluate(() => sessionStorage.removeItem("feedback-github-url"))
    await expect(
      feedback.getByRole("button", { name: copy.copy, exact: true }),
    ).toHaveCount(0)
    // Exercise the actual extension UI, worker and content script together.
    // Only the GitHub document and outbound clipboard are controlled here.
    if (language === "zh-CN") {
      // The new tab reads extension preferences, not the options page's localStorage.
      await seedUserPreferences(serviceWorker, { language })
      const gate = createDeferred<void>()
      let delay = false
      await context.route("https://github.com/**", async (route) => {
        if (delay) await gate.promise
        await route.fulfill({
          contentType: "text/html",
          body: `<meta charset="utf-8"><label for="feedback">Problem description or extension feedback / 问题描述或扩展反馈</label><textarea id="feedback"></textarea>
            <script>
              // Even a controlled mirror can be silently reset during restoration.
              const editor = document.getElementById("feedback")
              editor.addEventListener("input", () => {
                editor.defaultValue = editor.value
                if (editor.dataset.reset) return
                setTimeout(() => {
                  editor.value = ""
                  editor.dataset.reset = "yes"
                }, 1000)
              })
            </script>`,
        })
      })
      const newTab = context.waitForEvent("page")
      await feedback.getByRole("button", { name: copy.copyAndOpen }).click()
      const github = await newTab
      const copied = await page.evaluate(() =>
        sessionStorage.getItem("feedback-copy"),
      )
      expect(copied).toContain("Long report ".repeat(800))
      await expect(github.locator("textarea#feedback")).toHaveAttribute(
        "data-reset",
        "yes",
      )
      await expect(
        github
          .locator("all-api-hub-redemption-toast")
          .getByText(copy.githubFilled),
      ).toBeVisible()
      await expect(github.locator("textarea#feedback")).toHaveValue(copied!)
      await expect(
        github
          .locator("all-api-hub-redemption-toast")
          .getByText(copy.githubUndo),
      ).toBeVisible()
      await captureVisualViews({
        page: github,
        ready: github.locator("textarea#feedback"),
        extensionDir,
        id: `github-recovered-${width}`,
      })
      await expect(feedback.getByText(copy.paste)).toBeVisible()
      await expect(
        feedback.getByRole("button", { name: copy.copyAndOpen }),
      ).toBeEnabled()
      expect(new URL(github.url()).searchParams.get("site-url")).toBe(baseUrl)
      await github.close()
      // Keep the host pending until the extension has stopped waiting for it.
      delay = true
      const lateTab = context.waitForEvent("page")
      await feedback.getByRole("button", { name: copy.copyAndOpen }).click()
      const late = await lateTab
      try {
        await expect(
          feedback.getByRole("button", { name: copy.githubRecopy }),
        ).toBeVisible({ timeout: 15000 })
      } finally {
        gate.resolve()
      }
      await expect(late.locator("textarea#feedback")).toHaveAttribute(
        "data-reset",
        "yes",
      )
      await expect(late.locator("textarea#feedback")).toHaveValue(copied!)
      await captureVisualViews({
        page,
        ready: feedback,
        extensionDir,
        id: `feedback-timeout-${width}`,
      })
      await expect(feedback.getByText(copy.paste)).toBeVisible()
      await expect(feedback.getByText(copy.githubHint)).toHaveCount(0)
      await late.close()
      await page.evaluate(() => sessionStorage.removeItem("feedback-copy"))
      await feedback.getByRole("button", { name: copy.githubRecopy }).click()
      expect(
        await page.evaluate(() => sessionStorage.getItem("feedback-copy")),
      ).toBe(copied)
    }
    await page.evaluate((openFeedbackAction) => {
      const api =
        (globalThis as unknown as FeedbackGlobals).browser ??
        (globalThis as unknown as FeedbackGlobals).chrome
      const send = api.runtime.sendMessage.bind(api.runtime)
      api.runtime.sendMessage = async (message: {
        action: string
        url?: string
      }) => {
        if (message.action === openFeedbackAction) {
          if (
            !sessionStorage
              .getItem("feedback-copy")
              ?.includes("Long report ".repeat(800))
          )
            throw new Error("Navigated before copying the report")
          sessionStorage.setItem("feedback-github-url", message.url!)
          if (sessionStorage.getItem("feedback-retry")) {
            return { success: true, presented: true }
          }
          return { success: true, presented: false }
        }
        return send(message)
      }
    }, RuntimeActionIds.OpenCheckInFeedbackIssue)
    await feedback.getByRole("button", { name: copy.copyAndOpen }).click()
    await expect(
      feedback.getByRole("button", { name: copy.copy, exact: true }),
    ).toHaveCount(0)
    await expect.poll(getCapturedIssueUrl).not.toBeNull()
    await expect(feedback.getByText(copy.githubHint)).toBeVisible()
    await expect(
      feedback.getByRole("button", { name: copy.githubRecopy }),
    ).toBeInViewport()
    await page.screenshot({
      animations: "disabled",
      path: testInfo.outputPath(`feedback-paste-${language}-${width}.png`),
    })
    const longIssueUrl = new URL((await getCapturedIssueUrl())!)
    expect(longIssueUrl.searchParams.get("template")).toBe(
      "checkin_adaptation.yml",
    )
    expect(longIssueUrl.searchParams.has("feedback")).toBe(false)
    expect(longIssueUrl.searchParams.get("site-url")).toBe(baseUrl)
    expect(longIssueUrl.searchParams.get("summary")).toHaveLength(300)
    expect(longIssueUrl.searchParams.get("extension-version")).toBeTruthy()
    expect(
      await page.evaluate(() => sessionStorage.getItem("feedback-copy")),
    ).toContain("Long report ".repeat(800))

    await page.evaluate(() => {
      sessionStorage.setItem("feedback-retry", "true")
      sessionStorage.removeItem("feedback-copy")
    })
    await feedback.getByRole("button", { name: copy.githubRetry }).click()
    await expect(feedback.getByText(copy.paste)).toBeVisible()
    await expect(
      feedback.getByRole("button", { name: copy.copyAndOpen }),
    ).toBeEnabled()

    await page.keyboard.press("Escape")
    await expect(
      editor.getByTestId(ACCOUNT_MANAGEMENT_TEST_IDS.siteNameInput),
    ).toHaveValue(draftSiteName)
    expect(requests.every((request) => request.startsWith("GET "))).toBe(true)
  })
}

test.describe("GitHub check-in composer", () => {
  test.use({ locale: "zh-CN" })

  function pendingReports(
    worker: Awaited<ReturnType<typeof getServiceWorker>>,
  ) {
    return worker.evaluate(async (prefix) => {
      const api =
        (globalThis as unknown as FeedbackGlobals).browser ??
        (globalThis as unknown as FeedbackGlobals).chrome
      return Object.keys(await api.storage.session.get(null)).filter((key) =>
        key.startsWith(prefix),
      ).length
    }, CHECKIN_FEEDBACK_TAB_HINT_PREFIX)
  }

  test("respects user edits across remounts and reloads", async ({
    context,
    page,
    extensionId,
    extensionDir,
  }) => {
    installExtensionPageGuards(page)
    await forceExtensionLanguage(page, "zh-CN")
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    const copy = zh.checkInFeedback
    const report = "A".repeat(4316) + "删" + "B".repeat(4316)
    const url =
      CHECKIN_FEEDBACK_ISSUE_URL +
      "?template=" +
      CHECKIN_FEEDBACK_ISSUE_TEMPLATE
    await context.route("https://github.com/**", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<!doctype html><meta charset="utf-8"><react-app class="loaded">
        <textarea id="feedback" rows="10" cols="60"></textarea></react-app>
        <script>
          window.__lastFeedbackPaste = null
          document.addEventListener("paste", (event) => {
            if (event.target instanceof HTMLTextAreaElement) {
              window.__lastFeedbackPaste =
                event.clipboardData?.getData("text/plain") ?? null
            }
          }, true)
          document.addEventListener("input", ({target, inputType}) => {
            if (inputType) target.dataset.inputType = inputType
            if (!target.dataset.retry) target.defaultValue = target.value
            if (!target.value) target.replaceWith(target.cloneNode(true))
          })
        </script>`,
      }),
    )
    await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
    await waitForExtensionRoot(page)
    const edits = ["edit", "paste", "paste-notes", "history-undo"]
    for (const action of ["clear", "undo", ...edits, "retry", "replace"]) {
      const [tab] = await Promise.all([
        context.waitForEvent("page"),
        page.evaluate(
          async ({ action, url, report }) => {
            const api = (globalThis as unknown as FeedbackGlobals).chrome
            return api.runtime.sendMessage({
              action,
              url,
              hint: { report, feedback: report },
            })
          },
          { action: RuntimeActionIds.OpenCheckInFeedbackIssue, url, report },
        ),
      ])
      const hint = tab.locator("all-api-hub-redemption-toast")
      const editor = tab.locator("#feedback")
      await tab.emulateMedia({ reducedMotion: "reduce" })
      await expect(hint.getByText(copy.githubFilled)).toBeVisible()
      await expect(editor).toHaveValue(report)
      if (action === "replace") {
        await editor.press("Control+a")
        await editor.pressSequentially("my draft")
        await expect(hint.getByText(copy.githubDraft)).toBeVisible()
        await expect.poll(() => pendingReports(worker)).toBe(1)
        await hint.getByText(copy.githubAppend, { exact: true }).click()
        await expect(editor).toHaveValue("my draft\n\n---\n\n" + report)
        await hint.getByText(copy.githubUndoAppend).click()
        await expect(editor).toHaveValue("my draft")
      } else if (edits.includes(action)) {
        await editor.focus()
        const text = action === "paste-notes" ? report + " notes" : report
        if (action === "history-undo") {
          await editor.press("Control+a")
          await editor.press("d")
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await editor.press("Control+z")
          await expect(editor).toHaveAttribute("data-input-type", "historyUndo")
        } else if (action.startsWith("paste")) {
          await editor.press("Control+a")
          // Linux Chromium can replace the native clipboard from the selected
          // text when Control+A runs, so write the requested text afterward.
          await tab.evaluate(
            (value) => navigator.clipboard.writeText(value),
            text,
          )
          await editor.press("Control+v")
          await expect(editor).toHaveAttribute(
            "data-input-type",
            "insertFromPaste",
          )
          if (action === "paste-notes") {
            await expect
              .poll(() =>
                tab.evaluate(
                  () =>
                    (
                      window as Window & {
                        __lastFeedbackPaste?: string | null
                      }
                    ).__lastFeedbackPaste ?? null,
                ),
              )
              .toBe(text)
            expect(text).toHaveLength(8639)
            expect(text.slice(-6)).toBe(" notes")
            const textareaReadback = await editor.inputValue()
            expect(textareaReadback).toHaveLength(8639)
            expect(textareaReadback.slice(-6)).toBe(" notes")
          }
        }
        await expect(editor).toHaveValue(text)
        await editor.evaluate((el: HTMLTextAreaElement) =>
          el.setSelectionRange(4316, 4317),
        )
        await editor.press("Backspace")
        await expect(editor).toHaveValue(text.replace("删", ""))
        await expect(hint.getByText(copy.githubUndo)).toHaveCount(0)
        await expect
          .soft(hint.getByText(copy.githubAppend, { exact: true }))
          .toHaveCount(0, { timeout: 500 })
      } else if (action === "retry") {
        await editor.evaluate((el) => {
          const next = document.createElement("textarea")
          next.id = "feedback"
          next.dataset.retry = "true"
          el.replaceWith(next)
        })
        await expect(editor).toHaveValue(report)
        await hint.getByText(copy.githubLocate).click()
        await expect.soft(editor).toBeFocused({ timeout: 500 })
        await hint.getByText(copy.githubUndo).click()
      } else if (action === "clear") {
        await editor.fill("")
      } else {
        await hint.getByText(copy.githubUndo).click()
      }
      if (!edits.includes(action) && action !== "replace")
        await expect.soft(editor).toHaveValue("", { timeout: 500 })
      await expect.soft
        .poll(() => pendingReports(worker), { timeout: 1500 })
        .toBe(0)
      await captureVisualViews({
        page: tab,
        ready: editor,
        extensionDir,
        id: `lifecycle-${action}`,
      })
      await tab.reload()
      await expect(editor).toBeVisible()
      // A fresh composer is immediately ready. Wait past the old auto-write
      // path even when the correct result is an absence of events.
      await expect
        .poll(async () => tab.evaluate(() => performance.now()))
        .toBeGreaterThan(2500)
      expect.soft((await editor.inputValue()).length).toBe(0)
      await tab.close()
    }
  })
  for (const width of [1100, 390]) {
    test(`assists a single authorized tab through login and protects drafts at ${width}px`, async ({
      context,
      page,
      extensionId,
      extensionDir,
    }) => {
      const composer =
        CHECKIN_FEEDBACK_ISSUE_URL +
        "?template=" +
        CHECKIN_FEEDBACK_ISSUE_TEMPLATE
      const copy = zh.checkInFeedback
      const feedback = "签到诊断\n" + "候选方式、执行和刷新提示。".repeat(65)
      const report = "站点 example.com\n" + feedback
      installExtensionPageGuards(page)
      await forceExtensionLanguage(page, "zh-CN")
      await stubLlmMetadataIndex(context)
      const worker = await getServiceWorker(context)
      const pending = () => pendingReports(worker)
      await context.route("https://github.com/**", async (route) => {
        const url = new URL(route.request().url())
        if (!route.request().isNavigationRequest()) return route.abort()
        if (url.pathname === "/login")
          return route.fulfill({
            contentType: "text/html",
            body: `<a href="${composer}&mode=empty">Continue after login</a>`,
          })
        const mode = url.searchParams.get("mode")
        if (mode === "login")
          return route.fulfill({
            contentType: "text/html",
            body: '<script>location.replace("/login")</script>',
          })
        // The live /issues/new form has no react-app ancestor. Its controlled
        // textarea mirrors accepted input back into defaultValue.
        const field =
          '<textarea aria-labelledby="generated-label">' +
          (mode?.startsWith("draft-")
            ? "网页签到正常，扩展提示需要登录。"
            : "") +
          "</textarea>"
        return route.fulfill({
          contentType: "text/html",
          body: `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>
   body{margin:0 auto;max-width:820px;padding:200px 22px 28px;color:#1f2328;font:14px system-ui}textarea{display:block;width:100%;box-sizing:border-box;border:1px solid #bbb;border-radius:6px;padding:10px;margin:8px 0 16px;font:14px system-ui}textarea[aria-labelledby]{height:190px}label{font-weight:600}button{background:#1f883d;border:0;color:white;padding:8px 16px;border-radius:6px}
   </style><h2>New issue · GitHub fixture</h2><form>
    <label>Brief summary / 简短摘要<textarea>扩展提示需要登录</textarea></label>
    <label for="generated-wrapper" id="generated-label"><span>Problem description or extension feedback / 问题描述或扩展反馈</span><span>*</span></label>
    ${field}${mode === "ambiguous" ? field : ""}
    <label>Steps and observed results (optional) / 操作步骤与实际结果（选填）<textarea></textarea></label>
    <button>Submit new issue</button></form>
    <script>
    document.querySelector("form").onsubmit=e=>{e.preventDefault();document.body.dataset.submitted="yes"}
    const editor=document.querySelector("textarea[aria-labelledby]")
    if ("${mode}"==="draft") setTimeout(() => {
      editor.value="网页签到正常，扩展提示需要登录。"
    }, 1650)
    let changes=0
    editor.oninput=()=>{document.body.dataset.inputs=String(++changes)
      if("${mode}"==="reject") editor.value=editor.value.slice(0,5)
      else if("${mode}"==="reset-twice") {
        editor.defaultValue=editor.value
        setTimeout(()=>{editor.value=""},350)
      }
      else if("${mode}"==="remount") {
        editor.defaultValue=editor.value
        setTimeout(()=>{
          const replacement=editor.cloneNode()
          replacement.defaultValue=editor.value
          replacement.dataset.remounted="yes"
          editor.replaceWith(replacement)
        },300)
      }
      else if("${mode}"==="takeover") {
        if(changes===1) setTimeout(()=>{
          editor.value+=" + my notes"
          editor.dispatchEvent(new Event("input", { bubbles:true }))
        },650)
      }
      else editor.defaultValue=editor.value
    }
    editor.onchange=()=>document.body.dataset.changed="yes"
    </script></html>`,
        })
      })
      await page.goto(`chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}`)
      await waitForExtensionRoot(page)
      const unrelated = await context.newPage()
      await unrelated.goto(composer + "&mode=empty")
      await expect(
        unrelated.locator("all-api-hub-redemption-toast"),
      ).toHaveCount(0)
      await expect(unrelated.locator("textarea[aria-labelledby]")).toHaveValue(
        "",
      )
      await unrelated.close()
      for (const mode of [
        "draft-list",
        "draft-template",
        "draft-other-site",
        "draft",
        "ambiguous",
        "reject",
        "remount",
        "takeover",
        "reset-twice",
        "login",
      ]) {
        const newTab = context.waitForEvent("page", { timeout: 15000 })
        const opening = page.evaluate(
          async ({ action, url, report, feedback }) => {
            const api =
              (globalThis as unknown as FeedbackGlobals).browser ??
              (globalThis as unknown as FeedbackGlobals).chrome
            return await api.runtime.sendMessage({
              action,
              url,
              hint: { report, feedback },
            })
          },
          {
            action: RuntimeActionIds.OpenCheckInFeedbackIssue,
            url: composer + "&mode=" + mode,
            report,
            feedback,
          },
        )
        const [github, ack] = await Promise.all([newTab, opening])
        await github.setViewportSize({ width, height: 850 })
        await github.emulateMedia({ reducedMotion: "reduce" })
        const hint = github.locator("all-api-hub-redemption-toast")
        const editor = github.locator("textarea[aria-labelledby]").first()
        const capture = async (name: string) => {
          await expect(hint.locator("section")).toBeVisible()
          await captureVisualViews({
            page: github,
            ready: hint.locator("section"),
            extensionDir,
            id: `github-${name}-${width}`,
          })
        }
        if (mode === "login") {
          await expect(github.getByText("Continue after login")).toBeVisible()
          await expect(hint).toHaveCount(0)
          await expect.poll(pending).toBe(1)
          await github.getByText("Continue after login").click()
        }
        expect(ack.success).toBe(true)
        if (mode !== "login") expect(ack.presented).toBe(true)
        if (mode === "login") {
          await page.close()
          await expect(hint.getByText(copy.githubFilled)).toBeVisible()
          await expect(editor).toHaveValue(feedback)
          await expect(github.locator("body").first()).toHaveAttribute(
            "data-inputs",
            "1",
          )
          await expect(github.locator("body").first()).toHaveAttribute(
            "data-changed",
            "yes",
          )
          await expect.poll(pending).toBe(0)
          await capture("filled")
          await hint.getByText(copy.githubLocate).click()
          await expect(editor).toBeFocused()
          await editor.fill("my revision")
          await expect(hint.getByText(copy.githubUndo)).toHaveCount(0)
          await capture("edited")
          await github.evaluate(() =>
            history.pushState({}, "", "/qixing-jk/all-api-hub/issues/123"),
          )
          await expect(hint.getByText(copy.githubFilled)).toHaveCount(0)
        } else if (mode === "remount" || mode === "takeover") {
          const edited = mode === "takeover"
          await expect(hint.getByText(copy.githubFilled)).toBeVisible()
          if (!edited)
            await expect(editor).toHaveAttribute("data-remounted", "yes")
          await expect(editor).toHaveValue(
            edited ? feedback + " + my notes" : feedback,
          )
          await expect(hint.getByText(copy.githubUndo)).toHaveCount(
            edited ? 0 : 1,
          )
          await expect.poll(pending).toBe(0)
          await hint.getByText(copy.githubLocate).click()
          await expect(editor).toBeFocused()
          await capture(mode)
          if (!edited) {
            await hint.getByText(copy.githubUndo).click()
            await expect(editor).toHaveValue("")
            await expect(hint.getByText(copy.githubHintTitle)).toBeVisible()
          }
        } else if (mode.startsWith("draft-")) {
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await github.reload()
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await expect.poll(pending).toBe(1)
          if (mode === "draft-list") {
            await github.evaluate(() =>
              history.pushState({}, "", "/qixing-jk/all-api-hub/issues"),
            )
          } else if (mode === "draft-other-site") {
            await github.evaluate(() =>
              history.pushState(
                {},
                "",
                location.href + "&site-url=other.example",
              ),
            )
          } else {
            await github.goto(
              composer.replace(CHECKIN_FEEDBACK_ISSUE_TEMPLATE, "other.yml"),
            )
          }
          await expect(hint.locator("section")).toHaveCount(0)
          await expect.poll(pending).toBe(0)
          await github.goto(composer)
          await expect.poll(pending).toBe(0)
          await expect(editor).toHaveValue("")
          await expect(hint.locator("section")).toHaveCount(0)
          await captureVisualViews({
            page: github,
            ready: editor,
            extensionDir,
            id: `github-${mode}-${width}`,
          })
        } else if (mode === "draft") {
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await expect(github.locator("body").first()).not.toHaveAttribute(
            "data-inputs",
            /.+/,
          )
          const draft = "网页签到正常，扩展提示需要登录。"
          await expect(editor).toHaveValue(draft)
          await capture("draft")
          await hint
            .getByRole("button", { name: copy.githubAppend, exact: true })
            .click()
          await expect(hint.getByText(copy.githubAppended)).toBeVisible()
          await expect(hint.getByText(copy.githubAppendedHint)).toBeVisible()
          await expect(editor).toHaveValue(draft + "\n\n---\n\n" + feedback)
          await capture("appended")
          if (width === 390) {
            // Reuse the mounted notice to exercise all locales at the narrowest
            // supported test width without launching more extension contexts.
            await github.setViewportSize({ width: 360, height: 850 })
            for (const language of SUPPORTED_UI_LANGUAGES) {
              const resource: typeof zh = JSON.parse(
                await readFile(
                  `src/locales/${language}/accountDialog.json`,
                  "utf8",
                ),
              )
              await seedUserPreferences(worker, { language })
              const notice = hint.getByRole("region", {
                name: resource.checkInFeedback.githubAppended,
              })
              await expect(notice).toBeVisible()
              const actions = notice.locator("footer button")
              await expect(actions).toHaveCount(3)
              await captureVisualViews({
                page: github,
                ready: notice,
                captureTarget: notice,
                extensionDir,
                id: `github-actions-${language}-360`,
                useConfiguredViews: false,
              })
              const layout = await actions.evaluateAll((buttons) =>
                buttons.map((button) => ({
                  top: button.getBoundingClientRect().top,
                  clipped: button.scrollWidth > button.clientWidth,
                })),
              )
              expect
                .soft(layout, language)
                .toEqual(Array(3).fill({ top: layout[0]!.top, clipped: false }))
            }
            await seedUserPreferences(worker, { language: "zh-CN" })
            await github.setViewportSize({ width, height: 850 })
          }
          await hint
            .getByRole("button", { name: copy.githubUndoAppend, exact: true })
            .click()
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await expect(editor).toHaveValue(draft)
          await capture("undo")
          await hint
            .getByRole("button", { name: copy.githubAppend, exact: true })
            .click()
          await expect(editor).toHaveValue(draft + "\n\n---\n\n" + feedback)
          await hint
            .getByRole("button", { name: copy.githubUndoAppend, exact: true })
            .click()
          await expect(editor).toHaveValue(draft)
          await expect(hint.getByText(copy.githubDraft)).toBeVisible()
          await hint.getByText(copy.githubAppend, { exact: true }).click()
          await expect(hint.getByText(copy.githubAppended)).toBeVisible()
          await editor.evaluate((field: HTMLTextAreaElement) => {
            const appended = field.value
            field.addEventListener(
              "input",
              () => {
                field.value = appended
              },
              { once: true },
            )
          })
          await hint.getByText(copy.githubUndoAppend, { exact: true }).click()
          await expect(hint.getByText(copy.githubUndoFailedHint)).toBeVisible()
          await expect(editor).toHaveValue(draft + "\n\n---\n\n" + feedback)
          await expect(hint.getByText(copy.githubHint)).toHaveCount(0)
          await hint.getByText(copy.githubLocate).click()
          await expect(editor).toBeFocused()
          await capture("undo-failed")
        } else {
          await expect(
            hint.getByText(copy.githubHint, { exact: true }),
          ).toBeVisible()
          await expect(editor).toHaveValue("")
          if (mode === "reset-twice") {
            await expect(github.locator("body[data-inputs]")).toHaveAttribute(
              "data-inputs",
              "2",
            )
            await expect.poll(pending).toBe(1)
          }
          await capture(mode)
          if (mode === "ambiguous") {
            await github.reload()
            await expect(hint.getByText(copy.githubHintTitle)).toBeVisible()
            await hint.evaluate((element) => element.remove())
            await expect(hint.getByText(copy.githubHintTitle)).toBeVisible()
          }
          await hint.getByText(copy.githubRecopy).click()
          await expect(hint.getByText(copy.copied)).toBeVisible()
          await hint.getByRole("button", { name: "关闭", exact: true }).click()
          await expect(hint.locator("section")).toHaveCount(0)
          await expect.poll(pending).toBe(0)
        }
        await expect(github.locator("textarea").first()).toHaveValue(
          "扩展提示需要登录",
        )
        await expect(github.locator("body").first()).not.toHaveAttribute(
          "data-submitted",
          "yes",
        )
        await github.close()
      }
    })
  }
})
