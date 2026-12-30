import { createHash, randomUUID } from "node:crypto"

import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import { normalizeMagpieBaseUrl } from "~/types/magpieConfig"
import { expect, test as extensionTest } from "~~/e2e/fixtures/extensionTest"
import {
  getAccountKeyResourceRow,
  openKeyManagementForAccount,
} from "~~/e2e/utils/accountLifecycle"
import {
  createStoredAccount,
  createStubApiToken,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
  stubNewApiSiteRoutes,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"
import { resolveMagpieManagedSiteConfig } from "~~/e2e/utils/realSite/managedSiteConfig"
import { captureVisualViews } from "~~/e2e/utils/visualCapture"
import {
  createMagpieNativeClient,
  createMagpieRunResources,
  type MagpieNativeClient,
  type MagpieTestConfig,
} from "~~/scripts/suites/magpie/native.mjs"

const { config: configured } = resolveMagpieManagedSiteConfig()
const config = configured && {
  ...configured,
  baseUrl: normalizeMagpieBaseUrl(configured.baseUrl),
}

type MagpieRun = {
  config: MagpieTestConfig
  native: MagpieNativeClient
  ids: Set<string>
}

const magpieTest = extensionTest.extend<{ magpieRun: MagpieRun }>({
  magpieRun: [
    async ({ context, playwright }, use) => {
      if (!config) throw new Error("Requires a Magpie test backend")
      const cleanupRequest = await playwright.request.newContext()
      const cleaner = await createMagpieNativeClient(cleanupRequest, config)
      const owned = await createMagpieRunResources(cleaner)
      const bodyRequest = await playwright.request.newContext()
      const native = await createMagpieNativeClient(bodyRequest, config)
      const result = { config, native, ids: owned.ids }
      await use(result).finally(async () => {
        const cleanupErrors: unknown[] = []
        for (const cleanup of [
          // Stop browser and native writes before verifying the inventory.
          () => context.close(),
          async () => {
            await bodyRequest.dispose()
          },
          async () => {
            await owned.cleanup()
          },
          () => cleanupRequest.dispose(),
        ]) {
          try {
            await cleanup()
          } catch (error) {
            cleanupErrors.push(error)
          }
        }
        if (cleanupErrors.length)
          throw new AggregateError(
            cleanupErrors,
            "Magpie linked cleanup test data cleanup failed",
          )
      })
    },
    { timeout: 180_000 },
  ],
})

magpieTest.skip(!config, "Requires a Magpie test backend")

// The source account is intercepted. Magpie mutations and readback use the test backend.
magpieTest.use({
  trace: "off",
  video: "off",
  screenshot: "off",
  isolatedProfile: true,
})

// Sequential timing pairs reuse the very same disposable IDs, keys and URL.
// Each case removes its own fixtures before the next one starts.
const timingId = randomUUID()

for (const scenario of [
  "unchecked",
  "single",
  "secondary",
  "primary",
  "unprefixed",
  "gemini",
  "keyless",
  "lost-delete",
  "lost-remove",
  "reject-delete",
  "reject-remove",
  "add-before",
  "add-between",
  "replace-before",
  "replace-between",
  "move-before",
  "move-between",
  "move-pool-before",
  "move-pool-between",
] as const) {
  magpieTest(
    `Magpie linked cleanup ${scenario}`,
    async ({
      context,
      extensionDir,
      extensionId,
      page,
      magpieRun: { config, native, ids },
    }) => {
      magpieTest.setTimeout(120_000)
      const cleanup = scenario !== "unchecked"
      const add = scenario.startsWith("add-")
      const replace = scenario.startsWith("replace-")
      const move = scenario.startsWith("move-")
      const reject = scenario.startsWith("reject-")
      const lost = scenario.startsWith("lost-")
      const race = add || replace || move
      const runId = race ? timingId : randomUUID()
      const changeAt = scenario.endsWith("-before") ? 1 : 2
      const pooled =
        [
          "unchecked",
          "secondary",
          "primary",
          "reject-remove",
          "lost-remove",
        ].includes(scenario) || scenario.startsWith("move-pool-")
      const key = `sk-aah-a-${runId}`
      const retainedKey = `sk-aah-b-${runId}`
      const peerKey = `sk-aah-c-${runId}`
      const origin = `https://${scenario === "keyless" ? "localhost-" : ""}${runId}.example.invalid`
      const tokenName = "Disposable source key"
      const target = `aah-target-${runId}`
      const peer = `aah-peer-${runId}`
      const fields = {
        name: target,
        ...(scenario === "gemini"
          ? { gemini: `${origin}/v1beta` }
          : { chat: `${origin}/v1` }),
        models: [],
      }
      const keyless = `aah-empty-${runId}`
      const events: string[] = []
      const failedRequests: string[] = []
      context.on("requestfailed", (request) => {
        failedRequests.push(
          `${request.method()} ${new URL(request.url()).origin}${new URL(request.url()).pathname} ${request.failure()?.errorText ?? "failed"}`,
        )
      })
      ids.add(target)
      ids.add(peer)
      const primary = scenario === "primary" || !pooled
      await native.save({
        ...fields,
        id: target,
        new: true,
        key: primary ? key : retainedKey,
      })
      if (pooled) {
        await native.keyAction("add", {
          id: target,
          key: primary ? retainedKey : key,
          name: primary ? "Retain" : "Remove",
        })
      }
      // Creation disambiguates duplicate names. Editing allows identical names.
      await native.save({
        ...fields,
        id: peer,
        new: true,
        name: peer,
        key: peerKey,
      })
      await native.save({ ...fields, id: peer })
      if (scenario === "keyless") {
        ids.add(keyless)
        await native.save({
          ...fields,
          id: keyless,
          name: keyless,
          new: true,
        })
      }
      const initial = await native.inventory()
      const before = initial.find((item) => item.id === target)
      const peerBefore = initial.find((item) => item.id === peer)
      expect(before?.keyList).toHaveLength(pooled ? 2 : 1)
      expect(peerBefore?.name).toBe(before?.name)
      expect(peerBefore?.chat).toBe(before?.chat)
      if (scenario === "gemini") expect(peerBefore?.gemini).toBe(before?.gemini)
      if (scenario === "keyless")
        expect(initial.find((p) => p.id === keyless)?.key).toMatchObject({
          set: false,
        })

      await page.emulateMedia({ reducedMotion: "reduce" })
      await forceExtensionLanguage(page, "en")
      await stubLlmMetadataIndex(context)
      const worker = await getServiceWorker(context)
      await seedStoredAccounts(worker, [
        createStoredAccount({ site_url: origin }),
      ])
      await seedUserPreferences(worker, {
        managedSiteType: SITE_TYPES.MAGPIE,
        magpie: config,
        openChangelogOnUpdate: false,
        autoCheckin: { globalEnabled: false },
        managedSiteModelSync: { enabled: false },
      })
      await stubNewApiSiteRoutes(context, {
        baseUrl: origin,
        initialTokens: [
          createStubApiToken({
            name: tokenName,
            key: scenario === "unprefixed" ? key.slice(3) : key,
          }),
        ],
      })
      await openKeyManagementForAccount({
        page,
        extensionId,
        accountId: "e2e-account-1",
      })
      const row = getAccountKeyResourceRow(page, tokenName)
      await expect(row).toBeVisible()
      await row.getByRole("button", { name: "Delete Key", exact: true }).click()
      const checkbox = page.getByRole("checkbox", {
        name: "Also clean up matching channels on the current managed site",
      })
      await expect(checkbox).toBeChecked()
      if (!cleanup) await checkbox.uncheck()
      await captureVisualViews({
        page,
        extensionDir,
        ready: checkbox,
        captureTarget: page.getByRole("dialog"),
        id: `magpie-${scenario}-confirm`,
      })
      const apiUrl = new URL(config.baseUrl)
      const apiPrefix = apiUrl.pathname.replace(/\/+$/, "")
      context.on("request", (request) => {
        const url = new URL(request.url())
        if (url.origin === origin && request.method() === "DELETE")
          events.push("delete-source")
        if (
          url.origin === apiUrl.origin &&
          url.pathname.startsWith(apiPrefix + "/api/")
        )
          events.push(url.pathname.slice(apiPrefix.length))
      })
      let reads = 0
      const api = config.baseUrl
      if (race) {
        await context.route(api + "/api/providers", async (route) => {
          if (!events.includes("delete-source")) return route.continue()
          reads++
          if (reads === changeAt) {
            if (add)
              await native.keyAction("add", {
                id: target,
                key: retainedKey,
                name: "Retain",
              })
            else if (replace)
              await native.save({ ...fields, id: target, key: retainedKey })
            else
              await native.save({
                ...fields,
                id: target,
                chat: "https://moved.example.invalid/v1",
              })
            events.push("changed-before-read-" + reads)
          }
          events.push("forward-read-" + reads)
          await route.continue()
        })
      }
      const writeUrl =
        api + (pooled ? "/api/keys/remove" : "/api/provider/delete")
      if (lost) {
        // Wait for the real server to accept the browser request, then drop
        // only the response so that the extension must reconcile by reading.
        const session = await context.newCDPSession(page)
        await session.send("Fetch.enable", {
          patterns: [{ urlPattern: writeUrl, requestStage: "Response" }],
        })
        session.on(
          "Fetch.requestPaused",
          async ({ requestId, responseStatusCode }) => {
            events.push(
              responseStatusCode === 200
                ? "response-lost"
                : "unexpected-status-" + responseStatusCode,
            )
            await session.send("Fetch.failRequest", {
              requestId,
              errorReason: "Failed",
            })
          },
        )
      }
      if (reject) {
        await context.route(
          writeUrl,
          async (route) => {
            events.push("rejected")
            await route.fulfill({ status: 403, body: "rejected" })
          },
          { times: 1 },
        )
      }
      await page
        .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton)
        .click()
      const empty = page.getByText("No key data yet", { exact: true })
      const failure = page.getByText(
        "Could not delete this key. Refresh and try again.",
        { exact: true },
      )
      await expect(empty.or(failure).first()).toBeVisible({ timeout: 60_000 })
      const failed = await failure.isVisible()
      await captureVisualViews({
        page,
        extensionDir,
        ready: failed ? failure : empty,
        id: `magpie-${scenario}-outcome`,
      })
      const after = await native.inventory()
      let saved = after.find((item) => item.id === target)
      const pending = await getPlasmoStorageJsonValue<unknown[]>(
        worker,
        LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
      )
      const peerAfter = after.find((item) => item.id === peer)
      console.log(
        JSON.stringify({
          scenario,
          ...(race
            ? {
                timingId: createHash("sha256")
                  .update(runId)
                  .digest("hex")
                  .slice(0, 10),
              }
            : {}),
          events,
          failedRequests,
          failed,
          before: before?.keyList?.length,
          after: saved?.keyList?.length ?? "absent",
          peerPreserved:
            JSON.stringify(peerBefore) === JSON.stringify(peerAfter),
          pending: pending?.length ?? 0,
          retained: saved ? (await native.key(target)) === retainedKey : false,
          moved: saved?.chat === "https://moved.example.invalid/v1",
          keylessUnchanged:
            scenario === "keyless"
              ? JSON.stringify(initial.find((p) => p.id === keyless)) ===
                JSON.stringify(after.find((p) => p.id === keyless))
              : undefined,
        }),
      )
      expect(failed).toBe(false)
      expect(events.filter((event) => event === "delete-source")).toHaveLength(
        1,
      )
      if (race) {
        const order = events.filter((e) => e.includes("-read-"))
        expect(order.slice(0, changeAt + 1)).toEqual(
          changeAt === 1
            ? ["changed-before-read-1", "forward-read-1"]
            : ["forward-read-1", "changed-before-read-2", "forward-read-2"],
        )
        if (move || replace) {
          expect(events).not.toContain("/api/provider/delete")
          expect(events).not.toContain("/api/keys/remove")
        }
      }
      if (lost || reject) {
        const response = events.indexOf(lost ? "response-lost" : "rejected")
        expect(response).toBeGreaterThan(0)
        expect(events.slice(response + 1)).toContain("/api/providers")
        expect(
          events.filter(
            (e) => e === "/api/keys/remove" || e === "/api/provider/delete",
          ),
        ).toHaveLength(1)
      }
      if (scenario === "keyless")
        expect(after.find((p) => p.id === keyless)).toEqual(
          initial.find((p) => p.id === keyless),
        )
      if (reject || move) {
        expect(saved?.keyList).toEqual(before?.keyList)
        if (move) expect(saved?.chat).toBe("https://moved.example.invalid/v1")
        expect(pending).toHaveLength(1)
        expect(pending).toMatchObject([
          { sourceDeleted: true, targets: [{ ref: { resourceId: target } }] },
        ])
        const retry = page.getByRole("button", {
          name: "Retry cleanup",
          exact: true,
        })
        await expect(retry).toBeVisible()
        await page.reload()
        await expect(retry).toBeVisible()
        await captureVisualViews({
          page,
          extensionDir,
          ready: retry,
          id: `magpie-${scenario}-pending`,
        })
        if (move) await native.save({ ...fields, id: target })
        events.push("retry")
        await retry.click()
        await expect
          .poll(
            async () =>
              (
                await getPlasmoStorageJsonValue<unknown[]>(
                  worker,
                  LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
                )
              )?.length,
            { timeout: 30000 },
          )
          .toBe(0)
        const finalInventory = await native.inventory()
        saved = finalInventory.find((item) => item.id === target)
        expect(finalInventory.find((item) => item.id === peer)).toEqual(
          peerBefore,
        )
        expect(events.filter((e) => e === "delete-source")).toHaveLength(1)
        console.log(
          JSON.stringify({
            scenario,
            events,
            retried: true,
            after: saved?.keyList?.length ?? "absent",
            pending: 0,
          }),
        )
      } else expect(pending ?? []).toHaveLength(0)
      await expect(row).toHaveCount(0)
      await page.reload()
      await waitForExtensionRoot(page)
      await expect(empty).toBeVisible()
      await expect(row).toHaveCount(0)
      expect(peerAfter).toEqual(peerBefore)
      expect((await native.key(peer)) === peerKey).toBe(true)
      if (!cleanup) expect(saved).toEqual(before)
      else if (add || replace) {
        expect(saved?.keyList).toHaveLength(1)
        expect((await native.key(target)) === retainedKey).toBe(true)
      } else if (!pooled) expect(saved).toBeUndefined()
      else {
        const keep = before?.keyList?.find((entry) => entry.active !== primary)
        expect(saved?.keyList).toEqual([{ ...keep, active: true }])
        expect((await native.key(target)) === retainedKey).toBe(true)
      }
      await expect(
        page.getByRole("button", { name: "Retry cleanup", exact: true }),
      ).toHaveCount(0)
    },
  )
}
