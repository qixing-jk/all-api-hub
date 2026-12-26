import { beforeEach, expect, it, vi } from "vitest"

import { withRefableSession } from "~/services/apiService/refable/session"
import { fetchRefableData } from "~/services/apiService/refable/transport"
import {
  API_DIRECT_REQUEST_REASONS,
  API_TRANSPORT_FETCH_CONTEXT_KINDS,
  type ApiServiceRequest,
} from "~/services/apiTransport/type"
import { AuthTypeEnum } from "~/types"
import { createDeferred } from "~~/tests/test-utils/deferred"

vi.mock("~/services/apiService/refable/transport", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/services/apiService/refable/transport")
  >()),
  fetchRefableData: vi.fn(),
}))

const request: ApiServiceRequest = {
  baseUrl: "https://refable.ai",
  directRequestReason: API_DIRECT_REQUEST_REASONS.Passive,
  auth: { authType: AuthTypeEnum.Cookie },
}
const mint = vi.mocked(fetchRefableData)

beforeEach(() => mint.mockReset())

it.each([{ incognito: true }, { cookieStoreId: "fixture-container" }])(
  "keeps a concurrent %j caller in its own cookie jar",
  async (profile) => {
    const started = createDeferred<void>()
    const release = createDeferred<void>()
    mint
      .mockImplementationOnce(async () => {
        started.resolve()
        await release.promise
        return { access_token: "regular-bearer" }
      })
      .mockResolvedValueOnce({ access_token: "profile-bearer" })
    const read = async (scoped: ApiServiceRequest) => scoped.auth.accessToken
    const regular = withRefableSession({ ...request }, read)
    await started.promise
    const isolated = withRefableSession(
      {
        ...request,
        fetchContext: {
          kind: API_TRANSPORT_FETCH_CONTEXT_KINDS.BROWSER_CONTEXT,
          ...profile,
        },
      },
      read,
    )
    release.resolve()

    expect(await Promise.all([regular, isolated])).toEqual([
      "regular-bearer",
      "profile-bearer",
    ])
    expect(mint).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        fetchContext: expect.objectContaining(profile),
      }),
      "/api/auth/refresh",
      expect.objectContaining({ method: "POST" }),
    )
  },
)

it("does not start a refresh for a caller that already canceled", async () => {
  const read = vi.fn()
  await expect(
    withRefableSession(
      {
        ...request,
        abortSignal: AbortSignal.abort(),
      },
      read,
    ),
  ).rejects.toMatchObject({ name: "AbortError" })
  expect(mint).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
})

it("starts the caller's deadline without attaching it to the shared refresh", async () => {
  const fetchObserver = { onDispatch: vi.fn(), onResponse: vi.fn() }
  const start = vi.fn()
  const abortDeadline = {
    signal: new AbortController().signal,
    start,
    dispose: vi.fn(),
  }
  mint.mockImplementationOnce(async (refreshRequest) => {
    expect(start).toHaveBeenCalledOnce()
    expect(refreshRequest.abortDeadline).toBeUndefined()
    expect(refreshRequest.fetchObserver).toBeUndefined()
    return { access_token: "fixture-bearer" }
  })
  await expect(
    withRefableSession(
      { ...request, abortDeadline, fetchObserver },
      async (scoped) => {
        expect(scoped.fetchObserver).toBe(fetchObserver)
        return scoped.auth.accessToken
      },
    ),
  ).resolves.toBe("fixture-bearer")
})
