import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { RuntimeActionIds } from "~/constants/runtimeActions"
import { SITE_TYPES } from "~/constants/siteType"
import {
  CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
  TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS,
  TURNSTILE_MESSAGE_EVENTS,
} from "~/constants/turnstile"
import {
  handleInspectCheckinPage,
  handleTriggerCheckinPageAction,
} from "~/entrypoints/content/messageHandlers/handlers/checkinPage"
import { showTurnstileManualAssistToast } from "~/entrypoints/content/shieldBypassAssist/utils/shieldBypassToasts"
import { verifyAccountBrowserIdentity } from "~/services/accountBrowserSession/identityVerification"
import * as pageVerification from "~/services/checkin/pageVerification"
import { waitForVerificationCompletion } from "~/services/checkin/verificationWait"
import {
  PAGE_VERIFICATION_PROVIDERS,
  TURNSTILE_PRE_TRIGGER_KINDS,
} from "~/types/turnstile"
import {
  onRuntimeMessage,
  sendRuntimeMessage,
} from "~/utils/browser/runtimeMessages"
import { emitTurnstileEvent } from "~~/tests/test-utils/turnstile"

vi.mock("~/utils/browser/runtimeMessages", () => ({
  sendRuntimeMessage: vi.fn(async () => ({ presented: true })),
  onRuntimeMessage: vi.fn(() => vi.fn()),
}))
vi.mock("~/services/accountBrowserSession/identityVerification", () => ({
  verifyAccountBrowserIdentity: vi.fn(),
}))
vi.mock(
  "~/entrypoints/content/shieldBypassAssist/utils/shieldBypassToasts",
  () => ({ showTurnstileManualAssistToast: vi.fn() }),
)

describe("native check-in verification", () => {
  it("withholds preparation when a new challenge appears as the wait ends", async () => {
    document.body.innerHTML = "<section><button>Check in</button></section>"
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const wait = vi
      .spyOn(pageVerification, "waitForPageVerification")
      .mockImplementationOnce(async () => {
        document
          .querySelector("section")!
          .insertAdjacentHTML(
            "beforeend",
            '<div><input type="hidden" name="cf-turnstile-response"></div>',
          )
        return { status: "not_present" }
      })

    try {
      const response = await new Promise((resolve) =>
        handleTriggerCheckinPageAction(
          { waitForVerificationBeforeClick: true, prepareOnly: true },
          resolve,
        ),
      )

      expect(response).toMatchObject({
        success: true,
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
      })
      expect(claim).not.toHaveBeenCalled()
    } finally {
      wait.mockRestore()
    }
  })

  it("keeps waiting for a blocking challenge when the claim section is replaced", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div class="cf-turnstile"><input name="cf-turnstile-response"></div></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      { waitForVerificationBeforeClick: true, prepareOnly: true },
      response,
    )
    await vi.advanceTimersByTimeAsync(250)

    document.querySelector("section")!.remove()
    document.body.insertAdjacentHTML(
      "beforeend",
      '<dialog open aria-modal="true"><div><input type="hidden" name="cf-turnstile-response"></div></dialog>',
    )
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()

    document.body.insertAdjacentHTML(
      "afterbegin",
      "<section><button>Check in</button></section>",
    )
    document.querySelector<HTMLInputElement>("dialog input")!.value =
      "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledExactlyOnceWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: ["turnstile"],
    })
  })

  it("attributes a completed reCAPTCHA response without counting an invisible badge", async () => {
    document.body.innerHTML =
      '<form><button type="button">Check in</button><div class="g-recaptcha"></div><textarea name="g-recaptcha-response">completed</textarea><div class="grecaptcha-badge"><iframe src="https://www.google.com/recaptcha/api2/anchor"></iframe></div></form>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      { waitForVerificationBeforeClick: true, prepareOnly: true },
      response,
    )
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledExactlyOnceWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: ["recaptcha"],
    })
  })

  it("waits for a captcha panel that is itself a blocking modal", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button></section><dialog open aria-modal="true" class="captcha-panel"><canvas></canvas><input type="range"></dialog>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      { waitForVerificationBeforeClick: true, prepareOnly: true },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(response).not.toHaveBeenCalled()

    document.querySelector("dialog")!.removeAttribute("open")
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledExactlyOnceWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: [],
    })
  })

  it("waits when the blocking modal itself is the hCaptcha widget", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button></section><dialog open aria-modal="true" class="h-captcha"><textarea name="h-captcha-response"></textarea></dialog>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      { waitForVerificationBeforeClick: true, prepareOnly: true },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(response).not.toHaveBeenCalled()

    document.querySelector("textarea")!.value = "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledExactlyOnceWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: ["hcaptcha"],
    })
  })

  it("follows replacement puzzle surfaces and finishes when the remaining panel is empty", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="captcha-panel"><canvas></canvas><input type="range"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      { requestId: "puzzle-panel", trigger: { kind: "checkinButton" } },
      response,
    )
    await vi.advanceTimersByTimeAsync(250)
    const panel = document.querySelector(".captcha-panel")!
    panel.querySelector("canvas")!.replaceWith(document.createElement("canvas"))
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()

    panel.replaceChildren()
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: true,
        verification: { status: "completed", provider: "interactive" },
      }),
    )
  })

  it("keeps watching both providers after a new challenge mounts in the same dialog", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<dialog open id="claim-verification"><input type="hidden" name="cf-turnstile-response"></dialog>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "sequential-dialog-providers",
        trigger: { kind: "checkinButton" },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(250)
    const dialog = document.querySelector("#claim-verification")!
    const hcaptcha =
      '<div class="h-captcha"><textarea name="h-captcha-response"></textarea></div>'
    dialog.insertAdjacentHTML("beforeend", hcaptcha)
    document.body.insertAdjacentHTML(
      "beforeend",
      `<dialog open>${hcaptcha}</dialog>`,
    )
    const turnstileResponse = dialog.querySelector<HTMLInputElement>("input")!
    turnstileResponse.value = "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()

    turnstileResponse.value = ""
    dialog.querySelector("textarea")!.value = "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()

    turnstileResponse.value = "renewed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: true,
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it("checks the verification scope of the enabled selector match before clicking", async () => {
    document.body.innerHTML =
      '<section><button class="claim" disabled>Check in</button></section><form><button type="button" class="claim">Check in</button><div><input type="hidden" name="cf-turnstile-response"></div></form>'
    const claim = vi.fn()
    document.querySelector("form button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "unique-actionable-claim",
        trigger: { kind: "clickSelector", selector: ".claim" },
        preparedVerificationProviders: [],
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)

    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
      }),
    )
    expect(claim).not.toHaveBeenCalled()
  })

  it.each(["altcha", "turnstile"])(
    "keeps the owned %s widget pending after it moves into a dialog",
    async (provider) => {
      const markup =
        provider === "altcha"
          ? '<altcha-widget id="owned"><div class="altcha" data-state="verifying"></div></altcha-widget>'
          : '<div id="owned" class="cf-turnstile"></div>'
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML("beforeend", markup)
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: `moved-${provider}`,
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      const widget = document.querySelector("#owned")!
      const dialog = document.createElement("dialog")
      dialog.open = true
      document.body.append(dialog)
      dialog.append(widget)
      dialog.insertAdjacentHTML(
        "beforeend",
        markup.replace('id="owned"', 'id="unrelated"'),
      )
      if (provider === "turnstile")
        widget.innerHTML =
          '<iframe src="https://challenges.cloudflare.com/turnstile/widget"></iframe><input name="cf-turnstile-response">'
      await vi.advanceTimersByTimeAsync(500)
      expect(response).not.toHaveBeenCalled()
      if (provider === "altcha")
        widget.querySelector(".altcha")!.setAttribute("data-state", "verified")
      else widget.querySelector<HTMLInputElement>("input")!.value = "completed"
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "completed", provider },
        }),
      )
    },
  )

  it.each([
    ["dialog", "complete"],
    ["dialog", "remove"],
    ["section", "complete"],
    ["section", "remove"],
    ["unscoped", "complete"],
    ["unscoped", "remove"],
  ])(
    "keeps verification pending when hydration inserts a form inside its original %s (%s)",
    async (container, completion) => {
      document.querySelector("button")!.addEventListener("click", () => {
        const widget = '<div id="owned-widget" class="cf-turnstile"></div>'
        document.body.insertAdjacentHTML(
          "beforeend",
          container === "unscoped"
            ? widget
            : `<${container} open id="owned-scope">${widget}</${container}>`,
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: `wrapped-widget-${container}`,
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      let widget = document.querySelector("#owned-widget")!
      const form = document.createElement("form")
      widget.replaceWith(form)
      form.append(widget)
      await vi.advanceTimersByTimeAsync(500)
      expect(response).not.toHaveBeenCalled()
      const replacement = widget.cloneNode(true) as Element
      widget.replaceWith(replacement)
      widget = replacement
      await vi.advanceTimersByTimeAsync(500)
      expect(response).not.toHaveBeenCalled()
      const scope = document.querySelector("#owned-scope") ?? document.body
      scope.insertAdjacentHTML(
        "beforeend",
        '<dialog open><div class="cf-turnstile"><input name="cf-turnstile-response"></div></dialog><form><div class="cf-turnstile"><input name="cf-turnstile-response"></div></form>',
      )
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"><input name="cf-turnstile-response"></div>',
      )
      widget.innerHTML =
        '<iframe src="https://challenges.cloudflare.com/turnstile/widget"></iframe><input name="cf-turnstile-response" value="completed">'
      if (completion === "remove") widget.remove()
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "completed", provider: "turnstile" },
        }),
      )
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    },
  )

  it.each([
    '<form><img src="/captcha/image"><input name="captcha"></form>',
    '<section><h2>Captcha</h2><p>Type the characters in the image</p><canvas></canvas><input placeholder="Type the characters in the image"></section>',
    "<section><p>Security verification: drag the puzzle</p><canvas></canvas><button>Verify</button></section>",
    '<div class="captcha-panel"><canvas></canvas></div>',
  ])(
    "ignores an existing unrelated challenge while completing the native action (%s)",
    async (challenge) => {
      document.body.insertAdjacentHTML("beforeend", challenge)
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          '<dialog open><div class="cf-turnstile"><input name="cf-turnstile-response"></div></dialog>',
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "existing-unrelated-image",
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      document.querySelector<HTMLInputElement>("dialog input")!.value =
        "completed"
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "completed", provider: "turnstile" },
        }),
      )
    },
  )

  it("reminds for the new image challenge when the page reuses its visible form", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form><img src="/captcha/original"><input name="captcha"></form>',
    )
    const image = document.querySelector("img")!
    document.querySelector("button")!.addEventListener("click", () => {
      image.src = "/captcha/replacement"
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "reused-image-challenge-form",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    image.remove()
    document.querySelector("input")!.remove()
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "image" },
      }),
    )
  })

  it("finishes an image challenge when its controls disappear but its form remains", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<form><img src="/logo.png"><img src="/captcha/image"><input name="captcha"></form>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "retained-challenge-form",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    document.querySelector('img[src="/captcha/image"]')!.remove()
    document.querySelector("input")!.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "image" },
      }),
    )
  })

  it.each([
    [
      "hcaptcha",
      '<div class="h-captcha"><textarea name="h-captcha-response"></textarea></div>',
    ],
    ["turnstile", '<input type="hidden" name="cf-turnstile-response">'],
    ["interactive", '<div class="captcha-panel"><canvas></canvas></div>'],
  ])(
    "waits for the remaining action-owned %s challenge after Turnstile completes",
    async (provider, secondChallenge) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          `<dialog open id="first"><div class="cf-turnstile"><input name="cf-turnstile-response"></div></dialog><dialog open id="second">${secondChallenge}</dialog>`,
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "multiple-owned-challenges",
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
      document.body.insertAdjacentHTML(
        "beforeend",
        '<dialog open><div class="h-captcha"><textarea name="h-captcha-response"></textarea></div><input type="hidden" name="cf-turnstile-response"></dialog>',
      )
      document.querySelector<HTMLInputElement>("#first input")!.value =
        "completed"
      await vi.advanceTimersByTimeAsync(500)
      expect(response).not.toHaveBeenCalled()
      document.querySelector("#second")!.remove()
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "completed", provider },
        }),
      )
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    },
  )

  it("finishes the action's hydrated vendor widget without waiting for a later unrelated dialog", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<dialog open id="claim-verification"><div class="cf-turnstile"></div></dialog>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "owned-vendor-dialog",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.body.insertAdjacentHTML(
      "beforeend",
      '<dialog open><div class="cf-turnstile"><input name="cf-turnstile-response"></div></dialog>',
    )
    document.querySelector("#claim-verification .cf-turnstile")!.innerHTML =
      '<iframe src="https://challenges.cloudflare.com/turnstile/widget"></iframe><input name="cf-turnstile-response" value="completed">'
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
  })

  it("ignores hidden sibling widgets when attributing a shared response", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div class="cf-turnstile" hidden></div><div class="cf-turnstile"></div><input type="hidden" name="cf-turnstile-response" value="completed"></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "hidden-sibling-widget",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
  })

  it("accepts a completed widget whose iframe appeared during hydration", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div class="cf-turnstile"></div></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "late-widget-frame",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    document.querySelector(".cf-turnstile")!.innerHTML =
      '<iframe src="https://challenges.cloudflare.com/turnstile/widget"></iframe><input name="cf-turnstile-response" value="completed">'
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
  })

  it.each(["section", "dialog"])(
    "requires all current shadow response fields to complete in a %s",
    async (scope) => {
      const fields =
        '<div><input type="hidden" name="cf-turnstile-response"></div><div><input type="hidden" name="cf-turnstile-response"></div>'
      document.body.innerHTML =
        scope === "section"
          ? `<section><button>Check in</button>${fields}</section>`
          : `<section><button>Check in</button></section><dialog open aria-modal="true">${fields}</dialog>`
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "multiple-shadow-fields",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      const current = document.querySelectorAll<HTMLInputElement>("input")
      current[0]!.value = "completed-one"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).not.toHaveBeenCalled()
      current[1]!.value = "completed-two"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
    },
  )

  it("releases preparation when the site closes the blocking verification dialog", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button></section><dialog open aria-modal="true"><input type="hidden" name="cf-turnstile-response"></dialog>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "blocking-modal-closes",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    document.querySelector("dialog")!.removeAttribute("open")
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: [],
    })
  })

  it.each(["", "completed"])(
    "checks a shadow dialog opened outside the claim section during identity lookup (%j)",
    async (token) => {
      document.body.innerHTML = "<section><button>Check in</button></section>"
      vi.mocked(verifyAccountBrowserIdentity).mockImplementationOnce(
        async () => {
          document.body.insertAdjacentHTML(
            "beforeend",
            `<div role="dialog" aria-modal="true"><div><input type="hidden" name="cf-turnstile-response" value="${token}"></div></div>`,
          )
          return "target-user"
        },
      )
      const claim = vi.fn()
      document.querySelector("button")!.addEventListener("click", claim)
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "dialog-during-identity",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          preparedVerificationProviders: [],
          trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(3_000)
      expect(claim).toHaveBeenCalledTimes(token ? 1 : 0)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining(
          token
            ? { clicked: true }
            : {
                clicked: false,
                reason: "verificationRequired",
                verification: { status: "required", provider: "turnstile" },
              },
        ),
      )
    },
  )

  it.each(["remove", "hide"])(
    "ignores a removed or hidden widget when remaining verification completes (%s)",
    async (action) => {
      document.body.innerHTML =
        '<section><button>Check in</button><div id="obsolete"><div class="cf-turnstile"></div><input type="hidden" name="cf-turnstile-response"></div><div><div class="cf-turnstile"></div><input id="pending" type="hidden" name="cf-turnstile-response"></div></section>'
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "removed-vendor-widget",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      const obsolete = document.querySelector<HTMLElement>("#obsolete")!
      if (action === "remove") obsolete.remove()
      else obsolete.hidden = true
      document.querySelector<HTMLInputElement>("#pending")!.value = "completed"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
    },
  )

  it("requires every visible Turnstile widget to complete", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div><div class="cf-turnstile"></div><input type="hidden" name="cf-turnstile-response" value="completed"></div><div><div class="cf-turnstile"></div><input id="pending" type="hidden" name="cf-turnstile-response"></div></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "multiple-turnstile-widgets",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    document.querySelector<HTMLInputElement>("#pending")!.value = "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
  })

  it("prepares the claim without waiting for verification in an independent form", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div class="cf-turnstile"><input name="cf-turnstile-response" value="completed"></div></section><form><div class="h-captcha"><textarea name="h-captcha-response"></textarea></div></form>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "unrelated-form-during-preparation",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(15_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("does not claim when inline verification expires during the final identity lookup", async () => {
    document.body.innerHTML =
      '<section><button id="checkin">Check in</button><div><input type="hidden" name="cf-turnstile-response" value="completed"></div></section>'
    vi.mocked(verifyAccountBrowserIdentity).mockImplementationOnce(async () => {
      document.querySelector<HTMLInputElement>("input")!.value = ""
      return "target-user"
    })
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "verification-expired-during-identity",
        expectedUserId: "target-user",
        siteType: SITE_TYPES.SUB2API,
        preparedVerificationProviders: [],
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claim).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it("does not claim when the verification completed during preparation disappears before the click", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div><input type="hidden" name="cf-turnstile-response" value="completed"></div></section>'
    const trigger = { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton } as const
    const requestId = "prepared-verification-detached"
    const prepared = vi.fn()
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    handleTriggerCheckinPageAction(
      {
        requestId,
        trigger,
        prepareOnly: true,
        waitForVerificationBeforeClick: true,
      },
      prepared,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(prepared).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
    vi.mocked(verifyAccountBrowserIdentity).mockImplementationOnce(async () => {
      document.querySelector("input")!.remove()
      return "target-user"
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId,
        trigger,
        expectedUserId: "target-user",
        siteType: SITE_TYPES.SUB2API,
        preparedVerificationProviders: [],
        ...prepared.mock.calls[0]?.[0],
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claim).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: false,
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it.each(["turnstile", "altcha"])(
    "waits for hCaptcha even when the first %s widget is completed",
    async (first) => {
      document.body.innerHTML = `<section><button>Check in</button><div>${
        first === "turnstile"
          ? '<div class="cf-turnstile"></div><input type="hidden" name="cf-turnstile-response" value="completed">'
          : '<altcha-widget><div class="altcha" data-state="verified"></div></altcha-widget>'
      }</div><div><div class="h-captcha"></div><textarea name="h-captcha-response"></textarea></div></section>`
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "multiple-verification-providers",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
      document.querySelector("textarea")!.value = "completed"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
    },
  )

  it.each(["initial", "late"])(
    "continues waiting for %s inline verification after a generic challenge disappears",
    async (appearance) => {
      document.body.innerHTML =
        '<section><button>Check in</button><div><input type="hidden" name="cf-turnstile-response"></div><div id="challenge"><h2>Captcha</h2><p>Type the characters in the image</p><canvas></canvas><input placeholder="Type the characters in the image"></div></section>'
      if (appearance === "late")
        document.querySelector('input[type="hidden"]')!.remove()
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "generic-then-inline",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      document.querySelector("#challenge")!.remove()
      if (appearance === "late")
        document
          .querySelector("section")!
          .insertAdjacentHTML(
            "beforeend",
            '<div><input type="hidden" name="cf-turnstile-response"></div>',
          )
      await vi.advanceTimersByTimeAsync(250)
      expect(response).not.toHaveBeenCalled()
      document.querySelector<HTMLInputElement>("input")!.value = "completed"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    },
  )

  it("keeps a visible generic challenge ahead of a populated inline response", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div><input type="hidden" name="cf-turnstile-response" value="completed"></div><div id="challenge"><h2>Captcha</h2><p>Type the characters in the image</p><canvas></canvas><input placeholder="Type the characters in the image"></div></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "generic-before-inline",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.querySelector("#challenge")!.remove()
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
  })

  it.each(["section", "input"])(
    "keeps preparation pending while the current %s is missing or replaced",
    async (selector) => {
      const markup =
        '<section><button>Check in</button><div><input type="hidden" name="cf-turnstile-response"></div></section>'
      document.body.innerHTML = markup
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "rehydrated-inline-prepare",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      document.querySelector(selector)!.remove()
      await vi.advanceTimersByTimeAsync(250)
      expect(response).not.toHaveBeenCalled()
      document.body.innerHTML = markup
      await vi.advanceTimersByTimeAsync(250)
      expect(response).not.toHaveBeenCalled()
      document.querySelector<HTMLInputElement>("input")!.value = "completed"
      await vi.advanceTimersByTimeAsync(250)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    },
  )

  it("scopes a shadow-hosted challenge beside the default claim action", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><div><input type="hidden" name="cf-turnstile-response"></div></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "default-shadow-prepare",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.querySelector<HTMLInputElement>("input")!.value = "completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
  })

  it.each([
    { expectedUserId: "", siteType: SITE_TYPES.SUB2API },
    { expectedUserId: "target-user" },
    { siteType: SITE_TYPES.SUB2API },
  ])("rejects an incomplete claim identity binding (%j)", async (binding) => {
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "invalid-claim-identity",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        ...binding,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: false, reason: "identity_missing" }),
    )
    expect(claim).not.toHaveBeenCalled()
    expect(verifyAccountBrowserIdentity).not.toHaveBeenCalled()
  })

  it.each([
    "",
    '<div hidden><input type="hidden" name="cf-turnstile-response"></div>',
  ])(
    "does not infer inline verification from absent or hidden evidence (%j)",
    async (markup) => {
      document.body.innerHTML = `<section><button id="checkin">Check in</button>${markup}</section>`
      const claim = vi.fn()
      document.querySelector("button")!.addEventListener("click", claim)
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "unconfirmed-inline-widget",
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(3_000)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({ success: true, clicked: false }),
      )
      expect(claim).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).not.toHaveBeenCalled()
    },
  )

  it.each(["other-user", null, "target-user"])(
    "checks the current account after waiting for the claim control (%s)",
    async (currentUser) => {
      document.body.innerHTML = "<section></section>"
      vi.mocked(verifyAccountBrowserIdentity).mockResolvedValue(currentUser)
      const response = vi.fn()
      const claim = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "identity-at-click",
          expectedUserId: "target-user",
          siteType: SITE_TYPES.SUB2API,
          url: "https://example.invalid/check-in",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
            targetWaitMs: 2_000,
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(500)
      expect(verifyAccountBrowserIdentity).not.toHaveBeenCalled()
      document.querySelector("section")!.innerHTML =
        '<button id="checkin">Check in</button>'
      document.querySelector("button")!.addEventListener("click", claim)
      await vi.advanceTimersByTimeAsync(3_000)
      expect(verifyAccountBrowserIdentity).toHaveBeenCalledWith({
        siteType: SITE_TYPES.SUB2API,
        url: "https://example.invalid/check-in",
        fresh: true,
      })
      expect(claim).toHaveBeenCalledTimes(currentUser === "target-user" ? 1 : 0)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining(
          currentUser === "target-user"
            ? { success: true, clicked: true }
            : {
                success: false,
                reason: currentUser ? "identity_mismatch" : "identity_missing",
              },
        ),
      )
    },
  )

  it("keeps a replacement inline challenge pending until its current response completes", async () => {
    document.body.innerHTML =
      '<section><button id="checkin">Check in</button><div><input type="hidden" name="cf-turnstile-response"></div></section>'
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "replacement-inline-prepare",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    const field = document.querySelector<HTMLInputElement>("input")!
    const replacement = field.cloneNode() as HTMLInputElement
    field.replaceWith(replacement)
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()
    expect(claim).not.toHaveBeenCalled()

    replacement.value = "replacement-verification-completed"
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
    expect(claim).not.toHaveBeenCalled()
  })

  it("prepares the default action after visible verification without clicking", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="cf-turnstile"></div>',
    )
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "default-inline-prepare",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    expect(claim).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()

    document.querySelector(".cf-turnstile")!.remove()
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
    expect(claim).not.toHaveBeenCalled()
  })

  it("uses the disabled claim control to find the inline challenge that enables it", async () => {
    document.body.innerHTML =
      '<section><button id="checkin" disabled>Check in</button><input type="hidden" name="cf-turnstile-response"></section>'
    const button = document.querySelector("button")!
    const claim = vi.fn()
    button.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "inline-gated-action",
        waitForVerificationBeforeClick: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
          targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(claim).not.toHaveBeenCalled()
    document.querySelector("input")!.value = "completed"
    button.disabled = false
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claim).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ clicked: true }),
    )
  })

  it("prepares completed inline verification without consuming the claim click", async () => {
    document.body.innerHTML =
      '<section><button id="checkin">Check in</button><div><input type="hidden" name="cf-turnstile-response" value="completed"></div></section>'
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "inline-prepare",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(0)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, clicked: false }),
    )
    expect(claim).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("still reminds for verification opened by the claim button after preparation", async () => {
    const claim = vi.fn(() =>
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      ),
    )
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "postclick-after-preparation",
        waitForVerificationBeforeClick: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(16_000)
    expect(claim).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.querySelector(".cf-turnstile")!.remove()
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ clicked: true }),
    )
  })
  it("does not click when an inline challenge times out", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div class="cf-turnstile"></div>',
    )
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "inline-timeout",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(140_000)
    expect(claim).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it("reminds for inline verification before dispatching the native claim once", async () => {
    document.body.innerHTML =
      '<section><button id="checkin">Check in</button><div><div></div><input type="hidden" name="cf-turnstile-response" value=""></div></section>'
    const claim = vi.fn()
    document.querySelector("button")!.addEventListener("click", claim)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "inline-verification",
        waitForVerificationBeforeClick: true,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(claim).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.querySelector<HTMLInputElement>("input")!.value =
      "native-verification-completed"
    await vi.advanceTimersByTimeAsync(3_000)
    expect(claim).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ clicked: true }),
    )
  })

  it("gives the user two minutes to open a delivered reminder", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "notice-reaction-time",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    await vi.dynamicImportSettled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(110_000)
    const endedBeforeTwoMinutes = response.mock.calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(endedBeforeTwoMinutes).toBe(0)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it.each([0, 110_000])(
    "switches to one full minute after opening a reminder %s ms later",
    async (delay) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div class="cf-turnstile"></div>',
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "opened-operation-time",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      await vi.dynamicImportSettled()
      await vi.advanceTimersByTimeAsync(delay)
      const listener = vi.mocked(onRuntimeMessage).mock.calls.at(-1)![0]
      const opened = {
        action: RuntimeActionIds.ContentVerificationAssistOpened,
        requestId: "opened-operation-time",
      }
      listener(opened, {}, vi.fn())
      await vi.advanceTimersByTimeAsync(30_000)
      listener(opened, {}, vi.fn())
      await vi.advanceTimersByTimeAsync(29_000)
      const endedBeforeOneMinute = response.mock.calls.length
      await vi.advanceTimersByTimeAsync(1_250)
      expect(endedBeforeOneMinute).toBe(0)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "required", provider: "turnstile" },
        }),
      )
    },
  )

  it.each([
    [TURNSTILE_MESSAGE_EVENTS.Init, false],
    [TURNSTILE_MESSAGE_EVENTS.InteractiveBegin, true],
    [TURNSTILE_MESSAGE_EVENTS.InteractiveBegin, false],
  ] as const)(
    "uses Turnstile %s state for native-page reminders with assistance %s",
    async (event, allowManualVerification) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          '<iframe id="cf-chl-widget-native" src="https://challenges.cloudflare.com/turnstile/widget"></iframe>',
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "native-interaction",
          allowManualVerification,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(0)
      emitTurnstileEvent(document.querySelector("iframe")!, event, "native")
      await vi.advanceTimersByTimeAsync(
        event === TURNSTILE_MESSAGE_EVENTS.Init ? 13_000 : 250,
      )
      if (
        !allowManualVerification &&
        event === TURNSTILE_MESSAGE_EVENTS.InteractiveBegin
      ) {
        expect(sendRuntimeMessage).not.toHaveBeenCalled()
        expect(response).toHaveBeenCalledWith(
          expect.objectContaining({
            clicked: true,
            verification: { status: "required", provider: "turnstile" },
          }),
        )
        return
      }
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(
        event === TURNSTILE_MESSAGE_EVENTS.Init ? 0 : 1,
      )
      expect(response).not.toHaveBeenCalled()
      document.querySelector("iframe")!.remove()
      await vi.advanceTimersByTimeAsync(250)
    },
  )

  it("waits for a configured grant control during inspection without dispatching it", async () => {
    document.body.innerHTML = "<main></main>"
    const reply = vi.fn()
    handleInspectCheckinPage(
      {
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#grant",
          targetWaitMs: 2_000,
        },
      },
      reply,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(reply).not.toHaveBeenCalled()

    const button = document.createElement("button")
    button.id = "grant"
    const click = vi.fn()
    button.addEventListener("click", click)
    document.querySelector("main")!.append(button)
    await vi.advanceTimersByTimeAsync(250)
    expect(reply).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, hasTarget: true }),
    )
    expect(click).not.toHaveBeenCalled()
  })

  it("returns unusable evidence when the document cannot be inspected", () => {
    const query = vi
      .spyOn(document, "querySelectorAll")
      .mockImplementation(() => {
        throw new Error("Document was replaced")
      })
    const reply = vi.fn()
    try {
      handleInspectCheckinPage({}, reply)
      expect(reply).toHaveBeenCalledWith({
        success: false,
        hasTarget: false,
        candidates: [],
      })
    } finally {
      query.mockRestore()
    }
  })

  it.each(["disabled", "checked", "hidden"])(
    "leaves a %s verification control to manual completion",
    async (attribute) => {
      const activate = vi.fn()
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          `<altcha-widget><div class="altcha" data-state="unverified"><input type="checkbox" ${attribute}></div></altcha-widget>`,
        )
        document.querySelector("input")!.addEventListener("click", activate)
      })
      const reply = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "manual-control",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        reply,
      )
      await vi.advanceTimersByTimeAsync(134_000)
      expect(activate).not.toHaveBeenCalled()
      expect(reply).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "required", provider: "altcha" },
        }),
      )
    },
  )

  it("requires manual assistance when a native action reveals multiple ALTCHA widgets", async () => {
    const activate = vi.fn()
    document.querySelector("button")!.addEventListener("click", () => {
      for (let index = 0; index < 2; index++) {
        const widget = document.createElement("altcha-widget")
        widget.innerHTML =
          '<div class="altcha" data-state="unverified"><input type="checkbox"></div>'
        widget.querySelector("input")!.addEventListener("click", activate)
        document.body.append(widget)
      }
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "ambiguous-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(134_000)
    expect(activate).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "required", provider: "altcha" },
      }),
    )
  })
  it("requires manual completion of ALTCHA widgets that appear during hydration", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        "<altcha-widget></altcha-widget>",
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "delayed-ambiguous-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    const firstWidget = document.querySelector("altcha-widget")!
    firstWidget.innerHTML =
      '<div class="altcha" data-state="unverified"><input type="checkbox"></div>'
    const secondWidget = firstWidget.cloneNode(true) as Element
    document.body.append(secondWidget)
    const activate = vi.fn()
    for (const widget of [firstWidget, secondWidget]) {
      widget.querySelector("input")!.addEventListener("click", activate)
    }
    await vi.advanceTimersByTimeAsync(13_000)
    expect(activate).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()

    firstWidget.querySelector(".altcha")!.setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(250)
    expect(response).not.toHaveBeenCalled()
    secondWidget
      .querySelector(".altcha")!
      .setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "altcha" },
      }),
    )
    expect(activate).not.toHaveBeenCalled()
  })

  it("does not automatically retry ALTCHA when the page replaces the activated widget", async () => {
    const activate = vi.fn()
    document.querySelector("button")!.addEventListener("click", () => {
      const widget = document.createElement("altcha-widget")
      widget.innerHTML =
        '<div class="altcha" data-state="unverified"><input type="checkbox"></div>'
      widget.querySelector("input")!.addEventListener("click", () => {
        activate()
        const replacement = widget.cloneNode(true) as Element
        replacement.querySelector<HTMLInputElement>("input")!.checked = false
        replacement.addEventListener("click", activate)
        widget.replaceWith(replacement)
      })
      document.body.append(widget)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "replaced-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(activate).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    document.querySelector(".altcha")!.setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(250)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "altcha" },
      }),
    )
  })

  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    document.body.innerHTML = '<button id="checkin">签到</button>'
    globalThis.__aahTurnstilePreTriggerState = undefined
  })
  afterEach(() => vi.useRealTimers())

  it.each(["verifying", "error", "expired", "unverified"])(
    "keeps ALTCHA %s pending without repeating activation or trusting an unrelated proof",
    async (state) => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<altcha-widget><div class="altcha" data-state="verified"><input name="altcha" value="other-proof"></div></altcha-widget>',
      )
      const activate = vi.fn()
      document.querySelector("button")!.addEventListener("click", () => {
        const widget = document.createElement("altcha-widget")
        widget.id = "active-altcha"
        widget.innerHTML =
          '<div class="altcha" data-state="unverified"><input type="checkbox"><input type="hidden" name="altcha"></div>'
        widget.querySelector("input")!.addEventListener("click", () => {
          activate()
          widget.querySelector(".altcha")!.setAttribute("data-state", state)
        })
        document.body.append(widget)
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: `pending-altcha-${state}`,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(134_000)
      expect(activate).toHaveBeenCalledOnce()
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(
        state === "verifying" ? 0 : 1,
      )
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "required", provider: "altcha" },
        }),
      )
    },
  )

  it("keeps a delayed ALTCHA proof quiet until it completes automatically", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        "<altcha-widget></altcha-widget>",
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "delayed-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    const widget = document.querySelector("altcha-widget")!
    widget.innerHTML =
      '<div class="altcha" data-state="verifying"><input type="checkbox" disabled></div>'
    const activate = vi.fn()
    widget.querySelector("input")!.addEventListener("click", activate)
    await vi.advanceTimersByTimeAsync(5_000)
    expect(response).not.toHaveBeenCalled()
    expect(activate).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
    widget.querySelector(".altcha")!.setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "altcha" },
      }),
    )
  })

  it.each([
    '<script src="https://cdn.example/altcha.js"></script>',
    '<section hidden><altcha-widget><div class="altcha" data-state="unverified"><input type="checkbox"></div></altcha-widget></section>',
  ])("ignores inactive ALTCHA evidence: %s", async (html) => {
    document
      .querySelector("button")!
      .addEventListener("click", () =>
        document.body.insertAdjacentHTML("beforeend", html),
      )
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "inactive-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ verification: { status: "not_present" } }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("gives a challenge without interaction signals the automatic grace period before requesting help", async () => {
    const requestAssist = vi.fn(() => false)
    const pending = waitForVerificationCompletion(
      { provider: PAGE_VERIFICATION_PROVIDERS.Image, isPending: () => true },
      { requestAssist },
    )
    await vi.advanceTimersByTimeAsync(TURNSTILE_DEFAULT_WAIT_TIMEOUT_MS - 1)
    expect(requestAssist).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(501)
    expect(requestAssist).toHaveBeenCalledOnce()
    await expect(pending).resolves.toEqual({
      status: "required",
      provider: "image",
    })
  })

  it("starts only the new Cap widget and keeps waiting while the site verifies", async () => {
    const unrelated = document.createElement("cap-widget")
    const markup =
      '<div class="captcha"><div class="captcha-trigger" role="button" part="trigger"></div></div>'
    const other = vi.fn()
    unrelated.attachShadow({ mode: "open" }).innerHTML = markup
    unrelated
      .shadowRoot!.querySelector("[role=button]")!
      .addEventListener("click", other)
    document.body.append(unrelated)
    const widget = document.createElement("cap-widget")
    const root = widget.attachShadow({ mode: "open" })
    const activate = vi.fn(() => {
      root.querySelector(".captcha")!.setAttribute("data-state", "verifying")
    })
    document.querySelector("button")!.addEventListener("click", () => {
      const dialog = document.createElement("dialog")
      dialog.open = true
      dialog.append(widget)
      document.body.append(dialog)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-cap",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(widget.isConnected).toBe(true)
    root.innerHTML = markup
    root.querySelector("[role=button]")!.addEventListener("click", activate)
    await vi.advanceTimersByTimeAsync(13_000)
    expect(activate).toHaveBeenCalledOnce()
    expect(other).not.toHaveBeenCalled()
    expect(response).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
    root.querySelector(".captcha")!.setAttribute("data-state", "done")
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: true,
        verification: { status: "completed", provider: "cap" },
      }),
    )
  })

  it("reports a failed Cap check promptly without activating the replacement", async () => {
    const retry = vi.fn()
    const createWidget = (onClick: () => void) => {
      const widget = document.createElement("cap-widget")
      const root = widget.attachShadow({ mode: "open" })
      root.innerHTML =
        '<div class="captcha"><div class="captcha-trigger" role="button"></div></div>'
      root.querySelector("[role=button]")!.addEventListener("click", onClick)
      return widget
    }
    const replacement = createWidget(retry)
    const initial = createWidget(() => initial.replaceWith(replacement))
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.append(initial)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "cap-error",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
        allowManualVerification: false,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(500)
    expect(replacement.isConnected).toBe(true)
    expect(response).not.toHaveBeenCalled()
    replacement
      .shadowRoot!.querySelector(".captcha")!
      .setAttribute("data-state", "error")
    await vi.advanceTimersByTimeAsync(500)
    expect(retry).not.toHaveBeenCalled()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "required", provider: "cap" },
      }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("ends the Cap processing wait after an error when no reminder was delivered", async () => {
    const baseline = pageVerification.capturePageVerificationBaseline()
    const widget = document.createElement("cap-widget")
    const root = widget.attachShadow({ mode: "open" })
    root.innerHTML = '<div class="captcha" data-state="verifying"></div>'
    document.body.append(widget)
    const requestAssist = vi.fn(() => false)
    const response = vi.fn()
    void pageVerification
      .waitForPageVerification({ baseline, requestAssist })
      .then(response)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(requestAssist).not.toHaveBeenCalled()
    root.querySelector(".captcha")!.setAttribute("data-state", "error")
    await vi.advanceTimersByTimeAsync(1_000)
    expect(requestAssist).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith({
      status: "required",
      provider: "cap",
    })
  })

  it("handles ALTCHA in open shadow DOM without page-world methods", async () => {
    let root: ShadowRoot
    const activate = vi.fn(() => {
      root.querySelector(".altcha")!.setAttribute("data-state", "verifying")
    })
    document.querySelector("button")!.addEventListener("click", () => {
      const widget = document.createElement("altcha-widget")
      root = widget.attachShadow({ mode: "open" })
      root.innerHTML =
        '<div class="altcha" data-state="unverified"><input type="checkbox"></div>'
      root.querySelector("input")!.addEventListener("click", activate)
      document.body.append(widget)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "shadow-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    expect(activate).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    root!.querySelector(".altcha")!.setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "altcha" },
      }),
    )
  })

  it("starts native ALTCHA proof of work once and waits for its verified state", async () => {
    const activate = vi.fn()
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<altcha-widget><div class="altcha" data-state="unverified"><input type="checkbox"><input type="hidden" name="altcha"></div></altcha-widget>',
      )
      document
        .querySelector<HTMLInputElement>('input[type="checkbox"]')!
        .addEventListener("click", () => {
          activate()
          document
            .querySelector(".altcha")!
            .setAttribute("data-state", "verifying")
        })
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-altcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    expect(activate).toHaveBeenCalledOnce()
    expect(response).not.toHaveBeenCalled()
    document.querySelector(".altcha")!.setAttribute("data-state", "verified")
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "altcha" },
      }),
    )
    expect(activate).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("waits for the PM-API wallet button to render before dispatching one click", async () => {
    document.body.innerHTML = '<main id="wallet"></main>'
    const response = vi.fn()
    const click = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "pmapi-loading-wallet",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#ckBtn:not(:disabled)",
          targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
          throttle: { maxAttempts: 1 },
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    expect(response).not.toHaveBeenCalled()
    document.querySelector("main")!.innerHTML =
      '<button id="ckBtn" disabled>加载中</button>'
    document.querySelector("button")!.addEventListener("click", click)
    await vi.advanceTimersByTimeAsync(1_000)
    expect(click).not.toHaveBeenCalled()
    const button = document.querySelector("button")!
    button.textContent = "立即签到"
    button.disabled = false
    await vi.advanceTimersByTimeAsync(5_000)
    expect(click).toHaveBeenCalledOnce()
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: "clicked", clicked: true }),
    )
    await vi.advanceTimersByTimeAsync(20_000)
    expect(click).toHaveBeenCalledOnce()
  })

  it("ends the target wait without clicking if the wallet never becomes ready", async () => {
    document.body.innerHTML = '<button id="ckBtn" disabled>加载中</button>'
    const click = vi.fn()
    document.querySelector("button")!.addEventListener("click", click)
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "pmapi-wallet-timeout",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#ckBtn:not(:disabled)",
          targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
          throttle: { maxAttempts: 1 },
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(9_999)
    expect(response).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ status: "target_not_found", clicked: false }),
    )
    document.querySelector("button")!.disabled = false
    await vi.advanceTimersByTimeAsync(20_000)
    expect(click).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("ignores a dashboard captcha card until it is shown", () => {
    document.body.innerHTML =
      '<div role="dialog" class="dash-turnstile-modal"><div class="captcha-wrapper"><button class="captcha-card" hidden>点击验证</button></div></div>'
    expect(pageVerification.hasPageVerification()).toBe(false)
    document.querySelector("button")!.hidden = false
    expect(pageVerification.hasPageVerification()).toBe(true)
  })

  it("keeps the dashboard open for the user to complete the native captcha card", async () => {
    document.body.innerHTML = "<main></main>"
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "dashboard-verification",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: ".checkin-banner__cta:not(:disabled)",
          targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
          throttle: { maxAttempts: 1 },
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    document.querySelector("main")!.innerHTML =
      '<button class="checkin-banner__cta">立即签到</button>'
    const click = vi.fn(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div role="dialog" class="dash-turnstile-modal"><div class="captcha-wrapper"><button class="captcha-card">点击验证</button></div></div>',
      )
    })
    document.querySelector("button")!.addEventListener("click", click)
    await vi.advanceTimersByTimeAsync(14_000)
    expect(click).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "dashboard-verification",
    })
    expect(response).not.toHaveBeenCalled()
    document.querySelector(".dash-turnstile-modal")!.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "interactive" },
      }),
    )
  })

  it("uses the existing verification reminder after clicking a delayed wallet button", async () => {
    document.body.innerHTML = "<main></main>"
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "pmapi-delayed-captcha",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#ckBtn:not(:disabled)",
          targetWaitMs: CHECKIN_PAGE_ACTION_TARGET_MAX_WAIT_MS,
          throttle: { maxAttempts: 1 },
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(1_000)
    document.querySelector("main")!.innerHTML =
      '<button id="ckBtn">立即签到</button>'
    const click = vi.fn(() => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="captcha-panel"><canvas></canvas><input type="range"></div>',
      )
    })
    document.querySelector("button")!.addEventListener("click", click)
    await vi.advanceTimersByTimeAsync(14_000)
    expect(click).toHaveBeenCalledOnce()
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "pmapi-delayed-captcha",
    })
    expect(response).not.toHaveBeenCalled()
    document.querySelector(".captcha-panel")!.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "interactive" },
      }),
    )
  })

  it.each([
    '<section><div id="new-widget" class="cf-turnstile"><input id="new-response" name="cf-turnstile-response"></div></section>',
    '<section><iframe id="new-widget" src="https://challenges.cloudflare.com/widget"></iframe><input id="new-response" name="cf-turnstile-response"></section>',
  ])(
    "does not consume another widget's response as completion: %s",
    async (html) => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<form><div class="cf-turnstile"><input name="cf-turnstile-response" value="old-token"></div></form>',
      )
      document.querySelector("button")!.addEventListener("click", () => {
        if (!document.querySelector("#new-widget"))
          document.body.insertAdjacentHTML("beforeend", html)
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "scoped-token",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(response).not.toHaveBeenCalled()
      expect(sendRuntimeMessage).toHaveBeenCalledOnce()
      document.querySelector<HTMLInputElement>("#new-response")!.value =
        "new-token"
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "completed", provider: "turnstile" },
        }),
      )
    },
  )

  it("returns a verification result when displaying the reminder fails", async () => {
    vi.mocked(showTurnstileManualAssistToast).mockRejectedValueOnce(
      new Error("UI unavailable"),
    )
    document
      .querySelector("button")!
      .addEventListener("click", () =>
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div class="cf-turnstile"></div>',
        ),
      )
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "failed-reminder",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it("detects a pre-rendered widget when the click makes it visible", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<div hidden><div class="cf-turnstile"></div></div>',
    )
    document
      .querySelector("button")!
      .addEventListener("click", () =>
        document.querySelector("[hidden]")?.removeAttribute("hidden"),
      )
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "revealed-vendor",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.querySelector(".cf-turnstile")!.setAttribute("hidden", "")
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it("ignores an unchanged vendor widget from an unrelated form", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form><div class="cf-turnstile"></div></form>',
    )
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "existing-vendor",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ verification: { status: "not_present" } }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("finishes observing the new widget when it closes while an unrelated widget remains", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form id="shared-form"><div class="cf-turnstile"><input name="cf-turnstile-response" value="unrelated-token"></div></form>',
    )
    document.querySelector("button")!.addEventListener("click", () => {
      if (!document.querySelector("#new-widget"))
        document
          .querySelector("#shared-form")!
          .insertAdjacentHTML(
            "beforeend",
            '<div id="new-widget" class="cf-turnstile"></div>',
          )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "closed-vendor",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    document.querySelector("#new-widget")!.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it.each([
    '<div hidden><div class="cf-turnstile"></div></div>',
    '<textarea name="g-recaptcha-response" hidden></textarea>',
    '<div class="grecaptcha-badge"><iframe src="https://www.google.com/recaptcha/api2/anchor?size=invisible"></iframe></div>',
    '<div class="h-captcha" data-size="invisible"></div>',
  ])("ignores non-actionable vendor evidence: %s", async (html) => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML("beforeend", html)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "hidden-vendor",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ verification: { status: "not_present" } }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it.each(["another-request", "bounded-open"])(
    "isolates and bounds reminder extension: %s",
    async (openedRequestId) => {
      document.querySelector("button")!.addEventListener("click", () => {
        if (!document.querySelector(".cf-turnstile"))
          document.body.insertAdjacentHTML(
            "beforeend",
            '<div class="cf-turnstile"></div>',
          )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "bounded-open",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      await vi.dynamicImportSettled()
      await vi.advanceTimersByTimeAsync(110_000)
      const listener = vi.mocked(onRuntimeMessage).mock.calls.at(-1)![0]
      listener(
        {
          action: RuntimeActionIds.ContentVerificationAssistOpened,
          requestId: openedRequestId,
        },
        {},
        vi.fn(),
      )
      await vi.advanceTimersByTimeAsync(20_000)
      if (openedRequestId === "another-request") {
        expect(response).toHaveBeenCalledWith(
          expect.objectContaining({
            verification: { status: "required", provider: "turnstile" },
          }),
        )
      } else {
        expect(response).not.toHaveBeenCalled()
        listener(
          {
            action: RuntimeActionIds.ContentVerificationAssistOpened,
            requestId: openedRequestId,
          },
          {},
          vi.fn(),
        )
        await vi.advanceTimersByTimeAsync(41_000)
        expect(response).toHaveBeenCalledWith(
          expect.objectContaining({
            verification: { status: "required", provider: "turnstile" },
          }),
        )
      }
    },
  )

  it("gives a full manual window after opening a late reminder and removes its listener", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "late-open",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    await vi.dynamicImportSettled()
    await vi.advanceTimersByTimeAsync(34_000)
    const listener = vi.mocked(onRuntimeMessage).mock.calls.at(-1)?.[0]
    expect(listener).toBeDefined()
    listener!(
      {
        action: RuntimeActionIds.ContentVerificationAssistOpened,
        requestId: "late-open",
      },
      {},
      vi.fn(),
    )
    await vi.advanceTimersByTimeAsync(30_000)
    expect(response).not.toHaveBeenCalled()
    document
      .querySelectorAll(".cf-turnstile")
      .forEach((element) => element.remove())
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
    expect(
      vi.mocked(onRuntimeMessage).mock.results.at(-1)?.value,
    ).toHaveBeenCalledOnce()
  })

  it.each([
    '<section><h2>图形验证码</h2><canvas></canvas><input aria-label="请输入图片中的字符"></section>',
    '<section><h2>Captcha</h2><p>Type the characters in the image</p><canvas></canvas><input placeholder="Type the characters in the image"></section>',
    "<section><h2>Captcha</h2><p>Type the characters in the image</p><canvas></canvas><input></section>",
    '<div role="dialog"><h2>Security verification</h2><p>Drag the slider to complete the puzzle</p><canvas></canvas><div role="slider" tabindex="0"></div></div>',
    '<div role="dialog"><p>Select the matching shapes in the image in order</p><div role="group" tabindex="0"><img src="challenge.png" alt="Challenge"></div></div>',
    '<form><img src="/captcha/image"><label for="answer">验证码</label><input id="answer"></form>',
  ])(
    "recognizes verification semantics without vendor classes: %s",
    async (html) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML("beforeend", html)
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "native-generic",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(1)
      expect(response).not.toHaveBeenCalled()
      document.querySelector("section, [role=dialog], form")!.remove()
      await vi.advanceTimersByTimeAsync(500)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: expect.objectContaining({ status: "completed" }),
        }),
      )
    },
  )

  it.each([
    '<section><h2>Image editor</h2><p>Select image to upload</p><img src="preview.png"><button>Upload</button></section>',
    '<form><img src="logo.png" alt="Site logo"><input autocomplete="one-time-code" placeholder="Email verification code"><button>Verify</button></form>',
    '<section><h2>Image editor</h2><canvas></canvas><input type="range"><button>Rotate</button></section>',
    '<div role="dialog"><h2>Human verification required</h2><img src="logo.png" alt="Site logo"><button>Continue</button></div>',
    '<div role="dialog"><img src="logo.png" alt="Site logo"><input placeholder="Email verification code"></div>',
    '<div role="dialog"><h2>Check-in verification</h2><p role="alert">Neither today nor yesterday has usage exceeding 0.4 credits.</p></div>',
    '<div role="dialog"><div class="captcha-panel">Loading verification</div></div>',
    '<div role="dialog" hidden><img src="captcha.png" alt="验证码"><input placeholder="请输入验证码"></div>',
    '<div role="dialog" style="display:none"><div class="captcha-panel"><canvas></canvas></div></div>',
  ])(
    "does not request intervention without an active challenge: %s",
    async (html) => {
      document.body.insertAdjacentHTML("beforeend", html)
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "native-no-challenge",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(3_000)
      expect(sendRuntimeMessage).not.toHaveBeenCalled()
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "not_present" },
        }),
      )
    },
  )

  it.each([
    '<div class="captcha-panel captcha-click"><div class="gc-picture" style="background-image:url(test.png)"></div></div>',
    '<div class="captcha-panel"><canvas></canvas><input type="range"></div>',
    '<div class="geetest_panel"><canvas></canvas></div>',
  ])(
    "requests intervention for an interactive image challenge: %s",
    async (html) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML(
          "beforeend",
          `<div role="dialog">${html}</div>`,
        )
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: "native-interactive",
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(120_000)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "required", provider: "interactive" },
        }),
      )
    },
  )

  it("requests intervention for an image captcha and does not treat typed text as completion", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div role="dialog"><img src="data:image/png;base64,AA" alt="Verification Code"><input placeholder="Please enter verification code"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-image",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "native-image",
    })
    ;(document.querySelector("input") as HTMLInputElement).value = "ABCD"
    await vi.advanceTimersByTimeAsync(1_000)
    expect(response).not.toHaveBeenCalled()
    document.querySelector('[role="dialog"]')!.remove()
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "image" },
      }),
    )
  })

  it("notifies for a challenge rendered after the click and waits for completion", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      setTimeout(() => {
        document.body.insertAdjacentHTML(
          "beforeend",
          '<div class="cf-turnstile"><input name="cf-turnstile-response"></div>',
        )
      }, 500)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-delayed",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "native-delayed",
    })
    expect(response).not.toHaveBeenCalled()
    ;(document.querySelector("input") as HTMLInputElement).value =
      "solved-token"
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        success: true,
        clicked: true,
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it("waits for the default response field revealed by a new Turnstile dialog", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<form><input type="hidden" name="cf-turnstile-response" value="previous-response"></form><dialog hidden><div id="widget-host"></div><input type="hidden" name="cf-turnstile-response"></dialog>',
    )
    const dialog = document.querySelector("dialog")!
    dialog
      .querySelector("#widget-host")!
      .attachShadow({ mode: "closed" }).innerHTML =
      '<iframe src="https://challenges.cloudflare.com/widget"></iframe>'
    document.querySelector("button")!.addEventListener("click", () => {
      dialog.hidden = false
      dialog.setAttribute("open", "")
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-turnstile-dialog",
        trigger: { kind: TURNSTILE_PRE_TRIGGER_KINDS.CheckinButton },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).not.toHaveBeenCalled()
    expect(sendRuntimeMessage).toHaveBeenCalledOnce()
    document.body.insertAdjacentHTML(
      "beforeend",
      '<dialog open><input type="hidden" name="cf-turnstile-response"></dialog>',
    )
    dialog.querySelector("input")!.value = "completed-native-response"
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it.each([
    [
      "recaptcha",
      '<div class="g-recaptcha"><textarea name="g-recaptcha-response"></textarea></div>',
    ],
    [
      "hcaptcha",
      '<div class="h-captcha"><textarea name="h-captcha-response"></textarea></div>',
    ],
  ])(
    "keeps an unresolved %s challenge classified as requiring verification",
    async (provider, html) => {
      document.querySelector("button")!.addEventListener("click", () => {
        document.body.insertAdjacentHTML("beforeend", html)
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: `native-${provider}`,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector: "#checkin",
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(14_000)
      await vi.dynamicImportSettled()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(response).toHaveBeenCalledWith(
        expect.objectContaining({
          verification: { status: "required", provider },
        }),
      )
      expect(sendRuntimeMessage).toHaveBeenCalledTimes(1)
    },
  )

  it("does not notify just because a captcha script was loaded", async () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script>',
    )
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-script-only",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(3_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({ verification: { status: "not_present" } }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("returns for status readback when the native callback consumes the token and removes its widget", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
      setTimeout(() => document.querySelector(".cf-turnstile")!.remove(), 1_000)
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-callback",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(2_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
    expect(sendRuntimeMessage).not.toHaveBeenCalled()
  })

  it("keeps polling while presentation is queued and gives the user a full manual wait", async () => {
    vi.mocked(sendRuntimeMessage).mockImplementationOnce(
      () =>
        new Promise((resolve) =>
          setTimeout(() => resolve({ presented: true }), 30_000),
        ),
    )
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"><input name="cf-turnstile-response"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-queued",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(50_000)
    expect(response).not.toHaveBeenCalled()
    ;(document.querySelector("input") as HTMLInputElement).value =
      "solved-after-queue"
    await vi.advanceTimersByTimeAsync(500)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "completed", provider: "turnstile" },
      }),
    )
  })

  it("stops after the quiet attempt when reminder delivery is declined", async () => {
    vi.mocked(sendRuntimeMessage).mockResolvedValueOnce({ presented: false })
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-quiet",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(14_000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it("requests assistance when a poll runs just after the automatic deadline", async () => {
    document.querySelector("button")!.addEventListener("click", () => {
      document.body.insertAdjacentHTML(
        "beforeend",
        '<div class="cf-turnstile"></div>',
      )
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "native-late-poll",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(11_750)
    vi.setSystemTime(Date.now() + 1_000)
    await vi.advanceTimersByTimeAsync(500)
    expect(sendRuntimeMessage).toHaveBeenCalledWith({
      action: RuntimeActionIds.TurnstileRequestUserAssist,
      requestId: "native-late-poll",
    })
    document.querySelector(".cf-turnstile")!.remove()
    await vi.advanceTimersByTimeAsync(500)
  })

  it("prepares a generic check-in button after the page status probe recovers", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>'
    let reads = 0
    vi.mocked(sendRuntimeMessage).mockImplementation(async (message: any) => {
      if (message?.action === RuntimeActionIds.TurnstileReadPageApi) {
        if (++reads === 1) throw new Error("unavailable")
        return { success: true, hasToken: true }
      }
      return { presented: true }
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "generic-status",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(5000)
    expect(response).toHaveBeenCalledWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: [],
    })
    expect(reads).toBeGreaterThan(1)
  })

  it("accepts an already verified page without asking for assistance", async () => {
    document.body.innerHTML =
      '<section><button>Check in</button><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>'
    vi.mocked(sendRuntimeMessage).mockResolvedValue({
      success: true,
      hasToken: true,
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "verified-page",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(5000)
    expect(response).toHaveBeenCalledWith({
      success: true,
      clicked: false,
      preparedVerificationProviders: [],
    })
    expect(sendRuntimeMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.TurnstileReadPageApi,
        statusOnly: true,
      }),
    )
  })

  it("reports expired page-only verification when the prepared button becomes disabled", async () => {
    document.body.innerHTML =
      '<section id="checkin"><header><button disabled>Check in</button></header><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>'
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        preparedVerificationProviders: [],
        requestId: "expired-verification",
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin header button",
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(15000)
    expect(response).toHaveBeenCalledWith(
      expect.objectContaining({
        clicked: false,
        verification: { status: "required", provider: "turnstile" },
      }),
    )
  })

  it.each([
    [
      "stellaisle",
      "#checkin header button",
      '<section id="checkin"><header><button disabled>签到</button></header><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>',
    ],
    [
      "loxo",
      'button[data-testid="check-in-button"]',
      '<section><button data-testid="check-in-button" disabled>Check in</button><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>',
    ],
  ])(
    "waits for a closed-shadow Turnstile through page verification status before preparing the native action (%s)",
    async (_label, selector, markup) => {
      document.body.innerHTML = markup
      let verified = false
      const pageReads: Array<Record<string, unknown>> = []
      vi.mocked(sendRuntimeMessage).mockImplementation(async (message: any) => {
        if (message?.action === RuntimeActionIds.TurnstileReadPageApi) {
          pageReads.push(message)
          return { success: true, hasToken: verified }
        }
        return { presented: true }
      })
      const response = vi.fn()
      handleTriggerCheckinPageAction(
        {
          requestId: `closed-shadow-turnstile-${selector}`,
          waitForVerificationBeforeClick: true,
          prepareOnly: true,
          trigger: {
            kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
            selector,
            targetWaitMs: 10_000,
          },
        },
        response,
      )
      await vi.advanceTimersByTimeAsync(5_000)
      expect(response).not.toHaveBeenCalled()

      verified = true
      document.querySelector<HTMLButtonElement>(selector)!.disabled = false
      await vi.advanceTimersByTimeAsync(1_000)
      expect(response).toHaveBeenCalledExactlyOnceWith({
        success: true,
        clicked: false,
        preparedVerificationProviders: [],
      })
      expect(pageReads.length).toBeGreaterThan(0)
      expect(
        pageReads.every(
          (message) => message.statusOnly === true && !("token" in message),
        ),
      ).toBe(true)
    },
  )

  it("reports closed-shadow Turnstile as required without asking for assistance when it is off", async () => {
    document.body.innerHTML =
      '<section id="checkin"><header><button disabled>签到</button></header><script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"></script></section>'
    const pageReads: Array<Record<string, unknown>> = []
    vi.mocked(sendRuntimeMessage).mockImplementation(async (message: any) => {
      if (message?.action === RuntimeActionIds.TurnstileReadPageApi) {
        pageReads.push(message)
        return { success: true, hasToken: false }
      }
      return { presented: true }
    })
    const response = vi.fn()
    handleTriggerCheckinPageAction(
      {
        requestId: "closed-shadow-turnstile-required",
        waitForVerificationBeforeClick: true,
        prepareOnly: true,
        allowManualVerification: false,
        trigger: {
          kind: TURNSTILE_PRE_TRIGGER_KINDS.ClickSelector,
          selector: "#checkin header button",
          targetWaitMs: 1_000,
        },
      },
      response,
    )
    await vi.advanceTimersByTimeAsync(15_000)
    expect(response).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        success: true,
        clicked: false,
        reason: "verificationRequired",
        verification: { status: "required", provider: "turnstile" },
      }),
    )
    expect(pageReads.every((message) => message.statusOnly === true)).toBe(true)
    expect(sendRuntimeMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({
        action: RuntimeActionIds.TurnstileRequestUserAssist,
      }),
    )
  })
})
