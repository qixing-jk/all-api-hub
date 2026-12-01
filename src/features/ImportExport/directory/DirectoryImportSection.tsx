import { useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { ZodError } from "zod"

import {
  Button,
  FormField,
  Heading3,
  InlineMessage,
  Input,
  Switch,
  Textarea,
} from "~/components/ui"
import { DIRECTORY_TARGET_IDS } from "~/features/ImportExport/searchTargets"
import { DIRECTORY_JSON_EXAMPLE } from "~/services/integrations/aiApiDirectory/constants"
import { parseDirectoryJson } from "~/services/integrations/aiApiDirectory/importDirectory"

import { DirectoryObservationSection } from "./DirectoryObservationSection"
import { useDirectoryImport } from "./useDirectoryImport"

/** Public directory browsing with an explicit opt-in and an advanced JSON fallback. */
export function DirectoryImportSection() {
  const { t } = useTranslation("importExport")
  const state = useDirectoryImport()
  const labels = {
    gate: {
      enabled: t("directory.gate.enabled"),
      localOff: t("directory.gate.localOff"),
      unavailable: t("directory.gate.unavailable"),
      remoteOff: t("directory.gate.remoteOff"),
      version: t("directory.gate.version"),
    },
    categories: {
      model_provider: t("directory.categories.model_provider"),
      inference_platform: t("directory.categories.inference_platform"),
      api_aggregator: t("directory.categories.api_aggregator"),
      api_gateway: t("directory.categories.api_gateway"),
    },
    support: {
      full_account: t("directory.support.full_account"),
      bookmark_only: t("directory.support.bookmark_only"),
      managed_site: t("directory.support.managed_site"),
      unknown: t("directory.support.unknown"),
    },
    results: {
      saved: t("directory.results.saved"),
      updated: t("directory.results.updated"),
      duplicate: t("directory.results.duplicate"),
      failed: t("directory.results.failed"),
      blocked: t("directory.results.blocked"),
    },
  }
  const [baseUrl, setBaseUrl] = useState("")
  const [json, setJson] = useState("")
  const [fileError, setFileError] = useState(false)
  useEffect(() => setBaseUrl(state.settings.baseUrl), [state.settings.baseUrl])
  const parsed = useMemo(() => {
    if (!json.trim()) return null
    try {
      return { sites: parseDirectoryJson(json) }
    } catch (error) {
      return {
        error: true,
        field:
          error instanceof ZodError
            ? error.issues[0]?.path.join(".")
            : undefined,
      }
    }
  }, [json])
  const disabled = state.busy || state.loading || !state.gate.effectiveEnabled
  const summaries = {
    saved: state.results.filter(
      (row) => row.status === "saved" || row.status === "updated",
    ).length,
    skipped: state.results.filter((row) => row.status === "duplicate").length,
    failed: state.results.filter(
      (row) => row.status === "failed" || row.status === "blocked",
    ).length,
  }

  return (
    <section
      id={DIRECTORY_TARGET_IDS.root}
      className="space-y-4 border-t border-border pt-6"
    >
      <div className="space-y-1">
        <Heading3 as="h2">{t("directory.title")}</Heading3>
        <p className="text-sm text-muted-foreground">
          {t("directory.description")}
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <FormField
          label={t("directory.baseUrl")}
          htmlFor={DIRECTORY_TARGET_IDS.url}
          className="min-w-0 flex-1 basis-72"
        >
          {(control) => (
            <Input
              {...control}
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              disabled={state.busy}
              placeholder="https://"
            />
          )}
        </FormField>
        <Button
          variant="outline"
          disabled={state.busy || state.loading}
          onClick={() => void state.configure({ baseUrl: baseUrl.trim() })}
        >
          {t("directory.save")}
        </Button>
        <Button
          variant="ghost"
          disabled={state.busy || state.loading}
          onClick={() => void state.refresh()}
        >
          {t("directory.refresh")}
        </Button>
      </div>
      <div className="flex items-center gap-3">
        <Switch
          id={DIRECTORY_TARGET_IDS.enable}
          checked={state.settings.localOptIn}
          disabled={state.busy || state.loading || !state.gate.remoteEnabled}
          onChange={(localOptIn) => void state.configure({ localOptIn })}
          aria-label={t("directory.enable")}
        />
        <label htmlFor={DIRECTORY_TARGET_IDS.enable} className="text-sm">
          {t("directory.enable")}
        </label>
      </div>
      <InlineMessage
        role={state.gate.reason === "unavailable" ? "alert" : "status"}
        tone={state.gate.reason === "unavailable" ? "warning" : "neutral"}
      >
        {state.loading
          ? t("directory.loading")
          : labels.gate[state.gate.reason]}
      </InlineMessage>
      {state.error && (
        <InlineMessage role="alert" tone="destructive">
          {t("directory.failed")}
        </InlineMessage>
      )}
      {!state.loading &&
        state.gate.effectiveEnabled &&
        !state.rows.length &&
        !state.error && <InlineMessage>{t("directory.empty")}</InlineMessage>}
      {state.rows.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-muted-foreground">
              {t("directory.preview")}
            </p>
            {state.rows.length > 1 && (
              <Button
                variant="outline"
                disabled={disabled}
                onClick={() => void state.run(null, "bookmark")}
              >
                {t("directory.saveAll")}
              </Button>
            )}
          </div>
          <ul className="divide-y divide-border">
            {state.rows.map(({ site, bookmarkId, hasAccount, canPrefill }) => (
              <li key={site.slug} className="space-y-2 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-medium">{site.name}</p>
                    <p className="text-sm wrap-anywhere text-muted-foreground">
                      {new URL(site.homepageUrl).hostname}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {labels.categories[site.siteCategory]} ·{" "}
                      {labels.support[site.allApiHub.supportStatus]}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={
                        disabled ||
                        (!canPrefill && Boolean(bookmarkId || hasAccount))
                      }
                      onClick={() =>
                        void state.run(
                          site,
                          canPrefill ? "account" : "bookmark",
                        )
                      }
                    >
                      {canPrefill ? t("directory.prefill") : t("directory.add")}
                    </Button>
                    {canPrefill && (
                      <Button
                        variant="outline"
                        disabled={disabled || Boolean(bookmarkId || hasAccount)}
                        onClick={() => void state.run(site, "bookmark")}
                      >
                        {t("directory.bookmark")}
                      </Button>
                    )}
                    {bookmarkId && (
                      <Button
                        variant="outline"
                        disabled={disabled}
                        onClick={() => void state.run(site, "update")}
                      >
                        {t("directory.update")}
                      </Button>
                    )}
                  </div>
                </div>
                {(bookmarkId || hasAccount) && (
                  <InlineMessage>{t("directory.duplicate")}</InlineMessage>
                )}
                {!canPrefill && (
                  <p className="text-sm text-muted-foreground">
                    {t("directory.bookmarkOnly")}
                  </p>
                )}
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted-foreground">
                    {t("directory.details")}
                  </summary>
                  <dl className="mt-2 grid gap-1 wrap-anywhere">
                    <dt>{t("directory.homepage")}</dt>
                    <dd>
                      <a
                        className="text-link hover:underline"
                        href={site.homepageUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {site.homepageUrl}
                      </a>
                    </dd>
                    <dt>API Base URL</dt>
                    <dd className="font-mono">{site.apiBaseUrl ?? "—"}</dd>
                    <dt>{t("directory.siteType")}</dt>
                    <dd>{site.allApiHub.siteType}</dd>
                  </dl>
                </details>
                {state.results
                  .filter((result) => result.slug === site.slug)
                  .map((result) => (
                    <InlineMessage
                      key={result.slug}
                      tone={
                        result.status === "failed" ||
                        result.status === "blocked"
                          ? "destructive"
                          : "neutral"
                      }
                    >
                      {labels.results[result.status]}
                    </InlineMessage>
                  ))}
              </li>
            ))}
          </ul>
        </div>
      )}
      {state.results.length > 1 && (
        <InlineMessage>{t("directory.resultSummary", summaries)}</InlineMessage>
      )}
      <details className="border-t border-border pt-4">
        <summary className="cursor-pointer text-sm font-medium">
          {t("directory.advanced")}
        </summary>
        <div className="mt-4 space-y-3">
          <FormField
            label={t("directory.file")}
            error={fileError ? t("directory.invalidJson") : undefined}
          >
            {(control) => (
              <Input
                {...control}
                type="file"
                accept=".json,application/json"
                disabled={state.busy}
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  if (!file) return
                  setFileError(false)
                  if (file.size > 2_000_000) {
                    setFileError(true)
                    return
                  }
                  void file
                    .text()
                    .then(setJson)
                    .catch(() => setFileError(true))
                }}
              />
            )}
          </FormField>
          <FormField
            label={t("directory.json")}
            error={
              parsed && "error" in parsed
                ? parsed.field
                  ? t("directory.invalidField", { field: parsed.field })
                  : t("directory.invalidJson")
                : undefined
            }
          >
            {(control) => (
              <Textarea
                {...control}
                rows={6}
                value={json}
                onChange={(event) => setJson(event.target.value)}
              />
            )}
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              onClick={() =>
                setJson(JSON.stringify(DIRECTORY_JSON_EXAMPLE, null, 2))
              }
            >
              {t("directory.example")}
            </Button>
            <Button
              variant="outline"
              disabled={
                state.busy || state.loading || !parsed || "error" in parsed
              }
              onClick={() => {
                if (parsed?.sites) void state.preview(parsed.sites)
              }}
            >
              {t("directory.preview")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setJson("")
                setFileError(false)
              }}
            >
              {t("directory.clear")}
            </Button>
          </div>
        </div>
      </details>
      <DirectoryObservationSection
        key={state.settings.baseUrl}
        gate={state.observationGate}
        acceptedAt={state.settings.observationConsentAcceptedAt}
        loading={state.loading}
        busy={state.busy}
        onOptInChange={(observationOptIn) =>
          state.configure({ observationOptIn })
        }
        onBlocked={state.refresh}
      />
    </section>
  )
}
