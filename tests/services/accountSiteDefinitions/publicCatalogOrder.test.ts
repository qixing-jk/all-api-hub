import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { assert, describe, expect, it } from "vitest"

import { MANAGED_SITE_TYPES, SITE_TYPES } from "~/constants/siteType"
import { supportsManagedSiteModelSync } from "~/services/managedSites/utils/managedSite"

// Public order from the category snapshots in docs/agents/site-integrations.md.
const architectures = [
  "New API",
  "Sub2API",
  "One API",
  "one-hub",
  "Veloera",
  "VoAPI / VoAPI v2",
  "DoneHub",
  "Shell API",
  "Super-API",
]
const gateways = [
  "OmniRoute",
  "CLIProxyAPI",
  "New API",
  "Magpie",
  "Sub2API",
  "gpt-load",
  "AxonHub",
  "Claude Code Hub",
  "Octopus",
  "Veloera",
  "DoneHub",
] as const
const editors = ["CC Switch", "Kilo Code", "Roo Code", "AI Toolbox", "Cursor++"]
const exports = [
  "CC Switch",
  "Cherry Studio",
  "Claude Code Router",
  "Kilo Code",
  "Roo Code",
  "Kelivo",
  "AI Toolbox",
  "Cursor++",
] as const
const read = (file: string) => readFileSync(resolve(file), "utf8")

/** Read rendered name cells, including names linked to integration guides. */
function tables(markdown: string): string[][] {
  return markdown
    .split(/\r?\n\s*\r?\n/)
    .filter((block) => block.startsWith("|"))
    .map((block) =>
      block
        .split(/\r?\n/)
        .slice(2)
        .map(
          (line) =>
            line
              .split("|")[1]
              ?.trim()
              .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") ?? "",
        ),
    )
}

it("documents each named site type in the integration guide", () => {
  const names = tables(read("docs/agents/site-integrations.md"))
    .flat()
    .map((name) => name.replaceAll("`", ""))
  for (const type of Object.values(SITE_TYPES)) {
    if (type !== SITE_TYPES.UNKNOWN) expect(names).toContain(type)
  }
})

describe.each(["", "en/", "ja/"])("public catalog order (%s)", (locale) => {
  it("ranks comparable account architectures before entries without a repository", () => {
    const table = tables(read(`docs/docs/${locale}supported-sites.md`)).find(
      (names) => names.includes("One API"),
    )
    expect(table?.slice(0, architectures.length)).toEqual(architectures)
  })

  it.each(["supported-sites.md", "supported-export-tools.md"])(
    "keeps every managed gateway in popularity order in %s",
    (page) => {
      const table = tables(read(`docs/docs/${locale}${page}`)).find((names) =>
        names.includes("OmniRoute"),
      )
      expect(table).toEqual(gateways)
    },
  )

  it("lists only gateways that support model sync", () => {
    const [systems] = tables(
      read(`docs/docs/${locale}managed-site-model-sync.md`),
    )
    assert.isDefined(systems, "Missing model sync table")
    const normalize = (name: string) =>
      name.toLowerCase().replace(/[*\s-]/g, "")
    const documented = systems.flatMap((cell) => cell.split("/")).map(normalize)
    const supported = MANAGED_SITE_TYPES.filter(
      supportsManagedSiteModelSync,
    ).map(normalize)
    expect(documented.sort()).toEqual(supported.sort())
  })

  it.each(["quick-export", "key-management", "api-credential-profiles"])(
    "lists the export destinations in %s",
    (guide) => {
      const markdown = read(`docs/docs/${locale}${guide}.md`)
      expect(exports.filter((name) => !markdown.includes(name))).toEqual([])
    },
  )

  it("ranks editor tools before the tool without a comparable repository", () => {
    const table = tables(
      read(`docs/docs/${locale}supported-export-tools.md`),
    ).find((names) => names.includes("Kilo Code"))
    expect(table).toEqual(editors)
  })
})

it.each([
  ["README.md", "en/"],
  ["README_CN.md", ""],
  ["README_JA.md", "ja/"],
  ["README_EN.md", "en/"],
])("keeps the same popularity order in %s", (file, locale) => {
  const markdown = read(file)
  const lines = markdown.split(/\r?\n/)
  const features = markdown
    .split('<a id="features">')[1]
    ?.split('<a id="installation">')[0]
  assert.isDefined(features, "Missing README features section")
  const highlights = features.split(/\r?\n/)

  for (const [names, count] of [
    [gateways, 4],
    [exports, 3],
  ] as const) {
    const line = highlights.find((text) => text.includes(names[0])) ?? ""
    const displayed = names
      .filter((name) => line.includes(name))
      .sort((a, b) => line.indexOf(a) - line.indexOf(b))
    expect(displayed).toEqual(names.slice(0, count))
  }
  const [accountSites, platforms] = tables(
    read(`docs/docs/${locale}supported-sites.md`),
  )
  for (const expected of [accountSites, platforms, gateways, exports]) {
    assert.isDefined(expected, "Missing supported sites table")
    const matching = lines.filter(
      (text) =>
        text.startsWith("- **") &&
        expected.every((name) => text.includes(name)),
    )
    expect(matching.length).toBeGreaterThan(0)
    for (const line of matching) {
      const positions = expected.map((name) => line.indexOf(name))
      expect(positions).toEqual([...positions].sort((a, b) => a - b))
    }
  }
})
