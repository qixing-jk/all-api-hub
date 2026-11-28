# Russian locale acceptance

Issue: [#1953](https://github.com/qixing-jk/all-api-hub/issues/1953). Fixed comparison baseline: `eb37ae12e3`. Delivery base: `c5ad3f9b25`. The capture JSON files record the tested build and source hashes.

## Result and scope

Russian is available as `ru` in every language switcher. Browser and saved regional aliases normalize to `ru`. The production build includes 30 application namespaces (7,441 values, including 135 plural families), seven browser manifest messages, Day.js formatting, date-fns calendar data, and supported Chrono natural-date input. The developer translation guide lists `ru`. Help links use the existing English documentation.

The translations were machine assisted and then reviewed for plural forms, core controls, terminology, examples, technical names, interpolation and markup. The issue author volunteered to review the Russian wording. Native-speaker review remains open.

The three served sponsor catalogs include Russian copy for all seven production entries. Russian uses the same campaign settings as Brazilian Portuguese, including the international Dola Seed campaign in V4 and V5 and the legacy Volcengine offer in V3. Both product notices include Russian copy and CTA labels. Notice windows and CTA destinations match the existing feed.

## Acceptance table

| Outcome / scenario | Before | After | Executed evidence |
| --- | --- | --- | --- |
| Browser detection and saved preference | Russian unsupported; English fallback | `ru`, `ru-RU`, `ru_BY`, mixed-case regional tags normalize to `ru`; saved language wins | `i18nLanguage.test.ts`; new cases failed before implementation, then passed |
| Settings language selection | No Russian option | Accessible Russian option, canonical saved preference, failed loading does not persist a new language | `LanguageSwitcher.test.tsx`; Russian selection and active alias tests failed before implementation, then passed |
| Reopening extension views | No Russian resources | Russian browser detection, Russian → English → Russian, storage readback, reload, and fresh popup and sidepanel in Russian | `e2e/russianLocale.spec.ts`, Chrome: 1 workflow and build passed. [Log](artifacts/locale-feeds-browser.log) |
| Application resources | No Russian namespaces | Every namespace/key family, all four plural forms, nonempty values, original interpolation and markup | `i18nLocaleValidation.test.ts`, `i18nRussian.test.ts`, `i18nLocaleAssets.test.ts`; plural rendering covers 0/1/2/5/11/21/22/25/1.5 |
| Runtime loading | Russian not recognized | Existing page, background and content loaders receive canonical `ru`. The build generates the Russian asset | 17 suites, 225 tests passed. [Log](artifacts/finish-focused.log) |
| Date display | English fallback | Russian Day.js and date-fns locales load through existing cached loaders | `dayjsLocale.test.ts`, `datePickerLocale.test.ts`, DatePicker and locale hook suites |
| Natural date input | Russian phrases rejected | `завтра`, `через 1 день`, `через 7 дней`, `1 августа 2026`; Russian no-expiration phrases accepted | `datePickerNaturalInput.test.ts`, 53 passed; bad dates and unknown quantities rejected |
| Documentation | English fallback | Russian aliases resolve to the shipped English help pages | `docsLocale.test.ts` |
| TeamOrouter copy after the base update | 34 Russian values missing across five namespaces | Russian credential guide, balance and usage, key controls, and model details resolve without fallback | Locale validation failed after rebase and passed after adding the translations. [Log](artifacts/finish-focused.log) |
| Webhook help text | Russian help displayed the invalid template variable `{skiped}` | Help displays the supported variable `{skipped}` | The template-variable assertion failed before the correction and passed afterwards. [Failing run](artifacts/finish-webhook-red.log), [passing run](artifacts/finish-focused.log) |
| Sponsor copy | Russian UI fell back to Chinese sponsor copy | V3, V4 and V5 carry Russian names, descriptions and existing post-click notes. Both narrow Chrome views show a Russian card | Public catalog assertions failed before translation and passed afterwards. Chrome rendered the actual catalog through a deterministic route. [Tests](artifacts/locale-feeds-tests.log), [policy verification](artifacts/locale-feeds-policy.json) |
| Product announcement copy | Russian requests fell back to Chinese notices | Both notices resolve to Russian titles, messages and CTA labels during their applicable window | Feed coverage failed before translation and passed afterwards. The catalog test replays the published version and date windows. [Failing run](artifacts/locale-feeds-red.log), [passing run](artifacts/locale-feeds-tests.log) |
| Uninstall survey | The standalone page fell back to English for Russian preferences and browsers | The survey accepts canonical and regional Russian tags, detects the browser locale, and remembers a manual language choice. All reasons and the confirmation render in Russian | All three Chrome checks failed before the fix and passed afterwards. The language picker covers every supported application language. [Failing run](artifacts/uninstall-red.log), [passing run](artifacts/uninstall-browser.log) |
| Browser manifest | No `_locales/ru` | Complete Russian manifest key set; description within 132 characters | `i18nLocaleValidation.test.ts`; production build verification |
| Desktop language menu | No Russian predecessor | Russian settings and open language list are readable | 1440×900 Chrome light capture below, inspected |
| Narrow popup | No Russian predecessor | Russian empty-account state and controls fit at 390×844 | Chrome capture below, inspected; document overflow assertion passed |
| Narrow sidepanel | No Russian predecessor | Saved Russian preference and readable controls fit at 390×844 | Chrome capture below, inspected; document overflow assertion passed |

## Visual evidence

The captures and logs under `artifacts/` are local review evidence. Chrome used an isolated browser profile with empty accounts and served the checked-in sponsor catalog through a deterministic route. The fixed baseline predates Russian support. The preceding iteration's [popup](artifacts/finish-browser-final/russian-popup.png) and [sidepanel](artifacts/finish-browser-final/russian-sidepanel.png) show the sponsor fallback that the new catalog resolves.

### Settings and language menu

![Russian settings and language menu](artifacts/locale-feeds-browser-v2/russian-settings.png)

### Popup

![Russian popup and sponsor cards at 390px](artifacts/locale-feeds-browser-v2/russian-popup.png)

### Sidepanel

![Russian sidepanel and sponsor cards at 390px](artifacts/locale-feeds-browser-v2/russian-sidepanel.png)

### Uninstall survey

The same 390 × 844 Russian browser locale reached the English form in the baseline and the Russian form after the change. [Before](artifacts/uninstall-before-narrow.png), [after](artifacts/russian-survey-narrow.png)

![Russian uninstall survey at 1280px](artifacts/russian-survey-desktop.png)

The Russian confirmation follows a local test submission with the analytics placeholders intact. [Confirmation](artifacts/russian-survey-confirmation.png)

## Validation and limits

- Type checking passed. [Compile log](artifacts/locale-feeds-compile.log)
- The 21 focused Vitest suites passed all 289 tests, including locale completeness, plurals, English help routing and the sponsor and announcement catalogs. [Vitest log](artifacts/locale-feeds-tests.log)
- The Chrome production build passed. Both packaged Russian locale resources exactly match their source files. [Build log](artifacts/locale-feeds-build.log), [package verification](artifacts/finish-package-verification.json)
- Chrome passed the locale workflow and its build setup. Firefox and Safari browser runs remain unverified. The current version has no active product announcements from this feed, so its notice translation was exercised through the historical catalog test. [Chrome log](artifacts/locale-feeds-browser.log)
- Staged gates include extraction and translation status for the application locale, plus formatting and catalog tests for the feeds. [Locale hook log](artifacts/finish-commit.log), [catalog hook log](artifacts/locale-feeds-commit.log)
- The follow-up locale audit passed 121 targeted tests, three Chrome survey tests, and the docs build and link check. The built uninstall page matches the source HTML. [Vitest](artifacts/locale-audit-tests.log), [Playwright](artifacts/uninstall-browser.log), [docs build](artifacts/uninstall-docs-build.log), [docs links](artifacts/uninstall-docs-links.log)
- Browser captures cover representative settings, popup, sidepanel and survey states. Natural-language dates use the installed Chrono Russian parser.
