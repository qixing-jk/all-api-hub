import { fireEvent, render, screen } from "@testing-library/react"
import { useState } from "react"
import { afterEach, beforeEach, expect, it, vi } from "vitest"

import {
  fillEmptyFeedback,
  findFeedbackEditor,
  writeFeedback,
} from "~/services/checkin/feedback/githubHint"
import {
  CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
  CHECKIN_FEEDBACK_ISSUE_URL,
} from "~/services/checkin/feedback/githubIssue"

const composer =
  CHECKIN_FEEDBACK_ISSUE_URL + "?template=" + CHECKIN_FEEDBACK_ISSUE_TEMPLATE
const label = "Problem description or extension feedback / 问题描述或扩展反馈"

function Form({ transform = (value: string) => value }) {
  const [value, setValue] = useState("")
  return (
    <>
      <label id="dynamic-label">
        {label}
        <span>*</span>
      </label>
      <textarea
        aria-labelledby="dynamic-label"
        value={value}
        onChange={(e) => setValue(transform(e.target.value))}
      />
      <textarea aria-label="Brief summary / 简短摘要" />
      <output>{value}</output>
    </>
  )
}
beforeEach(() => vi.stubGlobal("location", new URL(composer)))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function renderGitHubRoot(loaded = false) {
  const root = document.createElement("react-app")
  if (loaded) root.classList.add("loaded")
  document.body.append(root)
  return root
}

it.each(["my draft", ""])(
  "protects early input %j as the editor mounts",
  async (value) => {
    const pending = fillEmptyFeedback("report", () => true)
    render(<textarea id="feedback" />)
    const editor = findFeedbackEditor()!
    fireEvent.input(editor, { target: { value } })
    expect(await pending).toBe(value ? "draft" : "cleared")
    expect(editor).toHaveValue(value)
  },
)

it("gives up when the form never mounts", async () => {
  vi.useFakeTimers()
  const pending = fillEmptyFeedback("report", () => true)
  await vi.advanceTimersByTimeAsync(3000)
  expect(await pending).toBe("fallback")
})

it("ignores other fields while waiting for a late feedback editor", async () => {
  vi.useFakeTimers()
  render(<input aria-label="summary" />)
  const pending = fillEmptyFeedback("report", () => true)
  const summary = screen.getByLabelText("summary")
  fireEvent(summary, new Event("beforeinput", { bubbles: true }))
  fireEvent.input(summary, { target: { value: "unrelated" } })
  render(<textarea id="feedback" />)
  await vi.advanceTimersByTimeAsync(100)
  const editor = findFeedbackEditor()!
  fireEvent.input(editor, { target: { value: "draft" } })
  expect(await pending).toBe("draft")
  expect(editor).toHaveValue("draft")
})

it("refuses writes to a detached editor", async () => {
  const form = render(<textarea id="feedback" />)
  const editor = findFeedbackEditor()!
  form.unmount()
  expect(await writeFeedback(editor, "report")).toBe("fallback")
  expect(editor).toHaveValue("")
})

it("waits for the GitHub root commit, then fills the controlled editor without a fixed delay", async () => {
  vi.useFakeTimers()
  const root = renderGitHubRoot()
  render(<Form />, { container: root })
  const editor = findFeedbackEditor()!
  const mirrored = vi.fn()
  const pending = fillEmptyFeedback("report", () => true, mirrored)
  await vi.advanceTimersByTimeAsync(1750)
  expect(editor).toHaveValue("")
  root.classList.add("loaded")
  await vi.advanceTimersByTimeAsync(50)
  expect(screen.getByRole("status")).toHaveTextContent("report")
  expect(mirrored).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(2000)
  expect(await pending).toBe("filled")
})

it("waits for a replacement root to restore its draft before retrying", async () => {
  vi.useFakeTimers()
  const first = render(<textarea id="feedback" />, {
    container: renderGitHubRoot(true),
  })
  const pending = fillEmptyFeedback("report", () => true)
  await vi.advanceTimersByTimeAsync(25)
  expect(findFeedbackEditor()).toHaveValue("report")
  first.unmount()
  await vi.advanceTimersByTimeAsync(250)
  const root = renderGitHubRoot()
  render(<textarea id="feedback" />, { container: root })
  const editor = findFeedbackEditor()!
  const input = vi.fn()
  editor.addEventListener("input", input)
  await vi.advanceTimersByTimeAsync(500)
  editor.value = "restored draft"
  root.classList.add("loaded")
  await vi.advanceTimersByTimeAsync(3000)
  expect(input).not.toHaveBeenCalled()
  expect(await pending).toBe("draft")
  expect(editor).toHaveValue("restored draft")
})

it("retries a silent reset only after the root is ready again", async () => {
  vi.useFakeTimers()
  const root = renderGitHubRoot(true)
  render(<textarea id="feedback" />, { container: root })
  const editor = findFeedbackEditor()!
  const input = vi.fn()
  editor.addEventListener("input", input)
  const pending = fillEmptyFeedback("report", () => true)
  await vi.advanceTimersByTimeAsync(1600)
  expect(editor).toHaveValue("report")
  root.classList.remove("loaded")
  editor.value = ""
  await vi.advanceTimersByTimeAsync(200)
  expect(editor).toHaveValue("")
  root.classList.add("loaded")
  await vi.advanceTimersByTimeAsync(30)
  expect(editor).toHaveValue("report")
  expect(input).toHaveBeenCalledTimes(2)
  editor.defaultValue = "report"
  await vi.advanceTimersByTimeAsync(2000)
  expect(await pending).toBe("filled")
})

it("stops after a user types and clears a replacement before it becomes ready", async () => {
  vi.useFakeTimers()
  const root = renderGitHubRoot()
  const form = render(<textarea id="feedback" key="old" />, { container: root })
  const pending = fillEmptyFeedback("report", () => true)
  form.rerender(<textarea id="feedback" key="new" />)
  const replacement = findFeedbackEditor()!
  fireEvent.input(replacement, { target: { value: "typing" } })
  fireEvent.input(replacement, { target: { value: "" } })
  root.classList.add("loaded")
  await vi.advanceTimersByTimeAsync(6000)
  expect(await pending).toBe("cleared")
  expect(replacement).toHaveValue("")
})

it("still fills once when neither the root nor the editor signals acceptance", async () => {
  vi.useFakeTimers()
  render(<textarea id="feedback" />, { container: renderGitHubRoot() })
  const editor = findFeedbackEditor()!
  const input = vi.fn()
  editor.addEventListener("input", input)
  const pending = fillEmptyFeedback("report", () => true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await pending).toBe("filled")
  expect(input).toHaveBeenCalledOnce()
  expect(editor).toHaveValue("report")
})

it.each([500, 2000])(
  "does not refill after a user clears the editor at %ims",
  async (delay) => {
    vi.useFakeTimers()
    render(<textarea id="feedback" />)
    const editor = findFeedbackEditor()!
    const pending = fillEmptyFeedback("report", () => true)
    await vi.advanceTimersByTimeAsync(delay)
    fireEvent.input(editor, { target: { value: "editing" } })
    fireEvent.input(editor, { target: { value: "" } })
    await vi.advanceTimersByTimeAsync(6000)
    expect(await pending).toBe("cleared")
    expect(editor).toHaveValue("")
  },
)

it("reacquires a remounted empty editor before retrying", async () => {
  vi.useFakeTimers()
  const form = render(<textarea id="feedback" key="old" />)
  const pending = fillEmptyFeedback("report", () => true)
  await vi.advanceTimersByTimeAsync(2000)
  expect(findFeedbackEditor()).toHaveValue("report")
  form.rerender(<textarea id="feedback" key="new" />)
  const replacement = findFeedbackEditor()
  expect(replacement).toHaveValue("")
  await vi.advanceTimersByTimeAsync(6000)
  expect(await pending).toBe("filled")
  expect(replacement).toHaveValue("report")
})

it("stops retrying after the hint is withdrawn", async () => {
  vi.useFakeTimers()
  render(<textarea id="feedback" />)
  const editor = findFeedbackEditor()!
  let current = true
  const pending = fillEmptyFeedback("report", () => current)
  await vi.advanceTimersByTimeAsync(2000)
  expect(editor).toHaveValue("report")
  editor.value = ""
  current = false
  await vi.advanceTimersByTimeAsync(6000)
  expect(await pending).toBe("fallback")
  expect(editor).toHaveValue("")
})

it("updates the uniquely labelled controlled editor, leaving adjacent fields alone", async () => {
  render(<Form />)
  const editor = findFeedbackEditor()!
  expect(editor).toBe(
    screen.getByRole("textbox", { name: /Problem description/ }),
  )
  expect(await writeFeedback(editor, "report")).toBe("filled")
  expect(screen.getByRole("status")).toHaveTextContent("report")
  expect(screen.getByRole("textbox", { name: /Brief summary/ })).toHaveValue("")
})

it("restores the original value after the host truncates a write", async () => {
  render(<Form transform={(value) => value.slice(0, 9)} />)
  const editor = findFeedbackEditor()!
  fireEvent.change(editor, { target: { value: "draft" } })
  expect(await writeFeedback(editor, "draft and report")).toBe("fallback")
  expect(editor).toHaveValue("draft")
})

it("preserves a draft restored asynchronously by the host", async () => {
  render(<textarea id="feedback" />)
  const editor = findFeedbackEditor()!
  const pending = writeFeedback(editor, "report")
  editor.value = "restored draft"
  expect(await pending).toBe("draft")
  expect(editor).toHaveValue("restored draft")
})

it("never rolls back a concurrent edit", async () => {
  render(<Form />)
  const editor = findFeedbackEditor()!
  const pending = writeFeedback(editor, "report")
  fireEvent.input(editor, { target: { value: "my change" } })
  expect(await pending).toBe("edited")
  expect(editor).toHaveValue("my change")
})

it("refuses ambiguous, hidden, read-only and unrelated fields", () => {
  render(
    <>
      <textarea id="feedback" />
      <textarea name="feedback" />
    </>,
  )
  expect(findFeedbackEditor()).toBeNull()
  const editor = document.querySelector("textarea")!
  editor.hidden = true
  const second = document.querySelector<HTMLTextAreaElement>("textarea[name]")!
  second.readOnly = true
  expect(findFeedbackEditor()).toBeNull()
  second.readOnly = false
  expect(findFeedbackEditor()).toBe(second)
  for (const url of [
    CHECKIN_FEEDBACK_ISSUE_URL,
    composer + "&template=other",
    composer.replace("all-api-hub", "other"),
    "https://github.com/login",
    composer.replace("github.com", "github.example"),
  ]) {
    vi.stubGlobal("location", new URL(url))
    expect(findFeedbackEditor()).toBeNull()
  }
})
