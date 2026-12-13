import "./apiCheckModalHostMocks"

import { act, renderHook, waitFor } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { useApiCheckModalViewModel } from "~/features/WebAiApiCheck/content/modal/useApiCheckModalViewModel"
import {
  FINGERPRINT_STATUSES as FINGERPRINT,
  IDENTITY_VERDICTS,
} from "~/services/verification/modelQuality/identityConstants"
import * as progress from "~/services/verification/webAiApiCheck/generationProgress"
import {
  sendWebAiApiCheckMessage,
  WebAiApiCheckMessageTypes,
} from "~/services/verification/webAiApiCheck/messaging"
import { createDeferred } from "~~/tests/test-utils/deferred"

import { setupApiCheckModalHostTest } from "./apiCheckModalHostTestSupport"

describe("webpage model identity", () => {
  setupApiCheckModalHostTest()
  it("correlates progress and releases the listener after receiving the identity report", async ({
    onTestFinished,
  }) => {
    const unsubscribe = vi.fn()
    const subscribe = vi
      .spyOn(progress, "subscribeGenerationProgress")
      .mockReturnValue(unsubscribe)
    onTestFinished(() => {
      subscribe.mockRestore()
    })
    const response = createDeferred<void>()
    const send = vi.mocked(sendWebAiApiCheckMessage)
    const previous = send.getMockImplementation()!
    const calls: unknown[] = []
    send.mockImplementation(async (type, data) => {
      if (type !== WebAiApiCheckMessageTypes.RunIdentityProbe)
        return previous(type, data)
      calls.push(data)
      await response.promise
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
    })
    const { result } = renderHook(useApiCheckModalViewModel)
    act(() => {
      result.current.actions.updateBaseUrl("https://model.example.com")
      result.current.actions.setApiKey("fake-key")
      result.current.actions.setModelId("gpt-4o")
    })
    const tool = () => result.current.view.verificationTools.identity!
    await waitFor(() => expect(tool().canRun).toBe(true))
    let run!: Promise<void>
    act(() => {
      run = tool().run()
    })
    await waitFor(() => expect(subscribe).toHaveBeenCalledOnce())
    const [runId, notify] = subscribe.mock.calls[0]!
    act(() => notify({ step: 2, text: "", reasoning: "", tools: [] }))
    expect(tool().completed).toBe(2)
    await act(async () => {
      response.resolve()
      await run
    })
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(calls).toEqual([
      expect.objectContaining({ modelId: "gpt-4o", runId }),
    ])
    expect(calls[0]).not.toHaveProperty("prompt")
    expect(calls[0]).not.toHaveProperty("secrets")
    expect(tool().report).toMatchObject({
      verdict: "pass",
      ids: [{ model: "alias", match: false, count: 3 }],
    })
  })
})
