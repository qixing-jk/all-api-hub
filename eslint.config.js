import { existsSync } from "node:fs"
import { relative } from "node:path"
import eslint from "@eslint/js"
import eslintConfigPrettier from "eslint-config-prettier/flat"
import jsdoc from "eslint-plugin-jsdoc"
import reactHooks from "eslint-plugin-react-hooks"
import { defineConfig } from "eslint/config"
import globals from "globals"
import tseslint from "typescript-eslint"

import { sharedUiImportsRule } from "./scripts/eslint/shared-ui-imports.mjs"

const autoImportsConfigUrl = new URL(
  "./.wxt/eslint-auto-imports.mjs",
  import.meta.url,
)
const autoImports = existsSync(autoImportsConfigUrl)
  ? (await import(autoImportsConfigUrl.href)).default
  : {
      name: "wxt/auto-imports-unavailable",
      languageOptions: {
        globals: {},
        sourceType: "module",
      },
    }
// Current rules use syntax only. Avoid constructing the whole TypeScript
// project for every lint run; pnpm compile owns semantic type checking.
const typescriptParserOptions = { tsconfigRootDir: import.meta.dirname }

const rules = {
  "@typescript-eslint/consistent-type-imports": [
    "error",
    {
      disallowTypeAnnotations: false,
      fixStyle: "inline-type-imports",
    },
  ],
  "@typescript-eslint/no-explicit-any": "off",
  "@typescript-eslint/no-unused-vars": [
    "warn",
    {
      argsIgnorePattern: "^_",
      varsIgnorePattern: "^_",
      caughtErrorsIgnorePattern: "^_",
      destructuredArrayIgnorePattern: "^_",
    },
  ],
}

const globalsConfig = {
  ...globals.node,
  ...globals.browser,
}

const jsFamilyFilePattern = "**/*.{js,cjs,mjs,jsx,ts,tsx}"
const srcJsFamilyFilePattern = "src/**/*.{js,cjs,mjs,jsx,ts,tsx}"
const optionsPageImportRestrictionPattern = {
  group: ["~/entrypoints/options/pages/**"],
  message:
    "Do not import from `~/entrypoints/options/pages/**` outside the options entrypoint. Extract shared code into `~/features/`, `~/services/`, `~/utils/`, or `~/types/` instead.",
}
const heroiconsImportRestrictionPattern = {
  group: ["@heroicons/react", "@heroicons/react/**"],
  message:
    "Heroicons has been retired from application code. Use lucide-react or a shared semantic icon component instead.",
}
const apiServiceBackendImplementationImportPattern = {
  regex:
    "^(?:~/services/apiService|(?:\\.\\./)+(?:services/)?apiService)/(?:aihubmix|anyrouter|axonHub|claudeCodeHub|doneHub|octopus|oneHub|sub2api|veloera|wong)$",
  message:
    "Do not import backend-specific apiService implementations from product code. Add or use an adapter/workflow module instead.",
}
const accountSiteMainlineApiServiceFacadeImportPattern = {
  regex:
    "^(?:~/services/apiService|(?:\\.\\./)+(?:services/)?apiService)(?:/index)?$",
  message:
    "Account-site product flows must use ~/services/apiAdapters or account workflow helpers instead of the legacy apiService facade.",
}
const newApiAdapterLegacyApiServiceImportPattern = {
  regex:
    "^(?:~/services/apiService|(?:\\.\\./)+(?:services/)?apiService)(?:$|/(?!newApiFamily(?:$|/)).*)",
  message:
    "New API adapters may import ~/services/apiService/newApiFamily only. Do not depend on the legacy apiService facade or other apiService modules.",
}

// Runtime `import()` is a deliberate lazy-loading or cycle-breaking boundary.
// Keep the owners of those boundaries explicit so new call sites get reviewed
// instead of proliferating by accident. Type-only `typeof import(...)` is
// unaffected; only runtime `import()` expressions are gated.
//
// Each entry also lists the allowed import targets as prefix matches, so a
// new dynamic import inside an allowlisted file still needs a config diff.
const dynamicImportAllowlist = [
  {
    // Load sample cards only after choosing a preview in the Dev Panel.
    file: "src/features/DevPanel/useModelCardPreview.tsx",
    imports: ["./ModelCardSamples"],
  },
  {
    // Account setup loads session acquisition only after explicit token creation intent.
    file: "src/features/AccountManagement/components/AccountDialog/newApiToken/NewApiTokenCreator.tsx",
    imports: ["~/services/apiService/newApiFamily/accessTokens/client"],
  },
  {
    // OAuth is an optional interaction; this boundary also separates its session helpers.
    file: "src/services/apiService/newApiFamily/accessTokens/browser.ts",
    imports: ["./oauthBrowser"],
  },
  {
    // Load protection-page readiness checks only when a site tab navigates.
    file: "src/services/browsingContext/siteTabRecovery.ts",
    imports: ["./tempPage/browserAdapter"],
  },
  {
    // Optional wire protocols load without the business adapter registry.
    file: "src/services/apiAdapters/requestProtocol.ts",
    imports: ["./sub2api/auth/requestProtocol"],
  },
  {
    // Verification defers provider SDKs and quality executors until a test runs.
    file: "src/services/verification/lazyRunners.ts",
    imports: [
      "./aiApiVerification/apiVerificationService",
      "./modelQuality/identityProbe",
      "./modelQuality/questionAnswer",
      "./modelQuality/contextCapacityRun",
      "./modelQuality/pelican",
      "./modelQuality/needleRun",
    ],
  },
  {
    // Capability lookup stays light; the IIFE background imports only this executor.
    file: "src/services/models/modelSync/channelModelFilterEvaluator.ts",
    imports: [
      "~/services/verification/aiApiVerification/apiVerificationService",
    ],
  },
  {
    // Recovery consults the adapter registry; defer it until Sub2API registration completes.
    file: "src/services/apiService/sub2api/auth/authLifecycle.ts",
    imports: ["~/services/accountCredentialRecovery"],
  },
  // Capacity probes load the tokenizer engine after reading the selected packaged vocabulary.
  {
    file: "src/services/verification/modelQuality/contextTokens.ts",
    imports: ["gpt-tokenizer/modelsMap", "gpt-tokenizer/GptEncoding"],
  },
  // Optional code execution loads the WASM interpreter only when a test uses JS.
  {
    file: "src/services/verification/agentTest/environment.ts",
    imports: [
      "quickjs-emscripten-core",
      "@jitl/quickjs-singlefile-browser-release-sync",
    ],
  },
  // Turnstile waits load content UI only when the user is asked to assist.
  {
    file: "src/entrypoints/content/messageHandlers/utils/turnstileUserAssist.ts",
    imports: [
      "~/entrypoints/content/shieldBypassAssist/utils/shieldBypassToasts",
    ],
  },
  // Development-only discovery fixtures stay outside production detection and UI loading.
  {
    file: "src/services/checkin/autoCheckin/discovery/accountDiscovery.ts",
    imports: ["~/services/checkin/autoCheckin/discovery/devDiscoveryFixtures"],
  },
  {
    file: "src/features/AutoCheckin/workspace/useAutoCheckinStatusWorkspace.ts",
    imports: ["~/services/checkin/autoCheckin/discovery/devDiscoveryFixtures"],
  },
  // UI code splitting: lazy pages, sections, dialogs, and locale data.
  {
    file: "src/components/ui/datePickerLocale.ts",
    imports: ["date-fns/locale/"],
  },
  {
    // Resolve the packaged sanitizer only when the user opens a drawing preview.
    file: "src/features/Verification/api/pelicanSvgSanitizer.ts",
    imports: [],
    importVariable: "sanitizerUrl",
  },
  {
    file: "src/entrypoints/options/constants.ts",
    imports: ["./pages/"],
  },
  {
    file: "src/entrypoints/popup/viewRegistry.tsx",
    imports: ["./components/", "~/features/"],
  },
  {
    file: "src/features/AccountManagement/components/AccountList/ordering/loadAccountListDndRuntime.ts",
    imports: [
      "~/features/AccountManagement/components/AccountList/ordering/AccountListDndRuntime",
    ],
  },
  {
    file: "src/features/AccountManagement/components/CopyKeyDialog/RuntimeKeyActionControls.tsx",
    imports: [
      "~/features/KiloCodeExport/KiloCodeExportDialog",
      "~/features/ApiCredentialProfiles/export/KiloCodeProfileExportDialog",
      "~/services/integrations/cherryStudio",
    ],
  },
  {
    file: "src/features/BasicSettings/settingsTabRegistry.ts",
    imports: ["./components/tabs/"],
  },
  {
    file: "src/features/CheckInFeedback/useCheckInFeedback.tsx",
    imports: ["./CheckInFeedbackDialog"],
  },
  {
    file: "src/utils/i18n/dayjsLocale.ts",
    imports: ["dayjs/locale/"],
  },
  // Content scripts keep React and their toast components out of the eagerly
  // injected bundle.
  {
    file: "src/entrypoints/content/messageHandlers/index.ts",
    imports: [
      // Load management-token session/WebAuthn actions only when requested.
      "~/services/apiService/newApiFamily/accessTokens/content",
      "~/services/checkin/feedback/pageScan",
      "~/features/CheckInFeedback/GitHubFeedbackNotice",
      // Mount the existing isolated toast host only when a page reminder arrives.
      "~/entrypoints/content/shared/uiRoot",
      "~/lib/notify/content",
      "~/services/checkin/turnstile/assistPageNotice",
    ],
  },
  {
    // Content redemption defers React and its toast tree until feedback is shown.
    file: "src/features/RedemptionAssist/redemptionToasts.ts",
    imports: ["./components/", "react"],
  },
  {
    file: "src/entrypoints/content/shared/uiRoot.ts",
    imports: ["~/entrypoints/content/shared/ContentReactRoot", "react"],
  },
  {
    file: "src/entrypoints/content/webAiApiCheck/utils/apiCheckToasts.ts",
    imports: [
      "~/features/WebAiApiCheck/content/notifications/ApiCheckConfirmToast",
      "react",
    ],
  },
  // Background and service boundaries keep heavy provider graphs off the
  // startup path or break module cycles.
  {
    file: "src/entrypoints/background/runtimeMessages.ts",
    imports: [
      "~/services/managedSites/newApiOwnedSession/background",
      // Manual editor recovery loads the login adapter graph only on demand.
      "~/services/accountCredentialRecovery/manual",
    ],
  },
  {
    file: "src/entrypoints/background/index.ts",
    imports: ["~/services/devBridge/nativeHost"],
  },
  {
    // Keep snapshot projection and diagnostics storage off the bridge startup path.
    file: "src/services/devBridge/nativeHost.ts",
    imports: ["./data", "~/services/logging/logHistory"],
  },
  {
    file: "src/services/accountLogin/index.ts",
    imports: ["~/services/apiAdapters/registry"],
  },
  {
    file: "src/services/apiService/common/providerRequest.ts",
    imports: ["~/services/accountCredentialRecovery"],
  },
  {
    file: "src/services/checkin/autoCheckin/scheduling/refresh.ts",
    imports: ["~/services/checkin/autoCheckin/providers"],
  },
  {
    file: "src/services/managedSites/providers/newApi/newApiProtectionBypassResource.ts",
    imports: ["~/services/apiAdapters/registry"],
  },
  {
    file: "src/services/managedSites/providers/newApi/newApiChannelKeyRead.ts",
    imports: ["~/utils/browser/tempWindowFetch"],
  },
  {
    file: "src/services/productAnalytics/runtime/client.ts",
    imports: ["posthog-js/dist/module.no-external"],
  },
  {
    file: "src/services/redemption/redemptionAssist.ts",
    imports: ["~/services/redemption/accountCandidate"],
  },
]
const browserApiSyntaxRestrictions = [
  {
    selector: "MemberExpression[object.name=/^(browser|chrome)$/]",
    message:
      "Do not access global WebExtension APIs directly in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
  },
  {
    selector:
      "MemberExpression[object.type='TSAsExpression'][object.expression.name=/^(browser|chrome)$/]",
    message:
      "Do not access casted global WebExtension APIs directly in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
  },
  {
    selector:
      "MemberExpression[object.name=/^(globalThis|window)$/][property.name=/^(browser|chrome)$/]:not(MemberExpression[object.name=/^(globalThis|window)$/][property.name=/^(browser|chrome)$/] MemberExpression)",
    message:
      "Do not access global WebExtension APIs through `globalThis` or `window` in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
  },
  {
    selector:
      "MemberExpression[object.type='TSAsExpression'][object.expression.name=/^(globalThis|window)$/][property.name=/^(browser|chrome)$/]:not(MemberExpression[object.type='TSAsExpression'][object.expression.name=/^(globalThis|window)$/][property.name=/^(browser|chrome)$/] MemberExpression)",
    message:
      "Do not access casted global WebExtension APIs through `globalThis` or `window` in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
  },
]

const lucideIconRestrictedImports = [
  {
    name: "lucide-react",
    importNames: [
      "AlertTriangle",
      "AlertCircle",
      "CheckCircle",
      "CheckCircle2",
      "XCircle",
      "MoreHorizontal",
    ],
    message:
      "Use canonical Lucide names such as TriangleAlert, CircleAlert, CircleCheck, CircleX and Ellipsis.",
  },
]

function restrictedImports(...patterns) {
  return [
    "error",
    {
      paths: lucideIconRestrictedImports,
      patterns: [heroiconsImportRestrictionPattern, ...patterns],
    },
  ]
}

// Concrete site identities belong to these explicit owners. Shared business
// code should consume metadata/capabilities; type imports stay unrestricted.
const siteTypeImportOwners = [
  "src/services/accountSiteDefinitions/**", // Site metadata and identifiers.
  "src/services/apiAdapters/**", // Capability registration and provider protocols.
  "src/services/apiService/**", // Provider transports and legacy dispatch.
  "src/services/kimiOpenPlatform/deployments.ts", // Provider-owned deployment identities.
  "src/services/siteDetection/detectSiteType.ts", // Detection identifies providers.
  "src/services/siteDetection/siteTypeMismatch.ts", // Detection explains a stored type that no longer matches.
  "src/services/accountSiteOnboarding/contentSession/**", // Provider session validation.
  "src/services/checkin/autoCheckin/providers/**", // Provider check-in implementations.
  "src/services/managedSites/providers/**", // Provider-specific managed-site workflows.
  "src/services/managedSites/configuration/runtimeConfig.ts", // Decode provider configuration unions.
  "src/services/managedSites/configuration/configRegistration.ts", // Own provider configuration selection and validation.
  "src/services/preferences/userPreferences.ts", // Stored provider configuration selection.
  "src/services/preferences/preferencesDefaults.ts", // Default provider identity.
  "src/services/accounts/accountStorage/sub2ApiAuthPersistence.ts", // Check identity before credential writes.
  "src/services/accounts/migrations/sub2apiAuthMigration.ts", // Historical authentication format.
  "src/services/models/modelSync/channelModelFilterEvaluator.ts", // Provider credential redaction.
  "src/services/productAnalytics/settingsSnapshots/managedSite.ts", // Projection owns explicit managed-site configuration facts.
  "src/services/siteAnnouncements/devFixtures.ts", // Development fixtures for named providers.
  "src/services/modelPricing/audit/{contracts,report,session,wire}.ts", // Developer-only registry of provider wire protocols.
  "src/features/DevPanel/modelCardScenarios.ts", // Development-only model card inventory for named providers.
  "src/features/DevPanel/keyProvisioningPreview.ts", // Development-only native provider editor fixtures.
  "src/features/DevPanel/fixtureSiteBalances.ts", // Development-only default balance samples for named providers.
  "src/components/icons/ManagedSiteIcon.tsx", // Provider branding.
  "src/features/AccountManagement/components/AccountDialog/form/AccessTokenVerificationGuide.tsx", // Provider authentication instructions.
  "src/features/AccountManagement/components/AccountDialog/form/AccountForm.tsx", // Provider-specific credential guides.
  "src/features/AccountManagement/components/AccountDialog/form/AccountAccessTokenField.tsx", // Provider credential field codecs.
  "src/features/AccountManagement/components/AccountDialog/form/ConsoleApiKeyCredentialGuide.tsx", // Provider credential codecs and scope descriptions.
  "src/features/AccountManagement/components/AccountDialog/form/consoleApiKeyCredentialCodecs.ts", // Shared credential field codec selection.
  "src/features/AccountManagement/components/AccountDialog/form/NovitaCredentialGuide.tsx", // Novita credential action binding.
  "src/features/AccountManagement/components/AccountDialog/form/AccountIdentityFields.tsx", // Vercel team selection.
  "src/features/AccountManagement/components/AccountDialog/form/AccountSiteSection.tsx", // Site type picker and its unknown fallback.
  "src/features/AccountManagement/components/AccountDialog/form/siteTypeSelectorOptions.ts", // Account site-type display names and search metadata.
  "src/features/AccountManagement/components/AccountDialog/form/useOpenRouterAccountOnboarding.ts", // Provider-owned onboarding lifecycle.
  "src/features/BasicSettings/components/tabs/ManagedSite/search/CliProxyApi.search.ts", // CLIProxyAPI settings search.
  "src/features/BasicSettings/components/tabs/ManagedSite/search/ManagedSite*.search.ts", // Search entries for provider-specific settings.
  "src/features/ManagedSiteChannels/migration/managedResourceMigrationPresentation.ts", // Provider-specific migration labels.
  "src/features/ModelList/aihubmixModelList.ts", // Provider catalog presentation.
  "src/constants/siteType.ts", // Public compatibility re-export.
  "src/contexts/UserPreferencesContext.tsx", // Default managed-site selection.
  "src/entrypoints/content/messageHandlers/handlers/storage.ts", // Unknown-site input fallback.
  "src/features/AccountManagement/bookmarkImport/candidates.ts", // Unknown detection result.
  "src/features/AccountManagement/bookmarkImport/importAccounts.ts", // Unknown imported account identity.
  "src/features/AccountManagement/bookmarkImport/BookmarkAccountImportDevPreview.tsx", // Development fixtures for account import recovery.
  "src/features/AccountManagement/components/AccountDialog/detection/autoDetectDraft.ts", // Unknown draft identity.
  "src/features/AccountManagement/components/AccountDialog/models.ts", // Initial draft identity.
  "src/features/AccountManagement/components/AccountDialog/workspace/useAccountDialog.ts", // Initial identity and explicit provider onboarding results.
  "src/features/AccountManagement/components/AccountDialog/form/useAccountDialogIdentityChanges.ts", // Normalize user-selected identity.
  "src/features/AccountManagement/components/AccountDialog/detection/useAccountDialogDetection.ts", // Explicit provider onboarding results.
  "src/features/AccountManagement/components/AccountDialog/form/useAccountDialogInitialization.ts", // Initial identity and legacy provider hydration.
  "src/features/AccountManagement/sponsors/catalogActions.ts", // Sponsor identity prefill.
  "src/features/AccountManagement/sponsors/addAccountPrefill.ts", // Sponsor prefill validation.
  "src/features/ApiCredentialProfiles/utils/exportShims.ts", // Synthetic account identity for export compatibility.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/DoneHubSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/ManagedSiteTab.tsx", // Provider settings dispatch.
  "src/features/BasicSettings/components/tabs/ManagedSite/modelSync/ModelRedirectSettings.tsx", // Default provider selection.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/AxonHubSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/ClaudeCodeHubSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/CliProxyApiSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/OctopusSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/OmniRouteSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/MagpieSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/GptLoadSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/NewApiSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/Sub2ApiSettings.tsx", // Provider settings.
  "src/features/BasicSettings/components/tabs/ManagedSite/providers/VeloeraSettings.tsx", // Provider settings.
  "src/features/ManagedSiteChannels/presentation/sites/**", // Provider field and table presentation definitions.
  "src/features/UnifiedApiGuidance/UnifiedApiGuidanceDevPreview.tsx", // Development fixture.
  "src/services/accountSiteOnboarding/metadata.ts", // Unknown-site metadata fallback.
  "src/services/accounts/editing/accountDefaults.ts", // Default account identity.
  "src/services/accounts/accountPersistence/request.ts", // Shared save input normalization.
  "src/services/accounts/editing/accountFormValidation.ts", // Unknown account identity validation.
  "src/services/accounts/accountSiteProfile/contentSessionHint.ts", // Unknown session identity validation.
  "src/services/accounts/accountSiteProfile/profiles.ts", // Default profile.
  "src/services/accounts/refresh/refreshStoredAccount.ts", // Unknown identity detection recovery.
  "src/services/accounts/autoDetect/recovery.ts", // Unknown detection recovery.
  "src/services/accounts/identity/siteName.ts", // Unknown site display name.
  "src/services/accounts/utils/siteRouteResolver.ts", // Unknown route fallback.
  "src/services/managedSites/migration/channelMigrationCapabilityRegistry.ts", // Migration capability dispatch.
  "src/services/managedSites/utils/managedSite.ts", // Synthetic account identity for managed-site compatibility.
  "src/services/modelList/accountSources/sub2apiEstimates.ts", // Provider-owned catalog estimate.
  "src/services/productAnalytics/contracts.ts", // Fixed event schema.
  "src/services/productAnalytics/facts/siteEcosystem.ts", // Fixed event schema projection.
  "src/services/siteAnnouncements/announcementProjection.ts", // Unknown cached identity fallback.
  "src/services/siteDetection/sources/resultAssembly.ts", // Detection source owns unknown identity handling.
  "src/services/siteDetection/sources/currentTab.ts", // Detection source owns unknown identity handling.
  "src/services/siteDetection/sources/existingTab.ts", // Detection source owns unknown identity handling.
]

export default defineConfig([
  {
    ignores: [
      // Standalone Remotion project; validated with its own npm run check.
      "tools/product-video/**",
      "node_modules/**",
      "dist/**",
      "build/**",
      ".plasmo/**",
      ".output/**",
      ".wxt/**",
      "diagnostics-results/**",
      "docs/**/*",
      "!docs/scripts/",
      "!docs/scripts/**/*.mjs",
      "coverage/**",
      "playwright-report/**",
      "test-results/**",
      "src/public/react-devtools-backend.js",
      "vendor/model-fingerprints/*.js",
      ".scratch/**",
    ],
  },
  { languageOptions: { globals: globalsConfig } },
  autoImports,
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.ts", "**/*.tsx"],

    plugins: { "react-hooks": reactHooks },

    // Configure language/parsing options
    languageOptions: {
      // Use TypeScript ESLint parser for TypeScript files
      parser: tseslint.parser,
      parserOptions: typescriptParserOptions,
    },

    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  jsdoc.configs["flat/recommended"],
  jsdoc.configs["flat/recommended-typescript"],
  {
    files: ["**/*.{ts,tsx}"],
    plugins: { jsdoc },
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: typescriptParserOptions,
    },
  },
  {
    files: [jsFamilyFilePattern],
    rules: {
      "jsdoc/require-jsdoc": "off",
      "jsdoc/require-description": "off",
      "jsdoc/require-param": "off",
      "jsdoc/require-returns": "off",
    },
  },
  {
    files: [srcJsFamilyFilePattern],
    rules: {
      "jsdoc/require-jsdoc": "warn",
      "jsdoc/require-description": "error",
    },
  },
  // Guardrails: avoid direct `console.*` usage in app/runtime code (use `~/utils/core/logger`).
  {
    files: [srcJsFamilyFilePattern],
    rules: {
      "no-console": "error",
    },
  },
  // Allow `console.*` in the unified logger implementation and in tests.
  {
    files: [
      "src/utils/core/logger.{js,cjs,mjs,jsx,ts,tsx}",
      "tests/**/*.{js,cjs,mjs,jsx,ts,tsx}",
    ],
    rules: {
      "no-console": "off",
    },
  },
  // Guardrails: keep runtime extension API access inside browser adapter modules.
  {
    files: [srcJsFamilyFilePattern],
    ignores: [
      "src/utils/browser/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/utils/core/logger.{js,cjs,mjs,jsx,ts,tsx}",
    ],
    rules: {
      "no-restricted-globals": [
        "error",
        {
          name: "browser",
          message:
            "Do not access the global WebExtension API directly in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
        },
        {
          name: "chrome",
          message:
            "Do not access the global Chrome extension API directly in app code. Add a guarded wrapper in the appropriate `~/utils/browser/**` adapter.",
        },
      ],
      "no-restricted-syntax": ["error", ...browserApiSyntaxRestrictions],
    },
  },
  {
    files: ["src/features/**/*.{js,cjs,mjs,jsx,ts,tsx}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        ...browserApiSyntaxRestrictions,
        {
          selector:
            "ImportSpecifier[imported.name='isAccountRuntimeKeyCompatibleWithModel']",
          message:
            "Use selectRuntimeKeysForModelAction to account for both scope and credential availability.",
        },
        {
          selector:
            "ImportSpecifier[imported.name=/^(resolveDisplayAccountRuntimeKeySecret|prepareDefaultAccountKeyCreation|ensureAccountKey)$/]",
          message:
            "Use accountKeyCommands for user actions. Keep automatic key operations in services with their originating execution policy.",
        },
        {
          selector:
            "ImportDeclaration[source.value='lucide-react'] > ImportSpecifier[imported.name=/^(SquarePen|RefreshCcw)$/]",
          message:
            "Use Pencil for edit actions and RefreshCw for refresh/retry actions, preferably through ~/components/icons/productIcons.",
        },
      ],
    },
  },
  // Keep shared UI ownership independent of narrower import-policy overrides.
  {
    files: [srcJsFamilyFilePattern],
    plugins: {
      "shared-ui": { rules: { "use-shared-imports": sharedUiImportsRule } },
    },
    rules: { "shared-ui/use-shared-imports": "error" },
  },
  // Guardrails: prevent non-entrypoint code from depending on options page internals.
  {
    files: [srcJsFamilyFilePattern],
    rules: {
      "no-restricted-imports": restrictedImports(
        optionsPageImportRestrictionPattern,
      ),
    },
  },
  // Allow options entrypoint code to depend on options pages.
  {
    files: ["src/entrypoints/options/**/*.{js,cjs,mjs,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": restrictedImports(),
    },
  },
  // Guardrails: migrated New API adapters depend on the newApiFamily bridge,
  // not the legacy dynamic apiService facade or unrelated apiService modules.
  {
    files: ["src/services/apiAdapters/newApi/**/*.{js,cjs,mjs,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": restrictedImports(
        optionsPageImportRestrictionPattern,
        newApiAdapterLegacyApiServiceImportPattern,
      ),
    },
  },
  // Guardrails: keep direct backend-specific apiService imports behind adapters
  // or workflow owner modules while the account-site adapter migration proceeds.
  {
    files: [srcJsFamilyFilePattern],
    ignores: [
      "src/services/apiService/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/apiAdapters/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/checkin/autoCheckin/providers/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/managedSites/providers/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/models/modelSync/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/features/BasicSettings/components/tabs/ManagedSite/**/*.{js,cjs,mjs,jsx,ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": restrictedImports(
        apiServiceBackendImplementationImportPattern,
      ),
    },
  },
  // Guardrails: account-mainline product flows must not import the legacy apiService facade.
  // ESLint flat config replaces rule options for narrower matches, so this block
  // restates the backend implementation guard instead of relying on option merging.
  {
    files: [
      "src/features/AccountManagement/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/features/KeyManagement/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/features/ModelList/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/components/dialogs/VerifyApiDialog/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/components/dialogs/VerifyCliSupportDialog/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/features/KiloCodeExport/KiloCodeExportDialog.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/accounts/**/*.{js,cjs,mjs,jsx,ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": restrictedImports(
        apiServiceBackendImplementationImportPattern,
        accountSiteMainlineApiServiceFacadeImportPattern,
      ),
    },
  },
  // Guardrails: lower-level detection must stay independent of active onboarding.
  {
    files: [
      "src/services/accountSiteOnboarding/**/*.{js,cjs,mjs,jsx,ts,tsx}",
      "src/services/siteDetection/**/*.{js,cjs,mjs,jsx,ts,tsx}",
    ],
    rules: {
      "no-restricted-imports": restrictedImports(
        apiServiceBackendImplementationImportPattern,
        {
          regex:
            "(?:^|/)(?:accounts/onboarding(?:/|$)|apiAdapters/(?!contracts/)[^/]+/(?:account/)?accountOnboarding(?:\\.[^/]+)?$)",
          message:
            "Detection and session extraction must not depend on active account onboarding. Register active capabilities under services/accounts/onboarding.",
        },
      ),
    },
  },
  // Guardrails: AI API protocol modules must not depend on account-site apiService internals.
  {
    files: ["src/services/aiApi/**/*.{js,cjs,mjs,jsx,ts,tsx}"],
    rules: {
      "no-restricted-imports": restrictedImports(
        optionsPageImportRestrictionPattern,
        {
          group: [
            "~/services/apiService/**",
            "../apiService/**",
            "../../apiService/**",
            "../../../apiService/**",
          ],
          message:
            "AI API protocol modules must not depend on the account-site apiService layer. Use ~/services/apiTransport/** for shared transport code.",
        },
      ),
    },
  },
  {
    files: [srcJsFamilyFilePattern],
    ignores: siteTypeImportOwners,
    rules: {
      // Keep this named-import policy separate from the core rule above so
      // narrower legacy-import overrides cannot erase either boundary.
      "@typescript-eslint/no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "(?:^|/)(?:constants/siteType|accountSiteDefinitions/(?:identifiers|siteTypes))(?:\\.ts)?$",
              importNames: ["SITE_TYPES"],
              allowTypeImports: true,
              message:
                "Do not import SITE_TYPES into shared business code. Use site metadata/capabilities; explicit provider owners belong in siteTypeImportOwners in eslint.config.js.",
            },
          ],
        },
      ],
    },
  },
  {
    files: [srcJsFamilyFilePattern],
    ignores: [
      "src/lib/notify/**",
      "src/components/ThemeAwareToaster.tsx",
      "src/features/RedemptionAssist/components/RedemptionToaster.tsx",
    ],
    plugins: {
      notifications: {
        rules: {
          "use-facade": {
            meta: {
              type: "problem",
              schema: [],
              messages: {
                direct:
                  "Use ~/lib/notify (or ~/lib/notify/content in content scripts) instead of react-hot-toast.",
              },
            },
            create(context) {
              const check = (node) => {
                if (/^react-hot-toast(?:\/|$)/.test(node.source?.value ?? "")) {
                  context.report({ node, messageId: "direct" })
                }
              }
              return {
                ImportDeclaration: check,
                ImportExpression: check,
                ExportNamedDeclaration: check,
                ExportAllDeclaration: check,
              }
            },
          },
        },
      },
    },
    rules: { "notifications/use-facade": "error" },
  },
  // Guardrails: dynamic `import()` is opt-in; only allowlisted boundaries may
  // use it, and only toward their registered targets. Implementing this as a
  // custom rule keeps the allowlist in one place instead of multiplying
  // per-file rule overrides.
  {
    files: [srcJsFamilyFilePattern],
    plugins: {
      "lazy-boundaries": {
        rules: {
          "no-undecided-dynamic-import": {
            meta: {
              type: "problem",
              schema: [],
              messages: {
                dynamicImport:
                  "Dynamic import() is a deliberate lazy-loading or cycle-breaking boundary. If this call site needs one, add the file and its import target to dynamicImportAllowlist in eslint.config.js with a reason.",
                unregisteredTarget:
                  "This dynamic import() target is not registered for this file. Add it to the file's entry in dynamicImportAllowlist in eslint.config.js.",
              },
            },
            create(context) {
              const repositoryRelativeFilename = relative(
                context.cwd,
                context.filename ?? "",
              ).replace(/\\/g, "/")
              const entry = dynamicImportAllowlist.find(
                ({ file }) => repositoryRelativeFilename === file,
              )
              if (!entry) {
                return {
                  ImportExpression(node) {
                    context.report({ node, messageId: "dynamicImport" })
                  },
                }
              }
              return {
                ImportExpression(node) {
                  if (
                    node.source.type === "Identifier"
                      ? node.source.name !== entry.importVariable
                      : node.source.type !== "Literal" ||
                        !entry.imports.some((prefix) =>
                          String(node.source.value).startsWith(prefix),
                        )
                  ) {
                    context.report({ node, messageId: "unregisteredTarget" })
                  }
                },
              }
            },
          },
        },
      },
    },
    rules: {
      "lazy-boundaries/no-undecided-dynamic-import": "error",
    },
  },
  { rules },
  eslintConfigPrettier,
])
