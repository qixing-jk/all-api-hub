import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { DirectoryImportSection } from "~/features/ImportExport/directory/DirectoryImportSection"
import { accountQueries } from "~/services/accounts/accountStorage/accountQueries"
import { bookmarkRepository } from "~/services/accounts/accountStorage/bookmarkRepository"
import { updateDirectorySettings } from "~/services/integrations/aiApiDirectory/settings"
import type { SiteAccount } from "~/types"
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
  it("requires a separate opt-in, previews the exact JSON and sends only on manual confirmation", async () => {
    const user = userEvent.setup()
    const read = vi
      .spyOn(accountQueries, "getAllAccountsOrThrow")
      .mockResolvedValue([
        {
          site_url: "https://public-provider.com/path",
          site_type: "new-api",
        } as SiteAccount,
      ])
    const post = vi.fn()
    vi.mocked(fetch).mockImplementation(async (_url, init) => {
      if (init?.method === "POST") {
        post(init.body)
        return new Response(null, {
          status: post.mock.calls.length === 1 ? 503 : 201,
        })
      }
      return new Response(
        JSON.stringify({
          ...directoryFlags(),
          directoryImportEnabled: false,
          observationContributionEnabled: true,
        }),
      )
    })
    render(<DirectoryImportSection />)
    const optIn = await screen.findByRole("checkbox", {
      name: "importExport:directory.observation.enable",
    })
    await waitFor(() => expect(optIn).toBeEnabled())
    expect(optIn).not.toBeChecked()
    expect(read).not.toHaveBeenCalled()
    expect(
      screen.queryByRole("button", {
        name: "importExport:directory.observation.submit",
      }),
    ).not.toBeInTheDocument()
    await user.click(optIn)
    await user.click(
      await screen.findByRole("button", {
        name: "importExport:directory.observation.preview",
      }),
    )
    const json = await screen.findByRole<HTMLTextAreaElement>("textbox", {
      name: "importExport:directory.observation.json",
    })
    expect(json).toHaveAttribute("readonly")
    expect(JSON.parse(json.value)).toMatchObject({
      observations: [{ origin: "https://public-provider.com" }],
    })
    expect(post).not.toHaveBeenCalled()
    const submit = screen.getByRole("button", {
      name: "importExport:directory.observation.submit",
    })
    await user.click(submit)
    expect(
      await screen.findByText("importExport:directory.observation.unavailable"),
    ).toBeVisible()
    await user.click(submit)
    expect(
      await screen.findByText("importExport:directory.observation.accepted"),
    ).toBeVisible()
    expect(post.mock.calls).toEqual([[json.value], [json.value]])
  })

  it("shows a contribution pause without allowing an observation preview", async () => {
    render(<DirectoryImportSection />)
    expect(
      await screen.findByText("importExport:directory.observation.remoteOff"),
    ).toBeVisible()
    expect(
      screen.queryByRole("checkbox", {
        name: "importExport:directory.observation.enable",
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "importExport:directory.observation.preview",
      }),
    ).not.toBeInTheDocument()
  })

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
