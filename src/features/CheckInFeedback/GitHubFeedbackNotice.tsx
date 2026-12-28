import { CircleCheck, TriangleAlert } from "lucide-react"
import { useState } from "react"
import { useTranslation } from "react-i18next"

import {
  ContentNotice,
  ContentNoticeAction,
} from "~/components/toast/ContentNotice"
import { RuntimeActionIds } from "~/constants/runtimeActions"
import notify from "~/lib/notify/content"
import {
  fillEmptyFeedback,
  findFeedbackEditor,
  watchFeedbackEdits,
  writeFeedback,
  type FeedbackResult,
} from "~/services/checkin/feedback/githubHint"
import {
  checkInFeedbackComposerKey,
  CHECKIN_FEEDBACK_ISSUE_LIMITS as limits,
  type GitHubFeedbackHintPresentation,
} from "~/services/checkin/feedback/githubIssue"
import { sendRuntimeActionMessage } from "~/utils/browser/runtimeMessages"

type Presentation = Exclude<GitHubFeedbackHintPresentation, { withdraw: true }>
type Insertion = { before: string; after: string; edited?: boolean }
type Result = "draft" | "fallback" | "undoFailed" | Insertion
const toastId = "checkin-feedback-paste"
let active: { expiresAt: number; dispose: () => void } | undefined

/** Only a background-armed, top-frame composer can receive this notice. */
export async function showGitHubFeedbackHint(
  hint: GitHubFeedbackHintPresentation,
) {
  if (hint.withdraw) {
    active?.dispose()
    return true
  }
  if (
    checkInFeedbackComposerKey(location.href) !== hint.composerKey ||
    hint.expiresAt <= Date.now() ||
    !hint.feedback
  )
    return false
  if (active?.expiresAt === hint.expiresAt) return true
  active?.dispose()
  // A textarea exposes LF even when the copied diagnostics contain CRLF.
  return startDelivery({
    ...hint,
    feedback: hint.feedback.replace(/\r\n?/g, "\n"),
  })
}

/** One delivery owns both the early acknowledgement and later page actions. */
function startDelivery(hint: Presentation) {
  const insertion = { before: "", after: hint.feedback }
  let automatic = true
  let pending = true
  let retiring = false
  let unwatch: (() => void) | undefined
  const delivery = { expiresAt: hint.expiresAt, dispose }
  active = delivery
  const current = () =>
    active === delivery &&
    Date.now() < hint.expiresAt &&
    checkInFeedbackComposerKey(location.href) === hint.composerKey
  const timer = setInterval(() => {
    if (!current()) dispose()
  }, limits.navigationPollMs)

  /** A withdrawn page may still return from login with a pending report. */
  function dispose() {
    unwatch?.()
    clearInterval(timer)
    if (active === delivery) {
      active = undefined
      notify.remove(toastId)
    }
  }

  /** End replay on reload without removing the page-local copy or actions. */
  async function retire() {
    if (!pending || retiring) return
    retiring = true
    // Give a restarting worker time to recover after two immediate attempts.
    for (const delay of [0, 0, 1000]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
      if (Date.now() >= hint.expiresAt) break
      const result = await sendRuntimeActionMessage<{ success: boolean }>(
        { action: RuntimeActionIds.DismissCheckInFeedbackHint },
        { maxAttempts: 1 },
      ).catch(() => undefined)
      pending = !result?.success
      if (!pending) break
    }
    retiring = false
  }

  /** Replace the same notice, including its current action snapshot. */
  function present(result: Result) {
    notify.custom(
      <GitHubFeedbackNotice
        key={hint.expiresAt}
        hint={hint}
        result={result}
        current={current}
        onChange={() => change(result)}
        onClose={() => {
          void retire()
          dispose()
        }}
      />,
      { id: toastId, duration: hint.expiresAt - Date.now() },
    )
  }

  /**
   * Each write observes input until readback. Afterwards, keep tracking edits
   * across remounts while a retry or undo could still affect the user's text.
   */
  function settle(outcome: FeedbackResult, snapshot = insertion) {
    if (!current()) return
    automatic = false
    unwatch?.()
    // A full selection can paste the same report back. Only use its presence
    // as positive evidence after our own write, never to claim an initial draft.
    const state =
      typeof outcome === "object"
        ? outcome.replacement.includes(hint.feedback)
          ? "edited"
          : "replaced"
        : outcome
    const filled = state === "filled" || state === "edited"
    if (filled || state === "cleared") void retire()
    if (filled) present({ ...snapshot, edited: state === "edited" })
    else
      present(state === "draft" || state === "replaced" ? "draft" : "fallback")
    if ((!pending || retiring) && !filled && state !== "replaced") return
    unwatch = watchFeedbackEdits((edit, value) => {
      if (edit === "cleared" || (filled && edit !== state))
        settle(edit, snapshot)
      // Native undo can restore the report without selecting the draft.
      else if (state === "replaced" && value.includes(hint.feedback))
        settle("edited", snapshot)
    })
  }

  /** Undo ends replay immediately, even if the host remounts during readback. */
  async function change(result: Result) {
    if (!current() || result === "fallback" || result === "undoFailed") return
    automatic = false
    unwatch?.()
    const editor = findFeedbackEditor()
    if (result === "draft") {
      if (!editor) return settle("fallback")
      const before = editor.value
      const after = before
        ? before + "\n\n---\n\n" + hint.feedback
        : hint.feedback
      settle(await writeFeedback(editor, after), { before, after })
    } else {
      void retire()
      if (result.edited || editor?.value !== result.after)
        return settle("fallback")
      const restored = await writeFeedback(editor, result.before)
      if (restored !== "filled") {
        if (current()) present("undoFailed")
        return
      }
      settle(result.before ? "draft" : "fallback")
    }
  }

  // A controlled mirror can acknowledge delivery before the reset window ends.
  return new Promise<boolean>((resolve, reject) => {
    const watching = () => automatic && current()
    void fillEmptyFeedback(hint.feedback, watching, () => {
      present(insertion)
      resolve(true)
    })
      .then((fill) => {
        if (!watching()) return resolve(false)
        settle(fill)
        resolve(true)
      })
      .catch(reject)
  })
}

/** Keep report actions inside the isolated extension notification host. */
function GitHubFeedbackNotice({
  hint,
  result,
  current,
  onChange,
  onClose,
}: {
  hint: Presentation
  result: Result
  current: () => boolean
  onChange: () => Promise<void>
  onClose: () => void
}) {
  const { t } = useTranslation("accountDialog")
  const [busy, setBusy] = useState(false)
  const [copyStatus, setCopyStatus] = useState<string>()
  const filled = typeof result === "object"
  const draft = result === "draft"
  const undoFailed = result === "undoFailed"

  /** Disable repeat clicks while the host reflects the requested change. */
  async function changeDraft() {
    if (busy) return
    setBusy(true)
    try {
      await onChange()
    } finally {
      setBusy(false)
    }
  }

  /** Copy the complete report even when some fields were prefilled separately. */
  async function copy() {
    if (!current()) return
    try {
      await navigator.clipboard.writeText(hint.report)
      setCopyStatus(t("checkInFeedback.copied"))
    } catch {
      setCopyStatus(t("checkInFeedback.githubCopyFailed"))
    }
  }
  const title = undoFailed
    ? t("checkInFeedback.githubUndoFailed")
    : filled
      ? result.before
        ? t("checkInFeedback.githubAppended")
        : t("checkInFeedback.githubFilled")
      : draft
        ? t("checkInFeedback.githubDraft")
        : t("checkInFeedback.githubHintTitle")
  return (
    <ContentNotice
      title={title}
      icon={filled ? CircleCheck : TriangleAlert}
      iconClassName={filled ? "text-success-text" : "text-warning-text"}
      onClose={onClose}
      actions={
        <>
          {filled && !result.edited && (
            <ContentNoticeAction
              variant="ghost"
              disabled={busy}
              onClick={() => void changeDraft()}
            >
              {result.before
                ? t("checkInFeedback.githubUndoAppend")
                : t("checkInFeedback.githubUndo")}
            </ContentNoticeAction>
          )}
          <ContentNoticeAction
            variant={result === "fallback" ? "default" : "secondary"}
            onClick={() => void copy()}
          >
            {result === "fallback"
              ? t("checkInFeedback.githubRecopy")
              : t("checkInFeedback.githubCopy")}
          </ContentNoticeAction>
          {draft && (
            <ContentNoticeAction
              disabled={busy}
              onClick={() => void changeDraft()}
            >
              {t("checkInFeedback.githubAppend")}
            </ContentNoticeAction>
          )}
          {(filled || undoFailed) && (
            <ContentNoticeAction
              onClick={() => {
                if (!current()) return
                const editor = findFeedbackEditor()
                editor?.focus({ preventScroll: true })
                editor?.scrollIntoView({ block: "center" })
              }}
            >
              {t("checkInFeedback.githubLocate")}
            </ContentNoticeAction>
          )}
        </>
      }
    >
      <p>
        {undoFailed
          ? t("checkInFeedback.githubUndoFailedHint")
          : filled
            ? result.before
              ? t("checkInFeedback.githubAppendedHint")
              : t("checkInFeedback.githubReview")
            : draft
              ? t("checkInFeedback.githubDraftHint")
              : t("checkInFeedback.githubHint")}
      </p>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </ContentNotice>
  )
}
