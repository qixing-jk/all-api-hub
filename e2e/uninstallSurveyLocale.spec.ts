import path from "node:path"
import { expect, test } from "@playwright/test"

import { SUPPORTED_UI_LANGUAGES } from "~/constants/i18n"

const surveyUrl = "https://all-api-hub.invalid/uninstall.html"
const surveyPage = path.resolve("docs/docs/.vuepress/public/uninstall.html")

test.use({ locale: "en-US" })

test.beforeEach(async ({ page }) => {
  await page.route(`${surveyUrl}*`, (route) =>
    route.fulfill({
      path: surveyPage,
      contentType: "text/html; charset=utf-8",
    }),
  )
})

test("accepts every supported app language on the uninstall survey", async ({
  page,
}) => {
  await page.goto(surveyUrl)
  const selector = page.getByRole("combobox")
  const languages = await selector
    .getByRole("option")
    .evaluateAll((options) =>
      options.map((option) => (option as HTMLOptionElement).value).sort(),
    )
  expect(languages).toEqual([...SUPPORTED_UI_LANGUAGES].sort())

  for (const language of SUPPORTED_UI_LANGUAGES) {
    await page.goto(`${surveyUrl}?lang=${language}`)
    await expect(page.locator("html")).toHaveAttribute("lang", language)
    await expect(selector).toHaveValue(language)
    await expect(page.getByRole("radio")).toHaveCount(9)
  }

  for (const alias of ["ru-RU", "ru_BY"]) {
    await page.goto(`${surveyUrl}?lang=${alias}`)
    await expect(selector).toHaveValue("ru")
  }
})

test("remembers Russian and renders the Russian feedback confirmation", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(surveyUrl)
  await page.getByRole("combobox", { name: "Language" }).selectOption("ru")
  await expect(page.getByRole("combobox", { name: "Язык" })).toHaveValue("ru")
  await expect(page.getByRole("heading")).toHaveText(
    "Почему вы удалили All API Hub?",
  )
  await page.screenshot({
    path: testInfo.outputPath("russian-survey-desktop.png"),
    animations: "disabled",
    fullPage: true,
  })

  await page.goto(`${surveyUrl}?lang=en`)
  await expect(page.locator("html")).toHaveAttribute("lang", "ru")
  const submit = page.getByRole("button", { name: "Отправить отзыв" })
  await expect(submit).toBeDisabled()
  const reason = page.getByRole("radio", {
    name: "Перешёл на другой инструмент",
  })
  await expect(reason).toHaveValue("switched_alternative")
  await reason.check()
  await submit.click()
  await expect(page.getByText("Спасибо за отзыв!")).toBeVisible()
  await expect(page.getByRole("link", { name: /GitHub/ })).toBeVisible()
  await page.screenshot({
    path: testInfo.outputPath("russian-survey-confirmation.png"),
    animations: "disabled",
    fullPage: true,
  })
})

test.describe("with a Russian browser locale", () => {
  test.use({ locale: "ru-RU", viewport: { width: 390, height: 844 } })

  test("detects the browser language when the uninstall URL lacks a supported preference", async ({
    page,
  }, testInfo) => {
    await page.goto(`${surveyUrl}?lang=unknown`)
    await expect(page.locator("html")).toHaveAttribute("lang", "ru")
    await expect(page.getByRole("combobox", { name: "Язык" })).toHaveValue("ru")
    await expect(page.getByRole("heading")).toHaveText(
      "Почему вы удалили All API Hub?",
    )
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true)
    await page.screenshot({
      path: testInfo.outputPath("russian-survey-narrow.png"),
      animations: "disabled",
      fullPage: true,
    })
  })
})
