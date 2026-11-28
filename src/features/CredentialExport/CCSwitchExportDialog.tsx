import type { TFunction } from "i18next"
import { useEffect, useId, useMemo, useState, type FormEvent } from "react"
import { useTranslation } from "react-i18next"

import { CCSwitchIcon } from "~/components/icons/CCSwitchIcon"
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
  ccSwitchRequiresModel,
  openInCCSwitch,
  type CCSwitchApp,
} from "~/services/integrations/ccSwitch"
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
const APP_LIMITATION_NOTICE_ID = "ccswitch-app-limitation"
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
  baseUrl: string,
  anthropicBaseUrl: string | undefined,
): string => {
  if (
    app === CCSWITCH_APP_IDS.ClaudeCode ||
    app === CCSWITCH_APP_IDS.ClaudeDesktop
  ) {
    return toProtocolRoot("anthropic", anthropicBaseUrl ?? baseUrl) ?? baseUrl
  }

  if (app === CCSWITCH_APP_IDS.Gemini || app === CCSWITCH_APP_IDS.Antigravity) {
    return toProtocolRoot("google", baseUrl) ?? baseUrl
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

const getCCSwitchLimitationNotice = (t: TFunction, app: CCSwitchApp) => {
  if (ccSwitchRequiresModel(app))
    return t("exportTools:ccswitch.notices.modelRequired")
  switch (app) {
    case CCSWITCH_APP_IDS.ClaudeDesktop:
      return t("exportTools:ccswitch.notices.claudeDesktop")
    case CCSWITCH_APP_IDS.Hermes:
      return t("exportTools:ccswitch.notices.hermes")
    case CCSWITCH_APP_IDS.OpenCode:
      return t("exportTools:ccswitch.notices.opencode")
    case CCSWITCH_APP_IDS.OpenClaw:
      return t("exportTools:ccswitch.notices.openclaw")
    default:
      return null
  }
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
  const [modelFetchResult, setModelFetchResult] =
    useState<SelectFetchResult | null>(null)
  const [isLoadingModels, setIsLoadingModels] = useState(false)
  const formId = useId()
  const limitationNotice = getCCSwitchLimitationNotice(t, app)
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
          const apiKey = await source.resolveApiKey()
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

    if (app !== CCSWITCH_APP_IDS.Codex) {
      setEndpoint(
        getAppDefaultEndpoint(app, source.baseUrl, source.anthropicBaseUrl),
      )
      return
    }

    const resolvedEndpoint =
      codexEndpointDiscovery?.sourceBaseUrl === upstreamBaseUrl
        ? codexEndpointDiscovery.resolvedBaseUrl
        : getConservativeCodexEndpoint(source.baseUrl)
    setEndpoint(resolvedEndpoint)
  }, [
    source.baseUrl,
    source.anthropicBaseUrl,
    app,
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
            disabled={ccSwitchRequiresModel(app) && !model.trim()}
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
            onValueChange={(value) => setApp(value as CCSwitchApp)}
          >
            <SelectTrigger
              id="ccswitch-app"
              className="mt-density-1"
              aria-describedby={
                limitationNotice ? APP_LIMITATION_NOTICE_ID : undefined
              }
            >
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

        {limitationNotice ? (
          <div
            id={APP_LIMITATION_NOTICE_ID}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            className="rounded-lg border border-warning-border bg-warning-soft px-3 py-density-2 text-sm text-warning-soft-foreground"
          >
            {limitationNotice}
          </div>
        ) : null}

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
        </div>

        <div>
          <Label htmlFor="ccswitch-model">
            {t("exportTools:ccswitch.fields.model")}
          </Label>
          <SearchableSelect
            id="ccswitch-model"
            className="mt-density-1"
            value={model}
            onChange={setModel}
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
