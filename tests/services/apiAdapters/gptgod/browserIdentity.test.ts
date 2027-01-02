import { afterEach, expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { gptGodContentSessionExtractor as extractor } from "~/services/accountSiteOnboarding/contentSession/gptgod"
import { gptGodBrowserIdentity as browserIdentity } from "~/services/apiAdapters/gptgod/browserIdentity"

const origin = "https://gptgod.online"
const page = { url: origin + "/keys", siteTypeHint: SITE_TYPES.GPTGOD }
const context = {
  origin,
  siteType: SITE_TYPES.GPTGOD,
  candidateUserIds: ["321"],
}
const info = origin + "/api/user/info?lite=1"
const user = {
  code: 0,
  data: { uid: " 321 ", email: " user@example.invalid " },
}

afterEach(() => vi.unstubAllGlobals())

it("restricts automatic session detection to the GPT-GOD console", () => {
  expect(extractor.canExtract(page)).toBe(true)
  expect(extractor.canExtract({ url: origin })).toBe(false)
  expect(extractor.canExtract({ siteTypeHint: SITE_TYPES.GPTGOD })).toBe(false)
  expect(browserIdentity.canObserve(context)).toBe(true)
  for (const url of [
    "bad url",
    origin + ".example.invalid",
    "http://gptgod.online",
    "http://gptgod.chat",
    "https://gptgod.chat.example.invalid",
    "https://sub.gptgod.chat",
    "https://api.gptgod.chat",
  ]) {
    expect(extractor.canExtract({ ...page, url })).toBe(false)
    expect(browserIdentity.canObserve({ ...context, origin: url })).toBe(false)
  }
})

it("observes and extracts the signed-in session from the selected .chat origin", async () => {
  const chatOrigin = "https://gptgod.chat"
  const chatPage = {
    url: `${chatOrigin}/profile/profile`,
    siteTypeHint: SITE_TYPES.GPTGOD,
  }
  const chatContext = { ...context, origin: chatOrigin }
  const fetch = vi.fn().mockResolvedValue(Response.json(user))
  vi.stubGlobal("fetch", fetch)

  expect(extractor.canExtract(chatPage)).toBe(true)
  expect(browserIdentity.canObserve(chatContext)).toBe(true)
  await expect(extractor.extract(chatPage)).resolves.toMatchObject({
    userId: "321",
    siteTypeHint: SITE_TYPES.GPTGOD,
  })
  expect(fetch).toHaveBeenCalledWith(
    `${chatOrigin}/api/user/info?lite=1`,
    expect.objectContaining({ credentials: "include" }),
  )
  const read = vi.fn().mockResolvedValue(user)
  await expect(
    browserIdentity.observe(chatContext)!.verify(read),
  ).resolves.toBe("321")
  expect(read).toHaveBeenCalledWith({
    url: `${chatOrigin}/api/user/info?lite=1`,
  })
})

it("rechecks browser identity after a session change and returns only the signed-in user", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(user))
  vi.stubGlobal("fetch", fetch)
  await expect(extractor.extract(page)).resolves.toEqual({
    userId: "321",
    user: { id: "321", username: "user@example.invalid" },
    siteTypeHint: SITE_TYPES.GPTGOD,
  })
  expect(fetch).toHaveBeenCalledWith(info, {
    credentials: "include",
    cache: "no-store",
  })
  const observed = browserIdentity.observe(context)!
  expect(observed.cacheResult).toBe(false)
  const read = vi
    .fn()
    .mockResolvedValueOnce(user)
    .mockResolvedValueOnce({ code: 0, data: { settings: {} } })
  await expect(observed.verify(read)).resolves.toBe("321")
  expect(read).toHaveBeenCalledWith({ url: info })
  await expect(observed.verify(read)).resolves.toBeNull()
})

it("leaves public, expired and unreadable console sessions unbound", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ code: 0, data: { feature: {} } }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ code: -4 }))
    .mockRejectedValueOnce(new Error("offline"))
  vi.stubGlobal("fetch", fetch)
  for (let attempt = 0; attempt < 4; attempt++)
    await expect(extractor.extract(page)).resolves.toBeNull()
})
