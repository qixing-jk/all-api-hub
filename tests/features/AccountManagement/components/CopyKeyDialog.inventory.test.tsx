import "./copyKeyDialogMocks"

import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import CopyKeyDialog from "~/features/AccountManagement/components/CopyKeyDialog"
import { ACCOUNT_MANAGEMENT_TEST_IDS } from "~/features/AccountManagement/testIds"
import enKeyManagement from "~/locales/en/keyManagement.json"
import { testI18n } from "~~/tests/test-utils/i18n"
import { act, render, screen, within } from "~~/tests/test-utils/render"

import {
  fetchAccountTokensMock,
  listAccountKeyResourcesMock,
  openKeysPageMock,
} from "./copyKeyDialogMocks"
import {
  ACCOUNT,
  AIHUBMIX_ACCOUNT,
  createDeferred,
  OPENROUTER_ACCOUNT,
  OPENROUTER_KEY_FACTS,
  setupCopyKeyDialogTestDefaults,
  TOKEN,
} from "./copyKeyDialogTestSupport"

describe("CopyKeyDialog inventory", () => {
  beforeEach(() => {
    setupCopyKeyDialogTestDefaults()
  })

  it("keeps AIHubMix saved keys visible without secret-dependent actions", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: "sk-created********masked",
        name: "Saved masked key",
      },
    ])

    const user = userEvent.setup()

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={AIHUBMIX_ACCOUNT}
      />,
    )

    expect(await screen.findByText("Saved masked key")).toBeVisible()
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeVisible()
    const detailsButton = screen.getByRole("button", {
      name: "keyManagement:actions.detailsFor",
    })
    expect(detailsButton).toHaveAttribute("aria-expanded", "false")

    await user.click(detailsButton)

    expect(detailsButton).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "common:actions.export" }),
    ).not.toBeInTheDocument()
  })

  it("renders an AIHubMix key without inventing a masked secret", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: "",
        name: "Saved key without a preview",
      },
    ])
    const user = userEvent.setup()

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={AIHUBMIX_ACCOUNT}
      />,
    )

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.detailsFor",
      }),
    )

    expect(screen.getByText("Saved key without a preview")).toBeVisible()
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    ).not.toBeInTheDocument()
  })

  it("shows OpenRouter native keys read-only and links to full key management", async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={onClose}
        account={OPENROUTER_ACCOUNT}
      />,
    )

    expect(await screen.findByText("Example native key")).toBeVisible()
    expect(screen.getByText("Default workspace")).toBeVisible()
    expect(screen.getByText("sk-o••••••mple")).toBeVisible()
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeVisible()
    expect(fetchAccountTokensMock).not.toHaveBeenCalled()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "common:actions.export" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:native.actions.edit",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "keyManagement:native.actions.delete",
      }),
    ).not.toBeInTheDocument()

    const detailsButton = screen.getByRole("button", {
      name: "keyManagement:actions.detailsFor",
    })
    expect(detailsButton).toHaveAttribute("aria-expanded", "false")
    await user.click(detailsButton)

    expect(detailsButton).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("sk-o••••••mple")).toBeVisible()
    expect(
      screen.getByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "account:actions.keyManagement" }),
    )

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(openKeysPageMock).toHaveBeenCalledWith(OPENROUTER_ACCOUNT.id)
  })

  it("searches and filters the account inventory by shared status and group semantics", async () => {
    listAccountKeyResourcesMock.mockResolvedValueOnce({
      items: [
        {
          ...OPENROUTER_KEY_FACTS,
          displayName: "VIP Alpha",
          maskedLabel: "sk-or-...1234",
          runtimeSecret: "sk-vip-abcdef1234",
          searchValues: ["abcdef1234"],
          displayFacts: [{ fieldId: "group", kind: "group", value: "vip" }],
        },
        {
          ...OPENROUTER_KEY_FACTS,
          ref: { ...OPENROUTER_KEY_FACTS.ref, resourceId: "key-default" },
          displayName: "Default Beta",
          maskedLabel: "sk-or-...5678",
          runtimeSecret: "sk-default-5678",
          status: "enabled",
          displayFacts: [{ fieldId: "group", kind: "group", value: "default" }],
        },
        {
          ...OPENROUTER_KEY_FACTS,
          ref: { ...OPENROUTER_KEY_FACTS.ref, resourceId: "key-disabled" },
          displayName: "VIP Disabled",
          maskedLabel: "sk-or-...9012",
          status: "disabled",
          displayFacts: [{ fieldId: "group", kind: "group", value: "vip" }],
        },
        {
          ...OPENROUTER_KEY_FACTS,
          ref: { ...OPENROUTER_KEY_FACTS.ref, resourceId: "key-expired" },
          displayName: "Expired Gamma",
          maskedLabel: "sk-or-...3456",
          status: "expired",
          displayFacts: [{ fieldId: "group", kind: "group", value: "default" }],
        },
        {
          ...OPENROUTER_KEY_FACTS,
          ref: { ...OPENROUTER_KEY_FACTS.ref, resourceId: "key-unknown" },
          displayName: "VIP Unknown",
          maskedLabel: "sk-or-...7890",
          status: "unknown",
          displayFacts: [{ fieldId: "group", kind: "group", value: "vip" }],
        },
      ],
    })
    const user = userEvent.setup()

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={OPENROUTER_ACCOUNT}
      />,
    )

    expect(await screen.findByText("VIP Alpha")).toBeVisible()
    const search = screen.getByRole("textbox", {
      name: "keyManagement:searchPlaceholder",
    })
    await user.type(search, "abcdef")

    expect(screen.getByText("VIP Alpha")).toBeVisible()
    expect(screen.queryByText("Default Beta")).not.toBeInTheDocument()

    await user.clear(search)
    await user.type(search, "sk-or-...1234")
    expect(screen.getByText("VIP Alpha")).toBeVisible()
    expect(screen.queryByText("Default Beta")).not.toBeInTheDocument()

    await user.clear(search)
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:native.status.disabled/,
      }),
    )

    expect(screen.getByText("VIP Disabled")).toBeVisible()
    expect(screen.queryByText("VIP Alpha")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "vip" }))
    expect(screen.getByText("VIP Disabled")).toBeVisible()

    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:native.status.expired/,
      }),
    )
    expect(
      await screen.findByText("keyManagement:noMatchingKeys"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:native.status.unknown/,
      }),
    )
    expect(screen.getByText("VIP Unknown")).toBeVisible()
    expect(screen.queryByText("Expired Gamma")).not.toBeInTheDocument()
    await user.click(
      screen.getByRole("button", {
        name: /keyManagement:native.status.expired/,
      }),
    )
    expect(
      await screen.findByText("keyManagement:noMatchingKeys"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "keyManagement:clearFilters" }),
    )
    expect(screen.getByText("VIP Alpha")).toBeVisible()
    expect(screen.getByText("Default Beta")).toBeVisible()
    expect(screen.getByText("VIP Unknown")).toBeVisible()
  })

  it("offers account-level key management from the footer for regular accounts", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])
    const user = userEvent.setup()
    const onClose = vi.fn()

    render(<CopyKeyDialog isOpen={true} onClose={onClose} account={ACCOUNT} />)

    expect(
      screen.queryByText("keyManagement:keyDetails.createResponseOnlySecret"),
    ).not.toBeInTheDocument()

    const footer = await screen.findByTestId(
      ACCOUNT_MANAGEMENT_TEST_IDS.copyKeyDialogFooter,
    )
    await user.click(
      within(footer).getByRole("button", {
        name: "account:actions.keyManagement",
      }),
    )

    expect(onClose).toHaveBeenCalledTimes(1)
    expect(openKeysPageMock).toHaveBeenCalledWith(ACCOUNT.id)
  })

  it("offers native creation and full management for an empty OpenRouter inventory", async () => {
    listAccountKeyResourcesMock.mockResolvedValueOnce({ items: [] })

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={OPENROUTER_ACCOUNT}
      />,
    )

    expect(
      await screen.findByText("keyManagement:copyKeyDialog.noKeys"),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "account:actions.keyManagement" }),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    ).toBeEnabled()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.createCustomKey",
      }),
    ).toBeEnabled()
  })

  it("keeps OpenRouter inventory load failures retryable", async () => {
    listAccountKeyResourcesMock
      .mockRejectedValueOnce(new Error("inventory unavailable"))
      .mockResolvedValueOnce({ items: [OPENROUTER_KEY_FACTS] })
    const user = userEvent.setup()

    render(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={OPENROUTER_ACCOUNT}
      />,
    )

    expect(
      await screen.findByText("keyManagement:copyKeyDialog.loadFailed"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "common:actions.retry" }),
    )

    expect(await screen.findByText("Example native key")).toBeVisible()
    expect(listAccountKeyResourcesMock).toHaveBeenCalledTimes(2)
  })

  it("shows a load error when the initial runtime-key inventory request fails", async () => {
    fetchAccountTokensMock.mockRejectedValueOnce(new Error("load failed"))

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    expect(
      await screen.findByText("keyManagement:copyKeyDialog.loadFailed"),
    ).toBeInTheDocument()
  })

  it("shows a load error when the initial runtime-key inventory is malformed", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce(null)

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    expect(
      await screen.findByText("keyManagement:copyKeyDialog.loadFailed"),
    ).toBeInTheDocument()
    expect(screen.queryByText("invalid_token_payload")).not.toBeInTheDocument()
    expect(screen.queryByText("default")).not.toBeInTheDocument()
  })

  it("shows generic load feedback when inventory fails without a message", async () => {
    testI18n.addResourceBundle("en", "keyManagement", enKeyManagement)
    try {
      fetchAccountTokensMock.mockRejectedValueOnce(new Error())
      render(<CopyKeyDialog isOpen onClose={() => {}} account={ACCOUNT} />)

      expect(
        await screen.findByText("Failed to load key list: Failed to get"),
      ).toBeVisible()
    } finally {
      testI18n.removeResourceBundle("en", "keyManagement")
    }
  })

  it("clears loaded tokens when the selected account loses manageable credentials", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([TOKEN])

    const { rerender } = render(
      <CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />,
    )

    expect(await screen.findByText("default")).toBeInTheDocument()

    rerender(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, token: "", cookieAuthSessionCookie: "" }}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    ).toBeDisabled()
    expect(screen.queryByText("default")).not.toBeInTheDocument()
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
  })

  it("ignores stale token fetch completions after the selected account loses manageable credentials", async () => {
    const pendingTokens = createDeferred<(typeof TOKEN)[]>()
    fetchAccountTokensMock.mockReturnValueOnce(pendingTokens.promise)

    const { rerender } = render(
      <CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />,
    )

    await screen.findByText("keyManagement:copyKeyDialog.loading")

    rerender(
      <CopyKeyDialog
        isOpen={true}
        onClose={() => {}}
        account={{ ...ACCOUNT, token: "", cookieAuthSessionCookie: "" }}
      />,
    )

    expect(
      await screen.findByRole("button", {
        name: "keyManagement:copyKeyDialog.createKey",
      }),
    ).toBeDisabled()

    await act(async () => {
      pendingTokens.resolve([TOKEN])
      await pendingTokens.promise
    })

    expect(screen.queryByText("default")).not.toBeInTheDocument()
    expect(fetchAccountTokensMock).toHaveBeenCalledTimes(1)
  })

  it("ignores rejected token fetches after the request is cancelled", async () => {
    const pendingTokens = createDeferred<(typeof TOKEN)[]>()
    fetchAccountTokensMock.mockReturnValueOnce(pendingTokens.promise)

    const { rerender } = render(
      <CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />,
    )

    await screen.findByText("keyManagement:copyKeyDialog.loading")
    rerender(
      <CopyKeyDialog isOpen={false} onClose={() => {}} account={ACCOUNT} />,
    )

    await act(async () => {
      pendingTokens.reject(new Error("cancelled request failed late"))
      await pendingTokens.promise.catch(() => undefined)
    })

    expect(
      screen.queryByText("keyManagement:copyKeyDialog.loadFailed"),
    ).not.toBeInTheDocument()
  })

  it("keeps short secrets masked in the expanded preview", async () => {
    const shortSecret = "abcdefghijklmnopqrstuv"
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        key: shortSecret,
      },
    ])

    const user = userEvent.setup()

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    await user.click(
      await screen.findByRole("button", {
        name: "keyManagement:actions.detailsFor",
      }),
    )

    expect(screen.queryByText(shortSecret)).not.toBeInTheDocument()
    expect(screen.getByText("abcd••••••stuv")).toBeInTheDocument()
  })

  it("renders disabled token state with a one-step copy action and expandable details", async () => {
    fetchAccountTokensMock.mockResolvedValueOnce([
      {
        ...TOKEN,
        status: 2,
        remain_quota: 2000000,
        unlimited_quota: false,
      },
    ])

    const user = userEvent.setup()

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    expect(await screen.findByText("default")).toBeInTheDocument()
    expect(
      screen.getByText("keyManagement:native.status.disabled"),
    ).toBeInTheDocument()
    expect(
      screen.queryByText("keyManagement:financial.used"),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", {
        name: "keyManagement:copyKeyDialog.copy",
      }),
    ).toBeVisible()
    expect(
      screen.queryByText("keyManagement:financial.remaining"),
    ).not.toBeInTheDocument()

    const detailsButton = screen.getByRole("button", {
      name: "keyManagement:actions.detailsFor",
    })
    expect(detailsButton).toHaveAttribute("aria-expanded", "false")
    await user.click(detailsButton)

    expect(detailsButton).toHaveAttribute("aria-expanded", "true")
    expect(
      screen.getByRole("region", {
        name: "keyManagement:actions.detailsFor",
      }),
    ).toBeVisible()
    const budget = screen.getByRole("region", {
      name: "keyManagement:actions.detailsFor",
    })
    expect(
      within(budget).getByText("keyManagement:financial.used"),
    ).toBeVisible()
    expect(within(budget).getByText("0 quota")).toBeVisible()
    expect(
      within(budget).getByText("keyManagement:financial.remaining"),
    ).toBeVisible()
    expect(within(budget).getByText("2,000,000 quota")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "keyManagement:copyKeyDialog.copy" }),
    ).toBeVisible()

    await user.click(detailsButton)
    expect(detailsButton).toHaveAttribute("aria-expanded", "false")
    expect(screen.queryByText("2,000,000 quota")).not.toBeInTheDocument()
  })

  it("reveals a runtime key only after the user requests it", async () => {
    const secret = "sk-runtime-secret-abcd1234"
    fetchAccountTokensMock.mockResolvedValueOnce([{ ...TOKEN, key: secret }])
    const user = userEvent.setup()

    render(<CopyKeyDialog isOpen={true} onClose={() => {}} account={ACCOUNT} />)

    expect(await screen.findByText("sk-r••••••1234")).toBeVisible()
    expect(screen.queryByText(secret)).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "keyManagement:actions.showKey" }),
    )
    expect(screen.getByText(secret)).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "keyManagement:actions.hideKey" }),
    )
    expect(screen.queryByText(secret)).not.toBeInTheDocument()
  })
})
