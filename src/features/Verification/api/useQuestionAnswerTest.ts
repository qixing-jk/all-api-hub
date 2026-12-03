import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"

import { userPreferences } from "~/services/preferences/userPreferences"
import type { VerificationGenerationProgress } from "~/services/verification/aiApiVerification/generationProgress"
import { toSanitizedErrorSummary } from "~/services/verification/aiApiVerification/utils"
import type {
  QuestionAnswerResult,
  QuestionAnswerSettings,
  runQuestionAnswerTest,
} from "~/services/verification/modelQuality/questionAnswer"
import {
  getDefaultQuestionAnswerSettings,
  normalizeQuestionAnswerSettings,
} from "~/services/verification/modelQuality/questionAnswerSettings"

import {
  VERIFICATION_SETTINGS_ERROR_PHASES,
  VERIFICATION_TOOL_STATUSES,
  type VerificationSettingsErrorPhase,
  type VerificationToolStatus,
} from "./types"
import type { VerificationToolRequestParams } from "./verificationToolRequestTypes"

type Options = {
  contextKey: string
  enabled: boolean
  blocked: boolean
  resolveRequest: (
    signal: AbortSignal,
  ) => Promise<VerificationToolRequestParams | null>
  runner: typeof runQuestionAnswerTest
}

type DraftChange = {
  patch: Partial<QuestionAnswerSettings>
  reset: boolean
}

/** Coalesce queued edits while keeping the newest reset as the starting point. */
function mergeDraftChanges(
  earlier: DraftChange | undefined,
  later: DraftChange | undefined,
): DraftChange | undefined {
  if (!later) return earlier
  if (later.reset || !earlier) return later
  return {
    patch: { ...earlier.patch, ...later.patch },
    reset: earlier.reset,
  }
}

/** Owns question drafts and one cancellable run for the current credential context. */
export function useQuestionAnswerTest({
  contextKey,
  enabled,
  blocked,
  resolveRequest,
  runner,
}: Options) {
  const { i18n } = useTranslation()
  const [overrides, setOverrides] = useState<Partial<QuestionAnswerSettings>>()
  const ready = overrides !== undefined
  const { question, referenceAnswer } = normalizeQuestionAnswerSettings(
    overrides,
    getDefaultQuestionAnswerSettings(i18n),
  )
  const [saveError, setSaveError] =
    useState<VerificationSettingsErrorPhase | null>(null)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState<VerificationToolStatus>(
    VERIFICATION_TOOL_STATUSES.Idle,
  )
  const [result, setResult] = useState<QuestionAnswerResult | null>(null)
  const [progress, setProgress] = useState<VerificationGenerationProgress>()
  const [startedAt, setStartedAt] = useState<number>()
  const [error, setError] = useState<string | null>(null)
  const active = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  const pending = useRef<DraftChange | undefined>(undefined)
  const writes = useRef(Promise.resolve())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadGeneration = useRef(0)

  const saveSettings = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    if (!pending.current) return writes.current
    if (mounted.current) {
      setSaving(true)
      setSaveError(null)
    }
    const write = writes.current
      .then(async () => {
        const change = pending.current
        if (!change) return
        pending.current = undefined
        try {
          const saved = change.reset
            ? await userPreferences.resetQuestionAnswerTest(change.patch)
            : await userPreferences.updateQuestionAnswerTest(change.patch)
          if (!saved.ok) throw new Error("Unable to save question settings")
          if (mounted.current) setSaveError(null)
        } catch {
          pending.current = mergeDraftChanges(change, pending.current)
          if (mounted.current)
            setSaveError(VERIFICATION_SETTINGS_ERROR_PHASES.Save)
        }
      })
      .finally(() => {
        if (mounted.current && writes.current === write) setSaving(false)
      })
    writes.current = write
    return write
  }, [])

  const loadSettings = useCallback(() => {
    const generation = ++loadGeneration.current
    setSaveError(null)
    return userPreferences
      .getPreferencesStrict()
      .then((preferences) => {
        if (!mounted.current || generation !== loadGeneration.current) return
        setOverrides(preferences.questionAnswerTest ?? {})
      })
      .catch(() => {
        if (mounted.current && generation === loadGeneration.current)
          setSaveError(VERIFICATION_SETTINGS_ERROR_PHASES.Load)
      })
  }, [])

  useEffect(() => {
    mounted.current = true
    void loadSettings()
    return () => {
      loadGeneration.current += 1
      mounted.current = false
      void saveSettings()
    }
  }, [saveSettings, loadSettings])

  useEffect(() => {
    active.current?.abort()
    active.current = null
    setStatus(VERIFICATION_TOOL_STATUSES.Idle)
    setResult(null)
    setProgress(undefined)
    setStartedAt(undefined)
    setError(null)
    return () => {
      active.current?.abort()
      active.current = null
    }
  }, [contextKey, enabled])

  const updateSettings = useCallback(
    (patch: Partial<QuestionAnswerSettings>) => {
      if (!ready || active.current) return
      setOverrides((current) => ({ ...current, ...patch }))
      pending.current = mergeDraftChanges(pending.current, {
        patch,
        reset: false,
      })
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        void saveSettings()
      }, 250)
    },
    [ready, saveSettings],
  )

  const resetSettings = useCallback(() => {
    if (!ready || active.current) return
    setOverrides({})
    pending.current = { patch: {}, reset: true }
    void saveSettings()
  }, [ready, saveSettings])

  const running = status === VERIFICATION_TOOL_STATUSES.Running
  const canRun =
    enabled && !blocked && ready && Boolean(question.trim()) && !running
  const run = useCallback(() => {
    if (!canRun || active.current) return
    const controller = new AbortController()
    active.current = controller
    const snapshot = { question, referenceAnswer }
    setStatus(VERIFICATION_TOOL_STATUSES.Running)
    setProgress(undefined)
    setStartedAt(Date.now())
    setResult(null)
    setError(null)
    let secrets: string[] = []
    void (async () => {
      try {
        const request = await resolveRequest(controller.signal)
        if (active.current !== controller) return
        if (!request) {
          setStatus(VERIFICATION_TOOL_STATUSES.Idle)
          return
        }
        secrets = request.secrets
        controller.signal.throwIfAborted()
        const answer = await runner({
          ...request,
          ...snapshot,
          onProgress: (progress) => {
            if (active.current === controller && !controller.signal.aborted)
              setProgress(progress)
          },
          abortSignal: controller.signal,
        })
        if (active.current !== controller || controller.signal.aborted) return
        setResult(answer)
        setStatus(VERIFICATION_TOOL_STATUSES.Done)
      } catch (cause) {
        if (active.current !== controller) return
        if (controller.signal.aborted)
          setStatus(VERIFICATION_TOOL_STATUSES.Stopped)
        else {
          setError(toSanitizedErrorSummary(cause, secrets))
          setStatus(VERIFICATION_TOOL_STATUSES.Error)
        }
      } finally {
        if (active.current === controller) active.current = null
      }
    })()
  }, [canRun, question, referenceAnswer, resolveRequest, runner])

  const stop = useCallback(() => {
    active.current?.abort()
    active.current = null
    setStatus(VERIFICATION_TOOL_STATUSES.Stopped)
  }, [])

  return {
    settings: { question, referenceAnswer },
    hasOverrides:
      typeof overrides?.question === "string" ||
      typeof overrides?.referenceAnswer === "string",
    updateSettings,
    resetSettings,
    saveSettings,
    loadSettings,
    ready,
    saving,
    saveError,
    status,
    running,
    result,
    progress,
    startedAt,
    error,
    canRun,
    run,
    stop,
  }
}

export type QuestionAnswerController = ReturnType<typeof useQuestionAnswerTest>
