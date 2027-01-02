import { defineConfig } from "i18next-cli"

import { DEFAULT_LANG, SUPPORTED_UI_LANGUAGES } from "./src/constants/i18n"

const secondaryLanguages = SUPPORTED_UI_LANGUAGES.filter(
  (language) => language !== DEFAULT_LANG,
)

export default defineConfig({
  locales: [DEFAULT_LANG, ...secondaryLanguages],
  extract: {
    input: ["src/**/*.{ts,tsx}"],
    output: (language, namespace = "common") =>
      `src/locales/${language}/${namespace}.json`,
    defaultNS: "common",
    keySeparator: ".",
    nsSeparator: ":",
    // i18nT is the bound instance translator used by language-independent callbacks.
    functions: ["t", "*.t", "i18next.t", "i18nT"],
    transComponents: ["Trans"],
    useTranslationNames: ["useTranslation"],
    preservePatterns: [
      // Check-in labels and localized source names are selected by the method registry.
      "autoCheckin:methods.*",
      "autoCheckin:providerFallback.verificationAssistanceDisabled",
      // Skip-reason labels are resolved from the reason-code map, so the
      // extractor never sees them in a t() call.
      "autoCheckin:skipReasons.*",
      // Search breadcrumbs still use this label after removing the sidebar footer.
      "ui:navigation.settings",
      // Search-only title; the provider link uses a separate interpolated label.
      "settings:managedSite.deploymentDocs",
      "settings:refresh.shieldAutomaticFeature*",
      "modelList:displayFacts.*",
      "keyManagement:linkedCleanup.revocationReason.*",
      // Account credential presentation comes from the site definition registry.
      "accountDialog:form.credentials.openrouter.*",
      "accountDialog:form.credentials.trustedrouter.*",
      "accountDialog:form.credentials.requesty.managementKey.*",
      "accountDialog:form.credentials.creation.*",
      "accountDialog:form.credentials.vercel.accessToken.*",
      "accountDialog:form.credentials.novita.*",
      "accountDialog:form.credentials.aimlApi.managementKey.*",
      "accountDialog:form.credentials.nanoGpt.*",
      "accountDialog:form.credentials.teamoRouter.*",
      "accountDialog:form.credentials.midcode.*",
      "productTour:search.keywords.*",
      // Built-in Q&A examples are selected through i18n resource lookup.
      "aiApiVerification:verifyDialog.tools.questionAnswer.default.*",
    ],
    primaryLanguage: DEFAULT_LANG,
    secondaryLanguages,
    indentation: 2,
    sort: true,
    disablePlurals: false,
    removeUnusedKeys: true,
  },
})
