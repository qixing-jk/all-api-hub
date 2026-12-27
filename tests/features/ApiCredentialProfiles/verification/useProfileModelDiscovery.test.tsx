import { http, HttpResponse } from "msw"
import { useRef, useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { useProfileModelDiscovery } from "~/features/ApiCredentialProfiles/verification/useProfileModelDiscovery"
import type { ProbeItemState } from "~/features/Verification/api/types"
import { MAX_MODEL_DISCOVERY_PAGES } from "~/services/aiApi/modelDiscovery"
import { API_TYPES } from "~/services/verification/aiApiVerification"
import type { ApiCredentialProfile } from "~/types/apiCredentialProfiles"
import { server } from "~~/tests/msw/server"
import { act, renderHook, waitFor } from "~~/tests/test-utils/render"

describe("useProfileModelDiscovery", () => {
  function renderDiscovery(initialModel = "") {
    const preserveCurrentProbeStateForModel = vi.fn()
    const profile: ApiCredentialProfile = {
      id: "profile",
      name: "Profile",
      apiType: API_TYPES.OPENAI_COMPATIBLE,
      baseUrl: "https://example.com",
      apiKey: "test-key",
      tagIds: [],
      notes: "",
      createdAt: 1,
      updatedAt: 1,
    }
    const { result } = renderHook(() => {
      const [modelId, setModelId] = useState(initialModel)
      const probesRef = useRef<ProbeItemState[]>([
        {
          definition: { id: "models", requiresModelId: false },
          isRunning: true,
          attempts: 1,
          result: null,
        },
      ])
      const apiTypeRef = useRef(profile.apiType)
      const discovery = useProfileModelDiscovery({
        profile,
        modelId,
        setModelId,
        probesRef,
        apiTypeRef,
        preserveCurrentProbeStateForModel,
      })
      return { ...discovery, modelId }
    })
    return { result, preserveCurrentProbeStateForModel }
  }

  it.each([API_TYPES.ANTHROPIC, API_TYPES.GOOGLE])(
    "keeps the selected model and reports incomplete %s discovery at the page limit",
    async (apiType) => {
      let pages = 0
      const anthropic = apiType === API_TYPES.ANTHROPIC
      const path = anthropic ? "v1" : "v1beta"
      server.use(
        http.get(`https://example.com/${path}/models`, () => {
          const id = `item-${++pages}`
          return HttpResponse.json(
            anthropic
              ? { data: [{ id }], has_more: true, last_id: id }
              : { models: [{ name: `models/${id}` }], nextPageToken: id },
          )
        }),
      )
      const { result } = renderDiscovery("retained")
      await waitFor(() => expect(result.current).not.toBeNull())
      await act(async () => {
        await result.current.fetchModels(apiType)
      })
      expect(pages).toBe(MAX_MODEL_DISCOVERY_PAGES)
      expect(result.current.modelOptions).toHaveLength(pages)
      expect(result.current.modelId).toBe("retained")
      expect(result.current.incompleteCatalog).toBe(true)
      expect(result.current.fetchedModelCount).toBeNull()
    },
  )

  it("preserves active probe state when catalog discovery supplies the first model", async () => {
    server.use(
      http.get("https://example.com/v1/models", () =>
        HttpResponse.json({ data: [{ id: "gpt-test" }] }),
      ),
    )
    const { result, preserveCurrentProbeStateForModel } = renderDiscovery()
    await waitFor(() => expect(result.current).not.toBeNull())

    await act(async () => {
      await result.current.fetchModels(API_TYPES.OPENAI_COMPATIBLE)
    })

    expect(result.current.modelId).toBe("gpt-test")
    expect(result.current.modelOptions).toEqual(["gpt-test"])
    expect(result.current.fetchedModelCount).toBe(1)
    expect(preserveCurrentProbeStateForModel).toHaveBeenCalledWith(
      "gpt-test",
      API_TYPES.OPENAI_COMPATIBLE,
    )
    expect(result.current.isFetchingModels).toBe(false)
  })
})
