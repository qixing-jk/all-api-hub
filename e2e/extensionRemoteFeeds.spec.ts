import {
  LDOH_ORIGIN,
  LDOH_SITES_ENDPOINT,
} from "~/services/integrations/ldohSiteLookup/constants"
import { PRODUCT_ANNOUNCEMENT_REMOTE_URL } from "~/services/productAnnouncements/remoteFeed"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { getServiceWorker } from "~~/e2e/utils/extensionState"
import bundledAnnouncements from "~~/public/product-announcements.json" with { type: "json" }

for (const { name, url, expected } of [
  {
    name: "product announcements",
    url: PRODUCT_ANNOUNCEMENT_REMOTE_URL,
    expected: bundledAnnouncements,
  },
  {
    name: "LDOH directory",
    url: `${LDOH_ORIGIN}${LDOH_SITES_ENDPOINT}`,
    expected: { sites: [] },
  },
]) {
  test(`extension fixture serves ${name} offline and allows scenario overrides`, async ({
    context,
    page,
    extensionId,
  }) => {
    const worker = await getServiceWorker(context)
    await context.setOffline(true)
    await page.goto(`chrome-extension://${extensionId}/options.html`)
    const read = async (target: string) => {
      const response = await fetch(target)
      return { status: response.status, body: await response.json() }
    }
    for (const response of [
      await page.evaluate(read, url),
      await worker.evaluate(read, url),
    ]) {
      expect(response).toEqual({
        status: 200,
        body: expected,
      })
    }

    // A test-specific failure fixture must take precedence over the default.
    await context.route(url, (route) =>
      route.fulfill({ status: 503, json: { error: "scenario unavailable" } }),
    )
    for (const response of [
      await page.evaluate(read, url),
      await worker.evaluate(read, url),
    ]) {
      expect(response).toEqual({
        status: 503,
        body: { error: "scenario unavailable" },
      })
    }
  })
}
