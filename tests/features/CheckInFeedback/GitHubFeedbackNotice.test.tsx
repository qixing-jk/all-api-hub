import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { I18nextProvider } from "react-i18next"
import { afterEach, expect, it, vi } from "vitest"

import { showGitHubFeedbackHint } from "~/features/CheckInFeedback/GitHubFeedbackNotice"
import { RedemptionToaster } from "~/features/RedemptionAssist/components/RedemptionToaster"
import notify from "~/lib/notify/content"
import accountDialog from "~/locales/en/accountDialog.json"
import common from "~/locales/en/common.json"
import {
  CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
  CHECKIN_FEEDBACK_ISSUE_URL,
  checkInFeedbackComposerKey,
} from "~/services/checkin/feedback/githubIssue"
import { sendRuntimeActionMessage } from "~/utils/browser/runtimeMessages"
import { createResourceTestI18n } from "~~/tests/test-utils/i18n"

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeActionMessage: vi.fn().mockResolvedValue({ success: true }),
}))
const testI18n = await createResourceTestI18n({ en: { accountDialog, common } })
function setup(draft = "") {
  vi.stubGlobal(
    "location",
    new URL(
      CHECKIN_FEEDBACK_ISSUE_URL +
        "?template=" +
        CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
    ),
  )
  render(
    <I18nextProvider i18n={testI18n}>
      <div>
        <textarea id="feedback" defaultValue={draft} />
      </div>
      <RedemptionToaster />
    </I18nextProvider>,
  )
  return screen.getByRole("textbox") as HTMLTextAreaElement
}
afterEach(async () => {
  await act(async () => {
    await showGitHubFeedbackHint({ withdraw: true })
    notify.remove()
  })
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})
const hint = {
  composerKey: checkInFeedbackComposerKey(
    CHECKIN_FEEDBACK_ISSUE_URL + "?template=" + CHECKIN_FEEDBACK_ISSUE_TEMPLATE,
  )!,
  feedback: "details",
  report: "Site and details",
  expiresAt: Date.now() + 60_000,
}

async function presentHint(offset: number) {
  await act(async () => {
    const pending = showGitHubFeedbackHint({
      ...hint,
      expiresAt: hint.expiresAt + offset,
    })
    await vi.advanceTimersByTimeAsync(6000)
    await pending
  })
}

it("confirms GitHub's controlled mirror without a react-app ancestor or another timeout", async () => {
  vi.useFakeTimers()
  const editor = setup()
  await act(async () => {
    const pending = showGitHubFeedbackHint({
      ...hint,
      expiresAt: hint.expiresAt + 6,
    })
    await vi.advanceTimersByTimeAsync(2000)
    expect(editor).toHaveValue("details")
    expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
    editor.defaultValue = editor.value
    await vi.advanceTimersByTimeAsync(10)
    await pending
  })
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
  await advance(2000)
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

const longReport = "x".repeat(8633)

async function advance(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function presentMirroredReport(offset: number) {
  vi.useFakeTimers()
  const placeholder = setup()
  // Keep the host's synchronous defaultValue independent of React's test root.
  const editor = placeholder.cloneNode() as HTMLTextAreaElement
  placeholder.replaceWith(editor)
  const writes = vi.fn(() => {
    editor.defaultValue = editor.value
  })
  editor.addEventListener("input", writes)
  const presented = vi.fn()
  await act(async () => {
    void showGitHubFeedbackHint({
      composerKey: hint.composerKey,
      feedback: longReport,
      report: longReport,
      expiresAt: hint.expiresAt + offset,
    }).then(presented)
    await vi.advanceTimersByTimeAsync(2010)
  })
  expect(presented).toHaveBeenCalledWith(true)
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  return { editor, writes }
}

it("recovers a silent clear one second after the controlled mirror", async () => {
  const { editor, writes } = await presentMirroredReport(100)
  await advance(990)
  editor.value = ""
  await advance(150)
  expect(writes).toHaveBeenCalledTimes(2)
  expect(editor.value).toBe(longReport)
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
  expect(screen.getByText("Undo insertion")).toBeVisible()
  await advance(2000)
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(screen.getByText("Undo insertion")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("locates and undoes the retry even without another mirror", async () => {
  const { editor } = await presentMirroredReport(112)
  const current = document.createElement("textarea")
  current.id = "feedback"
  editor.replaceWith(current)
  await advance(150)
  expect(current.value).toBe(longReport)
  fireEvent.click(screen.getByText("Find editor"))
  expect(current).toHaveFocus()
  fireEvent.click(screen.getByText("Undo insertion"))
  await advance(2500)
  expect(current).toHaveValue("")
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("honors undo while the host is replacing the empty editor before retry", async () => {
  const { editor, writes } = await presentMirroredReport(116)
  const parent = editor.parentElement!
  editor.remove()
  fireEvent.click(screen.getByText("Undo insertion"))
  editor.value = ""
  parent.append(editor)
  await advance(3000)
  expect(writes).toHaveBeenCalledOnce()
  expect(editor).toHaveValue("")
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  expect(screen.getByText("Copy report again")).toBeVisible()
})

it("preserves a middle deletion without offering the original report again", async () => {
  const { editor } = await presentMirroredReport(113)
  const edited = longReport.slice(0, 4000) + longReport.slice(4001)
  fireEvent.input(editor, { target: { value: edited } })
  await advance(2500)
  expect(editor.value).toBe(edited)
  expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  expect(screen.getByText("Find editor")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("retargets locate and undo after a late remount and never replays the undo", async () => {
  const { editor } = await presentMirroredReport(101)
  await advance(290)
  const replacement = editor.cloneNode(true) as HTMLTextAreaElement
  editor.replaceWith(replacement)
  await advance(10)
  fireEvent.click(screen.getByText("Find editor"))
  expect(replacement).toHaveFocus()
  fireEvent.click(screen.getByText("Undo insertion"))
  await advance(3000)
  expect(replacement).toHaveValue("")
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("corrects the early notice when a mirrored retry is cleared too", async () => {
  const { editor, writes } = await presentMirroredReport(102)
  editor.value = ""
  await advance(150)
  expect(writes).toHaveBeenCalledTimes(2)
  editor.value = ""
  await advance(3000)
  expect(writes).toHaveBeenCalledTimes(2)
  expect(editor).toHaveValue("")
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

function replaceSelection(editor: HTMLTextAreaElement, value: string) {
  editor.select()
  fireEvent(editor, new InputEvent("beforeinput", { bubbles: true }))
  fireEvent.input(editor, { target: { value } })
}

it.each(["same", "surrounded", "historyUndo"])(
  "keeps a restored report user-owned after a middle deletion (%s)",
  async (action) => {
    const { editor } = await presentMirroredReport(117)
    await advance(190)
    const text =
      action === "surrounded" ? "intro " + longReport + " notes" : longReport
    if (action === "historyUndo") {
      replaceSelection(editor, "my draft")
      await advance(20)
      expect(screen.getByText("Append to draft")).toBeVisible()
      expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
      fireEvent.input(editor, {
        inputType: "historyUndo",
        target: { value: text },
      })
    } else {
      replaceSelection(editor, text)
    }
    await advance(20)
    expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
    const edited = text.slice(0, 4316) + text.slice(4317)
    fireEvent.input(editor, { target: { value: edited } })
    await advance(2500)
    expect(editor.value).toBe(edited)
    expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
    expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
    expect(screen.getByText("Find editor")).toBeVisible()
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  },
)

it("recognizes native undo even after the pending copy was already retired", async () => {
  const { editor } = await presentMirroredReport(118)
  await advance(2500)
  replaceSelection(editor, "different draft")
  expect(screen.getByText("Append to draft")).toBeVisible()
  fireEvent.input(editor, {
    inputType: "historyUndo",
    target: { value: longReport },
  })
  fireEvent.input(editor, { target: { value: longReport.slice(1) } })
  expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("protects a user's own replacement and lets them undo only a later append", async () => {
  const { editor } = await presentMirroredReport(103)
  replaceSelection(editor, "edited draft")
  await advance(2500)
  expect(editor).toHaveValue("edited draft")
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Append to draft"))
  await advance(150)
  fireEvent.click(screen.getByText("Undo append"))
  await advance(150)
  expect(editor).toHaveValue("edited draft")
})

it.each(["clear", "undo"])(
  "retires the pending report on %s before an empty remount",
  async (action) => {
    const { editor } = await presentMirroredReport(
      action === "clear" ? 110 : 111,
    )
    if (action === "clear") fireEvent.input(editor, { target: { value: "" } })
    else fireEvent.click(screen.getByText("Undo insertion"))
    const replacement = document.createElement("textarea")
    replacement.id = "feedback"
    editor.replaceWith(replacement)
    await advance(3000)
    expect(replacement).toHaveValue("")
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
    expect(screen.getByText("Copy report again")).toBeVisible()
  },
)

it("does not replay after the user clears a mirrored replacement", async () => {
  const { editor } = await presentMirroredReport(104)
  const replacement = editor.cloneNode(true) as HTMLTextAreaElement
  editor.replaceWith(replacement)
  fireEvent.input(replacement, { target: { value: "" } })
  await advance(3000)
  expect(replacement).toHaveValue("")
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("keeps the report but disables undo when the user edits after the early notice", async () => {
  const { editor } = await presentMirroredReport(108)
  fireEvent.input(editor, { target: { value: longReport + " notes" } })
  fireEvent.input(editor, { target: { value: longReport } })
  await advance(2500)
  expect(editor.value).toBe(longReport)
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("does not retry or restore a withdrawn notice after an early mirror", async () => {
  const { editor, writes } = await presentMirroredReport(105)
  await act(async () => {
    await showGitHubFeedbackHint({ withdraw: true })
  })
  editor.value = ""
  await advance(3000)
  expect(writes).toHaveBeenCalledOnce()
  expect(editor).toHaveValue("")
  expect(
    screen.queryByText("All API Hub · Report filled in"),
  ).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it("respects explicit dismissal while the mirrored write is still settling", async () => {
  const { editor, writes } = await presentMirroredReport(106)
  fireEvent.click(screen.getByRole("button", { name: common.actions.close }))
  editor.value = ""
  await advance(3000)
  expect(writes).toHaveBeenCalledOnce()
  expect(screen.queryByRole("region")).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("corrects a mirrored success when the editor is no longer unique", async () => {
  const { editor, writes } = await presentMirroredReport(107)
  editor.after(editor.cloneNode(true))
  await advance(3000)
  expect(writes).toHaveBeenCalledOnce()
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it("recognizes a remounted editor retaining this insertion and targets it for undo", async () => {
  vi.useFakeTimers()
  const editor = setup()
  const replacement = editor.cloneNode() as HTMLTextAreaElement
  const input = vi.fn()
  replacement.addEventListener("input", input)
  editor.addEventListener("input", () => {
    replacement.defaultValue = editor.value
    editor.replaceWith(replacement)
  })
  await presentHint(7)
  expect(replacement).toHaveValue("details")
  expect(input).not.toHaveBeenCalled()
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  await act(async () => {
    fireEvent.click(screen.getByText("Undo insertion"))
    await vi.advanceTimersByTimeAsync(150)
  })
  expect(replacement).toHaveValue("")
})

it("does not claim or offer to undo an identical pre-existing draft", async () => {
  vi.useFakeTimers()
  const editor = setup(hint.feedback)
  await presentHint(8)
  expect(editor).toHaveValue("details")
  expect(screen.getByText("Append to draft")).toBeVisible()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  replaceSelection(editor, "details + my notes")
  fireEvent.input(editor, { target: { value: "detail + my notes" } })
  expect(screen.getByText("Append to draft")).toBeVisible()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it.each(["details + my notes", "details"])(
  "protects a user edit during readback even when the final text is %s",
  async (text) => {
    vi.useFakeTimers()
    const editor = setup()
    const input = vi.fn()
    editor.addEventListener("input", input)
    editor.addEventListener(
      "input",
      () => {
        setTimeout(() => {
          fireEvent.input(editor, { target: { value: "details + my notes" } })
          if (text === "details")
            fireEvent.input(editor, { target: { value: text } })
        }, 650)
      },
      { once: true },
    )
    await presentHint(9 + text.length)
    expect(editor).toHaveValue(text)
    expect(input).toHaveBeenCalledTimes(text === "details" ? 3 : 2)
    expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
    expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
    expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
    expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  },
)

it("preserves a replacement draft when the user removes the report during readback", async () => {
  vi.useFakeTimers()
  const editor = setup()
  editor.addEventListener(
    "input",
    () => {
      setTimeout(() => {
        replaceSelection(editor, "my draft instead")
      }, 650)
    },
    { once: true },
  )
  await presentHint(10)
  expect(editor).toHaveValue("my draft instead")
  expect(screen.getByText("Append to draft")).toBeVisible()
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it("waits for GitHub to restore a draft before attempting an automatic write", async () => {
  vi.useFakeTimers()
  const editor = setup()
  const input = vi.fn()
  editor.addEventListener("input", input)
  setTimeout(() => {
    editor.value = "my restored draft"
  }, 1000)
  await presentHint(3)
  expect(input).not.toHaveBeenCalled()
  expect(editor).toHaveValue("my restored draft")
  expect(screen.getByText("Append to draft")).toBeVisible()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it("confirms the report only after it survives a late GitHub reset", async () => {
  vi.useFakeTimers()
  const editor = setup()
  editor.addEventListener(
    "input",
    () => {
      setTimeout(() => {
        expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
        editor.value = ""
      }, 1000)
    },
    { once: true },
  )
  await presentHint(2)
  expect(editor).toHaveValue("details")
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("preserves a late draft even if it matches the start of the report", async () => {
  vi.useFakeTimers()
  const editor = setup()
  editor.addEventListener(
    "input",
    () => {
      setTimeout(() => {
        editor.value = "detail"
      }, 1000)
    },
    { once: true },
  )
  await presentHint(4)
  expect(editor).toHaveValue("detail")
  expect(screen.getByText("Append to draft")).toBeVisible()
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
})

it("keeps the full report available to copy when GitHub keeps clearing the editor", async () => {
  vi.useFakeTimers()
  const editor = setup()
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("navigator", { clipboard: { writeText } })
  const reset = vi.fn(() => {
    setTimeout(() => {
      editor.value = ""
    }, 1000)
  })
  editor.addEventListener("input", reset)
  await presentHint(5)
  expect(reset).toHaveBeenCalledTimes(2)
  expect(editor).toHaveValue("")
  expect(sendRuntimeActionMessage).not.toHaveBeenCalled()
  await act(async () => {
    fireEvent.click(screen.getByText("Copy report again"))
  })
  expect(writeText).toHaveBeenCalledWith("Site and details")
})

it("fills once, clears the pending report and keeps undo from touching user edits", async () => {
  vi.useFakeTimers()
  const editor = setup()
  const input = vi.fn()
  editor.addEventListener("input", input)
  await act(async () => {
    const pending = Promise.all([
      showGitHubFeedbackHint(hint),
      showGitHubFeedbackHint(hint),
    ])
    await vi.advanceTimersByTimeAsync(6000)
    await pending
  })
  expect(screen.getByText("All API Hub · Report filled in")).toBeVisible()
  expect(input).toHaveBeenCalledOnce()
  expect(editor).toHaveValue("details")
  expect(screen.getByRole("button", { name: "Undo insertion" })).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
  fireEvent.input(editor, { target: { value: "my edits" } })
  expect(screen.queryByText("Undo insertion")).not.toBeInTheDocument()
})

it("stops before insertion if a new report replaces the initial composer", async () => {
  vi.useFakeTimers()
  const editor = setup()
  const pending = showGitHubFeedbackHint(hint)
  vi.stubGlobal("location", new URL(location.href + "&summary=other"))
  await advance(5000)
  expect(editor).toHaveValue("")
  expect(await pending).toBe(false)
})

it("refuses expired, empty and misdirected guidance", async () => {
  const editor = setup()
  expect(await showGitHubFeedbackHint({ ...hint, expiresAt: Date.now() })).toBe(
    false,
  )
  expect(await showGitHubFeedbackHint({ ...hint, feedback: "" })).toBe(false)
  vi.stubGlobal("location", new URL("https://github.com/login"))
  expect(await showGitHubFeedbackHint(hint)).toBe(false)
  expect(editor).toHaveValue("")
})

it("disables visible actions on navigation before the notice is removed", async () => {
  const { editor } = await presentMirroredReport(119)
  const writeText = vi.fn()
  vi.stubGlobal("navigator", { clipboard: { writeText } })
  vi.stubGlobal("location", new URL("https://github.com/login"))
  fireEvent.click(screen.getByText("Find editor"))
  fireEvent.click(screen.getByText("Copy full report"))
  fireEvent.click(screen.getByText("Undo insertion"))
  await advance(600)
  expect(editor).not.toHaveFocus()
  expect(writeText).not.toHaveBeenCalled()
  expect(editor).toHaveValue(longReport)
  expect(screen.queryByText("Find editor")).not.toBeInTheDocument()
})

it("falls back to manual copy if the draft disappears and clipboard access fails", async () => {
  vi.useFakeTimers()
  const editor = setup("draft")
  await presentHint(120)
  editor.remove()
  fireEvent.click(screen.getByText("Append to draft"))
  await advance(150)
  vi.stubGlobal("navigator", {
    clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
  })
  await act(async () => {
    fireEvent.click(screen.getByText("Copy report again"))
  })
  expect(
    screen.getByText(accountDialog.checkInFeedback.githubCopyFailed),
  ).toBeVisible()
})

it("does not append a separator to an empty remount or restore a withdrawn notice", async () => {
  vi.useFakeTimers()
  const editor = setup("draft")
  await presentHint(121)
  editor.value = ""
  fireEvent.click(screen.getByText("Append to draft"))
  expect(editor).toHaveValue("details")
  expect(screen.getByText("Append to draft")).toBeDisabled()
  await act(async () => {
    await showGitHubFeedbackHint({ withdraw: true })
  })
  await advance(500)
  expect(screen.queryByText("Find editor")).not.toBeInTheDocument()
})

it("recognizes textarea line endings on insertion and undo", async () => {
  vi.useFakeTimers()
  const editor = setup()
  await act(async () => {
    const pending = showGitHubFeedbackHint({ ...hint, feedback: "a\r\nb\rc" })
    await vi.advanceTimersByTimeAsync(6000)
    await pending
  })
  expect(editor).toHaveValue("a\nb\nc")
  fireEvent.click(screen.getByText("Undo insertion"))
  await advance(150)
  expect(editor).toHaveValue("")
})

it("stops delayed dismissal attempts once the report expires", async () => {
  vi.useFakeTimers()
  setup("draft")
  await act(async () => {
    await showGitHubFeedbackHint({ ...hint, expiresAt: Date.now() + 500 })
  })
  vi.mocked(sendRuntimeActionMessage)
    .mockResolvedValueOnce({ success: false })
    .mockResolvedValueOnce({ success: false })
  fireEvent.click(screen.getByRole("button", { name: common.actions.close }))
  await advance(1500)
  expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(2)
})

it("allows undo to retry cleanup after messaging and storage both failed", async () => {
  const { editor } = await presentMirroredReport(122)
  vi.mocked(sendRuntimeActionMessage)
    .mockRejectedValueOnce(new Error("worker disconnected"))
    .mockResolvedValueOnce({ success: false })
    .mockResolvedValueOnce({ success: false })
  await advance(2500)
  expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(2)
  await advance(1000)
  expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(3)
  fireEvent.click(screen.getByText("Undo insertion"))
  await advance(150)
  expect(editor).toHaveValue("")
  expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(4)
})

it("retries a rejected dismissal without replaying a cleared report", async () => {
  const { editor } = await presentMirroredReport(117)
  vi.mocked(sendRuntimeActionMessage).mockResolvedValueOnce({ success: false })
  fireEvent.input(editor, { target: { value: "" } })
  await advance(3000)
  expect(sendRuntimeActionMessage).toHaveBeenCalledTimes(2)
  expect(editor).toHaveValue("")
})

it.each([true, false])(
  "does not misreport a rejected undo when withdrawn=%s",
  async (withdrawn) => {
    vi.useFakeTimers()
    const editor = setup("draft")
    await presentHint(118)
    fireEvent.click(screen.getByText("Append to draft"))
    await advance(150)
    const appended = editor.value
    editor.addEventListener(
      "input",
      () => {
        editor.value = appended
      },
      { once: true },
    )
    fireEvent.click(screen.getByText("Undo append"))
    if (withdrawn)
      await act(async () => {
        await showGitHubFeedbackHint({ withdraw: true })
      })
    await advance(150)
    expect(editor).toHaveValue("draft\n\n---\n\ndetails")
    expect(
      screen.queryByText(accountDialog.checkInFeedback.githubHint),
    ).not.toBeInTheDocument()
    if (withdrawn)
      expect(screen.queryByText(/could not undo/i)).not.toBeInTheDocument()
    else expect(screen.getByText(/could not undo/i)).toBeVisible()
    expect(screen.queryByText("Append to draft")).not.toBeInTheDocument()
  },
)

it("appends only on request and restores the exact draft on undo", async () => {
  const editor = setup("  text ")
  await act(async () => {
    await showGitHubFeedbackHint({ ...hint, expiresAt: hint.expiresAt + 1 })
  })
  fireEvent.click(await screen.findByText("Append to draft"))
  await waitFor(() => expect(editor).toHaveValue("  text \n\n---\n\ndetails"))
  expect(await screen.findByText("All API Hub · Report appended")).toBeVisible()
  expect(
    screen.getByText(accountDialog.checkInFeedback.githubAppendedHint),
  ).toBeVisible()
  fireEvent.click(screen.getByRole("button", { name: "Undo append" }))
  await waitFor(() => expect(editor).toHaveValue("  text "))
  expect(
    await screen.findByText("All API Hub · Existing draft found"),
  ).toBeVisible()
  expect(screen.getByText("Copy full report")).toBeVisible()
  fireEvent.click(screen.getByText("Append to draft"))
  await screen.findByRole("button", { name: "Undo append" })
  expect(editor).toHaveValue("  text \n\n---\n\ndetails")
})

it("retires a report cleared during manual append readback", async () => {
  vi.useFakeTimers()
  const editor = setup("draft")
  await presentHint(114)
  fireEvent.click(screen.getByText("Append to draft"))
  expect(editor.value).toBe("draft\n\n---\n\ndetails")
  fireEvent.input(editor, { target: { value: "" } })
  await advance(150)
  expect(editor).toHaveValue("")
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})

it("retires a pending draft if the user later clears a remounted editor", async () => {
  vi.useFakeTimers()
  const editor = setup("draft")
  await presentHint(115)
  const replacement = editor.cloneNode(true) as HTMLTextAreaElement
  editor.replaceWith(replacement)
  fireEvent.input(replacement, { target: { value: "" } })
  expect(screen.getByText("Copy report again")).toBeVisible()
  expect(sendRuntimeActionMessage).toHaveBeenCalledOnce()
})
