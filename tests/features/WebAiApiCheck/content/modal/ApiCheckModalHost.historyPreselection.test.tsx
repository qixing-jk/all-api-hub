import "./apiCheckModalHostMocks"

import { act, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import type { ApiCheckOpenModalDetail } from "~/features/WebAiApiCheck/content/events"
import type { WebAiApiCheckBaseUrlSuggestion } from "~/services/verification/webAiApiCheck/baseUrlHistory"
import { extractApiCheckCredentialsFromText } from "~/services/verification/webAiApiCheck/extractCredentials"
import {
  WebAiApiCheckMessageTypes as messages,
  sendWebAiApiCheckMessage,
} from "~/services/verification/webAiApiCheck/messaging"

import {
  createDeferred,
  deferBaseUrlHistory,
  getApiCheckMessageCalls,
  openModal,
  reopenModal,
  setupApiCheckModalHostTest,
} from "./apiCheckModalHostTestSupport"

// Keep discovery's real 800 ms debounce for these timing-sensitive flows.
vi.mock("~/utils/core/environment", async (original) => ({
  ...(await original<typeof import("~/utils/core/environment")>()),
  isTestMode: () => false,
}))

const prior = "https://prior.example.test/api/v3/responses"
const opening: ApiCheckOpenModalDetail = {
  sourceText:
    "base_url=https://relay.example.test/v1/responses\napi_key=sk-opening-fixture",
  pageUrl: "https://relay.example.test/console",
  trigger: "contextMenu",
}
const keyOnly = { ...opening, sourceText: "api_key=sk-history-fixture" }

const address = () => screen.getByPlaceholderText("https://example.com/api")
const protocol = () =>
  screen.getByRole("combobox", { name: "webAiApiCheck:modal.fields.apiType" })
const fetches = () =>
  getApiCheckMessageCalls(messages.FetchModels).map(([, data]) => data)
const AFTER_DEBOUNCE_MS = 930
const pastDebounce = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, AFTER_DEBOUNCE_MS))
  })
type User = ReturnType<typeof userEvent.setup>

async function chooseProtocol(user: User, name: string) {
  await user.click(protocol())
  await user.click(screen.getByRole("option", { name }))
}

async function close(user: User) {
  await user.click(screen.getByRole("button", { name: "common:actions.close" }))
}

async function confirmHistory(user: User, name: string) {
  await user.click(
    screen.getByRole("button", { name: "webAiApiCheck:modal.history.trigger" }),
  )
  const list = await screen.findByRole("list", {
    name: "webAiApiCheck:modal.history.label",
  })
  await user.click(within(list).getByRole("button", { name }))
}

function mockHistory(
  initial: WebAiApiCheckBaseUrlSuggestion[] = [],
  beforeModelResponse?: (baseUrl: string) => Promise<void>,
) {
  let suggestions = initial
  vi.mocked(sendWebAiApiCheckMessage).mockImplementation(async (type, data) => {
    if (type === messages.FetchModels) {
      await beforeModelResponse?.((data as { baseUrl: string }).baseUrl)
      return { success: true, modelIds: ["gpt-4o-mini"] }
    }
    if (type === messages.RecordBaseUrlHistory) {
      const raw = (data as { baseUrl: string }).baseUrl
      const normalized = raw.replace(/\/v1(?:\/.*)?$/i, "")
      const existing = suggestions.find((item) => item.baseUrl === normalized)
      suggestions = [
        {
          baseUrl: normalized,
          lastUsedAt: Date.now(),
          useCount: (existing?.useCount ?? 0) + 1,
        },
        ...suggestions.filter((item) => item.baseUrl !== normalized),
      ]
    }
    if (
      type === messages.GetBaseUrlHistorySuggestions ||
      type === messages.RecordBaseUrlHistory
    )
      return { success: true, suggestions }
    return { success: false }
  })
}

async function openFromRecordedEndpoint(user: User, endpoint: string) {
  mockHistory()
  await openModal({
    ...opening,
    sourceText: `base_url=${endpoint}\napi_key=sk-first-fixture`,
  })
  await waitFor(
    () =>
      expect(
        getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
      ).toHaveLength(1),
    { timeout: 3000 },
  )
  await close(user)
  vi.mocked(sendWebAiApiCheckMessage).mockClear()
  await reopenModal(keyOnly)
}

describe("web API check history preselection", () => {
  setupApiCheckModalHostTest()

  it.each(
    [
      "chat/completions",
      "chat/completions responses",
      "responses chat/completions",
    ].flatMap((routes) =>
      ["history", "candidate"].flatMap((first) =>
        ["before", "after"].map((discovery) => ({ routes, first, discovery })),
      ),
    ),
  )(
    "uses current B routes ($routes) instead of a previous B Responses session with $first first and A discovery $discovery selection",
    async ({ routes, first, discovery }) => {
      const user = userEvent.setup()
      const b = "https://b.example.test"
      const a = "https://a.example.test"
      const aModels = createDeferred<void>()
      mockHistory([], async (baseUrl) => {
        if (baseUrl === a) await aModels.promise
      })
      await openModal({
        ...opening,
        sourceText: `base_url=${b}/v1/responses\napi_key=sk-first-fixture`,
      })
      await waitFor(
        () =>
          expect(
            getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
          ).toHaveLength(1),
        { timeout: 3000 },
      )
      await close(user)
      vi.mocked(sendWebAiApiCheckMessage).mockClear()
      await reopenModal({
        ...opening,
        sourceText: [
          `base_url=${a}/v1`,
          ...routes.split(" ").map((route) => `base_url=${b}/v1/${route}`),
          "api_key=sk-second-fixture",
        ].join("\n"),
      })
      expect(address()).toHaveValue(a)
      await waitFor(
        () =>
          expect(fetches()).toContainEqual({
            baseUrl: a,
            apiType: "openai-compatible",
            apiKey: "sk-second-fixture",
          }),
        { timeout: 3000 },
      )
      if (discovery === "before") {
        await act(async () => aModels.resolve())
        expect(
          getApiCheckMessageCalls(messages.RecordBaseUrlHistory).map(
            ([, data]) => (data as { baseUrl: string }).baseUrl,
          ),
        ).toEqual([a])
      }
      const history = () => confirmHistory(user, b)
      const candidate = () => user.click(screen.getByTitle(b))
      for (const pick of first === "history"
        ? [history, candidate]
        : [candidate, history]) {
        await pick()
        expect(address()).toHaveValue(b)
        expect.soft(protocol().textContent).toBe("OpenAI-compatible")
      }
      if (discovery === "after") {
        await act(async () => aModels.resolve())
        expect(
          getApiCheckMessageCalls(messages.RecordBaseUrlHistory).map(
            ([, data]) => (data as { baseUrl: string }).baseUrl,
          ),
        ).not.toContain(a)
      }
      expect(address()).toHaveValue(b)
      expect(protocol().textContent).toBe("OpenAI-compatible")
    },
  )

  it("retains a conflict recovered from source text when event metadata only includes Responses", async () => {
    const user = userEvent.setup()
    mockHistory()
    const { candidates, summary } = extractApiCheckCredentialsFromText(
      opening.sourceText,
    )
    await openModal({
      ...opening,
      sourceText:
        opening.sourceText +
        "\nbase_url=https://relay.example.test/v1/chat/completions",
      extraction: { candidates, summary },
    })
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await waitFor(
      () =>
        expect(
          getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
        ).toHaveLength(1),
      { timeout: 3000 },
    )
    await confirmHistory(user, "https://relay.example.test")
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await close(user)
    await reopenModal(keyOnly)
    expect(protocol().textContent).toBe("OpenAI-compatible")
  })

  it.each([
    [
      "https://relay.example.test/v1/responses",
      "https://relay.example.test/v1/chat/completions",
    ],
    [
      "https://relay.example.test/v1/chat/completions",
      "https://relay.example.test/v1/responses",
    ],
  ])(
    "keeps conflicting routes compatible through history selection and key-only reopen (%s, %s)",
    async (firstRoute, secondRoute) => {
      const user = userEvent.setup()
      mockHistory()
      await openModal({
        ...opening,
        sourceText: `base_url=${firstRoute}\nbase_url=${secondRoute}\napi_key=sk-conflict-fixture`,
      })
      expect(protocol().textContent).toBe("OpenAI-compatible")
      await waitFor(() =>
        expect(
          getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
        ).not.toHaveLength(0),
      )
      const recordedTarget = (
        getApiCheckMessageCalls(messages.RecordBaseUrlHistory).at(-1)?.[1] as {
          baseUrl: string
        }
      ).baseUrl.replace(/\/v1(?:\/.*)?$/i, "")

      await confirmHistory(user, recordedTarget)
      expect(address()).toHaveValue(recordedTarget)
      expect(protocol().textContent).toBe("OpenAI-compatible")
      await close(user)
      await reopenModal(keyOnly)
      expect(address()).toHaveValue(recordedTarget)
      expect(protocol().textContent).toBe("OpenAI-compatible")
    },
  )

  it("keeps a history prefill suppressed after whitespace and clearing then restoring the same address", async () => {
    const user = userEvent.setup()
    mockHistory([{ baseUrl: prior, lastUsedAt: 2, useCount: 1 }])
    await openModal(keyOnly)
    await waitFor(() => expect(address()).toHaveValue(prior))

    await user.type(address(), " ")
    await pastDebounce()
    expect(fetches()).toEqual([])

    await user.clear(address())
    await user.paste(prior)
    await pastDebounce()
    expect(fetches()).toEqual([])

    await confirmHistory(user, prior)
    await pastDebounce()
    expect(fetches()).toHaveLength(1)
  })

  it.each([
    ["/responses/v1/models", "/responses", "OpenAI-compatible"],
    ["/responses/v1/chat/completions", "/responses", "OpenAI-compatible"],
    ["/v1/responses", "", "OpenAI-compatible"],
  ])(
    "keeps the prefill protocol after a trim-equivalent edit for %s",
    async (path, prefix, expectedProtocol) => {
      const user = userEvent.setup()
      const root = "https://relay.example.test"
      await openFromRecordedEndpoint(user, root + path)
      expect(address()).toHaveValue(root + prefix)
      expect(protocol().textContent).toBe(expectedProtocol)
      await user.type(address(), " ")
      await pastDebounce()
      expect(protocol().textContent).toBe(expectedProtocol)
      expect(fetches()).toEqual([])
      await close(user)
      await reopenModal(keyOnly)
      expect(address()).toHaveValue(root + prefix)
      expect(protocol().textContent).toBe(expectedProtocol)
      expect(
        screen.queryByText(/webAiApiCheck:modal.session.restored/),
      ).not.toBeInTheDocument()
      await pastDebounce()
      expect(fetches()).toEqual([])
    },
  )

  it.each([
    [
      "https://relay.example.test/v1/chat/completions",
      "OpenAI",
      "OpenAI-compatible",
      prior,
    ],
    [
      "https://relay.example.test/v1/responses",
      "OpenAI-compatible",
      "OpenAI",
      "https://other.example.test/api",
    ],
  ])(
    "preserves a manual choice matching delayed prefill relative to the original source (%s)",
    async (route, manualProtocol, originalProtocol, historyUrl) => {
      const user = userEvent.setup()
      const detail = {
        ...opening,
        sourceText: `base_url=${route}\napi_key=sk-history-fixture`,
      }
      if (historyUrl === prior) {
        mockHistory()
        await openModal({
          ...opening,
          sourceText: `base_url=${prior}\napi_key=sk-history-seed`,
        })
        await waitFor(() =>
          expect(
            getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
          ).toHaveLength(1),
        )
        await close(user)
      }

      vi.mocked(sendWebAiApiCheckMessage).mockClear()
      const history = deferBaseUrlHistory()
      if (historyUrl === prior) await reopenModal(detail)
      else await openModal(detail)
      expect(protocol().textContent).toBe(originalProtocol)
      await chooseProtocol(user, manualProtocol)
      await user.clear(address())
      await act(async () =>
        history.resolve({
          success: true,
          suggestions: [{ baseUrl: historyUrl, lastUsedAt: 2, useCount: 1 }],
        }),
      )
      expect(protocol().textContent).toBe(manualProtocol)
      await close(user)
      await reopenModal(detail)
      expect(address()).toHaveValue(historyUrl)
      expect(protocol().textContent).toBe(manualProtocol)
      expect(
        screen.getByText(/webAiApiCheck:modal.session.restored/),
      ).toBeVisible()
      await pastDebounce()
      expect(
        fetches().filter(
          (data) => (data as { baseUrl: string }).baseUrl === historyUrl,
        ),
      ).toEqual([])
    },
  )

  it("restores manual OpenAI after a recorded Responses prefill on key-only reopen", async () => {
    const user = userEvent.setup()
    await openFromRecordedEndpoint(user, prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await chooseProtocol(user, "OpenAI")
    await close(user)
    await reopenModal(keyOnly)
    await pastDebounce()
    expect(fetches()).toEqual([])
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI")
    expect(
      screen.getByText(/webAiApiCheck:modal.session.restored/),
    ).toBeVisible()
  })

  it.each(
    ["before", "after"].flatMap((order) =>
      [true, false].map((onlyKey) => ({ order, onlyKey })),
    ),
  )(
    "restores the edited address when the manual protocol matches opening ($order prefill, key only $onlyKey)",
    async ({ order, onlyKey }) => {
      const user = userEvent.setup()
      if (onlyKey) {
        mockHistory()
        await openModal({
          ...opening,
          sourceText: `base_url=${prior}\napi_key=sk-seed-fixture`,
        })
        await waitFor(
          () =>
            expect(
              getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
            ).toHaveLength(1),
          { timeout: 3000 },
        )
        await close(user)
      }
      vi.mocked(sendWebAiApiCheckMessage).mockClear()
      const history = deferBaseUrlHistory()
      const detail = onlyKey ? keyOnly : opening
      if (onlyKey) await reopenModal(detail)
      else await openModal(detail)
      await user.click(address())
      await user.paste(
        onlyKey ? "https://other.example.test/v1/responses" : "/v1/models",
      )
      const manual = onlyKey ? "OpenAI-compatible" : "OpenAI"
      expect(protocol().textContent).toBe(
        onlyKey ? "OpenAI" : "OpenAI-compatible",
      )
      if (order === "before") await chooseProtocol(user, manual)
      await user.clear(address())
      await act(async () =>
        history.resolve({
          success: true,
          suggestions: [{ baseUrl: prior, lastUsedAt: 2, useCount: 1 }],
        }),
      )
      expect(address()).toHaveValue(prior)
      if (order === "after") await chooseProtocol(user, manual)
      await close(user)
      await reopenModal(detail)
      await pastDebounce()
      expect.soft(fetches()).toEqual([])
      expect.soft(address()).toHaveValue(prior)
      expect.soft(protocol().textContent).toBe(manual)
      expect(
        screen.getByText(/webAiApiCheck:modal.session.restored/),
      ).toBeVisible()
      expect(
        getApiCheckMessageCalls(messages.GetBaseUrlHistorySuggestions),
      ).toHaveLength(1)
      await confirmHistory(user, prior)
      await pastDebounce()
      expect(fetches()).toEqual([
        {
          apiType: onlyKey ? "openai-compatible" : "openai",
          baseUrl: prior,
          apiKey: onlyKey ? "sk-history-fixture" : "sk-opening-fixture",
        },
      ])
    },
  )

  it("restores OpenAI selected after an unlabelled prefill without fetching the opening gateway", async () => {
    const user = userEvent.setup()
    const history = deferBaseUrlHistory()
    await openModal(opening)
    expect(protocol().textContent).toBe("OpenAI")
    await user.clear(address())
    await act(async () =>
      history.resolve({
        success: true,
        suggestions: [{ baseUrl: prior, lastUsedAt: 2, useCount: 1 }],
      }),
    )
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await chooseProtocol(user, "OpenAI")
    await close(user)
    await reopenModal(opening)
    await pastDebounce()
    expect(fetches()).toEqual([])
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI")
    expect(
      screen.getByText(/webAiApiCheck:modal.session.restored/),
    ).toBeVisible()
  })

  it("does not restore a draft after reverting to the automatic history protocol", async () => {
    const user = userEvent.setup()
    await openFromRecordedEndpoint(user, prior)
    await chooseProtocol(user, "OpenAI")
    await chooseProtocol(user, "OpenAI-compatible")
    await close(user)
    await reopenModal(keyOnly)
    await pastDebounce()
    expect(fetches()).toEqual([])
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    expect(
      screen.queryByText(/webAiApiCheck:modal.session.restored/),
    ).not.toBeInTheDocument()
  })

  it.each([
    ...["before", "after"].flatMap((order) =>
      ["Anthropic", "OpenAI", "OpenAI-compatible"].map((choice) => ({
        order,
        choice,
        waitForOpeningDiscovery: false,
      })),
    ),
    {
      order: "before",
      choice: "OpenAI-compatible",
      waitForOpeningDiscovery: true,
    },
  ])(
    "restores a manual $choice choice made $order delayed prefill (wait for opening discovery $waitForOpeningDiscovery)",
    async ({ order, choice, waitForOpeningDiscovery }) => {
      const history = deferBaseUrlHistory()
      const user = userEvent.setup()
      await openModal(opening)
      expect(protocol().textContent).toBe("OpenAI")
      if (waitForOpeningDiscovery) {
        await waitFor(
          () =>
            expect(fetches()).toContainEqual({
              apiType: "openai",
              baseUrl: "https://relay.example.test",
              apiKey: "sk-opening-fixture",
            }),
          { timeout: 3000 },
        )
      }
      const choose = async () => {
        if (choice === protocol().textContent)
          await chooseProtocol(user, "Google")
        await chooseProtocol(user, choice)
      }
      if (order === "before") await choose()
      await user.clear(address())
      // Opening credentials can discover models while history is pending.
      const fetchesBeforeHistoryPrefill = fetches()
      await act(async () =>
        history.resolve({
          success: true,
          suggestions: [{ baseUrl: prior, lastUsedAt: 2, useCount: 1 }],
        }),
      )
      expect(address()).toHaveValue(prior)
      if (order === "after") await choose()
      expect(protocol().textContent).toBe(choice)
      await close(user)
      await reopenModal(opening)
      await pastDebounce()
      expect.soft(fetches()).toEqual(fetchesBeforeHistoryPrefill)
      expect(address()).toHaveValue(prior)
      expect(protocol().textContent).toBe(choice)
      expect(
        screen.getByText(/webAiApiCheck:modal.session.restored/),
      ).toBeVisible()
      expect(
        getApiCheckMessageCalls(messages.GetBaseUrlHistorySuggestions),
      ).toHaveLength(1)
    },
  )

  it("keeps a derived prefix compatible on history pick and key-only reopen", async () => {
    const user = userEvent.setup()
    const prefix = "https://relay.example.test/responses"
    mockHistory()
    await openModal({
      ...opening,
      sourceText: `base_url=${prefix}/v1/models\napi_key=sk-first-fixture`,
    })
    await waitFor(
      () =>
        expect(
          getApiCheckMessageCalls(messages.RecordBaseUrlHistory),
        ).toHaveLength(1),
      { timeout: 3000 },
    )
    expect(address()).toHaveValue(prefix)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await confirmHistory(user, prefix)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await close(user)
    await reopenModal(keyOnly)
    expect(address()).toHaveValue(prefix)
    expect(protocol().textContent).toBe("OpenAI-compatible")
  })

  it("never reuses an old literal route on history confirmation or key-only reopen", async () => {
    const user = userEvent.setup()
    await openFromRecordedEndpoint(user, prior)
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await confirmHistory(user, prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await close(user)
    await reopenModal(keyOnly)
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
  })

  it("does not label an unchanged source draft as restored after close and reopen", async () => {
    const user = userEvent.setup()
    mockHistory()
    await openModal(opening)
    await close(user)
    await reopenModal(opening)
    expect(address()).toHaveValue("https://relay.example.test")
    expect(protocol().textContent).toBe("OpenAI")
    expect(
      screen.queryByText(/webAiApiCheck:modal.session.restored/),
    ).not.toBeInTheDocument()
  })

  it("keeps an unlabelled history suggestion compatible even for a versioned suffix", async () => {
    mockHistory([
      { baseUrl: "https://prior.example.test/api", lastUsedAt: 2, useCount: 1 },
    ])
    await openModal(keyOnly)
    expect(address()).toHaveValue("https://prior.example.test/api")
    expect(protocol().textContent).toBe("OpenAI-compatible")
  })

  it("gates the key actually present when delayed history fills the address", async () => {
    const user = userEvent.setup()
    const history = deferBaseUrlHistory()
    await openModal(keyOnly)
    const key = screen.getByPlaceholderText("sk-...")
    await user.clear(key)
    await user.paste("sk-edited-fixture")
    await act(async () =>
      history.resolve({
        success: true,
        suggestions: [{ baseUrl: prior, lastUsedAt: 2, useCount: 1 }],
      }),
    )
    expect(address()).toHaveValue(prior)
    await pastDebounce()
    expect(fetches()).toEqual([])
    await confirmHistory(user, prior)
    await pastDebounce()
    expect(fetches()).toEqual([
      {
        baseUrl: prior,
        apiType: "openai-compatible",
        apiKey: "sk-edited-fixture",
      },
    ])
  })

  it("waits for address confirmation after a protocol change", async () => {
    const user = userEvent.setup()
    await openFromRecordedEndpoint(user, prior)
    expect(address()).toHaveValue(prior)
    expect(protocol().textContent).toBe("OpenAI-compatible")
    await chooseProtocol(user, "OpenAI")
    await pastDebounce()
    expect(fetches()).toEqual([])
    await confirmHistory(user, prior)
    await pastDebounce()
    expect(fetches()).toEqual([
      {
        apiType: "openai",
        baseUrl: prior,
        apiKey: "sk-history-fixture",
      },
    ])
  })
})
