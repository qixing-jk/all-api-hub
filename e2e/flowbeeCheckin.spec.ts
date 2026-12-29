import type { BrowserContext, Page, Worker } from "@playwright/test"

import {
  AUTO_CHECKIN_METHOD_IDS,
  CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES,
  CHECK_IN_METHOD_DETECTION_OUTCOMES,
  CHECK_IN_SELECTION_MODES,
} from "~/constants/checkIn"
import { OPTIONS_PAGE_PATH } from "~/constants/extensionPages"
import { MENU_ITEM_IDS } from "~/constants/optionsMenuIds"
import { SITE_TYPES } from "~/constants/siteType"
import { AUTO_CHECKIN_STORAGE_KEYS } from "~/services/core/storageKeys"
import {
  CHECKIN_RESULT_STATUS,
  type AutoCheckinStatus,
} from "~/types/autoCheckin"
import { formatLocalDayKey } from "~/utils/core/dayKey"
import { expect, test } from "~~/e2e/fixtures/extensionTest"
import { readStoredAccounts } from "~~/e2e/scenarios/accountManualAdd"
import {
  createStoredAccount,
  forceExtensionLanguage,
  seedStoredAccounts,
  seedUserPreferences,
  stubLlmMetadataIndex,
} from "~~/e2e/utils/commonUserFlows"
import {
  getPlasmoStorageJsonValue,
  getServiceWorker,
} from "~~/e2e/utils/extensionState"
import { waitForExtensionRoot } from "~~/e2e/utils/lazyLoading"

const FLOWBEE_ORIGIN = "https://flowbee.top"
const FLOWBEE_ACCOUNT_ID = "flowbee-account"
const FLOWBEE_USER_ID = "1109"
const FLOWBEE_ACCESS_TOKEN = "flowbee-access-token"
const METHOD_ID = AUTO_CHECKIN_METHOD_IDS.NewApiDailyCheckIn

type FlowbeeDialogOrder =
  "dom-before-event" | "event-before-dom" | "error-then-retry"

type CheckInPostRecord = {
  source: "direct-probe" | "page-native" | "extension-replay"
  turnstile: string | null
  authorization: string | null
  accepted: boolean
}

function buildFlowbeeInviteHtml(options: {
  browserUserId: string
  order: FlowbeeDialogOrder
  proofPayload: string
  retryProofPayload?: string
}) {
  return `<!doctype html>
<html>
  <head><title>FlowBee Welfare</title></head>
  <body>
    <section>
      <h3>Daily Check-in</h3>
      <p>Check in daily to receive points</p>
      <button type="button" id="checkin-now">Check in now</button>
    </section>
    <script>
      localStorage.setItem("user", JSON.stringify({ id: ${JSON.stringify(options.browserUserId)}, username: "flowbee-user" }))
      let dialogOpen = false
      let failedOnce = false
      let dialogEl = null
      let retryBtn = null

      const postCheckIn = async (token) => {
        const url = token
          ? "/api/user/checkin?turnstile=" + encodeURIComponent(token)
          : "/api/user/checkin"
        const headers = token
          ? { "x-flowbee-submit-source": "page-native" }
          : { "x-flowbee-submit-source": "page-probe" }
        const res = await fetch(url, { method: "POST", headers })
        return await res.json()
      }

      const mountSecurityDialog = () => {
        if (dialogEl) dialogEl.remove()
        dialogOpen = true
        dialogEl = document.createElement("div")
        dialogEl.setAttribute("role", "dialog")
        dialogEl.innerHTML = "<h4>Security Check</h4><p>Please complete the security check to continue.</p><div id='altcha-host'></div>"
        document.body.append(dialogEl)

        const host = dialogEl.querySelector("#altcha-host")
        // Matches Flowbee 67910.101fa46235.js module 59253:
        // attach target-phase statechange listener BEFORE mounting widget into DOM.
        const widget = document.createElement("altcha-widget")
        widget.setAttribute("challenge", "/api/captcha/altcha")
        widget.setAttribute("name", "altcha")
        widget.setAttribute("configuration", '{"hideFooter":true}')
        widget.innerHTML =
          '<div class="altcha" data-state="unverified">' +
          '<label><input type="checkbox">I am not a robot</label>' +
          '<input type="hidden" name="altcha">' +
          "</div>"

        const panel = widget.querySelector(".altcha")
        const checkbox = widget.querySelector('input[type="checkbox"]')
        const hidden = widget.querySelector('input[type="hidden"][name="altcha"]')

        widget.addEventListener("statechange", (event) => {
          const detail = event.detail
          if (detail && detail.state === "verified" && detail.payload) {
            void postCheckIn(detail.payload).then((result) => {
              if (result && result.success && dialogEl) {
                dialogEl.remove()
                dialogEl = null
                dialogOpen = false
              }
            })
          } else if (detail && (detail.state === "error" || detail.state === "expired")) {
            void fetch("/page-altcha-error-observed", { method: "POST" })
          }
        })

        const dispatchAltchaEvents = (payload) => {
          // Matches 7101.ae7dee4e28.js: non-bubbling CustomEvent dispatched on widget host.
          widget.dispatchEvent(new CustomEvent("statechange", {
            detail: { state: "verified", payload },
          }))
          widget.dispatchEvent(new CustomEvent("verified", {
            detail: { payload },
          }))
        }

        const runVerification = async (payload) => {
          panel.dataset.state = "verifying"
          await fetch("/native-pow-started", { method: "POST" })
          if (${JSON.stringify(options.order === "error-then-retry")} && !failedOnce) {
            failedOnce = true
            panel.dataset.state = "error"
            widget.dispatchEvent(new CustomEvent("statechange", {
              detail: { state: "error" },
            }))
            retryBtn = document.createElement("button")
            retryBtn.type = "button"
            retryBtn.id = "retry-altcha"
            retryBtn.textContent = "Complete verification"
            retryBtn.addEventListener("click", () => {
              void runVerification(${JSON.stringify(options.retryProofPayload ?? "flowbee-dialog-retry-proof")})
            })
            widget.append(retryBtn)
            return
          }
          if (${JSON.stringify(options.order === "event-before-dom")}) {
            // Reverse timing order: statechange fires BEFORE hidden input is populated.
            panel.dataset.state = "verified"
            dispatchAltchaEvents(payload)
            hidden.value = payload
          } else {
            // Real Flowbee 7101 order: Svelte tick flushes DOM BEFORE dispatching statechange.
            hidden.value = payload
            panel.dataset.state = "verified"
            dispatchAltchaEvents(payload)
          }
        }

        checkbox.addEventListener("click", () => {
          void runVerification(${JSON.stringify(options.proofPayload)})
        })

        host.replaceChildren(widget)
      }

      document.getElementById("checkin-now").addEventListener("click", async () => {
        const result = await postCheckIn(null)
        if (!result.success && typeof result.message === "string" && result.message.includes("ALTCHA")) {
          if (!dialogOpen) mountSecurityDialog()
        }
      })
    </script>
  </body>
</html>`
}

function buildFlowbeeSignInHtml(proofPayload: string) {
  return `<!doctype html>
<html>
  <head><title>FlowBee Sign In</title></head>
  <body>
    <form method="post" action="/api/user/login">
      <input type="password" name="password">
      <button type="submit">Sign in</button>
      <altcha-widget challenge="/api/captcha/altcha" name="altcha">
        <div class="altcha" data-state="unverified">
          <label><input type="checkbox">I am not a robot</label>
          <input type="hidden" name="altcha">
        </div>
      </altcha-widget>
    </form>
    <script>
      const widget = document.querySelector("altcha-widget")
      const panel = widget.querySelector(".altcha")
      const checkbox = widget.querySelector('input[type="checkbox"]')
      const hidden = widget.querySelector('input[type="hidden"][name="altcha"]')
      checkbox.addEventListener("click", async () => {
        panel.dataset.state = "verifying"
        await fetch("/native-pow-started", { method: "POST" })
        hidden.value = ${JSON.stringify(proofPayload)}
        panel.dataset.state = "verified"
        widget.dispatchEvent(new CustomEvent("statechange", {
          detail: { state: "verified", payload: ${JSON.stringify(proofPayload)} },
        }))
      })
    </script>
  </body>
</html>`
}

async function setupFlowbeeFixture(
  context: BrowserContext,
  options: {
    signedIn: boolean
    browserUserId?: string
    order?: FlowbeeDialogOrder
    proofPayload?: string
    retryProofPayload?: string
    pointsAwarded?: number
    nativePagePath?: string
    nativePageHintPath?: string
  },
) {
  await stubLlmMetadataIndex(context)
  const today = formatLocalDayKey()
  const pointsAwarded = options.pointsAwarded ?? 197
  const proofPayload = options.proofPayload ?? "flowbee-dialog-proof-1"
  const retryProofPayload =
    options.retryProofPayload ?? "flowbee-dialog-retry-proof-2"
  const nativePageHintObservedAt = options.nativePageHintPath
    ? Date.now() - 60_000
    : undefined
  const usedProofs = new Set<string>()
  const checkInPosts: CheckInPostRecord[] = []
  let acceptedClaims = 0
  let powStartCount = 0
  let pageErrorObservedCount = 0
  let loginPostCount = 0

  await context.route(`${FLOWBEE_ORIGIN}/**`, async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const pathname = url.pathname

    if (pathname === "/native-pow-started") {
      powStartCount += 1
      return route.fulfill({ status: 204, body: "" })
    }
    if (pathname === "/page-altcha-error-observed") {
      pageErrorObservedCount += 1
      return route.fulfill({ status: 204, body: "" })
    }
    if (pathname === "/api/user/login") {
      loginPostCount += 1
      return route.fulfill({ status: 200, json: { success: true } })
    }
    if (pathname === "/api/status") {
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          message: "",
          data: {
            altcha_check: true,
            turnstile_check: false,
            checkin_enabled: true,
          },
        },
      })
    }
    if (pathname === "/api/user/self") {
      if (!options.signedIn && !request.headers().authorization) {
        return route.fulfill({
          status: 401,
          json: { success: false, message: "Unauthorized" },
        })
      }
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          data: {
            id: Number(options.browserUserId ?? FLOWBEE_USER_ID),
            username: "flowbee-user",
          },
        },
      })
    }
    if (pathname === "/api/user/checkin") {
      if (request.method() === "POST") {
        const turnstile = url.searchParams.get("turnstile")
        const authorization = request.headers().authorization ?? null
        const submitHeader = request.headers()["x-flowbee-submit-source"]
        const source: CheckInPostRecord["source"] = !turnstile
          ? "direct-probe"
          : submitHeader === "page-native"
            ? "page-native"
            : "extension-replay"

        if (!turnstile) {
          checkInPosts.push({
            source,
            turnstile: null,
            authorization,
            accepted: false,
          })
          return route.fulfill({
            status: 200,
            json: {
              success: false,
              message: "ALTCHA verification failed",
              data: null,
            },
          })
        }

        const isKnownProof =
          turnstile === proofPayload || turnstile === retryProofPayload
        const alreadyUsed = usedProofs.has(turnstile)
        const alreadyClaimed = acceptedClaims > 0
        const accepted = isKnownProof && !alreadyUsed && !alreadyClaimed
        if (accepted) {
          usedProofs.add(turnstile)
          acceptedClaims += 1
        }
        checkInPosts.push({
          source,
          turnstile,
          authorization,
          accepted,
        })
        return route.fulfill({
          status: 200,
          json: accepted
            ? {
                success: true,
                message: "Check-in successful",
                data: {
                  checkin_date: today,
                  quota_awarded: 0,
                  points_awarded: pointsAwarded,
                },
              }
            : {
                success: false,
                message: alreadyClaimed
                  ? "今日已签到"
                  : "ALTCHA verification failed",
                data: null,
              },
        })
      }

      return route.fulfill({
        status: 200,
        json: {
          success: true,
          message: "",
          data: {
            enabled: true,
            stats: {
              checked_in_today: acceptedClaims > 0,
              records:
                acceptedClaims > 0
                  ? [
                      {
                        checkin_date: today,
                        quota_awarded: 0,
                        points_awarded: pointsAwarded,
                      },
                    ]
                  : [],
            },
          },
        },
      })
    }

    if (!options.signedIn) {
      if (
        pathname === "/console/personal" ||
        pathname === "/profile" ||
        pathname === "/invite"
      ) {
        // Matches Flowbee's TanStack Router SPA guard redirecting signed-out
        // users from /invite or /console/personal to /sign-in?redirect=%2Finvite.
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body><script>window.location.replace(${JSON.stringify(`${FLOWBEE_ORIGIN}/sign-in?redirect=%2Finvite`)})</script></body></html>`,
        })
      }
      if (pathname === "/sign-in") {
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: buildFlowbeeSignInHtml(proofPayload),
        })
      }
    }

    if (pathname === "/console/personal" || pathname === "/profile") {
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: `<!doctype html><html><body><nav><a href="/invite">Welfare & Invite</a></nav><script>localStorage.setItem("user", JSON.stringify({ id: ${JSON.stringify(options.browserUserId ?? FLOWBEE_USER_ID)}, username: "flowbee-user" }))</script></body></html>`,
      })
    }

    if (pathname === "/invite") {
      return route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildFlowbeeInviteHtml({
          browserUserId: options.browserUserId ?? FLOWBEE_USER_ID,
          order: options.order ?? "dom-before-event",
          proofPayload,
          retryProofPayload,
        }),
      })
    }

    return route.fulfill({ status: 404, body: "" })
  })

  const worker = await getServiceWorker(context)
  await seedUserPreferences(worker, {
    refreshOnOpen: false,
    autoCheckin: {
      globalEnabled: false,
      pretriggerDailyOnUiOpen: false,
      continueWhenVerificationRequired: true,
    },
  })
  await seedStoredAccounts(worker, [
    createStoredAccount({
      id: FLOWBEE_ACCOUNT_ID,
      site_name: "FlowBee",
      site_url: FLOWBEE_ORIGIN,
      site_type: SITE_TYPES.NEW_API,
      account_info: {
        id: FLOWBEE_USER_ID,
        access_token: FLOWBEE_ACCESS_TOKEN,
      },
      checkIn: {
        automaticExecutionEnabled: true,
        ...(options.nativePagePath
          ? { nativePagePath: options.nativePagePath }
          : {}),
        ...(options.nativePageHintPath && nativePageHintObservedAt !== undefined
          ? {
              nativePageHint: {
                path: options.nativePageHintPath,
                origin: FLOWBEE_ORIGIN,
                siteType: SITE_TYPES.NEW_API,
                userId: FLOWBEE_USER_ID,
                observedAt: nativePageHintObservedAt,
                ...(options.nativePagePath
                  ? { configuredPath: options.nativePagePath }
                  : {}),
              },
            }
          : {}),
        selection: {
          mode: CHECK_IN_SELECTION_MODES.Manual,
          methodId: METHOD_ID,
        },
        methodKnowledge: {
          methods: {
            [METHOD_ID]: {
              detection: {
                outcome: CHECK_IN_METHOD_DETECTION_OUTCOMES.Matched,
                evidence: {
                  source: CHECK_IN_METHOD_DETECTION_EVIDENCE_SOURCES.Probe,
                  observedAt: Date.now(),
                },
              },
            },
          },
        },
      },
    }),
  ])

  return {
    worker,
    today,
    nativePageHintObservedAt,
    getState: () => ({
      checkInPosts: [...checkInPosts],
      acceptedClaims,
      powStartCount,
      pageErrorObservedCount,
      loginPostCount,
    }),
  }
}

async function runFlowbeeCheckIn(page: Page, extensionId: string) {
  await forceExtensionLanguage(page, "en")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto(
    `chrome-extension://${extensionId}/${OPTIONS_PAGE_PATH}#${MENU_ITEM_IDS.AUTO_CHECKIN}`,
  )
  await waitForExtensionRoot(page)
  const runButton = page.getByRole("button", { name: "Run now", exact: true })
  await expect(runButton).toBeEnabled()
  await runButton.click()
  return runButton
}

async function readFlowbeeResult(worker: Worker) {
  const status = await getPlasmoStorageJsonValue<AutoCheckinStatus>(
    worker,
    AUTO_CHECKIN_STORAGE_KEYS.AUTO_CHECKIN_STATUS,
  )
  return status?.perAccount?.[FLOWBEE_ACCOUNT_ID]
}

test.describe("Flowbee ALTCHA check-in proof capture (real Chromium)", () => {
  test("captures proof before native submit on /invite Check in now dialog and replays once with zero duplicate claims", async ({
    context,
    extensionId,
    page,
  }) => {
    const fixture = await setupFlowbeeFixture(context, {
      signedIn: true,
      order: "dom-before-event",
    })

    const runButton = await runFlowbeeCheckIn(page, extensionId)
    await expect(runButton).toBeEnabled({ timeout: 30_000 })

    const result = await readFlowbeeResult(fixture.worker)
    const state = fixture.getState()
    const nativeVerifiedPosts = state.checkInPosts.filter(
      (post) => post.source === "page-native",
    )
    const extensionReplayPosts = state.checkInPosts.filter(
      (post) => post.source === "extension-replay",
    )

    expect(nativeVerifiedPosts).toHaveLength(0)
    expect(extensionReplayPosts).toHaveLength(1)
    expect(extensionReplayPosts[0]).toMatchObject({
      turnstile: "flowbee-dialog-proof-1",
      authorization: `Bearer ${FLOWBEE_ACCESS_TOKEN}`,
      accepted: true,
    })
    expect(state.acceptedClaims).toBe(1)
    expect(state.powStartCount).toBe(1)
    expect(result).toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        {
          asset: { kind: "quota", id: "flowbee:daily-points" },
          amount: { value: "197" },
          event: { id: fixture.today },
        },
      ],
    })

    const accounts = await readStoredAccounts(fixture.worker)
    expect(
      accounts.find((account) => account.id === FLOWBEE_ACCOUNT_ID)?.checkIn
        .nativePageHint?.path,
    ).toBe("/invite")
  })

  test("forbids duplicate replay when statechange fires before hidden input is populated (reverse event order)", async ({
    context,
    extensionId,
    page,
  }) => {
    const fixture = await setupFlowbeeFixture(context, {
      signedIn: true,
      order: "event-before-dom",
    })

    const runButton = await runFlowbeeCheckIn(page, extensionId)
    await expect(runButton).toBeEnabled({ timeout: 30_000 })

    const result = await readFlowbeeResult(fixture.worker)
    const state = fixture.getState()
    const nativeVerifiedPosts = state.checkInPosts.filter(
      (post) => post.source === "page-native",
    )
    const extensionReplayPosts = state.checkInPosts.filter(
      (post) => post.source === "extension-replay",
    )

    expect(nativeVerifiedPosts).toHaveLength(1)
    expect(nativeVerifiedPosts[0]?.accepted).toBe(true)
    expect(extensionReplayPosts).toHaveLength(0)
    expect(state.acceptedClaims).toBe(1)
    expect(state.powStartCount).toBe(1)
    expect(result).toMatchObject({
      status: CHECKIN_RESULT_STATUS.SUCCESS,
      awards: [
        {
          asset: { kind: "quota", id: "flowbee:daily-points" },
          amount: { value: "197" },
          event: { id: fixture.today },
        },
      ],
    })

    const accounts = await readStoredAccounts(fixture.worker)
    expect(
      accounts.find((account) => account.id === FLOWBEE_ACCOUNT_ID)?.checkIn
        .nativePageHint?.path,
    ).toBe("/invite")
  })

  test("preserves error state and captures retried proof without native submit when manual retry occurs", async ({
    context,
    extensionId,
    page,
  }) => {
    const fixture = await setupFlowbeeFixture(context, {
      signedIn: true,
      nativePagePath: "/invite",
      order: "error-then-retry",
    })

    const runButton = await runFlowbeeCheckIn(page, extensionId)
    const retryButtonLocator = async () => {
      for (const openPage of context.pages()) {
        if (openPage.url().startsWith(`${FLOWBEE_ORIGIN}/invite`)) {
          const btn = openPage.locator("#retry-altcha")
          if ((await btn.count()) > 0 && (await btn.isVisible())) return btn
        }
      }
      return null
    }

    await expect
      .poll(async () => Boolean(await retryButtonLocator()), {
        timeout: 20_000,
      })
      .toBe(true)
    const retryBtn = await retryButtonLocator()
    await retryBtn!.click()

    await expect(runButton).toBeEnabled({ timeout: 30_000 })

    const result = await readFlowbeeResult(fixture.worker)
    const state = fixture.getState()
    const nativeVerifiedPosts = state.checkInPosts.filter(
      (post) => post.source === "page-native",
    )
    const extensionReplayPosts = state.checkInPosts.filter(
      (post) => post.source === "extension-replay",
    )

    expect(state.pageErrorObservedCount).toBe(1)
    expect(nativeVerifiedPosts).toHaveLength(0)
    expect(extensionReplayPosts).toHaveLength(1)
    expect(extensionReplayPosts[0]).toMatchObject({
      turnstile: "flowbee-dialog-retry-proof-2",
      authorization: `Bearer ${FLOWBEE_ACCESS_TOKEN}`,
      accepted: true,
    })
    expect(state.acceptedClaims).toBe(1)
    expect(result?.status).toBe(CHECKIN_RESULT_STATUS.SUCCESS)
  })

  test("refuses to click Check in now on /invite when browser is logged into a different Flowbee user", async ({
    context,
    extensionId,
    page,
  }) => {
    const fixture = await setupFlowbeeFixture(context, {
      signedIn: true,
      browserUserId: "9999",
      nativePagePath: "/invite",
      order: "dom-before-event",
    })

    const runButton = await runFlowbeeCheckIn(page, extensionId)
    await expect(runButton).toBeEnabled({ timeout: 30_000 })

    const result = await readFlowbeeResult(fixture.worker)
    const state = fixture.getState()
    const pageProbePosts = state.checkInPosts.filter(
      (post) => post.source === "direct-probe" && post.authorization === null,
    )
    const nativeVerifiedPosts = state.checkInPosts.filter(
      (post) => post.source === "page-native",
    )
    const extensionReplayPosts = state.checkInPosts.filter(
      (post) => post.source === "extension-replay",
    )

    expect(pageProbePosts).toHaveLength(0)
    expect(nativeVerifiedPosts).toHaveLength(0)
    expect(extensionReplayPosts).toHaveLength(0)
    expect(state.acceptedClaims).toBe(0)
    expect(result?.status).toBe(CHECKIN_RESULT_STATUS.FAILED)
  })

  test("borrows /sign-in ALTCHA proof when Flowbee /invite redirects to /sign-in (logged-out browser)", async ({
    context,
    extensionId,
    page,
  }) => {
    const fixture = await setupFlowbeeFixture(context, {
      signedIn: false,
      nativePageHintPath: "/invite",
      proofPayload: "flowbee-signin-proof-1",
    })

    const runButton = await runFlowbeeCheckIn(page, extensionId)
    await expect(runButton).toBeEnabled({ timeout: 30_000 })

    const result = await readFlowbeeResult(fixture.worker)
    const state = fixture.getState()
    const nativeVerifiedPosts = state.checkInPosts.filter(
      (post) => post.source === "page-native",
    )
    const extensionReplayPosts = state.checkInPosts.filter(
      (post) => post.source === "extension-replay",
    )

    expect(state.loginPostCount).toBe(0)
    expect(nativeVerifiedPosts).toHaveLength(0)
    expect(extensionReplayPosts).toHaveLength(1)
    expect(extensionReplayPosts[0]).toMatchObject({
      turnstile: "flowbee-signin-proof-1",
      authorization: `Bearer ${FLOWBEE_ACCESS_TOKEN}`,
      accepted: true,
    })
    expect(state.acceptedClaims).toBe(1)
    expect(result?.status).toBe(CHECKIN_RESULT_STATUS.SUCCESS)

    const accounts = await readStoredAccounts(fixture.worker)
    expect(
      accounts.find((account) => account.id === FLOWBEE_ACCOUNT_ID)?.checkIn
        .nativePageHint,
    ).toMatchObject({
      path: "/invite",
      observedAt: fixture.nativePageHintObservedAt,
    })
  })
})
