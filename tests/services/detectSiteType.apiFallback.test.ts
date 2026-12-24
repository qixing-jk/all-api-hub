import { http, HttpResponse } from "msw"
import { expect, it, vi } from "vitest"

import { SITE_TYPES } from "~/constants/siteType"
import { getUserDataViaAPI } from "~/services/siteDetection/sources/apiFallback"
import { server } from "~~/tests/msw/server"
import { pauseSiteRequests } from "~~/tests/test-utils/siteRequestLease"

it.each([true, false])(
  "only dispatches a queued Cookie fallback for a current draft (current: %s)",
  async (stillCurrent) => {
    const url = "https://branded.example.invalid"
    const identity = vi.fn(() =>
      HttpResponse.json({ success: true, data: { id: 42, username: "alice" } }),
    )
    server.use(http.get(`${url}/api/user/self`, identity))
    const queue = pauseSiteRequests(1)
    let current = true
    const read = getUserDataViaAPI({
      url,
      siteType: SITE_TYPES.NEW_API,
      isCurrent: () => current,
    })
    await queue.queued
    current = stillCurrent
    queue.release()
    const result = await read
    expect(identity).toHaveBeenCalledTimes(stillCurrent ? 1 : 0)
    if (stillCurrent) expect(result).toMatchObject({ userId: "42" })
    else expect(result).toBeNull()
  },
)
