import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { AccountFormLayout } from "~/features/AccountManagement/components/AccountDialog/form/AccountFormLayout"
import { ACCOUNT_EDIT_SECTIONS } from "~/features/AccountManagement/components/AccountDialog/form/accountFormSections"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "~~/tests/test-utils/render"

vi.mock("~/hooks/useMediaQuery", () => ({
  useMediaQuery: () => false,
}))

async function renderScrollableForm(options?: { focusSection?: "check-in" }) {
  // jsdom has no Element.scrollTo; the form's own navigation calls it.
  const scrollTo = vi.fn()
  Element.prototype.scrollTo = scrollTo
  render(
    <div data-slot="modal-body">
      <AccountFormLayout continuous focusSection={options?.focusSection}>
        {ACCOUNT_EDIT_SECTIONS.map(({ id, title }) => (
          <section key={id} id={id} data-account-form-section>
            <h3 tabIndex={-1}>{title}</h3>
          </section>
        ))}
      </AccountFormLayout>
    </div>,
  )
  const navigation = await screen.findByRole("navigation")
  const scroller = navigation.closest<HTMLElement>('[data-slot="modal-body"]')!
  Object.defineProperties(scroller, {
    clientHeight: { value: 300 },
    scrollHeight: { value: 1000 },
  })
  return { scroller, scrollTo }
}

describe("AccountFormLayout navigation", () => {
  afterEach(() => vi.restoreAllMocks())

  it("focuses the site type selector and scrolls just enough to reveal it", async () => {
    const form = (focusSection?: "site-info") => (
      <div data-slot="modal-body">
        <AccountFormLayout continuous focusSection={focusSection}>
          <section id="account-form-site-info" data-account-form-section>
            <h3 tabIndex={-1}>Site</h3>
            <button type="button" data-site-type-trigger>
              Site type
            </button>
          </section>
        </AccountFormLayout>
      </div>
    )
    const view = render(form())
    const trigger = await screen.findByRole("button", { name: "Site type" })
    const scroller = trigger.closest<HTMLElement>('[data-slot="modal-body"]')!
    scroller.scrollTo = vi.fn()
    Object.defineProperties(scroller, {
      clientHeight: { value: 300 },
      scrollHeight: { value: 1000 },
    })
    vi.spyOn(scroller, "getBoundingClientRect").mockReturnValue({
      top: 0,
      bottom: 300,
    } as DOMRect)
    vi.spyOn(trigger, "getBoundingClientRect").mockReturnValue({
      bottom: 400,
    } as DOMRect)
    view.rerender(form("site-info"))
    expect(trigger).toHaveFocus()
    expect(scroller.scrollTo).toHaveBeenCalledWith(
      expect.objectContaining({ top: 112 }),
    )
  })

  it("selects an available section when the active login section disappears", async () => {
    Element.prototype.scrollTo = vi.fn()
    const form = (hasAccountLogin: boolean) => (
      <div data-slot="modal-body">
        <AccountFormLayout continuous hasAccountLogin={hasAccountLogin}>
          {ACCOUNT_EDIT_SECTIONS.filter(
            ({ id }) => hasAccountLogin || id !== "account-login-config",
          ).map(({ id, title }) => (
            <section key={id} id={id} data-account-form-section>
              <h3 tabIndex={-1}>{title}</h3>
            </section>
          ))}
        </AccountFormLayout>
      </div>
    )
    const view = render(form(true))
    const nav = await screen.findByRole("navigation")
    await userEvent.click(
      within(nav).getByRole("button", { name: "accountDialog:login.title" }),
    )
    expect(
      within(nav).getByRole("button", { name: "accountDialog:login.title" }),
    ).toHaveAttribute("aria-current", "location")
    view.rerender(form(false))
    await waitFor(() =>
      expect(nav.querySelector('[aria-current="location"]')).not.toBeNull(),
    )
  })

  it.each([false, true])(
    "scrolls to a section and focuses its heading (reduced motion: %s)",
    async (reducedMotion) => {
      vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
        matches: query === "(prefers-reduced-motion: reduce)" && reducedMotion,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
      const user = userEvent.setup()
      const { scroller, scrollTo } = await renderScrollableForm()
      const heading = screen.getByRole("heading", {
        name: "sections.accountAuth.title",
      })
      vi.spyOn(heading.parentElement!, "getBoundingClientRect").mockReturnValue(
        { top: 250 } as DOMRect,
      )
      await user.click(
        screen.getByRole("button", {
          name: "accountDialog:sections.accountAuth.title",
        }),
      )
      expect(scrollTo).toHaveBeenCalledWith({
        top: 238,
        behavior: reducedMotion ? "instant" : "smooth",
      })
      expect(heading).toHaveFocus()

      // A resize must preserve the explicit destination until manual input.
      fireEvent.resize(window)
      const navigation = screen.getByRole("navigation")
      expect(
        within(navigation).getByRole("button", {
          name: "accountDialog:sections.accountAuth.title",
        }),
      ).toHaveAttribute("aria-current", "location")
      scroller.scrollTop = 700
      fireEvent.wheel(scroller)
      fireEvent.scroll(scroller)
      expect(
        within(navigation).getByRole("button", {
          name: "accountDialog:sections.tagsAndNotes.title",
        }),
      ).toHaveAttribute("aria-current", "location")
    },
  )

  it("opens on a requested section and marks it as the destination", async () => {
    const { scrollTo } = await renderScrollableForm({
      focusSection: "check-in",
    })

    const navigation = screen.getByRole("navigation")
    await waitFor(() =>
      expect(
        within(navigation).getByRole("button", {
          name: "accountDialog:sections.checkInConfig.title",
        }),
      ).toHaveAttribute("aria-current", "location"),
    )
    expect(scrollTo).toHaveBeenCalled()
    expect(
      screen.getByRole("heading", {
        name: "sections.checkInConfig.title",
      }),
    ).toHaveFocus()
  })

  it("reveals the active directory button when it is clipped on either side", async () => {
    await renderScrollableForm()
    const navigation = screen.getByRole("navigation")
    const active = within(navigation).getByRole("button", {
      name: "accountDialog:sections.tagsAndNotes.title",
    })
    await waitFor(() =>
      expect(active).toHaveAttribute("aria-current", "location"),
    )
    navigation.scrollLeft = 100
    vi.spyOn(navigation, "getBoundingClientRect").mockReturnValue({
      left: 100,
      right: 300,
    } as DOMRect)
    const bounds = vi.spyOn(active, "getBoundingClientRect")
    // Browser rectangles move with horizontal scrolling. Keeping a clipped
    // rectangle fixed makes a repeated reveal scroll again under CI scheduling.
    bounds.mockImplementation(
      () =>
        ({
          left: 80 + 100 - navigation.scrollLeft,
          right: 180 + 100 - navigation.scrollLeft,
        }) as DOMRect,
    )
    fireEvent.resize(window)
    fireEvent.resize(window)
    expect(navigation.scrollLeft).toBe(80)
    bounds.mockImplementation(
      () =>
        ({
          left: 250 + 80 - navigation.scrollLeft,
          right: 350 + 80 - navigation.scrollLeft,
        }) as DOMRect,
    )
    fireEvent.resize(window)
    fireEvent.resize(window)
    expect(navigation.scrollLeft).toBe(130)
  })
})
