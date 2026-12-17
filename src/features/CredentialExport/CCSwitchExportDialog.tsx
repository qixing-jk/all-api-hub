import Anthropic from "@lobehub/icons/es/Anthropic/components/Mono"
import Google from "@lobehub/icons/es/Google/components/Color"
import OpenAI from "@lobehub/icons/es/OpenAI/components/Mono"
import type { IconType } from "@lobehub/icons/es/types"
import type { TFunction } from "i18next"
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react"
import { useTranslation } from "react-i18next"

import { CCSwitchIcon } from "~/components/icons/CCSwitchIcon"
import {
  ActionGroup,
  Badge,
  Button,
  InlineMessage,
  Input,
  Label,
  Modal,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectOptionContent,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { SELECT_FETCH_STATUSES } from "~/components/ui/SelectFetchFeedback"
import type { SelectFetchResult } from "~/components/ui/SelectFetchFeedback"
import { CC_SWITCH_EXPORT_TEST_IDS } from "~/features/CredentialExport/CCSwitchExportDialog.testIds"
import { useCredentialExportDisplayName } from "~/features/CredentialExport/useCredentialExportDisplayName"
import toast from "~/lib/notify"
import { discoverOpenAICompatibleModels } from "~/services/aiApi/openaiCompatible"
import {
  toProtocolRoot,
  toVersionedProtocolMount,
} from "~/services/aiApi/protocolAddress"
import {
  CCSWITCH_APP_IDS,
  CCSWITCH_APPS,
  openInCCSwitch,
  type CCSwitchApp,
} from "~/services/integrations/ccSwitch"
import {
  CCSWITCH_API_FORMATS,
  CCSWITCH_FORMAT_DEFAULTS,
  CCSWITCH_FORMATS_BY_APP,
  ccSwitchFormatRequiredVersion,
  ccSwitchFormatRequiresModel,
  ccSwitchFormatUsesLocalRouting,
  ccSwitchProtocolField,
  isCCSwitchFormatSupported,
  isClaudeDesktopModelMapping,
  type CCSwitchFormat,
} from "~/services/integrations/ccSwitchFormats"
import {
  CREDENTIAL_ACCESS_INTENTS,
  resolveCredentialExport,
  type CredentialExportSource,
} from "~/services/integrations/credentialExport"
import {
  startProductAnalyticsAction,
  type ProductAnalyticsActionContext,
} from "~/services/productAnalytics/actions"
import {
  PRODUCT_ANALYTICS_ACTION_IDS,
  PRODUCT_ANALYTICS_ENTRYPOINTS,
  PRODUCT_ANALYTICS_ERROR_CATEGORIES,
  PRODUCT_ANALYTICS_FEATURE_IDS,
  PRODUCT_ANALYTICS_RESULTS,
  PRODUCT_ANALYTICS_SURFACE_IDS,
} from "~/services/productAnalytics/contracts"
import { isTestMode } from "~/utils/core/environment"
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"
import { normalizeHttpUrl } from "~/utils/core/url"

interface CCSwitchExportDialogProps {
  isOpen: boolean
  onClose: () => void
  source: CredentialExportSource
  analyticsContext?: ProductAnalyticsActionContext
}

/**
 * Unified logger scoped to the CC Switch export dialog.
 */
const logger = createLogger("CCSwitchExportDialog")

const DEFAULT_APP: CCSwitchApp = CCSWITCH_APP_IDS.ClaudeCode
// Preserve the real debounce in dev/prod so endpoint edits do not spam model-list
// requests, but skip the wall-clock delay in Vitest.
const UPSTREAM_MODEL_FETCH_DEBOUNCE_MS = isTestMode() ? 0 : 300

/**
 * Claude Code and Desktop use Anthropic protocol roots; Gemini CLI and
 * Antigravity use Google protocol roots. Their SDKs append the version segment.
 * Every other target is configured with a versioned
 * provider base and appends only an operation path, which is also what CC Switch
 * documents for them (its `https://api.example.com/v1` placeholders, and
 * `base_url: "https://openrouter.ai/api/v1"` in its Hermes config module).
 */
const getAppDefaultEndpoint = (
  app: CCSwitchApp,
  apiFormat: CCSwitchFormat,
  baseUrl: string,
  anthropicBaseUrl: string | undefined,
  codexEndpointDiscovery: {
    sourceBaseUrl: string
    resolvedBaseUrl: string
  } | null,
  upstreamBaseUrl: string,
): string => {
  if (apiFormat === "anthropic") {
    const anthropicEndpoint =
      toProtocolRoot("anthropic", anthropicBaseUrl ?? baseUrl) ?? baseUrl
    return app === CCSWITCH_APP_IDS.OpenCode
      ? (toVersionedProtocolMount("anthropic", anthropicEndpoint) ??
          anthropicEndpoint)
      : anthropicEndpoint
  }

  if (apiFormat === "gemini_native") {
    const googleEndpoint = toProtocolRoot("google", baseUrl) ?? baseUrl
    if (
      app === CCSWITCH_APP_IDS.Gemini ||
      app === CCSWITCH_APP_IDS.Antigravity
    ) {
      return googleEndpoint
    }
    return toVersionedProtocolMount("google", googleEndpoint) ?? googleEndpoint
  }

  if (
    app === CCSWITCH_APP_IDS.Codex &&
    codexEndpointDiscovery?.sourceBaseUrl === upstreamBaseUrl
  ) {
    return codexEndpointDiscovery.resolvedBaseUrl
  }
  return getConservativeCodexEndpoint(baseUrl)
}

/**
 * Codex is configured with a versioned provider base (its own default is the
 * canonical `/v1`), so the fallback used when model discovery is inconclusive is
 * the protocol mount. A root that already carries a path — OpenRouter's
 * `https://openrouter.ai/api` — must still gain its version segment, which is
 * why any path present is not taken as-is.
 */
const getConservativeCodexEndpoint = (baseUrl: string) =>
  toVersionedProtocolMount("openai-compatible", baseUrl) ?? baseUrl

const getCCSwitchAppLabel = (t: TFunction, app: CCSwitchApp) => {
  switch (app) {
    case CCSWITCH_APP_IDS.ClaudeCode:
      return t("exportTools:ccswitch.appOptions.claude")
    case CCSWITCH_APP_IDS.ClaudeDesktop:
      return t("exportTools:ccswitch.appOptions.claudeDesktop")
    case CCSWITCH_APP_IDS.Antigravity:
      return t("exportTools:ccswitch.appOptions.agy")
    case CCSWITCH_APP_IDS.Pi:
      return t("exportTools:ccswitch.appOptions.pi")
    case CCSWITCH_APP_IDS.MiniMaxCode:
      return t("exportTools:ccswitch.appOptions.mcode")
    case CCSWITCH_APP_IDS.KimiCode:
      return t("exportTools:ccswitch.appOptions.kimi")
    case CCSWITCH_APP_IDS.DeepSeekHarness:
      return t("exportTools:ccswitch.appOptions.dsh")
    case CCSWITCH_APP_IDS.OhMyPi:
      return t("exportTools:ccswitch.appOptions.omp")
    case CCSWITCH_APP_IDS.Codex:
      return t("exportTools:ccswitch.appOptions.codex")
    case CCSWITCH_APP_IDS.Gemini:
      return t("exportTools:ccswitch.appOptions.gemini")
    case CCSWITCH_APP_IDS.GrokBuild:
      return t("exportTools:ccswitch.appOptions.grokbuild")
    case CCSWITCH_APP_IDS.Hermes:
      return t("exportTools:ccswitch.appOptions.hermes")
    case CCSWITCH_APP_IDS.OpenCode:
      return t("exportTools:ccswitch.appOptions.opencode")
    case CCSWITCH_APP_IDS.OpenClaw:
      return t("exportTools:ccswitch.appOptions.openclaw")
  }
}

const getFormatLabel = (t: TFunction, format: CCSwitchFormat) => {
  switch (format) {
    case "anthropic":
      return t("exportTools:ccswitch.formatOptions.anthropic")
    case "openai_chat":
      return t("exportTools:ccswitch.formatOptions.openAIChat")
    case "openai_responses":
      return t("exportTools:ccswitch.formatOptions.openAIResponses")
    case "gemini_native":
      return t("exportTools:ccswitch.formatOptions.geminiNative")
  }
}

const FORMAT_ICONS: Record<CCSwitchFormat, IconType> = {
  anthropic: Anthropic,
  openai_chat: OpenAI,
  openai_responses: OpenAI,
  gemini_native: Google,
}

const getFormatIconTestId = (format: CCSwitchFormat) => {
  switch (format) {
    case "anthropic":
      return CC_SWITCH_EXPORT_TEST_IDS.formatAnthropicIcon
    case "openai_chat":
      return CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChatIcon
    case "openai_responses":
      return CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponsesIcon
    case "gemini_native":
      return CC_SWITCH_EXPORT_TEST_IDS.formatGeminiNativeIcon
  }
}

const getFormatTestId = (format: CCSwitchFormat) => {
  switch (format) {
    case "anthropic":
      return CC_SWITCH_EXPORT_TEST_IDS.formatAnthropic
    case "openai_chat":
      return CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIChat
    case "openai_responses":
      return CC_SWITCH_EXPORT_TEST_IDS.formatOpenAIResponses
    case "gemini_native":
      return CC_SWITCH_EXPORT_TEST_IDS.formatGeminiNative
  }
}

const getNativeFormatValue = (app: CCSwitchApp, format: CCSwitchFormat) => {
  if (app === CCSWITCH_APP_IDS.OpenCode) {
    return {
      anthropic: "@ai-sdk/anthropic",
      openai_chat: "@ai-sdk/openai-compatible",
      openai_responses: "@ai-sdk/openai",
      gemini_native: "@ai-sdk/google",
    }[format]
  }

  if (
    app === CCSWITCH_APP_IDS.OpenClaw ||
    app === CCSWITCH_APP_IDS.Pi ||
    app === CCSWITCH_APP_IDS.OhMyPi ||
    app === CCSWITCH_APP_IDS.MiniMaxCode ||
    app === CCSWITCH_APP_IDS.DeepSeekHarness
  ) {
    return {
      anthropic: "anthropic-messages",
      openai_chat: "openai-completions",
      openai_responses: "openai-responses",
      gemini_native: "google-generative-ai",
    }[format]
  }

  if (app === CCSWITCH_APP_IDS.KimiCode) {
    return {
      anthropic: "anthropic",
      openai_chat: "openai",
      openai_responses: "openai_responses",
      gemini_native: "google-genai",
    }[format]
  }

  if (app === CCSWITCH_APP_IDS.Hermes) {
    return {
      anthropic: "anthropic_messages",
      openai_chat: "chat_completions",
      openai_responses: "codex_responses",
      gemini_native: "google-generative-ai",
    }[format]
  }

  return format
}

const getFormatOutcome = (
  t: TFunction,
  app: CCSwitchApp,
  format: CCSwitchFormat,
  model: string,
) => {
  const formatLabel = getFormatLabel(t, format)
  const appLabel = getCCSwitchAppLabel(t, app)

  if (isClaudeDesktopModelMapping(app, format, model)) {
    return t("exportTools:ccswitch.outcomes.mapping")
  }
  if (
    app === CCSWITCH_APP_IDS.ClaudeDesktop ||
    app === CCSWITCH_APP_IDS.Gemini ||
    app === CCSWITCH_APP_IDS.Antigravity
  ) {
    return t("exportTools:ccswitch.outcomes.native", {
      format: formatLabel,
      app: appLabel,
    })
  }
  if (ccSwitchFormatUsesLocalRouting(app, format)) {
    return t("exportTools:ccswitch.outcomes.routing", {
      format: formatLabel,
      app: appLabel,
    })
  }
  return t("exportTools:ccswitch.outcomes.direct", {
    format: formatLabel,
    app: appLabel,
    field: ccSwitchProtocolField(app),
    value: getNativeFormatValue(app, format),
  })
}

/**
 * Presents a modal for exporting a credential into CCSwitch-compatible apps.
 * Prefills provider metadata and lets the user tweak app, endpoint, model, and helper notes.
 * @param props Component props bundle.
 * @param props.isOpen Whether the dialog is visible.
 * @param props.onClose Callback invoked when the dialog should close.
 * @param props.source Provider metadata and deferred credential resolution.
 */
export function CCSwitchExportDialog(props: CCSwitchExportDialogProps) {
  const { isOpen, onClose, source, analyticsContext } = props
  const { t } = useTranslation(["exportTools", "common"])
  const [app, setApp] = useState<CCSwitchApp>(DEFAULT_APP)
  const [apiFormat, setApiFormat] = useState<CCSwitchFormat>(
    CCSWITCH_FORMAT_DEFAULTS[DEFAULT_APP],
  )
  const [model, setModel] = useState("")
  const [notes, setNotes] = useState("")
  const defaultProviderName = useCredentialExportDisplayName(source)
  const [providerName, setProviderName] = useState(defaultProviderName)
  const [homepage, setHomepage] = useState(source.baseUrl)
  // CC Switch writes this directly to Codex's provider base_url. Model discovery
  // confirms whether the compatible route uses `/v1`; provider paths remain intact.
  // https://github.com/farion1231/cc-switch/blob/0b5da510168914b251481654a568c3ffacd62cf4/src-tauri/src/deeplink/provider.rs
  // https://developers.openai.com/api/reference/cli/resources/responses/methods/create
  const [endpoint, setEndpoint] = useState(source.baseUrl)
  const [isEndpointCustomized, setIsEndpointCustomized] = useState(false)
  const [codexEndpointDiscovery, setCodexEndpointDiscovery] = useState<{
    sourceBaseUrl: string
    resolvedBaseUrl: string
  } | null>(null)
  const [upstreamModelOptions, setUpstreamModelOptions] = useState<
    { value: string; label: string }[]
  >([])
  const [modelFetchAttempt, setModelFetchAttempt] = useState(0)
  const lastFetchAttempt = useRef(0)
  const [modelFetchResult, setModelFetchResult] =
    useState<SelectFetchResult | null>(null)
  const [isLoadingModels, setIsLoadingModels] = useState(false)
  const formId = useId()
  const availableFormats = CCSWITCH_FORMATS_BY_APP[app]
  const modelRequired = ccSwitchFormatRequiresModel(app, apiFormat)
  const minimumVersion = ccSwitchFormatRequiredVersion(app, apiFormat)
  const isFormatDefault = apiFormat === CCSWITCH_FORMAT_DEFAULTS[app]
  const SelectedFormatIcon = FORMAT_ICONS[apiFormat]
  const isDesktopMapping = isClaudeDesktopModelMapping(app, apiFormat, model)
  const isDesktopNonAnthropic =
    app === CCSWITCH_APP_IDS.ClaudeDesktop && apiFormat !== "anthropic"
  const isDesktopModelNameMapping =
    app === CCSWITCH_APP_IDS.ClaudeDesktop &&
    apiFormat === "anthropic" &&
    !!model.trim() &&
    isDesktopMapping
  const formatLabel = getFormatLabel(t, apiFormat)
  // Model discovery derives its own candidate mounts, so it is given the
  // protocol root. Keeping one shape here also means switching to Codex — which
  // rewrites the endpoint to the discovered versioned mount — does not refetch
  // the same upstream model list.
  // Keep automatic discovery on the source OpenAI-compatible address: the Claude
  // default rewrites the endpoint to the Anthropic address, which a
  // split-protocol source would reject with no model list. Only a user edit
  // redirects it.
  const upstreamBaseUrl = useMemo(() => {
    const discoveryEndpoint = isEndpointCustomized ? endpoint : source.baseUrl
    const normalizedEndpoint = normalizeHttpUrl(discoveryEndpoint)
    return normalizedEndpoint
      ? (toProtocolRoot("openai-compatible", normalizedEndpoint) ??
          normalizedEndpoint)
      : ""
  }, [endpoint, isEndpointCustomized, source.baseUrl])

  useEffect(() => {
    if (isOpen) {
      setApp(DEFAULT_APP)
      setApiFormat(CCSWITCH_FORMAT_DEFAULTS[DEFAULT_APP])
      setModel("")
      setNotes(source.notes ?? "")
      setProviderName(defaultProviderName)
      setHomepage(source.baseUrl)
      setEndpoint(source.baseUrl)
      setIsEndpointCustomized(false)
      setCodexEndpointDiscovery(null)
      setUpstreamModelOptions([])
      setModelFetchResult(null)
      setIsLoadingModels(false)
    }
  }, [defaultProviderName, isOpen, source.baseUrl, source.id, source.notes])

  useEffect(() => {
    // Consume the retry even if this request is cancelled during the debounce.
    const isRetry = lastFetchAttempt.current !== modelFetchAttempt
    lastFetchAttempt.current = modelFetchAttempt
    if (!isOpen) return

    if (!upstreamBaseUrl) {
      setUpstreamModelOptions([])
      setModelFetchResult(null)
      setIsLoadingModels(false)
      return
    }

    let isMounted = true
    setModelFetchResult(null)
    const handle = setTimeout(() => {
      void (async () => {
        try {
          setIsLoadingModels(true)
          setModelFetchResult(null)
          const apiKey = await source.resolveApiKey(
            isRetry
              ? CREDENTIAL_ACCESS_INTENTS.UserCommand
              : CREDENTIAL_ACCESS_INTENTS.Automatic,
          )
          const discovery = await discoverOpenAICompatibleModels({
            baseUrl: upstreamBaseUrl,
            apiKey,
          })
          const normalized = discovery.models
            .map((item) => item.id.trim())
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))
            .map((id) => ({ value: id, label: id }))

          if (isMounted) {
            setUpstreamModelOptions(normalized)
            setModelFetchResult({
              status: SELECT_FETCH_STATUSES.Success,
              count: normalized.length,
            })
            setCodexEndpointDiscovery({
              sourceBaseUrl: upstreamBaseUrl,
              resolvedBaseUrl: discovery.resolvedBaseUrl,
            })
          }
        } catch (error) {
          logger.warn("Failed to fetch upstream model list", error)
          if (isMounted) {
            setModelFetchResult({ status: SELECT_FETCH_STATUSES.Error })
            setCodexEndpointDiscovery(null)
          }
        } finally {
          if (isMounted) {
            setIsLoadingModels(false)
          }
        }
      })()
    }, UPSTREAM_MODEL_FETCH_DEBOUNCE_MS)

    return () => {
      isMounted = false
      clearTimeout(handle)
    }
  }, [source, isOpen, upstreamBaseUrl, modelFetchAttempt])

  useEffect(() => {
    if (!isOpen || isEndpointCustomized) return

    setEndpoint(
      getAppDefaultEndpoint(
        app,
        apiFormat,
        source.baseUrl,
        source.anthropicBaseUrl,
        codexEndpointDiscovery,
        upstreamBaseUrl,
      ),
    )
  }, [
    source.baseUrl,
    source.anthropicBaseUrl,
    app,
    apiFormat,
    codexEndpointDiscovery,
    isEndpointCustomized,
    isOpen,
    upstreamBaseUrl,
  ])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    void (async () => {
      const tracker = startProductAnalyticsAction(
        analyticsContext ?? {
          featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ImportExport,
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportAccountTokenToCCSwitch,
          surfaceId:
            PRODUCT_ANALYTICS_SURFACE_IDS.AccountTokenThirdPartyExportDialog,
          entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
        },
      )

      try {
        const credential = await resolveCredentialExport(source)
        const opened = openInCCSwitch({
          credential,
          app,
          apiFormat,
          model: model.trim() || undefined,
          notes: notes.trim() || undefined,
          name: providerName,
          homepage,
          endpoint,
        })

        if (opened) {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
          onClose()
        } else {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure)
        }
      } catch (error) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
        logger.warn("Failed to resolve token for CC Switch export", error)
        toast.error(
          t("messages:errors.operation.failed", {
            error: getErrorMessage(error),
          }),
        )
      }
    })()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      panelTestId={CC_SWITCH_EXPORT_TEST_IDS.dialog}
      header={
        <div className="flex items-center gap-x-2 gap-y-density-2">
          <CCSwitchIcon size="lg" />
          <div>
            <div className="text-base font-semibold text-foreground">
              {t("exportTools:ccswitch.title")}
            </div>
            <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
              {t("exportTools:ccswitch.description")}
            </p>
          </div>
        </div>
      }
      footer={
        <ActionGroup>
          <Button
            variant="ghost"
            type="button"
            data-testid={CC_SWITCH_EXPORT_TEST_IDS.cancelButton}
            onClick={onClose}
          >
            {t("common:actions.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={modelRequired && !model.trim()}
            data-testid={CC_SWITCH_EXPORT_TEST_IDS.exportButton}
          >
            {t("common:actions.export")}
          </Button>
        </ActionGroup>
      }
    >
      <form className="space-y-density-4" id={formId} onSubmit={handleSubmit}>
        <div>
          <Label htmlFor="ccswitch-app">
            {t("exportTools:provider.fields.app")}
          </Label>
          <Select
            value={app}
            onValueChange={(value) => {
              const nextApp = value as CCSwitchApp
              setApp(nextApp)
              if (!isCCSwitchFormatSupported(nextApp, apiFormat)) {
                setApiFormat(CCSWITCH_FORMAT_DEFAULTS[nextApp])
              }
            }}
          >
            <SelectTrigger id="ccswitch-app" className="mt-density-1">
              <SelectValue placeholder={t("exportTools:provider.fields.app")} />
            </SelectTrigger>
            <SelectContent>
              {CCSWITCH_APPS.map((value) => (
                <SelectItem key={value} value={value}>
                  {getCCSwitchAppLabel(t, value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-density-2">
          <Label id="ccswitch-format-label">
            {t("exportTools:ccswitch.fields.apiFormat")}
          </Label>
          {availableFormats.length === 1 ? (
            <p className="text-sm text-muted-foreground">
              {t("exportTools:ccswitch.outcomes.nativeOnly", {
                format: formatLabel,
              })}
            </p>
          ) : (
            <Select
              value={apiFormat}
              onValueChange={(value) => setApiFormat(value as CCSwitchFormat)}
            >
              <SelectTrigger
                id="ccswitch-format"
                className="mt-density-1"
                aria-label={t("exportTools:ccswitch.fields.apiFormat")}
                data-testid={CC_SWITCH_EXPORT_TEST_IDS.formatSelect}
              >
                <SelectValue>
                  <span
                    className="flex min-w-0 items-center gap-2"
                    title={formatLabel}
                  >
                    <SelectedFormatIcon
                      aria-hidden="true"
                      className="size-4 shrink-0"
                      data-testid={getFormatIconTestId(apiFormat)}
                    />
                    <span className="min-w-0 truncate text-foreground">
                      {formatLabel}
                    </span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent className="w-[var(--radix-select-trigger-width)]">
                {CCSWITCH_API_FORMATS.filter((format) =>
                  availableFormats.includes(format),
                ).map((format) => {
                  const Icon = FORMAT_ICONS[format]
                  const requiresRouting = ccSwitchFormatUsesLocalRouting(
                    app,
                    format,
                  )
                  return (
                    <SelectItem
                      key={format}
                      value={format}
                      data-testid={getFormatTestId(format)}
                    >
                      <SelectOptionContent
                        label={
                          <span className="flex min-w-0 items-center gap-2">
                            <Icon
                              aria-hidden="true"
                              className="size-4 shrink-0"
                              data-testid={getFormatIconTestId(format)}
                            />
                            <span className="min-w-0 break-words">
                              {getFormatLabel(t, format)}
                            </span>
                            {requiresRouting ? (
                              <Badge variant="warning" size="sm">
                                {t(
                                  "exportTools:ccswitch.formatOptions.requiresRouting",
                                )}
                              </Badge>
                            ) : null}
                          </span>
                        }
                        badgeLabel={
                          format === CCSWITCH_FORMAT_DEFAULTS[app]
                            ? t("exportTools:ccswitch.formatOptions.default")
                            : undefined
                        }
                        description={getFormatOutcome(t, app, format, model)}
                      />
                    </SelectItem>
                  )
                })}
              </SelectContent>
            </Select>
          )}
          {app === CCSWITCH_APP_IDS.Hermes ? (
            <p className="text-xs text-muted-foreground">
              {t("exportTools:ccswitch.nameGuidance.hermes")}
            </p>
          ) : null}
          {isDesktopModelNameMapping ? (
            <InlineMessage tone="warning" size="sm">
              {t("exportTools:ccswitch.warnings.desktopModelMapping")}
            </InlineMessage>
          ) : null}
          {(!modelRequired || !isFormatDefault) &&
          !isDesktopNonAnthropic &&
          minimumVersion ? (
            <InlineMessage tone="warning" size="sm">
              {isFormatDefault
                ? t("exportTools:ccswitch.warnings.minimumVersion", {
                    version: minimumVersion,
                  })
                : t("exportTools:ccswitch.warnings.formatVersion", {
                    version: minimumVersion,
                  })}
            </InlineMessage>
          ) : null}
          {ccSwitchFormatUsesLocalRouting(app, apiFormat) &&
          app !== CCSWITCH_APP_IDS.ClaudeDesktop ? (
            <InlineMessage tone="warning" size="sm">
              {t("exportTools:ccswitch.warnings.localRouting")}
            </InlineMessage>
          ) : null}
        </div>

        <div>
          <Label htmlFor="ccswitch-name">
            {t("exportTools:provider.fields.name")}
          </Label>
          <Input
            id="ccswitch-name"
            value={providerName}
            className="mt-density-1"
            placeholder={t("exportTools:ccswitch.placeholders.name")}
            onChange={(event) => setProviderName(event.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="ccswitch-homepage">
            {t("exportTools:provider.fields.homepage")}
          </Label>
          <Input
            id="ccswitch-homepage"
            value={homepage}
            className="mt-density-1"
            placeholder={t("exportTools:provider.placeholders.homepage")}
            onChange={(event) => setHomepage(event.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="ccswitch-endpoint">
            {t("exportTools:ccswitch.fields.endpoint")}
          </Label>
          <Input
            id="ccswitch-endpoint"
            value={endpoint}
            className="mt-density-1"
            placeholder={t("exportTools:ccswitch.placeholders.endpoint")}
            onChange={(event) => {
              setIsEndpointCustomized(true)
              setEndpoint(event.target.value)
            }}
          />
          {isEndpointCustomized ? (
            <Button
              type="button"
              variant="link"
              size="sm"
              className="mt-density-1 h-auto px-0"
              onClick={() => {
                setIsEndpointCustomized(false)
                setEndpoint(
                  getAppDefaultEndpoint(
                    app,
                    apiFormat,
                    source.baseUrl,
                    source.anthropicBaseUrl,
                    codexEndpointDiscovery,
                    upstreamBaseUrl,
                  ),
                )
              }}
            >
              {t("exportTools:ccswitch.actions.useRecommendedEndpoint")}
            </Button>
          ) : null}
        </div>

        <div>
          <div className="flex items-center gap-x-1">
            <Label htmlFor="ccswitch-model">
              {t("exportTools:ccswitch.fields.model")}
            </Label>
            {modelRequired ? (
              <span
                aria-hidden="true"
                className="ml-1 text-warning-soft-foreground"
              >
                {t("exportTools:ccswitch.fields.required")}
              </span>
            ) : null}
          </div>
          <SearchableSelect
            id="ccswitch-model"
            className="mt-density-1"
            value={model}
            onChange={setModel}
            aria-required={modelRequired}
            placeholder={t("exportTools:provider.placeholders.model")}
            loading={isLoadingModels}
            fetchResult={modelFetchResult}
            onRetryFetch={() => {
              setIsLoadingModels(true)
              setModelFetchAttempt((attempt) => attempt + 1)
            }}
            options={[
              {
                value: "",
                label: t("exportTools:provider.modelOptions.none"),
              },
              ...upstreamModelOptions,
            ]}
            allowCustomValue
            data-testid={CC_SWITCH_EXPORT_TEST_IDS.modelPicker}
            searchInputTestId={CC_SWITCH_EXPORT_TEST_IDS.modelSearchInput}
          />
          <p className="mt-density-1 text-xs text-muted-foreground dark:text-secondary-foreground">
            {t("exportTools:provider.descriptions.model")}
          </p>
          {modelRequired ? (
            <InlineMessage tone="warning" size="sm" className="mt-density-1">
              {app === CCSWITCH_APP_IDS.ClaudeDesktop
                ? t("exportTools:ccswitch.warnings.desktopMapping", {
                    version: minimumVersion,
                  })
                : t("exportTools:ccswitch.warnings.modelRequired", {
                    version: minimumVersion,
                  })}
            </InlineMessage>
          ) : null}
        </div>

        <div>
          <Label htmlFor="ccswitch-notes">
            {t("exportTools:provider.fields.notes")}
          </Label>
          <Input
            id="ccswitch-notes"
            value={notes}
            className="mt-density-1"
            placeholder={t("exportTools:provider.placeholders.notes")}
            onChange={(event) => setNotes(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  )
}
