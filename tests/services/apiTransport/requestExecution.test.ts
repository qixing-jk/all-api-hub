import { expect, it, vi } from "vitest"

import { executePreparedRequest } from "~/services/apiTransport/requestExecution"

const baseUrl = "https://pricing.example"
const prepared = { url: baseUrl, options: {} }

it("keeps the transport result when fetch observation fails", async () => {
  const fail = () => {
    throw new Error("Observer unavailable")
  }
  await expect(
    executePreparedRequest(
      { baseUrl, fetchObserver: { onDispatch: fail, onSettled: fail } },
      prepared,
      async ({ onDispatch, onResponse }) => {
        onDispatch()
        onResponse()
        return "ok"
      },
    ),
  ).resolves.toBe("ok")
})

it("releases pending pricing work on network rejection without reporting a response", async () => {
  const observer = { onDispatch: vi.fn(), onResponse: vi.fn() }
  const fetchObserver = { onDispatch: vi.fn(), onSettled: vi.fn() }
  const error = new TypeError("Failed to fetch")
  await expect(
    executePreparedRequest(
      { baseUrl, observer, fetchObserver },
      prepared,
      async ({ onDispatch }) => {
        onDispatch()
        throw error
      },
    ),
  ).rejects.toBe(error)
  expect(fetchObserver.onDispatch).toHaveBeenCalledOnce()
  expect(fetchObserver.onSettled).toHaveBeenCalledOnce()
  expect(observer.onResponse).not.toHaveBeenCalled()
})

it("tracks a replay in the same lease independently of operation evidence", async () => {
  const events: string[] = []
  const observer = { onDispatch: vi.fn(), onResponse: vi.fn() }
  const fetchObserver = {
    onDispatch: () => events.push("start"),
    onSettled: () => events.push("end"),
  }
  await executePreparedRequest(
    { baseUrl, observer, fetchObserver },
    prepared,
    async ({ onDispatch, onResponse }) => {
      onDispatch()
      onDispatch()
      onResponse()
      onDispatch()
      expect(events).toEqual(["start", "end", "start"])
      onResponse()
      onResponse()
    },
  )
  expect(events).toEqual(["start", "end", "start", "end"])
  expect(observer.onDispatch).toHaveBeenCalledOnce()
  expect(observer.onResponse).toHaveBeenCalledOnce()
})
