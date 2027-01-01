import "./apiCheckModalHostMocks"

import {
  act,
  fireEvent,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import {
  API_CHECK_MODAL_CLOSED_EVENT,
  API_CHECK_OPEN_TRIGGERS,
  dispatchOpenApiCheckModal,
  type ApiCheckModalClosedDetail,
} from "~/features/WebAiApiCheck/content/events"
import { useApiCheckModalViewModel } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalViewModel"
import toast from "~/lib/notify/content"
import { modelMetadataService } from "~/services/models/modelMetadata"
import {
  API_TYPES,
  API_VERIFICATION_PROBE_IDS as PROBE,
  API_VERIFICATION_PROBE_STATUSES as STATUS,
} from "~/services/verification/aiApiVerification/types"
import { buildStoppedProbeResult } from "~/services/verification/aiApiVerification/utils"
import {
  FINGERPRINT_STATUSES as FINGERPRINT,
  IDENTITY_VERDICTS,
} from "~/services/verification/modelQuality/identityConstants"
import {
  WebAiApiCheckMessageTypes as messages,
  sendWebAiApiCheckMessage,
} from "~/services/verification/webAiApiCheck/messaging"
import type { ApiCheckSaveProfileResponse } from "~/services/verification/webAiApiCheck/types"

import { upsertVerificationHistorySummaryMock } from "./apiCheckModalHostMocks"
import {
  createDeferred,
  getApiCheckMessageCalls,
  openModal,
  reopenModal,
  setupApiCheckModalHostTest,
  waitForSelectedModelId,
} from "./apiCheckModalHostTestSupport"

const original = "https://proxy.example.com/api sk-test-secret-fixture"
const different = "https://proxy.example.com/api sk-test-another-fixture"
const twoKeys =
  "https://proxy.example.com/api\napi_key=sk-test-secret-fixture\napi_key=sk-test-another-fixture"
const reversedKeys =
  "https://proxy.example.com/api\napi_key=sk-test-another-fixture\napi_key=sk-test-secret-fixture"
const pageUrl = "https://example.com"
const savedProfile = {
  success: true,
  profileId: "p",
  name: "Test",
  baseUrl: "https://proxy.example.com/api",
  apiType: API_TYPES.OPENAI_COMPATIBLE,
} as const
const gatewayA = "https://gateway.ai.cloudflare.com/v1/account/alpha/compat"
const gatewayB = "https://gateway.ai.cloudflare.com/v1/account/beta/compat"

async function open(sourceText = original, url = pageUrl) {
  await act(async () =>
    dispatchOpenApiCheckModal({
      sourceText,
      pageUrl: url,
      trigger: API_CHECK_OPEN_TRIGGERS.ContextMenu,
    }),
  )
}

/** Complete discovery and the models probe, leaving generation available to stop. */
function mockPendingGeneration(modelId: string) {
  const pending = createDeferred<{ success: false }>()
  vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type, data) => {
    if (type === messages.FetchModels)
      return { success: true, modelIds: [modelId] }
    if (type === messages.RunProbe && data && "probeId" in data)
      return data.probeId === PROBE.Models
        ? {
            success: true,
            result: { id: PROBE.Models, status: STATUS.Pass, latencyMs: 1 },
          }
        : pending.promise
    return { success: false }
  })
  return pending
}

describe("page API check session", () => {
  setupApiCheckModalHostTest()

  it("releases the page, keeps the same dialog and does not dispatch close on minimize", async () => {
    const user = userEvent.setup()
    await openModal({ sourceText: original })
    const dialog = screen.getByRole("dialog")
    const closed = vi.fn()
    window.addEventListener(API_CHECK_MODAL_CLOSED_EVENT, closed, {
      once: true,
    })
    const field = screen.getByPlaceholderText("https://example.com/api")
    fireEvent.change(field, { target: { value: "https://edited.example.com" } })
    await user.click(
      screen.getByLabelText("webAiApiCheck:modal.session.minimize"),
    )
    expect(dialog.closest("[inert]")).toBeTruthy()
    expect(document.body.style.overflow).not.toBe("hidden")
    expect(closed).not.toHaveBeenCalled()
    await user.click(screen.getByText("webAiApiCheck:modal.session.restore"))
    expect(screen.getByRole("dialog")).toBe(dialog)
    expect(dialog).toHaveFocus()
    expect(field).toHaveValue("https://edited.example.com")
    expect(document.body.style.overflow).toBe("hidden")
    await user.keyboard("{Escape}")
    expect(closed).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.queryByText("webAiApiCheck:modal.session.restore")).toBeNull()
  })

  it("keeps the selected model across protocol changes and recall but clears switch shortcuts on close", async () => {
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.FetchModels
        ? { success: true, modelIds: ["default-model"] }
        : { success: false },
    )
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() =>
      expect(result.current.view.modelId).toBe("default-model"),
    )
    act(() => result.current.actions.setModelId("manual-model"))
    act(() => result.current.actions.setApiType(API_TYPES.ANTHROPIC))
    await waitFor(() =>
      expect(result.current.view.modelIds).toEqual(["default-model"]),
    )
    expect(result.current.view.modelId).toBe("manual-model")
    act(() => result.current.actions.setModelId("other-model"))
    act(() => result.current.actions.setApiType(API_TYPES.OPENAI_COMPATIBLE))
    expect(result.current.view.modelSwitch.remembered).toBe("manual-model")
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view.restoredDraft).toBe(true)
    expect(result.current.view.modelId).toBe("other-model")
    expect(result.current.view.modelSwitch.remembered).toBeUndefined()
    act(() => result.current.actions.setApiKey("sk-new-fixture"))
    expect(result.current.view.modelId).toBe("")
  })

  it.each(["default-model", "manual-model"])(
    "recalls a model chosen while discovery was still pending at close (first %s)",
    async (first) => {
      const pending = createDeferred<{ success: true; modelIds: string[] }>()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
        type === messages.FetchModels ? pending.promise : { success: false },
      )
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await waitFor(() =>
        expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(1),
      )
      act(() => result.current.actions.setModelId("manual-model"))
      act(() => result.current.actions.close())
      await act(async () =>
        pending.resolve({ success: true, modelIds: [first] }),
      )
      await open("")
      expect(result.current.view).toMatchObject({
        restoredDraft: true,
        modelId: "manual-model",
        modelIds: [first],
      })
      expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(1)
    },
  )

  it("clears minimized controls and any pending selection on close", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => {
      result.current.actions.setNotes("draft")
      result.current.actions.minimize()
    })
    await open(different)
    act(() => result.current.actions.close())
    await open()
    expect(result.current.view).toMatchObject({
      notes: "draft",
      isMinimized: false,
      hasConflict: false,
    })
  })

  it("resumes the original selection without re-fetching and asks before replacing it", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() =>
      expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(1),
    )
    act(() => {
      result.current.actions.setNotes("mine")
      result.current.actions.minimize()
    })
    await open("")
    expect(result.current.view.isMinimized).toBe(false)
    expect(result.current.view.notes).toBe("mine")
    act(() => result.current.actions.minimize())
    await open(different)
    expect(result.current.view.hasConflict).toBe(true)
    expect(result.current.view.notes).toBe("mine")
    act(() => result.current.actions.restore())
    expect(result.current.view.hasConflict).toBe(false)
    expect(
      getApiCheckMessageCalls(messages.GetBaseUrlHistorySuggestions),
    ).toHaveLength(1)
    act(() => result.current.actions.minimize())
    await open(different)
    await act(async () => result.current.actions.useSelection())
    expect(result.current.view.notes).toBe("")
    expect(result.current.view.apiKey).toBe("sk-test-another-fixture")
  })

  it.each(["", "extra text " + original])(
    "recalls edited fields and a completed result by origin with %j",
    async (selection) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      act(() => {
        result.current.actions.setSourceText(original + "\nnew text")
        result.current.actions.setNotes("draft")
        result.current.actions.setSelectedTagIds(["tag-work"])
        result.current.actions.setExpiresAtInput("2031-01-01")
      })
      act(() =>
        result.current.actions.updateBaseUrl("https://edited.example.com"),
      )
      act(() => result.current.actions.setModelId("manual"))
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      expect(result.current.view.hasAnyResult).toBe(true)
      act(() => result.current.actions.close())
      await open(selection)
      expect(result.current.view).toMatchObject({
        restoredDraft: true,
        baseUrl: "https://edited.example.com",
        notes: "draft",
        modelId: "manual",
        selectedTagIds: ["tag-work"],
        expiresAtInput: "2031-01-01",
        hasAnyResult: true,
        sourceText: original + "\nnew text",
      })
      await act(async () => result.current.actions.reextract())
      expect(result.current.view).toMatchObject({
        restoredDraft: false,
        baseUrl: "https://proxy.example.com/api",
        notes: "",
        hasAnyResult: false,
        sourceText: original,
      })
    },
  )

  it.each([
    [different, pageUrl],
    [original.replace("proxy", "another"), pageUrl],
    ["", pageUrl + "/next"],
  ])(
    "starts clean for a different credential or page %s %s",
    async (selection, url) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      act(() => result.current.actions.setNotes("draft"))
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      await open(selection, url)
      expect(result.current.view).toMatchObject({
        notes: "",
        hasAnyResult: false,
        sourceText: selection,
        restoredDraft: false,
      })
    },
  )

  it.each([
    [true, false],
    [true, true],
    [false, false],
  ])(
    "clears only a successful unchanged save (success %s, edited during save %s)",
    async (success, edited) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      act(() => result.current.actions.setNotes("saved"))
      const pending = createDeferred<ApiCheckSaveProfileResponse>()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
        type === messages.SaveProfile ? pending.promise : { success: false },
      )
      act(() => result.current.actions.saveProfile())
      if (edited) act(() => result.current.actions.setNotes("unsaved"))
      await act(async () =>
        pending.resolve(success ? savedProfile : { success: false }),
      )
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.notes).toBe(
        edited ? "unsaved" : success ? "" : "saved",
      )
      expect(result.current.view.restoredDraft).toBe(edited || !success)
    },
  )

  it("reports completion when clearing the key removes the successful image probe", async () => {
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
      if (type === messages.FetchModels)
        return { success: true, modelIds: ["dall-e-3"] }
      if (type === messages.RunProbe)
        return {
          success: true,
          result: {
            id: PROBE.ImageGeneration,
            status: STATUS.Pass,
            latencyMs: 1,
          },
        }
      return { success: false }
    })
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() => expect(result.current.view.modelId).toBe("dall-e-3"))
    await act(async () =>
      result.current.actions.runProbe(PROBE.ImageGeneration),
    )
    expect(result.current.view.hasAnyResult).toBe(true)
    await act(async () => result.current.actions.setApiKey(""))
    expect(result.current.view.hasAnyResult).toBe(false)
    const reasons: string[] = []
    const closed = (event: Event) =>
      reasons.push(
        (event as CustomEvent<ApiCheckModalClosedDetail>).detail.reason,
      )
    window.addEventListener(API_CHECK_MODAL_CLOSED_EVENT, closed, {
      once: true,
    })
    await act(async () => result.current.actions.close())
    expect(reasons).toEqual(["completed"])

    await open("sk-test-another-fixture")
    window.addEventListener(API_CHECK_MODAL_CLOSED_EVENT, closed, {
      once: true,
    })
    await act(async () => result.current.actions.close())
    expect(reasons).toEqual(["completed", "dismissed"])
  })

  it.each(["single", "batch"])(
    "keeps a %s image request stoppable when clearing the key removes its row",
    async (kind) => {
      const pending = mockPendingGeneration("dall-e-3")
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await waitFor(() =>
        expect(result.current.view.probes.map((p) => p.id)).toContain(
          PROBE.ImageGeneration,
        ),
      )
      await act(async () => {
        if (kind === "batch") result.current.actions.runAll()
        else result.current.actions.runProbe(PROBE.ImageGeneration)
      })
      const request = getApiCheckMessageCalls(messages.RunProbe).at(
        -1,
      )?.[1] as { runId: string }
      expect(request).toMatchObject({ probeId: PROBE.ImageGeneration })
      act(() => result.current.actions.setApiKey(""))
      await waitFor(() =>
        expect(result.current.view.probes.map((p) => p.id)).not.toContain(
          PROBE.ImageGeneration,
        ),
      )
      act(() => result.current.actions.minimize())
      await open(different)
      expect(result.current.view.canClose).toBe(false)
      if (kind === "batch")
        expect(result.current.view).toMatchObject({
          batchCompleted: 1,
          batchTotal: 2,
        })
      act(() => result.current.actions.useSelection())
      expect(result.current.view.hasConflict).toBe(true)
      act(() => result.current.actions.stopActiveTests())
      expect(getApiCheckMessageCalls(messages.CancelRunProbe)).toEqual([
        [messages.CancelRunProbe, { runId: request.runId }],
      ])
      await act(async () => pending.resolve({ success: false }))
      expect(result.current.view.canClose).toBe(true)
      act(() => result.current.actions.useSelection())
      expect(result.current.view.apiKey).toBe("sk-test-another-fixture")
    },
  )

  it("shows progress, stops the minimized batch and enables replacement once idle", async () => {
    const user = userEvent.setup()
    const pending = mockPendingGeneration("demo-model")
    await openModal({ sourceText: original })
    await waitForSelectedModelId("demo-model")
    await user.click(
      screen.getByRole("button", { name: "webAiApiCheck:modal.actions.test" }),
    )
    await waitFor(() =>
      expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(2),
    )
    await user.click(
      screen.getByLabelText("webAiApiCheck:modal.session.minimize"),
    )
    await open(different)
    expect(screen.getByText("1/5")).toBeVisible()
    const replace = screen.getByText("webAiApiCheck:modal.session.replace")
    expect(replace).toBeDisabled()
    expect(replace).toHaveAccessibleDescription(
      "webAiApiCheck:modal.session.replaceHint",
    )
    const stop = screen.getByText("webAiApiCheck:modal.session.stop")
    await user.click(stop)
    expect(stop).toHaveTextContent("webAiApiCheck:modal.actions.stopping")
    expect(stop).toBeDisabled()
    await act(async () => pending.resolve({ success: false }))
    expect(replace).toBeEnabled()
    await user.click(replace)
    expect(screen.getByPlaceholderText("sk-...")).toHaveValue(
      "sk-test-another-fixture",
    )
  })

  it("shows progress for this batch, blocks replacement until stopped and keeps completed results", async () => {
    const pending = mockPendingGeneration("demo-model")
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() => expect(result.current.view.modelId).toBe("demo-model"))
    act(() => result.current.actions.runAll())
    await waitFor(() => expect(result.current.view.batchCompleted).toBe(1))
    act(() => result.current.actions.minimize())
    await open(different)
    act(() => result.current.actions.useSelection())
    act(() => result.current.actions.close())
    act(() => result.current.actions.reextract())
    expect(result.current.view).toMatchObject({
      isOpen: true,
      isMinimized: true,
      canClose: false,
      hasConflict: true,
    })
    act(() => result.current.actions.stopActiveTests())
    await act(async () => pending.resolve({ success: false }))
    expect(
      getApiCheckMessageCalls(messages.CancelRunProbe).length,
    ).toBeGreaterThan(0)
    act(() => result.current.actions.restore())
    expect(result.current.view).toMatchObject({
      canClose: true,
      hasAnyResult: true,
      modelId: "demo-model",
    })
    act(() => result.current.actions.close())
    await open()
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      hasAnyResult: true,
    })
    expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(1)
  })

  it.each([
    [gatewayB, gatewayB, true],
    [gatewayB, gatewayA, false],
    [gatewayB, `${gatewayA} ${gatewayB}`, true],
    [`${gatewayB}/v1/models`, gatewayB, true],
    [`${gatewayB}/v1/models`, gatewayA, false],
  ] as const)(
    "matches gateway %s from a multiple-URL selection against %s",
    async (chosen, selection, matches) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      const key = "sk-test-secret-fixture"
      await open(`${gatewayA} ${gatewayB} ${key}`)
      act(() => {
        result.current.actions.updateBaseUrl(chosen)
        result.current.actions.setNotes("beta only")
      })
      act(() => result.current.actions.close())
      await open(`${selection} ${key}`)
      expect(result.current.view).toMatchObject({
        restoredDraft: matches,
        hasConflict: false,
        notes: matches ? "beta only" : "",
      })
    },
  )

  it.each([
    ["", true],
    ["", false],
    ["/", true],
    ["/models", false],
  ] as const)(
    "uses the second host with suffix '%s' (matching %s)",
    async (suffix, matches) => {
      const first = "https://first.example.com/v1"
      const second = "https://second.example.com/v1"
      const key = "sk-test-secret-fixture"
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(`${first} ${second} ${key}`)
      act(() => {
        result.current.actions.updateBaseUrl(second + suffix)
        result.current.actions.setNotes("second only")
      })
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      await open(`${matches ? second : first} ${key}`)
      expect(result.current.view).toMatchObject({
        restoredDraft: matches,
        notes: matches ? "second only" : "",
        hasAnyResult: matches,
      })
    },
  )

  it.each([
    [gatewayA, true, false],
    [gatewayA, false, false],
    ["https://proxy.example.com/api", true, false],
    ["https://proxy.example.com/api", false, false],
    ["https://proxy.example.com/api", true, true],
  ] as const)(
    "keeps literal gateway %s distinct from its shortened alias (matching %s, alias first %s)",
    async (literal, matches, aliasFirst) => {
      const key = "sk-test-secret-fixture"
      const other = literal + "/v1beta"
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(
        aliasFirst
          ? `${other} ${literal} ${key}`
          : `${literal} ${other} ${key}`,
      )
      act(() => {
        result.current.actions.updateBaseUrl(literal)
        result.current.actions.setNotes("literal")
      })
      act(() => result.current.actions.close())
      await open(`${matches ? literal : other} ${key}`)
      expect(result.current.view).toMatchObject({
        restoredDraft: matches,
        hasConflict: false,
        notes: matches ? "literal" : "",
      })
    },
  )

  it.each(["first", "second"])(
    "asks before replacing when the draft host ranks %s in a changed selection",
    async (rank) => {
      const key = "sk-test-secret-fixture"
      const original = "https://original.example.com/v1"
      const other = "https://other.example.com/v1"
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(`${original} ${key}`)
      act(() => result.current.actions.setNotes("original"))
      act(() => result.current.actions.close())
      const hosts = rank === "first" ? [original, other] : [other, original]
      await open(`${hosts.join(" ")} ${key}`)
      expect(result.current.view.hasConflict).toBe(true)
      act(() => result.current.actions.restore())
      expect(result.current.view.notes).toBe("original")
    },
  )

  it.each([
    [original, true],
    [different, false],
  ] as const)(
    "keeps a manually edited key bound to its original pair (%s)",
    async (selection, keep) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      act(() => {
        result.current.actions.setApiKey("sk-test-another-fixture")
        result.current.actions.setNotes("original pair only")
      })
      act(() => result.current.actions.close())
      await open(selection)
      expect(result.current.view).toMatchObject({
        restoredDraft: keep,
        apiKey: "sk-test-another-fixture",
        notes: keep ? "original pair only" : "",
      })
    },
  )

  it.each([
    [different, "resume"],
    [original, "replace"],
    [twoKeys, "resume"],
    ["Updated " + twoKeys, "confirm"],
    ["Updated " + reversedKeys, "confirm"],
  ] as const)(
    "resolves the second key in %s as %s",
    async (selection, decision) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(twoKeys)
      expect(result.current.view.apiKey).toBe("sk-test-secret-fixture")
      act(() => {
        result.current.actions.setApiKey("sk-test-another-fixture")
        result.current.actions.setNotes("only for the second key")
      })
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      await open(selection)
      expect(result.current.view.hasConflict).toBe(decision === "confirm")
      if (decision === "confirm") act(() => result.current.actions.restore())
      const keep = decision !== "replace"
      expect(result.current.view).toMatchObject({
        restoredDraft: keep,
        hasAnyResult: keep,
        notes: keep ? "only for the second key" : "",
        apiKey: keep ? "sk-test-another-fixture" : "sk-test-secret-fixture",
      })
      expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(1)
    },
  )

  it.each([true, false])(
    "matches a shortened suggestion only when explicitly selected (%s)",
    async (explicit) => {
      const user = userEvent.setup()
      const key = "sk-test-secret-fixture"
      const suggestion = "https://gateway.ai.cloudflare.com"
      const showNotes = async () => {
        const options = screen.getByRole("button", {
          name: "webAiApiCheck:modal.optionalProfileFields.title",
        })
        if (options.getAttribute("aria-expanded") === "false")
          await user.click(options)
        return screen.getByLabelText("webAiApiCheck:modal.fields.notes")
      }
      await openModal({ sourceText: `${gatewayA} ${key}` })
      expect(
        screen.getByLabelText("webAiApiCheck:modal.fields.baseUrl"),
      ).toHaveValue(suggestion)
      // The candidate button records a choice even when its URL is already displayed.
      if (explicit)
        await user.click(screen.getByRole("button", { name: suggestion }))
      await user.type(await showNotes(), "chosen")
      await user.click(
        screen.getByRole("button", { name: "common:actions.close" }),
      )
      await reopenModal({
        sourceText: `${suggestion} ${key}`,
        pageUrl,
        trigger: API_CHECK_OPEN_TRIGGERS.ContextMenu,
      })
      expect(await showNotes()).toHaveValue(explicit ? "chosen" : "")
      expect(
        Boolean(screen.queryByText(/webAiApiCheck:modal.session.restored/)),
      ).toBe(explicit)
    },
  )

  it("remembers an explicit history pick of the shortened gateway", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    const key = "sk-test-secret-fixture"
    const picked = "https://gateway.ai.cloudflare.com"
    await open(`${gatewayA} ${key}`)
    act(() => {
      result.current.actions.selectBaseUrlHistory(picked)
      result.current.actions.setNotes("history pick")
    })
    await act(async () => result.current.actions.runProbe(PROBE.Models))
    act(() => result.current.actions.close())
    await open(`${picked} ${key}`)
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      notes: "history pick",
      hasAnyResult: true,
    })
  })

  it("recognizes an equivalent URL when editing a previous history choice", async () => {
    const key = "sk-test-secret-fixture"
    const { result } = renderHook(useApiCheckModalViewModel)
    await open(`${gatewayA} ${gatewayB} ${key}`)
    act(() => {
      result.current.actions.selectBaseUrlHistory(gatewayA)
      result.current.actions.updateBaseUrl(gatewayB + "/v1/models")
      result.current.actions.setNotes("newer choice")
    })
    act(() => result.current.actions.close())
    await open(`${gatewayB} ${key}`)
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      notes: "newer choice",
    })
  })

  it("recalls a pair chosen from the edited source even after the suggestions change", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open(original)
    const key = "sk-test-another-fixture"
    act(() => result.current.actions.setSourceText(`${twoKeys}\n${gatewayB}`))
    act(() => {
      result.current.actions.updateBaseUrl(gatewayB)
      result.current.actions.setApiKey(key)
      result.current.actions.setNotes("edited source")
    })
    await act(async () => result.current.actions.runProbe(PROBE.Models))
    act(() => result.current.actions.setSourceText("notes only"))
    act(() => result.current.actions.close())
    await open(`${gatewayB} ${key}`)
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      apiKey: key,
      baseUrl: gatewayB,
      hasAnyResult: true,
      notes: "edited source",
    })
    expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(1)
  })

  it.each(["original", "edited", "different"])(
    "recalls a gateway explicitly selected from edited text via the %s selection",
    async (selection) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(original)
      const key = "sk-test-another-fixture"
      const edited = [gatewayA, "endpoint=" + gatewayB, "api_key=" + key].join(
        "\n",
      )
      act(() => result.current.actions.setSourceText(edited))
      act(() => result.current.actions.updateBaseUrl(gatewayA))
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      await open(
        selection === "original"
          ? original
          : selection === "edited"
            ? edited
            : different,
      )
      const keep = selection !== "different"
      expect(result.current.view).toMatchObject({
        restoredDraft: keep,
        apiKey: key,
        hasAnyResult: keep,
        baseUrl: keep ? gatewayA : "https://proxy.example.com/api",
      })
      expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(1)
    },
  )

  it.each([
    ["prefix " + original, "resume"],
    [twoKeys, "confirm"],
    [original + "\nhttps://new.example.com", "confirm"],
    [
      "changed " +
        gatewayA +
        " endpoint=" +
        gatewayB +
        " sk-test-another-fixture",
      "confirm",
    ],
    [gatewayA + " sk-test-secret-fixture", "replace"],
    [different, "replace"],
  ] as const)(
    "matches complete pairs after source edits for %s (%s)",
    async (selection, decision) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(original)
      const key = "sk-test-another-fixture"
      act(() =>
        result.current.actions.setSourceText(
          [gatewayA, "endpoint=" + gatewayB, "api_key=" + key].join("\n"),
        ),
      )
      act(() => result.current.actions.updateBaseUrl(gatewayA))
      act(() => result.current.actions.setNotes("only on the edited draft"))
      act(() => result.current.actions.close())
      await open(selection)
      expect(result.current.view.hasConflict).toBe(decision === "confirm")
      if (decision === "confirm") act(() => result.current.actions.restore())
      expect(result.current.view.notes).toBe(
        decision === "replace" ? "" : "only on the edited draft",
      )
    },
  )

  it("asks when a literal default competes with a labeled bare domain", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open(original)
    act(() => result.current.actions.setNotes("original gateway"))
    act(() => result.current.actions.close())
    await open(original + "\nendpoint=other.example.com")
    expect(result.current.view.baseUrl).toBe("https://proxy.example.com/api")
    expect(result.current.view.hasConflict).toBe(true)
    act(() => result.current.actions.restore())
    expect(result.current.view.notes).toBe("original gateway")
  })

  it.each([true, false])(
    "saves a routine embedding result identified only by catalog metadata (reclassified %s)",
    async (reclassified) => {
      const modelId = "custom-alias"
      const metadata = vi
        .spyOn(modelMetadataService, "resolveModelIdentity")
        .mockReturnValue({
          state: "resolved",
          metadata: {
            id: modelId,
            name: modelId,
            provider_id: "custom",
            modalities: { input: ["text"], output: ["embedding"] },
          },
          match: "exact",
        })
      try {
        vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
          if (type === messages.FetchModels)
            return { success: true, modelIds: [modelId] }
          if (type === messages.SaveProfile) return savedProfile
          if (type === messages.RunProbe)
            return {
              success: true,
              result: {
                id: PROBE.Embedding,
                status: STATUS.Pass,
                latencyMs: 2,
              },
            }
          return { success: false }
        })
        const { result } = renderHook(useApiCheckModalViewModel)
        await open()
        await waitFor(() =>
          expect(result.current.view.probes.map((probe) => probe.id)).toContain(
            PROBE.Embedding,
          ),
        )
        await act(async () => result.current.actions.runProbe(PROBE.Embedding))
        if (reclassified) metadata.mockRestore()
        await act(async () => result.current.actions.saveProfile())
        expect(
          upsertVerificationHistorySummaryMock,
        ).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            targetKey: "profile:p:model:custom-alias",
            probes: [expect.objectContaining({ id: PROBE.Embedding })],
          }),
          expect.objectContaining({
            apiKey: expect.any(String),
            baseUrl: expect.any(String),
          }),
        )
      } finally {
        metadata.mockRestore()
      }
    },
  )

  it.each(["gateway", "key", "automatic"])(
    "recalls both fields extracted from edited text after a %s choice",
    async (choice) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(original)
      const base = "https://new.example.com/api"
      const other = "https://alternate.example.com/api"
      const key = "sk-test-another-fixture"
      const edited = [
        base,
        other,
        "api_key=" + key,
        "api_key=sk-test-third-fixture",
      ].join("\n")
      act(() => result.current.actions.setSourceText(edited))
      expect(result.current.view).toMatchObject({ baseUrl: base, apiKey: key })
      if (choice === "gateway")
        act(() => result.current.actions.updateBaseUrl(other))
      if (choice === "key")
        act(() => result.current.actions.setApiKey("sk-test-third-fixture"))
      const { baseUrl, apiKey } = result.current.view
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      await open(`${baseUrl} ${apiKey}`)
      expect(result.current.view).toMatchObject({
        restoredDraft: true,
        baseUrl,
        apiKey,
        hasAnyResult: true,
      })
      expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(1)
    },
  )

  it.each([true, false])(
    "defers discovery until a closed draft conflict is decided (keep %s)",
    async (keep) => {
      vi.useFakeTimers()
      try {
        const { result } = renderHook(useApiCheckModalViewModel)
        await open(original)
        act(() => result.current.actions.setNotes("waiting"))
        act(() => result.current.actions.close())
        await open(reversedKeys)
        await open(keep ? original : "")
        expect(result.current.view.hasConflict).toBe(true)
        await act(async () => {
          await vi.runOnlyPendingTimersAsync()
        })
        expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(0)
        act(() =>
          keep
            ? result.current.actions.restore()
            : result.current.actions.useSelection(),
        )
        await act(async () => {
          await vi.runOnlyPendingTimersAsync()
        })
        const requests = getApiCheckMessageCalls(messages.FetchModels)
        expect(requests).toHaveLength(1)
        expect(requests[0]?.[1]).toMatchObject({
          apiKey: keep ? "sk-test-secret-fixture" : "sk-test-another-fixture",
        })
      } finally {
        vi.useRealTimers()
      }
    },
  )

  it("asks before narrowing an unedited pair of gateway paths to just one", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    const key = "sk-test-secret-fixture"
    await open(`${gatewayA} ${gatewayB} ${key}`)
    act(() => result.current.actions.setNotes("choose later"))
    act(() => result.current.actions.close())
    await open(`${gatewayB} ${key}`)
    expect(result.current.view.hasConflict).toBe(true)
    act(() => result.current.actions.restore())
    expect(result.current.view.notes).toBe("choose later")
  })

  it.each([true, false])(
    "confirms competing gateway paths before restoring or replacing (keep %s)",
    async (keep) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      const key = "sk-test-secret-fixture"
      await open(`${gatewayA} ${key}`)
      act(() => result.current.actions.setNotes("alpha only"))
      act(() => result.current.actions.close())
      await open(`${gatewayA} ${gatewayB} ${key}`)
      expect(result.current.view).toMatchObject({
        hasConflict: true,
        isMinimized: true,
        isOpen: true,
      })
      act(() =>
        keep
          ? result.current.actions.restore()
          : result.current.actions.useSelection(),
      )
      expect(result.current.view).toMatchObject({
        hasConflict: false,
        isMinimized: false,
        restoredDraft: keep,
        notes: keep ? "alpha only" : "",
      })
    },
  )

  it.each([
    [gatewayA, true],
    [`https://gateway.ai.cloudflare.com ${gatewayB}`, false],
  ] as const)(
    "keeps the gateway identity after a leading root URL for %s",
    async (selection, matches) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      const key = "sk-test-secret-fixture"
      await open(`https://gateway.ai.cloudflare.com ${gatewayA} ${key}`)
      act(() => {
        result.current.actions.updateBaseUrl(gatewayA)
        result.current.actions.setNotes("alpha only")
      })
      act(() => result.current.actions.close())
      await open(`${selection} ${key}`)
      expect(result.current.view.restoredDraft).toBe(matches)
      expect(result.current.view.notes).toBe(matches ? "alpha only" : "")
    },
  )

  it.each([
    [`endpoint=${gatewayA}/v1/models`, true],
    [gatewayB, false],
    [`${gatewayA} endpoint=${gatewayB}`, false],
  ] as const)(
    "matches the selected gateway path in %s with the same key",
    async (selection, matches) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      const key = "sk-test-secret-fixture"
      const originalText = `${gatewayA} ${key}`
      await open(originalText)
      act(() => {
        result.current.actions.updateBaseUrl(gatewayA)
        result.current.actions.setNotes("alpha only")
      })
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.close())
      const next = `${selection} ${key}`
      await open(next)
      expect(result.current.view).toMatchObject({
        sourceText: matches ? originalText : next,
        restoredDraft: matches,
        notes: matches ? "alpha only" : "",
        hasAnyResult: matches,
      })
      expect(result.current.view.baseUrl).toBe(
        matches ? gatewayA : "https://gateway.ai.cloudflare.com",
      )
    },
  )

  it.each([
    ["", "/api/v1", "/api/v1", true],
    ["sk-test-secret-fixture", "/api/", "/api", true],
    ["", "/api/v3/", "/api", false],
    ["", "/api/v1", "/other/v1", false],
    ["", "/v1beta/openai/", "/v1beta/openai/", true],
    [
      "sk-test-secret-fixture",
      "/v1beta/openai/",
      "/v1beta/openai/v1/models",
      true,
    ],
    ["", "/v1beta/openai/", "/v1beta/other/", false],
    ["", "/", "/v1/account/beta/compat", false],
  ] as const)(
    "matches manual protocol roots from %j at %s against %s",
    async (initial, manualPath, selectedPath, matches) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(initial)
      act(() => {
        result.current.actions.updateBaseUrl(
          "https://proxy.example.com" + manualPath,
        )
        result.current.actions.setApiKey("sk-test-secret-fixture")
        result.current.actions.setNotes("manual")
      })
      act(() => result.current.actions.close())
      await open(original.replace("/api", selectedPath))
      expect(result.current.view.restoredDraft).toBe(matches)
      expect(result.current.view.notes).toBe(matches ? "manual" : "")
    },
  )

  it.each([
    [API_TYPES.GOOGLE, true],
    [API_TYPES.OPENAI_COMPATIBLE, false],
  ] as const)(
    "interprets the selected /v1beta/models suffix using the draft protocol %s",
    async (protocol, matches) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(original.replace("/api", "/api/v1beta/models"))
      act(() => {
        result.current.actions.setApiType(protocol)
        result.current.actions.setNotes("protocol draft")
      })
      act(() => result.current.actions.close())
      await open()
      expect(result.current.view.restoredDraft).toBe(matches)
      expect(result.current.view.notes).toBe(matches ? "protocol draft" : "")
    },
  )

  it("recalls a manual connection when it is selected again, then discards it on a different key", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open("")
    act(() => {
      result.current.actions.updateBaseUrl("https://proxy.example.com/api")
      result.current.actions.setApiKey("sk-test-secret-fixture")
      result.current.actions.setNotes("manual")
    })
    act(() => result.current.actions.close())
    await open()
    expect(result.current.view.notes).toBe("manual")
    act(() => result.current.actions.close())
    await open(different)
    expect(result.current.view.notes).toBe("")
  })

  it.each(["sk-test-secret-fixture", "https://proxy.example.com/api"])(
    "recalls only an identical incomplete selection %s",
    async (text) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open(text)
      act(() => result.current.actions.setNotes("manual"))
      act(() => result.current.actions.close())
      await open(text)
      expect(result.current.view.notes).toBe("manual")
      act(() => result.current.actions.close())
      await open("other " + text)
      expect(result.current.view.notes).toBe("")
    },
  )

  it("uses the current page for an empty selection and does not save a non-HTTP source", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open("", "")
    expect(result.current.view.pageUrl).toBe(window.location.href)
    act(() => result.current.actions.close())
    await open("", "file:///guide.txt")
    expect(result.current.view.sourceUrl).toBe("")
    act(() => result.current.actions.close())
    await open("", "file:///guide.txt")
    expect(result.current.view.restoredDraft).toBe(false)
  })

  it("keeps a manually chosen protocol only with its own draft", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => result.current.actions.setApiType(API_TYPES.ANTHROPIC))
    act(() => result.current.actions.close())
    await open()
    expect(result.current.view.apiType).toBe(API_TYPES.ANTHROPIC)
    act(() => result.current.actions.close())
    await open(different)
    expect(result.current.view.apiType).toBe(API_TYPES.OPENAI_COMPATIBLE)
  })

  it("does not treat an automatic history suggestion alone as an edit", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    const url = "https://history.example.com"
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.GetBaseUrlHistorySuggestions
        ? {
            success: true,
            suggestions: [{ baseUrl: url, lastUsedAt: 2, useCount: 3 }],
          }
        : { success: false },
    )
    await open("")
    expect(result.current.view.baseUrl).toBe(url)
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view.restoredDraft).toBe(false)
    expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(0)
  })

  it("waits for confirmation of a history URL after replacing a draft with a different protocol", async () => {
    const url = "https://history.example.com"
    const { result } = renderHook(useApiCheckModalViewModel)
    await open("")
    act(() => result.current.actions.setApiType(API_TYPES.ANTHROPIC))
    act(() => result.current.actions.close())
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.GetBaseUrlHistorySuggestions
        ? {
            success: true,
            suggestions: [{ baseUrl: url, lastUsedAt: 2, useCount: 3 }],
          }
        : { success: false },
    )
    vi.useFakeTimers()
    try {
      await open("sk-test-another-fixture")
      expect(result.current.view).toMatchObject({
        baseUrl: url,
        apiType: API_TYPES.OPENAI_COMPATIBLE,
        apiKey: "sk-test-another-fixture",
      })
      await act(async () => {
        await vi.runOnlyPendingTimersAsync()
      })
      expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(0)
      act(() => result.current.actions.selectBaseUrlHistory(url))
      await act(async () => {
        await vi.runOnlyPendingTimersAsync()
      })
      expect(getApiCheckMessageCalls(messages.FetchModels)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("retains the draft on synthetic page transitions", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => result.current.actions.setNotes("previous page"))
    act(() => result.current.actions.close())
    act(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      )
    })
    await open("")
    expect(result.current.view.notes).toBe("previous page")
  })

  it.each([true, false])(
    "asks before replacing consecutive opens in one turn (resuming %s)",
    async (resuming) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      if (resuming) {
        await open()
        act(() => result.current.actions.setNotes("draft"))
        act(() => result.current.actions.close())
      }
      act(() => {
        for (const sourceText of [original, different, "sk-test-third-fixture"])
          dispatchOpenApiCheckModal({
            sourceText,
            pageUrl,
            trigger: API_CHECK_OPEN_TRIGGERS.ContextMenu,
          })
      })
      expect(result.current.view).toMatchObject({
        sourceText: original,
        notes: resuming ? "draft" : "",
        isOpen: true,
        hasConflict: true,
      })
      act(() => result.current.actions.useSelection())
      expect(result.current.view.sourceText).toBe(different)
    },
  )

  it("distinguishes explicit clears after a save from blank fields on another credential", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile ? savedProfile : { success: false },
    )
    act(() => {
      result.current.actions.setNotes("saved")
      result.current.actions.setSelectedTagIds(["work", "team"])
      result.current.actions.setExpiresAtInput("2031-01-01")
    })
    await act(async () => result.current.actions.saveProfile())
    act(() => {
      result.current.actions.setNotes("")
      result.current.actions.setSelectedTagIds([])
      result.current.actions.setExpiresAtInput("")
      result.current.actions.setSourceUrl("")
      result.current.actions.updateBaseUrl(savedProfile.baseUrl + "/v1")
    })
    const pending = createDeferred<ApiCheckSaveProfileResponse>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile ? pending.promise : { success: false },
    )
    act(() => result.current.actions.saveProfile())
    const calls = () =>
      getApiCheckMessageCalls(messages.SaveProfile).at(-1)?.[1]
    expect(calls()).toMatchObject({
      notes: "",
      tagIds: [],
      expiresAt: null,
      sourceUrl: "",
    })
    await act(async () =>
      pending.resolve({
        ...savedProfile,
        unappliedFields: ["notes", "tagIds", "sourceUrl", "expiresAt"],
      }),
    )
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      metadataIncomplete: true,
      notes: "",
      expiresAtInput: "",
      selectedTagIds: [],
    })
    act(() => result.current.actions.setApiKey("sk-test-different"))
    expect(result.current.view.metadataIncomplete).toBe(false)
    await act(async () => result.current.actions.saveProfile())
    for (const key of ["notes", "expiresAt", "tagIds", "sourceUrl"])
      expect(calls()).not.toHaveProperty(key)
  })

  it.each([
    { initialSave: true, revert: true },
    { initialSave: true, revert: false },
    { initialSave: false, revert: true },
    { initialSave: false, revert: false },
  ])(
    "compares source edits against the last source written by a partial save (initial save $initialSave, restore earlier URL $revert)",
    async ({ initialSave, revert }) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      let saves = initialSave ? 0 : 1
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
        type === messages.SaveProfile
          ? {
              ...savedProfile,
              unappliedFields: ++saves > 1 ? ["notes" as const] : [],
            }
          : { success: false },
      )
      const first = initialSave ? "https://first.example.com" : pageUrl
      const second = "https://second.example.com"
      if (initialSave) {
        act(() => {
          result.current.actions.setNotes("Original")
          result.current.actions.setSourceUrl(first)
        })
        await act(async () => result.current.actions.saveProfile())
      }
      act(() => {
        result.current.actions.setNotes("Edited")
        result.current.actions.setSourceUrl(second)
      })
      await act(async () => result.current.actions.saveProfile())
      act(() => {
        result.current.actions.setNotes(initialSave ? "Original" : "")
        if (revert) result.current.actions.setSourceUrl(first)
      })
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.restoredDraft).toBe(revert)
      expect(result.current.view.sourceUrl).toBe(revert ? first : pageUrl)
    },
  )

  it("remembers a URL written without the other fields across repeated clears, scoped to the credential", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile
        ? { ...savedProfile, unappliedFields: ["notes" as const] }
        : { success: false },
    )
    act(() => {
      result.current.actions.setNotes("Edited")
      result.current.actions.setSourceUrl("https://second.example.com")
    })
    await act(async () => result.current.actions.saveProfile())
    act(() => {
      result.current.actions.setNotes("")
      result.current.actions.setSourceUrl("")
    })
    for (let i = 0; i < 2; i++) {
      await act(async () => result.current.actions.saveProfile())
      expect(
        getApiCheckMessageCalls(messages.SaveProfile).at(-1)?.[1],
      ).toHaveProperty("sourceUrl", "")
    }
    act(() => result.current.actions.setApiKey("sk-different-fixture"))
    await act(async () => result.current.actions.saveProfile())
    expect(
      getApiCheckMessageCalls(messages.SaveProfile).at(-1)?.[1],
    ).not.toHaveProperty("sourceUrl")
  })

  it.each(["notes", "tagIds", "expiresAt"] as const)(
    "retains a previously matched %s after removal, with or without another save",
    async (field) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      let attempts = 0
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type !== messages.SaveProfile) return { success: false }
        return {
          ...savedProfile,
          unappliedFields: [
            ++attempts === 1 ? (field === "notes" ? "tagIds" : "notes") : field,
          ],
        }
      })
      act(() => {
        result.current.actions.setNotes(
          field === "notes" ? "Original" : "Edited",
        )
        if (field === "expiresAt")
          result.current.actions.setExpiresAtInput("2031-01-01")
        else result.current.actions.setSelectedTagIds(["work"])
      })
      await act(async () => result.current.actions.saveProfile())
      act(() => {
        result.current.actions.setNotes("")
        result.current.actions.setSelectedTagIds([])
        result.current.actions.setExpiresAtInput("")
      })
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.restoredDraft).toBe(true)
      if (field === "notes")
        act(() => result.current.actions.setSelectedTagIds(["team"]))
      else act(() => result.current.actions.setNotes("Original"))
      for (let i = 0; i < 2; i++) {
        await act(async () => result.current.actions.saveProfile())
        expect(
          getApiCheckMessageCalls(messages.SaveProfile).at(-1)?.[1],
        ).toHaveProperty(
          field,
          { notes: "", tagIds: [], expiresAt: null }[field],
        )
        act(() => result.current.actions.close())
        await open("")
        expect(result.current.view).toMatchObject({
          restoredDraft: true,
          metadataIncomplete: true,
        })
      }
    },
  )

  it.each(["complete", "partial"])(
    "keeps an explicit clear on A after a %s save for B",
    async (otherSave) => {
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      const key = result.current.view.apiKey
      let saves = 0
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type !== messages.SaveProfile) return { success: false }
        saves++
        return {
          ...savedProfile,
          unappliedFields:
            saves === 1 || (saves === 2 && otherSave === "complete")
              ? []
              : ["notes" as const],
        }
      })
      act(() => result.current.actions.setNotes("Original"))
      await act(async () => result.current.actions.saveProfile())
      act(() => {
        result.current.actions.setApiKey("sk-test-different")
        result.current.actions.setNotes(
          otherSave === "complete" ? "" : "Another",
        )
      })
      await act(async () => result.current.actions.saveProfile())
      const lastRequest = () =>
        getApiCheckMessageCalls(messages.SaveProfile).at(-1)?.[1]
      if (otherSave === "complete")
        expect(lastRequest()).not.toHaveProperty("notes")
      act(() => {
        result.current.actions.setApiKey(key)
        result.current.actions.setNotes("")
      })
      await act(async () => result.current.actions.saveProfile())
      expect(lastRequest()).toHaveProperty("notes", "")
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view).toMatchObject({
        restoredDraft: true,
        metadataIncomplete: true,
        apiKey: key,
        notes: "",
      })
    },
  )

  it("recognizes a return to the last confirmed values after a partial save", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    vi.mocked(toast.success).mockReturnValueOnce("saved-toast")
    let saves = 0
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile
        ? {
            ...savedProfile,
            unappliedFields: ++saves > 1 ? ["tagIds" as const] : [],
          }
        : { success: false },
    )
    act(() => result.current.actions.setSelectedTagIds(["work", "team"]))
    await act(async () => result.current.actions.saveProfile())
    act(() => result.current.actions.setSelectedTagIds(["work"]))
    await act(async () => result.current.actions.saveProfile())
    expect(toast.dismiss).toHaveBeenCalledWith("saved-toast")
    act(() => result.current.actions.setSelectedTagIds(["team", "work"]))
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view.restoredDraft).toBe(false)
    expect(result.current.view.metadataIncomplete).toBe(false)
  })

  it("does not show a delayed duplicate warning on a replacement draft", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    const pending = createDeferred<ApiCheckSaveProfileResponse>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile ? pending.promise : { success: false },
    )
    act(() => result.current.actions.setNotes("saved on A"))
    act(() => result.current.actions.saveProfile())
    await open(different)
    act(() => result.current.actions.useSelection())
    await act(async () =>
      pending.resolve({ ...savedProfile, unappliedFields: ["notes"] }),
    )
    expect(toast.info).not.toHaveBeenCalled()
    expect(result.current.view).toMatchObject({
      sourceText: different,
      metadataIncomplete: false,
    })
  })

  it("keeps unacknowledged metadata when saving an existing profile", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => {
      result.current.actions.setNotes("edited")
      result.current.actions.setSelectedTagIds(["tag-work"])
      result.current.actions.setExpiresAtInput("2031-01-01")
    })
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile
        ? {
            ...savedProfile,
            unappliedFields: [
              "notes" as const,
              "tagIds" as const,
              "expiresAt" as const,
            ],
          }
        : { success: false },
    )
    await act(async () => result.current.actions.saveProfile())
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      notes: "edited",
      selectedTagIds: ["tag-work"],
      expiresAtInput: "2031-01-01",
    })
    expect(getApiCheckMessageCalls(messages.SaveProfile)).toHaveLength(1)
  })

  it("keeps a pending replacement bound to the first choice", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await open(different)
    await open("sk-test-third-fixture")
    act(() => result.current.actions.useSelection())
    expect(result.current.view.sourceText).toBe(different)
  })

  function capturePageRestore() {
    const listeners = vi.spyOn(window, "addEventListener")
    return () => {
      // jsdom cannot produce a trusted page transition.
      const listener = listeners.mock.calls
        .slice()
        .reverse()
        .find(([type]) => type === "pageshow")?.[1]
      listeners.mockRestore()
      if (typeof listener !== "function")
        throw new Error("Missing pageshow listener")
      act(() =>
        listener({ isTrusted: true, persisted: true } as PageTransitionEvent),
      )
    }
  }

  it.each([
    ["model-b", PROBE.TextGeneration],
    ["dall-e-3", PROBE.ImageGeneration],
    ["text-embedding-3-small", PROBE.Embedding],
  ] as const)(
    "keeps unsaved results for %s when switching back to the default model",
    async (testedModel, probeId) => {
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type === messages.FetchModels)
          return { success: true, modelIds: ["a-default", testedModel] }
        if (type === messages.RunProbe)
          return {
            success: true,
            result: {
              id: probeId,
              status: STATUS.Pass,
              latencyMs: 1,
              summary: "Tested B",
            },
          }
        return { success: false }
      })
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await waitFor(() => expect(result.current.view.modelId).toBe("a-default"))
      act(() => result.current.actions.setModelId(testedModel))
      await act(async () => result.current.actions.runProbe(probeId))
      expect(result.current.view.hasAnyResult).toBe(true)
      act(() => result.current.actions.setModelId("a-default"))
      expect(result.current.view.hasAnyResult).toBe(false)
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.restoredDraft).toBe(true)
      expect(result.current.view.hasAnyResult).toBe(false)
      act(() => result.current.actions.setModelId(testedModel))
      expect(
        result.current.view.probes.find((p) => p.id === probeId)?.result
          ?.summary,
      ).toBe("Tested B")
      expect(getApiCheckMessageCalls(messages.RunProbe)).toHaveLength(1)
    },
  )

  it("stops a minimized drawing before clearing the cached document", async () => {
    const restorePage = capturePageRestore()
    const pending = createDeferred<{ success: false }>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
      if (type === messages.FetchModels)
        return { success: true, modelIds: ["demo-model"] }
      if (type === messages.RunPelican) return pending.promise
      return { success: false }
    })
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() => expect(result.current.view.modelId).toBe("demo-model"))
    await act(async () => result.current.view.verificationTools.runPelican())
    act(() => result.current.actions.minimize())
    expect(result.current.view.canClose).toBe(false)
    restorePage()
    expect(getApiCheckMessageCalls(messages.CancelRunProbe)).toHaveLength(1)
    expect(result.current.view.isOpen).toBe(false)
    await act(async () => pending.resolve({ success: false }))
    await open("")
    expect(result.current.view.canClose).toBe(true)
    expect(result.current.view.apiKey).toBe("")
  })

  it("forgets the draft when the browser restores a cached document", async () => {
    const restorePage = capturePageRestore()
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => result.current.actions.setNotes("previous page"))
    act(() => result.current.actions.close())
    restorePage()
    await open("")
    expect(result.current.view.notes).toBe("")
  })

  it.each([false, true])(
    "saves only the selected model's results and clears an unchanged draft (new result %s)",
    async (testSelected) => {
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
        async (type, data) => {
          if (type === messages.FetchModels)
            return { success: true, modelIds: ["model-a", "model-b"] }
          if (type === messages.SaveProfile) return savedProfile
          if (type === messages.RunProbe && data && "probeId" in data)
            return {
              success: true,
              result: {
                id: data.probeId,
                status: STATUS.Pass,
                latencyMs: 1,
                summary: "OK",
              },
            }
          return { success: false }
        },
      )
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await waitFor(() => expect(result.current.view.modelId).toBe("model-a"))
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      act(() => result.current.actions.setModelId("model-b"))
      if (testSelected)
        await act(async () =>
          result.current.actions.runProbe(PROBE.TextGeneration),
        )
      const modelsResult = () =>
        result.current.view.probes.find((p) => p.id === PROBE.Models)?.result
      expect(modelsResult()?.status).toBe(STATUS.Pass)
      await act(async () => result.current.actions.saveProfile())
      expect(getApiCheckMessageCalls(messages.SaveProfile)).toHaveLength(1)
      if (testSelected) {
        expect(
          upsertVerificationHistorySummaryMock,
        ).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({
            targetKey: "profile:p:model:model-b",
            probes: [expect.objectContaining({ id: PROBE.TextGeneration })],
          }),
          expect.objectContaining({
            apiKey: expect.any(String),
            baseUrl: expect.any(String),
          }),
        )
      } else expect(upsertVerificationHistorySummaryMock).not.toHaveBeenCalled()
      act(() => result.current.actions.minimize())
      act(() => result.current.actions.restore())
      expect(modelsResult()?.status).toBe(STATUS.Pass)
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.restoredDraft).toBe(false)
      expect(result.current.view.apiKey).toBe("")
      expect(modelsResult()).toBeFalsy()
    },
  )

  it.each(["missing profile ID", "only stopped results"])(
    "retains the draft when history cannot be created (%s)",
    async (reason) => {
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type === messages.RunProbe)
          return {
            success: true,
            result:
              reason === "only stopped results"
                ? buildStoppedProbeResult(PROBE.Models)
                : { id: PROBE.Models, status: STATUS.Pass, latencyMs: 1 },
          }
        if (type === messages.SaveProfile)
          return reason === "missing profile ID"
            ? { ...savedProfile, profileId: "" }
            : savedProfile
        return { success: false }
      })
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await act(async () => result.current.actions.runProbe(PROBE.Models))
      await act(async () => result.current.actions.saveProfile())
      expect(getApiCheckMessageCalls(messages.SaveProfile)).toHaveLength(1)
      expect(upsertVerificationHistorySummaryMock).not.toHaveBeenCalled()
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view).toMatchObject({
        restoredDraft: true,
        hasAnyResult: true,
      })
    },
  )

  it("dates probe history at Save even when the profile reply arrives later", async ({
    onTestFinished,
  }) => {
    const pending = createDeferred<ApiCheckSaveProfileResponse>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
      if (type === messages.FetchModels)
        return { success: true, modelIds: ["model-a"] }
      if (type === messages.RunProbe)
        return {
          success: true,
          result: {
            id: PROBE.TextGeneration,
            status: STATUS.Fail,
            latencyMs: 1,
          },
        }
      if (type === messages.SaveProfile) return pending.promise
      return { success: false }
    })
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() => expect(result.current.view.modelId).toBe("model-a"))
    await act(async () => result.current.actions.runProbe(PROBE.TextGeneration))

    const clickedAt = Date.now() + 1000
    const clock = vi.spyOn(Date, "now").mockReturnValue(clickedAt)
    onTestFinished(() => clock.mockRestore())
    act(() => result.current.actions.saveProfile())
    expect(getApiCheckMessageCalls(messages.SaveProfile)).toHaveLength(1)
    expect(upsertVerificationHistorySummaryMock).not.toHaveBeenCalled()

    clock.mockReturnValue(clickedAt + 1000)
    await act(async () => pending.resolve(savedProfile))
    expect(
      upsertVerificationHistorySummaryMock,
    ).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        targetKey: "profile:p:model:model-a",
        status: STATUS.Fail,
        verifiedAt: clickedAt,
      }),
      expect.anything(),
    )
  })

  it.each([null, PROBE.Models, PROBE.TextGeneration])(
    "protects a failed history write until its result is saved or replaced (B runs %s)",
    async (secondProbe) => {
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(
        async (type, data) => {
          if (type === messages.FetchModels)
            return { success: true, modelIds: ["model-a", "model-b"] }
          if (type === messages.SaveProfile) return savedProfile
          if (type === messages.RunProbe && data && "probeId" in data)
            return {
              success: true,
              result: {
                id: data.probeId,
                status: STATUS.Pass,
                latencyMs: 1,
                summary: data.modelId ?? "",
              },
            }
          return { success: false }
        },
      )
      const { result } = renderHook(useApiCheckModalViewModel)
      const generation = () =>
        result.current.view.probes.find((p) => p.id === PROBE.TextGeneration)
          ?.result
      await open()
      await waitFor(() => expect(result.current.view.modelId).toBe("model-a"))
      await act(async () =>
        result.current.actions.runProbe(PROBE.TextGeneration),
      )
      expect(generation()?.summary).toBe("model-a")
      upsertVerificationHistorySummaryMock.mockResolvedValueOnce(false)
      await act(async () => result.current.actions.saveProfile())
      act(() => result.current.actions.setModelId("model-b"))
      if (secondProbe)
        await act(async () => result.current.actions.runProbe(secondProbe))
      if (secondProbe === PROBE.TextGeneration) {
        expect(generation()?.summary).toBe("model-b")
        act(() => result.current.actions.setModelId("model-a"))
        expect(generation()).toBeNull()
        act(() => result.current.actions.setModelId("model-b"))
        expect(generation()?.summary).toBe("model-b")
      }
      await act(async () => result.current.actions.saveProfile())
      expect(upsertVerificationHistorySummaryMock).toHaveBeenCalledTimes(
        secondProbe ? 2 : 1,
      )
      act(() => result.current.actions.close())
      await open("")
      if (secondProbe === PROBE.TextGeneration) {
        expect(result.current.view.restoredDraft).toBe(false)
        return
      }
      expect(result.current.view.restoredDraft).toBe(true)
      act(() => result.current.actions.setModelId("model-a"))
      expect(generation()?.summary).toBe("model-a")
      await act(async () => result.current.actions.saveProfile())
      expect(upsertVerificationHistorySummaryMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          targetKey: "profile:p:model:model-a",
          probes: [expect.objectContaining({ id: PROBE.TextGeneration })],
        }),
        expect.objectContaining({
          apiKey: expect.any(String),
          baseUrl: expect.any(String),
        }),
      )
      act(() => result.current.actions.close())
      await open("")
      expect(result.current.view.restoredDraft).toBe(false)
    },
  )

  it("keeps unsaved history for a second profile after an earlier successful save", async () => {
    let saves = 0
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
      if (type === messages.FetchModels)
        return { success: true, modelIds: ["model-a"] }
      if (type === messages.RunProbe)
        return {
          success: true,
          result: {
            id: PROBE.Models,
            status: STATUS.Pass,
            latencyMs: 1,
            summary: "cached",
          },
        }
      if (type === messages.SaveProfile)
        return { ...savedProfile, profileId: "profile-" + ++saves }
      return { success: false }
    })
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    await waitFor(() => expect(result.current.view.modelId).toBe("model-a"))
    await act(async () => result.current.actions.runProbe(PROBE.Models))
    await act(async () => result.current.actions.saveProfile())
    upsertVerificationHistorySummaryMock.mockRejectedValueOnce(
      new Error("write failed"),
    )
    await act(async () => result.current.actions.saveProfile())
    expect(upsertVerificationHistorySummaryMock).toHaveBeenCalledTimes(2)
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view).toMatchObject({
      restoredDraft: true,
      hasAnyResult: true,
    })
    await act(async () => result.current.actions.saveProfile())
    act(() => result.current.actions.close())
    await open("")
    expect(result.current.view.restoredDraft).toBe(false)
  })

  it.each(["close", "switch model"])(
    "keeps a model authenticity report on minimize until %s",
    async (action) => {
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type === messages.FetchModels)
          return { success: true, modelIds: ["gpt-4o"] }
        if (type === messages.SaveProfile) return savedProfile
        if (type === messages.RunIdentityProbe)
          return {
            success: true,
            result: {
              verdict: IDENTITY_VERDICTS.Pass,
              valid: 3,
              ids: [{ model: "alias", match: false, count: 3 }],
              dubias: { status: FINGERPRINT.Ranked },
              modelTrace: { status: FINGERPRINT.Unsupported },
            },
          }
        return { success: false }
      })
      const { result } = renderHook(useApiCheckModalViewModel)
      const tool = () => result.current.view.verificationTools.identity!
      await open()
      await waitFor(() => expect(tool().canRun).toBe(true))
      await act(async () => tool().run())
      await act(async () => result.current.actions.saveProfile())
      expect(getApiCheckMessageCalls(messages.SaveProfile)).toHaveLength(1)
      expect(upsertVerificationHistorySummaryMock).not.toHaveBeenCalled()
      act(() => result.current.actions.minimize())
      act(() => result.current.actions.restore())
      expect(tool().report?.verdict).toBe(IDENTITY_VERDICTS.Pass)
      if (action === "switch model") {
        act(() => result.current.actions.setModelId("another-model"))
        expect(tool().report).toBeUndefined()
        act(() => result.current.actions.setModelId("gpt-4o"))
        expect(tool().report).toBeUndefined()
        expect(getApiCheckMessageCalls(messages.RunIdentityProbe)).toHaveLength(
          1,
        )
        return
      }
      act(() => result.current.actions.close())
      await open()
      expect(result.current.view.restoredDraft).toBe(false)
      expect(tool().report).toBeFalsy()
    },
  )

  it("drops credentials immediately on clean close, including a save completed after closing", async () => {
    const { result } = renderHook(useApiCheckModalViewModel)
    await open()
    act(() => result.current.actions.close())
    expect(result.current.view.apiKey).toBe("")
    await open()
    act(() => result.current.actions.setNotes("saved"))
    const pending = createDeferred<ApiCheckSaveProfileResponse>()
    vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) =>
      type === messages.SaveProfile ? pending.promise : { success: false },
    )
    act(() => result.current.actions.saveProfile())
    act(() => result.current.actions.close())
    await act(async () => pending.resolve(savedProfile))
    expect(result.current.view.apiKey).toBe("")
    await open("")
    expect(result.current.view.notes).toBe("")
  })

  it.each([PROBE.Models, "drawing"])(
    "stops a single %s test while minimized",
    async (kind) => {
      const pending = createDeferred<{ success: false }>()
      vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type) => {
        if (type === messages.FetchModels)
          return { success: true, modelIds: ["demo-model"] }
        if (type === messages.RunPelican || type === messages.RunProbe)
          return pending.promise
        return { success: false }
      })
      const { result } = renderHook(useApiCheckModalViewModel)
      await open()
      await waitFor(() =>
        expect(result.current.view.modelId).toBe("demo-model"),
      )
      await act(async () => {
        if (kind === PROBE.Models) result.current.actions.runProbe(PROBE.Models)
        else result.current.view.verificationTools.runPelican()
      })
      act(() => result.current.actions.minimize())
      expect(result.current.view.canClose).toBe(false)
      act(() => result.current.actions.stopActiveTests())
      await act(async () => pending.resolve({ success: false }))
      expect(getApiCheckMessageCalls(messages.CancelRunProbe)).toHaveLength(1)
      expect(result.current.view.canClose).toBe(true)
      expect(result.current.view.isMinimized).toBe(true)
    },
  )
})
