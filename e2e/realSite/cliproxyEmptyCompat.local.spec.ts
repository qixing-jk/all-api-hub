import { spawn } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { unlink, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import path from "node:path"
import type { Route } from "@playwright/test"

import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { SITE_TYPES } from "~/constants/siteType"
import { KEY_MANAGEMENT_TEST_IDS } from "~/features/KeyManagement/testIds"
import type { CliProxyApiProvider } from "~/services/apiService/cliProxyApi"
import { LINKED_CHANNEL_CLEANUP_STORAGE_KEY } from "~/services/core/storageKeys"
import type { LinkedChannelCleanupTask } from "~/services/managedSites/linkedChannelCleanup"
import { test as base, expect } from "~~/e2e/fixtures/extensionTest"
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
  getPlasmoStorageRawValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const binary = process.env.AAH_E2E_LOCAL_CLIPROXY_BIN
const sourceKey = "sk-existing-token"
const baseUrl = "https://example.com/v1"
const sourceName = "CLIProxyAPI empty compatibility test"

// Collection PUT replaces every provider. Never connect to a configured site.
const test = base.extend<{ local: { origin: string; adminToken: string } }>({
  local: async ({ request }, run, info) => {
    const server = createServer().listen(0, "127.0.0.1")
    await once(server, "listening")
    const address = server.address()
    server.close()
    if (!address || typeof address === "string")
      throw new Error("Missing local port")
    const origin = `http://127.0.0.1:${address.port}`
    const adminToken = randomUUID()
    const config = info.outputPath("config.yaml")
    await writeFile(
      config,
      `config-version: 8
server:
  host: 127.0.0.1
  port: ${address.port}
  kv-store:
    disabled: true
management:
  allow-remote: false
  disable-control-panel: true
  secret-key: ${adminToken}
oauth:
  auth-dir: ${JSON.stringify(info.outputPath("auth"))}
`,
    )
    const child = spawn(path.resolve(binary!), ["-config", config], {
      windowsHide: true,
      cwd: info.outputDir,
      stdio: "ignore",
      env: {
        SystemRoot: process.env.SystemRoot,
        HOME: info.outputDir,
        USERPROFILE: info.outputDir,
      },
    })
    try {
      await once(child, "spawn")
      await expect
        .poll(async () => {
          const result = await request
            .get(origin + "/v0/management/openai-compatibility", {
              headers: { Authorization: "Bearer " + adminToken },
              maxRedirects: 0,
              timeout: 1000,
            })
            .catch(() => null)
          return result?.status()
        })
        .toBe(200)
      expect(child.exitCode).toBeNull()
      await run({ origin, adminToken })
    } finally {
      if (child.pid && child.exitCode === null && child.signalCode === null) {
        const closed = once(child, "exit")
        child.kill()
        await closed
      }
      await unlink(config)
      console.log("Disposed local CLIProxyAPI", child.pid, origin)
    }
  },
})

test.skip(
  !binary,
  "Set AAH_E2E_LOCAL_CLIPROXY_BIN to run a disposable CLIProxyAPI",
)
test.use({
  isolatedProfile: true,
  screenshot: "off",
  trace: "off",
  video: "off",
})

const compatibility = "openai-compatibility"
const key = { "api-key": sourceKey }
const empty = { "api-key": "", weight: 7 }
const keep = { "api-key": "sk-other", weight: 3 }
const provider = (
  entries: CliProxyApiProvider["api-key-entries"],
  name = "Target",
) => ({
  name,
  "base-url": baseUrl,
  models: [{ name: "model-a" }],
  "api-key-entries": entries,
})
const noKeys = provider([], "No key")
const sameNameEmpty = provider([])
const sameNameKeyed = provider([key])
const sameNameBlank = provider([empty])
const movedTarget = provider([key, empty], "Moved")
const gemini = { "base-url": baseUrl, prefix: "same", "api-key": "" }
const target = { ...gemini, ...key, prefix: "target" }
const first = { ...gemini, headers: { "Header-A": "1" } }
const second = { ...gemini, headers: { "Header-B": "2" } }
const different = { ...second, prefix: "different" }
const collision = [first, second, target]
const ambiguous = [{ ...first, ...key }, { ...second, ...key }, target]
const scenarios: {
  title: string
  before: CliProxyApiProvider[]
  after: CliProxyApiProvider[]
  kind?: string
  write: string | null
  replacement?: CliProxyApiProvider[]
  moveTo?: string
  missing?: "first" | "retry" | "always"
  sibling?: "before" | "after"
  failureStatus?: number
  retry?: boolean
  insertOnRead?: { read: number; row: CliProxyApiProvider }
  failRead?: boolean
  blocked?: boolean
}[] = [
  {
    title: "raw target moved to Codex after Compatibility PATCH",
    before: [provider([key, keep])],
    write: "PATCH",
    replacement: [provider([keep])],
    moveTo: "codex-api-key",
    after: [provider([keep])],
  },
  ...(["first", "retry"] as const).map((missing) => ({
    title: "Vertex 404 on " + missing + " verification after move",
    missing,
    before: [provider([key, keep])],
    write: "PATCH",
    replacement: [provider([keep])],
    moveTo: "vertex-api-key",
    after: [provider([keep])],
  })),
  ...["vertex-api-key", "xai-api-key", "interactions-api-key"].flatMap(
    (moveTo) =>
      (["after", "before"] as const).map((sibling) => ({
        title:
          moveTo +
          " newly readable with sibling released " +
          sibling +
          " reload",
        sibling,
        missing: "retry" as const,
        before: [provider([key, keep])],
        write: "PATCH",
        replacement: [provider([keep])],
        moveTo,
        after: [provider([keep])],
      })),
  ),
  ...["vertex-api-key", "xai-api-key", "interactions-api-key"].map(
    (moveTo) => ({
      title: moveTo + " 404 on old deployment",
      missing: "always" as const,
      moveTo,
      before: [provider([key, keep])],
      write: "PATCH",
      after: [provider([keep])],
    }),
  ),
  ...(
    [
      ["vertex-api-key", 503],
      ["codex-api-key", 404],
    ] as const
  ).map(([moveTo, failureStatus]) => ({
    title: moveTo + " readback failure " + failureStatus,
    failureStatus,
    missing: "first" as const,
    before: [provider([key, keep])],
    write: "PATCH",
    replacement: [provider([keep])],
    moveTo,
    after: [provider([keep])],
  })),
  {
    title: "Codex raw key under a new locator",
    kind: "codex-api-key",
    before: [target],
    write: "DELETE",
    replacement: [{ ...target, "api-key": "existing-token" }],
    after: [],
  },
  {
    title: "missing retained provider after PATCH",
    before: [provider([key, keep])],
    write: "PATCH",
    replacement: [],
    after: [provider([keep])],
  },
  ...[true, false].map((aliasFirst) => ({
    title:
      "missing retained blank after PATCH " +
      (aliasFirst ? "alias first" : "target first"),
    before: aliasFirst
      ? [sameNameBlank, provider([key, empty])]
      : [provider([key, empty]), sameNameBlank],
    write: "PATCH",
    replacement: aliasFirst
      ? [sameNameBlank, sameNameEmpty]
      : [sameNameEmpty, sameNameBlank],
    after: [sameNameBlank, sameNameBlank],
  })),
  ...[true, false].flatMap((aliasFirst) => {
    const order = aliasFirst ? "alias first" : "target first"
    const blank = provider([empty], "No key")
    const mixed = provider([key, empty])
    return [
      {
        title: "distinct blank " + order,
        before: aliasFirst ? [blank, sameNameKeyed] : [sameNameKeyed, blank],
        after: [blank],
        write: "DELETE",
      },
      {
        title: "duplicate empty " + order,
        before: aliasFirst
          ? [noKeys, noKeys, sameNameKeyed]
          : [sameNameKeyed, noKeys, noKeys],
        after: [noKeys, noKeys],
        write: "DELETE",
      },
      ...[false, true].map((unavailable) => ({
        title: "mixed PATCH " + (unavailable ? "503 " : "") + order,
        before: aliasFirst ? [sameNameEmpty, mixed] : [mixed, sameNameEmpty],
        after: aliasFirst
          ? [sameNameEmpty, sameNameBlank]
          : [sameNameBlank, sameNameEmpty],
        write: "PATCH",
        ...(unavailable ? { failRead: false } : {}),
      })),
    ]
  }),
  ...[false, true].map((failRead) => ({
    title: "applied PATCH 503 " + (failRead ? "retry" : "readback"),
    before: [provider([key, empty])],
    after: [sameNameBlank],
    write: "PATCH",
    failRead,
  })),
  ...[compatibility, "codex-api-key"].flatMap((kind) =>
    [false, true].map((masked) => {
      const credential = masked ? { "api-key": "sk-****" } : key
      const row =
        kind === compatibility
          ? provider([credential])
          : { ...target, ...credential }
      return {
        title:
          kind +
          " DELETE readback " +
          (masked
            ? "masked"
            : kind === compatibility
              ? "disabled"
              : "retained"),
        kind,
        before: [kind === compatibility ? sameNameKeyed : target],
        after: [],
        write: "DELETE",
        // Codex PUT drops disabled. Its HTTP contract test covers that variant.
        replacement: [
          masked || kind !== compatibility ? row : { ...row, disabled: true },
        ],
      }
    }),
  ),
  ...[true, false].map((emptyFirst) => ({
    title:
      "shared compatibility locator " +
      (emptyFirst ? "empty first" : "keyed first"),
    before: emptyFirst
      ? [sameNameEmpty, sameNameKeyed]
      : [sameNameKeyed, sameNameEmpty],
    after: [sameNameEmpty],
    write: "DELETE",
  })),
  ...[true, false].map((aliasFirst) => ({
    title:
      "old empty alias with keyed row moved to a new locator " +
      (aliasFirst ? "alias first" : "keyed first"),
    before: aliasFirst
      ? [sameNameEmpty, provider([key, empty])]
      : [provider([key, empty]), sameNameEmpty],
    after: aliasFirst
      ? [sameNameEmpty, sameNameBlank]
      : [sameNameBlank, sameNameEmpty],
    replacement: aliasFirst
      ? [sameNameEmpty, movedTarget]
      : [movedTarget, sameNameEmpty],
    write: "PATCH",
  })),
  ...[true, false].map((blankFirst) => ({
    title:
      "shared compatibility locator empty credential " +
      (blankFirst ? "first" : "keyed first"),
    before: blankFirst
      ? [sameNameBlank, sameNameKeyed]
      : [sameNameKeyed, sameNameBlank],
    after: [sameNameBlank],
    write: "DELETE",
  })),
  ...[
    {
      title: "shared anonymous locator",
      before: collision,
      after: [first, second],
      write: "DELETE",
    },
    {
      title: "shared anonymous locator unchecked",
      before: collision,
      after: collision,
      write: null,
    },
    {
      title: "distinct anonymous prefixes",
      before: [first, different, target],
      after: [first, different],
      write: "DELETE",
    },
    {
      title: "single anonymous locator",
      before: [first, target],
      after: [first],
      write: "DELETE",
    },
    {
      title: "ambiguous keyed locator",
      before: ambiguous,
      after: ambiguous,
      write: null,
      blocked: true,
    },
  ].map((scenario) => ({ ...scenario, kind: "gemini-api-key" })),
  {
    title: "empty list",
    before: [provider([key]), noKeys],
    after: [noKeys],
    write: "DELETE",
  },
  ...["codex-api-key", "gemini-api-key"].map((kind) => {
    const anonymous = {
      "base-url": baseUrl,
      prefix: "anonymous",
      "api-key": "",
    }
    return {
      title: kind,
      kind,
      write: "DELETE",
      before: [{ ...anonymous, ...key, prefix: "target" }, anonymous],
      after: [anonymous],
    }
  }),
  {
    title: "empty before and after target",
    write: "PATCH",
    before: [provider([empty, key, keep, { ...empty, weight: 9 }])],
    after: [provider([empty, keep, { ...empty, weight: 9 }])],
  },
  ...[false, true].flatMap((retry) =>
    [true, false].flatMap((emptyFirst) => {
      const order =
        (emptyFirst ? " blank first" : " target first") +
        (retry ? " during retry" : "")
      const mixed = (credential: typeof key) =>
        provider(emptyFirst ? [empty, credential] : [credential, empty])
      return [
        ...[1, 2].map((read) => ({
          title: "empty added on read " + read + order,
          retry,
          write: "PATCH",
          insertOnRead: { read, row: mixed(key) },
          before: [sameNameKeyed],
          after: [sameNameBlank],
        })),
        ...[false, true].map((masked) => ({
          title: "read 3 restores " + (masked ? "masked" : "target") + order,
          retry,
          write: "DELETE",
          before: [sameNameKeyed],
          replacement: [mixed(masked ? { "api-key": "sk-****" } : key)],
          after: [],
        })),
      ]
    }),
  ),
]

for (const scenario of scenarios) {
  test(
    "linked cleanup preserves " + scenario.title,
    async (
      { page, context, extensionId, local: { origin, adminToken } },
      info,
    ) => {
      const kind = scenario.kind ?? compatibility
      const endpoint = origin + "/v0/management/" + kind
      test.setTimeout(120_000)
      await page.emulateMedia({ reducedMotion: "reduce" })
      await forceExtensionLanguage(page, "zh-CN")
      await stubLlmMetadataIndex(context)
      const worker = await getServiceWorker(context)
      await seedStoredAccounts(worker, [createStoredAccount()])
      await seedUserPreferences(worker, {
        managedSiteType: SITE_TYPES.CLI_PROXY_API,
        cliProxyApi: { baseUrl: origin, adminToken },
      })
      await stubNewApiSiteRoutes(context, {
        initialTokens: [
          {
            id: 1,
            user_id: 1,
            key: "existing-token",
            name: sourceName,
            status: 1,
            created_time: 0,
            accessed_time: 0,
            expired_time: -1,
            remain_quota: -1,
            unlimited_quota: true,
            used_quota: 0,
            model_limits_enabled: false,
            model_limits: "",
            allow_ips: "",
            group: "default",
          },
        ],
      })

      const headers = { Authorization: "Bearer " + adminToken }
      const events: string[] = []
      const family = scenario.moveTo ?? "vertex-api-key"
      const destination = origin + "/v0/management/" + family
      const checkDestination = async (present: boolean) => {
        const res = await context.request.get(destination, {
          headers,
          maxRedirects: 0,
        })
        expect(res.status()).toBe(200)
        const rows = (await res.json())[family] ?? []
        expect(rows).toHaveLength(present ? 1 : 0)
        if (present)
          expect(rows[0]).toMatchObject({
            "base-url": baseUrl,
            "api-key": "existing-token",
          })
        events.push(family + " target present=" + present)
      }
      const setDestination = async (present: boolean) => {
        const res = await context.request.put(destination, {
          headers,
          data: present ? [{ ...target, "api-key": "existing-token" }] : [],
          maxRedirects: 0,
        })
        expect(res.status()).toBe(200)
        await checkDestination(present)
      }
      const writes: string[] = []
      const locks: (boolean | undefined)[] = []
      let prepareRetry = "retry" in scenario && scenario.retry
      let deletes = 0
      let reads = 0
      const label = (rows: CliProxyApiProvider[]) =>
        rows.map((row) => ({
          name: row.name ?? row.prefix,
          base: row["base-url"],
          headers: row.headers,
          disabled: Boolean(row.disabled),
          entries: (kind === compatibility
            ? (row["api-key-entries"] ?? [])
            : [row]
          ).map((e) => ({
            key:
              e["api-key"] === sourceKey
                ? "target"
                : e["api-key"] === "existing-token"
                  ? "raw target"
                  : e["api-key"] === keep["api-key"]
                    ? "other"
                    : (e["api-key"] ?? "") === ""
                      ? "empty"
                      : e["api-key"] === "sk-****"
                        ? "masked"
                        : "unknown",
            weight: e.weight,
          })),
        }))
      const read = async () => {
        const res = await context.request.get(endpoint, {
          headers,
          maxRedirects: 0,
        })
        expect(res.status()).toBe(200)
        return label((await res.json())[kind] ?? [])
      }
      const put = async (data: CliProxyApiProvider[]) => {
        const res = await context.request.put(endpoint, {
          headers,
          data,
          maxRedirects: 0,
        })
        expect(res.status()).toBe(200)
        expect(await read()).toEqual(label(data))
        events.push("fixture PUT and GET 200")
      }
      expect(await read()).toEqual([])
      await put(scenario.before)
      const before = await read()
      let recording = false
      let phase: "first" | "retry" | "recovered" = "first"
      const verification: number[] = []
      let held: Route | undefined
      let destinationFinished = false
      if (scenario.sibling) {
        await context.route(
          origin + "/v0/management/codex-api-key**",
          (route) => {
            if (!writes.length || phase !== "first") return route.continue()
            expect(route.request().method()).toBe("GET")
            events.push("Codex held")
            held = route
          },
        )
        page.on("requestfinished", (request) => {
          if (
            writes.length &&
            phase === "first" &&
            request.url().startsWith(destination)
          ) {
            destinationFinished = true
            events.push(family + " response finished")
          }
        })
      }
      if (scenario.missing) {
        await context.route(destination + "**", async (route) => {
          expect(route.request().method()).toBe("GET")
          const unavailable =
            scenario.missing === "always" ||
            (scenario.sibling && !writes.length) ||
            (writes.length > 0 && phase === scenario.missing)
          const response = unavailable
            ? undefined
            : await route.fetch({ maxRedirects: 0 })
          const status = response?.status() ?? scenario.failureStatus ?? 404
          events.push(family + " GET " + status + " " + phase)
          if (recording && writes.length) verification.push(status)
          await route.fulfill(response ? { response } : { status })
        })
      }
      context.on("request", (request) => {
        if (
          request.url().startsWith("https://example.com/api/token/") &&
          request.method() === "DELETE"
        ) {
          deletes++
          events.push("source DELETE")
        }
      })
      await context.route(endpoint + "**", async (route) => {
        if (!recording) return route.continue()
        const method = route.request().method()
        if (method === "GET" && deletes && prepareRetry) {
          await put([provider([{ "api-key": "sk-****" }])])
        } else if (method === "GET" && deletes) {
          reads++
          const locked = await page.evaluate(async () =>
            (await navigator.locks.query()).held?.some((lock) =>
              lock.name?.startsWith("cliproxy:"),
            ),
          )
          events.push("read " + reads + " locked=" + locked)
          locks.push(locked)
          if (scenario.insertOnRead && reads === scenario.insertOnRead.read)
            await put([scenario.insertOnRead.row])
        }
        const res = await route.fetch({ maxRedirects: 0 })
        if (method !== "GET") writes.push(method)
        events.push(
          method +
            " " +
            res.status() +
            (method === "GET"
              ? " " + JSON.stringify(label((await res.json())[kind] ?? []))
              : ""),
        )
        if (
          scenario.replacement &&
          method === scenario.write &&
          writes.length === 1
        )
          if (scenario.moveTo) await setDestination(true)
          else await put(scenario.replacement)
        if (
          "failRead" in scenario &&
          (method === "PATCH" ||
            (scenario.failRead && method === "GET" && reads === 3))
        ) {
          events.push(method + " response replaced with 503")
          return route.fulfill({ status: 503 })
        }
        await route.fulfill({ response: res })
      })
      await page.goto(
        "chrome-extension://" +
          extensionId +
          "/" +
          OPTIONS_PAGE_PATH +
          "#keys?accountId=e2e-account-1",
      )
      await waitForExtensionRoot(page)
      const heading = page.getByRole("heading", {
        name: sourceName,
        exact: true,
      })
      await expect(heading).toBeVisible()
      await expect(
        page.getByTestId(KEY_MANAGEMENT_TEST_IDS.managedSiteStatusBadge),
      ).toContainText("已添加")
      await page.getByRole("button", { name: "删除密钥", exact: true }).click()
      const checkbox = page.getByRole("checkbox", {
        name: "同时清理当前管理站点中的关联渠道",
      })
      await expect(checkbox).toBeChecked()
      const blocked = "blocked" in scenario && scenario.blocked
      if (!scenario.write && !blocked) await checkbox.uncheck()
      events.push("checked=" + (await checkbox.isChecked()))
      recording = true
      await page
        .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton)
        .click()

      const deleted = page.getByText("暂无密钥数据", { exact: true })
      const error = page.getByText("无法删除此密钥。请刷新后再试。", {
        exact: true,
      })
      const retry = page.getByRole("button", { name: "重试清理", exact: true })
      const reload = async () => {
        await page.reload()
        await waitForExtensionRoot(page)
        if (deletes) {
          await expect(deleted).toBeVisible()
          await expect(heading).toHaveCount(0)
        } else await expect(heading).toBeVisible()
      }
      const readTasks = async () => {
        const raw = await getPlasmoStorageRawValue<string>(
          worker,
          LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
        )
        return (raw ? JSON.parse(raw) : []) as LinkedChannelCleanupTask[]
      }
      const tasks = async () => {
        return (await readTasks()).map((task) => [
          task.sourceDeleted,
          task.targets.length,
          !!task.alternateKeyHash,
        ])
      }
      const waitForCleanup = () =>
        expect
          .poll(() =>
            page.evaluate(async () =>
              (await navigator.locks.query()).held?.some((lock) =>
                lock.name?.startsWith("linked-channel-cleanup:"),
              ),
            ),
          )
          .toBe(false)
      if (scenario.sibling) {
        await expect
          .poll(() => Boolean(held && destinationFinished), { timeout: 15000 })
          .toBe(true)
        // Still exercise reload and retry if the checkpoint is missing on a broken build.
        const remembered = async () =>
          (await readTasks())[0]?.readableCollections?.includes(family) ?? false
        await expect.soft.poll(remembered, { timeout: 2500 }).toBe(true)
        events.push("remembered while held=" + (await remembered()))
        await page.screenshot({
          path: info.outputPath("held.png"),
          animations: "disabled",
        })
        if (scenario.sibling === "before") {
          await held!.continue()
          events.push("Codex released")
          await waitForCleanup()
        }
        events.push("reload")
        await reload()
        if (scenario.sibling === "after") {
          await held!.continue()
          events.push("Codex released")
        }
        events.push("remembered after reload=" + (await remembered()))
        expect.soft(await remembered()).toBe(true)
      }
      await expect(deleted.or(error)).toBeVisible({ timeout: 30000 })
      const rejected = await error.isVisible()
      if (rejected)
        await page.screenshot({
          path: info.outputPath("blocked.png"),
          animations: "disabled",
        })
      events.push(rejected ? "deletion rejected" : "source row removed")
      if (prepareRetry) {
        await reload()
        await expect(retry).toBeVisible()
        expect(await tasks()).toEqual([[true, 1, true]])
        await put(scenario.before)
        prepareRetry = false
        events.push("retry after reload")
        await retry.click()
        await expect.poll(() => reads).toBeGreaterThan(0)
        await waitForCleanup()
      }
      const lostRead = "failRead" in scenario && scenario.failRead
      const replacement = scenario.replacement
      const replaced = replacement !== undefined
      if (lostRead || replaced) {
        if (!scenario.sibling) await reload()
        const saved = await tasks()
        if (scenario.moveTo) await checkDestination(true)
        events.push("before recovery " + JSON.stringify(saved))
        console.log(
          "RECOVERY",
          scenario.title,
          JSON.stringify({
            events,
            deletes,
            writes,
            saved,
            retry: await retry.isVisible(),
            rows: await read(),
          }),
        )
        await page.screenshot({
          path: info.outputPath("pending.png"),
          animations: "disabled",
        })
        expect(saved).toEqual([[true, 1, true]])
        await expect(retry).toBeVisible()
        expect(await read()).toEqual(label(replacement ?? scenario.after))
        if (scenario.missing) {
          phase = "retry"
          events.push("retry while moved target remains")
          await retry.click()
          await expect.poll(() => verification.length).toBeGreaterThanOrEqual(2)
          await waitForCleanup()
          phase = "recovered"
          await reload()
          await checkDestination(true)
          events.push("after retry " + JSON.stringify(await tasks()))
          events.push("retry visible=" + (await retry.isVisible()))
          console.log("RECHECK", scenario.title, JSON.stringify(events))
          await page.screenshot({
            path: info.outputPath("retried.png"),
            animations: "disabled",
          })
          expect(await tasks()).toEqual(saved)
          await expect(retry).toBeVisible()
        }
        if (scenario.moveTo) await setDestination(false)
        if (replaced && !scenario.missing) await put(scenario.before)
        events.push("retry after reload")
        await retry.click()
        await expect.poll(tasks).toEqual([])
      }
      recording = false
      await reload()
      const pending = await tasks()
      const after = await read()
      if (scenario.moveTo) await checkDestination(false)
      if (pending.length) await expect(retry).toBeVisible()
      await page.screenshot({
        path: info.outputPath("reload.png"),
        animations: "disabled",
      })
      console.log(
        "OBS " +
          JSON.stringify({
            title: scenario.title,
            before,
            after,
            events,
            deletes,
            writes,
            pending,
            retry: await retry.isVisible(),
            rejected,
            sourcePresentAfterReload: await heading.isVisible(),
          }),
      )
      expect(rejected).toBe(Boolean(blocked))
      expect(deletes).toBe(blocked ? 0 : 1)
      expect(writes).toEqual(
        replaced && !scenario.missing
          ? [scenario.write, scenario.write]
          : scenario.write
            ? [scenario.write]
            : [],
      )
      const initialLocks = scenario.write
        ? [false, true, !("failRead" in scenario)]
        : []
      if (scenario.write && !("failRead" in scenario)) initialLocks.push(false)
      if (lostRead) initialLocks.push(false)
      if (scenario.failRead) initialLocks.push(false)
      if (scenario.missing === "always") expect(verification).toEqual([404])
      else if (scenario.missing) {
        expect(verification).toEqual(
          scenario.missing === "first"
            ? [scenario.failureStatus ?? 404, 200, 200]
            : [200, 404, 200],
        )
        initialLocks.push(false, false, false, false)
      } else if (replaced) initialLocks.push(false, true, true, false)
      expect(locks).toEqual(initialLocks)
      expect(after).toEqual(label(scenario.after))
      expect(pending).toEqual([])
      await expect(retry).toHaveCount(0)
    },
  )
}

for (const status of [400, 503]) {
  test(`linked cleanup retries after ${status} and another source deletion`, async ({
    page,
    context,
    extensionId,
    local: { origin, adminToken },
  }, info) => {
    const secondKey = "sk-second-token"
    const endpoint = origin + "/v0/management/" + compatibility
    const headers = { Authorization: "Bearer " + adminToken }
    const original = [provider([key, { "api-key": secondKey }])]
    test.setTimeout(120_000)
    await page.emulateMedia({ reducedMotion: "reduce" })
    await forceExtensionLanguage(page, "zh-CN")
    await stubLlmMetadataIndex(context)
    const worker = await getServiceWorker(context)
    await seedStoredAccounts(worker, [createStoredAccount()])
    await seedUserPreferences(worker, {
      managedSiteType: SITE_TYPES.CLI_PROXY_API,
      cliProxyApi: { baseUrl: origin, adminToken },
    })
    await stubNewApiSiteRoutes(context, {
      initialTokens: [
        createStubApiToken({ id: 1, key: "existing-token", name: "Cleanup A" }),
        createStubApiToken({ id: 2, key: "second-token", name: "Cleanup B" }),
      ],
    })
    const read = async () => {
      const response = await context.request.get(endpoint, { headers })
      expect(response.status()).toBe(200)
      return ((await response.json())[compatibility] ??
        []) as CliProxyApiProvider[]
    }
    const seeded = await context.request.put(endpoint, {
      headers,
      data: original,
    })
    expect(seeded.status()).toBe(200)
    expect(await read()).toMatchObject([
      provider([key, { "api-key": secondKey }]),
    ])
    const writes: string[] = []
    await context.route(endpoint + "**", async (route) => {
      const method = route.request().method()
      if (method === "GET") return route.continue()
      writes.push(method)
      if (writes.length === 1) return route.fulfill({ status })
      const response = await route.fetch({ maxRedirects: 0 })
      expect(response.status()).toBe(200)
      await route.fulfill({ response })
    })
    const tasks = async () => {
      const raw = await getPlasmoStorageRawValue<string>(
        worker,
        LINKED_CHANNEL_CLEANUP_STORAGE_KEY,
      )
      return (raw ? JSON.parse(raw) : []) as LinkedChannelCleanupTask[]
    }
    const waitForCleanup = () =>
      expect
        .poll(() =>
          page.evaluate(async () =>
            (await navigator.locks.query()).held?.some((lock) =>
              lock.name?.startsWith("linked-channel-cleanup:"),
            ),
          ),
        )
        .toBe(false)
    await page.goto(
      "chrome-extension://" +
        extensionId +
        "/" +
        OPTIONS_PAGE_PATH +
        "#keys?accountId=e2e-account-1",
    )
    await waitForExtensionRoot(page)
    const removeSource = async (id: number) => {
      const row = page.locator(`[data-resource-id="${id}"]`)
      await row.getByRole("button", { name: "删除密钥", exact: true }).click()
      await expect(
        page.getByRole("checkbox", {
          name: "同时清理当前管理站点中的关联渠道",
        }),
      ).toBeChecked()
      await page
        .getByTestId(KEY_MANAGEMENT_TEST_IDS.nativeDeleteConfirmButton)
        .click()
      await expect(row).toHaveCount(0)
      await waitForCleanup()
    }
    await removeSource(1)
    await expect.poll(async () => (await tasks()).length).toBe(1)
    expect(await read()).toMatchObject([
      provider([key, { "api-key": secondKey }]),
    ])
    const retry = page.getByRole("button", { name: "重试清理", exact: true })
    await expect(retry).toBeVisible()
    await page.screenshot({
      path: info.outputPath("first-pending.png"),
      animations: "disabled",
    })
    await removeSource(2)
    expect(await read()).toMatchObject([provider([key])])
    await expect.poll(async () => (await tasks()).length).toBe(1)
    await page.reload()
    await waitForExtensionRoot(page)
    await expect(page.getByText("暂无密钥数据", { exact: true })).toBeVisible()
    await expect(retry).toBeVisible()
    await page.screenshot({
      path: info.outputPath("before-retry.png"),
      animations: "disabled",
    })
    await retry.click()
    await waitForCleanup()
    await page.reload()
    await waitForExtensionRoot(page)
    const pending = await tasks()
    const remaining = await read()
    await page.screenshot({
      path: info.outputPath("after-retry.png"),
      animations: "disabled",
    })
    console.log(
      "SIBLING CLEANUP",
      JSON.stringify({
        status,
        writes,
        pending: pending.length,
        remainingProviders: remaining.length,
      }),
    )
    expect(writes).toEqual(["PATCH", "PATCH", "DELETE"])
    expect(remaining).toEqual([])
    expect(pending).toEqual([])
    await expect(retry).toHaveCount(0)
  })
}
