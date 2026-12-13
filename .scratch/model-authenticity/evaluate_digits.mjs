/** Run locally with Node 24 and the two pinned upstream snapshots in evaluation.md. */
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const [dubias, modelTrace] = process.argv.slice(2)
const file = (base, path) => pathToFileURL(resolve(base, path)).href
const load = (base, path) =>
  JSON.parse(readFileSync(resolve(base, path), "utf8"))
const detector = file(dubias, "shared/shared-detector.ts")
// Dubias uses an extensionless TypeScript import in its browser scorer.
registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL === detector && specifier === "./positional")
      return next("./positional.ts", context)
    return next(specifier, context)
  },
})
const { analyzeSharedOutputs } = await import(detector)
const { decodeDetector } = await import(
  file(dubias, "shared/detector-codec.ts")
)
const { analyzeGlobalOutputs } = await import(
  file(modelTrace, "static/fingerprint-core.js")
)
const bank = load(dubias, "data/unified_bank.json")
const mt = load(modelTrace, "data/unified_bank.json")
const artifact = decodeDetector(
  readFileSync(resolve(dubias, "data/shared_detector.bin")),
)
const report = load(dubias, "holdout/report/latest.json")
const samples = readFileSync(resolve(dubias, "holdout/samples.jsonl"), "utf8")
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
const ids = Object.groupBy(samples, (s) => s.sample_id)
const normalize = (x) =>
  x.replace(/(claude-[a-z]+-\d+)-(\d)(-20251001)?$/, "$1.$2")
const catalog = new Set(mt.models.map((m) => normalize(m.id)))
const matched = new Set([
  "gpt-5.4",
  "claude-opus-4.6",
  "claude-opus-4.7",
  "claude-opus-4.8",
  "claude-sonnet-4.6",
])
assert.equal(samples.length, 950)
assert.equal(catalog.size, 22)
const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length
const tally = (rows, key) => ({
  correct: rows.filter((r) => r[key] && r[key] === r.truth).length,
  wrong: rows.filter((r) => r[key] && r[key] !== r.truth).length,
  abstain: rows.filter((r) => !r[key]).length,
})
for (const mode of ["first", "earliest", "selected"]) {
  const rows = []
  for (const group of report.groups) {
    const attempts = group.samples.map((s) => {
      const sequence = ids[s.id]
      if (mode === "first") return sequence[0]
      if (mode === "earliest")
        return sequence.find((r) => r.status === "accepted")
      return sequence.find((r) => r.attempt === s.selected_attempt)
    })
    if (!attempts.every((r) => r?.status === "accepted")) continue
    const outputs = attempts.map(({ text, expected_count }) => ({
      text,
      expected_count,
    }))
    const d = analyzeSharedOutputs(outputs, bank, artifact)
    if (mode !== "earliest")
      assert.equal(
        d.prediction,
        (mode === "first" ? group.first_pass : group.result).prediction,
      )
    const inside = catalog.has(normalize(group.source_label))
    let m = ""
    if (mode === "earliest") {
      const result = analyzeGlobalOutputs(outputs, mt)
      m = normalize(result.accepted_model || "")
      // Only for the joint comparison, use Dubias's coarser identity grouping.
      if (m === "gpt-6.1-sol") m = "gpt-6-astra"
    }
    const input = attempts.map(
      (x) => x.usage?.input_tokens ?? x.usage?.prompt_tokens,
    )
    const output = attempts.map(
      (x) => x.usage?.output_tokens ?? x.usage?.completion_tokens,
    )
    rows.push({
      truth: group.model,
      d: d.prediction,
      m,
      both: m === d.prediction ? m : "",
      inside,
      input,
      output,
      ranking: d.results,
    })
  }
  console.log(mode, rows.length, tally(rows, "d"))
  if (mode !== "earliest") continue
  for (const inside of [true, false]) {
    const part = rows.filter((x) => x.inside === inside)
    console.log({
      inside,
      groups: part.length,
      dubias: tally(part, "d"),
      modelTrace: tally(part, "m"),
      agreement: tally(part, "both"),
    })
  }
  const five = rows.filter((x) => matched.has(x.truth))
  assert.equal(five.length, 10)
  for (const field of ["input", "output"]) {
    const tokens = five.flatMap((r) => r[field])
    assert(tokens.every(Number.isFinite))
    console.log(field, avg(tokens) * 3)
  }
  const pairs = []
  for (let i = 0; i < rows.length; i += 2) {
    const [first, second] = rows.slice(i, i + 2)
    assert.equal(first.truth, second.truth)
    const scores = new Map(second.ranking.map((r) => [r.model, r.score]))
    const rank = (r) => r.score + scores.get(r.model)
    pairs.push({
      truth: first.truth,
      one: first.d,
      two: second.d,
      combined: first.ranking.toSorted((a, b) => rank(b) - rank(a))[0].model,
    })
  }
  console.log(
    "first / second / combined",
    ...["one", "two", "combined"].map((k) => tally(pairs, k)),
  )
}
