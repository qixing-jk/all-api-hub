import type { TFunction } from "i18next"
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react"
import { useTranslation } from "react-i18next"

import {
  ActionGroup,
  Button,
  Input,
  Label,
  Modal,
  SearchableSelect,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui"
import { SELECT_FETCH_STATUSES } from "~/components/ui/SelectFetchFeedback"
import { AI_TOOLBOX_EXPORT_TEST_IDS } from "~/features/CredentialExport/AiToolboxExportDialog.testIds"
import { UPSTREAM_MODEL_FETCH_DEBOUNCE_MS } from "~/features/CredentialExport/ClaudeCodeRouterImportDialog"
import { useCredentialExportDisplayName } from "~/features/CredentialExport/useCredentialExportDisplayName"
import {
  buildProviderModelDiscoveryCacheKey,
  PROVIDER_MODEL_DISCOVERY_STATUSES,
  useProviderModelDiscovery,
} from "~/features/CredentialExport/useProviderModelDiscovery"
import toast from "~/lib/notify"
import {
  toProtocolRoot,
  toVersionedProtocolMount,
} from "~/services/aiApi/protocolAddress"
import {
  AI_TOOLBOX_API_FORMATS,
  AI_TOOLBOX_APPS,
  openInAiToolbox,
  type AiToolboxApp,
} from "~/services/integrations/aiToolbox"
import {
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
import { getErrorMessage } from "~/utils/core/error"
import { createLogger } from "~/utils/core/logger"

interface AiToolboxExportDialogProps {
  isOpen: boolean
  onClose: () => void
  source: CredentialExportSource
  analyticsContext?: ProductAnalyticsActionContext
}

/**
 * Unified logger scoped to the AI Toolbox export dialog.
 */
const logger = createLogger("AiToolboxExportDialog")

const DEFAULT_APP: AiToolboxApp = "claude"
/**
 * Sentinel for "let AI Toolbox use the target app's native protocol". Radix
 * selects cannot carry an empty string value, so the option needs a real token.
 */
const AUTOMATIC_API_FORMAT = "automatic"

const API_FORMAT_OPTIONS = [
  AUTOMATIC_API_FORMAT,
  AI_TOOLBOX_API_FORMATS.AnthropicMessages,
  AI_TOOLBOX_API_FORMATS.OpenAIResponses,
  AI_TOOLBOX_API_FORMATS.OpenAIChat,
  AI_TOOLBOX_API_FORMATS.GeminiNative,
] as const

type ApiFormatOption = (typeof API_FORMAT_OPTIONS)[number]

/** The protocol root an OpenAI-compatible address reduces to. */
const toOpenAiProtocolRoot = (baseUrl: string): string =>
  toProtocolRoot("openai-compatible", baseUrl) ?? baseUrl

/**
 * The address a target app must be configured with.
 *
 * AI Toolbox passes the link's `baseUrl` through verbatim — it only re-derives
 * one when the link claims a `sourceApp` together with `baseUrlStyle`, which
 * this export deliberately does not claim. Only Claude Code, Claude Desktop, and
 * Gemini CLI append the version segment themselves (Anthropic and Google SDKs);
 * every other target is an OpenAI- or AI-SDK-style client that appends only an
 * operation path, so it needs the versioned mount. AI Toolbox's own share side
 * states the same split: `root` for Claude/Gemini natively and `versioned` for
 * Codex, OpenCode, Grok, and Kimi.
 */
const getAppDefaultBaseUrl = (
  baseUrl: string,
  anthropicBaseUrl: string | undefined,
  app: AiToolboxApp,
): string => {
  if (app === "claude" || app === "claudedesktop") {
    return toProtocolRoot("anthropic", anthropicBaseUrl ?? baseUrl) ?? baseUrl
  }

  if (app === "gemini") {
    return toProtocolRoot("google", baseUrl) ?? baseUrl
  }

  return toVersionedProtocolMount("openai-compatible", baseUrl) ?? baseUrl
}

const getAiToolboxAppLabel = (t: TFunction, app: AiToolboxApp) => {
  switch (app) {
    case "claude":
      return t("exportTools:aiToolbox.appOptions.claude")
    case "claudedesktop":
      return t("exportTools:aiToolbox.appOptions.claudedesktop")
    case "codex":
      return t("exportTools:aiToolbox.appOptions.codex")
    case "grok":
      return t("exportTools:aiToolbox.appOptions.grok")
    case "kimi":
      return t("exportTools:aiToolbox.appOptions.kimi")
    case "gemini":
      return t("exportTools:aiToolbox.appOptions.gemini")
    case "opencode":
      return t("exportTools:aiToolbox.appOptions.opencode")
    case "openclaw":
      return t("exportTools:aiToolbox.appOptions.openclaw")
    case "pi":
      return t("exportTools:aiToolbox.appOptions.pi")
    case "omp":
      return t("exportTools:aiToolbox.appOptions.omp")
    case "hermes":
      return t("exportTools:aiToolbox.appOptions.hermes")
    case "dsh":
      return t("exportTools:aiToolbox.appOptions.dsh")
  }
}

const getApiFormatLabel = (t: TFunction, option: ApiFormatOption) => {
  switch (option) {
    case AUTOMATIC_API_FORMAT:
      return t("exportTools:aiToolbox.formatOptions.automatic")
    case AI_TOOLBOX_API_FORMATS.AnthropicMessages:
      return t("exportTools:aiToolbox.formatOptions.anthropicMessages")
    case AI_TOOLBOX_API_FORMATS.OpenAIResponses:
      return t("exportTools:aiToolbox.formatOptions.openAIResponses")
    case AI_TOOLBOX_API_FORMATS.OpenAIChat:
      return t("exportTools:aiToolbox.formatOptions.openAIChat")
    case AI_TOOLBOX_API_FORMATS.GeminiNative:
      return t("exportTools:aiToolbox.formatOptions.geminiNative")
  }
}

/**
 * Presents a modal for exporting a credential into AI Toolbox.
 * Prefills provider metadata and lets the user tweak the target app, base URL,
 * API protocol, default model, and helper notes.
 * @param props Component props bundle.
 * @param props.isOpen Whether the dialog is visible.
 * @param props.onClose Callback invoked when the dialog should close.
 * @param props.source Provider metadata and deferred credential resolution.
 */
export function AiToolboxExportDialog(props: AiToolboxExportDialogProps) {
  const { isOpen, onClose, source, analyticsContext } = props
  const { t } = useTranslation(["exportTools", "common"])
  const [app, setApp] = useState<AiToolboxApp>(DEFAULT_APP)
  const [apiFormat, setApiFormat] =
    useState<ApiFormatOption>(AUTOMATIC_API_FORMAT)
  const [model, setModel] = useState("")
  const [notes, setNotes] = useState("")
  const defaultProviderName = useCredentialExportDisplayName(source)
  const [providerName, setProviderName] = useState(defaultProviderName)
  const [homepage, setHomepage] = useState(source.baseUrl)
  // AI Toolbox writes this straight into each target's own config and only
  // adapts the address when the link claims a `sourceApp` plus `baseUrlStyle`,
  // which this export deliberately does not claim. The address must therefore
  // already be the shape the selected app expects.
  // https://github.com/coulsontl/ai-toolbox/blob/v1.1.5/tauri/src/coding/deeplink/provider.rs
  const [baseUrl, setBaseUrl] = useState(() =>
    getAppDefaultBaseUrl(source.baseUrl, source.anthropicBaseUrl, DEFAULT_APP),
  )
  const [isBaseUrlCustomized, setIsBaseUrlCustomized] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const formId = useId()

  // Model discovery always reads the OpenAI-compatible list, and derives its own
  // candidate mounts, so it is given the protocol root: switching to an app with
  // a different address shape then does not refetch the same upstream list.
  const discoverySourceKey = buildProviderModelDiscoveryCacheKey([
    source.id,
    source.cacheKey,
    source.baseUrl,
  ])
  const [discoveryTarget, setDiscoveryTarget] = useState(() => ({
    sourceKey: discoverySourceKey,
    baseUrl: toOpenAiProtocolRoot(source.baseUrl),
  }))
  const discoveryBaseUrl = discoveryTarget.baseUrl
  // Keep automatic discovery on the source OpenAI-compatible address: the Claude
  // default fills the field with the Anthropic address, which a split-protocol
  // source would reject with no model list. Only a user edit redirects it.
  const discoverySourceUrl = isBaseUrlCustomized ? baseUrl : source.baseUrl
  useEffect(() => {
    const handle = setTimeout(
      () =>
        setDiscoveryTarget({
          sourceKey: discoverySourceKey,
          baseUrl: toOpenAiProtocolRoot(discoverySourceUrl),
        }),
      UPSTREAM_MODEL_FETCH_DEBOUNCE_MS,
    )
    return () => clearTimeout(handle)
  }, [discoverySourceKey, discoverySourceUrl])

  // Closing the dialog or swapping the source invalidates an in-flight export
  // so a late credential resolution cannot send the key after a cancel.
  const exportGenerationRef = useRef(0)
  const invalidatePendingExport = useCallback(() => {
    exportGenerationRef.current += 1
  }, [])
  useEffect(() => {
    return invalidatePendingExport
  }, [source, invalidatePendingExport])
  const handleClose = useCallback(() => {
    invalidatePendingExport()
    onClose()
  }, [invalidatePendingExport, onClose])

  const discoverySources = useMemo(() => {
    // Bind the debounced target to its credential source before discovery can
    // send a key, including when a source change resets a custom endpoint.
    if (
      discoveryTarget.sourceKey !== discoverySourceKey ||
      discoveryBaseUrl !== toOpenAiProtocolRoot(discoverySourceUrl)
    ) {
      return []
    }
    return [
      {
        selectionId: source.id,
        cacheKey: buildProviderModelDiscoveryCacheKey([
          source.cacheKey,
          discoveryBaseUrl,
        ]),
        baseUrl: discoveryBaseUrl,
        resolveApiKey: source.resolveApiKey,
      },
    ]
  }, [
    source,
    discoveryTarget,
    discoveryBaseUrl,
    discoverySourceKey,
    discoverySourceUrl,
  ])
  const { getInventory, loadModels } = useProviderModelDiscovery({
    isOpen,
    sources: discoverySources,
  })
  const inventory = getInventory(source.id)
  const isLoadingModels =
    inventory.status === PROVIDER_MODEL_DISCOVERY_STATUSES.Idle ||
    inventory.status === PROVIDER_MODEL_DISCOVERY_STATUSES.Loading
  const upstreamModelOptions = useMemo(
    () =>
      inventory.modelIds.map((modelId) => ({
        value: modelId,
        label: modelId,
      })),
    [inventory.modelIds],
  )
  // A failed inventory keeps the picker usable for a hand-typed model id.
  const isModelDiscoveryFailed =
    inventory.status === PROVIDER_MODEL_DISCOVERY_STATUSES.Error

  useEffect(() => {
    if (isOpen) {
      setApp(DEFAULT_APP)
      setApiFormat(AUTOMATIC_API_FORMAT)
      setModel("")
      setNotes(source.notes ?? "")
      setProviderName(defaultProviderName)
      setHomepage(source.baseUrl)
      setBaseUrl(
        getAppDefaultBaseUrl(
          source.baseUrl,
          source.anthropicBaseUrl,
          DEFAULT_APP,
        ),
      )
      setIsBaseUrlCustomized(false)
    }
  }, [
    defaultProviderName,
    isOpen,
    source.anthropicBaseUrl,
    source.baseUrl,
    source.id,
    source.notes,
  ])

  // Follow the app's own address shape until the user edits the field, so an
  // untouched export never hands a target a shape its client would duplicate.
  useEffect(() => {
    if (!isOpen || isBaseUrlCustomized) return
    setBaseUrl(
      getAppDefaultBaseUrl(source.baseUrl, source.anthropicBaseUrl, app),
    )
  }, [
    app,
    isBaseUrlCustomized,
    isOpen,
    source.anthropicBaseUrl,
    source.baseUrl,
  ])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    void (async () => {
      const generation = exportGenerationRef.current + 1
      exportGenerationRef.current = generation
      setIsSubmitting(true)
      const tracker = startProductAnalyticsAction(
        analyticsContext ?? {
          featureId: PRODUCT_ANALYTICS_FEATURE_IDS.ImportExport,
          actionId: PRODUCT_ANALYTICS_ACTION_IDS.ExportAccountTokenToAiToolbox,
          surfaceId:
            PRODUCT_ANALYTICS_SURFACE_IDS.AccountTokenThirdPartyExportDialog,
          entrypoint: PRODUCT_ANALYTICS_ENTRYPOINTS.Options,
        },
      )

      try {
        const credential = await resolveCredentialExport(source)
        if (exportGenerationRef.current !== generation) {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Cancelled)
          return
        }

        const selectedModel = model.trim()
        const discoveredModelIds = inventory.modelIds
        const modelIds =
          selectedModel && !discoveredModelIds.includes(selectedModel)
            ? [...discoveredModelIds, selectedModel]
            : discoveredModelIds
        const opened = openInAiToolbox({
          credential,
          app,
          model: selectedModel || undefined,
          models: modelIds.length > 0 ? modelIds : undefined,
          notes: notes.trim() || undefined,
          name: providerName,
          homepage,
          endpoint: baseUrl,
          apiFormat: apiFormat === AUTOMATIC_API_FORMAT ? undefined : apiFormat,
        })

        if (opened) {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Success)
          handleClose()
        } else {
          tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure)
        }
      } catch (error) {
        tracker.complete(PRODUCT_ANALYTICS_RESULTS.Failure, {
          errorCategory: PRODUCT_ANALYTICS_ERROR_CATEGORIES.Unknown,
        })
        logger.warn("Failed to resolve token for AI Toolbox export", error)
        toast.error(
          t("messages:errors.operation.failed", {
            error: getErrorMessage(error),
          }),
        )
      } finally {
        setIsSubmitting(false)
      }
    })()
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      panelTestId={AI_TOOLBOX_EXPORT_TEST_IDS.dialog}
      header={
        <div>
          <div className="text-base font-semibold text-foreground">
            {t("exportTools:aiToolbox.title")}
          </div>
          <p className="text-sm text-muted-foreground dark:text-secondary-foreground">
            {t("exportTools:aiToolbox.description")}
          </p>
        </div>
      }
      footer={
        <ActionGroup>
          <Button
            variant="ghost"
            type="button"
            data-testid={AI_TOOLBOX_EXPORT_TEST_IDS.cancelButton}
            onClick={handleClose}
          >
            {t("common:actions.cancel")}
          </Button>
          <Button
            type="submit"
            form={formId}
            disabled={isSubmitting}
            data-testid={AI_TOOLBOX_EXPORT_TEST_IDS.exportButton}
          >
            {t("common:actions.export")}
          </Button>
        </ActionGroup>
      }
    >
      <form className="space-y-density-4" id={formId} onSubmit={handleSubmit}>
        <div>
          <Label htmlFor="ai-toolbox-app">
            {t("exportTools:provider.fields.app")}
          </Label>
          <Select
            value={app ?? ""}
            onValueChange={(value) => setApp(value as AiToolboxApp)}
          >
            <SelectTrigger id="ai-toolbox-app" className="mt-density-1">
              <SelectValue placeholder={t("exportTools:provider.fields.app")} />
            </SelectTrigger>
            <SelectContent>
              {AI_TOOLBOX_APPS.map((value) => (
                <SelectItem key={value} value={value}>
                  {getAiToolboxAppLabel(t, value)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label htmlFor="ai-toolbox-name">
            {t("exportTools:provider.fields.name")}
          </Label>
          <Input
            id="ai-toolbox-name"
            value={providerName}
            className="mt-density-1"
            placeholder={t("exportTools:aiToolbox.placeholders.name")}
            onChange={(event) => setProviderName(event.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="ai-toolbox-homepage">
            {t("exportTools:provider.fields.homepage")}
          </Label>
          <Input
            id="ai-toolbox-homepage"
            value={homepage}
            className="mt-density-1"
            placeholder={t("exportTools:provider.placeholders.homepage")}
            onChange={(event) => setHomepage(event.target.value)}
          />
        </div>

        <div>
          <Label htmlFor="ai-toolbox-base-url">
            {t("exportTools:aiToolbox.fields.baseUrl")}
          </Label>
          <Input
            id="ai-toolbox-base-url"
            value={baseUrl}
            className="mt-density-1"
            placeholder={t("exportTools:aiToolbox.placeholders.baseUrl")}
            onChange={(event) => {
              setIsBaseUrlCustomized(true)
              setBaseUrl(event.target.value)
            }}
          />
        </div>

        <div>
          <Label htmlFor="ai-toolbox-api-format">
            {t("exportTools:aiToolbox.fields.apiFormat")}
          </Label>
          <Select
            value={apiFormat}
            onValueChange={(value) => setApiFormat(value as ApiFormatOption)}
          >
            <SelectTrigger id="ai-toolbox-api-format" className="mt-density-1">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {API_FORMAT_OPTIONS.map((option) => (
                <SelectItem key={option} value={option}>
                  {getApiFormatLabel(t, option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p className="mt-density-1 text-xs text-muted-foreground dark:text-secondary-foreground">
            {t("exportTools:aiToolbox.descriptions.apiFormat")}
          </p>
        </div>

        <div>
          <Label htmlFor="ai-toolbox-model">
            {t("exportTools:aiToolbox.fields.model")}
          </Label>
          <SearchableSelect
            id="ai-toolbox-model"
            className="mt-density-1"
            value={model}
            onChange={setModel}
            placeholder={t("exportTools:provider.placeholders.model")}
            loading={isLoadingModels}
            onRetryFetch={() => void loadModels(source.id)}
            fetchResult={
              isModelDiscoveryFailed
                ? { status: SELECT_FETCH_STATUSES.Error }
                : inventory.status === PROVIDER_MODEL_DISCOVERY_STATUSES.Loaded
                  ? {
                      status: SELECT_FETCH_STATUSES.Success,
                      count: inventory.modelIds.length,
                    }
                  : null
            }
            options={[
              {
                value: "",
                label: t("exportTools:provider.modelOptions.none"),
              },
              ...upstreamModelOptions,
            ]}
            allowCustomValue
            disabled={isLoadingModels}
            data-testid={AI_TOOLBOX_EXPORT_TEST_IDS.modelPicker}
            searchInputTestId={AI_TOOLBOX_EXPORT_TEST_IDS.modelSearchInput}
          />
          <p className="mt-density-1 text-xs text-muted-foreground dark:text-secondary-foreground">
            {t("exportTools:provider.descriptions.model")}
          </p>
        </div>

        <div>
          <Label htmlFor="ai-toolbox-notes">
            {t("exportTools:provider.fields.notes")}
          </Label>
          <Input
            id="ai-toolbox-notes"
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
