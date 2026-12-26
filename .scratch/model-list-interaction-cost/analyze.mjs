import assert from "node:assert/strict"
import fs from "node:fs"
import { SourceMap } from "node:module"
import path from "node:path"
import { gunzipSync } from "node:zlib"

const dir = path.join(
  import.meta.dirname,
  "artifacts",
  process.argv[2] || "main",
)
const modes = { calls: "calls", profile: "profile", time: "time" }
const pricingPath = "/api/pricing"
const maps = new Map()
function source(url, offset, line, column) {
  if (!url?.startsWith("chrome-extension://")) return
  const file = path.join(
    process.env.EXT || ".output/chrome-mv3",
    new URL(url).pathname,
  )
  if (!fs.existsSync(file + ".map")) return
  if (!maps.has(file)) {
    const payload = JSON.parse(fs.readFileSync(file + ".map"))
    const starts = [0]
    for (const m of fs.readFileSync(file, "utf8").matchAll(/\n/g))
      starts.push(m.index + 1)
    maps.set(file, { starts, map: new SourceMap(payload), payload })
  }
  const { starts, map, payload } = maps.get(file)
  if (offset != null) {
    line = starts.findLastIndex((n) => n <= offset)
    column = offset - starts[line]
  }
  const e = map.findEntry(line, column)
  if (!e.originalSource) return
  const short = e.originalSource
    .split("/src/")
    .at(-1)
    .split("node_modules/")
    .at(-1)
  if (offset === null) return short
  const i = payload.sources.indexOf(e.originalSource)
  const text = payload.sourcesContent[i]?.split("\n")[e.originalLine]?.trim()
  return [short, e.originalLine + 1, e.originalColumn + 1, text]
}
// Held requests can finish after the measured input step has ended.
function searchReady(timeline, input, accounts) {
  if (!input?.[2]) return
  const [at, , target] = input
  const expected = `1 model · ${accounts} offer${accounts === 1 ? "" : "s"}`
  return timeline.find(
    ([time, count, first, , busy]) =>
      time >= at &&
      count === expected &&
      first?.endsWith(`:${target}`) &&
      busy === false,
  )?.[0]
}

const all = [],
  calls = [],
  samples = [],
  heap = []
const round = (x) => Math.round(x * 10) / 10
for (const name of fs.readdirSync(dir)) {
  const file = path.join(dir, name, "data.json")
  if (!fs.existsSync(file)) continue
  const d = JSON.parse(fs.readFileSync(file))
  if (!d.success) {
    console.log("Excluded", name)
    continue
  }
  const { t } = d
  const firstRow = t.timeline.find((x) => x[2])?.[0]
  const loadReady = t.timeline.find((x) => x[2] && !x[4])?.[0]
  // A frame interval belongs to the window containing its end, even across start.
  const gaps = t.frames.slice(1).map(([end], i) => [end, end - t.frames[i][0]])
  for (const h of d.heaps)
    heap.push([
      name,
      h.name,
      round(h.metrics.JSHeapUsedSize / 2 ** 20),
      h.dom.nodes,
      h.dom.jsEventListeners,
    ])
  const competing = d.requests.filter((r) => r.path !== pricingPath)
  const nonPricingEnd = competing.length
    ? Math.max(...competing.map((r) => r.end)) - t.origin
    : null
  for (const s of d.steps) {
    const inWindow = ([x]) => x >= s.start && x <= s.end
    const delta = (k) => (s.after[k] - s.before[k]) * 1000
    const events = t.events.filter(inWindow)
    const input = events.find((x) => x[1] === "input")
    const ts = input?.[0] ?? events[0]?.[0] ?? s.start
    const pre = t.timeline.findLast((x) => x[0] <= ts)
    const states = t.timeline.filter(inWindow)
    const count = states.find((x) => x[1] !== pre?.[1])
    const row = states.find((x) => x[2] && x[2] !== pre?.[2])
    const ft = t.frames.find(
      (x) => x[0] >= ts && x[1] && x[1] !== pre?.[2] && x[0] <= s.end,
    )
    const long = t.long.filter(inWindow)
    const metrics = {
      name,
      operation: s.name,
      N: d.N,
      scenario: d.scenario || "",
      mode: d.mode,
      host: d.hostBusy,
      cpu: delta("ThreadTime"),
      tasks: delta("TaskDuration"),
      js: delta("ScriptDuration"),
      styleLayout: delta("LayoutDuration") + delta("RecalcStyleDuration"),
      devtools: delta("DevToolsCommandDuration"),
      duration: s.end - s.start,
      gap: Math.max(0, ...gaps.filter(inWindow).map(([, gap]) => gap)),
      long: long.length,
      maxLong: Math.max(0, ...long.map((x) => x[1])),
      peakRows: Math.max(s.mounted, ...states.map((x) => x[3] || 0)),
      rows: s.mounted,
      heapDelta: (s.after.JSHeapUsedSize - s.before.JSHeapUsedSize) / 2 ** 20,
      inputs: events.filter((x) => x[1] === "input").length,
      initial: pre?.[1],
      next: count?.[1],
      count: count?.[0] - ts,
      dom: row?.[0] - ts,
      frame: ft?.[0] - ts,
      old: row?.[0] - count?.[0],
      nonPricingEnd: nonPricingEnd === null ? null : nonPricingEnd - ts,
      priceRequests: d.requests.filter(
        (r) =>
          r.path === pricingPath &&
          r.start >= s.start + t.origin &&
          r.start <= s.end + t.origin,
      ).length,
      firstRow,
      loadReady,
      ready: d.scenario ? searchReady(t.timeline, input, d.N) : loadReady,
      eventAt: ts,
    }
    all.push(
      Object.fromEntries(
        Object.entries(metrics).map(([k, v]) => [
          k,
          typeof v === "number" ? (Number.isFinite(v) ? round(v) : null) : v,
        ]),
      ),
    )
    if (d.mode !== modes.calls && d.mode !== modes.profile) continue
    const z = JSON.parse(
      gunzipSync(fs.readFileSync(path.join(dir, name, s.name + ".json.gz"))),
    )
    if (d.mode === modes.calls) {
      for (const script of z)
        for (const f of script.functions) {
          const r = f.ranges[0]
          if (!r.count) continue
          const src = source(script.url, r.startOffset)
          if (
            !src ||
            !/ModelList|modelPricing|modelCatalog|lodash-es\/isEqual/.test(
              src[0],
            )
          )
            continue
          calls.push([
            s.name,
            r.count,
            ...src,
            path.basename(script.url),
            r.startOffset,
            f.functionName,
          ])
        }
    } else {
      const groups = Object.create(null),
        inclusive = Object.create(null),
        parents = new Map(),
        files = new Map()
      for (const n of z.nodes) {
        const f = n.callFrame
        files.set(
          n.id,
          source(f.url, null, f.lineNumber, f.columnNumber) ||
            f.functionName ||
            "unknown",
        )
        for (const c of n.children || []) parents.set(c, n.id)
      }
      for (const id of z.samples) {
        const filename = files.get(id)
        groups[filename] = (groups[filename] || 0) + 1
        const stack = new Set()
        for (let i = id; i; i = parents.get(i)) stack.add(files.get(i))
        for (const k of stack) inclusive[k] = (inclusive[k] || 0) + 1
      }
      for (const [k, v] of Object.entries(inclusive))
        samples.push([s.name, k, groups[k] || 0, v, z.samples.length])
    }
  }
}
const csv = (file, lines) =>
  fs.writeFileSync(
    path.join(dir, file + ".csv"),
    lines
      .map((line) =>
        line
          .map((x) =>
            typeof x === "string" ? '"' + x.replaceAll('"', '""') + '"' : x,
          )
          .join(","),
      )
      .join("\n") + "\n",
  )
assert(all.length)
csv("steps", [Object.keys(all[0]), ...all.map(Object.values)])
csv("calls", [
  [
    "operation",
    "calls",
    "source",
    "line",
    "column",
    "sourceLine",
    "chunk",
    "offset",
    "minified",
  ],
  ...calls,
])
csv("samples", [
  ["operation", "source", "self", "inclusive", "total"],
  ...samples,
])
csv("heap", [["label", "phase", "MiB", "nodes", "listeners"], ...heap])
const medianFields = [
  "cpu",
  "js",
  "styleLayout",
  "gap",
  "maxLong",
  "peakRows",
  "rows",
  "count",
  "dom",
  "frame",
  "old",
  "host",
  "loadReady",
  "ready",
]
const rows = []
for (const [group, items] of Object.entries(
  Object.groupBy(
    all.filter((x) => x.mode === modes.time),
    (x) => [x.N, x.scenario, x.operation].join(" "),
  ),
)) {
  const median = (k) => {
    const v = items
      .map((x) => x[k])
      .filter(Number.isFinite)
      .sort((a, b) => a - b)
    return v.length
      ? round(
          (v[Math.floor(v.length / 2)] + v[Math.floor((v.length - 1) / 2)]) / 2,
        )
      : null
  }
  rows.push([group, items.length, ...medianFields.map(median)])
}
csv("medians", [["group", "n", ...medianFields], ...rows])
console.log(
  all.length,
  "steps",
  calls.length,
  "functions",
  samples.length,
  "sample groups",
)
