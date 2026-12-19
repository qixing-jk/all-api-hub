import { act, fireEvent, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import CloudSyncSettings from "~/features/ImportExport/cloudSync/CloudSyncSettings"
import { WEBDAV_TARGET_IDS } from "~/features/ImportExport/searchTargets"
import WebDAVSettings from "~/features/ImportExport/webdav/WebDAVSettings"
import toast from "~/lib/notify"
import { WebdavAutoSyncMessageTypes } from "~/services/runtimeMessaging/messageTypes"
import {
  mockSendWebdavAutoSyncMessage,
  mockTestCloudSyncConnection,
  mockUserPreferences,
  render,
  setupWebdavSettingsTestHarness,
} from "~~/tests/features/ImportExport/components/webdavSettingsHarness"

await vi.hoisted(
  () =>
    import("~~/tests/features/ImportExport/components/webdavSettingsHarness"),
)

describe("Cloud settings autosave", () => {
  setupWebdavSettingsTestHarness()

  it("shares one copy result between the generated notice and field", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    await screen.findByDisplayValue("alice")
    await user.click(
      screen.getByRole("button", { name: "common:secret.generate" }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.encryption.replace",
      }),
    )
    await screen.findByText(/importExport:webdav.encryption.generated/)
    const [field, notice] = screen.getAllByRole("button", {
      name: "common:secret.copy",
    })
    const write = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockRejectedValueOnce(new Error("denied"))
      .mockResolvedValue(undefined)
    await user.click(notice!)
    await screen.findByText("common:secret.copyError")
    await user.click(field!)
    await screen.findByText("common:secret.copied")
    expect(
      screen.queryByText("common:secret.copyError"),
    ).not.toBeInTheDocument()
    write.mockRestore()
  })

  it("shows pending and failed password writes locally and retries the same value", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    await screen.findByDisplayValue("alice")
    const section = within(
      document.getElementById(WEBDAV_TARGET_IDS.encryption)!,
    )
    await user.click(
      section.getByRole("button", { name: "common:secret.generate" }),
    )
    let fail!: () => void
    mockUserPreferences.savePreferencesWithResult.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          fail = () => reject(new Error("storage unavailable"))
        }),
    )
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.encryption.replace",
      }),
    )
    const value = (
      document.getElementById(
        WEBDAV_TARGET_IDS.encryptionPassword,
      ) as HTMLInputElement
    ).value
    expect(
      section.getByText(/importExport:webdav.encryption.saving/),
    ).toBeVisible()
    await act(async () => fail())
    expect(await section.findByRole("alert")).toHaveTextContent(
      "importExport:webdav.encryption.saveFailed",
    )
    expect(
      section.queryByText(/importExport:webdav.encryption.generated/),
    ).not.toBeInTheDocument()
    await user.click(
      section.getByRole("button", { name: "importExport:webdav.retrySave" }),
    )
    await section.findByText(/importExport:webdav.encryption.generated/)
    expect(
      (await mockUserPreferences.getPreferences()).webdav
        .backupEncryptionPassword,
    ).toBe(value)
  })

  it("saves generation immediately without enabling encryption and confirms or undoes replacement", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    await screen.findByDisplayValue("alice")
    await user.click(
      document.getElementById(WEBDAV_TARGET_IDS.encryptionEnable)!,
    )
    const input = document.getElementById(
      WEBDAV_TARGET_IDS.encryptionPassword,
    ) as HTMLInputElement
    await user.clear(input)
    await user.tab()
    const generate = screen.getByRole("button", {
      name: "common:secret.generate",
    })
    const saved = async () =>
      (await mockUserPreferences.getPreferences()).webdav
    await user.click(generate)
    const first = input.value
    expect(first).toMatch(/^[a-zA-Z0-9]{32}$/)
    await waitFor(async () =>
      expect(await saved()).toMatchObject({
        backupEncryptionPassword: first,
        backupEncryptionEnabled: false,
      }),
    )
    await user.click(
      screen.getByRole("button", { name: "common:secret.generate" }),
    )
    expect(input.value).toBe(first)
    const confirm = await screen.findByRole("dialog", {
      name: "importExport:webdav.encryption.replaceTitle",
    })
    expect(confirm).toHaveTextContent("importExport:webdav.encryption.warning")
    await user.click(
      within(confirm).getByRole("button", { name: "common:actions.cancel" }),
    )
    expect(input.value).toBe(first)
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.encryption.enable",
      }),
    )
    await waitFor(async () =>
      expect(await saved()).toMatchObject({
        backupEncryptionPassword: first,
        backupEncryptionEnabled: true,
      }),
    )
    expect(screen.queryByText("common:secret.random")).toBeNull()
    await user.click(generate)
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.encryption.replace",
      }),
    )
    await waitFor(async () =>
      expect((await saved()).backupEncryptionPassword).not.toEqual(first),
    )
    await user.click(
      await screen.findByRole("button", {
        name: "importExport:webdav.encryption.undo",
      }),
    )
    await waitFor(async () =>
      expect((await saved()).backupEncryptionPassword).toEqual(first),
    )
    expect(
      await screen.findByText(/importExport:webdav.encryption.restored/),
    ).toBeVisible()
  })

  it.each([
    ["url", WEBDAV_TARGET_IDS.url, false],
    ["username", WEBDAV_TARGET_IDS.username, false],
    ["password", WEBDAV_TARGET_IDS.password, false],
    ["backupEncryptionPassword", WEBDAV_TARGET_IDS.encryptionPassword, false],
    ["backupEncryptionPassword", WEBDAV_TARGET_IDS.encryptionPassword, true],
    ["token", WEBDAV_TARGET_IDS.gistToken, true],
    ["gistId", WEBDAV_TARGET_IDS.gistId, true],
  ] as const)(
    "saves and clears %s on blur (%s, Gist: %s)",
    async (field, id, gist) => {
      const user = userEvent.setup()
      render(<WebDAVSettings />)
      await screen.findByDisplayValue("alice")
      if (gist) {
        await user.click(
          screen.getByRole("button", {
            name: "importExport:webdav.provider.githubGist",
          }),
        )
        await waitFor(async () =>
          expect(
            (await mockUserPreferences.getPreferences()).webdav.provider,
          ).toBe("github_gist"),
        )
      }
      const input = document.getElementById(id) as HTMLInputElement
      mockUserPreferences.savePreferencesWithResult.mockClear()
      await user.clear(input)
      await user.type(input, "new-value")
      expect(
        mockUserPreferences.savePreferencesWithResult,
      ).not.toHaveBeenCalled()
      const readValue = async () => {
        const saved = (await mockUserPreferences.getPreferences()).webdav
        return field === "token" || field === "gistId"
          ? saved.githubGist[field]
          : saved[field]
      }
      await user.tab()
      await waitFor(async () => expect(await readValue()).toBe("new-value"))
      await user.clear(input)
      await user.tab()
      await waitFor(async () => expect(await readValue()).toBe(""))
      expect(toast.error).not.toHaveBeenCalled()
      expect(
        screen.queryByRole("button", {
          name: "importExport:webdav.saveConfig",
        }),
      ).not.toBeInTheDocument()
    },
  )

  it("saves only the Gist field that lost focus", async () => {
    render(<WebDAVSettings />)
    await userEvent.setup().click(
      await screen.findByRole("button", {
        name: "importExport:webdav.provider.githubGist",
      }),
    )
    const token = document.getElementById(
      WEBDAV_TARGET_IDS.gistToken,
    ) as HTMLInputElement
    const id = document.getElementById(
      WEBDAV_TARGET_IDS.gistId,
    ) as HTMLInputElement
    fireEvent.change(token, { target: { value: "new-token" } })
    fireEvent.change(id, { target: { value: "still-editing" } })
    fireEvent.blur(token)
    await waitFor(async () => {
      const saved = (await mockUserPreferences.getPreferences()).webdav
        .githubGist
      expect(saved.token).toBe("new-token")
      expect(saved.gistId).toBe("")
    })
    expect(id).toHaveValue("still-editing")
  })

  it("waits for a newly entered Gist password before validating and syncing", async () => {
    await mockUserPreferences.savePreferencesWithResult({
      webdav: { backupEncryptionPassword: "" },
    })
    const user = userEvent.setup()
    render(<CloudSyncSettings />)
    await user.click(
      await screen.findByRole("button", {
        name: "importExport:webdav.provider.githubGist",
      }),
    )
    await waitFor(async () =>
      expect((await mockUserPreferences.getPreferences()).webdav.provider).toBe(
        "github_gist",
      ),
    )
    const original =
      mockUserPreferences.savePreferencesWithResult.getMockImplementation()!
    let finishSave!: () => void
    mockUserPreferences.savePreferencesWithResult.mockImplementation(
      async (...args: unknown[]) => {
        await new Promise<void>((resolve) => {
          finishSave = resolve
        })
        return original(...args)
      },
    )
    await user.type(
      screen.getByTitle("importExport:webdav.encryption.password"),
      "new-secret",
    )
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.autoSync.syncNow",
      }),
    )
    await waitFor(() => expect(finishSave).toBeTypeOf("function"))
    expect(mockSendWebdavAutoSyncMessage).not.toHaveBeenCalledWith(
      WebdavAutoSyncMessageTypes.SyncNow,
    )
    await act(async () => finishSave())
    await waitFor(() =>
      expect(mockSendWebdavAutoSyncMessage).toHaveBeenCalledWith(
        WebdavAutoSyncMessageTypes.SyncNow,
      ),
    )
    expect(toast.error).not.toHaveBeenCalled()
  })

  it("saves an empty Gist password but blocks sync until it is filled", async () => {
    const user = userEvent.setup()
    render(<CloudSyncSettings />)
    await user.click(
      await screen.findByRole("button", {
        name: "importExport:webdav.provider.githubGist",
      }),
    )
    await user.clear(
      screen.getByTitle("importExport:webdav.encryption.password"),
    )
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.autoSync.syncNow",
      }),
    )
    await waitFor(async () =>
      expect(
        (await mockUserPreferences.getPreferences()).webdav
          .backupEncryptionPassword,
      ).toBe(""),
    )
    expect(
      await screen.findByText(
        "importExport:webdav.gist.encryptionPasswordRequired",
      ),
    ).toBeVisible()
    expect(mockSendWebdavAutoSyncMessage).not.toHaveBeenCalledWith(
      WebdavAutoSyncMessageTypes.SyncNow,
    )
  })

  it("keeps a failed field visible and retries without a permanent save button", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    const username = await screen.findByDisplayValue("alice")
    mockUserPreferences.savePreferencesWithResult
      .mockRejectedValueOnce(new Error("storage unavailable"))
      .mockRejectedValueOnce(new Error("storage still unavailable"))
    await user.clear(username)
    await user.type(username, "bob")
    await user.tab()
    const retry = await screen.findByRole("button", {
      name: "importExport:webdav.retrySave",
    })
    expect(username).toHaveValue("bob")
    vi.mocked(toast.error).mockClear()
    await user.click(retry)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "settings:messages.saveSettingsFailed",
      ),
    )
    expect(username).toHaveValue("bob")
    await user.click(retry)
    await waitFor(async () =>
      expect((await mockUserPreferences.getPreferences()).webdav.username).toBe(
        "bob",
      ),
    )
    expect(
      screen.queryByRole("button", { name: "importExport:webdav.retrySave" }),
    ).not.toBeInTheDocument()
  })

  it("retains retry feedback when schedule refresh fails after a saved field", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    const username = await screen.findByDisplayValue("alice")
    mockSendWebdavAutoSyncMessage.mockRejectedValue(
      new Error("schedule offline"),
    )
    await user.clear(username)
    await user.type(username, "bob")
    await user.tab()
    const retry = await screen.findByRole("button", {
      name: "importExport:webdav.retrySave",
    })
    vi.mocked(toast.error).mockClear()
    await user.click(retry)
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        "settings:messages.saveSettingsFailed",
      ),
    )
    expect((await mockUserPreferences.getPreferences()).webdav.username).toBe(
      "bob",
    )
    expect(retry).toBeVisible()
  })

  it("shows connection failure guidance when WebDAV returns no error message", async () => {
    const user = userEvent.setup()
    render(<WebDAVSettings />)
    await screen.findByDisplayValue("alice")
    mockTestCloudSyncConnection.mockRejectedValueOnce(undefined)
    await user.click(
      screen.getByRole("button", {
        name: "importExport:webdav.testConnection",
      }),
    )
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "importExport:webdav.testFailed",
      ),
    )
  })
})
