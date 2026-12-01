import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DirectoryImportSection } from "~/features/ImportExport/directory/DirectoryImportSection"
import { bookmarkRepository } from "~/services/accounts/accountStorage/bookmarkRepository"
import { updateDirectorySettings } from "~/services/integrations/aiApiDirectory/settings"
import {
  directoryFlags,
  directorySite,
} from "~~/tests/services/integrations/aiApiDirectory/fixtures"
import { render, screen, waitFor } from "~~/tests/test-utils/render"

beforeEach(async () => {
  await browser.storage.local.clear()
  vi.spyOn(browser.runtime, "getManifest").mockReturnValue({
    manifest_version: 3,
    name: "Test",
    version: "4.12.0",
  })
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async (url) =>
        new Response(
          JSON.stringify(
            String(url).endsWith("/flags")
              ? directoryFlags()
              : {
                  schemaVersion: "1",
                  generatedAt: directorySite.updatedAt,
                  sites: [directorySite],
                },
          ),
        ),
    ),
  )
  await updateDirectorySettings({
    baseUrl: "https://directory.ai",
    localOptIn: false,
  })
})

describe("directory import entry", () => {
  it("names the invalid directory field and offers a usable example", async () => {
    const user = userEvent.setup()
    render(<DirectoryImportSection />)
    await user.click(await screen.findByText("importExport:directory.advanced"))
    const input = screen.getByRole("textbox", {
      name: "importExport:directory.json",
    })
    await user.click(input)
    await user.paste(
      JSON.stringify({ ...directorySite, homepageUrl: "invalid" }),
    )
    expect(
      await screen.findByText("importExport:directory.invalidField"),
    ).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "importExport:directory.example" }),
    )
    expect(JSON.parse((input as HTMLTextAreaElement).value)).toMatchObject({
      apiBaseUrl: "https://api.groq.com/openai/v1",
    })
    expect(
      screen.queryByText("importExport:directory.invalidField"),
    ).not.toBeInTheDocument()
  })
  it("requires opt-in, browses the directory without JSON, and saves a bookmark", async () => {
    const user = userEvent.setup()
    render(<DirectoryImportSection />)
    const optIn = await screen.findByRole("switch", {
      name: "importExport:directory.enable",
    })
    await waitFor(() => expect(optIn).toBeEnabled())
    expect(screen.queryByText("Groq")).not.toBeInTheDocument()
    await user.click(optIn)
    expect(await screen.findByText("Groq")).toBeVisible()
    await user.click(
      screen.getByRole("button", { name: "importExport:directory.add" }),
    )
    await waitFor(async () =>
      expect(await bookmarkRepository.getAllBookmarks()).toMatchObject([
        { name: "Groq" },
      ]),
    )
    expect(
      await screen.findByText("importExport:directory.results.saved"),
    ).toBeVisible()
  })

  it("retains local opt-in while a remote kill disables actions and allows rechecking", async () => {
    await updateDirectorySettings({ localOptIn: true })
    vi.mocked(fetch).mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            ...directoryFlags(),
            directoryImportEnabled: false,
          }),
        ),
    )
    render(<DirectoryImportSection />)
    expect(
      await screen.findByText("importExport:directory.gate.remoteOff"),
    ).toBeVisible()
    expect(screen.getByRole("switch")).toBeChecked()
    expect(screen.getByRole("switch")).toBeDisabled()
    expect(
      screen.getByRole("button", { name: "importExport:directory.refresh" }),
    ).toBeEnabled()
  })

  it("keeps malformed JSON editable in the advanced fallback", async () => {
    const user = userEvent.setup()
    render(<DirectoryImportSection />)
    await user.click(await screen.findByText("importExport:directory.advanced"))
    const input = screen.getByRole("textbox", {
      name: "importExport:directory.json",
    })
    await user.click(input)
    await user.paste("{broken")
    expect(
      await screen.findByText("importExport:directory.invalidJson"),
    ).toBeVisible()
    expect(input).toHaveValue("{broken")
    await user.click(
      screen.getByRole("button", { name: "importExport:directory.clear" }),
    )
    expect(input).toHaveValue("")
  })
})
