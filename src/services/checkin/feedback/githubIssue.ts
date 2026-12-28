import { REPO_URL } from "~/constants/about"

/** Destination and budgets shared by report links and background navigation validation. */
export const CHECKIN_FEEDBACK_ISSUE_URL = `${REPO_URL}/issues/new`
export const CHECKIN_FEEDBACK_ISSUE_TEMPLATE = "checkin_adaptation.yml"
export const CHECKIN_FEEDBACK_ISSUE_LIMITS = {
  urlLength: 6000,
  titleLength: 200,
  versionLength: 100,
  browserInfoLength: 200,
  summaryLength: 300,
  presentationTimeoutMs: 8000,
  editorWaitMs: 3000,
  editorPollMs: 100,
  editorReadbackMs: 100,
  editorSignalTimeoutMs: 2000,
  navigationPollMs: 500,
  hintLifetimeMs: 30 * 60 * 1000,
} as const

/** GitHub issue-form IDs; keep their wire values aligned with checkin_adaptation.yml. */
export const CHECKIN_FEEDBACK_ISSUE_FIELDS = {
  TEMPLATE: "template",
  TITLE: "title",
  SITE_URL: "site-url",
  VERSION: "extension-version",
  BROWSER_INFO: "browser-info",
  SUMMARY: "summary",
  FEEDBACK: "feedback",
} as const

export interface GitHubFeedbackHint {
  /** Same public Markdown as the copy action, never the account snapshot. */
  report: string
  /** Omit sections already carried in full by native form fields. */
  feedback: string
}

export type GitHubFeedbackHintPresentation =
  | (GitHubFeedbackHint & {
      expiresAt: number
      composerKey: string
      withdraw?: false
    })
  | { withdraw: true }

/** Compare decoded issue fields, ignoring query order, anchors and login metadata. */
export function checkInFeedbackComposerKey(url: string) {
  try {
    const candidate = new URL(url)
    const target = new URL(CHECKIN_FEEDBACK_ISSUE_URL)
    const templates = candidate.searchParams.getAll(
      CHECKIN_FEEDBACK_ISSUE_FIELDS.TEMPLATE,
    )
    if (
      candidate.origin !== target.origin ||
      candidate.pathname !== target.pathname ||
      templates.length !== 1 ||
      templates[0] !== CHECKIN_FEEDBACK_ISSUE_TEMPLATE
    )
      return null
    return JSON.stringify(
      Object.values(CHECKIN_FEEDBACK_ISSUE_FIELDS).map((field) =>
        candidate.searchParams.getAll(field),
      ),
    )
  } catch {
    return null
  }
}

/** Require exactly one check-in template, including after a login redirect. */
export function isCheckInFeedbackComposer(url: string): boolean {
  return checkInFeedbackComposerKey(url) !== null
}
