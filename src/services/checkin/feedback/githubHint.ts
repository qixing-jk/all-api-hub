import {
  CHECKIN_FEEDBACK_ISSUE_FIELDS,
  isCheckInFeedbackComposer,
  CHECKIN_FEEDBACK_ISSUE_LIMITS as limits,
} from "./githubIssue"

// GitHub uses generated IDs and aria-labelledby, even for the required
// Markdown editor. Match the template label, never the first textarea.
const feedbackLabel =
  "Problem description or extension feedback / 问题描述或扩展反馈"

/** Match editable controls by their associated label or explicit field ID. */
function matchesFeedbackField(editor: HTMLTextAreaElement) {
  if (
    editor.disabled ||
    editor.readOnly ||
    editor.closest('[hidden], [inert], [aria-hidden="true"]') ||
    editor.checkVisibility?.({
      visibilityProperty: true,
      opacityProperty: true,
    }) === false
  )
    return false
  const labelledBy = editor
    .getAttribute("aria-labelledby")
    ?.split(/\s+/)
    .map((id) => document.getElementById(id)?.textContent)
    .join(" ")
  const label =
    labelledBy ||
    editor.getAttribute("aria-label") ||
    editor.labels?.[0]?.textContent
  if (label) return label.replace(/\s*\*\s*$/, "").trim() === feedbackLabel
  return (
    editor.id === CHECKIN_FEEDBACK_ISSUE_FIELDS.FEEDBACK ||
    editor.name === CHECKIN_FEEDBACK_ISSUE_FIELDS.FEEDBACK
  )
}

/** The same check guards automatic insertion, explicit append and undo. */
export function findFeedbackEditor() {
  if (!isCheckInFeedbackComposer(location.href)) return null
  const editors = Array.from(document.querySelectorAll("textarea")).filter(
    matchesFeedbackField,
  )
  return editors.length === 1 ? editors[0]! : null
}

/** Optional pre-write hint only. GitHub's new issue page can lack react-app. */
function rootLoaded(editor: HTMLTextAreaElement) {
  return editor.closest("react-app")?.classList.contains("loaded")
}

type Edit = "cleared" | "edited" | { replacement: string }
export type FeedbackResult = Edit | "filled" | "draft" | "fallback" | "reset"

/**
 * Capture the replacement at input time. A subsequent deletion may remove
 * sensitive text before the asynchronous readback sees it.
 */
export function watchFeedbackEdits(
  onEdit: (edit: Edit, value: string) => void,
) {
  let selected: HTMLTextAreaElement | null = null
  const before = (event: Event) => {
    const editor = event.target
    selected =
      editor instanceof HTMLTextAreaElement &&
      editor.value &&
      editor.selectionStart === 0 &&
      editor.selectionEnd === editor.value.length
        ? editor
        : null
  }
  const input = (event: Event) => {
    const editor = event.target
    const replaced = selected === event.target
    selected = null
    if (
      editor instanceof HTMLTextAreaElement &&
      editor === findFeedbackEditor()
    ) {
      const value = editor.value
      onEdit(
        !value ? "cleared" : replaced ? { replacement: value } : "edited",
        value,
      )
    }
  }
  document.addEventListener("beforeinput", before, true)
  document.addEventListener("input", input, true)
  return () => {
    document.removeEventListener("beforeinput", before, true)
    document.removeEventListener("input", input, true)
  }
}

/** Observe remounts, root commits and controlled textarea text updates. */
function editedDuringWait(ms: number, ready?: () => boolean) {
  return new Promise<Edit | undefined>((resolve) => {
    const finish = (edited?: Edit) => {
      unwatch()
      observer?.disconnect()
      clearTimeout(timeout)
      clearInterval(poll)
      resolve(edited)
    }
    const check = () => {
      if (ready?.()) finish()
    }
    const timeout = setTimeout(() => finish(), ms)
    // Assigning .value alone fires neither an input event nor a mutation.
    const poll = ready ? setInterval(check, limits.editorPollMs) : undefined
    const observer = ready ? new MutationObserver(check) : undefined
    const unwatch = watchFeedbackEdits(finish)
    if (observer) {
      observer.observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
        attributeFilter: ["class"],
      })
      check()
    }
  })
}

/** Report an early mirror without ending the bounded reset/restore check. */
export async function fillEmptyFeedback(
  value: string,
  isCurrent: () => boolean,
  onMirror?: () => void,
) {
  if (!findFeedbackEditor()) {
    const edited = await editedDuringWait(
      limits.editorWaitMs,
      () => !isCurrent() || !!findFeedbackEditor(),
    )
    if (edited) return findFeedbackEditor()?.value ? "draft" : "cleared"
  }
  const initial = findFeedbackEditor()
  if (!initial || !isCurrent()) return "fallback"
  if (initial.value) return "draft"
  const edited = await editedDuringWait(limits.editorSignalTimeoutMs, () => {
    const editor = findFeedbackEditor()
    return (
      !isCurrent() ||
      (!!editor && (!!editor.value || rootLoaded(editor) === true))
    )
  })
  if (edited) return findFeedbackEditor()?.value ? "draft" : "cleared"
  // Reacquire the unique field and check for a draft on each attempt.
  for (let attempt = 0; attempt < 2 && isCurrent(); attempt++) {
    const editor = findFeedbackEditor()
    if (!editor) break
    if (editor.value) return "draft"
    const result = await writeFeedback(editor, value, isCurrent, onMirror)
    if (result !== "reset") return result
  }
  return "fallback"
}

/** Use the native setter for controlled editors. Only auto-fill can retry. */
export async function writeFeedback(
  editor: HTMLTextAreaElement,
  value: string,
  isCurrent?: () => boolean,
  onMirror?: () => void,
): Promise<FeedbackResult> {
  const set = Object.getOwnPropertyDescriptor(
    HTMLTextAreaElement.prototype,
    "value",
  )?.set
  if (!set || findFeedbackEditor() !== editor) return "fallback"
  const original = editor.value
  const apply = (text: string) => {
    set.call(editor, text)
    editor.dispatchEvent(new Event("input", { bubbles: true }))
    editor.dispatchEvent(new Event("change", { bubbles: true }))
  }
  const previousDefault = editor.defaultValue
  apply(value)
  const applied = editor.value
  let mirrored = false
  const reconciled = () => {
    if (isCurrent?.() === false) return true
    const current = findFeedbackEditor()
    if (!current) return false
    if (!current.value) return rootLoaded(current) !== false
    if (current.value !== value) return true
    // A controlled mirror is useful for immediate feedback, but GitHub can
    // still clear the value or move it to a different node during restoration.
    if (
      !mirrored &&
      (current !== editor ||
        (previousDefault !== value && current.defaultValue === value))
    ) {
      mirrored = true
      onMirror?.()
    }
    return false
  }
  const edited = isCurrent
    ? await editedDuringWait(limits.editorSignalTimeoutMs, reconciled)
    : await editedDuringWait(limits.editorReadbackMs)
  if (isCurrent?.() === false) return "fallback"
  const current = findFeedbackEditor()
  // Never replay, roll back, or offer undo once the user takes over.
  if (edited) return current?.value ? edited : "cleared"
  // A controlled form can remount during insertion, append or undo.
  if (current?.value === value) return "filled"
  if (current !== editor) return current?.value ? "draft" : "reset"
  if (isCurrent && !editor.value) return "reset"
  // Only roll back a synchronous truncation. A later value can be a restored
  // draft even when it happens to be a prefix of the report.
  if (editor.value !== applied) return "draft"
  if (editor.value !== original && value.startsWith(editor.value))
    apply(original)
  return "fallback"
}
