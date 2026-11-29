import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { expect, test } from "./extensionTest"

test("Firefox permits fixture hosts and blocks other hosts after going online", async ({
  firefoxExtension,
}) => {
  expect(
    await firefoxExtension.driver.executeScript(`
      const { Utils } = ChromeUtils.importESModule('resource://services-settings/Utils.sys.mjs')
      return {
        skipRemoteSettings: Utils.shouldSkipRemoteActivity,
        inAutomation: Cu.isInAutomation,
        unsafeAutomationPreference: Services.prefs.getBoolPref(
          'security.turn_off_all_security_so_that_viruses_can_take_over_this_computer', false
        )
      }
    `),
  ).toEqual({
    skipRemoteSettings: true,
    inAutomation: false,
    unsafeAutomationPreference: false,
  })
  const requests = [0, 0]
  const servers = ["127.0.0.1", "127.0.0.2"].map((host, index) => {
    const server = createServer((_request, response) => {
      requests[index]! += 1
      response.writeHead(200, { "Content-Type": "text/plain" }).end("fixture")
    })
    return { host, server }
  })

  try {
    for (const { host, server } of servers) {
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject)
        server.listen(0, host, resolve)
      })
    }
    await firefoxExtension.driver.executeScript("Services.io.offline = false")
    const options = firefoxExtension.page("options.html")
    await options.openInTab()
    const fetchFixture = (index: number) => {
      const { host, server } = servers[index]!
      const url = `http://${host}:${(server.address() as AddressInfo).port}/fixture`
      return options.evaluateAsync(
        `fetch(${JSON.stringify(url)}).then(async response => ({status: response.status, body: await response.text()}), () => ({blocked: true}))`,
      )
    }

    expect(await fetchFixture(0)).toEqual({ status: 200, body: "fixture" })
    // This second server is local too: a missing guard never probes the internet.
    expect(await fetchFixture(1)).toEqual({ blocked: true })
    expect(requests).toEqual([1, 0])
  } finally {
    for (const { server } of servers) {
      server.closeAllConnections()
      if (server.listening)
        await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
})
