import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { runInThisContext } from "node:vm"
import ts from "typescript"

const LEGACY_VERSION = "4.12.0"
const LEGACY_REVISION = "7cabf0a6a16e34327aaf9e4444ba7e4cebd6e709"
const FEED_PATH = "public/product-announcements.json"
const legacyModules = new Map()

/** Reads exact source from the released revision in the local Git repository. */
function readLegacyFile(file) {
  return execFileSync("git", ["show", `${LEGACY_REVISION}:${file}`], {
    encoding: "utf8",
  })
}

/** Loads the released parser and its own dependencies without using current source. */
function loadLegacyModule(name) {
  if (name === `~~/${FEED_PATH}`) return JSON.parse(readLegacyFile(FEED_PATH))
  if (legacyModules.has(name)) return legacyModules.get(name)

  const source = readLegacyFile(`src/services/productAnnouncements/${name}.ts`)
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  })
  const module = { exports: {} }
  const load = runInThisContext(
    `(function (exports, require, module) { ${outputText}\n })`,
    { filename: `v${LEGACY_VERSION}/${name}.ts` },
  )
  load(
    module.exports,
    (specifier) => loadLegacyModule(specifier.replace(/^\.\//, "")),
    module,
  )
  legacyModules.set(name, module.exports)
  return module.exports
}

const path = process.argv[2] ?? FEED_PATH
const feed = JSON.parse(readFileSync(path, "utf8"))
assert.equal(feed?.schemaVersion, 1, "Expected announcement schema version 1")
assert(Array.isArray(feed.announcements), "Expected an announcements array")
const { announcements, targetedAnnouncements = [] } = feed
assert(
  Array.isArray(targetedAnnouncements),
  "Expected a targetedAnnouncements array",
)

// Check placement for every row, including rows outside today's active window.
const ids = new Set()
for (const [section, notices] of [
  ["announcements", announcements],
  ["targetedAnnouncements", targetedAnnouncements],
]) {
  for (const notice of notices) {
    const id = typeof notice?.id === "string" ? notice.id.trim() : ""
    assert(id, `Missing announcement id in ${section}`)
    assert(!ids.has(id), `Duplicate announcement id across the feed: ${id}`)
    ids.add(id)
    if (section === "announcements") {
      assert(
        !Object.hasOwn(notice, "browsers"),
        `Move browser-targeted notice ${id} to targetedAnnouncements`,
      )
    }
  }
}

const { normalizeProductAnnouncementFeed } = loadLegacyModule("catalog")
const options = {
  currentVersion: LEGACY_VERSION,
  locale: feed.defaultLocale ?? "zh-CN",
  now: Date.now(),
  dismissed: {},
  seenAt: {},
}
const expected = normalizeProductAnnouncementFeed(
  {
    schemaVersion: feed.schemaVersion,
    defaultLocale: feed.defaultLocale,
    announcements,
  },
  options,
)
const actual = normalizeProductAnnouncementFeed(feed, options)
assert.deepEqual(
  actual.errors,
  [],
  "Released parser rejected the candidate feed",
)
assert.deepEqual(
  actual.notices,
  expected.notices,
  "Targeted entries changed the released parser's visible notices",
)
console.log(
  JSON.stringify(
    {
      legacyVersion: LEGACY_VERSION,
      revision: LEGACY_REVISION,
      file: path,
      evaluatedAt: new Date(options.now).toISOString(),
      visibleGeneralIds: actual.notices.map(({ id }) => id),
      targetedCount: targetedAnnouncements.length,
    },
    null,
    2,
  ),
)
